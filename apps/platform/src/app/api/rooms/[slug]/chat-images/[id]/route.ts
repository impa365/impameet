import { readChatImage, validChatImageSignature } from '@/server/chat-images/service';
import { config } from '@/server/config';
import { db } from '@/server/db';
import { notFound } from '@/server/errors';
import { handle } from '@/server/http';
import { currentTenant } from '@/server/request';
import { findRoom } from '@/server/rooms/service';
import { roomSlug } from '@/server/validation';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EXTENSION = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as const;

async function loadRoom(params: Promise<{ slug: string }>) {
  const ctx = await currentTenant();
  if (!ctx) throw notFound('Organização não encontrada');
  const room = await findRoom(db(), ctx.tenant.id, roomSlug.parse((await params).slug));
  if (!room) throw notFound('Sala não encontrada');
  return room;
}

/** Images are served through the signed link the chat message carries; no token header needed. */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ slug: string; id: string }> },
): Promise<Response> {
  return handle(async () => {
    const { slug, id } = await params;
    const room = await loadRoom(Promise.resolve({ slug }));
    const cfg = config();
    const url = new URL(req.url);
    if (
      !UUID.test(id) ||
      !validChatImageSignature(
        cfg.encryptionKey ?? cfg.livekitApiSecret,
        room,
        id,
        url.searchParams.get('exp'),
        url.searchParams.get('sig'),
      )
    )
      throw notFound('Imagem não encontrada');
    const image = await readChatImage(db(), room, id);
    if (!image) throw notFound('Imagem não encontrada');
    return new Response(new Uint8Array(image.data), {
      headers: {
        'content-type': image.mime,
        'content-length': String(image.data.length),
        'content-disposition': `inline; filename="imagem.${EXTENSION[image.mime]}"`,
        'cache-control': 'private, max-age=86400, immutable',
        'x-content-type-options': 'nosniff',
        'cross-origin-resource-policy': 'same-origin',
      },
    });
  });
}
