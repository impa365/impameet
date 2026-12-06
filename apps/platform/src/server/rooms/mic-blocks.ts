import type { Sql } from '../db';

const USER_IDENTITY = /^u-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-/i;

/** The signed-in user id inside a LiveKit identity, or null for a guest. */
export function userIdOf(identity: string): string | null {
  return USER_IDENTITY.exec(identity)?.[1] ?? null;
}

/** Is this person's microphone locked in this room until a moderator releases it? */
export async function micBlocked(sql: Sql, roomId: string, identity: string): Promise<boolean> {
  const userId = userIdOf(identity);
  const [row] = await sql`
    select 1 from room_mic_blocks
    where room_id = ${roomId}
      and ((${userId}::uuid is not null and user_id = ${userId}::uuid) or identity = ${identity})
    limit 1`;
  return Boolean(row);
}

/** Locks the microphone; signed-in people stay locked across reconnects. */
export async function blockMicrophone(
  sql: Sql,
  roomId: string,
  identity: string,
  blockedBy: string | null,
): Promise<void> {
  const userId = userIdOf(identity);
  if (userId) {
    await sql`
      insert into room_mic_blocks (room_id, user_id, blocked_by)
      values (${roomId}, ${userId}, ${blockedBy})
      on conflict (room_id, user_id) where user_id is not null
      do update set blocked_by = excluded.blocked_by`;
  } else {
    await sql`
      insert into room_mic_blocks (room_id, identity, blocked_by)
      values (${roomId}, ${identity}, ${blockedBy})
      on conflict (room_id, identity) where identity is not null
      do update set blocked_by = excluded.blocked_by`;
  }
}

export async function unblockMicrophone(sql: Sql, roomId: string, identity: string): Promise<void> {
  const userId = userIdOf(identity);
  await sql`
    delete from room_mic_blocks
    where room_id = ${roomId}
      and ((${userId}::uuid is not null and user_id = ${userId}::uuid) or identity = ${identity})`;
}
