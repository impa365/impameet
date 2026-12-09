/**
 * Studio stage: scenes with Program/Preview (OBS desk), overlays and browser sources.
 * The producer edits Preview; Cut/Fade copies Preview into Program. Egress sees Program.
 */

export const STUDIO_LAYOUTS = ['solo', 'grid', 'leader', 'screen', 'pip'] as const;
export type StudioLayout = (typeof STUDIO_LAYOUTS)[number];
export type StudioPipCorner = 'br' | 'bl' | 'tr' | 'tl';
export type StudioPipSize = 'sm' | 'md' | 'lg';

export const STUDIO_SOURCE_TYPES = ['browser', 'image', 'video', 'text', 'clock'] as const;
export type StudioSourceType = (typeof STUDIO_SOURCE_TYPES)[number];
export const STUDIO_CLOCK_FORMATS = ['time', 'seconds', 'date'] as const;
export type StudioClockFormat = (typeof STUDIO_CLOCK_FORMATS)[number];

export const MAX_ON_STAGE = 9;
export const MAX_BANNERS = 20;
export const MAX_BANNER_CHARS = 200;
export const MAX_SCENES = 12;
export const MAX_SOURCES = 16;
export const MAX_SOURCE_URL = 2000;
export const MAX_SOURCE_TEXT = 500;

export interface StudioBanner {
  id: string;
  text: string;
  /** "bar": fixed at the bottom; "ticker": scrolls across. */
  style: 'bar' | 'ticker';
}

export interface StudioBrand {
  color: string;
  background: string;
  logo: string | null;
}

/** Position as % of the 16:9 canvas (0–100). */
export interface StudioBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface StudioSourceBase {
  id: string;
  name: string;
  visible: boolean;
  z: number;
  opacity: number;
  box: StudioBox;
}

export interface StudioBrowserSource extends StudioSourceBase {
  type: 'browser';
  /** https URL — Live Pix, alerts, any browser source. */
  url: string;
  /** Mute iframe audio when possible. */
  muted: boolean;
}

export interface StudioImageSource extends StudioSourceBase {
  type: 'image';
  url: string;
}

export interface StudioVideoSource extends StudioSourceBase {
  type: 'video';
  url: string;
  loop: boolean;
  muted: boolean;
  fit: 'contain' | 'cover';
  /** Playback volume 0..1; the Egress captures the page audio at this level. */
  volume: number;
  playing: boolean;
  /** Epoch milliseconds when the current play started; null when paused/stopped. */
  startedAt: number | null;
  /** Seconds into the media at the start/pause point. */
  offset: number;
  /** Video length in seconds, learned from the browser; lets the server advance the queue. */
  duration: number | null;
  /** Video source id to play when this one ends; null stops after it. */
  nextId: string | null;
}

export const MAX_PLAYHEAD_SECONDS = 24 * 60 * 60;

function parsePlayout(d: Record<string, unknown>) {
  return {
    volume: clamp(Number(d.volume) ?? 1, 0, 1),
    playing: d.playing !== false,
    startedAt: typeof d.startedAt === 'number' && Number.isFinite(d.startedAt) ? d.startedAt : null,
    offset: clamp(Number(d.offset) || 0, 0, MAX_PLAYHEAD_SECONDS),
    duration:
      typeof d.duration === 'number' && Number.isFinite(d.duration) && d.duration > 0
        ? Math.min(d.duration, MAX_PLAYHEAD_SECONDS)
        : null,
    nextId: typeof d.nextId === 'string' && d.nextId.length > 0 && d.nextId.length <= 40 ? d.nextId : null,
  };
}

export interface StudioTextSource extends StudioSourceBase {
  type: 'text';
  text: string;
  /** Plain text box, or a news-style lower third with a second line. */
  variant: 'plain' | 'lower';
  subtext: string;
  color: string;
  background: string;
  align: 'left' | 'center' | 'right';
  size: number;
}

export interface StudioClockSource extends StudioSourceBase {
  type: 'clock';
  format: StudioClockFormat;
  color: string;
  background: string;
  align: 'left' | 'center' | 'right';
  size: number;
}

export type StudioSource =
  | StudioBrowserSource
  | StudioImageSource
  | StudioVideoSource
  | StudioTextSource
  | StudioClockSource;

/** Layout + people + overlays for one scene (what the canvas draws). */
export interface StudioSceneBody {
  layout: StudioLayout;
  stage: string[];
  screen: string | null;
  banners: StudioBanner[];
  banner: string | null;
  names: boolean;
  brand: StudioBrand;
  /** Where the people box sits in the PIP layout. */
  pipCorner: StudioPipCorner;
  /** How much of the screen the PIP people box takes. */
  pipSize: StudioPipSize;
  /** Layered sources (browser / image / text / clock), drawn above people. */
  sources: StudioSource[];
}

export interface StudioScene extends StudioSceneBody {
  id: string;
  name: string;
}

export interface StudioState {
  scenes: StudioScene[];
  programId: string;
  previewId: string;
  transition: 'cut' | 'fade';
  /** Output format: horizontal 16:9 (default) or vertical 9:16. */
  vertical: boolean;
  /** Safe-area guides on the producer's monitors; never part of the egress. */
  guides: boolean;
}

const DEFAULT_BRAND: StudioBrand = { color: '#2563eb', background: '#0f172a', logo: null };
const DEFAULT_BOX: StudioBox = { x: 5, y: 5, w: 40, h: 30 };

const DEFAULT_BODY: StudioSceneBody = {
  layout: 'grid',
  stage: [],
  screen: null,
  banners: [],
  banner: null,
  names: true,
  brand: DEFAULT_BRAND,
  pipCorner: 'br',
  pipSize: 'md',
  sources: [],
};

function newId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

function newSceneId(): string {
  return newId('sc');
}

export function makeScene(name: string, body: Partial<StudioSceneBody> = {}, id?: string): StudioScene {
  return {
    id: id ?? newSceneId(),
    name: name.trim().slice(0, 40) || 'Cena',
    ...DEFAULT_BODY,
    ...body,
    brand: { ...DEFAULT_BRAND, ...body.brand },
    sources: body.sources ? body.sources.map(cloneSource) : [],
  };
}

export const EMPTY_STUDIO: StudioState = (() => {
  const program = makeScene('Programa', {}, 'sc_program');
  const preview = makeScene('Montagem', {}, 'sc_preview');
  return {
    scenes: [program, preview],
    programId: program.id,
    previewId: preview.id,
    transition: 'cut',
    vertical: false,
    guides: false,
  };
})();

/** Ready-made overlays the director can drop into Preview. */
export const SOURCE_PRESETS: {
  id: string;
  labelKey: string;
  build: () => StudioSource;
}[] = [
  {
    id: 'livepix',
    labelKey: 'studio.preset.livepix',
    build: () => ({
      id: newId('src'),
      type: 'browser',
      name: 'Live Pix',
      url: 'https://livepix.gg/',
      muted: true,
      visible: true,
      z: 10,
      opacity: 1,
      box: { x: 62, y: 8, w: 34, h: 50 },
    }),
  },
  {
    id: 'alert',
    labelKey: 'studio.preset.alert',
    build: () => ({
      id: newId('src'),
      type: 'browser',
      name: 'Alertas',
      url: 'https://',
      muted: true,
      visible: true,
      z: 20,
      opacity: 1,
      box: { x: 20, y: 20, w: 60, h: 40 },
    }),
  },
  {
    id: 'lower',
    labelKey: 'studio.preset.lower',
    build: () => ({
      id: newId('src'),
      type: 'text',
      name: 'GC de jornal',
      text: 'Nome do convidado',
      variant: 'lower',
      subtext: 'Cargo · Cidade',
      color: '#ffffff',
      background: '#0f172ad9',
      align: 'left',
      size: 28,
      visible: true,
      z: 15,
      opacity: 1,
      box: { x: 4, y: 70, w: 52, h: 18 },
    }),
  },
  {
    id: 'qr',
    labelKey: 'studio.preset.qr',
    build: () => ({
      id: newId('src'),
      type: 'image',
      name: 'QR / imagem',
      url: 'https://',
      visible: true,
      z: 12,
      opacity: 1,
      box: { x: 72, y: 62, w: 22, h: 28 },
    }),
  },
  {
    id: 'video',
    labelKey: 'studio.preset.video',
    build: () => ({
      id: newId('src'),
      type: 'video',
      name: 'Vídeo / B-roll',
      url: 'https://',
      loop: true,
      muted: true,
      fit: 'cover',
      volume: 1,
      playing: true,
      startedAt: null,
      offset: 0,
      duration: null,
      nextId: null,
      visible: true,
      z: 18,
      opacity: 1,
      box: { x: 20, y: 20, w: 60, h: 50 },
    }),
  },
  {
    id: 'clock',
    labelKey: 'studio.preset.clock',
    build: () => ({
      id: newId('src'),
      type: 'clock',
      name: 'Relógio',
      format: 'time' as const,
      color: '#ffffff',
      background: '#00000099',
      align: 'center' as const,
      size: 36,
      visible: true,
      z: 25,
      opacity: 1,
      box: { x: 78, y: 4, w: 18, h: 10 },
    }),
  },
];

const HEX = /^#[0-9a-f]{6}$/i;
const HEXA = /^#[0-9a-f]{6,8}$/i;
const isLayout = (v: unknown): v is StudioLayout => STUDIO_LAYOUTS.includes(v as StudioLayout);
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function parseBox(raw: unknown): StudioBox {
  const b = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    x: clamp(Number(b.x), 0, 100),
    y: clamp(Number(b.y), 0, 100),
    w: clamp(Number(b.w) || DEFAULT_BOX.w, 2, 100),
    h: clamp(Number(b.h) || DEFAULT_BOX.h, 2, 100),
  };
}

function safeHttps(url: string): string {
  const u = url.trim().slice(0, MAX_SOURCE_URL);
  return u.startsWith('https://') ? u : '';
}

function cloneSource(s: StudioSource): StudioSource {
  return { ...s, box: { ...s.box } };
}

function parseSource(raw: unknown): StudioSource | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Record<string, unknown>;
  const id = text(d.id, 40) || newId('src');
  const name = text(d.name, 60) || 'Fonte';
  const base = {
    id,
    name,
    visible: d.visible !== false,
    z: clamp(Number(d.z) || 0, 0, 100),
    opacity: clamp(Number(d.opacity) ?? 1, 0, 1),
    box: parseBox(d.box),
  };
  if (d.type === 'browser') {
    const url = safeHttps(typeof d.url === 'string' ? d.url : '');
    if (!url && typeof d.url === 'string' && d.url.trim() === 'https://') {
      return { ...base, type: 'browser', url: 'https://', muted: d.muted !== false };
    }
    if (!url) return null;
    return { ...base, type: 'browser', url, muted: d.muted !== false };
  }
  if (d.type === 'image') {
    const url = safeHttps(typeof d.url === 'string' ? d.url : '');
    if (!url && typeof d.url === 'string' && d.url.trim().startsWith('https://')) {
      return { ...base, type: 'image', url: d.url.trim().slice(0, MAX_SOURCE_URL) };
    }
    if (!url) return null;
    return { ...base, type: 'image', url };
  }
  if (d.type === 'video') {
    const url = safeHttps(typeof d.url === 'string' ? d.url : '');
    if (!url && typeof d.url === 'string' && d.url.trim().startsWith('https://')) {
      return {
        ...base,
        type: 'video',
        url: d.url.trim().slice(0, MAX_SOURCE_URL),
        loop: d.loop !== false,
        muted: d.muted !== false,
        fit: d.fit === 'contain' ? 'contain' : 'cover',
        ...parsePlayout(d),
      };
    }
    if (!url) return null;
    return {
      ...base,
      type: 'video',
      url,
      loop: d.loop !== false,
      muted: d.muted !== false,
      fit: d.fit === 'contain' ? 'contain' : 'cover',
      ...parsePlayout(d),
    };
  }
  if (d.type === 'text') {
    const content = text(d.text, MAX_SOURCE_TEXT);
    if (!content) return null;
    const color = typeof d.color === 'string' && HEXA.test(d.color) ? d.color : '#ffffff';
    const background =
      typeof d.background === 'string' && HEXA.test(d.background) ? d.background : '#00000099';
    const align = d.align === 'center' || d.align === 'right' ? d.align : 'left';
    return {
      ...base,
      type: 'text',
      text: content,
      variant: d.variant === 'lower' ? 'lower' : 'plain',
      subtext: text(d.subtext, 120),
      color,
      background,
      align,
      size: clamp(Number(d.size) || 24, 12, 96),
    };
  }
  if (d.type === 'clock') {
    const format = d.format === 'seconds' || d.format === 'date' ? d.format : ('time' as const);
    const color = typeof d.color === 'string' && HEXA.test(d.color) ? d.color : '#ffffff';
    const background =
      typeof d.background === 'string' && HEXA.test(d.background) ? d.background : '#00000099';
    const align = d.align === 'left' || d.align === 'right' ? d.align : 'center';
    return {
      ...base,
      type: 'clock',
      format,
      color,
      background,
      align,
      size: clamp(Number(d.size) || 32, 12, 96),
    };
  }
  return null;
}

function parseBanners(raw: unknown): StudioBanner[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((b): b is Record<string, unknown> => !!b && typeof b === 'object')
    .map((b) => ({
      id: text(b.id, 40),
      text: text(b.text, MAX_BANNER_CHARS),
      style: b.style === 'ticker' ? ('ticker' as const) : ('bar' as const),
    }))
    .filter((b) => b.id && b.text)
    .slice(0, MAX_BANNERS);
}

function parseBrand(raw: unknown): StudioBrand {
  const brand = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const logo = text(brand.logo, 500);
  return {
    color: typeof brand.color === 'string' && HEX.test(brand.color) ? brand.color : DEFAULT_BRAND.color,
    background:
      typeof brand.background === 'string' && HEX.test(brand.background)
        ? brand.background
        : DEFAULT_BRAND.background,
    logo: logo.startsWith('https://') ? logo : null,
  };
}

function parseStage(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return [
    ...new Set(raw.filter((s): s is string => typeof s === 'string' && s.length > 0 && s.length <= 200)),
  ].slice(0, MAX_ON_STAGE);
}

function parseSceneBody(d: Record<string, unknown>): StudioSceneBody {
  const banners = parseBanners(d.banners);
  const sources = Array.isArray(d.sources)
    ? d.sources
        .map(parseSource)
        .filter((s): s is StudioSource => !!s)
        .slice(0, MAX_SOURCES)
    : [];
  return {
    layout: isLayout(d.layout) ? d.layout : DEFAULT_BODY.layout,
    stage: parseStage(d.stage),
    screen: typeof d.screen === 'string' && d.screen ? d.screen.slice(0, 200) : null,
    banners,
    banner: typeof d.banner === 'string' && banners.some((b) => b.id === d.banner) ? d.banner : null,
    names: d.names !== false,
    brand: parseBrand(d.brand),
    pipCorner: d.pipCorner === 'bl' || d.pipCorner === 'tr' || d.pipCorner === 'tl' ? d.pipCorner : 'br',
    pipSize: d.pipSize === 'sm' || d.pipSize === 'lg' ? d.pipSize : 'md',
    sources,
  };
}

function parseScene(raw: unknown, fallbackName: string): StudioScene | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Record<string, unknown>;
  const id = text(d.id, 40) || newSceneId();
  const name = text(d.name, 40) || fallbackName;
  return { id, name, ...parseSceneBody(d) };
}

function cloneSceneBody(scene: StudioSceneBody): StudioSceneBody {
  return {
    layout: scene.layout,
    stage: [...scene.stage],
    screen: scene.screen,
    banners: scene.banners.map((b) => ({ ...b })),
    banner: scene.banner,
    names: scene.names,
    brand: { ...scene.brand },
    pipCorner: scene.pipCorner,
    pipSize: scene.pipSize,
    sources: scene.sources.map(cloneSource),
  };
}

/** Reads a stage from anywhere (room metadata, the database): unknown parts fall back, never throw. */
export function parseStudio(raw: unknown): StudioState {
  let data: unknown = raw;
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw);
    } catch {
      return structuredClone(EMPTY_STUDIO);
    }
  }
  if (!data || typeof data !== 'object') return structuredClone(EMPTY_STUDIO);
  const d = data as Record<string, unknown>;

  if (Array.isArray(d.scenes) && d.scenes.length > 0) {
    const scenes = d.scenes
      .map((s, i) => parseScene(s, `Cena ${i + 1}`))
      .filter((s): s is StudioScene => !!s)
      .slice(0, MAX_SCENES);
    if (scenes.length === 0) return structuredClone(EMPTY_STUDIO);
    const ids = new Set(scenes.map((s) => s.id));
    const programId = typeof d.programId === 'string' && ids.has(d.programId) ? d.programId : scenes[0].id;
    const previewId = typeof d.previewId === 'string' && ids.has(d.previewId) ? d.previewId : programId;
    return {
      scenes,
      programId,
      previewId,
      transition: d.transition === 'fade' ? 'fade' : 'cut',
      vertical: d.vertical === true,
      guides: d.guides === true,
    };
  }

  const body = parseSceneBody(d);
  const program = makeScene('Programa', body, 'sc_program');
  const preview = makeScene('Montagem', cloneSceneBody(body), 'sc_preview');
  return {
    scenes: [program, preview],
    programId: program.id,
    previewId: preview.id,
    transition: 'cut',
    vertical: d.vertical === true,
    guides: d.guides === true,
  };
}

export function ensureDirectorPair(state: StudioState): StudioState {
  if (state.programId !== state.previewId) return state;
  if (state.scenes.length >= MAX_SCENES) return state;
  const program = programScene(state);
  const draft = makeScene('Montagem', cloneSceneBody(program));
  return parseStudio({
    ...state,
    scenes: [...state.scenes, draft],
    previewId: draft.id,
  });
}

export function programScene(state: StudioState): StudioScene {
  return state.scenes.find((s) => s.id === state.programId) ?? state.scenes[0] ?? EMPTY_STUDIO.scenes[0];
}

export function previewScene(state: StudioState): StudioScene {
  return state.scenes.find((s) => s.id === state.previewId) ?? programScene(state);
}

export function updatePreview(
  state: StudioState,
  edit: (scene: StudioScene) => StudioSceneBody & { name?: string },
): StudioState {
  const current = previewScene(state);
  const nextBody = edit(current);
  const next: StudioScene = {
    ...current,
    ...nextBody,
    id: current.id,
    name: (nextBody.name ?? current.name).trim().slice(0, 40) || current.name,
    brand: { ...DEFAULT_BRAND, ...nextBody.brand },
    sources: (nextBody.sources ?? current.sources).map(cloneSource).slice(0, MAX_SOURCES),
  };
  return parseStudio({
    ...state,
    scenes: state.scenes.map((s) => (s.id === current.id ? next : s)),
  });
}

/** Edit the Program in place (playout controls for what is already on air). */
export function updateProgram(
  state: StudioState,
  edit: (scene: StudioScene) => StudioSceneBody,
): StudioState {
  const current = programScene(state);
  const nextBody = edit(current);
  const next: StudioScene = {
    ...current,
    ...nextBody,
    id: current.id,
    name: current.name,
    brand: { ...DEFAULT_BRAND, ...nextBody.brand },
    sources: (nextBody.sources ?? current.sources).map(cloneSource).slice(0, MAX_SOURCES),
  };
  return parseStudio({
    ...state,
    scenes: state.scenes.map((s) => (s.id === current.id ? next : s)),
  });
}

/** Videos in playlist order: follow `nextId` links, then append unreferenced videos in scene order. */
export function videoQueue(scene: StudioScene): StudioVideoSource[] {
  const videos = scene.sources.filter((source): source is StudioVideoSource => source.type === 'video');
  const byId = new Map(videos.map((video) => [video.id, video]));
  const referenced = new Set(videos.map((video) => video.nextId).filter((id): id is string => id !== null));
  const ordered: StudioVideoSource[] = [];
  const seen = new Set<string>();
  const walk = (start: StudioVideoSource) => {
    let current: StudioVideoSource | undefined = start;
    while (current && !seen.has(current.id)) {
      seen.add(current.id);
      ordered.push(current);
      current = current.nextId ? byId.get(current.nextId) : undefined;
    }
  };
  for (const video of videos) if (!referenced.has(video.id)) walk(video);
  for (const video of videos) if (!seen.has(video.id)) walk(video);
  return ordered;
}

/** Rewrites the playlist links to the given order; items with a successor stop looping. */
export function chainVideoQueue(scene: StudioScene, ids: string[]): StudioScene {
  const videos = scene.sources.filter((source): source is StudioVideoSource => source.type === 'video');
  const known = new Set(videos.map((video) => video.id));
  const order: string[] = [];
  for (const id of ids) if (known.has(id) && !order.includes(id)) order.push(id);
  for (const video of videoQueue(scene)) if (!order.includes(video.id)) order.push(video.id);
  const next = new Map<string, string>();
  for (let index = 0; index < order.length - 1; index += 1) {
    next.set(order[index], order[index + 1]);
  }
  return {
    ...scene,
    sources: scene.sources.map((source) =>
      source.type !== 'video'
        ? source
        : {
            ...source,
            nextId: next.get(source.id) ?? null,
            ...(next.has(source.id) ? { loop: false } : {}),
          },
    ),
  };
}

const PLAYLIST_GRACE_MS = 1_000;

/**
 * Server fallback for the playlist: when a Program video has run past its stored duration, stop it
 * and start the linked next one. Returns null while nothing is due.
 */
export function advanceProgramPlaylist(state: StudioState, now = Date.now()): StudioState | null {
  const program = programScene(state);
  const scene = state.scenes.find((item) => item.id === program.id);
  if (!scene) return null;
  const ended = scene.sources.find((source): source is StudioVideoSource => {
    if (source.type !== 'video' || !source.playing || source.loop) return false;
    if (source.startedAt === null || source.duration === null) return false;
    const remaining = Math.max(0, source.duration - source.offset) * 1000;
    return now >= source.startedAt + remaining + PLAYLIST_GRACE_MS;
  });
  if (!ended) return null;
  const next = ended.nextId
    ? scene.sources.find(
        (source): source is StudioVideoSource => source.type === 'video' && source.id === ended.nextId,
      )
    : null;
  const sources = scene.sources.map((source) => {
    if (source.type !== 'video') return source;
    if (source.id === ended.id) return { ...source, playing: false, startedAt: null, offset: 0 };
    if (next && source.id === next.id) return { ...source, playing: true, startedAt: now, offset: 0 };
    return source;
  });
  return {
    ...state,
    scenes: state.scenes.map((item) => (item.id === scene.id ? { ...scene, sources } : item)),
  };
}

/** Copy Preview → Program (OBS Transition). */
export function cutPreviewToProgram(state: StudioState): StudioState {
  const preview = previewScene(state);
  const program = programScene(state);
  if (preview.id === program.id) return state;
  const copied: StudioScene = {
    ...program,
    ...cloneSceneBody(preview),
    id: program.id,
    name: program.name,
  };
  return parseStudio({
    ...state,
    scenes: state.scenes.map((s) => (s.id === program.id ? copied : s)),
  });
}

export function setPreviewScene(state: StudioState, sceneId: string): StudioState {
  if (!state.scenes.some((s) => s.id === sceneId)) return state;
  // Program is the output, never a draft. Pointing Preview at it would force ensureDirectorPair
  // to create a duplicate scene; clicking the Program chip must not clone the whole stage.
  if (sceneId === state.programId) return state;
  return { ...state, previewId: sceneId };
}

export function setTransition(state: StudioState, transition: 'cut' | 'fade'): StudioState {
  return { ...state, transition };
}

export function setVertical(state: StudioState, vertical: boolean): StudioState {
  return { ...state, vertical };
}

export function setGuides(state: StudioState, guides: boolean): StudioState {
  return { ...state, guides };
}

export function addScene(state: StudioState, name?: string): StudioState {
  if (state.scenes.length >= MAX_SCENES) return state;
  const scene = makeScene(name ?? `Cena ${state.scenes.length + 1}`, {
    ...cloneSceneBody(previewScene(state)),
    stage: [],
    screen: null,
  });
  return parseStudio({
    ...state,
    scenes: [...state.scenes, scene],
    previewId: scene.id,
  });
}

export function renameScene(state: StudioState, sceneId: string, name: string): StudioState {
  const next = name.trim().slice(0, 40);
  if (!next) return state;
  return parseStudio({
    ...state,
    scenes: state.scenes.map((s) => (s.id === sceneId ? { ...s, name: next } : s)),
  });
}

export function deleteScene(state: StudioState, sceneId: string): StudioState {
  if (state.scenes.length <= 2) return state;
  if (sceneId === state.programId) return state;
  const scenes = state.scenes.filter((s) => s.id !== sceneId);
  if (scenes.length === state.scenes.length) return state;
  // Prefer another draft as Preview — never silently edit Program after a delete.
  const previewId =
    state.previewId === sceneId
      ? (scenes.find((s) => s.id !== state.programId)?.id ?? state.programId)
      : state.previewId;
  return ensureDirectorPair(parseStudio({ ...state, scenes, previewId }));
}

/** Duplicate any scene into a new Preview draft. */
export function duplicateScene(state: StudioState, sceneId: string): StudioState {
  if (state.scenes.length >= MAX_SCENES) return state;
  const source = state.scenes.find((s) => s.id === sceneId);
  if (!source) return state;
  const copy = makeScene(`${source.name} · cópia`.slice(0, 40), cloneSceneBody(source));
  return parseStudio({
    ...state,
    scenes: [...state.scenes, copy],
    previewId: copy.id,
  });
}

/** Pull what is on air into the Preview desk (OBS “studio mode” reverse). */
export function copyProgramToPreview(state: StudioState): StudioState {
  const program = programScene(state);
  const preview = previewScene(state);
  if (preview.id === program.id) return state;
  const copied: StudioScene = {
    ...preview,
    ...cloneSceneBody(program),
    id: preview.id,
    name: preview.name,
  };
  return parseStudio({
    ...state,
    scenes: state.scenes.map((s) => (s.id === preview.id ? copied : s)),
  });
}

/** Format a clock source for the canvas (locale-aware). */
export function formatClock(format: StudioClockFormat, at = new Date(), locale = 'pt-BR'): string {
  if (format === 'date') {
    return at.toLocaleDateString(locale, { weekday: 'short', day: '2-digit', month: 'short' });
  }
  return at.toLocaleTimeString(locale, {
    hour: '2-digit',
    minute: '2-digit',
    second: format === 'seconds' ? '2-digit' : undefined,
    hour12: false,
  });
}

export function addSourceToPreview(state: StudioState, source: StudioSource): StudioState {
  return updatePreview(state, (s) => {
    if (s.sources.length >= MAX_SOURCES) return s;
    return { ...s, sources: [...s.sources, source] };
  });
}

export function updateSourceInPreview(
  state: StudioState,
  sourceId: string,
  patch: Partial<StudioSource>,
): StudioState {
  return updatePreview(state, (s) => ({
    ...s,
    sources: s.sources.map((src) => {
      if (src.id !== sourceId) return src;
      const merged = { ...src, ...patch, id: src.id, type: src.type } as StudioSource;
      return parseSource(merged) ?? src;
    }),
  }));
}

export function removeSourceFromPreview(state: StudioState, sourceId: string): StudioState {
  return updatePreview(state, (s) => ({
    ...s,
    sources: s.sources.filter((src) => src.id !== sourceId),
  }));
}

export function layoutShape(layout: StudioLayout): { max: number; screenFirst: boolean } {
  switch (layout) {
    case 'solo':
      return { max: 1, screenFirst: false };
    case 'leader':
      return { max: MAX_ON_STAGE, screenFirst: false };
    case 'screen':
    case 'pip':
      return { max: MAX_ON_STAGE, screenFirst: true };
    default:
      return { max: MAX_ON_STAGE, screenFirst: false };
  }
}

/** Sorted visible sources for painting (low z first). */
export function sortedSources(scene: StudioSceneBody): StudioSource[] {
  return [...scene.sources]
    .filter((s) => s.visible)
    .sort((a, b) => a.z - b.z || a.name.localeCompare(b.name));
}
