'use client';

import {
  ConnectionStateToast,
  RoomAudioRenderer,
  StartAudio,
  useConnectionState,
  useLocalParticipant,
  useMediaDeviceSelect,
  useParticipants,
  useRoomContext,
  useIsSpeaking,
} from '@livekit/components-react';
import { ConnectionState, type Participant, ParticipantEvent, RoomEvent, Track } from 'livekit-client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { type T, useT } from '@/i18n/client';
import type { MessageKey } from '@/i18n/keys';
import { resolvePanelTheme } from '@/lib/a11y';
import { audioCaptureOptions, isPushToTalkKey } from '@/lib/audio-prefs';
import { INTERCOM_OPEN_ACTION, INTERCOM_TOPIC } from '@/lib/intercom';
import { useAudioPrefs } from '@/lib/use-audio-prefs';
import {
  canAsk,
  type ChatPolicy,
  type ParticipantTier,
  type PublishPolicy,
  type QaPolicy,
  tierOf,
} from '@/lib/audience';
import { REACTION_TOPIC, type Reaction, parseReaction } from '@/lib/reactions';
import type { CaptionLanguage } from '@/lib/captions';
import {
  TRANSLATION_LANGUAGE_LABEL,
  TRANSLATION_TOPIC,
  type RoomTranslation,
  parseTranslationPayload,
  translatedAudio,
  translationEnabled,
} from '@/lib/translation';
import { BackgroundPanel, useBackground } from '../BackgroundMenu';
import { BreakoutsView, useBreakouts } from '../Breakouts';
import { CaptionsOverlay, captionerPresent, useCaptions } from '../Captions';
import { ModerationView } from '../ModerationPanel';
import { PollsView, usePolls } from '../Polls';
import { type CollabPolicy, RoomSettingsEditor } from '../RoomSettings';
import { WhiteboardPanel, useWhiteboard } from '../Whiteboard';
import { changeSentence } from '../BoardText';
import { CopilotView, useInsights } from './Copilot';
import { WorkspaceView, useWorkspace, workspaceOffered } from './Workspace';
import { type BoardChange, ChangeDigest } from '@/lib/board-text';
import { api } from '../api';
import { StudioMain, StudioPanel, useStudioControl } from '../studio/StudioRoom';
import { StudioBottomBar, StudioTopBar } from '../studio/StudioChrome';
import { IntercomControl } from '../studio/IntercomControl';
import { StudioMixer } from '../studio/StudioMixer';
import { StudioSettings } from '../studio/StudioSettings';
import { StudioDirector } from '../studio/StudioDirector';
import { StudioGuest } from '../studio/StudioGuest';
import { LivePanel, useLive } from './LivePanel';
import { useVoiceCommands } from './useVoiceCommands';
import { useDubAudio } from './useDubAudio';
import { Icon } from '../ui/Icon';
import {
  A11yView,
  type Cue,
  LiveRegions,
  ShortcutsDialog,
  playCue,
  useA11yPrefs,
  useSystemDark,
  useAnnouncer,
} from './a11y';
import { ChatView } from './ChatView';
import { QuestionsView } from './Questions';
import { MeetBar, type MoreItem, type PanelId } from './MeetBar';
import { type Activity, ActivitiesView, InfoView, PeopleList, SidePanel } from './MeetPanels';
import { MeetStage } from './MeetStage';
import { MeetingControls } from './MeetingControls';
import { ParticipantVolumeProvider } from './ParticipantVolume';
import { AGENT_MUTED_ATTRIBUTE, HAND_ATTRIBUTE, MIC_BLOCKED_ATTRIBUTE, displayName } from './MeetTile';
import { PrivateChat, type PrivateMessage } from './PrivateChat';
import { PRIVATE_CHAT_TOPIC } from '@/lib/chat';
import { useRecording } from './useRecording';

const REACTION_MS = 4000;
const TOAST_MS = 5000;
const LOBBY_TOPIC = 'impa.lobby';
const POLICY_TOPIC = 'impa.policy';

const TIER_LABEL: Record<ParticipantTier, MessageKey> = {
  audience: 'room.tier.audience',
  member: 'room.tier.member',
  speaker: 'room.tier.speaker',
  moderator: 'room.tier.moderator',
};

export interface RoomPolicies {
  board: CollabPolicy;
  polls: CollabPolicy;
  chat: ChatPolicy;
  publish: PublishPolicy;
  qa: QaPolicy;
  audio: boolean;
  video: boolean;
  screen: boolean;
  chatImages: boolean;
  /** The meeting's chat and speech are kept in the history. */
  history: boolean;
}

interface ShownReaction {
  key: number;
  emoji: Reaction;
  from: string;
}

const NOT_TEXT = new Set(['checkbox', 'radio', 'button', 'submit', 'range', 'color']);

const isTyping = (e: KeyboardEvent) => {
  const el = e.target as HTMLElement | null;
  if (!el) return false;
  if (el instanceof HTMLInputElement) return !NOT_TEXT.has(el.type);
  return el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT';
};

const isModeratorParticipant = (p: Participant | undefined) => p?.attributes?.role === 'moderator';

/** Everything inside the call, laid out like Google Meet. Must render inside `LiveKitRoom`. */
function MobileCameraFlip() {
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
      className="meet-mobile-icon"
      aria-label={t('room.device.flipCamera')}
      onClick={() => void setActiveMediaDevice(next.deviceId).catch(() => undefined)}
    >
      <Icon name="refresh" size={22} />
    </button>
  );
}

function MobileTopBar(props: {
  roomName: string;
  breakout: number;
  people: number;
  unreadChat: number;
  activitiesDot: boolean;
  canManage: boolean;
  onPanel: (panel: PanelId) => void;
}) {
  const t = useT();
  return (
    <header className="meet-mobile-top">
      <span className="meet-mobile-title">
        {props.roomName}
        {props.breakout > 0 && ` · ${t('room.roomN', { n: props.breakout })}`}
      </span>
      <div className="meet-mobile-actions">
        <MobileCameraFlip />
        <button
          type="button"
          className="meet-mobile-icon"
          aria-label={t('room.bar.peopleCount', { count: props.people })}
          onClick={() => props.onPanel('people')}
        >
          <Icon name="group" size={22} />
          <span className="meet-mobile-badge">{props.people}</span>
        </button>
        <button
          type="button"
          className="meet-mobile-icon"
          aria-label={t('room.panels.chat')}
          onClick={() => props.onPanel('chat')}
        >
          <Icon name="chat" size={22} />
          {props.unreadChat > 0 && <span className="cdot" aria-hidden />}
        </button>
        <button
          type="button"
          className="meet-mobile-icon"
          aria-label={t('room.panels.activities')}
          onClick={() => props.onPanel('activities')}
        >
          <Icon name="category" size={22} />
          {props.activitiesDot && <span className="cdot" aria-hidden />}
        </button>
        {props.canManage && (
          <button
            type="button"
            className="meet-mobile-icon"
            aria-label={t('room.panels.host')}
            onClick={() => props.onPanel('host')}
          >
            <Icon name="admin_panel_settings" size={22} />
          </button>
        )}
      </div>
    </header>
  );
}

function MicPrompt({
  wantsAudio,
  onError,
  hidden = false,
}: {
  wantsAudio: boolean;
  onError: (message: string) => void;
  /** A full-height side panel on top of the call: the prompt would cover its own input. */
  hidden?: boolean;
}) {
  const t = useT();
  const { localParticipant } = useLocalParticipant();
  const [missing, setMissing] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const canPublish = localParticipant.permissions?.canPublish ?? false;

  useEffect(() => {
    if (!wantsAudio || !canPublish || dismissed) return;
    if (localParticipant.isMicrophoneEnabled) {
      setMissing(false);
      return;
    }
    const timer = setTimeout(() => {
      const publication = localParticipant.getTrackPublication(Track.Source.Microphone);
      if (!publication) setMissing(true);
    }, 2500);
    return () => clearTimeout(timer);
  }, [wantsAudio, canPublish, dismissed, localParticipant, localParticipant.isMicrophoneEnabled]);

  if (!missing || dismissed || !canPublish || hidden) return null;

  async function enable() {
    try {
      await localParticipant.setMicrophoneEnabled(true);
      setMissing(false);
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      onError(name === 'NotAllowedError' ? t('room.device.micBlocked') : t('room.device.micMissing'));
    }
  }

  return (
    <div className="meet-mic-prompt" role="status">
      <Icon name="mic_off" size={20} />
      <span>{t('room.device.micMissing')}</span>
      <button type="button" className="btn small" onClick={() => void enable()}>
        {t('room.device.micEnable')}
      </button>
      <button
        type="button"
        className="icon-btn"
        aria-label={t('common.close')}
        onClick={() => setDismissed(true)}
      >
        <Icon name="close" size={18} />
      </button>
    </div>
  );
}

export function MeetRoom(props: {
  slug: string;
  /** The join token: proves who we are when asking the server to change our own attributes. */
  token: string;
  roomName: string;
  productName: string;
  role: string;
  /** The social level this participant joined with; speakers are promoted live. */
  tier: ParticipantTier;
  /** What the server granted at join (the LiveKit permissions are the source of truth). */
  canChat: boolean;
  /** A moderator locked this microphone until another moderator releases it. */
  micBlocked: boolean;
  /** May send questions to the production. */
  canAsk: boolean;
  /** The room has a questions panel at all. */
  qaEnabled: boolean;
  signedIn: boolean;
  breakout: number;
  /** Joined with the microphone enabled in the green room. */
  wantsAudio: boolean;
  error: string;
  policies: RoomPolicies;
  /** The room's live translation: mode, engine and the languages viewers may choose. */
  translation: RoomTranslation;
  /** A live-show studio: the stage is what the producer puts on it, not everyone. */
  studio?: boolean;
  onSwitchRoom: (target: number) => void;
}) {
  const t = useT();
  const tRef = useRef(t);
  tRef.current = t;
  // Stable across language switches, so room listeners are not re-registered (and "first" effects not re-run).
  const tr = useCallback<T>((key, vars) => tRef.current(key, vars), []);
  const nameOf = useCallback((p: Participant) => displayName(p, tr('room.aiAssistant')), [tr]);
  const room = useRoomContext();
  const participants = useParticipants();
  const { localParticipant } = useLocalParticipant();
  const localSpeaking = useIsSpeaking(localParticipant);
  const connectionState = useConnectionState();
  const [audioPrefs] = useAudioPrefs();

  // The hand is a LiveKit attribute; keep the button in sync with the server's value.
  useEffect(() => {
    const update = () => setHandUp(Boolean(room.localParticipant.attributes?.[HAND_ATTRIBUTE]));
    update();
    room.localParticipant.on(ParticipantEvent.AttributesChanged, update);
    return () => {
      room.localParticipant.off(ParticipantEvent.AttributesChanged, update);
    };
  }, [room]);

  // iOS/Safari blocks remote audio until a gesture. Try immediately, then once the person taps.
  useEffect(() => {
    const unlock = () => {
      void room.startAudio().catch(() => undefined);
    };
    unlock();
    const timer = setTimeout(unlock, 1200);
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('touchstart', unlock, { once: true });
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('touchstart', unlock);
    };
  }, [room]);

  // Global media switches: stop this browser's own source as soon as production turns it off.
  // (Moved below the policies state so it can react to live updates.)

  const { prefs, update: updatePrefs } = useA11yPrefs();
  const surface = resolvePanelTheme(prefs.panelTheme, useSystemDark());
  const [captionLanguage, setCaptionLanguage] = useState<CaptionLanguage>(() => {
    if (typeof window === 'undefined') return 'original';
    const saved = window.localStorage.getItem('impa.captionLang');
    return saved === 'pt' || saved === 'en' || saved === 'es' ? saved : 'original';
  });
  const [speakerVoice, setSpeakerVoice] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return window.localStorage.getItem('impa.voice') ?? '';
  });
  const { polite, urgent, announce } = useAnnouncer();
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const cue = useCallback((kind: Cue) => {
    if (prefsRef.current.sounds) playCue(kind);
  }, []);

  const [toast, setToast] = useState('');
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notify = useCallback(
    (message: string, urgent = false) => {
      setToast(message);
      announce(message, urgent);
      if (toastTimer.current) clearTimeout(toastTimer.current);
      toastTimer.current = setTimeout(() => setToast(''), TOAST_MS);
    },
    [announce],
  );

  const [policies, setPolicies] = useState(props.policies);
  const [translation, setTranslation] = useState<RoomTranslation>(props.translation);
  // The role lives in the participant's attributes, which the server changes when someone is
  // promoted or demoted; LiveKit's hooks do not re-render on that, so follow it here.
  const [localRole, setLocalRole] = useState(localParticipant.attributes?.role ?? props.role);
  const [localTier, setLocalTier] = useState<ParticipantTier>(props.tier);
  const [canChat, setCanChat] = useState(props.canChat);
  const [micBlocked, setMicBlocked] = useState(
    props.micBlocked || room.localParticipant.attributes?.[MIC_BLOCKED_ATTRIBUTE] === '1',
  );
  useEffect(() => {
    const update = () => {
      setLocalRole(room.localParticipant.attributes?.role ?? props.role);
      setLocalTier(
        tierOf(room.localParticipant.attributes?.role ?? props.role, room.localParticipant.attributes?.tier),
      );
      setMicBlocked(room.localParticipant.attributes?.[MIC_BLOCKED_ATTRIBUTE] === '1');
    };
    update();
    room.localParticipant.on(ParticipantEvent.AttributesChanged, update);
    return () => {
      room.localParticipant.off(ParticipantEvent.AttributesChanged, update);
    };
  }, [room, props.role, props.tier]);
  useEffect(() => {
    const update = () => setCanChat(room.localParticipant.permissions?.canPublishData ?? props.canChat);
    update();
    room.localParticipant.on(ParticipantEvent.ParticipantPermissionsChanged, update);
    return () => {
      room.localParticipant.off(ParticipantEvent.ParticipantPermissionsChanged, update);
    };
  }, [room, props.canChat]);
  const isModerator = localRole === 'moderator';
  const studioMode = props.studio === true && isModerator;
  const studioGuestMode = props.studio === true && !isModerator;
  const policiesRef = useRef(policies);
  policiesRef.current = policies;
  const allowedBy = useCallback(
    (kind: 'board' | 'polls' | 'chat' | 'publish' | 'qa') => (identity: string) => {
      if (policiesRef.current[kind] === 'everyone') return true;
      if (identity === room.localParticipant.identity) {
        return (room.localParticipant.attributes?.role ?? props.role) === 'moderator';
      }
      return isModeratorParticipant(room.remoteParticipants.get(identity));
    },
    [room, props.role],
  );
  const applyPolicies = useCallback(
    (change: {
      boardPolicy?: CollabPolicy;
      pollsPolicy?: CollabPolicy;
      chatPolicy?: ChatPolicy;
      publishPolicy?: PublishPolicy;
      qaPolicy?: QaPolicy;
      allowAudio?: boolean;
      allowVideo?: boolean;
      allowScreen?: boolean;
      chatImages?: boolean;
    }) => {
      setPolicies((p) => ({
        board: change.boardPolicy ?? p.board,
        polls: change.pollsPolicy ?? p.polls,
        chat: change.chatPolicy ?? p.chat,
        publish: change.publishPolicy ?? p.publish,
        qa: change.qaPolicy ?? p.qa,
        audio: change.allowAudio ?? p.audio,
        video: change.allowVideo ?? p.video,
        screen: change.allowScreen ?? p.screen,
        chatImages: change.chatImages ?? p.chatImages,
        history: p.history,
      }));
    },
    [],
  );

  // Global media switches: stop this browser's own source as soon as production turns it off.
  useEffect(() => {
    if (!policies.audio) void localParticipant.setMicrophoneEnabled(false).catch(() => undefined);
    if (!policies.video) void localParticipant.setCameraEnabled(false).catch(() => undefined);
    if (!policies.screen) void localParticipant.setScreenShareEnabled(false).catch(() => undefined);
  }, [policies.audio, policies.video, policies.screen, localParticipant]);
  const mayDraw = useCallback((identity: string) => allowedBy('board')(identity), [allowedBy]);
  const mayCreatePoll = useCallback((identity: string) => allowedBy('polls')(identity), [allowedBy]);
  const canDraw = policies.board === 'everyone' || isModerator;
  const canCreatePoll = policies.polls === 'everyone' || isModerator;
  const qaEnabled = policies.qa !== 'off';
  const canAskNow = canAsk(localTier, policies.qa);

  const boardDigest = useRef(new ChangeDigest());
  const boardTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Whiteboard changes by others, read out as the person chose (never moving focus). */
  const onBoardChange = useCallback(
    (change: BoardChange) => {
      const mode = prefsRef.current.boardAnnounce;
      if (mode === 'off') return;
      boardDigest.current.add(change);
      if (boardTimer.current) return;
      const due = boardDigest.current.dueAt(mode, Date.now());
      if (due === null) return;
      boardTimer.current = setTimeout(() => {
        boardTimer.current = null;
        if (prefsRef.current.boardAnnounce === 'off') return boardDigest.current.clear();
        const said = boardDigest.current.take(Date.now()).map((c) => changeSentence(tr, c));
        if (said.length > 0) announce(`${tr('room.whiteboard.title')}: ${said.join(' ')}`);
      }, due - Date.now());
    },
    [announce, tr],
  );
  useEffect(
    () => () => {
      if (boardTimer.current) clearTimeout(boardTimer.current);
    },
    [],
  );
  const board = useWhiteboard(room, mayDraw, onBoardChange);
  const insights = useInsights(room, participants);
  const translationLanguages = translationEnabled(translation.mode) ? translation.languages : [];
  const captionLanguageOffered =
    captionLanguage === 'original' || (translationLanguages as readonly string[]).includes(captionLanguage);
  const effectiveCaptionLanguage: CaptionLanguage = captionLanguageOffered ? captionLanguage : 'original';
  const voiceOptions =
    translatedAudio(translation.mode) && translation.engine === 'fish'
      ? (translation.voices ?? []).map((voice) => ({
          value: voice.voiceId,
          label: voice.name || voice.voiceId,
        }))
      : [];
  const effectiveSpeakerVoice = voiceOptions.some((voice) => voice.value === speakerVoice)
    ? speakerVoice
    : '';
  const captions = useCaptions(room, effectiveCaptionLanguage);
  useDubAudio(translatedAudio(translation.mode), effectiveCaptionLanguage);
  const polls = usePolls(room, mayCreatePoll);
  const breakouts = useBreakouts(room, props.slug, props.breakout, props.onSwitchRoom);
  const background = useBackground(room);
  const recording = useRecording(room, props.slug, props.signedIn, notify);
  const studio = useStudioControl(props.slug, props.token, notify);
  const live = useLive(props.slug, props.signedIn, notify);
  const voice = useVoiceCommands(prefs.voiceCommands, prefs.wakeWord, announce);
  const captionerRunning = captionerPresent(participants);

  // The captions worker reads this attribute and translates only the languages viewers asked for.
  // Participants cannot write their own attributes, so the server writes this one for us.
  // Wait for the connection: the server only accepts it after the participant is in the room.
  useEffect(() => {
    if (translationLanguages.length === 0 || connectionState !== ConnectionState.Connected) return;
    void api(`/api/rooms/${encodeURIComponent(props.slug)}/caption-language`, {
      method: 'POST',
      body: { token: props.token, language: effectiveCaptionLanguage },
    }).catch(() => undefined);
    try {
      window.localStorage.setItem('impa.captionLang', effectiveCaptionLanguage);
    } catch {
      // Private mode or a full quota: the choice just will not persist.
    }
  }, [translationLanguages.length, effectiveCaptionLanguage, props.slug, props.token, connectionState]);

  // The speaker can pick their own dubbing voice; listeners are never shown this selector.
  useEffect(() => {
    if (voiceOptions.length === 0 || connectionState !== ConnectionState.Connected) return;
    void api(`/api/rooms/${encodeURIComponent(props.slug)}/translation-voice`, {
      method: 'POST',
      body: { token: props.token, voiceId: effectiveSpeakerVoice },
    }).catch(() => undefined);
    try {
      window.localStorage.setItem('impa.voice', effectiveSpeakerVoice);
    } catch {
      // Private mode or a full quota: the choice just will not persist.
    }
  }, [effectiveSpeakerVoice, props.slug, props.token, voiceOptions.length, connectionState]);

  const [panel, setPanel] = useState<PanelId | null>(null);
  useEffect(() => {
    if (!studioMode) return;
    if (window.matchMedia('(min-width: 901px)').matches) {
      setPanel((current) => current ?? 'studio');
    }
  }, [studioMode]);
  const workspace = useWorkspace(room);
  const hasWorkspace = workspaceOffered(participants);
  const [workspaceSeen, setWorkspaceSeen] = useState(false);
  useEffect(() => {
    if (workspaceSeen) return;
    if (
      workspace.title ||
      workspace.plan.length ||
      workspace.decisions.length ||
      workspace.tasks.length ||
      workspace.notes.trim()
    ) {
      setWorkspaceSeen(true);
      setPanel('workspace');
    }
  }, [workspace, workspaceSeen]);
  const [boardOpen, setBoardOpen] = useState(false);
  const [captionsShown, setCaptionsShown] = useState(true);
  const [handUp, setHandUp] = useState(false);
  const [copied, setCopied] = useState(false);
  const [chatCount, setChatCount] = useState(0);
  const [chatSeen, setChatSeen] = useState(0);
  const [pollsSeen, setPollsSeen] = useState(0);
  const [reactions, setReactions] = useState<ShownReaction[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [lobbyWaiting, setLobbyWaiting] = useState(0);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const nextKey = useRef(0);
  const returnFocus = useRef<HTMLElement | null>(null);
  const [dmTarget, setDmTarget] = useState<{ identity: string; name: string } | null>(null);
  const [dmThreads, setDmThreads] = useState<Record<string, PrivateMessage[]>>({});
  const dmTargetRef = useRef(dmTarget);
  dmTargetRef.current = dmTarget;

  const pollCount = polls.state.polls.length;
  const unseenPolls = panel !== 'polls' && pollCount > pollsSeen;
  const unreadChat = panel === 'chat' ? 0 : chatCount - chatSeen;
  const silentAgents = participants
    .filter((p) => p.isAgent && p.attributes?.[AGENT_MUTED_ATTRIBUTE] === 'true')
    .map((p) => displayName(p, t('room.aiAssistant')));
  const aiSilent = silentAgents.length > 0;
  const showBreakouts = breakouts.canManage || !!breakouts.session || props.breakout > 0;
  const raisedPeople = participants
    .filter((p) => p.attributes?.[HAND_ATTRIBUTE])
    .sort((a, b) => Number(a.attributes[HAND_ATTRIBUTE]) - Number(b.attributes[HAND_ATTRIBUTE]));
  const raised = raisedPeople.map((p) => (p.isLocal ? t('room.you') : nameOf(p)));

  useEffect(() => {
    if (panel === 'chat') setChatSeen(chatCount);
    if (panel === 'polls') setPollsSeen(pollCount);
    if (panel === 'people') setLobbyWaiting(0);
  }, [panel, chatCount, pollCount]);

  useEffect(() => {
    if (props.error) notify(props.error);
  }, [props.error, notify]);

  useEffect(() => {
    if (breakouts.notice) notify(breakouts.notice);
  }, [breakouts.notice, notify]);

  // Signed-in moderators: may they open the organizer's controls? (Asked again on promotion.)
  useEffect(() => {
    if (!props.signedIn || !isModerator) {
      setCanManage(false);
      return;
    }
    api<{ canManage: boolean }>(`/api/rooms/${encodeURIComponent(props.slug)}/access`)
      .then((r) => setCanManage(r.canManage))
      .catch(() => setCanManage(false));
  }, [props.signedIn, isModerator, props.slug]);

  // Promoted or demoted during the meeting: say so, and the controls follow right away.
  const wasModerator = useRef(isModerator);
  useEffect(() => {
    if (wasModerator.current === isModerator) return;
    wasModerator.current = isModerator;
    notify(isModerator ? tr('room.moderation.nowModerator') : tr('room.moderation.noLongerModerator'));
  }, [isModerator, notify, tr]);

  // Server messages: someone knocks, or the organizer changed who may draw / create polls.
  useEffect(() => {
    const onData = (payload: Uint8Array, from?: Participant, _k?: unknown, topic?: string) => {
      if (from) return;
      if (topic === LOBBY_TOPIC && isModeratorParticipant(room.localParticipant)) {
        const message = tr('room.announce.knock');
        setLobbyWaiting((n) => n + 1);
        playCue('knock');
        notify(message, true);
        return;
      }
      if (topic === INTERCOM_TOPIC && !from) {
        try {
          const data = JSON.parse(new TextDecoder().decode(payload)) as {
            action?: string;
            by?: string;
          };
          if (data.action === INTERCOM_OPEN_ACTION && data.by !== localParticipant.identity) {
            notify(tr('room.announce.intercomOpen'), true);
          }
        } catch {
          /* ignore malformed */
        }
        return;
      }
      if (topic === 'impa.media' && !from) {
        try {
          const data = JSON.parse(new TextDecoder().decode(payload)) as {
            action?: string;
            identity?: string;
          };
          if (data.action === 'stop_screen' && data.identity === localParticipant.identity) {
            void localParticipant.setScreenShareEnabled(false).catch(() => undefined);
          }
          if (data.action === 'stop_camera' && data.identity === localParticipant.identity) {
            void localParticipant.setCameraEnabled(false).catch(() => undefined);
          }
          if (data.action === 'block_mic' && data.identity === localParticipant.identity) {
            setMicBlocked(true);
            void localParticipant.setMicrophoneEnabled(false).catch(() => undefined);
          }
          if (data.action === 'unblock_mic' && data.identity === localParticipant.identity) {
            setMicBlocked(false);
          }
          if (data.action === 'program_unmute' && data.identity === localParticipant.identity) {
            void localParticipant
              .setMicrophoneEnabled(true, audioCaptureOptions(audioPrefs))
              .catch(() => undefined);
          }
        } catch {
          /* ignore malformed */
        }
        return;
      }
      if (topic === POLICY_TOPIC) {
        try {
          const next = JSON.parse(new TextDecoder().decode(payload)) as RoomPolicies;
          if (
            next.board ||
            next.polls ||
            next.chat ||
            next.publish ||
            next.qa ||
            next.audio !== undefined ||
            next.video !== undefined ||
            next.screen !== undefined ||
            next.chatImages !== undefined ||
            next.history !== undefined
          ) {
            setPolicies((p) => ({
              board: next.board ?? p.board,
              polls: next.polls ?? p.polls,
              chat: next.chat ?? p.chat,
              publish: next.publish ?? p.publish,
              qa: next.qa ?? p.qa,
              audio: next.audio ?? p.audio,
              video: next.video ?? p.video,
              screen: next.screen ?? p.screen,
              chatImages: next.chatImages ?? p.chatImages,
              history: next.history ?? p.history,
            }));
          }
        } catch {
          /* ignore malformed */
        }
        return;
      }
      if (topic === TRANSLATION_TOPIC) {
        const update = parseTranslationPayload(new TextDecoder().decode(payload));
        if (update) setTranslation((t) => ({ ...t, ...update }));
      }
    };
    room.on(RoomEvent.DataReceived, onData);
    return () => {
      room.off(RoomEvent.DataReceived, onData);
    };
  }, [room, notify, tr, localParticipant, audioPrefs]);

  // Screen reader announcements and sounds for what happens in the room.
  useEffect(() => {
    const joined = (p: Participant) => {
      if (p.attributes?.['impa.mode'] === 'captions') return;
      cue('join');
      if (prefsRef.current.announceJoins) announce(tr('room.announce.joined', { name: nameOf(p) }));
    };
    const left = (p: Participant) => {
      if (p.attributes?.['impa.mode'] === 'captions') return;
      cue('leave');
      if (prefsRef.current.announceJoins) announce(tr('room.announce.left', { name: nameOf(p) }));
    };
    const muted = (pub: { source: Track.Source }, p: Participant) => {
      if (!p.isLocal) return;
      if (pub.source === Track.Source.Microphone) announce(tr('room.status.micOff'));
      if (pub.source === Track.Source.Camera) announce(tr('room.status.camOff'));
    };
    const unmuted = (pub: { source: Track.Source }, p: Participant) => {
      if (!p.isLocal) return;
      if (pub.source === Track.Source.Microphone) announce(tr('room.status.micOn'));
      if (pub.source === Track.Source.Camera) announce(tr('room.status.camOn'));
    };
    const reconnecting = () => announce(tr('room.announce.reconnecting'), true);
    const reconnected = () => announce(tr('room.announce.reconnected'), true);
    room.on(RoomEvent.ParticipantConnected, joined);
    room.on(RoomEvent.ParticipantDisconnected, left);
    room.on(RoomEvent.TrackMuted, muted);
    room.on(RoomEvent.TrackUnmuted, unmuted);
    room.on(RoomEvent.Reconnecting, reconnecting);
    room.on(RoomEvent.Reconnected, reconnected);
    return () => {
      room.off(RoomEvent.ParticipantConnected, joined);
      room.off(RoomEvent.ParticipantDisconnected, left);
      room.off(RoomEvent.TrackMuted, muted);
      room.off(RoomEvent.TrackUnmuted, unmuted);
      room.off(RoomEvent.Reconnecting, reconnecting);
      room.off(RoomEvent.Reconnected, reconnected);
    };
  }, [room, announce, cue, tr, nameOf]);

  const raisedKey = raisedPeople.map((p) => p.identity).join();
  const lastRaised = useRef<Map<string, string>>(new Map());
  useEffect(() => {
    const now = new Map(raisedPeople.filter((p) => !p.isLocal).map((p) => [p.identity, nameOf(p)] as const));
    for (const [identity, name] of now) {
      if (!lastRaised.current.has(identity)) {
        cue('hand');
        if (prefsRef.current.announceActivity) announce(tr('room.announce.handRaised', { name }));
      }
    }
    // Lowering a hand is a state change too: screen readers must hear it, not only the raise.
    for (const [identity, name] of lastRaised.current) {
      if (
        !now.has(identity) &&
        participants.some((p) => p.identity === identity) &&
        prefsRef.current.announceActivity
      ) {
        announce(tr('room.announce.handLowered', { name }));
      }
    }
    lastRaised.current = now;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on who has a hand up
  }, [raisedKey]);

  const firstStatus = useRef(true);
  useEffect(() => {
    if (firstStatus.current) {
      firstStatus.current = false;
      if (recording.recording) announce(tr('room.announce.recordingOngoing'), true);
      return;
    }
    announce(
      recording.recording ? tr('room.announce.recordingStarted') : tr('room.announce.recordingStopped'),
      true,
    );
  }, [recording.recording, announce, tr]);

  const firstCaption = useRef(true);
  useEffect(() => {
    if (firstCaption.current) {
      firstCaption.current = false;
      return;
    }
    announce(
      captionerRunning ? tr('room.announce.transcriptionStarted') : tr('room.announce.transcriptionStopped'),
      true,
    );
  }, [captionerRunning, announce, tr]);

  const firstSilent = useRef(true);
  useEffect(() => {
    if (firstSilent.current) {
      firstSilent.current = false;
      return;
    }
    announce(aiSilent ? tr('room.announce.aiSilent') : tr('room.announce.aiSpeaking'));
  }, [aiSilent, announce, tr]);

  const openPrivateChat = useCallback((identity: string, name: string) => {
    setDmTarget({ identity, name });
  }, []);

  const sendPrivate = useCallback(
    async (text: string) => {
      const target = dmTargetRef.current;
      if (!target) return;
      const id = `${room.localParticipant.identity}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const at = Date.now();
      await room.localParticipant.publishData(
        new TextEncoder().encode(JSON.stringify({ id, at, text: text.slice(0, 2000) })),
        { reliable: true, topic: PRIVATE_CHAT_TOPIC, destinationIdentities: [target.identity] },
      );
      setDmThreads((current) => ({
        ...current,
        [target.identity]: [
          ...(current[target.identity] ?? []).slice(-199),
          { id, from: room.localParticipant.identity, text, at, mine: true },
        ],
      }));
    },
    [room],
  );

  useEffect(() => {
    const onData = (payload: Uint8Array, from?: Participant, _k?: unknown, topic?: string) => {
      if (topic !== PRIVATE_CHAT_TOPIC || !from) return;
      try {
        const data = JSON.parse(new TextDecoder().decode(payload)) as {
          id?: unknown;
          at?: unknown;
          text?: unknown;
        };
        if (typeof data.text !== 'string' || !data.text.trim()) return;
        const id =
          typeof data.id === 'string' && data.id
            ? data.id
            : `${from.identity}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        const at = typeof data.at === 'number' ? data.at : Date.now();
        setDmThreads((current) => ({
          ...current,
          [from.identity]: [
            ...(current[from.identity] ?? []).slice(-199),
            { id, from: from.identity, text: data.text as string, at, mine: false },
          ],
        }));
        if (dmTargetRef.current?.identity !== from.identity) {
          notify(tr('room.privateChat.incoming', { name: displayName(from, tr('room.aiAssistant')) }));
        }
      } catch {
        /* ignore malformed private messages */
      }
    };
    room.on(RoomEvent.DataReceived, onData);
    return () => {
      room.off(RoomEvent.DataReceived, onData);
    };
  }, [room, notify, tr]);

  const onIncomingChat = useCallback(
    (from: string, text: string) => {
      cue('message');
      if (prefsRef.current.announceChat) announce(tr('room.announce.chatMessage', { name: from, text }));
    },
    [announce, cue, tr],
  );

  const show = useCallback((emoji: Reaction, from: string) => {
    const key = nextKey.current++;
    setReactions((list) => [...list.slice(-9), { key, emoji, from }]);
    setTimeout(() => setReactions((list) => list.filter((r) => r.key !== key)), REACTION_MS);
  }, []);

  useEffect(() => {
    room.registerTextStreamHandler(REACTION_TOPIC, async (reader, sender) => {
      const emoji = parseReaction(await reader.readAll());
      const from = room.remoteParticipants.get(sender.identity);
      const name = from ? nameOf(from) : sender.identity;
      if (!emoji) return;
      show(emoji, name);
      if (prefsRef.current.announceActivity) announce(tr('room.announce.reacted', { name, emoji }));
    });
    return () => room.unregisterTextStreamHandler(REACTION_TOPIC);
  }, [room, show, announce, tr, nameOf]);

  async function react(emoji: Reaction) {
    show(emoji, t('room.you'));
    await localParticipant.sendText(emoji, { topic: REACTION_TOPIC }).catch(() => undefined);
  }

  const setHand = useCallback(
    async (raised: boolean) => {
      announce(raised ? t('room.announce.youRaised') : t('room.announce.youLowered'));
      try {
        await api(`/api/rooms/${encodeURIComponent(props.slug)}/hand`, {
          body: { token: props.token, raised },
        });
      } catch {
        notify(t('room.announce.handFailed'));
      }
    },
    [announce, notify, props.slug, props.token, t],
  );

  const toggleHand = useCallback(() => {
    void setHand(!handUp);
  }, [handUp, setHand]);

  const autoLowering = useRef(false);
  useEffect(() => {
    // Speaking is the signal: once the person actually talks, the raised hand is gone.
    if (!localSpeaking || !handUp || autoLowering.current) return;
    autoLowering.current = true;
    void setHand(false).finally(() => {
      autoLowering.current = false;
    });
  }, [localSpeaking, handUp, setHand]);

  async function copyInvite() {
    await navigator.clipboard
      .writeText(`${window.location.origin}${window.location.pathname}`)
      .catch(() => undefined);
    setCopied(true);
    notify(t('room.announce.linkCopied'));
    setTimeout(() => setCopied(false), 2000);
  }

  const openPanel = useCallback((next: PanelId | null) => {
    setPanel((current) => {
      if (next && !current && document.activeElement instanceof HTMLElement) {
        returnFocus.current = document.activeElement;
      }
      if (!next && current) setTimeout(() => returnFocus.current?.focus(), 0);
      return next;
    });
  }, []);

  const togglePanel = useCallback(
    (next: PanelId) =>
      setPanel((current) => {
        if (current === next) {
          setTimeout(() => returnFocus.current?.focus(), 0);
          return null;
        }
        if (!current && document.activeElement instanceof HTMLElement)
          returnFocus.current = document.activeElement;
        return next;
      }),
    [],
  );

  function toggleFullscreen() {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void document.documentElement.requestFullscreen().catch(() => undefined);
  }

  const summary = useCallback(() => {
    const people = participants.filter((p) => p.attributes?.['impa.mode'] !== 'captions');
    const parts = [
      t('room.summary.people', { count: people.length }),
      localParticipant.isMicrophoneEnabled ? t('room.summary.micOn') : t('room.summary.micOff'),
      localParticipant.isCameraEnabled ? t('room.summary.camOn') : t('room.summary.camOff'),
      recording.recording ? t('room.summary.recording') : '',
      captionerRunning ? t('room.summary.transcribing') : '',
      raised.length > 0 ? t('room.summary.hands', { names: raised.join(', ') }) : '',
    ];
    announce(parts.filter(Boolean).join('. '), true);
  }, [participants, localParticipant, recording.recording, captionerRunning, raised, announce, t]);

  const whoIsSpeaking = useCallback(() => {
    const speaking = room.activeSpeakers.map((p) => (p.isLocal ? t('room.youLower') : nameOf(p)));
    announce(
      speaking.length > 0
        ? t('room.announce.speakingNow', { names: speaking.join(', ') })
        : t('room.announce.nobodySpeaking'),
      true,
    );
  }, [room, announce, t, nameOf]);

  // Meet-style keyboard shortcuts (Ctrl + D / Ctrl + E live on the device buttons).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !shortcutsOpen && panel && !e.defaultPrevented) {
        openPanel(null);
        return;
      }
      if (isTyping(e)) return;
      if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setShortcutsOpen(true);
        return;
      }
      if (!(e.ctrlKey && e.altKey) || e.metaKey || e.shiftKey) return;
      // By physical key: with Ctrl + Alt (AltGr) some layouts change the character typed.
      const action: Record<string, () => void> = {
        KeyC: () => togglePanel('chat'),
        KeyP: () => togglePanel('people'),
        KeyA: () => togglePanel('activities'),
        KeyH: () => void toggleHand(),
        KeyS: whoIsSpeaking,
        KeyR: summary,
      };
      const run = action[e.code];
      if (!run) return;
      e.preventDefault();
      run();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [panel, shortcutsOpen, openPanel, togglePanel, toggleHand, whoIsSpeaking, summary]);

  // Keep the screen awake during the call: phones otherwise lock while people listen.
  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.wakeLock) return;
    let sentinel: WakeLockSentinel | null = null;
    let stopped = false;
    const acquire = () => {
      if (stopped || sentinel || document.visibilityState !== 'visible') return;
      void navigator.wakeLock
        .request('screen')
        .then((lock) => {
          if (stopped) {
            void lock.release().catch(() => undefined);
            return;
          }
          sentinel = lock;
          lock.addEventListener('release', () => {
            sentinel = null;
          });
        })
        .catch(() => undefined);
    };
    acquire();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') acquire();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', onVisibility);
      void sentinel?.release().catch(() => undefined);
    };
  }, []);

  // Push-to-talk: hold Space to open the microphone, release to mute again.
  const pttHeld = useRef(false);
  const pttWasEnabled = useRef(false);
  useEffect(() => {
    if (!audioPrefs.pushToTalk) return;
    const canTalk = () => !micBlocked && policies.audio && localParticipant.permissions?.canPublish !== false;
    const release = () => {
      if (!pttHeld.current) return;
      pttHeld.current = false;
      if (!pttWasEnabled.current) {
        void localParticipant.setMicrophoneEnabled(false).catch(() => undefined);
      }
    };
    const down = (e: KeyboardEvent) => {
      if (!isPushToTalkKey(e) || e.defaultPrevented || pttHeld.current) return;
      const focused = document.activeElement as HTMLElement | null;
      if (focused?.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(focused?.tagName ?? '')) {
        return;
      }
      // A dialog owns the keyboard while it is open (shortcuts, settings, confirmations).
      if (document.querySelector('[role="dialog"]')) return;
      if (!canTalk()) return;
      pttHeld.current = true;
      pttWasEnabled.current = localParticipant.isMicrophoneEnabled;
      e.preventDefault();
      if (!pttWasEnabled.current) {
        void localParticipant.setMicrophoneEnabled(true, audioCaptureOptions(audioPrefs)).catch(() => {
          pttHeld.current = false;
        });
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') release();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', release);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', release);
      release();
    };
  }, [audioPrefs, micBlocked, policies.audio, localParticipant]);

  // Overlay only: whether the meeting is transcribed is the room's autoTranscript policy.
  const captionsControl = {
    available: captionerRunning,
    on: captionerRunning && captionsShown,
    label: captionerRunning
      ? captionsShown
        ? t('room.captions.off')
        : t('room.captions.on')
      : t('room.captions.unavailable'),
    toggle: () => {
      if (captionerRunning) setCaptionsShown(!captionsShown);
    },
    language: effectiveCaptionLanguage,
    languages: translationLanguages.map((language) => ({
      value: language,
      label: TRANSLATION_LANGUAGE_LABEL[language],
    })),
    onLanguage: setCaptionLanguage,
    voiceOptions,
    speakerVoice: effectiveSpeakerVoice,
    onSpeakerVoice: setSpeakerVoice,
  };

  const effectsAvailable = background.supported;

  const more: MoreItem[] = [
    ...(insights.any
      ? [
          {
            id: 'copilot',
            icon: 'auto_awesome' as const,
            label: t('room.panels.copilot'),
            onSelect: () => openPanel('copilot'),
          },
        ]
      : []),
    ...(hasWorkspace
      ? [
          {
            id: 'workspace',
            icon: 'description' as const,
            label: t('room.panels.workspace'),
            onSelect: () => openPanel('workspace'),
          },
        ]
      : []),
    ...(effectsAvailable
      ? [
          {
            id: 'effects',
            icon: 'background_replace' as const,
            label: t('room.device.applyEffects'),
            onSelect: () => openPanel('effects'),
          },
        ]
      : []),
    ...(recording.canRecord
      ? [
          {
            id: 'record',
            icon: 'radio_button_checked' as const,
            label:
              recording.phase === 'starting'
                ? t('room.more.recordingStarting')
                : recording.phase === 'stopping'
                  ? t('room.more.recordingStopping')
                  : recording.phase === 'recording'
                    ? t('room.more.stopRecording')
                    : t('room.more.record'),
            onSelect: () => void recording.toggle(),
            active: recording.phase === 'recording' || recording.phase === 'starting',
            disabled: recording.busy,
          },
        ]
      : []),
    ...(live.view?.canLive || live.live
      ? [
          {
            id: 'live',
            icon: 'sensors' as const,
            label: live.live ? t('live.menuOnAir') : t('live.menu'),
            onSelect: () => openPanel('live'),
            active: live.live !== null,
          },
        ]
      : []),
    ...(showBreakouts
      ? [
          {
            id: 'breakouts',
            icon: 'meeting_room' as const,
            label: t('room.panels.breakouts'),
            onSelect: () => openPanel('breakouts'),
          },
        ]
      : []),
    {
      id: 'hand',
      icon: 'back_hand' as const,
      label: handUp ? t('room.bar.lowerHand') : t('room.bar.raiseHand'),
      onSelect: () => void toggleHand(),
      active: handUp,
    },
    {
      id: 'invite',
      icon: 'link',
      label: t('room.more.copyLink'),
      onSelect: () => void copyInvite(),
      divided: true,
    },
    {
      id: 'a11y',
      icon: 'accessibility_new',
      label: t('room.panels.a11y'),
      onSelect: () => openPanel('a11y'),
    },
    {
      id: 'shortcuts',
      icon: 'keyboard',
      label: t('room.shortcuts.title'),
      onSelect: () => setShortcutsOpen(true),
    },
    { id: 'fullscreen', icon: 'fullscreen', label: t('room.more.fullscreen'), onSelect: toggleFullscreen },
  ];

  const activities: Activity[] = [
    {
      id: 'board',
      icon: 'draw',
      title: t('room.whiteboard.title'),
      description: canDraw ? t('room.activities.boardDraw') : t('room.activities.boardView'),
      status: boardOpen ? t('room.activities.openNow') : undefined,
      dot: board.unseen,
      onSelect: () => {
        setBoardOpen(true);
        openPanel(null);
      },
    },
    {
      id: 'polls',
      icon: 'ballot',
      title: t('room.panels.polls'),
      description: canCreatePoll ? t('room.activities.pollsCreate') : t('room.activities.pollsVote'),
      status: pollCount > 0 ? t('room.activities.pollCount', { count: pollCount }) : undefined,
      dot: unseenPolls,
      onSelect: () => openPanel('polls'),
    },
  ];

  if (studioGuestMode) {
    return (
      <ParticipantVolumeProvider>
        <StudioGuest
          slug={props.slug}
          token={props.token}
          roomName={props.roomName}
          productName={props.productName}
          canChat={canChat}
          canImages={canChat && policies.chatImages}
          history={policies.history}
          readOnlyNote={
            localTier === 'audience'
              ? t('room.chat.readOnly')
              : policies.chat === 'off'
                ? t('room.chat.disabled')
                : t('room.chat.noPermission')
          }
          audioAllowed={policies.audio && !micBlocked}
          videoAllowed={policies.video}
          screenAllowed={policies.screen}
          onError={notify}
          onLeave={() => void room.disconnect()}
        />
      </ParticipantVolumeProvider>
    );
  }

  return (
    <ParticipantVolumeProvider>
      <div
        className={[
          'meet theme-dark',
          prefs.largeCaptions ? 'big-captions' : '',
          studioMode ? 'studio-shell' : '',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <a className="skip-link" href="#meet-controls">
          {t('room.stage.skipToControls')}
        </a>
        <LiveRegions polite={polite} urgent={urgent} />
        {studioMode && <IntercomControl floating slug={props.slug} token={props.token} onError={notify} />}
        {studioMode && (
          <StudioTopBar
            roomName={props.roomName}
            saveState={studio.saveState}
            onRetrySave={studio.retrySave}
            deskMode={studio.deskMode}
            onDeskMode={studio.setDeskMode}
            autoCut={studio.autoCut}
            onAutoCut={studio.setAutoCut}
            vertical={studio.vertical}
            onVertical={studio.setVertical}
            verticalDisabled={recording.recording || live.live !== null}
            recording={{
              canRecord: recording.canRecord,
              active: recording.recording,
              phase: recording.phase,
              busy: recording.busy,
              toggle: recording.toggle,
            }}
            live={{
              active: live.live !== null,
              canLive: !!live.view?.canLive || live.live !== null,
              onOpen: () => setPanel('live'),
            }}
            onSettings={() => setPanel('settings')}
            onLeave={() => void room.disconnect()}
          />
        )}
        <div className={studioMode ? 'meet-body studio-body' : 'meet-body'}>
          <main
            className={studioMode ? 'meet-main studio-main-area' : 'meet-main'}
            aria-label={t('room.stage.participants')}
          >
            {!studioMode && (
              <MobileTopBar
                roomName={props.roomName}
                breakout={props.breakout}
                people={participants.length}
                unreadChat={unreadChat}
                activitiesDot={board.unseen || unseenPolls}
                canManage={canManage || isModerator}
                onPanel={openPanel}
              />
            )}
            {props.studio ? (
              <StudioMain
                producer={isModerator}
                control={studio}
                onAir={live.live !== null}
                onError={notify}
              />
            ) : (
              <MeetStage />
            )}
            {boardOpen && (
              <div className="meet-board">
                <WhiteboardPanel board={board} readOnly={!canDraw} onClose={() => setBoardOpen(false)} />
              </div>
            )}
            <div className={props.studio ? 'meet-chips studio' : 'meet-chips'}>
              {live.live && (
                <span className="chip-rec">
                  <span className="rec-dot" aria-hidden /> {t('live.chip')}
                </span>
              )}
              {recording.recording && recording.phase !== 'idle' ? (
                <span className="chip-rec">
                  <span className="rec-dot" aria-hidden /> {t('room.stage.recording')}
                </span>
              ) : recording.recording ? (
                <span className="chip-soft">{t('room.stage.recordingFinishing')}</span>
              ) : (
                recording.phase === 'starting' && (
                  <span className="chip-soft" role="status">
                    <span className="rec-dot" aria-hidden /> {t('room.stage.recordingStarting')}
                  </span>
                )
              )}
              {captionerRunning && <span className="chip-soft">{t('room.stage.transcribing')}</span>}
              {localTier !== 'member' && (
                <span className={`chip-soft tier-chip tier-${localTier}`}>{t(TIER_LABEL[localTier])}</span>
              )}
              {voice === 'listening' && (
                <span className="chip-soft" title={t('voice.enableHelp')}>
                  <Icon name="record_voice_over" size={16} /> {t('voice.chip', { name: prefs.wakeWord })}
                </span>
              )}
              {aiSilent && (
                <span className="chip-soft" title={t('room.stage.aiSilentTip')}>
                  <Icon name="smart_toy" size={16} />{' '}
                  {t('room.status.aiSilentNamed', { name: silentAgents.join(', ') })}
                </span>
              )}
              {raised.length > 0 && (
                <span className="chip-soft">
                  <Icon name="back_hand" size={16} /> {raised.join(', ')}
                </span>
              )}
            </div>
            {captionsShown && <CaptionsOverlay captions={captions} />}
            {!studioMode && (
              <div className="reactions" aria-hidden>
                {reactions.map((r) => (
                  <span key={r.key} className="reaction">
                    <span className="reaction-emoji">{r.emoji}</span>
                    <small>{r.from}</small>
                  </span>
                ))}
              </div>
            )}
          </main>

          <SidePanel
            panel={panel}
            onPanel={studioMode ? (next) => setPanel(next) : openPanel}
            theme={studioMode ? 'dark' : surface}
            studio={studioMode}
          >
            <ChatView
              slug={props.slug}
              token={props.token}
              visible={panel === 'chat'}
              onCount={setChatCount}
              onIncoming={onIncomingChat}
              canSend={canChat}
              canImages={canChat && policies.chatImages}
              canModerate={canManage || isModerator}
              history={policies.history}
              readOnlyNote={
                localTier === 'audience'
                  ? t('room.chat.readOnly')
                  : policies.chat === 'off'
                    ? t('room.chat.disabled')
                    : t('room.chat.noPermission')
              }
            />
            {panel === 'questions' && qaEnabled && (
              <QuestionsView slug={props.slug} token={props.token} canAsk={canAskNow} />
            )}
            {panel === 'info' && (
              <InfoView
                roomName={props.roomName}
                breakout={props.breakout}
                copied={copied}
                onCopy={() => void copyInvite()}
              />
            )}
            {panel === 'people' && (
              <div className="meet-panel-body">
                <button className="btn tonal" onClick={() => void copyInvite()}>
                  <Icon name="link" size={20} />
                  {t('room.stage.copyInviteLink')}
                </button>
                {isModerator ? (
                  <ModerationView
                    slug={props.slug}
                    token={props.token}
                    onPrivateChat={openPrivateChat}
                    fallback={<PeopleList onPrivateChat={openPrivateChat} />}
                  />
                ) : (
                  <PeopleList onPrivateChat={openPrivateChat} />
                )}
              </div>
            )}
            {panel === 'activities' && <ActivitiesView items={activities} />}
            {panel === 'polls' && (
              <div className="meet-panel-body">
                <PollsView
                  polls={polls}
                  myName={localParticipant.name || t('room.participant')}
                  canCreate={canCreatePoll}
                />
              </div>
            )}
            {panel === 'breakouts' && (
              <div className="meet-panel-body">
                <BreakoutsView
                  slug={props.slug}
                  current={props.breakout}
                  breakouts={breakouts}
                  participants={participants}
                  onSwitch={props.onSwitchRoom}
                />
              </div>
            )}
            {panel === 'effects' && (
              <div className="meet-panel-body">
                <BackgroundPanel background={background} />
              </div>
            )}
            {panel === 'host' && (canManage || isModerator) && (
              <div className="meet-panel-body">
                {canManage ? (
                  <RoomSettingsEditor
                    slug={props.slug}
                    showAgent
                    studio={props.studio === true}
                    onChanged={applyPolicies}
                  />
                ) : (
                  <MeetingControls
                    slug={props.slug}
                    token={props.token}
                    studio={props.studio === true}
                    onChanged={applyPolicies}
                  />
                )}
              </div>
            )}
            {panel === 'copilot' && <CopilotView insights={insights} />}
            {panel === 'workspace' && <WorkspaceView snapshot={workspace} />}
            {panel === 'studio' && props.studio && isModerator && (
              <StudioPanel control={studio} slug={props.slug} token={props.token} />
            )}
            {panel === 'audio' && props.studio && isModerator && (
              <StudioMixer
                control={studio}
                audioAllowed={policies.audio && !micBlocked}
                slug={props.slug}
                token={props.token}
                onError={notify}
              />
            )}
            {panel === 'settings' && props.studio && isModerator && (
              <StudioSettings roomName={props.roomName} slug={props.slug} token={props.token} />
            )}
            {panel === 'director' && props.studio && isModerator && <StudioDirector control={studio} />}
            {panel === 'live' && (
              <LivePanel
                control={live}
                roomName={props.roomName}
                studio={props.studio === true}
                isAdmin={canManage}
              />
            )}
            {panel === 'a11y' && (
              <A11yView
                prefs={prefs}
                onChange={updatePrefs}
                onShortcuts={() => setShortcutsOpen(true)}
                voiceStatus={voice}
              />
            )}
          </SidePanel>
        </div>

        {studioMode ? (
          <StudioBottomBar
            panel={panel}
            onPanel={(next) => setPanel(next)}
            people={participants.length}
            lobbyWaiting={lobbyWaiting}
            unreadChat={unreadChat}
            audioAllowed={policies.audio && !micBlocked}
            videoAllowed={policies.video}
            screenAllowed={policies.screen}
            onInvite={() => void copyInvite()}
            onLeave={() => void room.disconnect()}
            onError={notify}
            onEffects={effectsAvailable ? () => setPanel('effects') : undefined}
            names={studio.preview.names}
            onNames={() => studio.changePreview((s) => ({ ...s, names: !s.names }))}
          />
        ) : (
          <MeetBar
            roomName={props.roomName}
            breakout={props.breakout}
            panel={panel}
            onPanel={togglePanel}
            people={participants.length}
            unreadChat={unreadChat}
            qaEnabled={qaEnabled}
            activitiesDot={board.unseen || unseenPolls}
            captions={captionsControl}
            handUp={handUp}
            onHand={() => void toggleHand()}
            onReact={(emoji) => void react(emoji)}
            more={more}
            onEffects={effectsAvailable ? () => openPanel('effects') : undefined}
            onError={notify}
            audioAllowed={policies.audio && !micBlocked}
            videoAllowed={policies.video}
            screenAllowed={policies.screen}
            canManage={canManage || isModerator}
            producer={props.studio === true && isModerator}
            lobbyWaiting={lobbyWaiting}
            onLeave={() => void room.disconnect()}
          />
        )}

        {dmTarget && (
          <PrivateChat
            name={dmTarget.name}
            messages={dmThreads[dmTarget.identity] ?? []}
            onSend={sendPrivate}
            onClose={() => setDmTarget(null)}
          />
        )}
        {toast && (
          <div className="meet-toast" aria-hidden>
            {toast}
          </div>
        )}
        <MicPrompt wantsAudio={props.wantsAudio} onError={notify} hidden={panel !== null} />
        {shortcutsOpen && <ShortcutsDialog theme={surface} onClose={() => setShortcutsOpen(false)} />}
        <StartAudio label={t('room.stage.startAudio')} className="meet-start-audio" />
        <ConnectionStateToast />
        <RoomAudioRenderer />
      </div>
    </ParticipantVolumeProvider>
  );
}
