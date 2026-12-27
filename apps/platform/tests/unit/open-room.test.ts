import { beforeEach, describe, expect, it, vi } from 'vitest';
import { liveKitAdmin } from '@/server/livekit-admin';

const server = vi.hoisted(() => ({ open: [] as string[], created: [] as unknown[] }));
vi.mock('livekit-server-sdk', async (original) => ({
  ...(await original<typeof import('livekit-server-sdk')>()),
  AgentDispatchClient: class {},
  RoomServiceClient: class {
    async listRooms(names: string[]) {
      return server.open.filter((name) => names.includes(name)).map((name) => ({ name }));
    }
    async createRoom(options: unknown) {
      server.created.push(options);
    }
  },
}));

const admin = liveKitAdmin('https://lk.test', 'key', 'secret');
const options = { metadata: '{}', maxParticipants: 20, agents: [{ agentName: 'kaiser', metadata: 'm' }] };

beforeEach(() => {
  server.open = [];
  server.created = [];
});

describe('openRoom', () => {
  it('creates the room with its agents', async () => {
    await admin.openRoom?.('t.room', options);
    expect(server.created).toMatchObject([
      {
        name: 't.room',
        metadata: '{}',
        maxParticipants: 20,
        agents: [{ agentName: 'kaiser', metadata: 'm' }],
      },
    ]);
  });

  it('leaves an open room alone', async () => {
    server.open = ['t.room'];
    await admin.openRoom?.('t.room', options);
    expect(server.created).toEqual([]);
  });
});
