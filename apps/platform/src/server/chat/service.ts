import { parseChatImageMessage } from '@/lib/chat';
import type { Sql } from '../db';
import { identityUserId } from '../moderation/agent';
import type { Room } from '../rooms/service';
import { historyEnabled, startRoomSession } from '../rooms/sessions';

/** A public chat message the sender handed to the server; never a private one. */
export async function saveChatMessage(
  sql: Sql,
  room: Room,
  author: { identity: string; name: string; agent?: boolean },
  id: string,
  text: string,
): Promise<boolean> {
  if (!historyEnabled(room)) return false;
  const body = text.trim().slice(0, 2000);
  if (!body) return false;
  const kind = parseChatImageMessage(body) ? 'image' : 'text';
  const session = await startRoomSession(sql, room, author, { recordPerson: !author.agent });
  await sql`
    insert into room_chat_messages (id, session_id, tenant_id, room_id, identity, user_id, name,
                                    body, kind)
    values (${id.slice(0, 200)}, ${session.id}, ${room.tenantId}, ${room.id}, ${author.identity},
            ${identityUserId(author.identity)}, ${author.name.slice(0, 200)},
            ${kind === 'image' ? '[imagem]' : body}, ${kind})
    on conflict (session_id, id) do nothing`;
  await sql`update room_sessions
            set history = true, last_activity_at = now()
            where id = ${session.id}`;
  return true;
}

/** A moderator removed a message for everyone; the saved history must agree. */
export async function deleteChatMessage(sql: Sql, room: Pick<Room, 'id'>, id: string): Promise<void> {
  await sql`
    update room_chat_messages set deleted_at = now()
    where room_id = ${room.id} and id = ${id} and deleted_at is null`;
}
