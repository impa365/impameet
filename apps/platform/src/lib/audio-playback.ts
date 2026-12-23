import { type Room, RoomEvent } from 'livekit-client';

/** iOS also reports `interrupted` (phone call, Siri), which TypeScript's DOM types leave out. */
const isRunning = (context: AudioContext | undefined) => !context || context.state === 'running';

/**
 * The context every remote voice is mixed in. Call it from the click that joins the call: a
 * context born inside a gesture starts running, one born after the network round trip may not.
 */
export function createPlaybackContext(): AudioContext | undefined {
  if (typeof window === 'undefined' || !window.AudioContext) return undefined;
  try {
    const context = new window.AudioContext({ latencyHint: 'interactive' });
    void context.resume().catch(() => undefined);
    return context;
  } catch {
    return undefined;
  }
}

/** The context handed to the room through `webAudioMix`, if any. */
export function playbackContext(room: Room): AudioContext | undefined {
  const mix = room.options.webAudioMix;
  return typeof mix === 'object' ? mix.audioContext : undefined;
}

/**
 * Whether this browser is really silent. `room.canPlaybackAudio` alone is not enough: with
 * `webAudioMix`, LiveKit reports playback as allowed as soon as the (muted) audio elements play,
 * even while the context that makes the sound is still suspended.
 */
export function isPlaybackBlocked(room: Room): boolean {
  return !room.canPlaybackAudio || !isRunning(playbackContext(room));
}

/** Starts or resumes remote audio. Must run synchronously inside the gesture that calls it. */
export function unlockPlayback(room: Room): void {
  const context = playbackContext(room);
  if (context && context.state !== 'running' && context.state !== 'closed') {
    void context.resume().catch(() => undefined);
  }
  void room.startAudio().catch(() => undefined);
}

/** Reports the blocked state now and on every change. Returns the unsubscribe function. */
export function watchPlayback(room: Room, onChange: (blocked: boolean) => void): () => void {
  const context = playbackContext(room);
  const update = () => onChange(isPlaybackBlocked(room));
  update();
  room.on(RoomEvent.AudioPlaybackStatusChanged, update);
  context?.addEventListener('statechange', update);
  return () => {
    room.off(RoomEvent.AudioPlaybackStatusChanged, update);
    context?.removeEventListener('statechange', update);
  };
}
