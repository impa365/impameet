import { config } from '@/server/config';
import { db } from '@/server/db';
import { forbidden, notFound, tooManyRequests } from '@/server/errors';
import { assertSameOrigin, clientIp, handle, json } from '@/server/http';
import { INTERCOM_OPEN_ACTION, INTERCOM_TOPIC } from '@/lib/intercom';
import { limits } from '@/server/limits';
import { lk } from '@/server/livekit-client';
import { issueIntercomToken, livekitRoomName } from '@/server/livekit';
import { ROOM_TOKEN_HEADER } from '@/server/moderation/service';
import { currentTenant } from '@/server/request';
import { joinClaims } from '@/server/rooms/hand';
import { findRoom } from '@/server/rooms/service';
import { roomSlug } from '@/server/validation';

export const dynamic = 'force-dynamic';

/**
 * A short-lived microphone-only token for the studio's backchannel. The caller must already be
 * in the main room and prove it with the join token; the intercom has its own LiveKit room, so
 * nothing said there reaches the program or the recording.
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
    if (!room.studio) throw forbidden('O intercom é exclusivo do Estúdio');
    const token = req.headers.get(ROOM_TOKEN_HEADER);
    if (!token) throw forbidden('Entre na reunião antes de abrir o intercom');
    if (!limits.joinPerIp.take(`intercom:${clientIp(req) ?? 'guest'}`)) throw tooManyRequests();

    const cfg = config();
    const claims = joinClaims(cfg, token);
    const main = livekitRoomName(room.tenantId, room.slug);
    if (!claims || claims.room !== main) {
      throw forbidden('Token de reunião inválido para este intercom');
    }
    const participants = await lk().listParticipants(main);
    const participant = participants.find((p) => p.identity === claims.identity && !p.isAgent);
    if (!participant) throw forbidden('Entre na reunião antes de abrir o intercom');
    if (participant.canPublish === false) {
      throw forbidden('Seu nível nesta sala não permite falar no intercom');
    }

    const intercom = await issueIntercomToken({
      apiKey: cfg.livekitApiKey,
      apiSecret: cfg.livekitApiSecret,
      tenantId: room.tenantId,
      roomSlug: room.slug,
      identity: claims.identity,
      displayName: participant.name || claims.identity,
    });
    // A moderator opening the backchannel rings the guests; the producer who asked is skipped
    // by the client because the message carries their identity.
    if (participant.role === 'moderator') {
      void lk()
        .sendData(main, JSON.stringify({ action: INTERCOM_OPEN_ACTION, by: claims.identity }), INTERCOM_TOPIC)
        .catch(() => undefined);
    }
    return json({ serverUrl: cfg.livekitUrl, token: intercom });
  });
}
