'use client';

import { useLocalParticipant } from '@livekit/components-react';
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { useT } from '@/i18n/client';
import type { MessageKey } from '@/i18n/keys';
import type { ParticipantTier } from '@/lib/audience';
import { ApiError, api } from './api';
import { Avatar } from './meet/Avatar';
import { PersonVolumeControl } from './meet/ParticipantVolume';
import { displayName } from './meet/MeetTile';
import { Icon } from './ui/Icon';

const TIER_LABEL: Record<ParticipantTier, MessageKey> = {
  audience: 'room.tier.audience',
  member: 'room.tier.member',
  speaker: 'room.tier.speaker',
  moderator: 'room.tier.moderator',
};

interface Participant {
  identity: string;
  name: string;
  role: string;
  tier: ParticipantTier;
  isAgent: boolean;
  handRaised: boolean;
  audioMuted: boolean;
  videoMuted: boolean;
  micBlocked: boolean;
  sharingScreen: boolean;
}

interface LobbyRequest {
  id: string;
  displayName: string;
  userId: string | null;
}

interface State {
  canModerate: boolean;
  /** Owner, admin or manager: may also promote and demote, and remove moderators. */
  organizer: boolean;
  participants: Participant[];
  lobby: LobbyRequest[];
}

/**
 * The moderator's view of the people panel; anyone the server does not let moderate sees
 * `fallback`. `token` is this person's meeting token: it is how a moderator promoted during the
 * meeting without an account proves who they are (the permission ends when they leave).
 */
export function ModerationView({
  slug,
  token,
  fallback,
  onPrivateChat,
}: {
  slug: string;
  token: string;
  fallback: ReactNode;
  /** Opens a private conversation with someone in the meeting. */
  onPrivateChat?: (identity: string, name: string) => void;
}) {
  const t = useT();
  const { localParticipant } = useLocalParticipant();
  const base = `/api/rooms/${encodeURIComponent(slug)}`;
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState('');
  const headers = useMemo(() => ({ 'x-room-token': token }), [token]);

  const refresh = useCallback(async () => {
    try {
      setState(await api<State>(`${base}/moderation`, { headers }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('room.moderation.loadFailed'));
    }
  }, [base, t, headers]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(refresh, 3000);
    return () => clearInterval(timer);
  }, [refresh]);

  async function act(action: string, identity?: string) {
    setError('');
    try {
      await api(`${base}/moderation`, { body: { action, identity }, headers });
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('room.moderation.actionFailed'));
    }
  }

  async function decide(id: string, approve: boolean) {
    setError('');
    try {
      await api(`${base}/lobby`, { body: { id, approve }, headers });
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('room.moderation.actionFailed'));
    }
  }

  if (state && !state.canModerate) return fallback;

  return (
    <>
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      {!state && <p className="muted">{t('room.moderation.loading')}</p>}
      {state?.canModerate && (
        <>
          {state.lobby.length > 0 && (
            <section className="people-section">
              <h4>{t('room.moderation.asking', { count: state.lobby.length })}</h4>
              {state.lobby.map((r) => (
                <div key={r.id} className="person-row">
                  <Avatar name={r.displayName} />
                  <span className="person-name">
                    {r.displayName}
                    {!r.userId && <small>{t('room.guestLower')}</small>}
                  </span>
                  <span className="person-actions">
                    <button className="btn small" onClick={() => decide(r.id, true)}>
                      {t('room.moderation.admit')}
                    </button>
                    <button className="btn text small" onClick={() => decide(r.id, false)}>
                      {t('room.moderation.deny')}
                    </button>
                  </span>
                </div>
              ))}
            </section>
          )}
          <section className="people-section">
            <div className="people-section-head">
              <h4>{t('room.people.inMeeting', { count: state.participants.length })}</h4>
              <button className="btn text small" onClick={() => act('mute_all')}>
                <Icon name="mic_off" size={18} />
                {t('room.moderation.muteAll')}
              </button>
              {state.participants.some((p) => p.sharingScreen) && (
                <button className="btn text small" onClick={() => act('stop_screen_all')}>
                  <Icon name="cancel_presentation" size={18} />
                  {t('room.moderation.stopAllScreens')}
                </button>
              )}
              {state.organizer && (
                <button
                  className="btn danger small"
                  onClick={() => window.confirm(t('room.moderation.closeConfirm')) && act('close_room')}
                >
                  <Icon name="call_end" size={18} />
                  {t('room.moderation.closeAll')}
                </button>
              )}
            </div>
            <p className="muted small-print">{t('room.volume.hint')}</p>
            {[...state.participants]
              .sort((a, b) => Number(b.handRaised) - Number(a.handRaised))
              .map((raw) => ({ ...raw, name: displayName(raw, t('room.aiAssistant')) }))
              .map((p) => (
                <div key={p.identity} className="person-row">
                  <Avatar name={p.name} agent={p.isAgent} />
                  <span className="person-name">
                    {p.name}
                    <small>{p.isAgent ? t('room.aiAssistant') : t(TIER_LABEL[p.tier])}</small>
                  </span>
                  <span className="person-actions">
                    {p.identity !== localParticipant.identity && (
                      <PersonVolumeControl identity={p.identity} name={p.name} />
                    )}
                    {p.identity !== localParticipant.identity && !p.isAgent && onPrivateChat && (
                      <button
                        className="icon-btn"
                        title={t('room.privateChat.open')}
                        aria-label={t('room.privateChat.openWith', { name: p.name })}
                        onClick={() => onPrivateChat(p.identity, p.name)}
                      >
                        <Icon name="chat" size={20} />
                      </button>
                    )}
                    {p.handRaised && <Icon name="back_hand" size={20} className="person-hand" />}
                    {p.sharingScreen && (
                      <button
                        className="icon-btn"
                        title={t('room.moderation.stopScreen')}
                        aria-label={t('room.moderation.stopScreenName', { name: p.name })}
                        onClick={() => act('stop_screen', p.identity)}
                      >
                        <Icon name="cancel_presentation" size={20} />
                      </button>
                    )}
                    {p.audioMuted ? (
                      <span className="icon-btn ghost" title={t('room.status.micOff')}>
                        <Icon name="mic_off" size={20} />
                      </span>
                    ) : (
                      <button
                        className="icon-btn"
                        title={t('room.device.micOff')}
                        aria-label={t('room.moderation.muteName', { name: p.name })}
                        onClick={() => act('mute', p.identity)}
                      >
                        <Icon name="mic" size={20} />
                      </button>
                    )}
                    {!p.isAgent &&
                      p.identity !== localParticipant.identity &&
                      (p.micBlocked ? (
                        <button
                          className="icon-btn"
                          title={t('room.moderation.unlockMic')}
                          aria-label={t('room.moderation.unlockMicName', { name: p.name })}
                          onClick={() => act('unblock_mic', p.identity)}
                        >
                          <Icon name="lock" size={20} />
                        </button>
                      ) : (
                        <button
                          className="icon-btn"
                          title={t('room.moderation.lockMic')}
                          aria-label={t('room.moderation.lockMicName', { name: p.name })}
                          onClick={() => act('block_mic', p.identity)}
                        >
                          <Icon name="block" size={20} />
                        </button>
                      ))}
                    {!p.isAgent &&
                      (p.videoMuted ? (
                        <span className="icon-btn ghost" title={t('room.status.camOff')}>
                          <Icon name="videocam_off" size={20} />
                        </span>
                      ) : (
                        <button
                          className="icon-btn"
                          title={t('room.moderation.stopVideo')}
                          aria-label={t('room.moderation.stopVideoName', { name: p.name })}
                          onClick={() => act('stop_video', p.identity)}
                        >
                          <Icon name="videocam" size={20} />
                        </button>
                      ))}
                    {!p.isAgent &&
                      p.identity !== localParticipant.identity &&
                      p.tier !== 'moderator' &&
                      p.tier === 'speaker' && (
                        <button
                          className="icon-btn"
                          title={t('room.moderation.demoteSpeaker')}
                          aria-label={t('room.moderation.demoteSpeakerName', { name: p.name })}
                          onClick={() => act('demote_speaker', p.identity)}
                        >
                          <Icon name="person" size={20} />
                        </button>
                      )}
                    {!p.isAgent &&
                      p.identity !== localParticipant.identity &&
                      p.tier !== 'moderator' &&
                      p.tier !== 'speaker' && (
                        <button
                          className="icon-btn"
                          title={t('room.moderation.promoteSpeaker')}
                          aria-label={t('room.moderation.promoteSpeakerName', { name: p.name })}
                          onClick={() => act('promote_speaker', p.identity)}
                        >
                          <Icon name="record_voice_over" size={20} />
                        </button>
                      )}
                    {!p.isAgent &&
                      state.organizer &&
                      p.identity !== localParticipant.identity &&
                      (p.role === 'moderator' ? (
                        <button
                          className="icon-btn"
                          title={t('room.moderation.demote')}
                          aria-label={t('room.moderation.demoteName', { name: p.name })}
                          onClick={() => act('demote', p.identity)}
                        >
                          <Icon name="remove_moderator" size={20} />
                        </button>
                      ) : (
                        <button
                          className="icon-btn"
                          title={t('room.moderation.promote')}
                          aria-label={t('room.moderation.promoteName', { name: p.name })}
                          onClick={() => act('promote', p.identity)}
                        >
                          <Icon name="shield_person" size={20} />
                        </button>
                      ))}
                    {p.identity !== localParticipant.identity &&
                      (state.organizer || p.role !== 'moderator') && (
                        <button
                          className="icon-btn danger"
                          title={t('room.moderation.remove')}
                          aria-label={t('room.moderation.removeName', { name: p.name })}
                          onClick={() =>
                            window.confirm(t('room.moderation.removeConfirm', { name: p.name })) &&
                            act('remove', p.identity)
                          }
                        >
                          <Icon name="person_remove" size={20} />
                        </button>
                      )}
                  </span>
                </div>
              ))}
          </section>
        </>
      )}
    </>
  );
}
