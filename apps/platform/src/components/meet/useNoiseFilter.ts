'use client';

import { type LocalAudioTrack, type Room, RoomEvent, Track } from 'livekit-client';
import { useEffect, useRef } from 'react';
import { NoiseFilter, supportsNoiseFilter } from '@/lib/noise-filter';

/** 'failed': it could not start or go on here. 'slow': this machine could not keep up. */
export type NoiseFilterProblem = 'failed' | 'slow';

function microphone(room: Room): LocalAudioTrack | undefined {
  return room.localParticipant.getTrackPublication(Track.Source.Microphone)?.audioTrack as
    LocalAudioTrack | undefined;
}

/**
 * Keeps the noise filter on the published microphone while `enabled`. On a problem the raw
 * microphone goes on and `onProblem` tells the person (who turns it off is the caller).
 */
export function useNoiseFilter(
  room: Room,
  enabled: boolean,
  onProblem: (problem: NoiseFilterProblem) => void,
): void {
  const report = useRef(onProblem);
  report.current = onProblem;
  // One change at a time: the track is published and toggled while the model still loads.
  const queue = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    let current = true;
    const apply = () => {
      queue.current = queue.current.then(async () => {
        const track = microphone(room);
        if (!current || !track) return;
        const active = track.getProcessor() instanceof NoiseFilter;
        if (active === enabled) return;
        try {
          if (!enabled) await track.stopProcessor();
          else if (!supportsNoiseFilter()) throw new Error('noise filter not supported');
          else await track.setProcessor(new NoiseFilter((problem) => report.current(problem)));
        } catch {
          // A microphone unpublished while the model loads is not a failure of the filter.
          if (current && enabled && microphone(room) === track) report.current('failed');
        }
      });
    };
    apply();
    room.on(RoomEvent.LocalTrackPublished, apply);
    return () => {
      current = false;
      room.off(RoomEvent.LocalTrackPublished, apply);
    };
  }, [room, enabled]);
}
