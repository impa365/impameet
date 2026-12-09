import { AccessToken, RoomAgentDispatch, RoomConfiguration, TrackSource } from 'livekit-server-sdk';
import { baseTier, type ParticipantTier } from '@/lib/audience';

export type ParticipantRole = 'moderator' | 'participant' | 'guest';

export const JOIN_TOKEN_TTL_SECONDS = 2 * 60 * 60;
export const INTERCOM_TOKEN_TTL_SECONDS = 60 * 60;

/** The backchannel lives in its own room, so Egress never hears it. */
export function intercomRoomName(tenantId: string, roomSlug: string): string {
  return `${livekitRoomName(tenantId, roomSlug)}.intercom`;
}

/**
 * Tenants share one LiveKit server; the tenant id prefix keeps their rooms apart. Breakout
 * rooms add `~<n>` (a character room slugs never contain).
 */
export function livekitRoomName(tenantId: string, roomSlug: string, breakout = 0): string {
  return breakout > 0 ? `${tenantId}.${roomSlug}~${breakout}` : `${tenantId}.${roomSlug}`;
}

export interface IntercomTokenRequest {
  apiKey: string;
  apiSecret: string;
  tenantId: string;
  roomSlug: string;
  identity: string;
  displayName: string;
}

/** Microphone-only token for the intercom room; no camera, screen, chat or metadata. */
export async function issueIntercomToken(req: IntercomTokenRequest): Promise<string> {
  const token = new AccessToken(req.apiKey, req.apiSecret, {
    identity: req.identity,
    name: req.displayName,
    ttl: INTERCOM_TOKEN_TTL_SECONDS,
    attributes: { role: 'participant', tier: 'member' },
  });
  token.addGrant({
    roomJoin: true,
    room: intercomRoomName(req.tenantId, req.roomSlug),
    canPublish: true,
    canSubscribe: true,
    canPublishData: false,
    canPublishSources: [TrackSource.MICROPHONE],
    canUpdateOwnMetadata: false,
  });
  token.roomConfig = new RoomConfiguration({
    maxParticipants: 50,
    metadata: '',
    agents: [],
  });
  return token.toJwt();
}

export interface JoinTokenRequest {
  apiKey: string;
  apiSecret: string;
  tenantId: string;
  roomSlug: string;
  identity: string;
  displayName: string;
  role: ParticipantRole;
  /** audience, member, speaker or moderator; defaults from the role when omitted. */
  tier?: ParticipantTier;
  /** May publish audio/video/screen (the room's policy decides; default true for old callers). */
  canPublish?: boolean;
  /** Exact sources this participant may publish; omitted means every source. */
  publishSources?: TrackSource[];
  /** May send chat/reactions through LiveKit data (the room's chat policy decides). */
  canPublishData?: boolean;
  /** The microphone is locked for this person until a moderator releases it. */
  micBlocked?: boolean;
  /** The signed-in person's role in the organization (admin, manager, member); none for guests. */
  orgRole?: string;
  /** The person owns this room; moderators and the AI treat them as protected. */
  owner?: boolean;
  agentName?: string;
  /** One dispatch per agent in the room (see `agentDispatchMetadata`). */
  agentMetadata?: string[];
  maxParticipants?: number | null;
  /** 0 (default) is the main room; 1..n are its breakout rooms. */
  breakout?: number;
  /** The room's metadata when this join creates it (a studio's stage). */
  roomMetadata?: string;
}

export async function issueJoinToken(req: JoinTokenRequest): Promise<string> {
  const room = livekitRoomName(req.tenantId, req.roomSlug, req.breakout);
  const tier = req.tier ?? baseTier(req.role);
  const token = new AccessToken(req.apiKey, req.apiSecret, {
    identity: req.identity,
    name: req.displayName,
    ttl: JOIN_TOKEN_TTL_SECONDS,
    attributes: {
      role: req.role,
      tier,
      ...(req.orgRole ? { 'impa.org': req.orgRole } : {}),
      ...(req.owner ? { 'impa.owner': '1' } : {}),
      ...(req.micBlocked ? { 'impa.mic_blocked': '1' } : {}),
    },
  });
  token.addGrant({
    roomJoin: true,
    room,
    canPublish: req.canPublish ?? true,
    canSubscribe: true,
    canPublishData: req.canPublishData ?? true,
    ...(req.publishSources ? { canPublishSources: req.publishSources } : {}),
    // Role and hand live in attributes: only the server may change them (see rooms/hand.ts).
    canUpdateOwnMetadata: false,
  });
  token.roomConfig = new RoomConfiguration({
    maxParticipants: req.maxParticipants ?? 0,
    metadata: req.roomMetadata ?? '',
    agents: req.agentName
      ? (req.agentMetadata ?? [JSON.stringify({ agentId: null, tenantId: req.tenantId })]).map(
          (metadata) => new RoomAgentDispatch({ agentName: req.agentName, metadata }),
        )
      : [],
  });
  return token.toJwt();
}
