import { describe, expect, it } from 'vitest';
import {
  DEFAULT_AUDIO_PREFS,
  audioCaptureOptions,
  isPushToTalkKey,
  parseAudioPrefs,
} from '@/lib/audio-prefs';

const key = (patch: Partial<KeyboardEvent> = {}) =>
  ({
    code: 'Space',
    repeat: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    ...patch,
  }) as Pick<KeyboardEvent, 'code' | 'repeat' | 'ctrlKey' | 'metaKey' | 'altKey'>;

describe('audio preferences', () => {
  it('falls back to the defaults on missing or broken data', () => {
    expect(parseAudioPrefs(null)).toEqual(DEFAULT_AUDIO_PREFS);
    expect(parseAudioPrefs('{oops')).toEqual(DEFAULT_AUDIO_PREFS);
    expect(parseAudioPrefs('{"pushToTalk": "yes"}')).toEqual(DEFAULT_AUDIO_PREFS);
  });

  it('keeps each saved boolean and ignores unknown keys', () => {
    expect(
      parseAudioPrefs(
        '{"noiseSuppression": false, "echoCancellation": false, "autoGainControl": true, "noiseFilter": true, "pushToTalk": true, "other": 1}',
      ),
    ).toEqual({
      noiseSuppression: false,
      echoCancellation: false,
      autoGainControl: true,
      noiseFilter: true,
      pushToTalk: true,
    });
  });

  it('maps the preferences to capture constraints, with or without a device', () => {
    const prefs = {
      noiseSuppression: false,
      echoCancellation: true,
      autoGainControl: false,
      noiseFilter: true,
      pushToTalk: true,
    };
    expect(audioCaptureOptions(prefs)).toEqual({
      noiseSuppression: false,
      echoCancellation: true,
      autoGainControl: false,
    });
    expect(audioCaptureOptions(prefs, 'mic-1')).toEqual({
      deviceId: 'mic-1',
      noiseSuppression: false,
      echoCancellation: true,
      autoGainControl: false,
    });
    expect(audioCaptureOptions(prefs, 'default')).not.toHaveProperty('deviceId');
  });

  it('treats only a bare Space as push-to-talk', () => {
    expect(isPushToTalkKey(key())).toBe(true);
    expect(isPushToTalkKey(key({ repeat: true }))).toBe(false);
    expect(isPushToTalkKey(key({ ctrlKey: true }))).toBe(false);
    expect(isPushToTalkKey(key({ metaKey: true }))).toBe(false);
    expect(isPushToTalkKey(key({ altKey: true }))).toBe(false);
    expect(isPushToTalkKey(key({ code: 'KeyD' }))).toBe(false);
  });
});
