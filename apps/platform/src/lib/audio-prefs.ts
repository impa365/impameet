import type { AudioCaptureOptions } from 'livekit-client';

/** How this browser captures the microphone, kept between calls. */
export interface AudioPrefs {
  noiseSuppression: boolean;
  echoCancellation: boolean;
  autoGainControl: boolean;
  /** Removes coughs, typing and traffic with a model that runs in the browser (a download). */
  noiseFilter: boolean;
  /** Hold Space to talk, release to mute. */
  pushToTalk: boolean;
}

export const AUDIO_PREFS_KEY = 'impa-audio';
/** Same-tab notification; other tabs arrive through the storage event. */
export const AUDIO_PREFS_EVENT = 'impa-audio-prefs';

export const DEFAULT_AUDIO_PREFS: AudioPrefs = {
  noiseSuppression: true,
  echoCancellation: true,
  autoGainControl: true,
  noiseFilter: false,
  pushToTalk: false,
};

const BOOLEAN_KEYS = [
  'noiseSuppression',
  'echoCancellation',
  'autoGainControl',
  'noiseFilter',
  'pushToTalk',
] as const;

/** Missing or corrupt values fall back to the browser-friendly defaults. */
export function parseAudioPrefs(raw: string | null): AudioPrefs {
  if (!raw) return DEFAULT_AUDIO_PREFS;
  try {
    const data = JSON.parse(raw) as Record<string, unknown>;
    const prefs: AudioPrefs = { ...DEFAULT_AUDIO_PREFS };
    for (const key of BOOLEAN_KEYS) {
      if (typeof data[key] === 'boolean') prefs[key] = data[key] as boolean;
    }
    return prefs;
  } catch {
    return DEFAULT_AUDIO_PREFS;
  }
}

/** Constraints shared by the green-room preview, push-to-talk and the live microphone. */
export function audioCaptureOptions(prefs: AudioPrefs, deviceId?: string): AudioCaptureOptions {
  return {
    ...(deviceId && deviceId !== 'default' ? { deviceId } : {}),
    noiseSuppression: prefs.noiseSuppression,
    echoCancellation: prefs.echoCancellation,
    autoGainControl: prefs.autoGainControl,
  };
}

export function loadAudioPrefs(): AudioPrefs {
  if (typeof window === 'undefined') return DEFAULT_AUDIO_PREFS;
  try {
    return parseAudioPrefs(window.localStorage.getItem(AUDIO_PREFS_KEY));
  } catch {
    // Storage can be unavailable (private mode, blocked cookies): defaults still work.
    return DEFAULT_AUDIO_PREFS;
  }
}

export function saveAudioPrefs(prefs: AudioPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(AUDIO_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* The call keeps the in-memory value even when it cannot be saved. */
  }
  window.dispatchEvent(new CustomEvent<AudioPrefs>(AUDIO_PREFS_EVENT, { detail: prefs }));
}

export function subscribeAudioPrefs(listener: (prefs: AudioPrefs) => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const onCustom = (event: Event) => {
    const detail = (event as CustomEvent<AudioPrefs>).detail;
    listener(detail ?? loadAudioPrefs());
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === AUDIO_PREFS_KEY) listener(loadAudioPrefs());
  };
  window.addEventListener(AUDIO_PREFS_EVENT, onCustom);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(AUDIO_PREFS_EVENT, onCustom);
    window.removeEventListener('storage', onStorage);
  };
}

/** Space alone is push-to-talk; with a modifier it belongs to a shortcut or the page. */
export function isPushToTalkKey(
  event: Pick<KeyboardEvent, 'code' | 'repeat' | 'ctrlKey' | 'metaKey' | 'altKey'>,
): boolean {
  return event.code === 'Space' && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey;
}
