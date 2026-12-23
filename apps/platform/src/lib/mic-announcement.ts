export type MeterState = 'waiting' | 'ok' | 'silent';

/**
 * What a screen reader should hear about the microphone. Pauses in speech are not news: once the
 * microphone was heard it stays "working", and "no signal" is only said when it never was.
 */
export function micAnnouncement(announced: MeterState | null, state: MeterState): MeterState | null {
  if (state === 'waiting') return null;
  return announced === 'ok' ? 'ok' : state;
}
