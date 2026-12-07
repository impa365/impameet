import { syncLiveAgents } from '@/server/agents/live';
import { syncCaptions, translationPayload } from '@/server/captions/service';
import { TRANSLATION_TOPIC } from '@/lib/translation';
import { config } from '@/server/config';
import { db } from '@/server/db';
import { lk } from '@/server/livekit-client';
import { tooManyRequests, unauthorized, badRequest } from '@/server/errors';
import { assertSameOrigin, clientIp, handle, json, readJson } from '@/server/http';
import { limits } from '@/server/limits';
import { currentUser } from '@/server/request';
import { livekitRoomName } from '@/server/livekit';
import { AGENT_SETTINGS_TOPIC, POLICY_TOPIC, roomPolicies } from '@/server/rooms/join';
import { syncMediaPermissions } from '@/server/moderation/service';
import { currentBreakouts } from '@/server/breakouts/service';
import { deleteRoom, updateRoom } from '@/server/rooms/service';
import { translationEngineAvailability } from '@/server/translation/providers';
import { roomSlug, updateRoomInput } from '@/server/validation';

export const dynamic = 'force-dynamic';

async function writer(req: Request) {
  assertSameOrigin(req);
  const user = await currentUser();
  if (!user) throw unauthorized();
  if (!limits.writePerUser.take(`write:${user.id}`)) throw tooManyRequests();
  return user;
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  return handle(async () => {
    const user = await writer(req);
    const slug = roomSlug.parse((await params).slug);
    const patch = await readJson(req, updateRoomInput);
    if (patch.translationEngine && patch.translationEngine !== 'fish') {
      const available = await translationEngineAvailability(db());
      if (!available[patch.translationEngine]) {
        throw badRequest('Este motor de tradução ainda não está configurado na plataforma');
      }
    }
    const room = await updateRoom(db(), user, slug, patch, clientIp(req));
    let live = null;
    if (patch.agentEnabled !== undefined || patch.agentId !== undefined || patch.agentIds !== undefined) {
      // A failure here must not hide the saved change; the next meeting picks it up anyway.
      live = await syncLiveAgents(db(), lk(), config().agentName, room).catch(() => null);
    }
    if (
      patch.boardPolicy !== undefined ||
      patch.pollsPolicy !== undefined ||
      patch.chatPolicy !== undefined ||
      patch.publishPolicy !== undefined ||
      patch.qaPolicy !== undefined ||
      patch.allowAudio !== undefined ||
      patch.allowVideo !== undefined ||
      patch.allowScreen !== undefined ||
      patch.chatImages !== undefined ||
      patch.autoHistory !== undefined
    ) {
      void lk()
        .sendData(livekitRoomName(room.tenantId, room.slug), JSON.stringify(roomPolicies(room)), POLICY_TOPIC)
        .catch(() => undefined);
    }
    if (patch.allowAudio !== undefined || patch.allowVideo !== undefined || patch.allowScreen !== undefined) {
      await syncMediaPermissions(lk(), room).catch(() => undefined);
    }
    if (patch.thinkingSound !== undefined || patch.agentActions !== undefined) {
      const settings = { thinkingSound: room.thinkingSound, agentActions: room.agentActions };
      const main = livekitRoomName(room.tenantId, room.slug);
      const breakouts = await currentBreakouts(db(), room).catch(() => null);
      // Breakout rooms have their own agents: they must hear it too (actions above all).
      const rooms = [main, ...Array.from({ length: breakouts?.count ?? 0 }, (_, i) => `${main}~${i + 1}`)];
      for (const name of rooms)
        void lk()
          .sendData(name, JSON.stringify(settings), AGENT_SETTINGS_TOPIC)
          .catch(() => undefined);
    }
    if (
      patch.autoTranscript !== undefined ||
      patch.autoHistory !== undefined ||
      patch.translationMode !== undefined ||
      patch.translationEngine !== undefined ||
      patch.translationLanguages !== undefined
    ) {
      if (
        patch.translationMode !== undefined ||
        patch.translationEngine !== undefined ||
        patch.translationLanguages !== undefined
      ) {
        // Everyone in the meeting updates the language picker now, not only on the next join.
        void lk()
          .sendData(livekitRoomName(room.tenantId, room.slug), translationPayload(room), TRANSLATION_TOPIC)
          .catch(() => undefined);
      }
      void syncCaptions(db(), lk(), config().agentName, room, user, clientIp(req)).catch(() => undefined);
    }
    return json({ room, live });
  });
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  return handle(async () => {
    const user = await writer(req);
    await deleteRoom(db(), user, roomSlug.parse((await params).slug), clientIp(req));
    return json({ ok: true });
  });
}
