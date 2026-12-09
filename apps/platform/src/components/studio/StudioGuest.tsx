'use client';

import {
  isTrackReference,
  useLocalParticipant,
  useMediaDeviceSelect,
  useTrackToggle,
  useTracks,
  VideoTrack,
} from '@livekit/components-react';
import { ParticipantEvent, Track } from 'livekit-client';
import { useEffect, useRef, useState } from 'react';
import { useT } from '@/i18n/client';
import type { MessageKey } from '@/i18n/keys';
import { displayName } from '@/lib/a11y';
import { previewScene, programScene } from '@/lib/studio';
import { ChatView } from '../meet/ChatView';
import { DeviceControl } from '../meet/DeviceControl';
import { initial } from '../meet/Avatar';
import { Icon } from '../ui/Icon';
import { IntercomControl } from './IntercomControl';
import { StudioCanvas, useStudioState, useStudioTracks } from './StudioCanvas';
import { StudioLevel } from './StudioLevel';
import { StudioSettings } from './StudioSettings';

const QUALITY_LABEL: Record<string, MessageKey> = {
  excellent: 'studio.quality.excellent',
  good: 'studio.quality.good',
  poor: 'studio.quality.poor',
  lost: 'studio.quality.lost',
  unknown: 'studio.quality.unknown',
};

const canShareScreen = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia;

function GuestShareButton(props: { allowed: boolean; onError?: (message: string) => void }) {
  const t = useT();
  const [ok, setOk] = useState(false);
  useEffect(() => setOk(canShareScreen()), []);
  const share = useTrackToggle({
    source: Track.Source.ScreenShare,
    captureOptions: { audio: true, selfBrowserSurface: 'include' },
  });
  if (!ok) return null;
  return (
    <button
      type="button"
      className={share.enabled ? 'studio-guest-btn on' : 'studio-guest-btn'}
      aria-pressed={share.enabled}
      disabled={share.pending || !props.allowed}
      onClick={() => void share.toggle().catch(() => props.onError?.(t('room.prejoin.mediaFailed')))}
    >
      <Icon name={share.enabled ? 'cancel_presentation' : 'present_to_all'} size={20} />
      <span>{share.enabled ? t('room.bar.stopPresenting') : t('studio.guest.share')}</span>
    </button>
  );
}

function GuestFlip() {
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
      type="button"
      className="studio-guest-btn"
      onClick={() => void setActiveMediaDevice(next.deviceId).catch(() => undefined)}
    >
      <Icon name="refresh" size={20} />
      <span>{t('room.device.flipCamera')}</span>
    </button>
  );
}

/** The guest's own studio screen: program, self preview, chat and simple controls. */
export function StudioGuest(props: {
  slug: string;
  token: string;
  roomName: string;
  productName: string;
  canChat: boolean;
  canImages: boolean;
  history: boolean;
  readOnlyNote?: string;
  audioAllowed: boolean;
  videoAllowed: boolean;
  screenAllowed: boolean;
  onError: (message: string) => void;
  onLeave: () => void;
}) {
  const t = useT();
  const { localParticipant } = useLocalParticipant();
  const studio = useStudioState();
  const program = programScene(studio);
  const tracks = useStudioTracks();
  const self = tracks.find((track) => track.participant.isLocal && track.source === Track.Source.Camera);
  const micTracks = useTracks([{ source: Track.Source.Microphone, withPlaceholder: false }]);
  const selfMic = micTracks.find((track) => track.participant.isLocal);
  const selfMicTrack = isTrackReference(selfMic) ? selfMic.publication.track?.mediaStreamTrack : undefined;
  const micMuted =
    !localParticipant.isMicrophoneEnabled || (isTrackReference(selfMic) && selfMic.publication.isMuted);
  const onStage = program.stage.includes(localParticipant.identity);
  const onPreview = previewScene(studio).stage.includes(localParticipant.identity);
  const name = displayName(localParticipant, t('room.aiAssistant'));
  const [quality, setQuality] = useState(String(localParticipant.connectionQuality ?? 'unknown'));
  const [chatOpen, setChatOpen] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const update = () => setQuality(String(localParticipant.connectionQuality ?? 'unknown'));
    update();
    localParticipant.on(ParticipantEvent.ConnectionQualityChanged, update);
    return () => {
      localParticipant.off(ParticipantEvent.ConnectionQualityChanged, update);
    };
  }, [localParticipant]);

  useEffect(() => {
    if (window.matchMedia('(max-width: 900px)').matches) setChatOpen(false);
  }, []);

  function fullscreen() {
    const element = stageRef.current;
    if (!element) return;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void element.requestFullscreen().catch(() => undefined);
  }

  return (
    <div className="studio-guest theme-dark">
      <header className="studio-guest-top">
        <div className="studio-guest-brand">
          <span className="studio-guest-mark" aria-hidden>
            <Icon name="live_tv" size={18} />
          </span>
          <strong>{props.productName}</strong>
          <span className="studio-guest-room">{props.roomName}</span>
        </div>
        <span className={`studio-guest-quality ${quality}`}>
          <span className="studio-guest-quality-dot" aria-hidden />
          {t(QUALITY_LABEL[quality] ?? 'studio.quality.unknown')}
        </span>
        <button
          type="button"
          className="studio-guest-chat-toggle"
          onClick={() => setChatOpen((open) => !open)}
        >
          <Icon name="chat" size={18} />
          {t('studio.guest.chatTitle')}
        </button>
      </header>

      <div className="studio-guest-body">
        <main className="studio-guest-main">
          <div
            className={
              onStage
                ? 'studio-guest-status on-stage'
                : onPreview
                  ? 'studio-guest-status ready'
                  : 'studio-guest-status backstage'
            }
            role="status"
          >
            <span className="studio-guest-status-dot" aria-hidden />
            {onStage
              ? t('studio.guest.statusOnStage')
              : onPreview
                ? t('studio.guest.statusReady')
                : t('studio.guest.statusBackstage')}
          </div>
          <div className="studio-guest-stage" ref={stageRef}>
            <StudioCanvas state={program} tracks={tracks} emptyText={t('studio.emptyStageGuest')} />
            <div className="studio-guest-self">
              {self && isTrackReference(self) && !self.publication.isMuted ? (
                <VideoTrack trackRef={self} className="studio-guest-self-video" />
              ) : (
                <span className="studio-guest-self-avatar">{initial(name)}</span>
              )}
              <div className="studio-guest-self-meter">
                <StudioLevel track={selfMicTrack} muted={micMuted} orientation="horizontal" compact />
              </div>
              <span className="studio-guest-self-name">{name}</span>
            </div>
          </div>
        </main>

        <aside className={chatOpen ? 'studio-guest-chat open' : 'studio-guest-chat'}>
          <header>
            <h2>{t('studio.guest.chatTitle')}</h2>
            <button
              type="button"
              className="icon-btn studio-guest-chat-close"
              aria-label={t('common.close')}
              onClick={() => setChatOpen(false)}
            >
              <Icon name="close" />
            </button>
          </header>
          <p className="studio-guest-chat-note">{t('studio.guest.chatNote')}</p>
          <ChatView
            slug={props.slug}
            token={props.token}
            visible
            onCount={() => undefined}
            onIncoming={() => undefined}
            canSend={props.canChat}
            canImages={props.canImages}
            canModerate={false}
            history={props.history}
            readOnlyNote={props.readOnlyNote}
          />
        </aside>
      </div>

      <IntercomControl floating slug={props.slug} token={props.token} onError={props.onError} />

      <footer className="studio-guest-bottom">
        <button type="button" className="studio-guest-btn" onClick={fullscreen}>
          <Icon name="fullscreen" size={20} />
          <span>{t('studio.guest.fullscreen')}</span>
        </button>
        <div className="studio-guest-control">
          <DeviceControl kind="audio" disabled={!props.audioAllowed} onError={props.onError} />
          <span>{t('room.device.microphone')}</span>
        </div>
        <div className="studio-guest-control">
          <DeviceControl kind="video" disabled={!props.videoAllowed} onError={props.onError} />
          <span>{t('room.device.camera')}</span>
        </div>
        <GuestFlip />
        <GuestShareButton allowed={props.screenAllowed} onError={props.onError} />
        <button type="button" className="studio-guest-btn" onClick={() => setSettingsOpen(true)}>
          <Icon name="settings" size={20} />
          <span>{t('studio.guest.devices')}</span>
        </button>
        <button type="button" className="studio-guest-btn leave" onClick={props.onLeave}>
          <Icon name="logout" size={20} />
          <span>{t('studio.guest.leave')}</span>
        </button>
      </footer>

      {settingsOpen && (
        <div
          className="studio-guest-modal"
          role="dialog"
          aria-modal="true"
          onClick={() => setSettingsOpen(false)}
        >
          <div className="studio-guest-modal-card" onClick={(event) => event.stopPropagation()}>
            <header>
              <h2>{t('studio.settings.title')}</h2>
              <button
                type="button"
                className="icon-btn"
                aria-label={t('common.close')}
                onClick={() => setSettingsOpen(false)}
              >
                <Icon name="close" />
              </button>
            </header>
            <StudioSettings roomName={props.roomName} slug={props.slug} token={props.token} />
          </div>
        </div>
      )}
    </div>
  );
}
