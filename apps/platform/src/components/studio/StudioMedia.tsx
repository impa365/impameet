'use client';

import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { useT } from '@/i18n/client';
import {
  chainVideoQueue,
  MAX_SOURCES,
  type StudioScene,
  type StudioVideoSource,
  videoQueue,
} from '@/lib/studio';
import { api } from '../api';
import { Icon } from '../ui/Icon';
import type { StudioControl } from './StudioRoom';

const MAX_UPLOAD_BYTES = 200 * 1024 * 1024;

interface LibraryItem {
  id: string;
  name: string;
  mime: 'video/mp4' | 'video/webm';
  bytes: number;
  createdAt: string;
  url: string;
}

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

function sizeLabel(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  return bytes > 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`;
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
  const scene = where === 'program' ? control.program : control.preview;
  const nextOptions = scene.sources.filter(isVideo).filter((item) => item.id !== source.id);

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
      <label className="studio-media-next">
        <span>{t('studio.media.next')}</span>
        <select
          value={source.nextId ?? ''}
          onChange={(event) =>
            patch({
              nextId: event.target.value || null,
              ...(event.target.value ? { loop: false } : {}),
            })
          }
        >
          <option value="">{t('studio.media.nextNone')}</option>
          {nextOptions.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
    </li>
  );
}

/** Drag-and-drop order for the preview videos; rewires the same nextId chain the Egress follows. */
function VideoQueue({ control }: { control: StudioControl }) {
  const t = useT();
  const queue = videoQueue(control.preview);
  const ids = queue.map((item) => item.id);
  const [drag, setDrag] = useState<number | null>(null);

  const move = (from: number, to: number) => {
    if (to < 0 || to >= ids.length || from === to) return;
    const order = [...ids];
    const [id] = order.splice(from, 1);
    order.splice(to, 0, id);
    const onAir = new Set(control.program.sources.filter(isVideo).map((item) => item.id));
    control.changePreview((scene) => chainVideoQueue(scene, order));
    // The cut copies the same source ids; when the Program already has this whole set, reorder
    // its chain too, so the next item follows the queue without another cut.
    if (ids.every((sourceId) => onAir.has(sourceId))) {
      control.changeProgram((scene) => chainVideoQueue(scene, order));
    }
  };

  const play = (id: string) => {
    const startedAt = Date.now();
    control.changePreview((scene) => ({
      ...scene,
      sources: scene.sources.map((source) =>
        source.type === 'video'
          ? {
              ...source,
              playing: source.id === id,
              startedAt: source.id === id ? startedAt : null,
              offset: 0,
            }
          : source,
      ),
    }));
  };

  return (
    <section>
      <div className="studio-media-section-head">
        <h5>{t('studio.media.queue')}</h5>
        {queue[0] && (
          <button type="button" className="btn small" onClick={() => play(queue[0].id)}>
            <Icon name="play_arrow" size={16} />
            {t('studio.media.playQueue')}
          </button>
        )}
      </div>
      <p className="muted small-print">{t('studio.media.queueHint')}</p>
      {queue.length === 0 ? (
        <p className="muted small-print">{t('studio.media.queueEmpty')}</p>
      ) : (
        <ol className="studio-media-queue">
          {queue.map((item, index) => (
            <li
              key={item.id}
              draggable
              className={drag === index ? 'dragging' : undefined}
              onDragStart={() => setDrag(index)}
              onDragEnd={() => setDrag(null)}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                if (drag !== null) move(drag, index);
                setDrag(null);
              }}
            >
              <span className="studio-media-queue-index">{index + 1}</span>
              <span className="studio-media-queue-grip" aria-hidden>
                <Icon name="menu" size={14} />
              </span>
              <span className="studio-media-queue-name" title={item.name}>
                {item.name}
              </span>
              {item.duration !== null && <small className="muted">{timecode(item.duration)}</small>}
              <span className="studio-media-queue-actions">
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={t('studio.media.startFrom')}
                  title={t('studio.media.startFrom')}
                  onClick={() => play(item.id)}
                >
                  <Icon name="play_arrow" size={16} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={t('studio.media.moveUp')}
                  title={t('studio.media.moveUp')}
                  disabled={index === 0}
                  onClick={() => move(index, index - 1)}
                >
                  <Icon name="arrow_upward" size={16} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={t('studio.media.moveDown')}
                  title={t('studio.media.moveDown')}
                  disabled={index === ids.length - 1}
                  onClick={() => move(index, index + 1)}
                >
                  <Icon name="arrow_downward" size={16} />
                </button>
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** Media library and playout: upload or link an https video, play it and control its audio. */
export function StudioMedia(props: { control: StudioControl; slug: string; token: string }) {
  const t = useT();
  const { control, slug, token } = props;
  const [url, setUrl] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [library, setLibrary] = useState<LibraryItem[]>([]);
  const [libraryError, setLibraryError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const preview = control.preview.sources.filter(isVideo);
  const program = control.program.sources.filter(isVideo);

  const load = useCallback(async () => {
    try {
      const data = await api<{ media: LibraryItem[] }>(`/api/rooms/${encodeURIComponent(slug)}/media`, {
        headers: { 'x-room-token': token },
      });
      setLibrary(data.media);
      setLibraryError('');
    } catch (cause) {
      setLibraryError(cause instanceof Error ? cause.message : t('studio.media.libraryFailed'));
    }
  }, [slug, token, t]);

  useEffect(() => {
    void load();
  }, [load]);

  function addSource(mediaName: string, mediaUrl: string) {
    if (control.preview.sources.length >= MAX_SOURCES) {
      setError(t('studio.media.full'));
      return;
    }
    let absolute: string;
    try {
      absolute = new URL(mediaUrl, window.location.origin).toString();
    } catch {
      setError(t('studio.media.needHttps'));
      return;
    }
    if (!absolute.startsWith('https://')) {
      setError(t('studio.media.needHttps'));
      return;
    }
    const id = `src_${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`;
    const source: StudioVideoSource = {
      id,
      type: 'video',
      name: mediaName.trim().slice(0, 60) || `Mídia ${preview.length + 1}`,
      url: absolute,
      loop: false,
      muted: false,
      fit: 'contain',
      volume: 1,
      playing: false,
      startedAt: null,
      offset: 0,
      duration: null,
      nextId: null,
      visible: true,
      z: 18,
      opacity: 1,
      box: { x: 0, y: 0, w: 100, h: 100 },
    };
    control.changePreview((scene) => ({ ...scene, sources: [...scene.sources, source] }));
    setError('');
  }

  function add(event: FormEvent) {
    event.preventDefault();
    const value = url.trim();
    if (!value.startsWith('https://') || value.length < 9) {
      setError(t('studio.media.needHttps'));
      return;
    }
    addSource(
      name ||
        value
          .split('/')
          .pop()
          ?.replace(/\.[^.]+$/, '') ||
        'Mídia',
      value,
    );
    setUrl('');
    setName('');
  }

  async function upload(file: File) {
    const mime = file.type === 'video/mp4' || file.type === 'video/webm' ? file.type : '';
    if (!mime) {
      setError(t('studio.media.needVideo'));
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setError(t('studio.media.tooLarge'));
      return;
    }
    setUploading(true);
    setError('');
    try {
      const response = await fetch(`/api/rooms/${encodeURIComponent(slug)}/media`, {
        method: 'POST',
        headers: {
          'content-type': mime,
          'x-room-token': token,
          'x-media-name': encodeURIComponent(name.trim() || file.name),
        },
        body: file,
      });
      const data = (await response.json().catch(() => ({}))) as {
        media?: LibraryItem;
        error?: { message?: string };
      };
      if (!response.ok || !data.media) {
        throw new Error(data.error?.message ?? t('studio.media.uploadFailed'));
      }
      setLibrary((current) => [data.media!, ...current]);
      addSource(data.media.name, data.media.url);
      setName('');
      setUrl('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('studio.media.uploadFailed'));
    } finally {
      setUploading(false);
    }
  }

  async function remove(item: LibraryItem) {
    if (!window.confirm(t('studio.media.deleteConfirm'))) return;
    try {
      await api(`/api/rooms/${encodeURIComponent(slug)}/media/${item.id}`, {
        method: 'DELETE',
        body: {},
        headers: { 'x-room-token': token },
      });
      setLibrary((current) => current.filter((entry) => entry.id !== item.id));
    } catch (cause) {
      setLibraryError(cause instanceof Error ? cause.message : t('studio.media.libraryFailed'));
    }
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
        <div className="studio-media-add">
          <button className="btn small" disabled={!url.trim()}>
            <Icon name="add" size={16} />
            {t('studio.media.add')}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="video/mp4,video/webm"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void upload(file);
              event.currentTarget.value = '';
            }}
          />
          <button
            type="button"
            className="btn small tonal"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
          >
            <Icon name="upload_file" size={16} />
            {uploading ? t('studio.media.uploading') : t('studio.media.upload')}
          </button>
        </div>
        {error && <p className="error small-print">{error}</p>}
      </form>
      <p className="muted small-print">{t('studio.media.audioHint')}</p>

      <section>
        <h5>{t('studio.media.library')}</h5>
        <p className="muted small-print">{t('studio.media.retention')}</p>
        {libraryError && <p className="error small-print">{libraryError}</p>}
        {library.length === 0 ? (
          <p className="muted small-print">{t('studio.media.emptyLibrary')}</p>
        ) : (
          <ul className="studio-media-library">
            {library.map((item) => (
              <li key={item.id}>
                <div className="studio-media-library-name">
                  <strong>{item.name}</strong>
                  <small className="muted">
                    {sizeLabel(item.bytes)} · {item.mime === 'video/mp4' ? 'MP4' : 'WebM'}
                  </small>
                </div>
                <button type="button" className="btn small" onClick={() => addSource(item.name, item.url)}>
                  {t('studio.media.use')}
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={t('studio.media.delete')}
                  title={t('studio.media.delete')}
                  onClick={() => void remove(item)}
                >
                  <Icon name="delete" size={16} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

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

      <VideoQueue control={control} />
    </div>
  );
}
