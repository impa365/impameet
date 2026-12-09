'use client';

import { type FormEvent, useEffect, useState } from 'react';
import { useT } from '@/i18n/client';
import { MAX_SOURCES, type StudioScene, type StudioVideoSource } from '@/lib/studio';
import { Icon } from '../ui/Icon';
import type { StudioControl } from './StudioRoom';

const isVideo = (source: StudioScene['sources'][number]): source is StudioVideoSource =>
  source.type === 'video';

function positionOf(source: StudioVideoSource, now: number): number {
  return source.playing && source.startedAt ? source.offset + (now - source.startedAt) / 1000 : source.offset;
}

function timecode(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const minutes = Math.floor(safe / 60);
  const rest = Math.floor(safe % 60);
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

function MediaItem(props: {
  source: StudioVideoSource;
  where: 'preview' | 'program';
  control: StudioControl;
}) {
  const t = useT();
  const { source, control, where } = props;
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!source.playing) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [source.playing]);
  const position = positionOf(source, now);

  const patch = (next: Partial<StudioVideoSource>) => {
    const edit = (scene: StudioScene): StudioScene => ({
      ...scene,
      sources: scene.sources.map((item) =>
        item.type === 'video' && item.id === source.id ? { ...item, ...next } : item,
      ),
    });
    if (where === 'program') control.changeProgram(edit);
    else control.changePreview(edit);
  };

  const toggle = () => {
    if (source.playing) {
      patch({ playing: false, startedAt: null, offset: position });
    } else {
      patch({ playing: true, startedAt: Date.now(), offset: position });
    }
  };

  return (
    <li className={source.playing ? 'studio-media-item playing' : 'studio-media-item'}>
      <div className="studio-media-top">
        <strong title={source.name}>{source.name}</strong>
        <span className="studio-media-time">{timecode(position)}</span>
      </div>
      <small className="muted">{source.url}</small>
      <div className="studio-media-actions">
        <button
          type="button"
          className="btn small"
          aria-label={source.playing ? t('studio.media.pause') : t('studio.media.play')}
          title={source.playing ? t('studio.media.pause') : t('studio.media.play')}
          onClick={toggle}
        >
          <Icon name={source.playing ? 'pause' : 'play_arrow'} size={16} />
          {source.playing ? t('studio.media.pause') : t('studio.media.play')}
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label={t('studio.media.stop')}
          title={t('studio.media.stop')}
          onClick={() => patch({ playing: false, startedAt: null, offset: 0 })}
        >
          <Icon name="stop" size={18} />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label={t('studio.media.remove')}
          title={t('studio.media.remove')}
          onClick={() => {
            const edit = (scene: StudioScene): StudioScene => ({
              ...scene,
              sources: scene.sources.filter((item) => item.id !== source.id),
            });
            if (where === 'program') control.changeProgram(edit);
            else control.changePreview(edit);
          }}
        >
          <Icon name="delete" size={18} />
        </button>
      </div>
      <label className="studio-media-volume">
        <span>{t('studio.media.volume')}</span>
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={Math.round(source.volume * 100)}
          aria-label={`${t('studio.media.volume')} — ${source.name}`}
          onChange={(event) => {
            const volume = Number(event.target.value) / 100;
            patch({ volume, ...(volume > 0 ? { muted: false } : {}) });
          }}
        />
        <output>{Math.round(source.volume * 100)}%</output>
      </label>
      <div className="studio-media-toggles">
        <label className="switch">
          <input
            type="checkbox"
            checked={source.muted}
            onChange={(event) => patch({ muted: event.target.checked })}
          />
          <span>{t('studio.media.mute')}</span>
        </label>
        <label className="switch">
          <input
            type="checkbox"
            checked={source.loop}
            onChange={(event) => patch({ loop: event.target.checked })}
          />
          <span>{t('studio.media.loop')}</span>
        </label>
      </div>
    </li>
  );
}

/** Media library and playout: add an https video, play/pause it and control its audio. */
export function StudioMedia({ control }: { control: StudioControl }) {
  const t = useT();
  const [url, setUrl] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const preview = control.preview.sources.filter(isVideo);
  const program = control.program.sources.filter(isVideo);

  function add(event: FormEvent) {
    event.preventDefault();
    const value = url.trim();
    if (!value.startsWith('https://') || value.length < 9) {
      setError(t('studio.media.needHttps'));
      return;
    }
    if (control.preview.sources.length >= MAX_SOURCES) {
      setError(t('studio.media.full'));
      return;
    }
    const id = `src_${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`;
    const source: StudioVideoSource = {
      id,
      type: 'video',
      name: name.trim() || `Mídia ${preview.length + 1}`,
      url: value,
      loop: false,
      muted: false,
      fit: 'contain',
      volume: 1,
      playing: false,
      startedAt: null,
      offset: 0,
      visible: true,
      z: 18,
      opacity: 1,
      box: { x: 0, y: 0, w: 100, h: 100 },
    };
    control.changePreview((scene) => ({ ...scene, sources: [...scene.sources, source] }));
    setUrl('');
    setName('');
    setError('');
  }

  return (
    <div className="studio-media">
      <h4>{t('studio.media.title')}</h4>
      <p className="muted small-print">{t('studio.media.intro')}</p>
      <form className="studio-media-form" onSubmit={add}>
        <label>
          {t('studio.media.name')}
          <input
            className="field"
            value={name}
            maxLength={60}
            onChange={(event) => setName(event.target.value)}
            placeholder={t('studio.media.namePlaceholder')}
          />
        </label>
        <label>
          {t('studio.media.url')}
          <input
            className="field"
            type="url"
            inputMode="url"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="https://…mp4"
          />
        </label>
        <button className="btn small" disabled={!url.trim()}>
          <Icon name="add" size={16} />
          {t('studio.media.add')}
        </button>
        {error && <p className="error small-print">{error}</p>}
      </form>
      <p className="muted small-print">{t('studio.media.audioHint')}</p>

      <section>
        <h5>{t('studio.media.program')}</h5>
        {program.length === 0 ? (
          <p className="muted small-print">{t('studio.media.emptyProgram')}</p>
        ) : (
          <ul className="studio-media-list">
            {program.map((source) => (
              <MediaItem key={`program-${source.id}`} source={source} where="program" control={control} />
            ))}
          </ul>
        )}
      </section>

      <section>
        <h5>{t('studio.media.preview')}</h5>
        {preview.length === 0 ? (
          <p className="muted small-print">{t('studio.media.emptyPreview')}</p>
        ) : (
          <ul className="studio-media-list">
            {preview.map((source) => (
              <MediaItem key={`preview-${source.id}`} source={source} where="preview" control={control} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
