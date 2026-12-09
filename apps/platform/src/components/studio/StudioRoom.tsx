'use client';

import {
  type TrackReferenceOrPlaceholder,
  VideoTrack,
  isTrackReference,
  useParticipants,
  useRoomContext,
} from '@livekit/components-react';
import { type Participant, ParticipantEvent, Track } from 'livekit-client';
import {
  type CSSProperties,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useT } from '@/i18n/client';
import type { MessageKey } from '@/i18n/keys';
import { displayName } from '@/lib/a11y';
import { CAPTIONER_ATTRIBUTE } from '@/lib/captions';
import {
  MAX_BANNERS,
  MAX_BANNER_CHARS,
  MAX_ON_STAGE,
  STUDIO_LAYOUTS,
  type StudioBanner,
  type StudioBrand,
  type StudioLayout,
  type StudioPipCorner,
  type StudioPipSize,
  type StudioScene,
  type StudioSource,
  type StudioVideoSource,
  type StudioState,
  addScene,
  addSourceToPreview,
  copyProgramToPreview,
  cutPreviewToProgram,
  deleteScene,
  duplicateScene,
  ensureDirectorPair,
  parseStudio,
  previewScene,
  programScene,
  removeSourceFromPreview,
  renameScene,
  setGuides as setGuidesState,
  setPreviewScene,
  setTransition,
  setVertical as setVerticalState,
  updatePreview,
  updateProgram as updateProgramState,
  updateSourceInPreview,
} from '@/lib/studio';
import { ApiError, api } from '../api';
import { Icon } from '../ui/Icon';
import { StudioCanvas, useStudioState, useStudioTracks } from './StudioCanvas';
import { StudioMedia } from './StudioMedia';
import { StudioSourcesPanel } from './StudioSources';

const LAYOUT_LABEL: Record<StudioLayout, MessageKey> = {
  solo: 'studio.layout.solo',
  grid: 'studio.layout.grid',
  leader: 'studio.layout.leader',
  screen: 'studio.layout.screen',
  pip: 'studio.layout.pip',
};

/** How a change is doing on its way to the server. */
export type StudioSaveState = 'saved' | 'saving' | 'dirty' | 'error';
export type StudioAutoProfile = 'podcast' | 'show' | 'ritmo' | 'igreja';
export type StudioAutoSensitivity = 'low' | 'medium' | 'high';

/** Base wait after the last edit before Auto takes Preview to Program. */
export const AUTO_PROFILE_DELAY: Record<StudioAutoProfile, number> = {
  podcast: 1200,
  show: 600,
  ritmo: 300,
  igreja: 1000,
};

export const AUTO_SENSITIVITY_FACTOR: Record<StudioAutoSensitivity, number> = {
  low: 1.5,
  medium: 1,
  high: 0.6,
};

export interface StudioControl {
  state: StudioState;
  program: StudioScene;
  preview: StudioScene;
  /** Saved / saving / waiting / failed, shown in the studio toolbar. */
  saveState: StudioSaveState;
  retrySave: () => void;
  /** Stage mode (one big monitor) or switcher desk (Program + Preview). */
  deskMode: boolean;
  setDeskMode: (on: boolean) => void;
  /** Automatically take Preview to Program after edits settle. */
  autoCut: boolean;
  setAutoCut: (on: boolean) => void;
  autoProfile: StudioAutoProfile;
  setAutoProfile: (profile: StudioAutoProfile) => void;
  autoSensitivity: StudioAutoSensitivity;
  setAutoSensitivity: (sensitivity: StudioAutoSensitivity) => void;
  /** Edit the Preview (draft) only — does not change what is on air until goLive. */
  changePreview: (edit: (scene: StudioScene) => StudioScene) => void;
  /** Edit the Program in place, used by playout controls for media already on air. */
  changeProgram: (edit: (scene: StudioScene) => StudioScene) => void;
  /** Remember a video length so the server can advance the playlist when this tab is gone. */
  noteVideoDuration: (sourceId: string, duration: number) => void;
  /** Copy Preview → Program (cut/fade to air). */
  goLive: () => void;
  loadPreview: (sceneId: string) => void;
  newScene: () => void;
  rename: (sceneId: string, name: string) => void;
  removeScene: (sceneId: string) => void;
  duplicate: (sceneId: string) => void;
  pullProgram: () => void;
  setTransitionMode: (mode: 'cut' | 'fade') => void;
  /** Output format: horizontal 16:9 or vertical 9:16. */
  vertical: boolean;
  setVertical: (vertical: boolean) => void;
  /** Safe-area guides on the producer's monitors. */
  guides: boolean;
  setGuides: (guides: boolean) => void;
  addSource: (source: StudioSource) => void;
  patchSource: (id: string, patch: Partial<StudioSource>) => void;
  removeSource: (id: string) => void;
}

/**
 * The producer's handle: Preview edits are drafted locally then saved; Program is what guests
 * and the recorder see. goLive cuts Preview into Program.
 */
export function useStudioControl(
  slug: string,
  token: string,
  onError: (message: string) => void,
): StudioControl {
  const t = useT();
  const live = useStudioState();
  const [draft, setDraft] = useState<StudioState | null>(null);
  const state = ensureDirectorPair(draft ?? live);
  const stateRef = useRef(state);
  stateRef.current = state;
  const errorRef = useRef(onError);
  errorRef.current = onError;
  const fallback = t('studio.saveFailed');
  const [saveState, setSaveState] = useState<StudioSaveState>('saved');
  const [deskMode, setDeskModeState] = useState(false);
  const [autoCut, setAutoCutState] = useState(false);
  const [autoProfile, setAutoProfileState] = useState<StudioAutoProfile>('show');
  const [autoSensitivity, setAutoSensitivityState] = useState<StudioAutoSensitivity>('medium');
  useEffect(() => {
    try {
      setDeskModeState(window.localStorage.getItem('impa.studio.desk') === '1');
      setAutoCutState(window.localStorage.getItem('impa.studio.auto') === '1');
      const profile = window.localStorage.getItem('impa.studio.autoProfile');
      if (profile === 'podcast' || profile === 'show' || profile === 'ritmo' || profile === 'igreja') {
        setAutoProfileState(profile);
      }
      const sensitivity = window.localStorage.getItem('impa.studio.autoSensitivity');
      if (sensitivity === 'low' || sensitivity === 'medium' || sensitivity === 'high') {
        setAutoSensitivityState(sensitivity);
      }
    } catch {
      /* private mode */
    }
  }, []);
  const setDeskMode = useCallback((on: boolean) => {
    setDeskModeState(on);
    try {
      window.localStorage.setItem('impa.studio.desk', on ? '1' : '0');
    } catch {
      /* private mode */
    }
  }, []);
  const setAutoCut = useCallback((on: boolean) => {
    setAutoCutState(on);
    try {
      window.localStorage.setItem('impa.studio.auto', on ? '1' : '0');
    } catch {
      /* private mode */
    }
  }, []);
  const setAutoProfile = useCallback((profile: StudioAutoProfile) => {
    setAutoProfileState(profile);
    try {
      window.localStorage.setItem('impa.studio.autoProfile', profile);
    } catch {
      /* private mode */
    }
  }, []);
  const setAutoSensitivity = useCallback((sensitivity: StudioAutoSensitivity) => {
    setAutoSensitivityState(sensitivity);
    try {
      window.localStorage.setItem('impa.studio.autoSensitivity', sensitivity);
    } catch {
      /* private mode */
    }
  }, []);
  const queueRef = useRef<StudioState | null>(null);
  const timerRef = useRef<number | null>(null);
  const sendingRef = useRef(false);
  const failedRef = useRef(false);
  const liveRef = useRef(live);
  const flushRef = useRef<() => Promise<void>>(async () => undefined);

  // The server echoes the saved stage through room metadata. Keep local edits until the echo
  // matches; another producer's change only wins when nothing local is waiting.
  useEffect(() => {
    const changed = JSON.stringify(liveRef.current) !== JSON.stringify(live);
    liveRef.current = live;
    if (!draft) return;
    if (JSON.stringify(draft) === JSON.stringify(live)) {
      setDraft(null);
      setSaveState('saved');
      return;
    }
    if (changed && !queueRef.current && !sendingRef.current && saveState === 'saved') {
      setDraft(null);
    }
  }, [draft, live, saveState]);

  const flush = useCallback(async () => {
    if (sendingRef.current) return;
    const next = queueRef.current;
    if (!next) return;
    queueRef.current = null;
    sendingRef.current = true;
    setSaveState('saving');
    try {
      const res = await api<{ studio: StudioState }>(`/api/rooms/${encodeURIComponent(slug)}/studio`, {
        method: 'PUT',
        body: next,
        headers: { 'x-room-token': token },
      });
      failedRef.current = false;
      if (queueRef.current) {
        setSaveState('dirty');
      } else {
        const saved = ensureDirectorPair(parseStudio(res.studio));
        stateRef.current = saved;
        setDraft((current) => (current === null ? null : saved));
        setSaveState('saved');
      }
    } catch (err: unknown) {
      failedRef.current = true;
      setSaveState('error');
      queueRef.current ??= next;
      errorRef.current(err instanceof ApiError ? err.message : fallback);
    } finally {
      sendingRef.current = false;
      if (queueRef.current && !failedRef.current) {
        window.setTimeout(() => void flushRef.current(), 0);
      }
    }
  }, [slug, token, fallback]);
  flushRef.current = flush;

  const save = useCallback(
    (nextRaw: StudioState, immediate = false) => {
      // Never prune the stage here: a guest reconnecting for a second would vanish from the
      // program. Removing someone is an explicit action in the backstage.
      const next = ensureDirectorPair(parseStudio(nextRaw));
      stateRef.current = next;
      setDraft(next);
      setSaveState('dirty');
      queueRef.current = next;
      failedRef.current = false;
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (immediate) {
        void flush();
      } else {
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          void flush();
        }, 300);
      }
    },
    [flush],
  );

  const retrySave = useCallback(() => {
    failedRef.current = false;
    void flush();
  }, [flush]);

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden' && queueRef.current) void flushRef.current();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      if (queueRef.current) void flushRef.current();
    };
  }, []);

  const changePreview = useCallback(
    (edit: (scene: StudioScene) => StudioScene) => {
      save(updatePreview(stateRef.current, edit));
    },
    [save],
  );

  const goLive = useCallback(() => {
    save(cutPreviewToProgram(stateRef.current), true);
  }, [save]);

  const loadPreview = useCallback(
    (sceneId: string) => {
      if (sceneId === stateRef.current.programId) return;
      save(setPreviewScene(stateRef.current, sceneId), true);
    },
    [save],
  );

  const newScene = useCallback(() => {
    save(addScene(stateRef.current), true);
  }, [save]);

  const rename = useCallback(
    (sceneId: string, name: string) => {
      save(renameScene(stateRef.current, sceneId, name), true);
    },
    [save],
  );

  const removeScene = useCallback(
    (sceneId: string) => {
      save(deleteScene(stateRef.current, sceneId), true);
    },
    [save],
  );

  const duplicate = useCallback(
    (sceneId: string) => {
      save(duplicateScene(stateRef.current, sceneId), true);
    },
    [save],
  );

  const pullProgram = useCallback(() => {
    save(copyProgramToPreview(stateRef.current), true);
  }, [save]);

  const setTransitionMode = useCallback(
    (mode: 'cut' | 'fade') => {
      save(setTransition(stateRef.current, mode), true);
    },
    [save],
  );

  const setVertical = useCallback(
    (vertical: boolean) => {
      save(setVerticalState(stateRef.current, vertical), true);
    },
    [save],
  );

  const setGuides = useCallback(
    (guides: boolean) => {
      save(setGuidesState(stateRef.current, guides), true);
    },
    [save],
  );

  const changeProgram = useCallback(
    (edit: (scene: StudioScene) => StudioScene) => {
      save(updateProgramState(stateRef.current, edit), true);
    },
    [save],
  );

  const noteVideoDuration = useCallback(
    (sourceId: string, duration: number) => {
      if (!Number.isFinite(duration) || duration <= 0 || duration > 86_400) return;
      const state = stateRef.current;
      let changed = false;
      const scenes = state.scenes.map((scene) => {
        const source = scene.sources.find((item) => item.id === sourceId);
        if (source?.type !== 'video') return scene;
        if (source.duration !== null && Math.abs(source.duration - duration) <= 0.25) return scene;
        changed = true;
        return {
          ...scene,
          sources: scene.sources.map((item) =>
            item.type === 'video' && item.id === sourceId ? { ...item, duration } : item,
          ),
        };
      });
      if (changed) save({ ...state, scenes });
    },
    [save],
  );

  const addSource = useCallback(
    (source: StudioSource) => {
      save(addSourceToPreview(stateRef.current, source), true);
    },
    [save],
  );

  const patchSource = useCallback(
    (id: string, patch: Partial<StudioSource>) => {
      save(updateSourceInPreview(stateRef.current, id, patch));
    },
    [save],
  );

  const removeSource = useCallback(
    (id: string) => {
      save(removeSourceFromPreview(stateRef.current, id), true);
    },
    [save],
  );

  return {
    state,
    program: programScene(state),
    preview: previewScene(state),
    saveState,
    retrySave,
    deskMode,
    setDeskMode,
    autoCut,
    setAutoCut,
    autoProfile,
    setAutoProfile,
    autoSensitivity,
    setAutoSensitivity,
    changePreview,
    changeProgram,
    noteVideoDuration,
    goLive,
    loadPreview,
    newScene,
    rename,
    removeScene,
    duplicate,
    pullProgram,
    setTransitionMode,
    vertical: state.vertical,
    setVertical,
    guides: state.guides,
    setGuides,
    addSource,
    patchSource,
    removeSource,
  };
}

function Thumb(props: { trackRef: TrackReferenceOrPlaceholder | undefined; name: string }) {
  const ref = props.trackRef;
  return (
    <span className="studio-thumb" aria-hidden>
      {ref && isTrackReference(ref) && !ref.publication.isMuted ? (
        <VideoTrack trackRef={ref} />
      ) : (
        <span>{props.name.slice(0, 1).toUpperCase()}</span>
      )}
    </span>
  );
}

/** Live connection quality of one guest, as three small bars. */
function QualityBadge({ participant }: { participant: Participant }) {
  const t = useT();
  const [quality, setQuality] = useState(String(participant.connectionQuality ?? 'unknown'));
  useEffect(() => {
    const update = () => setQuality(String(participant.connectionQuality ?? 'unknown'));
    update();
    participant.on(ParticipantEvent.ConnectionQualityChanged, update);
    return () => {
      participant.off(ParticipantEvent.ConnectionQualityChanged, update);
    };
  }, [participant]);
  const key: MessageKey =
    quality === 'excellent'
      ? 'studio.quality.excellent'
      : quality === 'good'
        ? 'studio.quality.good'
        : quality === 'poor'
          ? 'studio.quality.poor'
          : quality === 'lost'
            ? 'studio.quality.lost'
            : 'studio.quality.unknown';
  return (
    <span className={`studio-quality ${quality}`} role="img" aria-label={t(key)} title={t(key)}>
      <i />
      <i />
      <i />
    </span>
  );
}

const DESK_SPLIT_KEY = 'impa.studio.desk.split';
const DESK_COL_DEFAULT = 50;
const DESK_ROW_DEFAULT = 58;
const DESK_COL_MIN = 28;
const DESK_ROW_MIN = 32;

type DeskSplit = { col: number; row: number };

function readDeskSplit(): DeskSplit {
  try {
    const raw = localStorage.getItem(DESK_SPLIT_KEY);
    if (!raw) return { col: DESK_COL_DEFAULT, row: DESK_ROW_DEFAULT };
    const parsed = JSON.parse(raw) as Partial<DeskSplit>;
    const col = Number(parsed.col);
    const row = Number(parsed.row);
    return {
      col: Number.isFinite(col)
        ? Math.min(100 - DESK_COL_MIN, Math.max(DESK_COL_MIN, col))
        : DESK_COL_DEFAULT,
      row: Number.isFinite(row)
        ? Math.min(100 - DESK_ROW_MIN, Math.max(DESK_ROW_MIN, row))
        : DESK_ROW_DEFAULT,
    };
  } catch {
    return { col: DESK_COL_DEFAULT, row: DESK_ROW_DEFAULT };
  }
}

function useDeskSplit(): DeskSplit & {
  setCol: (n: number) => void;
  setRow: (n: number) => void;
  reset: () => void;
} {
  const [split, setSplit] = useState<DeskSplit>(readDeskSplit);
  const persist = useCallback((updater: (prev: DeskSplit) => DeskSplit) => {
    setSplit((prev) => {
      const next = updater(prev);
      try {
        localStorage.setItem(DESK_SPLIT_KEY, JSON.stringify(next));
      } catch {
        /* private mode */
      }
      return next;
    });
  }, []);
  const setCol = useCallback((col: number) => persist((s) => ({ ...s, col })), [persist]);
  const setRow = useCallback((row: number) => persist((s) => ({ ...s, row })), [persist]);
  const reset = useCallback(
    () => persist(() => ({ col: DESK_COL_DEFAULT, row: DESK_ROW_DEFAULT })),
    [persist],
  );
  return { ...split, setCol, setRow, reset };
}

function clampSplit(value: number, min: number): number {
  return Math.min(100 - min, Math.max(min, value));
}

/** The producer's desk: Program + Preview (draft), then backstage for the draft. */
function Producer(props: { control: StudioControl; onAir: boolean; onError: (message: string) => void }) {
  const t = useT();
  const {
    state,
    program,
    preview,
    deskMode,
    autoCut,
    autoProfile,
    autoSensitivity,
    changePreview,
    changeProgram,
    noteVideoDuration,
    goLive,
    loadPreview,
    newScene,
    rename,
    removeScene,
    duplicate,
    pullProgram,
    setTransitionMode,
  } = props.control;
  const tracks = useStudioTracks();
  const people = useParticipants().filter((p) => p.attributes?.[CAPTIONER_ATTRIBUTE] !== 'captions');
  const {
    col: deskCol,
    row: deskRow,
    setCol: setDeskCol,
    setRow: setDeskRow,
    reset: resetDesk,
  } = useDeskSplit();
  const deskRef = useRef<HTMLDivElement>(null);
  const directorRef = useRef<HTMLDivElement>(null);
  const programRef = useRef<HTMLElement>(null);
  const previewRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLElement>(null);
  const [stageView, setStageView] = useState<'preview' | 'program'>('preview');
  const sharing = new Set(
    tracks
      .filter((r) => r.source === Track.Source.ScreenShare && isTrackReference(r))
      .map((r) => r.participant.identity),
  );
  const bodyKey = (s: StudioScene) =>
    JSON.stringify({
      layout: s.layout,
      stage: s.stage,
      screen: s.screen,
      banners: s.banners,
      banner: s.banner,
      names: s.names,
      brand: s.brand,
      // Playout is a control of what is already on air, not a scene change: changing play,
      // pause, volume or mute must not make Auto cut Preview over Program.
      sources: s.sources.map((source) =>
        source.type === 'video'
          ? {
              ...source,
              playing: false,
              startedAt: null,
              offset: 0,
              duration: null,
              volume: 1,
              muted: true,
              loop: false,
              nextId: null,
            }
          : source,
      ),
    });
  const dirty = bodyKey(program) !== bodyKey(preview);
  const previewKey = bodyKey(preview);
  const autoDelay = Math.round(AUTO_PROFILE_DELAY[autoProfile] * AUTO_SENSITIVITY_FACTOR[autoSensitivity]);

  // Auto-cut: after the producer stops editing, Preview goes to Program by itself.
  useEffect(() => {
    if (!autoCut || !dirty) return;
    const timer = window.setTimeout(() => goLive(), autoDelay);
    return () => window.clearTimeout(timer);
  }, [autoCut, dirty, goLive, previewKey, autoDelay]);

  const toggleFullscreen = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void el.requestFullscreen().catch(() => undefined);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement) {
        const tag = e.target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target.isContentEditable) {
          return;
        }
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        if (dirty) goLive();
        return;
      }
      if ((e.key === ' ' || e.key === 'Enter') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const target = e.target instanceof HTMLElement ? e.target : null;
        if (target?.closest('button, a, [role="button"]')) return;
        e.preventDefault();
        if (dirty) goLive();
        return;
      }
      if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        toggleFullscreen(e.shiftKey ? previewRef.current : programRef.current);
        return;
      }
      if (e.key === 'Home' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        resetDesk();
        return;
      }
      if (!(e.ctrlKey || e.metaKey) && !e.altKey) {
        const digit = /^Digit([1-9])$/.exec(e.code);
        if (!digit) return;
        const sc = state.scenes[Number(digit[1]) - 1];
        if (!sc) return;
        e.preventDefault();
        loadPreview(sc.id);
        if (e.shiftKey) goLive();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dirty, goLive, loadPreview, state.scenes, resetDesk, toggleFullscreen]);

  function startColDrag(e: ReactPointerEvent<HTMLButtonElement>) {
    e.preventDefault();
    const el = directorRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pointerId = e.pointerId;
    e.currentTarget.setPointerCapture(pointerId);
    const onMove = (ev: PointerEvent) => {
      const pct = ((ev.clientX - rect.left) / rect.width) * 100;
      setDeskCol(clampSplit(pct, DESK_COL_MIN));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  function startRowDrag(e: ReactPointerEvent<HTMLButtonElement>) {
    e.preventDefault();
    const el = deskRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const onMove = (ev: PointerEvent) => {
      const pct = ((ev.clientY - rect.top) / rect.height) * 100;
      setDeskRow(clampSplit(pct, DESK_ROW_MIN));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  function toggleStage(identity: string) {
    if (!preview.stage.includes(identity) && preview.stage.length >= MAX_ON_STAGE) {
      props.onError(t('studio.stageFull', { max: MAX_ON_STAGE }));
      return;
    }
    changePreview((s) => ({
      ...s,
      stage: s.stage.includes(identity) ? s.stage.filter((x) => x !== identity) : [...s.stage, identity],
    }));
  }

  function toggleScreen(identity: string) {
    changePreview((s) =>
      s.screen === identity
        ? { ...s, screen: null, layout: s.layout === 'screen' || s.layout === 'pip' ? 'grid' : s.layout }
        : { ...s, screen: identity, layout: s.layout === 'pip' ? 'pip' : 'screen' },
    );
  }

  /** Playlist: when a video ends, start the next source it points to in the same scene. */
  function advanceVideo(where: 'program' | 'preview', sourceId: string) {
    const scene = where === 'program' ? program : preview;
    const current = scene.sources.find(
      (source): source is StudioVideoSource => source.id === sourceId && source.type === 'video',
    );
    if (!current?.nextId || !current.playing) return;
    const next = scene.sources.find(
      (source): source is StudioVideoSource => source.id === current.nextId && source.type === 'video',
    );
    if (!next) return;
    const edit = (s: StudioScene): StudioScene => ({
      ...s,
      sources: s.sources.map((source) =>
        source.type === 'video'
          ? source.id === current.id
            ? { ...source, playing: false, startedAt: null, offset: 0 }
            : source.id === next.id
              ? { ...source, playing: true, startedAt: Date.now(), offset: 0 }
              : source
          : source,
      ),
    });
    if (where === 'program') changeProgram(edit);
    else changePreview(edit);
  }

  return (
    <div
      ref={deskRef}
      className={props.onAir ? 'studio-main producer on-air' : 'studio-main producer'}
      style={
        {
          '--desk-col': `${deskCol}%`,
          '--desk-row': `${deskRow}%`,
        } as CSSProperties
      }
    >
      <div className={deskMode ? 'studio-desk-top' : 'studio-desk-top solo'}>
        {deskMode ? (
          <div ref={directorRef} className="studio-director" aria-label={t('studio.directorDesk')}>
            <section
              ref={programRef}
              className={props.onAir ? 'studio-monitor program on-air' : 'studio-monitor program'}
            >
              <header className="studio-monitor-head">
                <span className={props.onAir ? 'studio-pill live' : 'studio-pill program'}>
                  {t('studio.program')}
                </span>
                {props.onAir && (
                  <span className="studio-on-air-tag" aria-live="polite">
                    <span className="rec-dot" aria-hidden />
                    {t('studio.onAirShort')}
                  </span>
                )}
                <small className="muted">{program.name}</small>
                <button
                  type="button"
                  className="icon-btn studio-fs"
                  aria-label={t('studio.fullscreenProgram')}
                  title={t('studio.fullscreenProgram')}
                  onClick={() => toggleFullscreen(programRef.current)}
                >
                  <Icon name="fullscreen" size={18} />
                </button>
              </header>
              <div className="studio-preview">
                <StudioCanvas
                  state={program}
                  tracks={tracks}
                  emptyText={t('studio.emptyProgram')}
                  fadeKey={state.transition === 'fade' ? bodyKey(program) : undefined}
                  vertical={state.vertical}
                  showMeters
                  showGuides={state.guides}
                  onVideoEnded={(id) => advanceVideo('program', id)}
                  onVideoDuration={noteVideoDuration}
                />
              </div>
            </section>
            <button
              type="button"
              className="studio-split studio-split-v"
              aria-label={t('studio.resizeCol')}
              title={t('studio.resizeCol')}
              onPointerDown={startColDrag}
              onDoubleClick={() => setDeskCol(DESK_COL_DEFAULT)}
            />
            <section ref={previewRef} className="studio-monitor preview">
              <header className="studio-monitor-head">
                <span className="studio-pill draft">{t('studio.preview')}</span>
                <small className="muted">{preview.name}</small>
                <button
                  type="button"
                  className="icon-btn studio-fs"
                  aria-label={t('studio.fullscreenPreview')}
                  title={t('studio.fullscreenPreview')}
                  onClick={() => toggleFullscreen(previewRef.current)}
                >
                  <Icon name="fullscreen" size={18} />
                </button>
                <select
                  className="studio-transition"
                  aria-label={t('studio.transition')}
                  value={state.transition}
                  onChange={(e) => setTransitionMode(e.target.value as 'cut' | 'fade')}
                >
                  <option value="cut">{t('studio.transitionCut')}</option>
                  <option value="fade">{t('studio.transitionFade')}</option>
                </select>
                <button
                  type="button"
                  className="btn text small"
                  onClick={() => pullProgram()}
                  title={t('studio.pullProgramHelp')}
                  aria-label={t('studio.pullProgram')}
                >
                  <Icon name="content_copy" size={16} />
                </button>
                <button
                  type="button"
                  className="btn small studio-take"
                  disabled={!dirty}
                  onClick={() => goLive()}
                  title={t('studio.goLiveHelp')}
                >
                  <Icon name="play_arrow" size={18} />
                  {t('studio.cutToProgram')}
                </button>
              </header>
              <div className="studio-preview">
                <StudioCanvas
                  state={preview}
                  tracks={tracks}
                  emptyText={t('studio.emptyStage')}
                  vertical={state.vertical}
                  showMeters
                  showGuides={state.guides}
                  onVideoEnded={(id) => advanceVideo('preview', id)}
                  onVideoDuration={noteVideoDuration}
                />
              </div>
            </section>
          </div>
        ) : (
          <section
            ref={stageRef}
            className={
              stageView === 'program' ? 'studio-monitor stage program on-air' : 'studio-monitor stage preview'
            }
          >
            <header className="studio-monitor-head">
              <div className="studio-stage-tabs" role="tablist" aria-label={t('studio.directorDesk')}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={stageView === 'preview'}
                  className={stageView === 'preview' ? 'on' : undefined}
                  onClick={() => setStageView('preview')}
                >
                  {t('studio.preview')}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={stageView === 'program'}
                  className={stageView === 'program' ? 'on' : undefined}
                  onClick={() => setStageView('program')}
                >
                  {t('studio.program')}
                </button>
              </div>
              <small className="muted">{(stageView === 'program' ? program : preview).name}</small>
              <button
                type="button"
                className="icon-btn studio-fs"
                aria-label={t('studio.fullscreenProgram')}
                title={t('studio.fullscreenProgram')}
                onClick={() => toggleFullscreen(stageRef.current)}
              >
                <Icon name="fullscreen" size={18} />
              </button>
              <select
                className="studio-transition"
                aria-label={t('studio.transition')}
                value={state.transition}
                onChange={(e) => setTransitionMode(e.target.value as 'cut' | 'fade')}
              >
                <option value="cut">{t('studio.transitionCut')}</option>
                <option value="fade">{t('studio.transitionFade')}</option>
              </select>
              <button
                type="button"
                className="btn text small"
                onClick={() => pullProgram()}
                title={t('studio.pullProgramHelp')}
                aria-label={t('studio.pullProgram')}
              >
                <Icon name="content_copy" size={16} />
              </button>
              <button
                type="button"
                className="btn small studio-take"
                disabled={!dirty}
                onClick={() => goLive()}
                title={t('studio.goLiveHelp')}
              >
                <Icon name="play_arrow" size={18} />
                {t('studio.cutToProgram')}
              </button>
            </header>
            <div className="studio-preview">
              <StudioCanvas
                state={stageView === 'program' ? program : preview}
                tracks={tracks}
                emptyText={stageView === 'program' ? t('studio.emptyProgram') : t('studio.emptyStage')}
                fadeKey={
                  stageView === 'program' && state.transition === 'fade' ? bodyKey(program) : undefined
                }
                vertical={state.vertical}
                showMeters
                showGuides={state.guides}
                onVideoEnded={(id) => advanceVideo(stageView === 'program' ? 'program' : 'preview', id)}
                onVideoDuration={noteVideoDuration}
              />
            </div>
          </section>
        )}
      </div>

      <button
        type="button"
        className="studio-split studio-split-h"
        aria-label={t('studio.resizeRow')}
        title={`${t('studio.resizeRow')} · ${t('studio.resetDesk')} (Home)`}
        onPointerDown={startRowDrag}
        onDoubleClick={() => resetDesk()}
      />

      <div className="studio-desk-bottom">
        <div className="studio-scenes" role="toolbar" aria-label={t('studio.scenes')}>
          {state.scenes.map((sc) => {
            const isProgram = sc.id === program.id;
            const isPreview = sc.id === preview.id;
            return (
              <span key={sc.id} className="studio-scene-chip">
                {isProgram ? (
                  <span
                    className={['studio-scene-btn', 'program', 'static', props.onAir ? 'on-air' : '']
                      .filter(Boolean)
                      .join(' ')}
                    aria-current="true"
                    title={t('studio.programHint')}
                  >
                    {sc.name}
                    {props.onAir && <small>{t('studio.onAirShort')}</small>}
                  </span>
                ) : (
                  <button
                    type="button"
                    className={[
                      'studio-scene-btn',
                      isPreview ? 'on' : '',
                      isProgram ? 'program' : '',
                      isProgram && props.onAir ? 'on-air' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    onClick={() => loadPreview(sc.id)}
                    onDoubleClick={() => {
                      const name = window.prompt(t('studio.renameScene'), sc.name);
                      if (name) rename(sc.id, name);
                    }}
                    aria-pressed={isPreview}
                    title={t('studio.sceneHint')}
                  >
                    {sc.name}
                  </button>
                )}
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={t('studio.duplicateScene')}
                  title={t('studio.duplicateScene')}
                  onClick={() => duplicate(sc.id)}
                >
                  <Icon name="content_copy" size={14} />
                </button>
                {sc.id !== program.id && state.scenes.length > 2 && (
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={t('studio.deleteScene')}
                    onClick={() => removeScene(sc.id)}
                  >
                    <Icon name="close" size={14} />
                  </button>
                )}
              </span>
            );
          })}
          <button type="button" className="btn text small" onClick={() => newScene()}>
            <Icon name="add" size={16} />
            {t('studio.addScene')}
          </button>
        </div>

        <div className="studio-toolbar" role="toolbar" aria-label={t('studio.layoutTitle')}>
          <div className="studio-layouts" role="radiogroup" aria-label={t('studio.layoutTitle')}>
            {STUDIO_LAYOUTS.map((l) => (
              <button
                key={l}
                type="button"
                role="radio"
                aria-checked={preview.layout === l}
                className={preview.layout === l ? 'studio-layout-btn on' : 'studio-layout-btn'}
                onClick={() => changePreview((s) => ({ ...s, layout: l }))}
              >
                <span className={`studio-layout-icon ${l}`} aria-hidden>
                  <i />
                  <i />
                  <i />
                </span>
                {t(LAYOUT_LABEL[l])}
              </button>
            ))}
          </div>
        </div>
        <section className="studio-backstage" aria-label={t('studio.backstage')}>
          <h4>
            {t('studio.backstage')} <small className="muted">{t('studio.backstageHint')}</small>
          </h4>
          <ul>
            {people.map((p) => {
              const name = displayName(p, t('room.aiAssistant'));
              const onStage = preview.stage.includes(p.identity);
              const onAir = program.stage.includes(p.identity);
              const tally = onAir ? 'on-air' : onStage ? 'ready' : 'safe';
              const camera = tracks.find(
                (r) => r.participant.identity === p.identity && r.source === Track.Source.Camera,
              );
              return (
                <li key={p.identity} className={onStage ? 'on-stage' : undefined}>
                  <Thumb trackRef={camera} name={name} />
                  <span className="studio-person">
                    <span className="studio-person-name">
                      <strong>{name}</strong>
                      <QualityBadge participant={p} />
                    </span>
                    <small className={`studio-tally ${tally}`}>
                      {onAir
                        ? t('studio.tally.onAir')
                        : onStage
                          ? t('studio.tally.ready')
                          : t('studio.tally.safe')}
                    </small>
                  </span>
                  <span className="studio-person-actions">
                    <button
                      type="button"
                      className={onStage ? 'btn tonal small' : 'btn small'}
                      onClick={() => toggleStage(p.identity)}
                    >
                      <Icon name={onStage ? 'arrow_downward' : 'arrow_upward'} size={16} />
                      {onStage ? t('studio.removeFromStage') : t('studio.addToStage')}
                    </button>
                    {sharing.has(p.identity) && (
                      <button
                        type="button"
                        className="btn text small"
                        aria-pressed={preview.screen === p.identity}
                        onClick={() => toggleScreen(p.identity)}
                      >
                        <Icon name="present_to_all" size={16} />
                        {preview.screen === p.identity ? t('studio.hideScreen') : t('studio.showScreen')}
                      </button>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </div>
  );
}

/** Someone invited to the show: they see Program (on air) only. */
function Guest() {
  const t = useT();
  const room = useRoomContext();
  const studio = useStudioState();
  const program = programScene(studio);
  const tracks = useStudioTracks();
  const onStage = program.stage.includes(room.localParticipant.identity);
  const onPreview = previewScene(studio).stage.includes(room.localParticipant.identity);
  const fadeKey = studio.transition === 'fade' ? JSON.stringify(program) : undefined;
  return (
    <div className="studio-main">
      <div className="studio-preview">
        <StudioCanvas
          state={program}
          tracks={tracks}
          emptyText={t('studio.emptyStageGuest')}
          fadeKey={fadeKey}
          vertical={studio.vertical}
        />
      </div>
      <p
        className={onStage ? 'studio-status live' : onPreview ? 'studio-status ready' : 'studio-status'}
        role="status"
      >
        <Icon name={onStage ? 'live_tv' : onPreview ? 'schedule' : 'shield'} size={18} />
        {onStage
          ? t('studio.youAreOnStage')
          : onPreview
            ? t('studio.youAreReady')
            : t('studio.youAreBackstage')}
      </p>
    </div>
  );
}

export function StudioMain(props: {
  producer: boolean;
  control: StudioControl;
  onAir: boolean;
  onError: (message: string) => void;
}) {
  return props.producer ? (
    <Producer control={props.control} onAir={props.onAir} onError={props.onError} />
  ) : (
    <Guest />
  );
}

const newId = () => crypto.randomUUID().replaceAll('-', '').slice(0, 12);

/** Side panel: banners, name tags and look for the Preview (draft) scene. */
export function StudioPanel(props: { control: StudioControl; slug: string; token: string }) {
  const t = useT();
  const { preview, changePreview } = props.control;
  const [text, setText] = useState('');
  const [style, setStyle] = useState<StudioBanner['style']>('bar');
  const [tab, setTab] = useState<'sources' | 'banners' | 'look' | 'media'>('sources');
  const [brand, setBrand] = useState(preview.brand);
  const brandKey = JSON.stringify(preview.brand);
  useEffect(() => setBrand(JSON.parse(brandKey) as StudioBrand), [brandKey]);

  function addBanner(e: FormEvent) {
    e.preventDefault();
    const value = text.trim();
    if (!value || preview.banners.length >= MAX_BANNERS) return;
    const id = newId();
    changePreview((s) => ({ ...s, banners: [...s.banners, { id, text: value, style }], banner: id }));
    setText('');
  }

  return (
    <div className="meet-panel-body studio-panel">
      <p className="muted small-print">{t('studio.panelPreviewHint')}</p>
      <div className="studio-tabs" role="tablist" aria-label={t('studio.panel.title')}>
        {(['sources', 'banners', 'look', 'media'] as const).map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={tab === id ? 'on' : undefined}
            onClick={() => setTab(id)}
          >
            {t(`studio.tabs.${id}` as MessageKey)}
          </button>
        ))}
      </div>
      {tab === 'sources' && <StudioSourcesPanel control={props.control} />}
      {tab === 'media' && <StudioMedia control={props.control} slug={props.slug} token={props.token} />}
      {tab === 'banners' && (
        <>
          <h4>{t('studio.banners')}</h4>
          <form className="studio-banner-form" onSubmit={addBanner}>
            <textarea
              value={text}
              maxLength={MAX_BANNER_CHARS}
              rows={2}
              onChange={(e) => setText(e.target.value)}
              placeholder={t('studio.bannerPlaceholder')}
              aria-label={t('studio.bannerText')}
            />
            <div className="row">
              <select
                value={style}
                onChange={(e) => setStyle(e.target.value as StudioBanner['style'])}
                aria-label={t('studio.bannerStyle')}
              >
                <option value="bar">{t('studio.bannerBar')}</option>
                <option value="ticker">{t('studio.bannerTicker')}</option>
              </select>
              <button className="btn small" disabled={!text.trim() || preview.banners.length >= MAX_BANNERS}>
                <Icon name="add" size={16} />
                {t('studio.addBanner')}
              </button>
            </div>
          </form>
          {preview.banners.length === 0 ? (
            <p className="muted">{t('studio.noBanners')}</p>
          ) : (
            <ul className="studio-banner-list">
              {preview.banners.map((b) => {
                const shown = preview.banner === b.id;
                return (
                  <li key={b.id} className={shown ? 'shown' : undefined}>
                    <button
                      type="button"
                      className="studio-banner-pick"
                      aria-pressed={shown}
                      onClick={() => changePreview((s) => ({ ...s, banner: shown ? null : b.id }))}
                    >
                      <span>{b.text}</span>
                      <small>
                        {b.style === 'ticker' ? t('studio.bannerTicker') : t('studio.bannerBar')} ·{' '}
                        {shown ? t('studio.bannerShown') : t('studio.bannerShow')}
                      </small>
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={t('studio.deleteBanner')}
                      onClick={() =>
                        changePreview((s) => ({
                          ...s,
                          banners: s.banners.filter((x) => x.id !== b.id),
                          banner: s.banner === b.id ? null : s.banner,
                        }))
                      }
                    >
                      <Icon name="delete" size={18} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
      {tab === 'look' && (
        <>
          <h4>{t('studio.look')}</h4>
          <label className="switch">
            <input
              type="checkbox"
              checked={preview.names}
              onChange={(e) => changePreview((s) => ({ ...s, names: e.target.checked }))}
            />
            <span>{t('studio.showNames')}</span>
          </label>
          <label className="switch">
            <input
              type="checkbox"
              checked={props.control.guides}
              onChange={(e) => props.control.setGuides(e.target.checked)}
            />
            <span>{t('studio.safeGuides')}</span>
          </label>
          <p className="muted small-print">{t('studio.safeGuidesHint')}</p>
          {preview.layout === 'pip' && (
            <div className="studio-pip-settings">
              <label>
                {t('studio.pipCorner')}
                <select
                  value={preview.pipCorner}
                  onChange={(e) =>
                    changePreview((s) => ({ ...s, pipCorner: e.target.value as StudioPipCorner }))
                  }
                >
                  <option value="br">{t('studio.pip.br')}</option>
                  <option value="bl">{t('studio.pip.bl')}</option>
                  <option value="tr">{t('studio.pip.tr')}</option>
                  <option value="tl">{t('studio.pip.tl')}</option>
                </select>
              </label>
              <label>
                {t('studio.pipSize')}
                <select
                  value={preview.pipSize}
                  onChange={(e) => changePreview((s) => ({ ...s, pipSize: e.target.value as StudioPipSize }))}
                >
                  <option value="sm">{t('studio.pip.sm')}</option>
                  <option value="md">{t('studio.pip.md')}</option>
                  <option value="lg">{t('studio.pip.lg')}</option>
                </select>
              </label>
            </div>
          )}
          <form
            className="studio-brand"
            onSubmit={(e) => {
              e.preventDefault();
              const logo = brand.logo?.trim() || null;
              if (logo && !logo.startsWith('https://')) return;
              changePreview((s) => ({ ...s, brand: { ...brand, logo } }));
            }}
          >
            <label>
              {t('studio.accentColor')}
              <input
                type="color"
                value={brand.color}
                onChange={(e) => setBrand({ ...brand, color: e.target.value })}
              />
            </label>
            <label>
              {t('studio.backgroundColor')}
              <input
                type="color"
                value={brand.background}
                onChange={(e) => setBrand({ ...brand, background: e.target.value })}
              />
            </label>
            <label className="wide">
              {t('studio.logo')}
              <input
                className="field"
                type="url"
                inputMode="url"
                value={brand.logo ?? ''}
                placeholder="https://…"
                onChange={(e) => setBrand({ ...brand, logo: e.target.value })}
              />
              <small className="muted">{t('studio.logoHint')}</small>
            </label>
            <button className="btn small" disabled={JSON.stringify(brand) === brandKey}>
              {t('studio.applyLook')}
            </button>
          </form>
        </>
      )}
    </div>
  );
}
