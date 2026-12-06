import { deleteChatMessage } from '@/server/chat/service';
import { config } from '@/server/config';
import { db } from '@/server/db';
import { forbidden, notFound } from '@/server/errors';
import { assertSameOrigin, handle, json } from '@/server/http';
import { lk } from '@/server/livekit-client';
import { livekitRoomName } from '@/server/livekit';
import { ROOM_TOKEN_HEADER, roomModerator, tokenVerifier } from '@/server/moderation/service';
import { currentTenant, currentUser } from '@/server/request';
import { findRoom } from '@/server/rooms/service';
import { roomSlug } from '@/server/validation';

export const dynamic = 'force-dynamic';

/** Moderators remove a message for everyone in the meeting and from the saved history. */
export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ slug: string; id: string }> },
): Promise<Response> {
  return handle(async () => {
    assertSameOrigin(req);
    const { slug, id } = await params;
    if (!id || id.length > 200) throw notFound('Mensagem não encontrada');
    const ctx = await currentTenant();
    if (!ctx) throw notFound('Organização não encontrada');
    const room = await findRoom(db(), ctx.tenant.id, roomSlug.parse(slug));
    if (!room) throw notFound('Sala não encontrada');
    const cfg = config();
    const who = await roomModerator(lk(), room, await currentUser(), {
      token: req.headers.get(ROOM_TOKEN_HEADER),
      verify: tokenVerifier(cfg.livekitApiKey, cfg.livekitApiSecret),
    });
    if (!who) throw forbidden('Só moderadores podem apagar mensagens');
    await deleteChatMessage(db(), room, id);
    await lk().sendData(
      livekitRoomName(room.tenantId, room.slug),
      JSON.stringify({ id }),
      'impa.chat.deleted',
    );
    return json({ deleted: true });
  });
}
