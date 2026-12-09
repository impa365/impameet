import { describe, expect, it } from 'vitest';
import {
  MAX_STUDIO_MEDIA_BYTES,
  assertMediaName,
  detectStudioMediaMime,
  studioMediaFileName,
  studioMediaPath,
  studioMediaUrl,
  validStudioMediaSignature,
} from '@/server/studio-media/service';

const ROOM = { id: '11111111-1111-4111-8111-111111111111', slug: 'live' };
const SECRET = 'a-very-long-test-secret-0123456789';
const ID = '22222222-2222-4222-8222-222222222222';

describe('studio media', () => {
  it('detects MP4 and WebM from the bytes', () => {
    const mp4 = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
    expect(detectStudioMediaMime(mp4)).toBe('video/mp4');
    expect(detectStudioMediaMime(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1]))).toBe('video/webm');
    expect(detectStudioMediaMime(new Uint8Array([1, 2, 3, 4]))).toBeNull();
  });

  it('builds and verifies a signed URL for a media file', () => {
    const url = studioMediaUrl(SECRET, ROOM, ID, 1_000_000);
    const parsed = new URL(url, 'https://meet.test');
    expect(parsed.pathname).toBe(`/api/rooms/live/media/${ID}`);
    const exp = parsed.searchParams.get('exp');
    const sig = parsed.searchParams.get('sig');
    expect(validStudioMediaSignature(SECRET, ROOM, ID, exp, sig, 1_000_000)).toBe(true);
    expect(validStudioMediaSignature(SECRET, ROOM, ID, exp, sig, 10_000_000_000)).toBe(false);
    expect(validStudioMediaSignature('other', ROOM, ID, exp, sig, 1_000_000)).toBe(false);
  });

  it('keeps file names inside the media directory', () => {
    const file = studioMediaFileName(ID, 'video/mp4');
    expect(file).toBe(`${ID}.mp4`);
    expect(studioMediaPath('/media', file)).toContain(file);
    for (const bad of ['../etc/passwd', `${ID}.avi`, 'x.mp4', '']) {
      expect(() => studioMediaPath('/media', bad)).toThrow();
    }
    expect(MAX_STUDIO_MEDIA_BYTES).toBe(200 * 1024 * 1024);
    expect(assertMediaName('  Vinheta  ')).toBe('Vinheta');
  });
});
