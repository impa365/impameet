import type { Sql } from '../db';
import { identityUserId } from '../moderation/agent';
import type { Room } from './service';

export type SessionEndReason = 'empty' | 'closed';

/** A meeting with no people (or whose LiveKit room disappeared) is closed after this long. */
export const SESSION_IDLE_MS = 10 * 60_000;

/** A meeting is saved (chat and speech) when the room asks for it or the organization requires it. */
export function historyEnabled(room: Pick<Room, 'autoHistory' | 'requiredHistory'>): boolean {
  return room.autoHistory || room.requiredHistory;
}

export interface RoomSession {
  id: string;
  tenantId: string;
  roomId: string;
  roomName: string;
  startedBy: string | null;
  startedAt: Date;
  lastActivityAt: Date;
  endedAt: Date | null;
  endedReason: SessionEndReason | null;
  history: boolean;
}

const COLUMNS = (sql: Sql) => sql`
  id, tenant_id as "tenantId", room_id as "roomId", room_name as "roomName",
  started_by as "startedBy", started_at as "startedAt", last_activity_at as "lastActivityAt",
  ended_at as "endedAt", ended_reason as "endedReason", history`;

/**
 * The open meeting of this room, creating it when this is the first person to join. Two people
 * joining at the same time race on the partial unique index; the loser reads the winner's row.
 */
export async function startRoomSession(
  sql: Sql,
  room: Room,
  who: { identity: string; name: string },
  opts: { recordPerson?: boolean } = {},
): Promise<RoomSession> {
  const userId = identityUserId(who.identity);
  const [existing] = await sql<RoomSession[]>`
    select ${COLUMNS(sql)} from room_sessions
    where room_id = ${room.id} and ended_at is null
    order by started_at desc limit 1`;
  let session = existing;
  for (let attempt = 0; !session && attempt < 2; attempt += 1) {
    const [created] = await sql<RoomSession[]>`
      insert into room_sessions (tenant_id, room_id, room_name, started_by, history)
      values (${room.tenantId}, ${room.id}, ${room.name}, ${userId}, ${historyEnabled(room)})
      on conflict (room_id) where ended_at is null do nothing
      returning ${COLUMNS(sql)}`;
    session =
      created ??
      (
        await sql<RoomSession[]>`
          select ${COLUMNS(sql)} from room_sessions
          where room_id = ${room.id} and ended_at is null
          order by started_at desc limit 1`
      )[0];
  }
  if (!session) throw new Error('Não foi possível abrir a reunião');

  await sql`update room_sessions set last_activity_at = now() where id = ${session.id}`;
  if (opts.recordPerson !== false) {
    await sql`
      insert into room_session_people (session_id, identity, user_id, name)
      values (${session.id}, ${who.identity}, ${userId}, ${who.name.slice(0, 200)})
      on conflict (session_id, identity)
      do update set name = excluded.name, user_id = excluded.user_id`;
  }
  return session;
}

/** Closes the room's open meeting, if any. A later join opens a new one with a new history. */
export async function endRoomSession(
  sql: Sql,
  room: Pick<Room, 'id'>,
  reason: SessionEndReason,
): Promise<void> {
  await sql`
    update room_sessions
    set ended_at = now(), ended_reason = ${reason}, last_activity_at = now()
    where room_id = ${room.id} and ended_at is null`;
}

/** Same, from a LiveKit room name (`<tenant>.<slug>`, breakouts share the main meeting). */
export async function endRoomSessionByName(
  sql: Sql,
  livekitName: string,
  reason: SessionEndReason,
): Promise<void> {
  const dot = livekitName.indexOf('.');
  if (dot <= 0) return;
  const tenantId = livekitName.slice(0, dot);
  const slug = livekitName.slice(dot + 1);
  if (!slug || slug.includes('~')) return;
  await sql`
    update room_sessions
    set ended_at = now(), ended_reason = ${reason}, last_activity_at = now()
    where ended_at is null
      and room_id in (select id from rooms where tenant_id = ${tenantId} and slug = ${slug})`;
}

/**
 * Keeps the idle clock of every open meeting whose LiveKit room still exists. A room that
 * disappears (LiveKit closes empty rooms on its own before our ten minutes) stops being touched
 * and is closed by `closeStaleSessions` once the full idle time has passed.
 */
export async function touchOpenSessions(sql: Sql, openRooms: Set<string>): Promise<void> {
  const rows = await sql<{ id: string; name: string }[]>`
    select s.id, s.tenant_id::text || '.' || r.slug as name
    from room_sessions s join rooms r on r.id = s.room_id
    where s.ended_at is null`;
  for (const row of rows) {
    if (openRooms.has(row.name)) {
      await sql`update room_sessions set last_activity_at = now() where id = ${row.id}`;
    }
  }
}

/** Closes meetings whose LiveKit room is gone and that have been idle for the full ten minutes. */
export async function closeStaleSessions(
  sql: Sql,
  openRooms: Set<string>,
  now = Date.now(),
): Promise<string[]> {
  const rows = await sql<{ id: string; name: string; lastActivityAt: Date }[]>`
    select s.id, s.tenant_id::text || '.' || r.slug as name,
           s.last_activity_at as "lastActivityAt"
    from room_sessions s join rooms r on r.id = s.room_id
    where s.ended_at is null`;
  const stale = rows.filter(
    (row) => !openRooms.has(row.name) && now - new Date(row.lastActivityAt).getTime() >= SESSION_IDLE_MS,
  );
  for (const row of stale) {
    await sql`
      update room_sessions
      set ended_at = now(), ended_reason = 'empty', last_activity_at = now()
      where id = ${row.id} and ended_at is null`;
  }
  return stale.map((row) => row.name);
}

/**
 * The session a transcript or report belongs to. New saves overlap their meeting exactly; a
 * meeting that predates this table (or was saved after it closed) gets a closed session so the
 * history still has one row per meeting.
 */
export async function sessionForMeeting(
  sql: Sql,
  room: Room,
  startedAt: Date,
  endedAt: Date,
): Promise<string> {
  const [existing] = await sql<{ id: string }[]>`
    select id from room_sessions
    where room_id = ${room.id}
      and started_at <= ${endedAt}
      and (ended_at is null or ended_at >= ${startedAt})
    order by started_at desc limit 1`;
  if (existing) return existing.id;
  const [created] = await sql<{ id: string }[]>`
    insert into room_sessions (tenant_id, room_id, room_name, started_by, started_at,
                               last_activity_at, ended_at, ended_reason, history)
    values (${room.tenantId}, ${room.id}, ${room.name}, ${room.ownerId}, ${startedAt},
            ${endedAt}, ${endedAt}, 'empty', ${historyEnabled(room)})
    returning id`;
  return created.id;
}
