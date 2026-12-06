import { saveChatMessage } from '@/server/chat/service';
import { chatAuthor } from '@/server/chat-images/service';
import { config } from '@/server/config';
import { db } from '@/server/db';
import { notFound, tooManyRequests } from '@/server/errors';
import { assertSameOrigin, handle, json, readJson } from '@/server/http';
import { limits } from '@/server/limits';
import { lk } from '@/server/livekit-client';
import { ROOM_TOKEN_HEADER, tokenVerifier } from '@/server/moderation/service';
import { currentTenant } from '@/server/request';
import { findRoom } from '@/server/rooms/service';
import { chatMessageInput, roomSlug } from '@/server/validation';

export const dynamic = 'force-dynamic';

/**
 * The sender tells the server what it just wrote in the room's chat, so a saved meeting keeps
 * the public conversation. Best effort: when history is off, nothing is stored.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  return handle(async () => {
    assertSameOrigin(req);
    const ctx = await currentTenant();
    if (!ctx) throw notFound('Organização não encontrada');
    const room = await findRoom(db(), ctx.tenant.id, roomSlug.parse((await params).slug));
    if (!room) throw notFound('Sala não encontrada');
    const cfg = config();
    const author = await chatAuthor(
      lk(),
      room,
      req.headers.get(ROOM_TOKEN_HEADER),
      tokenVerifier(cfg.livekitApiKey, cfg.livekitApiSecret),
    );
    if (!limits.chatMessagePerIdentity.take(author.identity)) throw tooManyRequests();
    const input = await readJson(req, chatMessageInput, 16 * 1024);
    return json({ stored: await saveChatMessage(db(), room, author, input.id, input.text) });
  });
}
