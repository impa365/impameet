'use client';

import { useLocalParticipant, useMediaDeviceSelect } from '@livekit/components-react';
import { Track } from 'livekit-client';
import { useEffect, useState } from 'react';
import { useT } from '@/i18n/client';
import { audioCaptureOptions } from '@/lib/audio-prefs';
import { useAudioPrefs } from '@/lib/use-audio-prefs';
import { api } from '../api';
import { Icon } from '../ui/Icon';

const QUALITY = {
  '360': { label: '360p', resolution: { width: 640, height: 360, frameRate: 30 } },
  '720': { label: 'HD 720p', resolution: { width: 1280, height: 720, frameRate: 30 } },
  '1080': { label: 'Full HD 1080p', resolution: { width: 1920, height: 1080, frameRate: 30 } },
} as const;
type Quality = keyof typeof QUALITY;
const QUALITY_KEY = 'impa.studio.quality';
const LOCAL_KEYS = [
  'impa.studio.desk',
  'impa.studio.auto',
  'impa.studio.autoProfile',
  'impa.studio.autoSensitivity',
  QUALITY_KEY,
];

/** Studio device settings: name, camera quality, microphone, pure audio, diagnostics. */
export function StudioSettings({ roomName, slug, token }: { roomName: string; slug: string; token: string }) {
  const t = useT();
  const { localParticipant } = useLocalParticipant();
  const camera = useMediaDeviceSelect({ kind: 'videoinput' });
  const microphone = useMediaDeviceSelect({ kind: 'audioinput' });
  const [audioPrefs, updateAudioPrefs] = useAudioPrefs();
  const [name, setName] = useState(localParticipant.name ?? '');
  const [quality, setQuality] = useState<Quality>('720');
  const [pure, setPure] = useState(
    !audioPrefs.noiseSuppression && !audioPrefs.echoCancellation && !audioPrefs.autoGainControl,
  );
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(QUALITY_KEY);
      if (saved === '360' || saved === '720' || saved === '1080') setQuality(saved);
    } catch {
      /* private mode */
    }
  }, []);

  useEffect(() => {
    setPure(!audioPrefs.noiseSuppression && !audioPrefs.echoCancellation && !audioPrefs.autoGainControl);
  }, [audioPrefs]);

  async function apply() {
    const trimmed = name.trim();
    if (!trimmed) {
      setStatus(t('studio.settings.nameRequired'));
      return;
    }
    setBusy(true);
    setStatus('');
    const nextPrefs = pure
      ? { ...audioPrefs, noiseSuppression: false, echoCancellation: false, autoGainControl: false }
      : { ...audioPrefs, noiseSuppression: true, echoCancellation: true, autoGainControl: true };
    updateAudioPrefs(nextPrefs);
    try {
      const saved = await api<{ name: string }>(`/api/rooms/${encodeURIComponent(slug)}/display-name`, {
        method: 'POST',
        body: { token, name: trimmed },
      });
      setName(saved.name);
      const mic = localParticipant.getTrackPublication(Track.Source.Microphone)?.audioTrack;
      if (mic) await mic.restartTrack(audioCaptureOptions(nextPrefs));
      const cam = localParticipant.getTrackPublication(Track.Source.Camera)?.videoTrack;
      if (cam) await cam.restartTrack({ resolution: QUALITY[quality].resolution });
      window.localStorage.setItem(QUALITY_KEY, quality);
      setStatus(t('studio.settings.applied'));
    } catch {
      setStatus(t('studio.settings.applyFailed'));
    } finally {
      setBusy(false);
    }
  }

  function download() {
    const data = {
      app: 'impa-meet',
      room: roomName,
      identity: localParticipant.identity,
      name: localParticipant.name,
      quality,
      pureAudio: pure,
      audioPrefs,
      connectionQuality: localParticipant.connectionQuality,
      camera: {
        active: camera.activeDeviceId,
        devices: camera.devices.map((d) => ({ id: d.deviceId, label: d.label })),
      },
      microphone: {
        active: microphone.activeDeviceId,
        devices: microphone.devices.map((d) => ({ id: d.deviceId, label: d.label })),
      },
      userAgent: navigator.userAgent,
      at: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'impa-estudio-diagnostico.json';
    link.click();
    URL.revokeObjectURL(url);
  }

  function clearLocal() {
    if (!window.confirm(t('studio.settings.clearConfirm'))) return;
    try {
      for (const key of LOCAL_KEYS) window.localStorage.removeItem(key);
      setStatus(t('studio.settings.cleared'));
    } catch {
      setStatus(t('studio.settings.applyFailed'));
    }
  }

  return (
    <div className="meet-panel-body room-settings studio-settings">
      <fieldset className="group" disabled={busy}>
        <legend>{t('studio.settings.youOnScreen')}</legend>
        <label className="field-row">
          <span>{t('studio.settings.yourName')}</span>
          <input className="field" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        </label>
      </fieldset>

      <fieldset className="group" disabled={busy}>
        <legend>{t('studio.settings.cameraMic')}</legend>
        <label className="field-row">
          <span>{t('room.device.camera')}</span>
          <select
            value={camera.activeDeviceId}
            onChange={(e) => void camera.setActiveMediaDevice(e.target.value).catch(() => undefined)}
          >
            {camera.devices.length === 0 && (
              <option value={camera.activeDeviceId}>{t('room.device.camera')}</option>
            )}
            {camera.devices.map((d, i) => (
              <option key={d.deviceId || i} value={d.deviceId}>
                {d.label || `${t('room.device.camera')} ${i + 1}`}
              </option>
            ))}
          </select>
        </label>
        <label className="field-row">
          <span>{t('studio.settings.quality')}</span>
          <select value={quality} onChange={(e) => setQuality(e.target.value as Quality)}>
            {(Object.keys(QUALITY) as Quality[]).map((q) => (
              <option key={q} value={q}>
                {QUALITY[q].label}
              </option>
            ))}
          </select>
        </label>
        <label className="field-row">
          <span>{t('room.device.microphone')}</span>
          <select
            value={microphone.activeDeviceId}
            onChange={(e) => void microphone.setActiveMediaDevice(e.target.value).catch(() => undefined)}
          >
            {microphone.devices.length === 0 && (
              <option value={microphone.activeDeviceId}>{t('room.device.microphone')}</option>
            )}
            {microphone.devices.map((d, i) => (
              <option key={d.deviceId || i} value={d.deviceId}>
                {d.label || `${t('room.device.microphone')} ${i + 1}`}
              </option>
            ))}
          </select>
        </label>
        <label className="switch">
          <input type="checkbox" checked={pure} onChange={(e) => setPure(e.target.checked)} />
          <span>
            {t('studio.settings.pureAudio')}
            <small>{t('studio.settings.pureAudioHint')}</small>
          </span>
        </label>
        <button type="button" className="btn small" disabled={busy} onClick={() => void apply()}>
          {busy ? t('studio.settings.applying') : t('studio.settings.apply')}
        </button>
      </fieldset>

      <fieldset className="group" disabled={busy}>
        <legend>{t('studio.settings.diagnostics')}</legend>
        <p className="muted small-print">{t('studio.settings.diagnosticsHint')}</p>
        <button type="button" className="btn text small" onClick={download}>
          <Icon name="download" size={18} />
          {t('studio.settings.download')}
        </button>
      </fieldset>

      <fieldset className="group" disabled={busy}>
        <legend>{t('studio.settings.cleanup')}</legend>
        <p className="muted small-print">{t('studio.settings.cleanupHint')}</p>
        <button type="button" className="btn text danger small" onClick={clearLocal}>
          <Icon name="delete" size={18} />
          {t('studio.settings.clear')}
        </button>
      </fieldset>

      <div className="muted" role="status" aria-live="polite">
        {status}
      </div>
    </div>
  );
}
