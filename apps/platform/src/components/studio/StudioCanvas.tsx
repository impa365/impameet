'use client';

import {
  type TrackReferenceOrPlaceholder,
  VideoTrack,
  isTrackReference,
  useTracks,
} from '@livekit/components-react';
import { type Participant, Track } from 'livekit-client';
import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { displayName } from '@/lib/a11y';
import { useLocale } from '@/i18n/client';
import {
  EMPTY_STUDIO,
  type StudioClockSource,
  type StudioSceneBody,
  type StudioSource,
  type StudioState,
  type StudioVideoSource,
  formatClock,
  layoutShape,
  sortedSources,
} from '@/lib/studio';
import { useRoomState } from '../meet/useRoomState';
import { StudioLevel } from './StudioLevel';

/** Full studio state (scenes + program/preview) from room metadata. */
export function useStudioState(): StudioState {
  return useRoomState().studio ?? EMPTY_STUDIO;
}

/** Cameras and screen shares of everyone in the room, refreshed as people come and go. */
export function useStudioTracks(): TrackReferenceOrPlaceholder[] {
  return useTracks([
    { source: Track.Source.Camera, withPlaceholder: true },
    { source: Track.Source.ScreenShare, withPlaceholder: false },
  ]);
}

const cameraOf = (tracks: TrackReferenceOrPlaceholder[], identity: string) =>
  tracks.find((t) => t.participant.identity === identity && t.source === Track.Source.Camera);

const screenOf = (tracks: TrackReferenceOrPlaceholder[], identity: string | null) =>
  identity === null
    ? undefined
    : tracks.find(
        (t) =>
          t.participant.identity === identity && t.source === Track.Source.ScreenShare && isTrackReference(t),
      );

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '?') + (parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : '')).toUpperCase();
}

function nameOf(p: Participant): string {
  return displayName(p);
}

function Person(props: {
  trackRef: TrackReferenceOrPlaceholder;
  names: boolean;
  speaking: boolean;
  mic?: TrackReferenceOrPlaceholder;
  showMeter?: boolean;
}) {
  const { trackRef } = props;
  const name = nameOf(trackRef.participant);
  const video = isTrackReference(trackRef) && !trackRef.publication.isMuted;
  const mic = isTrackReference(props.mic) ? props.mic.publication.track?.mediaStreamTrack : undefined;
  return (
    <div className={props.speaking ? 'studio-tile speaking' : 'studio-tile'}>
      {video ? (
        <VideoTrack trackRef={trackRef} className="studio-video" />
      ) : (
        <span className="studio-avatar" aria-hidden>
          {initials(name)}
        </span>
      )}
      {props.names && <span className="studio-name">{name}</span>}
      {props.showMeter && (
        <span className="studio-person-meter" aria-hidden>
          <StudioLevel track={mic} muted={!trackRef.participant.isMicrophoneEnabled} compact />
        </span>
      )}
    </div>
  );
}

function Screen(props: { trackRef: TrackReferenceOrPlaceholder }) {
  if (!isTrackReference(props.trackRef)) return null;
  return (
    <div className="studio-tile screen">
      <VideoTrack trackRef={props.trackRef} className="studio-video contain" />
    </div>
  );
}

/** Columns that keep an even grid of `n` people near 16:9. */
const gridColumns = (n: number) => (n <= 1 ? 1 : n <= 4 ? 2 : 3);

/**
 * What goes live: the people the producer put on stage, laid out, with name tags, the brand
 * (background, colour, logo) and the banner on screen. Everyone backstage stays out of it.
 */
function ClockLayer({ source, box }: { source: StudioClockSource; box: CSSProperties }) {
  const locale = useLocale();
  const loc = locale === 'en' ? 'en-US' : locale === 'es' ? 'es-ES' : 'pt-BR';
  const [label, setLabel] = useState(() => formatClock(source.format, new Date(), loc));
  useEffect(() => {
    const tick = () => setLabel(formatClock(source.format, new Date(), loc));
    tick();
    const ms = source.format === 'date' ? 30_000 : 1000;
    const id = window.setInterval(tick, ms);
    return () => window.clearInterval(id);
  }, [source.format, loc]);
  return (
    <div
      className="studio-source text clock"
      style={{
        ...box,
        color: source.color,
        background: source.background,
        textAlign: source.align,
        fontSize: `clamp(12px, ${source.size * 0.12}cqw, ${source.size}px)`,
      }}
    >
      <span>{label}</span>
    </div>
  );
}

/** Keeps the producer preview and the Egress page at the same playhead and volume. */
function VideoLayer({
  source,
  onEnded,
  onDuration,
}: {
  source: StudioVideoSource;
  onEnded?: () => void;
  onDuration?: (duration: number) => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const durationRef = useRef(onDuration);
  durationRef.current = onDuration;
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    const sync = () => {
      const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      if (duration > 0 && (source.duration === null || Math.abs(source.duration - duration) > 0.25)) {
        durationRef.current?.(duration);
      }
      let target = source.offset;
      if (source.playing && source.startedAt) target += (Date.now() - source.startedAt) / 1000;
      if (duration > 0) target = source.loop ? target % duration : Math.min(target, duration);
      if (Number.isFinite(target) && Math.abs(video.currentTime - target) > 0.75) {
        try {
          video.currentTime = target;
        } catch {
          /* metadata may not be ready yet */
        }
      }
      video.volume = source.volume;
      if (source.playing) void video.play().catch(() => undefined);
      else video.pause();
    };
    if (video.readyState >= 1) sync();
    else video.addEventListener('loadedmetadata', sync, { once: true });
    video.addEventListener('durationchange', sync);
    const id = window.setInterval(sync, 30_000);
    return () => {
      window.clearInterval(id);
      video.removeEventListener('loadedmetadata', sync);
      video.removeEventListener('durationchange', sync);
    };
  }, [
    source.url,
    source.playing,
    source.startedAt,
    source.offset,
    source.duration,
    source.loop,
    source.volume,
  ]);
  return (
    <video
      ref={ref}
      src={source.url}
      autoPlay={source.playing}
      loop={source.loop}
      muted={source.muted || source.volume === 0}
      playsInline
      preload="auto"
      style={{ objectFit: source.fit }}
      onEnded={onEnded}
    />
  );
}

function SourceLayer({
  source,
  onVideoEnded,
  onVideoDuration,
}: {
  source: StudioSource;
  onVideoEnded?: (sourceId: string) => void;
  onVideoDuration?: (sourceId: string, duration: number) => void;
}) {
  const box = {
    left: `${source.box.x}%`,
    top: `${source.box.y}%`,
    width: `${source.box.w}%`,
    height: `${source.box.h}%`,
    opacity: source.opacity,
    zIndex: 20 + source.z,
  } as CSSProperties;
  if (source.type === 'browser') {
    const ready = source.url.startsWith('https://') && source.url.length > 8;
    return (
      <div className="studio-source browser" style={box}>
        {ready ? (
          <iframe
            title={source.name}
            src={source.url}
            sandbox="allow-scripts allow-same-origin allow-popups allow-forms"
            allow={source.muted ? undefined : 'autoplay; encrypted-media'}
            referrerPolicy="no-referrer"
          />
        ) : (
          <span className="studio-source-placeholder">{source.name}</span>
        )}
      </div>
    );
  }
  if (source.type === 'image') {
    const ready = source.url.startsWith('https://') && source.url.length > 8;
    return (
      <div className="studio-source image" style={box}>
        {ready ? (
          // eslint-disable-next-line @next/next/no-img-element -- producer-chosen https image
          <img src={source.url} alt="" referrerPolicy="no-referrer" />
        ) : (
          <span className="studio-source-placeholder">{source.name}</span>
        )}
      </div>
    );
  }
  if (source.type === 'video') {
    const ready = source.url.startsWith('https://') && source.url.length > 8;
    return (
      <div className="studio-source video" style={box}>
        {ready ? (
          <VideoLayer
            source={source}
            onEnded={() => onVideoEnded?.(source.id)}
            onDuration={(duration) => onVideoDuration?.(source.id, duration)}
          />
        ) : (
          <span className="studio-source-placeholder">{source.name}</span>
        )}
      </div>
    );
  }
  if (source.type === 'clock') {
    return <ClockLayer source={source} box={box} />;
  }
  if (source.variant === 'lower') {
    return (
      <div
        className="studio-source text lower"
        style={{
          ...box,
          color: source.color,
          background: source.background,
          textAlign: source.align,
          fontSize: `clamp(12px, ${source.size * 0.12}cqw, ${source.size}px)`,
        }}
      >
        <span className="studio-lower-copy">
          <strong>{source.text}</strong>
          {source.subtext && <small>{source.subtext}</small>}
        </span>
      </div>
    );
  }
  return (
    <div
      className="studio-source text"
      style={{
        ...box,
        color: source.color,
        background: source.background,
        textAlign: source.align,
        fontSize: `clamp(12px, ${source.size * 0.12}cqw, ${source.size}px)`,
      }}
    >
      <span>{source.text}</span>
    </div>
  );
}

export function StudioCanvas(props: {
  state: StudioSceneBody;
  tracks: TrackReferenceOrPlaceholder[];
  /** The recorder's page fills the whole window; elsewhere it keeps 16:9. */
  fill?: boolean;
  emptyText?: string;
  /** Soft fade when Program updates after a fade transition. */
  fadeKey?: string;
  /** Portrait 9:16 output for Reels/TikTok/Shorts. */
  vertical?: boolean;
  /** Live mic meters over the tiles (producer monitors only, never the egress). */
  showMeters?: boolean;
  /** Safe-area guides for the producer; never rendered into the egress. */
  showGuides?: boolean;
  /** Producer-only: a video ended, so the playlist can advance. */
  onVideoEnded?: (sourceId: string) => void;
  /** Producer-only: the browser learned a video's length, for the server-side fallback. */
  onVideoDuration?: (sourceId: string, duration: number) => void;
}) {
  const { state, tracks } = props;
  const vertical = props.vertical === true;
  const showMeters = props.showMeters === true && props.fill !== true;
  const micTracks = useTracks([{ source: Track.Source.Microphone, withPlaceholder: false }]);
  const micOf = (identity: string) => micTracks.find((track) => track.participant.identity === identity);
  const renderPerson = (trackRef: TrackReferenceOrPlaceholder) => (
    <Person
      key={trackRef.participant.identity}
      trackRef={trackRef}
      names={state.names}
      speaking={trackRef.participant.isSpeaking}
      mic={micOf(trackRef.participant.identity)}
      showMeter={showMeters}
    />
  );
  const [fade, setFade] = useState(false);
  useEffect(() => {
    if (!props.fadeKey) {
      setFade(false);
      return;
    }
    setFade(true);
    const timer = window.setTimeout(() => setFade(false), 500);
    return () => window.clearTimeout(timer);
  }, [props.fadeKey]);
  const shape = layoutShape(state.layout);
  const people = state.stage
    .map((id) => cameraOf(tracks, id))
    .filter((t): t is TrackReferenceOrPlaceholder => t !== undefined)
    .slice(0, vertical ? 6 : shape.max);
  const screen = screenOf(tracks, state.screen);
  const banner = state.banners.find((b) => b.id === state.banner) ?? null;
  const style = {
    '--studio-accent': state.brand.color,
    '--studio-bg': state.brand.background,
  } as CSSProperties;

  let body;
  if (vertical) {
    if (screen) {
      body = (
        <div className="studio-layout vertical screen">
          <Screen trackRef={screen} />
          {people.length > 0 && (
            <div className="studio-vertical-people">{people.slice(0, 3).map((p) => renderPerson(p))}</div>
          )}
        </div>
      );
    } else if (people.length === 0) {
      body = (
        <div className="studio-layout vertical empty">{props.emptyText && <p>{props.emptyText}</p>}</div>
      );
    } else {
      body = (
        <div className={`studio-layout vertical ${people.length === 1 ? 'solo' : 'stack'}`}>
          {people.map((p) => renderPerson(p))}
        </div>
      );
    }
  } else if (screen && shape.screenFirst) {
    body =
      state.layout === 'pip' ? (
        <div className={`studio-layout pip ${state.pipCorner} ${state.pipSize}`}>
          <Screen trackRef={screen} />
          {people.length > 0 && (
            <div className="studio-pip">{people.slice(0, 2).map((p) => renderPerson(p))}</div>
          )}
        </div>
      ) : (
        <div className={people.length > 0 ? 'studio-layout side' : 'studio-layout solo'}>
          <Screen trackRef={screen} />
          {people.length > 0 && <div className="studio-aside">{people.map((p) => renderPerson(p))}</div>}
        </div>
      );
  } else if (state.layout === 'leader' && people.length > 1) {
    body = (
      <div className="studio-layout side">
        {renderPerson(people[0])}
        <div className="studio-aside">{people.slice(1).map((p) => renderPerson(p))}</div>
      </div>
    );
  } else {
    const shown = screen && state.layout === 'grid' ? [screen, ...people] : people;
    body =
      shown.length === 0 ? (
        <div className="studio-layout empty">{props.emptyText && <p>{props.emptyText}</p>}</div>
      ) : (
        <div
          className="studio-layout grid"
          style={{ '--studio-cols': gridColumns(shown.length) } as CSSProperties}
        >
          {shown.map((t) =>
            t.source === Track.Source.ScreenShare ? (
              <Screen key={`screen-${t.participant.identity}`} trackRef={t} />
            ) : (
              renderPerson(t)
            ),
          )}
        </div>
      );
  }

  const layers = sortedSources(state);

  return (
    <div
      className={['studio-canvas', props.fill ? 'fill' : '', vertical ? 'vertical' : '']
        .filter(Boolean)
        .join(' ')}
      style={style}
    >
      {body}
      {layers.map((src) => (
        <SourceLayer
          key={src.id}
          source={src}
          onVideoEnded={props.onVideoEnded}
          onVideoDuration={props.onVideoDuration}
        />
      ))}
      {state.brand.logo && (
        // eslint-disable-next-line @next/next/no-img-element -- any https logo the producer chose
        <img className="studio-logo" src={state.brand.logo} alt="" referrerPolicy="no-referrer" />
      )}
      {banner && (
        <div className={`studio-banner ${banner.style}`}>
          <span>{banner.text}</span>
        </div>
      )}
      {props.showGuides && !props.fill && (
        <div className="studio-safe-guides" aria-hidden>
          <span className="studio-safe-margin outer" />
          <span className="studio-safe-margin inner" />
          <span className="studio-safe-center h" />
          <span className="studio-safe-center v" />
          <span className="studio-safe-label">SEGURO</span>
        </div>
      )}
      {fade && props.fadeKey && (
        <span key={props.fadeKey} className="studio-fade" aria-hidden onAnimationEnd={() => setFade(false)} />
      )}
    </div>
  );
}
