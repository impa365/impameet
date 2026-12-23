import { describe, expect, it } from 'vitest';
import type { LiveParticipant, LiveRoom } from '@/server/livekit-admin';
import { EMPTY_ROOM_TTL_MS, closeEmptyRooms } from '@/server/rooms/janitor';

const person = (identity: string, isAgent = false): LiveParticipant => ({
  identity,
  name: identity,
  role: 'participant',
  isAgent,
  handRaised: false,
  audioTrackSids: [],
  audioMuted: false,
  joinedAt: 0,
});

class Rooms {
  rooms: LiveRoom[] = [];
  people = new Map<string, LiveParticipant[]>();
  deleted: string[] = [];
  unreadable = false;

  async listRooms(): Promise<LiveRoom[]> {
    return this.rooms;
  }

  async listParticipants(name: string): Promise<LiveParticipant[]> {
    if (this.unreadable) throw new Error('LiveKit down');
    return this.people.get(name) ?? [];
  }

  async deleteRoom(name: string): Promise<void> {
    this.deleted.push(name);
    this.rooms = this.rooms.filter((r) => r.name !== name);
  }
}

const room = (name: string, participants: number): LiveRoom => ({ name, participants, createdAt: 0 });

describe('empty room janitor', () => {
  it('closes a room after ten minutes without people and lets the link open a new one later', async () => {
    const admin = new Rooms();
    admin.rooms = [room('t1.sala', 0)];
    const since = new Map<string, number>();
    const start = 1_000_000;

    expect(await closeEmptyRooms(admin, since, start)).toEqual([]);
    expect(await closeEmptyRooms(admin, since, start + EMPTY_ROOM_TTL_MS - 1)).toEqual([]);
    expect(await closeEmptyRooms(admin, since, start + EMPTY_ROOM_TTL_MS)).toEqual(['t1.sala']);
    expect(admin.deleted).toEqual(['t1.sala']);
    expect(since.has('t1.sala')).toBe(false);
  });

  it('hands the closed room to the callback that changes its access', async () => {
    const admin = new Rooms();
    admin.rooms = [room('t1.sala', 0)];
    const since = new Map<string, number>();
    const closed: string[] = [];
    await closeEmptyRooms(admin, since, 0, async (name) => {
      closed.push(name);
    });
    await closeEmptyRooms(admin, since, EMPTY_ROOM_TTL_MS, async (name) => {
      closed.push(name);
    });
    expect(closed).toEqual(['t1.sala']);
  });

  it('keeps counting while somebody is in the room', async () => {
    const admin = new Rooms();
    admin.rooms = [room('t1.sala', 1)];
    admin.people.set('t1.sala', [person('u-1')]);
    const since = new Map<string, number>();
    await closeEmptyRooms(admin, since, 0);
    await closeEmptyRooms(admin, since, EMPTY_ROOM_TTL_MS * 2);
    expect(since.get('t1.sala')).toBeUndefined();
    expect(admin.deleted).toEqual([]);
  });

  it('does not let an agent, captions worker or Egress keep the room alive', async () => {
    const admin = new Rooms();
    admin.rooms = [room('t1.sala', 2)];
    admin.people.set('t1.sala', [person('agent-AJ_1', true), person('EG_recording')]);
    const since = new Map<string, number>();
    await closeEmptyRooms(admin, since, 0);
    expect(await closeEmptyRooms(admin, since, EMPTY_ROOM_TTL_MS)).toEqual(['t1.sala']);
  });

  it('never closes a room when LiveKit cannot say who is inside', async () => {
    const admin = new Rooms();
    admin.rooms = [room('t1.sala', 1)];
    admin.unreadable = true;
    const since = new Map<string, number>();
    await closeEmptyRooms(admin, since, 0);
    await closeEmptyRooms(admin, since, EMPTY_ROOM_TTL_MS * 2);
    expect(admin.deleted).toEqual([]);
  });

  it('does not close a room someone joined right before the deadline', async () => {
    const admin = new Rooms();
    admin.rooms = [room('t1.sala', 0)];
    const since = new Map<string, number>([['t1.sala', 0]]);
    // The room count is stale (0), but a person is there when the janitor looks again.
    admin.people.set('t1.sala', [person('u-1')]);
    expect(await closeEmptyRooms(admin, since, EMPTY_ROOM_TTL_MS)).toEqual([]);
    expect(admin.deleted).toEqual([]);
  });
});
