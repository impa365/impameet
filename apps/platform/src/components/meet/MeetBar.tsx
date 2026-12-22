'use client';

import { useLocalParticipantPermissions, useTrackToggle } from '@livekit/components-react';
import { Track } from 'livekit-client';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { useLocale, useT } from '@/i18n/client';
import type { CaptionLanguage } from '@/lib/captions';
import { REACTIONS, type Reaction } from '@/lib/reactions';
import { Icon, type IconName } from '../ui/Icon';
import { useDismiss } from '../ui/useDismiss';
import { DeviceControl } from './DeviceControl';

export type PanelId =
  | 'info'
  | 'people'
  | 'chat'
  | 'questions'
  | 'activities'
  | 'polls'
  | 'breakouts'
  | 'effects'
  | 'host'
  | 'settings'
  | 'director'
  | 'a11y'
  | 'copilot'
  | 'workspace'
  | 'studio'
  | 'audio'
  | 'live';

export interface MoreItem {
  id: string;
  icon: IconName;
  label: string;
  onSelect: () => void;
  active?: boolean;
  divided?: boolean;
  /** Shown but not clickable (e.g. while the server is still answering the last click). */
  disabled?: boolean;
}

function Clock() {
  const locale = useLocale();
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const timer = setInterval(() => setNow(new Date()), 10_000);
    return () => clearInterval(timer);
  }, []);
  return <span>{now ? now.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }) : ''}</span>;
}

function BarButton(props: {
  icon: IconName;
  label: string;
  onClick: () => void;
  on?: boolean;
  disabled?: boolean;
  variant?: 'wide' | 'plain' | 'narrow';
  badge?: ReactNode;
  dot?: boolean;
  expanded?: boolean;
  /** Hide on phones: the action is still available in the More menu. */
  mobileHide?: boolean;
  /** Only for controls whose label does not already say the state (the panel toggles). */
  pressed?: boolean;
}) {
  const cls = ['cbtn', props.variant ?? 'wide', props.on ? 'on' : '', props.mobileHide ? 'mobile-hide' : '']
    .filter(Boolean)
    .join(' ');
  return (
    <button
      className={cls}
      aria-label={props.label}
      aria-pressed={props.pressed}
      aria-expanded={props.expanded}
      aria-disabled={props.disabled || undefined}
      data-tip={props.label}
      onClick={() => {
        if (!props.disabled) props.onClick();
      }}
    >
      <Icon name={props.icon} />
      {props.badge !== undefined && <span className="cbadge">{props.badge}</span>}
      {props.dot && <span className="cdot" aria-hidden />}
    </button>
  );
}

function Popover(props: {
  trigger: (open: boolean, toggle: () => void) => ReactNode;
  children: (close: () => void) => ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(anchor, open, close);
  return (
    <div ref={anchor} className="popover-anchor">
      {props.trigger(open, () => setOpen(!open))}
      {open && <div className={props.className ?? 'menu up'}>{props.children(close)}</div>}
    </div>
  );
}

const canShareScreen = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia;

/** The single bar along the bottom of the call: meeting info, the call controls, and the panels. */
export function MeetBar(props: {
  roomName: string;
  breakout: number;
  panel: PanelId | null;
  onPanel: (panel: PanelId) => void;
  people: number;
  unreadChat: number;
  qaEnabled: boolean;
  activitiesDot: boolean;
  captions: {
    available: boolean;
    on: boolean;
    toggle: () => void;
    label: string;
    language: CaptionLanguage;
    languages: { value: CaptionLanguage; label: string }[];
    onLanguage: (value: CaptionLanguage) => void;
    voiceOptions: { value: string; label: string }[];
    speakerVoice: string;
    onSpeakerVoice: (value: string) => void;
  };
  handUp: boolean;
  onHand: () => void;
  onReact: (emoji: Reaction) => void;
  more: MoreItem[];
  onEffects?: () => void;
  onError?: (message: string) => void;
  /** Offers the microphone noise filter. */
  noiseFilter: boolean;
  audioAllowed: boolean;
  videoAllowed: boolean;
  screenAllowed: boolean;
  canManage: boolean;
  /** A studio's producer: the studio panel (banners, brand) has its own button. */
  producer?: boolean;
  lobbyWaiting: number;
  onLeave: () => void;
}) {
  const t = useT();
  const permissions = useLocalParticipantPermissions();
  const canPublish = permissions?.canPublish ?? false;
  /** Audience can read the chat but not send data (chat/reactions); the token enforces it. */
  const canSendData = permissions?.canPublishData ?? false;
  const screen = useTrackToggle({
    source: Track.Source.ScreenShare,
    captureOptions: { audio: true, selfBrowserSurface: 'include' },
  });
  const [screenOk, setScreenOk] = useState(false);
  useEffect(() => setScreenOk(canShareScreen()), []);
  const panelButton = (
    id: PanelId,
    icon: IconName,
    label: string,
    extra?: { badge?: ReactNode; dot?: boolean },
  ) => (
    <BarButton
      icon={icon}
      label={label}
      variant="plain"
      on={props.panel === id}
      pressed={props.panel === id}
      onClick={() => props.onPanel(id)}
      {...extra}
    />
  );
  const activityOpen = props.panel === 'activities' || props.panel === 'polls';

  return (
    <footer className="meet-bar" aria-label={t('room.bar.controls')} id="meet-controls" tabIndex={-1}>
      <div className="bar-left">
        <Clock />
        <span className="bar-divider" aria-hidden />
        <span className="bar-name">
          {props.roomName}
          {props.breakout > 0 && ` · ${t('room.roomN', { n: props.breakout })}`}
        </span>
      </div>

      <div className="bar-center">
        {canPublish && (
          <DeviceControl
            kind="audio"
            disabled={!props.audioAllowed}
            onError={props.onError}
            noiseFilter={props.noiseFilter}
          />
        )}
        {canPublish && (
          <DeviceControl
            kind="video"
            disabled={!props.videoAllowed}
            onEffects={props.onEffects}
            onError={props.onError}
          />
        )}
        <BarButton
          icon={props.captions.on ? 'closed_caption' : 'closed_caption_disabled'}
          label={props.captions.label}
          on={props.captions.on}
          disabled={!props.captions.available}
          onClick={props.captions.toggle}
        />
        {props.captions.available && props.captions.languages.length > 0 && (
          <select
            className="caption-language"
            aria-label={t('room.captions.language')}
            value={props.captions.language}
            onChange={(e) => props.captions.onLanguage(e.target.value as CaptionLanguage)}
          >
            <option value="original">{t('room.captions.original')}</option>
            {props.captions.languages.map((language) => (
              <option key={language.value} value={language.value}>
                {language.label}
              </option>
            ))}
          </select>
        )}
        {canPublish && props.captions.voiceOptions.length > 0 && (
          <select
            className="caption-language speaker-voice"
            aria-label={t('room.captions.myVoice')}
            value={props.captions.speakerVoice}
            onChange={(e) => props.captions.onSpeakerVoice(e.target.value)}
          >
            <option value="">{t('room.captions.voiceAuto')}</option>
            {props.captions.voiceOptions.map((voice) => (
              <option key={voice.value} value={voice.value}>
                {voice.label}
              </option>
            ))}
          </select>
        )}
        {canSendData && (
          <Popover
            className="menu up reactions-pop"
            trigger={(open, toggle) => (
              <BarButton icon="mood" label={t('room.bar.react')} on={open} expanded={open} onClick={toggle} />
            )}
          >
            {() =>
              REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  className="reaction-pick"
                  aria-label={t('room.bar.reactWith', { emoji })}
                  onClick={() => props.onReact(emoji)}
                >
                  {emoji}
                </button>
              ))
            }
          </Popover>
        )}
        {canPublish && screenOk && (
          <BarButton
            icon={screen.enabled ? 'cancel_presentation' : 'present_to_all'}
            label={
              props.screenAllowed
                ? screen.enabled
                  ? t('room.bar.stopPresenting')
                  : t('room.bar.present')
                : t('room.bar.screenBlocked')
            }
            on={screen.enabled}
            disabled={screen.pending || !props.screenAllowed}
            mobileHide
            onClick={() => void screen.toggle().catch(() => undefined)}
          />
        )}
        <BarButton
          icon="back_hand"
          label={props.handUp ? t('room.bar.lowerHand') : t('room.bar.raiseHand')}
          on={props.handUp}
          mobileHide
          onClick={props.onHand}
        />
        <Popover
          className="menu up more-menu"
          trigger={(open, toggle) => (
            <BarButton
              icon="more_vert"
              label={t('common.moreOptions')}
              variant="narrow"
              on={open}
              expanded={open}
              onClick={toggle}
            />
          )}
        >
          {(close) =>
            props.more.map((item) => (
              <button
                key={item.id}
                className={item.divided ? 'menu-item divided' : 'menu-item'}
                role="menuitem"
                aria-disabled={item.disabled || undefined}
                onClick={() => {
                  if (item.disabled) return;
                  close();
                  item.onSelect();
                }}
              >
                <span className="menu-check">
                  <Icon name={item.icon} size={20} />
                </span>
                <span className="menu-text">{item.label}</span>
                {item.active && <span className="menu-on">{t('room.bar.active')}</span>}
              </button>
            ))
          }
        </Popover>
        <button
          className="cbtn leave"
          aria-label={t('room.bar.leave')}
          data-tip={t('room.bar.leave')}
          onClick={props.onLeave}
        >
          <Icon name="call_end" />
        </button>
      </div>

      <div className="bar-right">
        {panelButton('info', 'info', t('room.panels.info'))}
        {panelButton(
          'people',
          'group',
          props.lobbyWaiting > 0
            ? t('room.bar.peopleWaiting', { count: props.lobbyWaiting })
            : t('room.bar.peopleCount', { count: props.people }),
          {
            badge: props.lobbyWaiting > 0 ? `+${props.lobbyWaiting}` : props.people,
            dot: props.lobbyWaiting > 0,
          },
        )}
        {panelButton('chat', 'chat', t('room.panels.chat'), { dot: props.unreadChat > 0 })}
        {props.qaEnabled && panelButton('questions', 'forum', t('room.panels.questions'))}
        <BarButton
          icon="category"
          label={t('room.panels.activities')}
          variant="plain"
          on={activityOpen}
          pressed={activityOpen}
          dot={props.activitiesDot}
          onClick={() => props.onPanel('activities')}
        />
        {props.producer && panelButton('studio', 'live_tv', t('studio.panel.title'))}
        {props.canManage && panelButton('host', 'admin_panel_settings', t('room.panels.host'))}
      </div>
    </footer>
  );
}
