import 'server-only';
import { liveDeps } from '../live/client';
import { settleLives } from '../live/service';
import { recordingDeps } from '../recordings/client';
import { settleAll } from '../recordings/service';
import { pruneStudioMedia, studioMediaDir } from '../studio-media/service';
import { settleStudioPlaylists } from '../studio/service';
import { storageDeps } from './client';
import { storageTick } from './service';

const TICK_MS = 30_000;
const MEDIA_CLEANUP_MS = 60 * 60_000;
const PLAYLIST_TICK_MS = 5_000;
let started = false;
let running = false;
let playlistRunning = false;
let lastMediaCleanup = 0;

/** The clock for finished recordings, storage delivery, media expiry and server-side playlists. */
export function startStorageWorker(): void {
  if (started) return;
  started = true;
  const playlistTick = async () => {
    if (playlistRunning) return;
    playlistRunning = true;
    try {
      const deps = liveDeps();
      await settleStudioPlaylists(deps.sql, deps.lk).catch(() => undefined);
    } catch {
      // A database or network hiccup: try again on the next tick.
    } finally {
      playlistRunning = false;
    }
  };
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const recorder = recordingDeps();
      if (!recorder) return;
      await settleAll(recorder).catch(() => undefined);
      await settleLives(liveDeps()).catch(() => undefined);
      if (Date.now() - lastMediaCleanup > MEDIA_CLEANUP_MS) {
        lastMediaCleanup = Date.now();
        await pruneStudioMedia(recorder.sql, studioMediaDir(recorder.recordingsDir)).catch(() => undefined);
      }
      while ((await storageTick(storageDeps())) > 0) {
        // Keep going while there is work; the next tick picks up anything new.
      }
    } catch {
      // A database or network hiccup: try again on the next tick.
    } finally {
      running = false;
    }
  };
  setTimeout(() => void tick(), 15_000).unref?.();
  setInterval(() => void tick(), TICK_MS).unref?.();
  setTimeout(() => void playlistTick(), 5_000).unref?.();
  setInterval(() => void playlistTick(), PLAYLIST_TICK_MS).unref?.();
}
