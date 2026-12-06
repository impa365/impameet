'use client';

import {
  VideoTrack,
  isTrackReference,
  useEnsureTrackRef,
  useIsMuted,
  useIsSpeaking,
  useParticipantAttributes,
} from '@livekit/components-react';
import { LocalParticipant, Track } from 'livekit-client';
import { useT } from '@/i18n/client';
import { displayName } from '@/lib/a11y';
import { volumePercent } from '@/lib/participant-volume';
import { Icon } from '../ui/Icon';
import { avatarColor, initial } from './Avatar';
import { useParticipantVolumeOptional } from './ParticipantVolume';

export const HAND_ATTRIBUTE = 'hand';
export const AGENT_MUTED_ATTRIBUTE = 'impa.muted';
export const MIC_BLOCKED_ATTRIBUTE = 'impa.mic_blocked';
export const AGENT_HEALTH_ATTRIBUTE = 'impa.health';
export const AGENT_SKIP_ATTRIBUTE = 'impa.skip';
export const AGENT_ERR_ATTRIBUTE = 'impa.err';

export { displayName };

function agentChipLabel(
  t: ReturnType<typeof useT>,
  attributes: Record<string, string> | undefined,
  silent: boolean,
): string {
  const health = attributes?.[AGENT_HEALTH_ATTRIBUTE];
  const skip = attributes?.[AGENT_SKIP_ATTRIBUTE];
  const err = attributes?.[AGENT_ERR_ATTRIBUTE];
  if (health === 'error' || err) {
    if (err === 'stt') return t('room.status.aiErrStt');
    if (err === 'llm') return t('room.status.aiErrLlm');
    if (err === 'tts') return t('room.status.aiErrTts');
    return t('room.status.aiError');
  }
  if (silent || health === 'silent' || skip) {
    if (skip === 'not_addressed') return t('room.status.aiWaitName');
    if (skip === 'peers') return t('room.status.aiWaitPeers');
    if (skip === 'muted' || silent) return t('room.status.aiSilent');
    return t('room.status.aiSilent');
  }
  return t('room.status.ai');
}

/** One person (or one shared screen) on the stage, drawn the way Meet draws it. */
export function MeetTile() {
  const t = useT();
  const trackRef = useEnsureTrackRef();
  const participant = trackRef.participant;
  const screen = trackRef.source === Track.Source.ScreenShare;
  const speaking = useIsSpeaking(participant);
  const micMuted = useIsMuted({ participant, source: Track.Source.Microphone });
  const { attributes } = useParticipantAttributes({ participant });
  const name = displayName(participant, t('room.aiAssistant'));
  const localCamera = !screen && participant.isLocal;
  const facing =
    localCamera && isTrackReference(trackRef)
      ? trackRef.publication.track?.mediaStreamTrack.getSettings().facingMode
      : undefined;
  const mirrorClass = localCamera ? (facing === 'environment' ? 'meet-unmirror' : 'meet-mirror') : undefined;
  const label = participant.isLocal ? t('room.nameYou', { name }) : name;
  const agent = participant.isAgent;
  const agentSilent = agent && attributes?.[AGENT_MUTED_ATTRIBUTE] === 'true';
  const agentChip = agent ? agentChipLabel(t, attributes, !!agentSilent) : '';
  const hand = Boolean(attributes?.[HAND_ATTRIBUTE]);
  const volumes = useParticipantVolumeOptional();
  const localVolume = !participant.isLocal && volumes ? volumes.get(participant.identity) : 1;
  const volumePct = volumePercent(localVolume);

  if (screen && participant instanceof LocalParticipant) {
    return (
      <div className="tile-presenting">
        <Icon name="present_to_all" size={40} />
        <strong>{t('room.tile.presenting')}</strong>
        <button
          className="btn tonal small"
          onClick={() => void participant.setScreenShareEnabled(false).catch(() => undefined)}
        >
          {t('room.bar.stopPresenting')}
        </button>
      </div>
    );
  }

  const spoken = screen
    ? t('room.tile.presentationOf', { name })
    : [
        label,
        agent ? agentChip : '',
        agent ? (attributes?.['impa.about'] ?? '') : '',
        micMuted ? t('room.tile.micOff') : t('room.tile.micOn'),
        speaking && !micMuted ? t('room.tile.speaking') : '',
        hand ? t('room.tile.hand') : '',
        !participant.isLocal && volumePct !== 100 ? t('room.tile.volume', { n: volumePct }) : '',
      ]
        .filter(Boolean)
        .join(', ');

  return (
    <>
      <span className="sr-only">{spoken}</span>
      {isTrackReference(trackRef) && <VideoTrack trackRef={trackRef} className={mirrorClass} aria-hidden />}
      <div className="lk-participant-placeholder tile-avatar-wrap">
        <span
          className={agent ? 'tile-avatar agent' : 'tile-avatar'}
          style={agent ? undefined : { background: avatarColor(name) }}
          data-speaking={speaking && !micMuted ? '' : undefined}
        >
          {agent ? <Icon name="smart_toy" size={44} /> : initial(name)}
        </span>
      </div>
      {!screen && (
        <span className="tile-status">
          {micMuted ? (
            <span className="tile-badge" title={t('room.status.micOff')}>
              <Icon name="mic_off" size={18} />
            </span>
          ) : speaking ? (
            <span className="tile-badge speaking" title={t('room.status.speaking')}>
              <Icon name="graphic_eq" size={18} />
            </span>
          ) : null}
        </span>
      )}
      <span className="tile-name">
        {hand && <Icon name="back_hand" size={16} className="tile-hand" />}
        {screen && <Icon name="present_to_all" size={16} />}
        {screen ? t('room.tile.presentationOf', { name }) : label}
        {agent && <span className="tile-chip">{agentChip}</span>}
        {!participant.isLocal && volumePct !== 100 && (
          <span className="tile-chip" title={t('room.volume.tileTip', { n: volumePct })}>
            {volumePct}%
          </span>
        )}
      </span>
    </>
  );
}
