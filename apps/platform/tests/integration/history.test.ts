import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { signup } from '@/server/auth/service';
import type { SessionUser } from '@/server/auth/session';
import { saveChatMessage } from '@/server/chat/service';
import type { Sql } from '@/server/db';
import { AppError } from '@/server/errors';
import { historyDetail, historyChatText, listHistory } from '@/server/history/service';
import type { LiveKitAdmin } from '@/server/livekit-admin';
import { moderate } from '@/server/moderation/service';
import { grantJoin } from '@/server/rooms/join';
import { createRoom } from '@/server/rooms/service';
import { endRoomSessionByName, SESSION_IDLE_MS, closeStaleSessions } from '@/server/rooms/sessions';
import { hashPassword } from '@/server/security/password';
import { saveTranscript } from '@/server/transcripts/service';
import { createRoomInput } from '@/server/validation';
import { type TestSql, freshDatabase } from './db';

let sql: TestSql;
const db = () => sql as unknown as Sql;
const PASSWORD = 'senha-muito-segura';
const cfg = {
  livekitUrl: 'wss://lk.test',
  livekitApiKey: 'APIkey',
  livekitApiSecret: 'a-very-long-livekit-secret-for-tests-0123456789',
  agentName: 'kaiser',
};

const livekit: LiveKitAdmin = {
  async listParticipants() {
    return [];
  },
  async listRooms() {
    return [];
  },
  async deleteRoom() {},
  async muteTrack() {},
  async remove() {},
  async setRole() {},
  async setAttributes() {},
  async dispatchAgent() {},
  async sendData() {},
};

async function expectAppError(promise: Promise<unknown>, status: number) {
  const err = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AppError);
  expect((err as AppError).status).toBe(status);
}

async function addUser(tenantId: string, email: string): Promise<SessionUser> {
  const [user] = await sql<SessionUser[]>`
    insert into users (tenant_id, email, name, password_hash, role)
    values (${tenantId}, ${email}, ${email.split('@')[0]}, ${await hashPassword(PASSWORD)}, 'member')
    returning id, tenant_id as "tenantId", email, name, role, is_superadmin as "isSuperadmin"`;
  return user;
}

async function org(slug: string) {
  return signup(
    db(),
    { organization: `Org ${slug}`, slug, name: 'Admin', email: `admin@${slug}.test`, password: PASSWORD },
    null,
    'enterprise',
  );
}

beforeAll(async () => {
  sql = await freshDatabase();
});
afterAll(async () => {
  await sql?.end({ timeout: 5 });
});
beforeEach(async () => {
  await sql`truncate tenants, audit_log restart identity cascade`;
});

describe('meeting history', () => {
  it('opens one meeting, saves the chat and closes it for everyone', async () => {
    const { tenant, user: admin } = await org('acme');
    const room = await createRoom(
      db(),
      admin,
      createRoomInput.parse({ name: 'Aula', autoHistory: true }),
      null,
    );
    expect(room.autoHistory).toBe(true);

    await grantJoin(db(), cfg, room, { identity: 'g-ana', displayName: 'Ana', role: 'guest' });
    const [session] = await sql<{ id: string; history: boolean }[]>`
      select id, history from room_sessions where room_id = ${room.id}`;
    expect(session.history).toBe(true);

    expect(await saveChatMessage(db(), room, { identity: 'g-ana', name: 'Ana' }, 'm-1', 'olá')).toBe(true);
    const detail = await historyDetail(db(), admin, session.id);
    expect(detail.chat).toMatchObject([{ id: 'm-1', name: 'Ana', body: 'olá', kind: 'text' }]);

    const now = Math.ceil(Date.now() / 1000);
    await saveTranscript(db(), {
      room: `${tenant.id}.${room.slug}`,
      startedAt: now - 60,
      endedAt: now,
      lines: [{ at: 1, identity: 'g-ana', name: 'Ana', text: 'bom dia' }],
    });
    const [transcript] = await sql<{ sessionId: string }[]>`
      select session_id as "sessionId" from transcripts where room_id = ${room.id}`;
    expect(transcript.sessionId).toBe(session.id);

    const listed = await listHistory(db(), admin);
    expect(listed).toMatchObject([{ id: session.id, chatCount: 1, speechCount: 1 }]);
    expect(await historyChatText(db(), admin, session.id)).toContain('Ana: olá');

    await moderate(db(), livekit, room, admin, 'close_room', undefined, null);
    const [closed] = await sql<{ endedReason: string }[]>`
      select ended_reason as "endedReason" from room_sessions where id = ${session.id}`;
    expect(closed.endedReason).toBe('closed');

    await grantJoin(db(), cfg, room, { identity: 'g-bia', displayName: 'Bia', role: 'guest' });
    const sessions = await sql`select id from room_sessions where room_id = ${room.id}`;
    expect(sessions).toHaveLength(2);
  });

  it('forces history in every room when the organization requires it', async () => {
    const { tenant, user: admin } = await org('beta');
    await sql`update tenants set require_history = true where id = ${tenant.id}`;
    const room = await createRoom(db(), admin, createRoomInput.parse({ name: 'Sala' }), null);
    expect(room.autoHistory).toBe(false);
    expect(room.requiredHistory).toBe(true);

    await grantJoin(db(), cfg, room, { identity: 'g-1', displayName: 'G', role: 'guest' });
    const [session] = await sql<{ history: boolean }[]>`
      select history from room_sessions where room_id = ${room.id}`;
    expect(session.history).toBe(true);
    expect(await saveChatMessage(db(), room, { identity: 'g-1', name: 'G' }, 'm-2', 'oi')).toBe(true);
  });

  it('ends an empty meeting and hides it from people who were not there', async () => {
    const { tenant, user: admin } = await org('gama');
    const outsider = await addUser(tenant.id, 'outsider@gama.test');
    const room = await createRoom(
      db(),
      admin,
      createRoomInput.parse({ name: 'Sala', autoHistory: true }),
      null,
    );
    await grantJoin(db(), cfg, room, { identity: 'g-1', displayName: 'G', role: 'guest' });
    const [session] = await sql<{ id: string }[]>`
      select id from room_sessions where room_id = ${room.id}`;

    await expectAppError(historyDetail(db(), outsider, session.id), 404);
    expect(await listHistory(db(), outsider)).toHaveLength(0);

    await endRoomSessionByName(db(), `${tenant.id}.${room.slug}`, 'empty');
    const [ended] = await sql<{ endedReason: string }[]>`
      select ended_reason as "endedReason" from room_sessions where id = ${session.id}`;
    expect(ended.endedReason).toBe('empty');
  });

  it('keeps the chat in the meeting even when the room switch is off', async () => {
    const { user: admin } = await org('delta');
    const room = await createRoom(db(), admin, createRoomInput.parse({ name: 'Sala' }), null);
    expect(room.autoHistory).toBe(false);
    expect(await saveChatMessage(db(), room, { identity: 'g-1', name: 'G' }, 'm-3', 'oi')).toBe(false);
    expect(await sql`select 1 from room_chat_messages`).toHaveLength(0);
  });

  it('closes a saved meeting whose LiveKit room vanished after the full idle time', async () => {
    const { tenant, user: admin } = await org('epsilon');
    const room = await createRoom(
      db(),
      admin,
      createRoomInput.parse({ name: 'Sala', autoHistory: true }),
      null,
    );
    await grantJoin(db(), cfg, room, { identity: 'g-1', displayName: 'G', role: 'guest' });
    const name = `${tenant.id}.${room.slug}`;

    expect(await closeStaleSessions(db(), new Set([name]), Date.now() + SESSION_IDLE_MS + 1000)).toEqual([]);
    expect(await closeStaleSessions(db(), new Set(), Date.now() + SESSION_IDLE_MS + 1000)).toEqual([name]);
    const [session] = await sql<{ endedReason: string }[]>`
      select ended_reason as "endedReason" from room_sessions where room_id = ${room.id}`;
    expect(session.endedReason).toBe('empty');
  });

  it('keeps an AI chat message without adding the assistant as a participant', async () => {
    const { user: admin } = await org('zeta');
    const room = await createRoom(
      db(),
      admin,
      createRoomInput.parse({ name: 'Sala', autoHistory: true }),
      null,
    );
    await grantJoin(db(), cfg, room, { identity: 'g-1', displayName: 'G', role: 'guest' });
    const [session] = await sql<{ id: string }[]>`
      select id from room_sessions where room_id = ${room.id}`;

    expect(
      await saveChatMessage(
        db(),
        room,
        { identity: 'agent-1', name: 'Kaiser', agent: true },
        'a-1',
        'segue o link',
      ),
    ).toBe(true);
    const detail = await historyDetail(db(), admin, session.id);
    expect(detail.chat).toMatchObject([{ id: 'a-1', name: 'Kaiser', body: 'segue o link' }]);
    expect(detail.participants.map((p) => p.name)).toEqual(['G']);
  });
});
