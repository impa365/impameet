import {
  AgentDispatchClient,
  DataPacket_Kind,
  RoomAgentDispatch,
  RoomServiceClient,
  TrackSource,
  TrackType,
} from 'livekit-server-sdk';
import { tierOf, type ParticipantTier } from '@/lib/audience';

export interface LiveParticipant {
  identity: string;
  name: string;
  role: string;
  /** audience, member, speaker or moderator; older participants fall back to the role. */
  tier?: ParticipantTier;
  isAgent: boolean;
  /** What an agent participant is doing (e.g. "captions"); null for people and the voice agent. */
  mode?: string | null;
  /** Which configured agent a voice agent is (set by the worker when it joins). */
  agentId?: string | null;
  handRaised: boolean;
  audioTrackSids: string[];
  audioMuted: boolean;
  /** Camera tracks only (never a shared screen). */
  videoTrackSids?: string[];
  videoMuted?: boolean;
  /** Screen-share video and its optional audio. */
  screenTrackSids?: string[];
  screenAudioTrackSids?: string[];
  /** A moderator locked the microphone until another moderator releases it. */
  micBlocked?: boolean;
  /** Whether this participant may publish at all; audience members cannot. */
  canPublish?: boolean;
  joinedAt: number;
}

export interface LiveRoom {
  name: string;
  participants: number;
  createdAt: number;
}

export interface OpenRoomOptions {
  metadata: string;
  maxParticipants?: number;
  agents: { agentName: string; metadata: string }[];
}

/** The slice of LiveKit's server API the platform uses (swappable in tests). */
export interface LiveKitAdmin {
  listParticipants(room: string): Promise<LiveParticipant[]>;
  listRooms(): Promise<LiveRoom[]>;
  /** Closes an open room and disconnects whoever is still in it (nothing to do when absent). */
  deleteRoom?(room: string): Promise<void>;
  /** Mutes one published track (microphone or camera); its owner can turn it on again. */
  muteTrack(room: string, identity: string, trackSid: string): Promise<void>;
  remove(room: string, identity: string): Promise<void>;
  setRole(room: string, identity: string, role: string): Promise<void>;
  /** Live promotion/demotion: change what a participant may publish and send without rejoining. */
  setPermissions?(
    room: string,
    identity: string,
    permissions: { canPublish: boolean; canPublishData: boolean; canPublishSources?: TrackSource[] },
  ): Promise<void>;
  setAttributes(room: string, identity: string, attributes: Record<string, string>): Promise<void>;
  /** Renames a participant on the live room (the token does not allow self-service metadata). */
  setName?(room: string, identity: string, name: string): Promise<void>;
  /** A running room's metadata (a studio's stage); nothing to do when the room is not open. */
  updateRoomMetadata?(room: string, metadata: string): Promise<void>;
  /** Creates the room with this metadata when it is not open yet, otherwise updates it. */
  syncRoomMetadata?(room: string, metadata: string, maxParticipants?: number): Promise<void>;
  /**
   * Makes sure a room nobody is in yet has its voice agents, opening it if needed. LiveKit reads
   * a join token's agents only when that token creates the room, and other things create it
   * first: the captions dispatch and the studio stage sync.
   */
  openRoom?(room: string, options: OpenRoomOptions): Promise<void>;
  dispatchAgent(room: string, agentName: string, metadata: string): Promise<void>;
  /** Server-sent message to everyone in a room (reliable data packet on `topic`). */
  sendData(room: string, payload: string, topic: string): Promise<void>;
}

const PARTICIPANT_KIND_AGENT = 4;

/** Which voice agent a dispatch asks for; nothing for captions and LiveKit's default dispatch. */
function voiceAgentId(metadata: string): string | undefined {
  try {
    const { agentId, mode } = JSON.parse(metadata) as { agentId?: string; mode?: string };
    return mode ? undefined : agentId;
  } catch {
    return undefined;
  }
}

export function liveKitAdmin(apiUrl: string, apiKey: string, apiSecret: string): LiveKitAdmin {
  const client = new RoomServiceClient(apiUrl, apiKey, apiSecret);
  const dispatch = new AgentDispatchClient(apiUrl, apiKey, apiSecret);
  const opening = new Map<string, Promise<void>>();

  async function open(room: string, { metadata, maxParticipants, agents }: OpenRoomOptions) {
    const [existing] = await client.listRooms([room]);
    if (!existing) {
      await client.createRoom({
        name: room,
        metadata,
        ...(maxParticipants ? { maxParticipants } : {}),
        agents: agents.map((a) => new RoomAgentDispatch(a)),
      });
      return;
    }
    // createRoom cannot add agents to an open room, so dispatch the missing ones while nobody
    // is in it. A running meeting manages its own agents.
    const inside = await client.listParticipants(room);
    if (inside.some((p) => Number(p.kind) !== PARTICIPANT_KIND_AGENT)) return;
    const present = new Set((await dispatch.listDispatch(room)).map((d) => voiceAgentId(d.metadata)));
    for (const agent of agents) {
      if (present.has(voiceAgentId(agent.metadata))) continue;
      await dispatch.createDispatch(room, agent.agentName, { metadata: agent.metadata });
    }
  }

  return {
    async listParticipants(room) {
      const list = await client.listParticipants(room).catch((err: { status?: number }) => {
        if (err?.status === 404) return [];
        throw err;
      });
      return list.map((p) => {
        const audio = p.tracks.filter((t) => t.type === TrackType.AUDIO);
        const camera = p.tracks.filter((t) => t.type === TrackType.VIDEO && t.source === TrackSource.CAMERA);
        const screen = p.tracks.filter(
          (t) => t.type === TrackType.VIDEO && t.source === TrackSource.SCREEN_SHARE,
        );
        const screenAudio = p.tracks.filter(
          (t) => t.type === TrackType.AUDIO && t.source === TrackSource.SCREEN_SHARE_AUDIO,
        );
        return {
          identity: p.identity,
          name: p.name || p.identity,
          role: p.attributes?.role ?? 'participant',
          tier: tierOf(p.attributes?.role, p.attributes?.tier),
          isAgent: Number(p.kind) === PARTICIPANT_KIND_AGENT,
          mode: p.attributes?.['impa.mode'] ?? null,
          agentId: p.attributes?.['impa.agent'] ?? null,
          handRaised: Boolean(p.attributes?.hand),
          audioTrackSids: audio.map((t) => t.sid),
          audioMuted: audio.length === 0 || audio.every((t) => t.muted),
          videoTrackSids: camera.map((t) => t.sid),
          videoMuted: camera.length === 0 || camera.every((t) => t.muted),
          screenTrackSids: screen.map((t) => t.sid),
          screenAudioTrackSids: screenAudio.map((t) => t.sid),
          micBlocked: p.attributes?.['impa.mic_blocked'] === '1',
          canPublish: p.permission?.canPublish ?? true,
          joinedAt: Number(p.joinedAt) * 1000,
        };
      });
    },
    async listRooms() {
      const rooms = await client.listRooms();
      return rooms.map((r) => ({
        name: r.name,
        participants: r.numParticipants,
        createdAt: Number(r.creationTime) * 1000,
      }));
    },
    async deleteRoom(room) {
      await client.deleteRoom(room).catch((err: { status?: number }) => {
        if (err?.status !== 404) throw err;
      });
    },
    async muteTrack(room, identity, trackSid) {
      await client.mutePublishedTrack(room, identity, trackSid, true);
    },
    async remove(room, identity) {
      await client.removeParticipant(room, identity);
    },
    async setRole(room, identity, role) {
      await client.updateParticipant(room, identity, { attributes: { role } });
    },
    async setPermissions(room, identity, permissions) {
      await client.updateParticipant(room, identity, {
        permission: {
          canPublish: permissions.canPublish,
          canPublishData: permissions.canPublishData,
          canSubscribe: true,
          ...(permissions.canPublishSources ? { canPublishSources: permissions.canPublishSources } : {}),
        },
      });
    },
    async setAttributes(room, identity, attributes) {
      await client.updateParticipant(room, identity, { attributes });
    },
    async setName(room, identity, name) {
      await client.updateParticipant(room, identity, { name });
    },
    async updateRoomMetadata(room, metadata) {
      await client.updateRoomMetadata(room, metadata).catch((err: { status?: number }) => {
        if (err?.status !== 404) throw err;
      });
    },
    async syncRoomMetadata(room, metadata, maxParticipants) {
      try {
        await client.updateRoomMetadata(room, metadata);
        return;
      } catch (err) {
        if ((err as { status?: number }).status !== 404) throw err;
      }
      try {
        await client.createRoom({
          name: room,
          metadata,
          ...(maxParticipants ? { maxParticipants } : {}),
        });
      } catch (err) {
        const status = (err as { status?: number }).status;
        if (status !== 409 && status !== 400) throw err;
        await client.updateRoomMetadata(room, metadata);
      }
    },
    openRoom(room, options) {
      // One at a time per room: two people joining together would otherwise dispatch twice.
      const running = opening.get(room) ?? open(room, options).finally(() => opening.delete(room));
      opening.set(room, running);
      return running;
    },
    async dispatchAgent(room, agentName, metadata) {
      await dispatch.createDispatch(room, agentName, { metadata });
    },
    async sendData(room, payload, topic) {
      await client
        .sendData(room, new TextEncoder().encode(payload), DataPacket_Kind.RELIABLE, { topic })
        .catch((err: { status?: number }) => {
          if (err?.status !== 404) throw err;
        });
    },
  };
}
