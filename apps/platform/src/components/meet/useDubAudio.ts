'use client';

import { useRoomContext } from '@livekit/components-react';
import { RoomEvent, Track } from 'livekit-client';
import { useEffect } from 'react';
import type { CaptionLanguage } from '@/lib/captions';

export const DUB_TRACK_PREFIX = 'impa.dub.';

/**
 * While someone listens in another language, the translated channel replaces the original
 * microphones. A language with no translated track yet keeps the original audible, never silence.
 */
function apply(room: ReturnType<typeof useRoomContext>, enabled: boolean, language: CaptionLanguage) {
  const target = enabled && language !== 'original' ? `${DUB_TRACK_PREFIX}${language}` : null;
  let hasTarget = false;
  if (target) {
    for (const participant of room.remoteParticipants.values()) {
      for (const publication of participant.trackPublications.values()) {
        if (publication.trackName === target && publication.track) {
          hasTarget = true;
          break;
        }
      }
      if (hasTarget) break;
    }
  }

  for (const participant of room.remoteParticipants.values()) {
    for (const publication of participant.trackPublications.values()) {
      if (publication.kind !== Track.Kind.Audio) continue;
      const track = publication.track;
      if (!track || !('setVolume' in track)) continue;
      const isDub = publication.trackName.startsWith(DUB_TRACK_PREFIX);
      const volume = isDub
        ? publication.trackName === target
          ? 1
          : 0
        : target && hasTarget
          ? 0
          : 1;
      (track as { setVolume: (volume: number) => void }).setVolume(volume);
    }
  }
}

export function useDubAudio(enabled: boolean, language: CaptionLanguage): void {
  const room = useRoomContext();

  useEffect(() => {
    const update = () => apply(room, enabled, language);
    update();
    room.on(RoomEvent.TrackSubscribed, update);
    room.on(RoomEvent.TrackUnsubscribed, update);
    room.on(RoomEvent.TrackPublished, update);
    room.on(RoomEvent.TrackUnpublished, update);
    room.on(RoomEvent.ParticipantConnected, update);
    room.on(RoomEvent.ParticipantDisconnected, update);
    return () => {
      room.off(RoomEvent.TrackSubscribed, update);
      room.off(RoomEvent.TrackUnsubscribed, update);
      room.off(RoomEvent.TrackPublished, update);
      room.off(RoomEvent.TrackUnpublished, update);
      room.off(RoomEvent.ParticipantConnected, update);
      room.off(RoomEvent.ParticipantDisconnected, update);
    };
  }, [room, enabled, language]);
}
