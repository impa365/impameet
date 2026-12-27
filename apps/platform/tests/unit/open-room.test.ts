import { beforeEach, describe, expect, it, vi } from 'vitest';
import { liveKitAdmin } from '@/server/livekit-admin';

const server = vi.hoisted(() => ({
  open: false,
  people: [] as { kind: number }[],
  dispatches: [] as { agentName: string; metadata: string }[],
  created: [] as unknown[],
}));
vi.mock('livekit-server-sdk', async (original) => ({
  ...(await original<typeof import('livekit-server-sdk')>()),
  RoomServiceClient: class {
    async listRooms(names: string[]) {
      return server.open ? names.map((name) => ({ name })) : [];
    }
    async listParticipants() {
      return server.people;
    }
    async createRoom(options: unknown) {
      server.created.push(options);
    }
  },
  AgentDispatchClient: class {
    async listDispatch() {
      return [...server.dispatches];
    }
    async createDispatch(_room: string, agentName: string, { metadata }: { metadata: string }) {
      server.dispatches.push({ agentName, metadata });
    }
  },
}));

const admin = liveKitAdmin('https://lk.test', 'key', 'secret');
const voice = { agentName: 'kaiser', metadata: JSON.stringify({ agentId: 'a1' }) };
const captions = { agentName: 'kaiser', metadata: JSON.stringify({ mode: 'captions', agentId: 'a1' }) };
const options = { metadata: '{}', maxParticipants: 20, agents: [voice] };
/** LiveKit adds this one by itself to a room opened by a dispatch. */
const automatic = { agentName: '', metadata: '' };

beforeEach(() => {
  server.open = false;
  server.people = [];
  server.dispatches = [];
  server.created = [];
});

describe('openRoom', () => {
  it('creates the room with its agents', async () => {
    await admin.openRoom?.('t.room', options);
    expect(server.created).toMatchObject([
      { name: 't.room', metadata: '{}', maxParticipants: 20, agents: [voice] },
    ]);
  });

  it('dispatches the voice agent to an empty room that captions opened, only once', async () => {
    server.open = true;
    server.dispatches = [automatic, captions];
    server.people = [{ kind: 4 }];
    await Promise.all([admin.openRoom?.('t.room', options), admin.openRoom?.('t.room', options)]);
    await admin.openRoom?.('t.room', options);
    expect(server.dispatches).toEqual([automatic, captions, voice]);
    expect(server.created).toEqual([]);
  });

  it('leaves a running meeting alone', async () => {
    server.open = true;
    server.people = [{ kind: 0 }];
    await admin.openRoom?.('t.room', options);
    expect(server.dispatches).toEqual([]);
    expect(server.created).toEqual([]);
  });
});
