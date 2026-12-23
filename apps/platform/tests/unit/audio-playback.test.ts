import { readFileSync } from 'node:fs';
import { Room } from 'livekit-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createPlaybackContext,
  isPlaybackBlocked,
  unlockPlayback,
  watchPlayback,
} from '@/lib/audio-playback';

class FakeContext extends EventTarget {
  state = 'suspended';
  destination = {};
  /** The browser refuses to start until a gesture: the promise stays pending, as in Chrome. */
  allowed = false;
  resume = vi.fn(() => {
    if (!this.allowed) return new Promise<void>(() => undefined);
    this.become('running');
    return Promise.resolve();
  });
  close = vi.fn(async () => undefined);
  become(state: string) {
    this.state = state;
    this.dispatchEvent(new Event('statechange'));
  }
}

const withContext = (context: FakeContext) =>
  new Room({ webAudioMix: { audioContext: context as unknown as AudioContext } });

beforeEach(() => {
  vi.stubGlobal('window', { AudioContext: FakeContext });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('audio playback', () => {
  it('stays blocked while the context is suspended, even when LiveKit says audio plays', async () => {
    const room = withContext(new FakeContext());
    await room.startAudio();
    expect(room.canPlaybackAudio).toBe(true);
    expect(isPlaybackBlocked(room)).toBe(true);
  });

  it('unblocks once a gesture gets the context running', async () => {
    const context = new FakeContext();
    const room = withContext(context);
    const seen: boolean[] = [];
    const stop = watchPlayback(room, (blocked) => seen.push(blocked));
    await room.startAudio();
    expect(seen.at(-1)).toBe(true);

    context.allowed = true;
    unlockPlayback(room);
    expect(seen.at(-1)).toBe(false);
    stop();
  });

  it('notices and recovers from an iOS interruption in the middle of the call', () => {
    const context = new FakeContext();
    context.state = 'running';
    const room = withContext(context);
    const seen: boolean[] = [];
    const stop = watchPlayback(room, (blocked) => seen.push(blocked));
    context.become('interrupted');
    expect(seen).toEqual([false, true]);

    context.allowed = true;
    unlockPlayback(room);
    expect(seen.at(-1)).toBe(false);

    stop();
    const count = seen.length;
    context.become('suspended');
    expect(seen).toHaveLength(count);
  });

  it('starts the context right away and tolerates browsers without one', () => {
    const context = createPlaybackContext() as unknown as FakeContext;
    expect(context.resume).toHaveBeenCalledOnce();
    vi.stubGlobal('window', {});
    expect(createPlaybackContext()).toBeUndefined();
  });
});

describe('MeetRoom', () => {
  it('plays remote audio on both the studio guest screen and the ordinary one', () => {
    const source = readFileSync(new URL('../../src/components/meet/MeetRoom.tsx', import.meta.url), 'utf8');
    const guest = source.indexOf('if (studioGuestMode) {');
    const ordinary = source.indexOf('\n  return (', guest);
    expect(guest).toBeGreaterThan(0);
    expect(source.slice(guest, ordinary).match(/<RoomAudio \/>/g)).toHaveLength(1);
    expect(source.slice(ordinary).match(/<RoomAudio \/>/g)).toHaveLength(1);
  });
});
