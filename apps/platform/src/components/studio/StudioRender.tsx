'use client';

import {
  AudioTrack,
  LiveKitRoom,
  isTrackReference,
  useConnectionState,
  useTracks,
} from '@livekit/components-react';
import { ConnectionState, Track } from 'livekit-client';
import { useEffect, useRef } from 'react';
import { programScene } from '@/lib/studio';
import { StudioCanvas, useStudioState, useStudioTracks } from './StudioCanvas';

/** Egress starts recording when the page says so, and the stage needs a moment to show. */
const SETTLE_MS = 1500;

function Stage({ vertical }: { vertical?: boolean }) {
  const studio = useStudioState();
  const program = programScene(studio);
  const tracks = useStudioTracks();
  const connection = useConnectionState();
  const started = useRef(false);
  const fadeKey = studio.transition === 'fade' ? JSON.stringify(program) : undefined;
  // Only Program is heard: people only in Preview stay out of the recording.
  const audio = useTracks([Track.Source.Microphone, Track.Source.ScreenShareAudio]).filter(
    (t) =>
      isTrackReference(t) &&
      (t.source === Track.Source.Microphone
        ? program.stage.includes(t.participant.identity)
        : program.screen === t.participant.identity),
  );

  useEffect(() => {
    if (connection !== ConnectionState.Connected || started.current) return;
    const timer = setTimeout(() => {
      started.current = true;
      // eslint-disable-next-line no-console -- the recorder (LiveKit Egress) waits for this exact line
      console.log('START_RECORDING');
    }, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [connection]);

  return (
    <>
      <StudioCanvas state={program} tracks={tracks} fill fadeKey={fadeKey} vertical={vertical} />
      {audio.filter(isTrackReference).map((t) => (
        <AudioTrack key={t.publication.trackSid} trackRef={t} />
      ))}
    </>
  );
}

export function StudioRender(props: { serverUrl: string; token: string; vertical?: boolean }) {
  return (
    <LiveKitRoom
      className="studio-render"
      serverUrl={props.serverUrl}
      token={props.token}
      connect
      audio={false}
      video={false}
      options={{ adaptiveStream: false, dynacast: false }}
    >
      <Stage vertical={props.vertical} />
    </LiveKitRoom>
  );
}
