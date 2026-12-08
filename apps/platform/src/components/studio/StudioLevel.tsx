'use client';

import type { CSSProperties } from 'react';
import { useT } from '@/i18n/client';
import { AUDIO_FLOOR_DB, audioPercent, formatDb, useAudioLevel, type AudioReading } from '@/lib/audio-levels';

type LevelStyle = CSSProperties & {
  '--studio-level': number;
  '--studio-peak': number;
};

/**
 * A broadcast meter: fixed green/yellow/red scale, a mask that hides what is not sounding,
 * a peak marker and an optional dBFS readout. `compact` is the version drawn over the stage.
 */
export function StudioLevel(props: {
  track?: MediaStreamTrack | null;
  /** Pre-computed reading (the program bus, for example). */
  reading?: AudioReading;
  muted?: boolean;
  orientation?: 'vertical' | 'horizontal';
  showDb?: boolean;
  compact?: boolean;
  label?: string;
  className?: string;
}) {
  const t = useT();
  const orientation = props.orientation ?? 'vertical';
  const hook = useAudioLevel(props.reading ? null : props.track, !props.muted);
  const reading = props.reading ?? hook;
  const muted = props.muted === true;
  const level = muted ? 0 : audioPercent(reading.db);
  const peak = muted ? 0 : audioPercent(reading.peakDb);
  const style: LevelStyle = {
    '--studio-level': level / 100,
    '--studio-peak': peak / 100,
  };
  const name = props.label ?? t('studio.mixer.level');
  const valueText = reading.db <= AUDIO_FLOOR_DB ? t('studio.mixer.silence') : `${formatDb(reading.db)} dBFS`;
  const classes = [
    'studio-level',
    orientation,
    props.compact ? 'compact' : '',
    muted ? 'muted' : '',
    reading.clipping && !muted ? 'clipping' : '',
    peak > 0.5 ? 'has-peak' : '',
    props.className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={classes} style={style}>
      <div
        className="studio-level-track"
        role="meter"
        aria-label={name}
        aria-valuemin={AUDIO_FLOOR_DB}
        aria-valuemax={0}
        aria-valuenow={muted ? AUDIO_FLOOR_DB : Math.round(reading.db)}
        aria-valuetext={valueText}
      >
        <span className="studio-level-mask" aria-hidden />
        <span className="studio-level-segments" aria-hidden />
        <span className="studio-level-peak" aria-hidden />
      </div>
      {props.showDb && (
        <span className="studio-level-readout" aria-hidden>
          <span className="studio-level-db">{muted ? '-∞' : formatDb(reading.db)}</span>
          <span className={reading.clipping && !muted ? 'studio-level-clip on' : 'studio-level-clip'}>
            CLIP
          </span>
        </span>
      )}
    </div>
  );
}
