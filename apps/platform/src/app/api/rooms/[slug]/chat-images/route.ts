import { config } from '@/server/config';
import {
  MAX_CHAT_IMAGE_BYTES,
  chatImageAuthor,
  chatImageUrl,
  detectChatImageMime,
  isChatImageMime,
  saveChatImage,
} from '@/server/chat-images/service';
import { db } from '@/server/db';
import { badRequest, forbidden, notFound, tooManyRequests } from '@/server/errors';
import { assertSameOrigin, handle, json } from '@/server/http';
import { limits } from '@/server/limits';
import { lk } from '@/server/livekit-client';
import { ROOM_TOKEN_HEADER, tokenVerifier } from '@/server/moderation/service';
import { currentTenant } from '@/server/request';
import { findRoom } from '@/server/rooms/service';
import { roomSlug } from '@/server/validation';

export const dynamic = 'force-dynamic';

async function loadRoom(params: Promise<{ slug: string }>) {
  const ctx = await currentTenant();
  if (!ctx) throw notFound('Organização não encontrada');
  const room = await findRoom(db(), ctx.tenant.id, roomSlug.parse((await params).slug));
  if (!room) throw notFound('Sala não encontrada');
  return room;
}

async function readImage(req: Request): Promise<Buffer> {
  const declared = Number(req.headers.get('content-length') ?? 0);
  if (declared > MAX_CHAT_IMAGE_BYTES) throw badRequest('A imagem deve ter no máximo 3 MB');
  const reader = req.body?.getReader();
  if (!reader) throw badRequest('Envie a imagem');
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_CHAT_IMAGE_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw badRequest('A imagem deve ter no máximo 3 MB');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/**
 * A participant's image. The bytes are stored for a week, and the chat message carries a
 * signed link, because an <img> cannot send the meeting token as a header.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  return handle(async () => {
    assertSameOrigin(req);
    const room = await loadRoom(params);
    if (!room.chatImages) throw forbidden('O organizador desativou imagens no chat');
    const cfg = config();
    const author = await chatImageAuthor(
      lk(),
      room,
      req.headers.get(ROOM_TOKEN_HEADER),
      tokenVerifier(cfg.livekitApiKey, cfg.livekitApiSecret),
    );
    if (!limits.chatImagePerIdentity.take(author.identity)) throw tooManyRequests();
    const type = (req.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (!isChatImageMime(type)) throw badRequest('Envie uma imagem JPEG, PNG ou WebP');
    const data = await readImage(req);
    const detected = detectChatImageMime(data);
    if (!detected || detected !== type) throw badRequest('O arquivo não é uma imagem válida');
    const image = await saveChatImage(db(), room, author.identity, detected, data);
    return json({
      id: image.id,
      url: chatImageUrl(cfg.encryptionKey ?? cfg.livekitApiSecret, room, image.id),
      mime: detected,
      bytes: data.length,
    });
  });
}
