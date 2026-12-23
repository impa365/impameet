import { audit } from '../audit';
import type { Sql } from '../db';
import { db } from '../db';
import type { LiveKitAdmin } from '../livekit-admin';
import { lk } from '../livekit-client';
import { SESSION_IDLE_MS, closeStaleSessions, endRoomSessionByName, touchOpenSessions } from './sessions';

/** A meeting with no people for this long is closed; the room link can open a new one later. */
export const EMPTY_ROOM_TTL_MS = SESSION_IDLE_MS;
const TICK_MS = 30_000;

const isPerson = (p: { isAgent: boolean; identity: string }) =>
  !p.isAgent && !p.identity.startsWith('EG_') && !p.identity.startsWith('egress');

export type RoomJanitorAdmin = Pick<LiveKitAdmin, 'listRooms' | 'listParticipants'> &
  Partial<Pick<LiveKitAdmin, 'deleteRoom'>>;

/**
 * Closes LiveKit rooms that have had no people for a while. Agents, captions workers and Egress
 * do not count as people: a recording left behind must not keep an empty room alive forever.
 *
 * `emptySince` is kept by the caller (in memory in production) so the clock is shared between
 * ticks; a server restart simply starts the countdown again.
 */
export async function closeEmptyRooms(
  admin: RoomJanitorAdmin,
  emptySince: Map<string, number>,
  now = Date.now(),
  onClosed?: (room: string) => Promise<void>,
): Promise<string[]> {
  const rooms = await admin.listRooms().catch(() => []);
  const open = new Set(rooms.map((r) => r.name));
  for (const name of emptySince.keys()) if (!open.has(name)) emptySince.delete(name);

  const closed: string[] = [];
  for (const room of rooms) {
    // A cheap count first: most meetings have people and never need the participant list.
    const listed = room.participants === 0 ? [] : await admin.listParticipants(room.name).catch(() => null);
    if (listed === null) continue; // LiveKit did not answer: never close on unknown state.
    const people = listed.filter(isPerson);
    if (people.length > 0) {
      emptySince.delete(room.name);
      continue;
    }
    const since = emptySince.get(room.name);
    if (since === undefined) {
      emptySince.set(room.name, now);
      continue;
    }
    if (now - since < EMPTY_ROOM_TTL_MS) continue;
    // Check again right before closing: someone may have joined since the first look.
    const again = await admin.listParticipants(room.name).catch(() => null);
    if (again === null || again.some(isPerson)) {
      emptySince.delete(room.name);
      continue;
    }
    emptySince.delete(room.name);
    try {
      await admin.deleteRoom?.(room.name);
      await onClosed?.(room.name).catch(() => undefined);
      closed.push(room.name);
    } catch {
      // A room that disappeared on its own is already closed; try again next tick otherwise.
      emptySince.set(room.name, since);
    }
  }
  return closed;
}

/**
 * After a meeting ends, a room that was fully open becomes "trusted": signed-in members of the
 * organization still enter directly, but guests must knock. A room already trusted or restricted
 * is left as it is, so a deliberate restriction is never loosened by the janitor.
 */
export async function restrictAfterClose(sql: Sql, livekitName: string): Promise<void> {
  const dot = livekitName.indexOf('.');
  if (dot <= 0) return;
  const tenantId = livekitName.slice(0, dot);
  const slug = livekitName.slice(dot + 1);
  // A breakout room shares its main room's access policy.
  if (!slug || slug.includes('~')) return;
  const [room] = await sql<{ id: string }[]>`
    update rooms set access = 'trusted'
    where tenant_id = ${tenantId} and slug = ${slug} and access = 'open'
    returning id`;
  if (!room) return;
  await audit(sql, {
    tenantId,
    actorId: null,
    action: 'room.auto_closed',
    target: slug,
    meta: { access: 'trusted', reason: 'empty' },
    ip: null,
  });
}

let started = false;
const emptySince = new Map<string, number>();

/** Starts the clock that closes meetings left without people for ten minutes. */
export function startRoomJanitor(): void {
  if (started) return;
  started = true;
  const tick = async () => {
    const sql = db();
    // A failed listing means LiveKit did not answer: never close or age anything on unknown state.
    const rooms = await lk()
      .listRooms()
      .catch(() => null);
    if (!rooms) return;
    const open = new Set(rooms.map((r) => r.name));
    await touchOpenSessions(sql, open).catch(() => undefined);
    await closeEmptyRooms(lk(), emptySince, Date.now(), async (room) => {
      await endRoomSessionByName(sql, room, 'empty');
      await restrictAfterClose(sql, room);
    }).catch(() => undefined);
    // LiveKit closes empty rooms on its own before ten minutes; the saved meeting must still
    // wait the full idle period so a quick return continues the same meeting.
    await closeStaleSessions(sql, open)
      .then(async (stale) => {
        for (const name of stale) await restrictAfterClose(sql, name).catch(() => undefined);
      })
      .catch(() => undefined);
  };
  setTimeout(() => void tick(), 15_000).unref?.();
  setInterval(() => void tick(), TICK_MS).unref?.();
}
