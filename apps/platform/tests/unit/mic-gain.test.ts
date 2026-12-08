import { describe, expect, it } from 'vitest';
import {
  MIC_GAIN_DEFAULT,
  MIC_GAIN_MAX,
  clampMicGain,
  micGainDb,
  micGainFromPercent,
  micGainPercent,
} from '@/lib/mic-gain';

describe('studio microphone gain', () => {
  it('clamps to 0–200% and round-trips percents', () => {
    expect(clampMicGain(-1)).toBe(0);
    expect(clampMicGain(3)).toBe(MIC_GAIN_MAX);
    expect(clampMicGain(Number.NaN)).toBe(MIC_GAIN_DEFAULT);
    expect(micGainPercent(1.5)).toBe(150);
    expect(micGainFromPercent(200)).toBe(2);
    expect(micGainFromPercent(50)).toBe(0.5);
  });

  it('reads the gain in dB', () => {
    expect(micGainDb(1)).toBe(0);
    expect(micGainDb(0.5)).toBeCloseTo(-6.02, 2);
    expect(micGainDb(0)).toBe(Number.NEGATIVE_INFINITY);
  });
});
