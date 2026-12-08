import { TokenVerifier, TrackSource } from 'livekit-server-sdk';
import { tierOf } from '@/lib/audience';
import { audit } from '../audit';
import type { SessionUser } from '../auth/session';
import type { Sql } from '../db';
import { badRequest, forbidden, notFound } from '../errors';
import type { LiveKitAdmin, LiveParticipant } from '../livekit-admin';
import { livekitRoomName } from '../livekit';
import { tierCapabilities } from '../rooms/join';
import { blockMicrophone, unblockMicrophone } from '../rooms/mic-blocks';
import { endRoomSession } from '../rooms/sessions';
import { type Room, findRoom, managesRoom } from '../rooms/service';

export type ModerationAction =
  | 'mute'
  | 'unmute'
  | 'mute_all'
  | 'remove'
  | 'promote'
  | 'demote'
  | 'promote_speaker'
  | 'demote_speaker'
  | 'stop_screen'
  | 'stop_screen_all'
  | 'stop_video'
  | 'block_mic'
  | 'unblock_mic'
  | 'close_room';

/** Moderators ask a sharer's browser to stop its screen share on this data topic. */
export const MEDIA_TOPIC = 'impa.media';

/** The sources a tier may publish, after the room's global media switches. */
export function publishSources(room: Room, tier: 'audience' | 'member' | 'speaker' | 'moderator') {
  if (!tierCapabilities(room, tier).canPublish) return [];
  return [
    ...(room.allowAudio ? [TrackSource.MICROPHONE] : []),
    ...(room.allowVideo ? [TrackSource.CAMERA] : []),
    ...(room.allowScreen ? [TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO] : []),
  ];
}

/** Header with the caller's LiveKit token: how a promoted guest (no account) proves who they are. */
export const ROOM_TOKEN_HEADER = 'x-room-token';

/** Identities issued to signed-in users start with `u-<user id>-`. */
export function isUsersIdentity(identity: string, userId: string): boolean {
  return identity.startsWith(`u-${userId}-`);
}

/** Who a valid LiveKit token of this server says the caller is. */
export interface TokenClaims {
  identity: string;
  room: string;
  name: string;
  role?: string | null;
  tier?: string | null;
}
export type VerifyToken = (token: string) => Promise<TokenClaims | null>;

export function tokenVerifier(apiKey: string, apiSecret: string): VerifyToken {
  const verifier = new TokenVerifier(apiKey, apiSecret);
  return async (token) => {
    const claims = await verifier.verify(token).catch(() => null);
    if (!claims?.sub || !claims.video?.room) return null;
    return {
      identity: claims.sub,
      room: claims.video.room,
      name: claims.name || claims.sub,
      role: claims.attributes?.role ?? null,
      tier: claims.attributes?.tier ?? null,
    };
  };
}

/**
 * Someone allowed to moderate this meeting. The organizer (owner, admin, manager) may do
 * everything; anyone promoted in the live room may moderate only while that participant is in
 * the meeting: their permission is the live `role=moderator` itself, so it ends when they leave
 * (a guest who comes back is a guest again).
 */
export interface RoomModerator {
  /** For the audit log; null for a promoted guest. */
  userId: string | null;
  /** Their participant in the meeting (null for an organizer acting from outside it). */
  identity: string | null;
  name: string;
  organizer: boolean;
}

export async function roomModerator(
  lk: LiveKitAdmin,
  room: Room,
  user: SessionUser | null,
  opts: { participants?: LiveParticipant[]; token?: string | null; verify?: VerifyToken } = {},
): Promise<RoomModerator | null> {
  const mine = !!user && user.tenantId === room.tenantId;
  if (mine && managesRoom(room, user)) {
    return { userId: user.id, identity: null, name: user.name, organizer: true };
  }
  const lkRoom = livekitRoomName(room.tenantId, room.slug);
  const live = opts.participants ?? (await lk.listParticipants(lkRoom));
  const promoted = (identity: string) => live.find((p) => p.identity === identity && p.role === 'moderator');
  if (mine) {
    const p = live.find((x) => x.role === 'moderator' && isUsersIdentity(x.identity, user.id));
    if (p) return { userId: user.id, identity: p.identity, name: user.name, organizer: false };
  }
  if (opts.token && opts.verify) {
    const claims = await opts.verify(opts.token);
    const p = claims && claims.room === lkRoom ? promoted(claims.identity) : undefined;
    if (p) {
      const userId = mine && isUsersIdentity(p.identity, user.id) ? user.id : null;
      return { userId, identity: p.identity, name: p.name || claims!.name, organizer: false };
    }
  }
  return null;
}

/**
 * A user moderates a room when they own it, run the organization (admin/manager), or were
 * promoted inside the live room (their own participant carries role=moderator).
 */
export async function canModerate(
  lk: LiveKitAdmin,
  room: Room,
  user: SessionUser | null,
  participants?: LiveParticipant[],
): Promise<boolean> {
  if (!user || user.tenantId !== room.tenantId) return false;
  return (await roomModerator(lk, room, user, { participants })) !== null;
}

export async function listLiveParticipants(
  lk: LiveKitAdmin,
  room: Room,
  user: SessionUser | null,
  opts: { token?: string | null; verify?: VerifyToken } = {},
): Promise<{ participants: LiveParticipant[]; canModerate: boolean; organizer: boolean }> {
  const participants = await lk.listParticipants(livekitRoomName(room.tenantId, room.slug));
  const who = await roomModerator(lk, room, user, { ...opts, participants });
  return { participants, canModerate: who !== null, organizer: who?.organizer ?? false };
}

export interface MeetingControls {
  boardPolicy?: 'everyone' | 'moderators';
  pollsPolicy?: 'everyone' | 'moderators';
  chatPolicy?: 'everyone' | 'members' | 'speakers' | 'moderators' | 'off';
  publishPolicy?: 'everyone' | 'speakers' | 'moderators' | 'off';
  qaPolicy?: 'off' | 'everyone' | 'members';
  /** No new participant joins while true; people already inside stay. */
  locked?: boolean;
  thinkingSound?: boolean;
  agentActions?: boolean;
  autoTranscript?: boolean;
  autoHistory?: boolean;
  allowAudio?: boolean;
  allowVideo?: boolean;
  allowScreen?: boolean;
  chatImages?: boolean;
}

/** Re-applies the global media switches to everyone already in the room and its breakouts. */
export async function syncMediaPermissions(lk: LiveKitAdmin, room: Room): Promise<void> {
  const main = livekitRoomName(room.tenantId, room.slug);
  const rooms = (await lk.listRooms().catch(() => []))
    .map((r) => r.name)
    .filter((name) => name === main || name.startsWith(`${main}~`));
  if (!rooms.includes(main)) rooms.unshift(main);
  for (const lkRoom of rooms) {
    const participants = await lk.listParticipants(lkRoom);
    for (const p of participants) {
      if (p.isAgent) continue;
      const tier = p.tier ?? 'member';
      const capabilities = tierCapabilities(room, tier);
      const sources = publishSources(room, tier);
      await lk.setPermissions?.(lkRoom, p.identity, {
        canPublish: capabilities.canPublish && sources.length > 0,
        canPublishData: capabilities.canChat,
        canPublishSources: sources,
      });
      if (!room.allowAudio) {
        for (const sid of p.audioTrackSids) await lk.muteTrack(lkRoom, p.identity, sid);
      }
      if (!room.allowVideo) {
        for (const sid of p.videoTrackSids ?? []) await lk.muteTrack(lkRoom, p.identity, sid);
      }
      if (!room.allowScreen) {
        if (p.screenTrackSids?.length || p.screenAudioTrackSids?.length) {
          await lk.sendData(
            lkRoom,
            JSON.stringify({ action: 'stop_screen', identity: p.identity }),
            MEDIA_TOPIC,
          );
        }
        for (const sid of p.screenTrackSids ?? []) await lk.muteTrack(lkRoom, p.identity, sid);
        for (const sid of p.screenAudioTrackSids ?? []) await lk.muteTrack(lkRoom, p.identity, sid);
      }
    }
  }
}

/**
 * The meeting's own controls (who may draw and create polls, the AI acting, its typing sound),
 * which any moderator of the live meeting may change. Access, password, invites and the room's
 * agents remain the organizer's.
 */
export async function setMeetingControls(
  sql: Sql,
  room: Room,
  who: RoomModerator,
  patch: MeetingControls,
  ip: string | null,
): Promise<Room> {
  await sql`
    update rooms set
      board_policy = coalesce(${patch.boardPolicy ?? null}::text, board_policy),
      polls_policy = coalesce(${patch.pollsPolicy ?? null}::text, polls_policy),
      chat_policy = coalesce(${patch.chatPolicy ?? null}::text, chat_policy),
      publish_policy = coalesce(${patch.publishPolicy ?? null}::text, publish_policy),
      qa_policy = coalesce(${patch.qaPolicy ?? null}::text, qa_policy),
      locked = coalesce(${patch.locked ?? null}::boolean, locked),
      thinking_sound = coalesce(${patch.thinkingSound ?? null}::boolean, thinking_sound),
      agent_actions = coalesce(${patch.agentActions ?? null}::boolean, agent_actions),
      auto_transcript = coalesce(${patch.autoTranscript ?? null}::boolean, auto_transcript),
      auto_history = coalesce(${patch.autoHistory ?? null}::boolean, auto_history),
      allow_audio = coalesce(${patch.allowAudio ?? null}::boolean, allow_audio),
      allow_video = coalesce(${patch.allowVideo ?? null}::boolean, allow_video),
      allow_screen = coalesce(${patch.allowScreen ?? null}::boolean, allow_screen),
      chat_images = coalesce(${patch.chatImages ?? null}::boolean, chat_images)
    where id = ${room.id}`;
  if (patch.locked === true) {
    // Anyone still waiting at the door would otherwise be admitted by a moderator out of habit.
    await sql`
      update lobby_requests set status = 'denied', decided_at = now()
      where room_id = ${room.id} and status = 'pending'`;
  }
  await audit(sql, {
    tenantId: room.tenantId,
    actorId: who.userId,
    action: 'room.meeting_controls',
    target: room.slug,
    meta: { ...patch, ...(who.userId ? {} : { by: who.name, identity: who.identity ?? '' }) },
    ip,
  });
  const updated = await findRoom(sql, room.tenantId, room.slug);
  if (!updated) throw notFound('Sala não encontrada');
  return updated;
}

/** Promoting and demoting stay with the organizer; promoted moderators never act on moderators. */
const ORGANIZER_ONLY: readonly ModerationAction[] = ['promote', 'demote'];

export async function moderate(
  sql: Sql,
  lk: LiveKitAdmin,
  room: Room,
  user: SessionUser | null,
  action: ModerationAction,
  target: string | undefined,
  ip: string | null,
  opts: { token?: string | null; verify?: VerifyToken } = {},
): Promise<{ affected: number }> {
  const lkRoom = livekitRoomName(room.tenantId, room.slug);
  const participants = await lk.listParticipants(lkRoom);
  const who = await roomModerator(lk, room, user, { ...opts, participants });
  if (!who) throw forbidden('Só moderadores podem fazer isso');
  if (!who.organizer && ORGANIZER_ONLY.includes(action))
    throw forbidden('Só o organizador da sala pode promover ou remover moderadores');
  const isSelf = (identity: string) =>
    identity === who.identity || (who.userId !== null && isUsersIdentity(identity, who.userId));
  /** Ends a share both ways: the track is muted now and its browser is told to stop capturing. */
  const stopSharing = async (p: LiveParticipant) => {
    await lk.sendData(lkRoom, JSON.stringify({ action: 'stop_screen', identity: p.identity }), MEDIA_TOPIC);
    for (const sid of p.screenTrackSids ?? []) await lk.muteTrack(lkRoom, p.identity, sid);
    for (const sid of p.screenAudioTrackSids ?? []) await lk.muteTrack(lkRoom, p.identity, sid);
  };

  let affected = 0;
  if (action === 'close_room') {
    if (!who.organizer) throw forbidden('Só o organizador da sala pode encerrar a reunião para todos');
    if (!lk.deleteRoom) throw badRequest('Encerrar a reunião não está disponível neste servidor');
    await lk.deleteRoom(lkRoom);
    // The next person to open the link starts a new meeting with a new history.
    await endRoomSession(sql, room, 'closed');
    affected = 1;
  } else if (action === 'mute_all') {
    for (const p of participants) {
      if (p.isAgent || isSelf(p.identity)) continue;
      for (const sid of p.audioTrackSids) await lk.muteTrack(lkRoom, p.identity, sid);
      affected += p.audioTrackSids.length > 0 ? 1 : 0;
    }
  } else if (action === 'stop_screen_all') {
    for (const p of participants) {
      if (p.isAgent) continue;
      if (!p.screenTrackSids?.length && !p.screenAudioTrackSids?.length) continue;
      await stopSharing(p);
      affected += 1;
    }
  } else {
    if (!target) throw badRequest('Informe o participante');
    const p = participants.find((x) => x.identity === target);
    if (!p) throw notFound('Participante não está na sala');
    if (isSelf(p.identity) && action !== 'mute') throw badRequest('Você não pode fazer isso com você mesmo');
    if (!who.organizer && action === 'remove' && p.role === 'moderator')
      throw forbidden('Só o organizador da sala pode remover um moderador');
    switch (action) {
      case 'mute':
        for (const sid of p.audioTrackSids) await lk.muteTrack(lkRoom, p.identity, sid);
        break;
      case 'unmute':
        // LiveKit disables remote unmute by default for privacy. The guest's own client
        // re-enables its microphone when it receives this server message.
        await lk.sendData(
          lkRoom,
          JSON.stringify({ action: 'program_unmute', identity: p.identity }),
          MEDIA_TOPIC,
        );
        break;
      case 'remove':
        await lk.remove(lkRoom, p.identity);
        break;
      case 'stop_screen':
        if (!p.screenTrackSids?.length && !p.screenAudioTrackSids?.length)
          throw badRequest('Esta pessoa não está compartilhando a tela');
        await stopSharing(p);
        break;
      case 'stop_video':
        if (!p.videoTrackSids?.length) throw badRequest('Esta pessoa não está com a câmera ligada');
        await lk.sendData(
          lkRoom,
          JSON.stringify({ action: 'stop_camera', identity: p.identity }),
          MEDIA_TOPIC,
        );
        for (const sid of p.videoTrackSids) await lk.muteTrack(lkRoom, p.identity, sid);
        break;
      case 'block_mic': {
        if (p.isAgent) throw badRequest('Não posso bloquear o microfone de um assistente');
        const tier = tierOf(p.role, p.tier);
        const capabilities = tierCapabilities(room, tier);
        const sources = publishSources(room, tier).filter((s) => s !== TrackSource.MICROPHONE);
        await blockMicrophone(sql, room.id, p.identity, who.userId);
        for (const sid of p.audioTrackSids) await lk.muteTrack(lkRoom, p.identity, sid);
        await lk.setAttributes(lkRoom, p.identity, { 'impa.mic_blocked': '1' });
        await lk.setPermissions?.(lkRoom, p.identity, {
          canPublish: capabilities.canPublish && sources.length > 0,
          canPublishData: capabilities.canChat,
          canPublishSources: sources,
        });
        await lk.sendData(lkRoom, JSON.stringify({ action: 'block_mic', identity: p.identity }), MEDIA_TOPIC);
        break;
      }
      case 'unblock_mic': {
        if (p.isAgent) throw badRequest('Não posso bloquear o microfone de um assistente');
        const tier = tierOf(p.role, p.tier);
        const capabilities = tierCapabilities(room, tier);
        const sources = publishSources(room, tier);
        await unblockMicrophone(sql, room.id, p.identity);
        await lk.setAttributes(lkRoom, p.identity, { 'impa.mic_blocked': '' });
        await lk.setPermissions?.(lkRoom, p.identity, {
          canPublish: capabilities.canPublish && sources.length > 0,
          canPublishData: capabilities.canChat,
          canPublishSources: sources,
        });
        await lk.sendData(
          lkRoom,
          JSON.stringify({ action: 'unblock_mic', identity: p.identity }),
          MEDIA_TOPIC,
        );
        break;
      }
      case 'promote':
        await lk.setAttributes(lkRoom, p.identity, { role: 'moderator', tier: 'moderator' });
        await lk.setPermissions?.(lkRoom, p.identity, {
          canPublish: true,
          canPublishData: true,
          canPublishSources: publishSources(room, 'moderator'),
        });
        break;
      case 'demote': {
        const role = p.identity.startsWith('g-') ? 'guest' : 'participant';
        const tier = role === 'guest' ? 'audience' : 'member';
        const capabilities = tierCapabilities(room, tier);
        const sources = publishSources(room, tier);
        await lk.setAttributes(lkRoom, p.identity, { role, tier });
        await lk.setPermissions?.(lkRoom, p.identity, {
          canPublish: capabilities.canPublish && sources.length > 0,
          canPublishData: capabilities.canChat,
          canPublishSources: sources,
        });
        break;
      }
      case 'promote_speaker': {
        if (p.role === 'moderator') throw badRequest('Esta pessoa já é moderadora');
        const capabilities = tierCapabilities(room, 'speaker');
        const sources = publishSources(room, 'speaker');
        await lk.setAttributes(lkRoom, p.identity, { role: p.role, tier: 'speaker' });
        await lk.setPermissions?.(lkRoom, p.identity, {
          canPublish: capabilities.canPublish && sources.length > 0,
          canPublishData: capabilities.canChat,
          canPublishSources: sources,
        });
        break;
      }
      case 'demote_speaker': {
        if (p.role === 'moderator') throw badRequest('Esta pessoa é moderadora, não apresentadora');
        const tier = p.identity.startsWith('g-') ? 'audience' : 'member';
        const capabilities = tierCapabilities(room, tier);
        const sources = publishSources(room, tier);
        for (const sid of p.audioTrackSids) await lk.muteTrack(lkRoom, p.identity, sid);
        for (const sid of p.videoTrackSids ?? []) await lk.muteTrack(lkRoom, p.identity, sid);
        await lk.setAttributes(lkRoom, p.identity, { role: p.role, tier });
        await lk.setPermissions?.(lkRoom, p.identity, {
          canPublish: capabilities.canPublish && sources.length > 0,
          canPublishData: capabilities.canChat,
          canPublishSources: sources,
        });
        break;
      }
    }
    affected = 1;
  }

  await audit(sql, {
    tenantId: room.tenantId,
    actorId: who.userId,
    action: `moderation.${action}`,
    target: target ? `${room.slug}:${target}` : room.slug,
    // A promoted guest has no account: the log keeps who they were in the meeting.
    meta: who.userId ? { affected } : { affected, by: who.name, identity: who.identity ?? '' },
    ip,
  });
  return { affected };
}
