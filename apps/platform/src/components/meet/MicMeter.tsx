'use client';

import { useEffect, useRef, useState } from 'react';
import { useT } from '@/i18n/client';
import { type MeterState, micAnnouncement } from '@/lib/mic-announcement';

/** Speech peaks around -20 dBFS; below -60 is treated as silence. */
function levelOf(samples: Float32Array): number {
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  const rms = Math.sqrt(sum / samples.length);
  const db = 20 * Math.log10(rms + 1e-8);
  return Math.max(0, Math.min(1, (db + 60) / 50));
}

/**
 * Live microphone level, so people can see whether their voice is actually being captured.
 * Shows "no signal" after a couple of seconds of silence instead of failing silently.
 */
export function MicMeter({
  track,
  label,
  orientation = 'horizontal',
  hideLabel = false,
}: {
  track?: MediaStreamTrack | null;
  label?: string;
  orientation?: 'horizontal' | 'vertical';
  hideLabel?: boolean;
}) {
  const t = useT();
  const [level, setLevel] = useState(0);
  const [state, setState] = useState<MeterState>('waiting');
  const [announced, setAnnounced] = useState<MeterState | null>(null);
  const lastLoud = useRef(0);

  useEffect(() => setAnnounced((current) => micAnnouncement(current, state)), [state]);

  useEffect(() => {
    // Another microphone starts from scratch: what was heard on the previous one does not count.
    setState('waiting');
    if (!track || track.readyState === 'ended') {
      setLevel(0);
      return;
    }
    const Context = window.AudioContext;
    if (!Context) return;
    let context: AudioContext;
    try {
      context = new Context();
    } catch {
      return;
    }
    const source = context.createMediaStreamSource(new MediaStream([track]));
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.6;
    source.connect(analyser);
    void context.resume().catch(() => undefined);
    // iOS keeps the context suspended until a gesture; resume on the next tap or key press.
    const resume = () => {
      void context.resume().catch(() => undefined);
    };
    window.addEventListener('pointerdown', resume, { once: true });
    window.addEventListener('keydown', resume, { once: true });
    const samples = new Float32Array(analyser.fftSize);
    let frame = 0;
    let painted = 0;
    lastLoud.current = performance.now();

    const tick = (now: number) => {
      // A suspended context returns zeros; that is not silence from the microphone.
      if (context.state !== 'running') {
        lastLoud.current = now;
        frame = requestAnimationFrame(tick);
        return;
      }
      analyser.getFloatTimeDomainData(samples);
      const next = levelOf(samples);
      if (now - painted > 60) {
        painted = now;
        setLevel(next);
      }
      if (next > 0.08) {
        lastLoud.current = now;
        setState((current) => (current === 'ok' ? current : 'ok'));
      } else if (now - lastLoud.current > 2500) {
        setState((current) => (current === 'silent' ? current : 'silent'));
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointerdown', resume);
      window.removeEventListener('keydown', resume);
      source.disconnect();
      void context.close().catch(() => undefined);
    };
  }, [track]);

  const percent = Math.round(level * 100);
  const name = label ?? t('room.device.micLevel');
  return (
    <div className={`mic-meter ${orientation}`} data-state={state}>
      {!hideLabel && (
        <div className="mic-meter-head">
          <span>{name}</span>
          {/* The same words reach screen readers through the status below, only when they matter. */}
          {state === 'silent' && (
            <span className="mic-meter-note" aria-hidden="true">
              {t('room.device.micLevelSilent')}
            </span>
          )}
          {state === 'ok' && (
            <span className="mic-meter-note" aria-hidden="true">
              {t('room.device.micLevelOk')}
            </span>
          )}
        </div>
      )}
      {/* Visual only: a meter that changes many times a second makes screen readers beep. */}
      <div className="mic-meter-bar" aria-hidden="true">
        <span style={orientation === 'vertical' ? { height: `${percent}%` } : { width: `${percent}%` }} />
      </div>
      {!hideLabel && (
        <span className="sr-only" role="status">
          {announced === 'silent' && `${name}: ${t('room.device.micLevelSilent')}`}
          {announced === 'ok' && `${name}: ${t('room.device.micLevelOk')}`}
        </span>
      )}
    </div>
  );
}
