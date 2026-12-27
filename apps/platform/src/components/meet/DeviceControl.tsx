'use client';

import {
  useLocalParticipant,
  useMediaDeviceSelect,
  usePersistentUserChoices,
  useRoomContext,
  useTrackToggle,
} from '@livekit/components-react';
import { Track } from 'livekit-client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useT } from '@/i18n/client';
import type { MessageKey } from '@/i18n/keys';
import { type AudioPrefs, audioCaptureOptions } from '@/lib/audio-prefs';
import { useAudioPrefs } from '@/lib/use-audio-prefs';
import { Icon } from '../ui/Icon';
import { useDismiss } from '../ui/useDismiss';
import { MicMeter } from './MicMeter';

const PROCESSING: { key: keyof Omit<AudioPrefs, 'noiseFilter' | 'pushToTalk'>; label: MessageKey }[] = [
  { key: 'noiseSuppression', label: 'room.device.noiseSuppression' },
  { key: 'echoCancellation', label: 'room.device.echoCancellation' },
  { key: 'autoGainControl', label: 'room.device.autoGainControl' },
];

function DeviceList({
  kind,
  title,
  onPicked,
  onError,
}: {
  kind: MediaDeviceKind;
  title: string;
  onPicked: (id: string) => void;
  onError?: () => void;
}) {
  const { devices, activeDeviceId, setActiveMediaDevice } = useMediaDeviceSelect({ kind });
  if (devices.length === 0) return null;
  return (
    <>
      <p className="menu-label">{title}</p>
      {devices.map((d, i) => (
        <button
          key={d.deviceId || i}
          role="menuitemradio"
          aria-checked={d.deviceId === activeDeviceId}
          className="menu-item"
          onClick={() => {
            void setActiveMediaDevice(d.deviceId).catch(() => onError?.());
            onPicked(d.deviceId);
          }}
        >
          <span className="menu-check">
            {d.deviceId === activeDeviceId && <Icon name="check" size={18} />}
          </span>
          <span className="menu-text">{d.label || `${title} ${i + 1}`}</span>
        </button>
      ))}
    </>
  );
}

/** The mobile "flip camera" shortcut: cycles through the cameras the browser reports. */
function FlipCamera({ onPicked, onError }: { onPicked: (id: string) => void; onError?: () => void }) {
  const t = useT();
  const { devices, activeDeviceId, setActiveMediaDevice } = useMediaDeviceSelect({ kind: 'videoinput' });
  if (devices.length < 2) return null;
  const index = Math.max(
    0,
    devices.findIndex((device) => device.deviceId === activeDeviceId),
  );
  const next = devices[(index + 1) % devices.length];
  return (
    <button
      className="menu-item"
      onClick={() => {
        void setActiveMediaDevice(next.deviceId).catch(() => onError?.());
        onPicked(next.deviceId);
      }}
    >
      <span className="menu-check">
        <Icon name="refresh" size={18} />
      </span>
      <span className="menu-text">{t('room.device.flipCamera')}</span>
    </button>
  );
}

const isTyping = (e: KeyboardEvent) => {
  const el = e.target as HTMLElement | null;
  return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));
};

/** Meet's microphone / camera control: the round toggle with a device chevron beside it. */
export function DeviceControl({
  kind,
  onEffects,
  onError,
  disabled = false,
  noiseFilter = false,
}: {
  kind: 'audio' | 'video';
  onEffects?: () => void;
  onError?: (message: string) => void;
  disabled?: boolean;
  /** Offers the noise filter (the studio's mixer already processes the microphone). */
  noiseFilter?: boolean;
}) {
  const t = useT();
  const audio = kind === 'audio';
  const room = useRoomContext();
  const { localParticipant } = useLocalParticipant();
  const [audioPrefs, updateAudioPrefs] = useAudioPrefs();
  const prefsRef = useRef(audioPrefs);
  prefsRef.current = audioPrefs;
  const [canSink, setCanSink] = useState(false);
  useEffect(() => {
    setCanSink(typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype);
  }, []);
  const { saveAudioInputEnabled, saveVideoInputEnabled, saveAudioInputDeviceId, saveVideoInputDeviceId } =
    usePersistentUserChoices();
  const onChange = useCallback(
    (enabled: boolean, userInitiated: boolean) => {
      if (!userInitiated) return;
      if (audio) saveAudioInputEnabled(enabled);
      else saveVideoInputEnabled(enabled);
    },
    [audio, saveAudioInputEnabled, saveVideoInputEnabled],
  );
  const { enabled, pending, toggle } = useTrackToggle({
    source: audio ? Track.Source.Microphone : Track.Source.Camera,
    onChange,
  });
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(anchor, open, close);

  const label = disabled
    ? audio
      ? t('room.device.audioBlocked')
      : t('room.device.videoBlocked')
    : audio
      ? `${enabled ? t('room.device.micOff') : t('room.device.micOn')} (Ctrl + D)`
      : `${enabled ? t('room.device.camOff') : t('room.device.camOn')} (Ctrl + E)`;
  const settings = audio ? t('room.device.audioSettings') : t('room.device.videoSettings');

  const reportError = useCallback(
    (err: unknown) => {
      const name = err instanceof DOMException ? err.name : '';
      const message =
        audio && name === 'NotAllowedError'
          ? t('room.device.micBlocked')
          : audio
            ? t('room.device.micMissing')
            : t('room.prejoin.mediaFailed');
      onError?.(message);
    },
    [audio, onError, t],
  );

  const applyCapture = useCallback(async () => {
    const track = room.localParticipant.getTrackPublication(Track.Source.Microphone)?.audioTrack;
    if (!track) return;
    try {
      await track.restartTrack(audioCaptureOptions(prefsRef.current));
    } catch {
      // The old constraints keep working if the browser refuses the new ones.
    }
  }, [room]);

  const changeAudioPref = useCallback(
    (patch: Partial<AudioPrefs>) => {
      prefsRef.current = { ...prefsRef.current, ...patch };
      updateAudioPrefs(patch);
      void applyCapture();
    },
    [applyCapture, updateAudioPrefs],
  );

  const doToggle = useCallback(() => {
    const turningOn = !enabled;
    void toggle()
      .then(() => {
        // The room options were built at join time; re-apply the saved processing now.
        if (audio && turningOn) return applyCapture();
        return undefined;
      })
      .catch(reportError);
  }, [toggle, enabled, audio, applyCapture, reportError]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (disabled) return;
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || isTyping(e)) return;
      if (e.key.toLowerCase() !== (audio ? 'd' : 'e')) return;
      e.preventDefault();
      doToggle();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [audio, doToggle, disabled]);

  const micTrack = localParticipant.getTrackPublication(Track.Source.Microphone)?.audioTrack
    ?.mediaStreamTrack;

  return (
    <div ref={anchor} className={enabled ? 'split' : 'split off'}>
      <button
        className="split-chevron"
        aria-label={settings}
        aria-expanded={open}
        data-tip={settings}
        disabled={disabled}
        onClick={() => setOpen(!open)}
      >
        <Icon name="keyboard_arrow_up" size={20} />
      </button>
      <button
        className="split-face"
        aria-label={label}
        data-tip={label}
        disabled={pending || disabled}
        onClick={doToggle}
      >
        <Icon name={audio ? (enabled ? 'mic' : 'mic_off') : enabled ? 'videocam' : 'videocam_off'} />
      </button>
      {open && (
        <div className="menu up" role="menu">
          {audio ? (
            <>
              {enabled && micTrack && <MicMeter track={micTrack} />}
              <DeviceList
                kind="audioinput"
                title={t('room.device.microphone')}
                onPicked={saveAudioInputDeviceId}
                onError={() => onError?.(t('room.prejoin.mediaFailed'))}
              />
              {canSink ? (
                <DeviceList
                  kind="audiooutput"
                  title={t('room.device.speaker')}
                  onPicked={() => undefined}
                  onError={() => onError?.(t('room.device.speakerUnsupported'))}
                />
              ) : (
                <p className="menu-label">{t('room.device.speakerUnsupported')}</p>
              )}
              <p className="menu-label divided">{t('room.device.audioProcessing')}</p>
              {PROCESSING.map(({ key, label }) => (
                <button
                  key={key}
                  role="menuitemcheckbox"
                  aria-checked={audioPrefs[key]}
                  className="menu-item"
                  onClick={() => changeAudioPref({ [key]: !audioPrefs[key] })}
                >
                  <span className="menu-check">{audioPrefs[key] && <Icon name="check" size={18} />}</span>
                  <span className="menu-text">{t(label)}</span>
                </button>
              ))}
              {noiseFilter && (
                <>
                  <button
                    role="menuitemcheckbox"
                    aria-checked={audioPrefs.noiseFilter}
                    aria-describedby="noise-filter-hint"
                    className="menu-item"
                    onClick={() => updateAudioPrefs({ noiseFilter: !audioPrefs.noiseFilter })}
                  >
                    <span className="menu-check">
                      {audioPrefs.noiseFilter && <Icon name="check" size={18} />}
                    </span>
                    <span className="menu-text">{t('room.device.noiseFilter')}</span>
                  </button>
                  <p id="noise-filter-hint" className="menu-label">
                    {t('room.device.noiseFilterHint')}
                  </p>
                </>
              )}
              <button
                role="menuitemcheckbox"
                aria-checked={audioPrefs.pushToTalk}
                className="menu-item"
                onClick={() => changeAudioPref({ pushToTalk: !audioPrefs.pushToTalk })}
              >
                <span className="menu-check">{audioPrefs.pushToTalk && <Icon name="check" size={18} />}</span>
                <span className="menu-text">{t('room.device.pushToTalk')}</span>
              </button>
              {audioPrefs.pushToTalk && <p className="menu-label">{t('room.device.pushToTalkHint')}</p>}
            </>
          ) : (
            <>
              <FlipCamera
                onPicked={saveVideoInputDeviceId}
                onError={() => onError?.(t('room.prejoin.mediaFailed'))}
              />
              <DeviceList
                kind="videoinput"
                title={t('room.device.camera')}
                onPicked={saveVideoInputDeviceId}
                onError={() => onError?.(t('room.prejoin.mediaFailed'))}
              />
              {onEffects && (
                <button
                  className="menu-item divided"
                  onClick={() => {
                    setOpen(false);
                    onEffects();
                  }}
                >
                  <span className="menu-check">
                    <Icon name="background_replace" size={18} />
                  </span>
                  <span className="menu-text">{t('room.device.applyEffects')}</span>
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
