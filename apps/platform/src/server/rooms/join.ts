import {
  baseTier,
  canAsk,
  canChat,
  canPublish,
  type ChatPolicy,
  type ParticipantTier,
  type PublishPolicy,
  type QaPolicy,
} from '@/lib/audience';
import type { RoomTranslation } from '@/lib/translation';
import { translatedAudio } from '@/lib/translation';
import { TrackSource } from 'livekit-server-sdk';
import { agentDispatchMetadata, roomAgents } from '../agents/service';
import type { Config } from '../config';
import type { Sql } from '../db';
import { type ParticipantRole, issueJoinToken, livekitRoomName } from '../livekit';
import { lk } from '../livekit-client';
import { micBlocked } from './mic-blocks';
import { historyEnabled, startRoomSession } from './sessions';
import { capParticipants, tenantLimits } from '../plans';
import { roomStateOf } from '../room-state';
import type { CollabPolicy, Room } from './service';
import { listTranslationVoices } from '../translation/voices';

export interface JoinGrant {
  serverUrl: string;
  token: string;
  role: ParticipantRole;
  /** audience, member, speaker or moderator; the UI shows this and the server enforces it. */
  tier: ParticipantTier;
  /** What the room decided for this tier (the LiveKit token carries the real grants). */
  canPublish: boolean;
  /** A moderator locked this microphone until another moderator releases it. */
  micBlocked: boolean;
  canChat: boolean;
  /** May send questions to the production (answered over HTTP, not the data channel). */
  canAsk: boolean;
  /** The room has a questions panel at all. */
  qaEnabled: boolean;
  roomName: string;
  policies: RoomPolicies;
  /** The room's live translation: engine and the languages viewers may choose. */
  translation: RoomTranslation;
  /** A live-show studio (stage, backstage, producer) rather than a meeting. */
  studio: boolean;
}

/** Who may draw, create polls, chat and publish; sent at join and again whenever it changes. */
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
  /** The meeting's public chat and speech are being kept in the history. */
  history: boolean;
}

export const POLICY_TOPIC = 'impa.policy';
/** Settings the voice agents in the room apply live (`{"thinkingSound": false, "agentActions": true}`). */
export const AGENT_SETTINGS_TOPIC = 'impa.agent';

export function roomPolicies(
  room: Pick<
    Room,
    | 'boardPolicy'
    | 'pollsPolicy'
    | 'chatPolicy'
    | 'publishPolicy'
    | 'qaPolicy'
    | 'allowAudio'
    | 'allowVideo'
    | 'allowScreen'
    | 'chatImages'
    | 'autoHistory'
    | 'requiredHistory'
  >,
): RoomPolicies {
  return {
    board: room.boardPolicy,
    polls: room.pollsPolicy,
    chat: room.chatPolicy,
    publish: room.publishPolicy,
    qa: room.qaPolicy,
    audio: room.allowAudio,
    video: room.allowVideo,
    screen: room.allowScreen,
    chatImages: room.chatImages,
    history: historyEnabled(room),
  };
}

/** What the room allows this tier to do. The token grants follow exactly this. */
export function tierCapabilities(
  room: Pick<Room, 'chatPolicy' | 'publishPolicy' | 'qaPolicy'>,
  tier: ParticipantTier,
): { canPublish: boolean; canChat: boolean; canAsk: boolean } {
  return {
    canPublish: canPublish(tier, room.publishPolicy),
    canChat: canChat(tier, room.chatPolicy),
    canAsk: canAsk(tier, room.qaPolicy),
  };
}

/** The exact media sources this tier may publish, after the room's global switches. */
export function publishSourcesFor(
  room: Pick<Room, 'publishPolicy' | 'allowAudio' | 'allowVideo' | 'allowScreen'>,
  tier: ParticipantTier,
): TrackSource[] {
  if (!canPublish(tier, room.publishPolicy)) return [];
  return [
    ...(room.allowAudio ? [TrackSource.MICROPHONE] : []),
    ...(room.allowVideo ? [TrackSource.CAMERA] : []),
    ...(room.allowScreen ? [TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO] : []),
  ];
}

/** Token for one participant, honouring the room's and the plan's limits. */
export async function grantJoin(
  sql: Sql,
  cfg: Pick<Config, 'livekitApiKey' | 'livekitApiSecret' | 'livekitUrl' | 'agentName'>,
  room: Room,
  who: {
    identity: string;
    displayName: string;
    role: ParticipantRole;
    tier?: ParticipantTier;
    orgRole?: string;
  },
): Promise<JoinGrant> {
  const limits = await tenantLimits(sql, room.tenantId);
  // The first person to join opens the meeting; the ones after it join the same session.
  await startRoomSession(sql, room, { identity: who.identity, name: who.displayName });
  const withAgent = room.agentEnabled && limits.agents;
  const agents = withAgent ? await roomAgents(sql, room) : [];
  const tier = who.tier ?? baseTier(who.role);
  const capabilities = tierCapabilities(room, tier);
  const blocked = await micBlocked(sql, room.id, who.identity);
  const sources = publishSourcesFor(room, tier).filter(
    (source) => !blocked || source !== TrackSource.MICROPHONE,
  );
  const canPublishNow = capabilities.canPublish && sources.length > 0;
  const voices =
    translatedAudio(room.translationMode) && room.translationEngine === 'fish'
      ? await listTranslationVoices(sql, room.tenantId)
      : [];
  const roomMetadata = JSON.stringify(await roomStateOf(sql, room));
  const maxParticipants = capParticipants(room.maxParticipants, limits.maxParticipants);
  const dispatches = agents.map((a) => agentDispatchMetadata(room.tenantId, a, room));
  const token = await issueJoinToken({
    apiKey: cfg.livekitApiKey,
    apiSecret: cfg.livekitApiSecret,
    tenantId: room.tenantId,
    roomSlug: room.slug,
    identity: who.identity,
    displayName: who.displayName,
    role: who.role,
    tier,
    canPublish: canPublishNow,
    publishSources: sources,
    canPublishData: capabilities.canChat,
    micBlocked: blocked,
    orgRole: who.orgRole,
    owner: room.ownerId !== null && who.identity.startsWith(`u-${room.ownerId}-`),
    agentName: agents.length > 0 ? cfg.agentName : undefined,
    agentMetadata: dispatches,
    maxParticipants,
    // The room opens knowing its stage (a studio) and whether it is recorded or live.
    roomMetadata,
  });
  // The token's agents only count when this join creates the room. The captions worker dispatched
  // right after it, and the studio sync below, would create it first, so the server opens it with
  // the agents here.
  if (dispatches.length > 0) {
    try {
      await lk().openRoom?.(livekitRoomName(room.tenantId, room.slug), {
        metadata: roomMetadata,
        maxParticipants: maxParticipants ?? undefined,
        agents: dispatches.map((metadata) => ({ agentName: cfg.agentName, metadata })),
      });
    } catch (err) {
      // Must not block the join, but the assistant may be missing from the meeting.
      console.warn('could not open the room with its agents', err instanceof Error ? err.message : err);
    }
  }
  // Metadata on a join token only applies when that join creates the room. Another participant
  // can create it first with an older token, so a studio opens (or re-syncs) the room with the
  // saved stage before this join can connect.
  if (room.studio) {
    try {
      await lk().syncRoomMetadata?.(
        livekitRoomName(room.tenantId, room.slug),
        roomMetadata,
        maxParticipants ?? undefined,
      );
    } catch {
      // Metadata follows on the next save; a sync failure must not block the join.
    }
  }
  return {
    serverUrl: cfg.livekitUrl,
    token,
    role: who.role,
    tier,
    ...capabilities,
    canPublish: canPublishNow,
    micBlocked: blocked,
    qaEnabled: room.qaPolicy !== 'off',
    roomName: room.name,
    policies: roomPolicies(room),
    translation: {
      mode: room.translationMode,
      engine: room.translationEngine,
      languages: room.translationLanguages,
      voices,
    },
    studio: room.studio === true,
  };
}
