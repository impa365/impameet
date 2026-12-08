'use client';

/** Local microphone gain applied to the published track (program and recording). */
export const MIC_GAIN_MIN = 0;
export const MIC_GAIN_MAX = 2;
export const MIC_GAIN_DEFAULT = 1;
export const MIC_GAIN_KEY = 'impa.studio.micGain';

/** Clamps a raw gain to 0–200%; invalid values fall back to unity. */
export function clampMicGain(raw: number): number {
  if (!Number.isFinite(raw)) return MIC_GAIN_DEFAULT;
  return Math.min(MIC_GAIN_MAX, Math.max(MIC_GAIN_MIN, raw));
}

/** 0–200 for the slider and announcements. */
export function micGainPercent(gain: number): number {
  return Math.round(clampMicGain(gain) * 100);
}

/** Slider percent → gain. */
export function micGainFromPercent(percent: number): number {
  return clampMicGain(percent / 100);
}

/** Gain in dB for the readout: 100% = 0 dB, 0% = -∞. */
export function micGainDb(gain: number): number {
  const value = clampMicGain(gain);
  if (value <= 0) return Number.NEGATIVE_INFINITY;
  return 20 * Math.log10(value);
}

export function loadMicGain(): number {
  if (typeof window === 'undefined') return MIC_GAIN_DEFAULT;
  try {
    const raw = window.localStorage.getItem(MIC_GAIN_KEY);
    return raw === null ? MIC_GAIN_DEFAULT : clampMicGain(Number(raw));
  } catch {
    return MIC_GAIN_DEFAULT;
  }
}

export function saveMicGain(gain: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(MIC_GAIN_KEY, String(clampMicGain(gain)));
  } catch {
    /* private mode: the in-memory value still works */
  }
}
