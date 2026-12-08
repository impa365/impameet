'use client';

import {
  type LocalUserChoices,
  useMediaDevices,
  usePersistentUserChoices,
  usePreviewTracks,
} from '@livekit/components-react';
import { type LocalAudioTrack, type LocalVideoTrack, Track, VideoPresets } from 'livekit-client';
import { type FormEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '@/i18n/client';
import { A11Y_STORAGE_KEY, parseA11yPrefs } from '@/lib/a11y';
import { audioCaptureOptions } from '@/lib/audio-prefs';
import { wantsAssistance } from '@/lib/assisted-join';
import { useAudioPrefs } from '@/lib/use-audio-prefs';
import { DEFAULT_WAKE_WORD } from '@/lib/voice-commands';
import { LanguageSwitcher } from '../LanguageSwitcher';
import { PwaInstall } from '../PwaInstall';
import { Icon } from '../ui/Icon';
import { AssistedJoin } from './AssistedJoin';
import { avatarColor, initial } from './Avatar';
import { MicMeter } from './MicMeter';

const IN_APP = /FBAN|FBAV|Instagram|Line|WhatsApp|Twitter|LinkedIn|Snapchat|TikTok/i;

function inAppBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  return IN_APP.test(navigator.userAgent);
}

function LobbyDevicePicker(props: {
  kind: MediaDeviceKind;
  label: string;
  icon: 'mic' | 'videocam';
  value: string;
  onChange: (id: string) => void;
}) {
  const devices = useMediaDevices({ kind: props.kind });
  return (
    <label className="lobby-field">
      <span>{props.label}</span>
      <span className="lobby-select">
        <Icon name={props.icon} size={18} />
        <select aria-label={props.label} value={props.value} onChange={(e) => props.onChange(e.target.value)}>
          {devices.length === 0 && <option value={props.value}>{props.label}</option>}
          {devices.map((d, i) => (
            <option key={d.deviceId || i} value={d.deviceId}>
              {d.label || `${props.label} ${i + 1}`}
            </option>
          ))}
        </select>
      </span>
    </label>
  );
}

/** Meet's green room: your camera on the left, "ready to join?" on the right. */
export function MeetPrejoin(props: {
  roomName: string;
  productName: string;
  userName: string | null;
  busy: boolean;
  error: string;
  extra?: ReactNode;
  /** `assisted` when the person came in through the guided entry (the lobby then speaks too). */
  onJoin: (choices: LocalUserChoices, assisted: boolean) => void;
  /** A studio lobby says "Entrar no estúdio" and keeps the producer language. */
  studio?: boolean;
}) {
  const t = useT();
  const [audioPrefs, updateAudioPrefs] = useAudioPrefs();
  const [assisted, setAssisted] = useState(false);
  // The saved choices live in this browser: rendering them on the server would show stale
  // microphone and camera states (hydration keeps the server's attributes).
  const [mounted, setMounted] = useState(false);
  const [wakeWord, setWakeWord] = useState(DEFAULT_WAKE_WORD);
  useEffect(() => {
    setMounted(true);
    setWakeWord(parseA11yPrefs(window.localStorage.getItem(A11Y_STORAGE_KEY)).wakeWord);
    if (wantsAssistance(window.location.search)) setAssisted(true);
  }, []);
  const {
    userChoices,
    saveAudioInputEnabled,
    saveVideoInputEnabled,
    saveAudioInputDeviceId,
    saveVideoInputDeviceId,
    saveUsername,
  } = usePersistentUserChoices({
    defaults: { username: props.userName ?? '', videoEnabled: true, audioEnabled: true },
  });
  const [audioEnabled, setAudioEnabled] = useState(userChoices.audioEnabled);
  const [videoEnabled, setVideoEnabled] = useState(userChoices.videoEnabled);
  const [audioDeviceId, setAudioDeviceId] = useState(userChoices.audioDeviceId);
  const [videoDeviceId, setVideoDeviceId] = useState(userChoices.videoDeviceId);
  const [username, setUsername] = useState(props.userName ?? userChoices.username);
  const [mediaError, setMediaError] = useState<'blocked' | 'failed' | null>(null);
  const [inApp, setInApp] = useState(false);
  const [copied, setCopied] = useState(false);
  const [mirror, setMirror] = useState(true);
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    setInApp(inAppBrowser());
  }, []);

  const options = useMemo(
    () => ({
      audio: audioEnabled ? audioCaptureOptions(audioPrefs, audioDeviceId) : false,
      video: videoEnabled
        ? {
            deviceId: videoDeviceId === 'default' ? undefined : videoDeviceId || undefined,
            resolution: VideoPresets.h720.resolution,
          }
        : false,
    }),
    [audioEnabled, videoEnabled, audioDeviceId, videoDeviceId, audioPrefs],
  );
  const onError = useMemo(
    () => (err: Error) => setMediaError(err.name === 'NotAllowedError' ? 'blocked' : 'failed'),
    [],
  );
  const tracks = usePreviewTracks(options, onError);
  const videoTrack = tracks?.find((t) => t.kind === Track.Kind.Video) as LocalVideoTrack | undefined;
  const audioTrack = tracks?.find((t) => t.kind === Track.Kind.Audio) as LocalAudioTrack | undefined;
  let previewHeight = 0;
  try {
    previewHeight = videoTrack?.mediaStreamTrack.getSettings().height ?? 0;
  } catch {
    previewHeight = 0;
  }
  const hd = previewHeight >= 720;

  useEffect(() => {
    if (!video.current || !videoTrack) return;
    videoTrack.attach(video.current);
    return () => {
      videoTrack.detach();
    };
  }, [videoTrack]);

  useEffect(() => {
    const facing = videoTrack?.mediaStreamTrack.getSettings().facingMode;
    setMirror(facing !== 'environment');
  }, [videoTrack]);

  useEffect(() => {
    saveAudioInputEnabled(audioEnabled);
    saveVideoInputEnabled(videoEnabled);
    saveAudioInputDeviceId(audioDeviceId);
    saveVideoInputDeviceId(videoDeviceId);
    saveUsername(username);
  }, [
    audioEnabled,
    videoEnabled,
    audioDeviceId,
    videoDeviceId,
    username,
    saveAudioInputEnabled,
    saveVideoInputEnabled,
    saveAudioInputDeviceId,
    saveVideoInputDeviceId,
    saveUsername,
  ]);

  const name = (props.userName ?? username).trim();

  function join() {
    if (!name || props.busy) return;
    props.onJoin({ username: name, audioEnabled, videoEnabled, audioDeviceId, videoDeviceId }, assisted);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    join();
  }

  async function retryMedia() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: audioEnabled,
        video: videoEnabled,
      });
      stream.getTracks().forEach((track) => track.stop());
      setMediaError(null);
      // Re-run the preview hook with the same choices after the browser granted access.
      setAudioEnabled(false);
      setVideoEnabled(false);
      requestAnimationFrame(() => {
        setAudioEnabled(audioEnabled);
        setVideoEnabled(videoEnabled);
      });
    } catch (err) {
      setMediaError((err as DOMException).name === 'NotAllowedError' ? 'blocked' : 'failed');
    }
  }

  async function copyLink() {
    await navigator.clipboard?.writeText(window.location.href).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  if (!mounted) return <main className="lobby theme-dark" aria-busy="true" />;

  return (
    <main className="lobby theme-dark" aria-labelledby="green-title">
      <div className="lobby-card">
        <section className="lobby-preview" aria-label={t('room.prejoin.cameraPreview')}>
          <div className="lobby-video">
            {videoEnabled && videoTrack ? (
              <video ref={video} className={mirror ? 'mirror' : undefined} muted playsInline aria-hidden />
            ) : (
              <div className="lobby-off">
                {name ? (
                  <span className="tile-avatar" style={{ background: avatarColor(name) }}>
                    {initial(name)}
                  </span>
                ) : (
                  <span>{t('room.prejoin.cameraOff')}</span>
                )}
              </div>
            )}
            <span className="lobby-badge">{t('room.prejoin.cameraPreview')}</span>
            {videoEnabled && (
              <span className={hd ? 'lobby-hd' : 'lobby-hd sd'}>
                <span className="lobby-dot" aria-hidden /> {hd ? 'HD' : 'SD'}
              </span>
            )}
            {audioEnabled && audioTrack && (
              <div className="lobby-vu">
                <MicMeter track={audioTrack.mediaStreamTrack} orientation="vertical" hideLabel />
              </div>
            )}
            <div className="lobby-video-actions">
              <button
                type="button"
                className={audioEnabled ? 'round' : 'round off'}
                aria-label={audioEnabled ? t('room.device.micOff') : t('room.device.micOn')}
                data-tip={audioEnabled ? t('room.device.micOff') : t('room.device.micOn')}
                onClick={() => setAudioEnabled(!audioEnabled)}
              >
                <Icon name={audioEnabled ? 'mic' : 'mic_off'} />
              </button>
              <button
                type="button"
                className={videoEnabled ? 'round' : 'round off'}
                aria-label={videoEnabled ? t('room.device.camOff') : t('room.device.camOn')}
                data-tip={videoEnabled ? t('room.device.camOff') : t('room.device.camOn')}
                onClick={() => setVideoEnabled(!videoEnabled)}
              >
                <Icon name={videoEnabled ? 'videocam' : 'videocam_off'} />
              </button>
            </div>
          </div>
        </section>

        <section className="lobby-form">
          {assisted ? (
            <AssistedJoin
              roomName={props.roomName}
              fixedName={props.userName}
              name={username}
              onName={setUsername}
              audioEnabled={audioEnabled}
              onAudio={setAudioEnabled}
              videoEnabled={videoEnabled}
              onVideo={setVideoEnabled}
              mediaError={mediaError}
              wakeWord={wakeWord}
              busy={props.busy}
              error={props.error}
              extra={props.extra}
              onJoin={join}
              onCancel={() => setAssisted(false)}
            />
          ) : (
            <form className="lobby-form-inner" onSubmit={submit}>
              <header className="lobby-head">
                <h1 id="green-title">{props.roomName}</h1>
                <p>{t('room.prejoin.subtitle')}</p>
              </header>

              {inApp && (
                <div className="call-notice" role="status">
                  <p>{t('room.inAppBrowser')}</p>
                  <button type="button" className="btn small tonal" onClick={() => void copyLink()}>
                    <Icon name={copied ? 'check' : 'content_copy'} size={16} />
                    {copied ? t('room.info.linkCopied') : t('room.openInBrowser')}
                  </button>
                </div>
              )}

              <div className="lobby-field">
                <span>{t('room.prejoin.language')}</span>
                <LanguageSwitcher />
              </div>

              <label className="lobby-field">
                <span>{t('room.prejoin.nameLabel')}</span>
                <input
                  className="lobby-input"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={t('room.prejoin.namePlaceholder')}
                  aria-label={t('room.prejoin.nameLabel')}
                  maxLength={80}
                  autoComplete="name"
                  disabled={props.userName !== null}
                  required
                />
              </label>

              <LobbyDevicePicker
                kind="videoinput"
                label={t('room.device.camera')}
                icon="videocam"
                value={videoDeviceId}
                onChange={setVideoDeviceId}
              />
              <LobbyDevicePicker
                kind="audioinput"
                label={t('room.device.microphone')}
                icon="mic"
                value={audioDeviceId}
                onChange={setAudioDeviceId}
              />

              <details className="lobby-advanced">
                <summary>
                  <span>{t('room.prejoin.advanced')}</span>
                  <small>{t('room.prejoin.advancedSummary')}</small>
                  <Icon name="keyboard_arrow_down" size={18} />
                </summary>
                <div className="lobby-advanced-body">
                  <label className="switch">
                    <input
                      type="checkbox"
                      checked={audioPrefs.noiseSuppression}
                      onChange={(e) => updateAudioPrefs({ noiseSuppression: e.target.checked })}
                    />
                    <span>{t('room.device.noiseSuppression')}</span>
                  </label>
                  <label className="switch">
                    <input
                      type="checkbox"
                      checked={audioPrefs.echoCancellation}
                      onChange={(e) => updateAudioPrefs({ echoCancellation: e.target.checked })}
                    />
                    <span>{t('room.device.echoCancellation')}</span>
                  </label>
                  <label className="switch">
                    <input
                      type="checkbox"
                      checked={audioPrefs.autoGainControl}
                      onChange={(e) => updateAudioPrefs({ autoGainControl: e.target.checked })}
                    />
                    <span>{t('room.device.autoGainControl')}</span>
                  </label>
                  {audioEnabled && <MicMeter track={audioTrack?.mediaStreamTrack} />}
                  <p className="muted small-print">{t('room.prejoin.advancedHint')}</p>
                </div>
              </details>

              {mediaError && (
                <div className="media-error" role="alert">
                  <p className="error">
                    {mediaError === 'blocked' ? t('room.prejoin.blocked') : t('room.prejoin.mediaFailed')}
                  </p>
                  <button type="button" className="btn small tonal" onClick={() => void retryMedia()}>
                    {t('room.prejoin.retry')}
                  </button>
                </div>
              )}

              {props.extra}

              <button className="lobby-enter" disabled={!name || props.busy}>
                {props.busy
                  ? t('room.prejoin.joining')
                  : t(props.studio ? 'room.prejoin.enterStudio' : 'room.prejoin.enterMeeting')}
                <Icon name="arrow_forward" size={20} />
              </button>

              <div className="lobby-secondary">
                <button type="button" className="lobby-assist" onClick={() => setAssisted(true)}>
                  {t('room.assist.open')}
                </button>
                <PwaInstall productName={props.productName} />
              </div>

              <div className="error" role="alert">
                {props.error}
              </div>
            </form>
          )}
        </section>
      </div>
    </main>
  );
}
