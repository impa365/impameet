import type { z } from 'zod';
import { audit } from '../audit';
import type { Sql } from '../db';
import { badRequest, forbidden } from '../errors';
import type { LiveKitAdmin } from '../livekit-admin';
import type { RoomModerator } from '../moderation/service';
import { publishRoomState, publishRoomStateById } from '../room-state';
import type { Room } from '../rooms/service';
import type { studioStateInput } from '../validation';
import {
  advanceProgramPlaylist,
  ensureDirectorPair,
  parseStudio,
  programScene,
  type StudioState,
} from '@/lib/studio';

/** The room's stage as last set (an empty one before anybody produced it). */
export async function studioState(sql: Sql, room: Pick<Room, 'id'>): Promise<StudioState> {
  const [row] = await sql<
    { state: unknown }[]
  >`select studio_state as state from rooms where id = ${room.id}`;
  return parseStudio(row?.state ?? {});
}

/**
 * The producer changes the stage: kept on the room (for the next session) and pushed into the
 * running room's metadata, which every browser and the recorder's page follow at once. Who goes
 * on stage or off is audited; looks (layout, banners, brand) are not.
 */
export async function saveStudio(
  sql: Sql,
  lk: LiveKitAdmin,
  room: Room,
  who: RoomModerator | null,
  input: z.infer<typeof studioStateInput>,
  ip: string | null,
): Promise<StudioState> {
  if (!room.studio) throw badRequest('Esta sala não é um estúdio');
  if (!who) throw forbidden('Só quem produz o estúdio pode mudar o palco');
  const before = await studioState(sql, room);
  const state = ensureDirectorPair(parseStudio(input));
  await sql`update rooms set studio_state = ${sql.json(state as never)} where id = ${room.id}`;
  await publishRoomState(sql, lk, room);
  const beforeStage = programScene(before).stage;
  const afterStage = programScene(state).stage;
  const joined = afterStage.filter((s) => !beforeStage.includes(s));
  const left = beforeStage.filter((s) => !afterStage.includes(s));
  if (joined.length || left.length) {
    await audit(sql, {
      tenantId: room.tenantId,
      actorId: who.userId,
      action: 'studio.stage',
      target: room.slug,
      meta: {
        joined: joined.join(','),
        left: left.join(','),
        ...(who.userId ? {} : { by: who.name }),
      },
      ip,
    });
  }
  return state;
}

/**
 * The playlist's server-side fallback. When a Program video's learned duration has run out, the
 * next linked video starts even if the producer's tab is closed. The producer tab still advances
 * first on `ended`; the optimistic update leaves its newer state untouched.
 */
export async function settleStudioPlaylists(sql: Sql, lk: LiveKitAdmin, now = Date.now()): Promise<number> {
  const rooms = await sql<{ id: string; state: unknown }[]>`
    select id, studio_state as state from rooms
    where studio = true and studio_state is not null and studio_state <> '{}'::jsonb`;
  let advanced = 0;
  for (const room of rooms) {
    const before = parseStudio(room.state);
    const after = advanceProgramPlaylist(before, now);
    if (!after) continue;
    const [updated] = await sql<{ id: string }[]>`
      update rooms set studio_state = ${sql.json(after as never)}
      where id = ${room.id} and studio_state = ${sql.json(room.state as never)}
      returning id`;
    if (!updated) continue;
    await publishRoomStateById(sql, lk, room.id).catch(() => undefined);
    advanced += 1;
  }
  return advanced;
}
