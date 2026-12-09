import { mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Sql } from '@/server/db';
import {
  MAX_STUDIO_MEDIA_BYTES,
  assertMediaName,
  detectStudioMediaMime,
  pruneStudioMedia,
  studioMediaFileName,
  studioMediaPath,
  studioMediaUrl,
  validStudioMediaSignature,
} from '@/server/studio-media/service';

const ROOM = { id: '11111111-1111-4111-8111-111111111111', slug: 'live' };
const SECRET = 'a-very-long-test-secret-0123456789';
const ID = '22222222-2222-4222-8222-222222222222';

interface FakeRow {
  id: string;
  fileName: string;
  createdAt: Date;
}

/** Answers the three queries the cleanup makes; enough to exercise the file side. */
function fakeSql(options: { rows: FakeRow[]; used: Set<string> }) {
  const deleted: string[] = [];
  const fn = (strings: TemplateStringsArray, ...values: unknown[]) => {
    const query = strings.join('?');
    if (query.includes('where created_at <')) {
      const cutoff = (values[0] as Date).getTime();
      return Promise.resolve(options.rows.filter((row) => row.createdAt.getTime() < cutoff));
    }
    if (query.includes('from rooms')) {
      const needle = String(values[0]).replaceAll('%', '');
      return Promise.resolve(options.used.has(needle) ? [{ ok: 1 }] : []);
    }
    if (query.trimStart().startsWith('delete from studio_media')) {
      const id = String(values[0]);
      const index = options.rows.findIndex((row) => row.id === id);
      if (index >= 0) options.rows.splice(index, 1);
      deleted.push(id);
      return Promise.resolve([]);
    }
    if (query.includes('select file_name as')) {
      return Promise.resolve(options.rows.map((row) => ({ fileName: row.fileName })));
    }
    return Promise.resolve([]);
  };
  return { sql: fn as unknown as Sql, deleted };
}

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

  it('expires unreferenced uploads and sweeps old orphan files', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'studio-media-'));
    const now = Date.UTC(2026, 11, 9, 12);
    const day = 24 * 60 * 60_000;
    const oldId = '33333333-3333-4333-8333-333333333333';
    const keptId = '44444444-4444-4444-8444-444444444444';
    const orphanOld = '55555555-5555-4555-8555-555555555555';
    const orphanNew = '66666666-6666-4666-8666-666666666666';
    const rows: FakeRow[] = [
      { id: oldId, fileName: `${oldId}.mp4`, createdAt: new Date(now - 40 * day) },
      { id: keptId, fileName: `${keptId}.webm`, createdAt: new Date(now - 40 * day) },
    ];
    await writeFile(path.join(dir, `${oldId}.mp4`), 'old');
    await writeFile(path.join(dir, `${keptId}.webm`), 'kept');
    await writeFile(path.join(dir, `${orphanOld}.mp4`), 'orphan');
    await writeFile(path.join(dir, `${orphanNew}.webm`), 'fresh');
    const oldMtime = new Date(now - 3 * 60 * 60_000);
    await utimes(path.join(dir, `${orphanOld}.mp4`), oldMtime, oldMtime);
    const fake = fakeSql({ rows, used: new Set([keptId]) });
    try {
      const result = await pruneStudioMedia(fake.sql, dir, now);
      expect(result).toEqual({ removed: 1, orphans: 1 });
      expect(fake.deleted).toEqual([oldId]);
      expect((await readdir(dir)).sort()).toEqual([`${keptId}.webm`, `${orphanNew}.webm`].sort());
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
