import { describe, expect, it } from 'vitest';
import { studioStateInput } from '@/server/validation';
import {
  EMPTY_STUDIO,
  MAX_ON_STAGE,
  MAX_SOURCES,
  SOURCE_PRESETS,
  addScene,
  addSourceToPreview,
  advanceProgramPlaylist,
  chainVideoQueue,
  copyProgramToPreview,
  cutPreviewToProgram,
  deleteScene,
  duplicateScene,
  formatClock,
  layoutShape,
  parseStudio,
  previewScene,
  programScene,
  removeSourceFromPreview,
  renameScene,
  setGuides,
  setTransition,
  updateProgram,
  setVertical,
  setPreviewScene,
  sortedSources,
  updatePreview,
  updateSourceInPreview,
  videoQueue,
} from '@/lib/studio';

describe('studio stage', () => {
  it('migrates a legacy flat stage into Program + Preview scenes', () => {
    const state = {
      layout: 'screen',
      stage: ['g-a', 'g-b'],
      screen: 'g-b',
      banners: [{ id: 'b1', text: ' Olá ', style: 'ticker' }],
      banner: 'b1',
      names: false,
      brand: { color: '#ABCDEF', background: '#000000', logo: 'https://x.test/l.png' },
    };
    const parsed = parseStudio(state);
    expect(parsed.scenes).toHaveLength(2);
    expect(parsed.programId).not.toBe(parsed.previewId);
    expect(programScene(parsed)).toMatchObject({
      layout: 'screen',
      stage: ['g-a', 'g-b'],
      screen: 'g-b',
      banner: 'b1',
      names: false,
      sources: [],
    });
    expect(previewScene(parsed).banners[0].text).toBe('Olá');
    expect(parseStudio(JSON.stringify(state)).scenes).toHaveLength(2);
  });

  it('never throws: anything unknown or unsafe falls back', () => {
    for (const raw of ['', 'not json', '42', null, undefined, 7, [], {}]) {
      const s = parseStudio(raw);
      expect(s.scenes.length).toBeGreaterThanOrEqual(2);
      expect(s.programId).not.toBe(s.previewId);
    }
    const odd = parseStudio({
      layout: 'mosaic',
      stage: ['g-a', 'g-a', 5, '', ...Array.from({ length: 20 }, (_, i) => `g-${i}`)],
      screen: '',
      banners: [
        { id: '', text: 'x' },
        { id: 'b2', text: '   ' },
        'nope',
        { id: 'b3', text: 'ok', style: 'weird' },
      ],
      banner: 'b2',
      brand: { color: 'red', background: 12, logo: 'javascript:alert(1)' },
      sources: [
        { type: 'browser', url: 'http://evil.test', name: 'bad' },
        { type: 'text', text: '', name: 'empty' },
        { type: 'clock', format: 'nope', color: '#fff', name: 'clk' },
      ],
    });
    expect(programScene(odd).layout).toBe('grid');
    expect(programScene(odd).stage).toHaveLength(MAX_ON_STAGE);
    expect(programScene(odd).stage[0]).toBe('g-a');
    expect(programScene(odd).screen).toBeNull();
    expect(programScene(odd).banners).toEqual([{ id: 'b3', text: 'ok', style: 'bar' }]);
    expect(programScene(odd).banner).toBeNull();
    expect(programScene(odd).brand).toEqual(EMPTY_STUDIO.scenes[0].brand);
    expect(programScene(odd).sources).toHaveLength(1);
    expect(programScene(odd).sources[0].type).toBe('clock');
  });

  it('edits Preview without changing Program until cut', () => {
    let state = parseStudio({});
    state = updatePreview(state, (s) => ({ ...s, stage: ['u-1'], layout: 'solo' }));
    expect(previewScene(state).stage).toEqual(['u-1']);
    expect(programScene(state).stage).toEqual([]);
    state = cutPreviewToProgram(state);
    expect(programScene(state).stage).toEqual(['u-1']);
    expect(programScene(state).layout).toBe('solo');
    expect(previewScene(state).stage).toEqual(['u-1']);
  });

  it('parses the vertical format and toggles it', () => {
    const state = parseStudio({});
    expect(state.vertical).toBe(false);
    expect(parseStudio({ vertical: true }).vertical).toBe(true);
    expect(parseStudio({ vertical: 'yes' }).vertical).toBe(false);
    expect(setVertical(state, true).vertical).toBe(true);
  });

  it('parses media playout state and edits the program', () => {
    const state = parseStudio({
      sources: [
        {
          id: 'src_media',
          type: 'video',
          name: 'Vinheta',
          url: 'https://example.test/sting.mp4',
          volume: 0.4,
          playing: true,
          startedAt: 123,
          offset: 5,
          duration: 42,
          nextId: 'src_next',
        },
      ],
    });
    const source = state.scenes[0].sources[0];
    expect(source).toMatchObject({
      type: 'video',
      volume: 0.4,
      playing: true,
      startedAt: 123,
      offset: 5,
      duration: 42,
      nextId: 'src_next',
    });
    const next = updateProgram(state, (scene) => ({
      ...scene,
      sources: scene.sources.map((item) =>
        item.type === 'video' ? { ...item, playing: false, startedAt: null } : item,
      ),
    }));
    const edited = next.scenes.find((scene) => scene.id === next.programId)?.sources[0];
    expect(edited).toMatchObject({ playing: false, startedAt: null });
  });

  it('orders the video queue and advances a program video when its time is up', () => {
    const video = (id: string, extra: Record<string, unknown> = {}) => ({
      id,
      type: 'video',
      name: id,
      url: `https://example.test/${id}.mp4`,
      loop: false,
      muted: true,
      fit: 'contain',
      volume: 1,
      playing: false,
      startedAt: null,
      offset: 0,
      duration: 10,
      nextId: null,
      visible: true,
      z: 1,
      opacity: 1,
      box: { x: 0, y: 0, w: 100, h: 100 },
      ...extra,
    });
    const parsed = parseStudio({
      sources: [video('a', { loop: true }), video('b'), video('c')],
    });
    const scene = programScene(parsed);
    expect(videoQueue(scene).map((item) => item.id)).toEqual(['a', 'b', 'c']);
    const chained = chainVideoQueue(scene, ['c', 'a', 'b']);
    expect(chained.sources.find((s) => s.id === 'c')).toMatchObject({ nextId: 'a', loop: false });
    expect(chained.sources.find((s) => s.id === 'a')).toMatchObject({ nextId: 'b', loop: false });
    expect(chained.sources.find((s) => s.id === 'b')).toMatchObject({ nextId: null });
    expect(videoQueue(chained).map((item) => item.id)).toEqual(['c', 'a', 'b']);

    const playing = updateProgram(parsed, (current) => ({
      ...current,
      sources: current.sources.map((item) =>
        item.id === 'a'
          ? { ...item, playing: true, startedAt: 1_000, duration: 10, nextId: 'b', loop: false }
          : item,
      ),
    }));
    expect(advanceProgramPlaylist(playing, 1_000 + 10_000)).toBeNull();
    const advanced = advanceProgramPlaylist(playing, 1_000 + 10_000 + 1_001);
    expect(advanced).not.toBeNull();
    const program = advanced!.scenes.find((item) => item.id === advanced!.programId)!;
    expect(program.sources.find((s) => s.id === 'a')).toMatchObject({
      playing: false,
      startedAt: null,
    });
    expect(program.sources.find((s) => s.id === 'b')).toMatchObject({
      playing: true,
      startedAt: 12_001,
      offset: 0,
    });
    const looping = updateProgram(playing, (current) => ({
      ...current,
      sources: current.sources.map((item) => (item.id === 'a' ? { ...item, loop: true } : item)),
    }));
    expect(advanceProgramPlaylist(looping, 20_000)).toBeNull();

    const noNext = updateProgram(playing, (current) => ({
      ...current,
      sources: current.sources
        .filter((item) => item.id !== 'b')
        .map((item) => (item.id === 'a' ? { ...item, nextId: null } : item)),
    }));
    const stopped = advanceProgramPlaylist(noNext, 20_000);
    expect(
      stopped?.scenes.find((item) => item.id === stopped.programId)?.sources.find((item) => item.id === 'a'),
    ).toMatchObject({ playing: false, startedAt: null, offset: 0 });
  });

  it('parses safe guides and PIP placement', () => {
    const state = parseStudio({ guides: true, pipCorner: 'tl', pipSize: 'lg' });
    expect(state.guides).toBe(true);
    expect(state.scenes[0].pipCorner).toBe('tl');
    expect(state.scenes[0].pipSize).toBe('lg');
    expect(setGuides(state, false).guides).toBe(false);
  });

  it('never duplicates the program scene when previewing it', () => {
    const state = parseStudio({});
    const next = setPreviewScene(state, state.programId);
    expect(next).toBe(state);
    expect(next.scenes).toHaveLength(2);
    expect(next.previewId).toBe(state.previewId);
  });

  it('adds scenes and knows layout shapes', () => {
    const withScene = addScene(parseStudio({}));
    expect(withScene.scenes.length).toBe(3);
    expect(layoutShape('solo')).toEqual({ max: 1, screenFirst: false });
    expect(layoutShape('grid').screenFirst).toBe(false);
    expect(layoutShape('leader').max).toBe(MAX_ON_STAGE);
    expect(layoutShape('screen').screenFirst).toBe(true);
    expect(layoutShape('pip').screenFirst).toBe(true);
  });

  it('keeps browser/image/video/text/clock sources and copies them on go-live', () => {
    let state = parseStudio({});
    const browser = SOURCE_PRESETS.find((p) => p.id === 'livepix')!.build();
    const lower = SOURCE_PRESETS.find((p) => p.id === 'lower')!.build();
    const video = SOURCE_PRESETS.find((p) => p.id === 'video')!.build();
    const clock = SOURCE_PRESETS.find((p) => p.id === 'clock')!.build();
    state = addSourceToPreview(state, browser);
    state = addSourceToPreview(state, lower);
    state = addSourceToPreview(state, video);
    state = addSourceToPreview(state, clock);
    expect(previewScene(state).sources).toHaveLength(4);
    expect(programScene(state).sources).toHaveLength(0);

    state = cutPreviewToProgram(state);
    expect(programScene(state).sources).toHaveLength(4);
    expect(
      programScene(state)
        .sources.map((s) => s.type)
        .sort(),
    ).toEqual(['browser', 'clock', 'text', 'video']);

    state = updateSourceInPreview(state, lower.id, { visible: false, text: 'Convidado' });
    expect(previewScene(state).sources.find((s) => s.id === lower.id)).toMatchObject({
      visible: false,
      text: 'Convidado',
    });
    expect(programScene(state).sources.find((s) => s.id === lower.id)?.visible).toBe(true);

    state = removeSourceFromPreview(state, browser.id);
    expect(previewScene(state).sources).toHaveLength(3);
    expect(sortedSources(previewScene(state)).every((s) => s.visible)).toBe(true);
  });

  it('keeps video framing and the news lower third fields', () => {
    let state = parseStudio({});
    const video = SOURCE_PRESETS.find((p) => p.id === 'video')!.build();
    const lower = SOURCE_PRESETS.find((p) => p.id === 'lower')!.build();
    state = addSourceToPreview(state, video);
    state = addSourceToPreview(state, lower);
    expect(previewScene(state).sources.find((s) => s.type === 'video')).toMatchObject({
      loop: true,
      muted: true,
      fit: 'cover',
    });
    expect(previewScene(state).sources.find((s) => s.type === 'text')).toMatchObject({
      variant: 'lower',
      subtext: 'Cargo · Cidade',
    });

    const parsed = parseStudio({
      sources: [
        { type: 'video', url: 'http://evil.test/a.mp4', name: 'bad' },
        {
          type: 'video',
          url: 'https://cdn.test/a.mp4',
          name: 'ok',
          loop: false,
          muted: false,
          fit: 'contain',
        },
        { type: 'text', text: 'Nome', variant: 'lower', subtext: 'Cargo' },
      ],
    });
    expect(programScene(parsed).sources).toHaveLength(2);
    expect(programScene(parsed).sources[0]).toMatchObject({
      type: 'video',
      loop: false,
      muted: false,
      fit: 'contain',
    });
    expect(programScene(parsed).sources[1]).toMatchObject({
      type: 'text',
      variant: 'lower',
      subtext: 'Cargo',
    });
  });

  it('rejects non-https overlay URLs and keeps placeholders', () => {
    const parsed = parseStudio({
      scenes: [
        {
          id: 'sc_program',
          name: 'Programa',
          layout: 'grid',
          stage: [],
          screen: null,
          banners: [],
          banner: null,
          names: true,
          brand: EMPTY_STUDIO.scenes[0].brand,
          sources: [],
        },
        {
          id: 'sc_preview',
          name: 'Montagem',
          layout: 'grid',
          stage: [],
          screen: null,
          banners: [],
          banner: null,
          names: true,
          brand: EMPTY_STUDIO.scenes[0].brand,
          sources: [
            {
              id: 's1',
              type: 'browser',
              name: 'ok',
              url: 'https://livepix.gg/',
              muted: true,
              visible: true,
              z: 1,
              opacity: 1,
              box: { x: 0, y: 0, w: 10, h: 10 },
            },
            {
              id: 's2',
              type: 'browser',
              name: 'bad',
              url: 'ftp://x',
              muted: true,
              visible: true,
              z: 1,
              opacity: 1,
              box: { x: 0, y: 0, w: 10, h: 10 },
            },
            {
              id: 's3',
              type: 'image',
              name: 'draft',
              url: 'https://',
              visible: true,
              z: 1,
              opacity: 1,
              box: { x: 0, y: 0, w: 10, h: 10 },
            },
          ],
        },
      ],
      programId: 'sc_program',
      previewId: 'sc_preview',
      transition: 'fade',
    });
    expect(parsed.transition).toBe('fade');
    expect(previewScene(parsed).sources.map((s) => s.id)).toEqual(['s1', 's3']);
  });

  it('renames, duplicates, deletes scenes and can pull Program into Preview', () => {
    let state = parseStudio({});
    state = addScene(state, 'Abertura');
    const opening = state.scenes.find((s) => s.name === 'Abertura')!;
    state = addSourceToPreview(state, SOURCE_PRESETS[0].build());
    state = cutPreviewToProgram(state);
    expect(programScene(state).sources).toHaveLength(1);

    state = setTransition(state, 'fade');
    expect(state.transition).toBe('fade');

    state = renameScene(state, opening.id, 'Cold open');
    expect(state.scenes.find((s) => s.id === opening.id)?.name).toBe('Cold open');

    state = duplicateScene(state, opening.id);
    expect(state.scenes.some((s) => s.name.includes('cópia'))).toBe(true);
    expect(state.scenes.length).toBe(4);

    const extra = state.scenes.find((s) => s.name.includes('cópia'))!;
    state = deleteScene(state, extra.id);
    expect(state.scenes).toHaveLength(3);

    expect(previewScene(state).id).not.toBe(programScene(state).id);
    state = updatePreview(state, (s) => ({ ...s, stage: ['only-preview'], sources: [] }));
    expect(previewScene(state).stage).toEqual(['only-preview']);
    expect(programScene(state).sources).toHaveLength(1);
    state = copyProgramToPreview(state);
    expect(previewScene(state).sources).toHaveLength(1);
    expect(previewScene(state).stage).toEqual(programScene(state).stage);
  });

  it('caps sources and formats the clock', () => {
    let state = parseStudio({});
    for (let i = 0; i < MAX_SOURCES + 3; i++) {
      state = addSourceToPreview(state, {
        ...SOURCE_PRESETS.find((p) => p.id === 'clock')!.build(),
        id: `src_${i}`,
        name: `c${i}`,
      });
    }
    expect(previewScene(state).sources).toHaveLength(MAX_SOURCES);

    const at = new Date('2026-11-15T15:04:05Z');
    expect(formatClock('time', at, 'en-US')).toMatch(/\d/);
    expect(formatClock('seconds', at, 'pt-BR')).toMatch(/\d/);
    expect(formatClock('date', at, 'pt-BR').length).toBeGreaterThan(3);
  });

  it('accepts video and lower-third sources through the studio save schema', () => {
    let state = parseStudio({});
    state = addSourceToPreview(state, SOURCE_PRESETS.find((p) => p.id === 'video')!.build());
    state = addSourceToPreview(state, SOURCE_PRESETS.find((p) => p.id === 'lower')!.build());
    const parsed = studioStateInput.parse(state);
    const preview = parsed.scenes.find((s) => s.id === state.previewId)!;
    expect(preview.sources.map((s) => s.type).sort()).toEqual(['text', 'video']);
    const video = preview.sources.find((s) => s.type === 'video');
    expect(video).toMatchObject({ loop: true, muted: true, fit: 'cover' });
    expect(preview.sources.find((s) => s.type === 'text')).toMatchObject({
      variant: 'lower',
      subtext: 'Cargo · Cidade',
    });
  });

  it('exposes ready-made presets', () => {
    expect(SOURCE_PRESETS.map((p) => p.id).sort()).toEqual([
      'alert',
      'clock',
      'livepix',
      'lower',
      'qr',
      'video',
    ]);
    for (const p of SOURCE_PRESETS) {
      const src = p.build();
      expect(src.id).toBeTruthy();
      expect(src.box.w).toBeGreaterThan(0);
    }
  });
});
