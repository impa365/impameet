import { z } from 'zod';
import { config } from '@/server/config';
import { db } from '@/server/db';
import { badRequest, forbidden, notFound, tooManyRequests } from '@/server/errors';
import { assertSameOrigin, clientIp, handle, json, readJson } from '@/server/http';
import { limits } from '@/server/limits';
import { livekitRoomName } from '@/server/livekit';
import { lk } from '@/server/livekit-client';
import { currentTenant } from '@/server/request';
import { joinClaims } from '@/server/rooms/hand';
import { findRoom } from '@/server/rooms/service';
import { roomSlug } from '@/server/validation';

export const dynamic = 'force-dynamic';

const input = z.object({
  token: z.string().min(1).max(4096),
  name: z.string().trim().min(1).max(80),
});

/** The studio's "name on screen": the join token proves who is asking; the server renames. */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  return handle(async () => {
    assertSameOrigin(req);
    if (!limits.writePerUser.take(`display-name:${clientIp(req)}`)) throw tooManyRequests();
    const ctx = await currentTenant();
    if (!ctx) throw notFound('Organização não encontrada');
    const room = await findRoom(db(), ctx.tenant.id, roomSlug.parse((await params).slug));
    if (!room) throw notFound('Sala não encontrada');
    const body = await readJson(req, input);
    const claims = joinClaims(config(), body.token);
    const main = livekitRoomName(room.tenantId, room.slug);
    if (!claims || !(claims.room === main || claims.room.startsWith(`${main}~`))) {
      throw forbidden('Entre na reunião antes de mudar o nome');
    }
    const live = await lk().listParticipants(claims.room);
    if (!live.some((p) => p.identity === claims.identity && !p.isAgent)) {
      throw forbidden('Você não está nesta reunião');
    }
    if (!lk().setName) throw badRequest('Renomear não está disponível neste servidor');
    await lk().setName!(claims.room, claims.identity, body.name);
    return json({ name: body.name });
  });
}
