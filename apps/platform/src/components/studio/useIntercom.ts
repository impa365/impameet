'use client';

import { Room, RoomEvent, Track, type LocalAudioTrack, type RemoteTrack } from 'livekit-client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { audioCaptureOptions, loadAudioPrefs } from '@/lib/audio-prefs';
import { api } from '../api';

export type IntercomState = 'idle' | 'connecting' | 'on' | 'error';

/**
 * The studio's backchannel: a second LiveKit room with microphone only. It never publishes to
 * the main room, so nothing said here reaches the program or the recording.
 */
export function useIntercom(slug: string, token: string) {
  const [state, setState] = useState<IntercomState>('idle');
  const [muted, setMuted] = useState(true);
  const [remote, setRemote] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [localTrack, setLocalTrack] = useState<MediaStreamTrack | null>(null);
  const roomRef = useRef<Room | null>(null);
  const localTrackRef = useRef<LocalAudioTrack | null>(null);
  const audioRef = useRef<HTMLAudioElement[]>([]);
  const connectingRef = useRef(false);

  const cleanup = useCallback(async () => {
    const room = roomRef.current;
    roomRef.current = null;
    connectingRef.current = false;
    if (room) {
      room.removeAllListeners();
      await room.disconnect().catch(() => undefined);
    }
    for (const element of audioRef.current) {
      element.srcObject = null;
      element.remove();
    }
    audioRef.current = [];
    localTrackRef.current = null;
    setLocalTrack(null);
    setRemote(0);
    setMuted(true);
    setState('idle');
  }, []);

  const connect = useCallback(async () => {
    if (roomRef.current || connectingRef.current) return;
    connectingRef.current = true;
    setState('connecting');
    setError(null);
    let room: Room | null = null;
    try {
      const grant = await api<{ serverUrl: string; token: string }>(
        `/api/rooms/${encodeURIComponent(slug)}/intercom`,
        {
          method: 'POST',
          body: {},
          headers: { 'x-room-token': token },
        },
      );
      room = new Room({ adaptiveStream: false, dynacast: false });
      roomRef.current = room;

      const attach = (track: RemoteTrack) => {
        if (track.kind !== Track.Kind.Audio) return;
        const element = track.attach();
        element.autoplay = true;
        element.style.display = 'none';
        document.body.append(element);
        audioRef.current.push(element);
        setRemote(room?.remoteParticipants.size ?? 0);
      };
      const detach = (track: RemoteTrack) => {
        for (const element of track.detach()) element.remove();
        audioRef.current = audioRef.current.filter((element) => element.isConnected);
        setRemote(room?.remoteParticipants.size ?? 0);
      };
      const count = () => setRemote(room?.remoteParticipants.size ?? 0);
      room.on(RoomEvent.TrackSubscribed, attach);
      room.on(RoomEvent.TrackUnsubscribed, detach);
      room.on(RoomEvent.ParticipantConnected, count);
      room.on(RoomEvent.ParticipantDisconnected, count);

      await room.connect(grant.serverUrl, grant.token);
      const publication = await room.localParticipant.setMicrophoneEnabled(
        true,
        audioCaptureOptions(loadAudioPrefs()),
      );
      const track =
        publication?.audioTrack ??
        room.localParticipant.getTrackPublication(Track.Source.Microphone)?.audioTrack;
      if (track) {
        localTrackRef.current = track;
        setLocalTrack(track.mediaStreamTrack);
        await track.mute();
      }
      setMuted(true);
      setRemote(room.remoteParticipants.size);
      setState('on');
    } catch (cause) {
      if (room) {
        room.removeAllListeners();
        await room.disconnect().catch(() => undefined);
      }
      roomRef.current = null;
      connectingRef.current = false;
      for (const element of audioRef.current) {
        element.srcObject = null;
        element.remove();
      }
      audioRef.current = [];
      localTrackRef.current = null;
      setLocalTrack(null);
      setRemote(0);
      setMuted(true);
      setError(cause instanceof Error ? cause.message : 'intercom_failed');
      setState('error');
    } finally {
      connectingRef.current = false;
    }
  }, [slug, token]);

  const disconnect = useCallback(async () => {
    await cleanup();
    setError(null);
  }, [cleanup]);

  const toggleMute = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    const enable = muted;
    try {
      const publication = await room.localParticipant.setMicrophoneEnabled(
        enable,
        audioCaptureOptions(loadAudioPrefs()),
      );
      const track =
        publication?.audioTrack ??
        room.localParticipant.getTrackPublication(Track.Source.Microphone)?.audioTrack;
      localTrackRef.current = track ?? null;
      setLocalTrack(track?.mediaStreamTrack ?? null);
      setMuted(!enable);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'intercom_failed');
    }
  }, [muted]);

  useEffect(() => {
    return () => {
      void cleanup();
    };
  }, [cleanup]);

  return { state, muted, remote, error, localTrack, connect, disconnect, toggleMute };
}
