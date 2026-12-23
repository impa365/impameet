import { RemoteAudioTrack, type Room } from 'livekit-client';
import { VOLUME_DEFAULT, effectiveVolume } from './participant-volume';

export const DUB_TRACK_PREFIX = 'impa.dub.';

export interface RoomVolumes {
  /** Volume chosen for each person, by identity. */
  people: Record<string, number>;
  /** The studio's monitor master. Ordinary rooms have no control for it and must pass 1. */
  master: number;
  /** Language being listened to through dubbing, or null for the original voices. */
  dub: string | null;
}

/**
 * The only place that sets remote volumes. It sets them on the tracks, not through
 * `participant.setVolume`: LiveKit remembers that value and puts it back after `TrackSubscribed`,
 * undoing whatever its listeners had decided.
 *
 * While someone listens in another language, the translated channel replaces the original voices.
 * A language with no translated track yet keeps the original audible, never silence.
 */
export function applyRoomVolumes(room: Room, { people, master, dub }: RoomVolumes): void {
  const target = dub === null ? null : `${DUB_TRACK_PREFIX}${dub}`;
  const audio = [...room.remoteParticipants.values()].flatMap((participant) =>
    [...participant.trackPublications.values()].flatMap(({ track, trackName }) =>
      track instanceof RemoteAudioTrack ? [{ track, trackName, identity: participant.identity }] : [],
    ),
  );
  const dubbed = target !== null && audio.some(({ trackName }) => trackName === target);

  for (const { track, trackName, identity } of audio) {
    const audible = trackName.startsWith(DUB_TRACK_PREFIX) ? trackName === target : !dubbed;
    track.setVolume(audible ? effectiveVolume(people[identity] ?? VOLUME_DEFAULT, master) : 0);
  }
}
