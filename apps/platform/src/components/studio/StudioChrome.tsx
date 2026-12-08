'use client';

import { useTrackToggle } from '@livekit/components-react';
import { Track } from 'livekit-client';
import { useEffect, useState } from 'react';
import { useT } from '@/i18n/client';
import type { MessageKey } from '@/i18n/keys';
import { DeviceControl } from '../meet/DeviceControl';
import type { PanelId } from '../meet/MeetBar';
import { Icon } from '../ui/Icon';
import type { StudioSaveState } from './StudioRoom';

const canShareScreen = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia;

function SaveChip({ state, onRetry }: { state: StudioSaveState; onRetry: () => void }) {
  const t = useT();
  return (
    <span className={`studio-save ${state}`} role="status" aria-live="polite">
      <Icon name={state === 'saved' ? 'check_circle' : state === 'error' ? 'error' : 'sync'} size={16} />
      {t(`studio.saveState.${state}` as MessageKey)}
      {state === 'error' && (
        <button type="button" className="btn text small" onClick={onRetry}>
          {t('studio.saveState.retry')}
        </button>
      )}
    </span>
  );
}

/** The studio's own top bar: brand, save/recording/live status and the global actions. */
export function StudioTopBar(props: {
  roomName: string;
  saveState: StudioSaveState;
  onRetrySave: () => void;
  deskMode: boolean;
  onDeskMode: (on: boolean) => void;
  autoCut: boolean;
  onAutoCut: (on: boolean) => void;
  vertical: boolean;
  onVertical: (on: boolean) => void;
  /** Format cannot change while a recording or stream is running. */
  verticalDisabled?: boolean;
  recording?: {
    canRecord: boolean;
    active: boolean;
    phase: 'idle' | 'starting' | 'recording' | 'stopping';
    busy: boolean;
    toggle: () => void;
  };
  live?: { active: boolean; canLive: boolean; onOpen: () => void };
  onSettings: () => void;
  onLeave: () => void;
}) {
  const t = useT();
  const recording = props.recording;
  return (
    <header className="studio-topbar">
      <div className="studio-topbar-brand">
        <span className="studio-topbar-mark" aria-hidden>
          <Icon name="live_tv" size={20} />
        </span>
        <span className="studio-topbar-name">
          <strong>{props.roomName}</strong>
          <small>{t('studio.shell.producer')}</small>
        </span>
      </div>
      <div className="studio-topbar-modes" role="group" aria-label={t('studio.shell.modes')}>
        <button
          type="button"
          className={props.deskMode ? 'studio-mode-btn' : 'studio-mode-btn on'}
          aria-pressed={!props.deskMode}
          title={t('studio.shell.stageHint')}
          onClick={() => props.onDeskMode(false)}
        >
          <Icon name="live_tv" size={16} />
          <span>{t('studio.shell.stage')}</span>
        </button>
        <button
          type="button"
          className={props.deskMode ? 'studio-mode-btn on' : 'studio-mode-btn'}
          aria-pressed={props.deskMode}
          title={t('studio.shell.deskHint')}
          onClick={() => props.onDeskMode(true)}
        >
          <Icon name="dashboard" size={16} />
          <span>{t('studio.shell.desk')}</span>
        </button>
        <button
          type="button"
          className={props.autoCut ? 'studio-mode-btn auto on' : 'studio-mode-btn auto'}
          aria-pressed={props.autoCut}
          title={t('studio.shell.autoHint')}
          onClick={() => props.onAutoCut(!props.autoCut)}
        >
          <Icon name="auto_awesome" size={16} />
          <span>{t('studio.shell.auto')}</span>
        </button>
        <button
          type="button"
          className={props.vertical ? 'studio-mode-btn on' : 'studio-mode-btn'}
          aria-pressed={props.vertical}
          disabled={props.verticalDisabled}
          title={props.verticalDisabled ? t('studio.shell.verticalDisabled') : t('studio.shell.verticalHint')}
          onClick={() => props.onVertical(!props.vertical)}
        >
          <Icon name="send_to_mobile" size={16} />
          <span>{t('studio.shell.vertical')}</span>
        </button>
      </div>
      <div className="studio-topbar-status">
        <SaveChip state={props.saveState} onRetry={props.onRetrySave} />
        {recording?.active && (
          <span className="chip-rec">
            <span className="rec-dot" aria-hidden /> {t('room.stage.recording')}
          </span>
        )}
        {props.live?.active && (
          <span className="chip-rec">
            <span className="rec-dot" aria-hidden /> {t('live.chip')}
          </span>
        )}
      </div>
      <div className="studio-topbar-actions">
        {recording?.canRecord && (
          <button
            type="button"
            className={recording.active ? 'btn danger small' : 'btn tonal small'}
            disabled={recording.busy}
            onClick={recording.toggle}
          >
            <Icon name={recording.active ? 'stop_circle' : 'radio_button_checked'} size={18} />
            {recording.phase === 'starting'
              ? t('room.more.recordingStarting')
              : recording.phase === 'stopping'
                ? t('room.more.recordingStopping')
                : recording.active
                  ? t('room.more.stopRecording')
                  : t('room.more.record')}
          </button>
        )}
        {props.live?.canLive && (
          <button
            type="button"
            className={props.live.active ? 'btn danger small' : 'btn tonal small'}
            onClick={props.live.onOpen}
          >
            <Icon name="sensors" size={18} />
            {props.live.active ? t('studio.shell.onAir') : t('studio.shell.live')}
          </button>
        )}
        <button
          type="button"
          className="icon-btn"
          aria-label={t('studio.shell.settings')}
          title={t('studio.shell.settings')}
          onClick={props.onSettings}
        >
          <Icon name="settings" size={20} />
        </button>
        <button type="button" className="btn danger small" onClick={props.onLeave}>
          <Icon name="call_end" size={18} />
          {t('studio.shell.leave')}
        </button>
      </div>
    </header>
  );
}

function ScreenButton(props: { allowed: boolean; onError?: (message: string) => void }) {
  const t = useT();
  const [ok, setOk] = useState(false);
  useEffect(() => setOk(canShareScreen()), []);
  const screen = useTrackToggle({
    source: Track.Source.ScreenShare,
    captureOptions: { audio: true, selfBrowserSurface: 'include' },
  });
  if (!ok) return null;
  return (
    <button
      type="button"
      className={screen.enabled ? 'studio-bottom-btn on' : 'studio-bottom-btn'}
      aria-pressed={screen.enabled}
      disabled={screen.pending || !props.allowed}
      title={
        props.allowed
          ? screen.enabled
            ? t('room.bar.stopPresenting')
            : t('room.bar.present')
          : t('room.bar.screenBlocked')
      }
      onClick={() => void screen.toggle().catch(() => props.onError?.(t('room.prejoin.mediaFailed')))}
    >
      <Icon name={screen.enabled ? 'cancel_presentation' : 'present_to_all'} size={20} />
      <span>{screen.enabled ? t('room.bar.stopPresenting') : t('room.bar.present')}</span>
    </button>
  );
}

/** The studio's own bottom bar: devices, people/chat/studio and the room actions. */
export function StudioBottomBar(props: {
  panel: PanelId | null;
  onPanel: (panel: PanelId) => void;
  people: number;
  lobbyWaiting: number;
  unreadChat: number;
  audioAllowed: boolean;
  videoAllowed: boolean;
  screenAllowed: boolean;
  names: boolean;
  onNames: () => void;
  onInvite: () => void;
  onLeave: () => void;
  onError?: (message: string) => void;
  onEffects?: () => void;
}) {
  const t = useT();
  const peopleBadge = props.lobbyWaiting > 0 ? `+${props.lobbyWaiting}` : String(props.people);
  return (
    <footer className="studio-bottombar" id="meet-controls" tabIndex={-1}>
      <div className="studio-bottom-devices">
        <DeviceControl kind="audio" disabled={!props.audioAllowed} onError={props.onError} />
        <DeviceControl
          kind="video"
          disabled={!props.videoAllowed}
          onEffects={props.onEffects}
          onError={props.onError}
        />
        <ScreenButton allowed={props.screenAllowed} onError={props.onError} />
      </div>
      <nav className="studio-bottom-nav" aria-label={t('studio.shell.producer')}>
        <button
          type="button"
          className={props.panel === 'people' ? 'studio-bottom-btn on' : 'studio-bottom-btn'}
          aria-pressed={props.panel === 'people'}
          onClick={() => props.onPanel('people')}
        >
          <Icon name="group" size={20} />
          <span>{t('studio.shell.people')}</span>
          <em className="studio-bottom-badge">{peopleBadge}</em>
        </button>
        <button
          type="button"
          className={props.panel === 'chat' ? 'studio-bottom-btn on' : 'studio-bottom-btn'}
          aria-pressed={props.panel === 'chat'}
          onClick={() => props.onPanel('chat')}
        >
          <Icon name="chat" size={20} />
          <span>{t('studio.shell.chat')}</span>
          {props.unreadChat > 0 && <em className="studio-bottom-badge">{props.unreadChat}</em>}
        </button>
        <button
          type="button"
          className={props.panel === 'audio' ? 'studio-bottom-btn on' : 'studio-bottom-btn'}
          aria-pressed={props.panel === 'audio'}
          onClick={() => props.onPanel('audio')}
        >
          <Icon name="graphic_eq" size={20} />
          <span>{t('studio.shell.audio')}</span>
        </button>
        <button
          type="button"
          className={props.panel === 'studio' ? 'studio-bottom-btn on' : 'studio-bottom-btn'}
          aria-pressed={props.panel === 'studio'}
          onClick={() => props.onPanel('studio')}
        >
          <Icon name="tune" size={20} />
          <span>{t('studio.shell.studio')}</span>
        </button>
        <button
          type="button"
          className={props.names ? 'studio-bottom-btn on' : 'studio-bottom-btn'}
          aria-pressed={props.names}
          onClick={props.onNames}
        >
          <Icon name="badge" size={20} />
          <span>{t('studio.shell.names')}</span>
        </button>
        <button
          type="button"
          className={props.panel === 'settings' ? 'studio-bottom-btn on' : 'studio-bottom-btn'}
          aria-pressed={props.panel === 'settings'}
          onClick={() => props.onPanel('settings')}
        >
          <Icon name="settings" size={20} />
          <span>{t('studio.shell.devices')}</span>
        </button>
        <button
          type="button"
          className={props.panel === 'live' ? 'studio-bottom-btn on' : 'studio-bottom-btn'}
          aria-pressed={props.panel === 'live'}
          onClick={() => props.onPanel('live')}
        >
          <Icon name="sensors" size={20} />
          <span>{t('studio.shell.live')}</span>
        </button>
      </nav>
      <div className="studio-bottom-actions">
        <button type="button" className="btn tonal small" onClick={props.onInvite}>
          <Icon name="link" size={18} />
          {t('studio.shell.invite')}
        </button>
        <button type="button" className="btn danger small" onClick={props.onLeave}>
          <Icon name="call_end" size={18} />
          {t('studio.shell.leave')}
        </button>
      </div>
    </footer>
  );
}
