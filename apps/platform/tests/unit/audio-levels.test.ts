import { describe, expect, it } from 'vitest';
import { AUDIO_FLOOR_DB, audioPercent, formatDb, rmsToDb } from '@/lib/audio-levels';

describe('audio levels', () => {
  it('converts linear RMS to dBFS with a floor', () => {
    expect(rmsToDb(1)).toBe(0);
    expect(rmsToDb(0.5)).toBeCloseTo(-6.02, 2);
    expect(rmsToDb(0)).toBe(AUDIO_FLOOR_DB);
    expect(rmsToDb(0.000_001)).toBe(AUDIO_FLOOR_DB);
  });

  it('maps dBFS to the meter scale', () => {
    expect(audioPercent(AUDIO_FLOOR_DB)).toBe(0);
    expect(audioPercent(-30)).toBe(50);
    expect(audioPercent(0)).toBe(100);
    expect(audioPercent(6)).toBe(100);
  });

  it('formats silence and normal readings', () => {
    expect(formatDb(AUDIO_FLOOR_DB)).toBe('-∞');
    expect(formatDb(-18.4)).toBe('-18');
    expect(formatDb(0)).toBe('0');
  });
});
