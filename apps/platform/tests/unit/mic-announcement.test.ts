import { describe, expect, it } from 'vitest';
import { micAnnouncement } from '@/lib/mic-announcement';

describe('microphone announcement', () => {
  it('says there is no signal when the microphone was never heard', () => {
    expect(micAnnouncement(null, 'silent')).toBe('silent');
    expect(micAnnouncement('silent', 'ok')).toBe('ok');
  });

  it('does not repeat the news on every pause in speech', () => {
    expect(micAnnouncement('ok', 'silent')).toBe('ok');
    expect(micAnnouncement('ok', 'ok')).toBe('ok');
  });

  it('starts over with another microphone', () => {
    expect(micAnnouncement('ok', 'waiting')).toBeNull();
  });
});
