'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Broadcast-style audio levels shared by every meter on the page.
 *
 * One AudioContext and one animation loop serve all tracks. Components subscribe with
 * `subscribeAudioLevel` (or the React hooks below) and receive a smoothed RMS level plus a
 * peak that holds for a moment, in dBFS.
 */

export const AUDIO_FLOOR_DB = -60;
export const AUDIO_CLIP_DB = -1;
const PEAK_HOLD_MS = 1200;
const CLIP_HOLD_MS = 2000;
const RELEASE_DB_PER_SECOND = 24;
const EMIT_INTERVAL_MS = 50;

export interface AudioReading {
  /** Smoothed RMS in dBFS, clamped between -60 and 0. */
  db: number;
  /** Peak in dBFS, held briefly before falling. */
  peakDb: number;
  /** Linear RMS (0..1), useful for comparing channels. */
  rms: number;
  /** The analyser is running and the track is not muted. */
  live: boolean;
  /** A peak above -1 dBFS was seen in the last two seconds. */
  clipping: boolean;
}

export const SILENT_AUDIO: AudioReading = Object.freeze({
  db: AUDIO_FLOOR_DB,
  peakDb: AUDIO_FLOOR_DB,
  rms: 0,
  live: false,
  clipping: false,
});

/** Linear RMS → dBFS, with silence pinned at the floor. */
export function rmsToDb(rms: number): number {
  if (!Number.isFinite(rms) || rms <= 0) return AUDIO_FLOOR_DB;
  return Math.max(AUDIO_FLOOR_DB, Math.min(0, 20 * Math.log10(rms)));
}

/** 0–100 position on the meter for a dBFS value. */
export function audioPercent(db: number): number {
  if (!Number.isFinite(db)) return 0;
  const clamped = Math.max(AUDIO_FLOOR_DB, Math.min(0, db));
  return ((clamped - AUDIO_FLOOR_DB) / -AUDIO_FLOOR_DB) * 100;
}

/** Compact readout: 0, -18, -∞. */
export function formatDb(db: number): string {
  if (!Number.isFinite(db) || db <= AUDIO_FLOOR_DB) return '-∞';
  return String(Math.round(db));
}

type Listener = (reading: AudioReading) => void;

interface Entry {
  track: MediaStreamTrack;
  source: MediaStreamAudioSourceNode;
  analyser: AnalyserNode;
  samples: Float32Array<ArrayBuffer>;
  listeners: Set<Listener>;
  db: number;
  peakDb: number;
  peakAt: number;
  clippedAt: number;
  lastEmit: number;
}

let context: AudioContext | null = null;
const entries = new Map<MediaStreamTrack, Entry>();
let frame = 0;
let lastFrame = 0;

function audioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const candidate = window as Window & {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return candidate.AudioContext ?? candidate.webkitAudioContext ?? null;
}

function ensureContext(): AudioContext | null {
  if (context) return context;
  const Constructor = audioContextConstructor();
  if (!Constructor) return null;
  try {
    context = new Constructor();
  } catch {
    return null;
  }
  // iOS/Safari keeps the context suspended until a gesture; resume on the next one.
  const resume = () => {
    void context?.resume().catch(() => undefined);
  };
  window.addEventListener('pointerdown', resume, { passive: true });
  window.addEventListener('keydown', resume);
  void context.resume().catch(() => undefined);
  return context;
}

function readingOf(entry: Entry, live: boolean, now: number): AudioReading {
  return {
    db: live ? entry.db : AUDIO_FLOOR_DB,
    peakDb: live ? entry.peakDb : AUDIO_FLOOR_DB,
    rms: live ? 10 ** (entry.db / 20) : 0,
    live,
    clipping: live && now - entry.clippedAt < CLIP_HOLD_MS,
  };
}

function tick(now: number) {
  frame = requestAnimationFrame(tick);
  const delta = Math.min(0.1, Math.max(0.001, (now - lastFrame) / 1000));
  lastFrame = now;
  const running = context?.state === 'running';

  for (const entry of entries.values()) {
    // Samples decide silence: a local track can report `muted` while the publication is live.
    const live = running && entry.track.readyState === 'live';
    let peakDb = AUDIO_FLOOR_DB;

    if (live) {
      entry.analyser.getFloatTimeDomainData(entry.samples);
      let sum = 0;
      let peak = 0;
      for (let index = 0; index < entry.samples.length; index += 1) {
        const sample = entry.samples[index];
        sum += sample * sample;
        const absolute = Math.abs(sample);
        if (absolute > peak) peak = absolute;
      }
      const nextDb = rmsToDb(Math.sqrt(sum / entry.samples.length));
      // Fast attack, slow release: the meter follows speech without flickering.
      entry.db = nextDb >= entry.db ? nextDb : Math.max(nextDb, entry.db - RELEASE_DB_PER_SECOND * delta);
      peakDb = rmsToDb(peak);
      if (peakDb >= entry.peakDb) {
        entry.peakDb = peakDb;
        entry.peakAt = now;
      } else if (now - entry.peakAt > PEAK_HOLD_MS) {
        entry.peakDb = Math.max(peakDb, entry.peakDb - RELEASE_DB_PER_SECOND * delta);
      }
      if (peakDb >= AUDIO_CLIP_DB) entry.clippedAt = now;
    } else {
      entry.db = AUDIO_FLOOR_DB;
      entry.peakDb = AUDIO_FLOOR_DB;
    }

    if (now - entry.lastEmit < EMIT_INTERVAL_MS) continue;
    entry.lastEmit = now;
    const reading = readingOf(entry, live, now);
    for (const listener of entry.listeners) listener(reading);
  }
}

function startLoop() {
  if (frame || typeof window === 'undefined') return;
  lastFrame = performance.now();
  frame = requestAnimationFrame(tick);
}

function stopLoopIfEmpty() {
  if (entries.size > 0 || !frame) return;
  cancelAnimationFrame(frame);
  frame = 0;
}

/** Subscribes to a live microphone (or any audio MediaStreamTrack). Returns the cleanup. */
export function subscribeAudioLevel(track: MediaStreamTrack, listener: Listener): () => void {
  const audio = ensureContext();
  if (!audio || track.readyState === 'ended') return () => undefined;

  let entry = entries.get(track);
  if (!entry) {
    let source: MediaStreamAudioSourceNode;
    try {
      source = audio.createMediaStreamSource(new MediaStream([track]));
    } catch {
      return () => undefined;
    }
    const analyser = audio.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0;
    source.connect(analyser);
    entry = {
      track,
      source,
      analyser,
      samples: new Float32Array(analyser.fftSize),
      listeners: new Set(),
      db: AUDIO_FLOOR_DB,
      peakDb: AUDIO_FLOOR_DB,
      peakAt: 0,
      clippedAt: 0,
      lastEmit: 0,
    };
    entries.set(track, entry);
  }

  entry.listeners.add(listener);
  listener(readingOf(entry, false, performance.now()));
  startLoop();

  return () => {
    const current = entries.get(track);
    if (!current) return;
    current.listeners.delete(listener);
    if (current.listeners.size > 0) return;
    current.source.disconnect();
    current.analyser.disconnect();
    entries.delete(track);
    stopLoopIfEmpty();
  };
}

function sameReading(a: AudioReading, b: AudioReading): boolean {
  return (
    Math.abs(a.db - b.db) < 0.05 &&
    Math.abs(a.peakDb - b.peakDb) < 0.05 &&
    a.live === b.live &&
    a.clipping === b.clipping
  );
}

/** React hook for one track. */
export function useAudioLevel(track: MediaStreamTrack | null | undefined, enabled = true): AudioReading {
  const [reading, setReading] = useState<AudioReading>(SILENT_AUDIO);
  useEffect(() => {
    if (!track || !enabled || track.readyState === 'ended') {
      setReading(SILENT_AUDIO);
      return;
    }
    return subscribeAudioLevel(track, (next) => {
      setReading((previous) => (sameReading(previous, next) ? previous : next));
    });
  }, [track, enabled]);
  return reading;
}

/** React hook for the loudest of several tracks (the program bus). */
export function useCombinedAudioLevel(tracks: (MediaStreamTrack | null | undefined)[]): AudioReading {
  const [reading, setReading] = useState<AudioReading>(SILENT_AUDIO);
  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;
  const key = tracks
    .map((track) => track?.id ?? '')
    .filter(Boolean)
    .join('|');

  useEffect(() => {
    const list = new Map<string, MediaStreamTrack>();
    for (const track of tracksRef.current) {
      if (track && track.readyState !== 'ended') list.set(track.id, track);
    }
    if (list.size === 0) {
      setReading(SILENT_AUDIO);
      return;
    }
    const latest = new Map<string, AudioReading>();
    const unsubs = [...list.entries()].map(([id, track]) =>
      subscribeAudioLevel(track, (next) => {
        latest.set(id, next);
        let best = SILENT_AUDIO;
        for (const item of latest.values()) if (item.rms > best.rms) best = item;
        setReading((previous) => (sameReading(previous, best) ? previous : best));
      }),
    );
    return () => {
      for (const unsubscribe of unsubs) unsubscribe();
    };
  }, [key]);

  return reading;
}
