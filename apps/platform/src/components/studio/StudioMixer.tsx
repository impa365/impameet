'use client';

import {
  isTrackReference,
  useLocalParticipant,
  useParticipants,
  useRoomContext,
  useTracks,
} from '@livekit/components-react';
import { type Participant, type Room, RoomEvent, Track } from 'livekit-client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '@/i18n/client';
import { displayName } from '@/lib/a11y';
import { audioCaptureOptions } from '@/lib/audio-prefs';
import { useCombinedAudioLevel } from '@/lib/audio-levels';
import { clampMicGain, loadMicGain, micGainFromPercent, micGainPercent, saveMicGain } from '@/lib/mic-gain';
import { VOLUME_DEFAULT, volumeFromPercent, volumePercent } from '@/lib/participant-volume';
import { useAudioPrefs } from '@/lib/use-audio-prefs';
import { api } from '../api';
import { useParticipantVolume } from '../meet/ParticipantVolume';
import { Icon } from '../ui/Icon';
import { GainProcessor } from './GainProcessor';
import { StudioLevel } from './StudioLevel';
import type { StudioControl } from './StudioRoom';

/** dB readout for a gain or monitor level: 100% = 0 dB, 0% = -∞. */
function gainReadout(value: number): string {
  if (value <= 0) return '-∞ dB';
  const db = 20 * Math.log10(value);
  const rounded = Math.abs(db) < 0.5 ? 0 : Math.round(db);
  return `${rounded > 0 ? '+' : ''}${rounded} dB`;
}

/**
 * The local fader changes the microphone that is published, not just the local meter.
 * LiveKit swaps the outgoing track for the processed one, so program and recording follow it.
 */
function useMicGain(room: Room, onError: (message: string) => void) {
  const t = useT();
  const [gain, setGainState] = useState(loadMicGain);
  const gainRef = useRef(gain);
  gainRef.current = gain;
  const processorRef = useRef<GainProcessor | null>(null);

  const apply = useCallback(
    async (value: number) => {
      const track = room.localParticipant.getTrackPublication(Track.Source.Microphone)?.audioTrack;
      if (!track) return;
      if (Math.abs(value - 1) < 0.01) {
        if (track.getProcessor()) await track.stopProcessor();
        processorRef.current = null;
        return;
      }
      const processor = processorRef.current ?? new GainProcessor(value);
      processorRef.current = processor;
      processor.setGain(value);
      if (track.getProcessor() !== processor) await track.setProcessor(processor);
    },
    [room],
  );

  const setGain = useCallback(
    (value: number) => {
      const next = clampMicGain(value);
      setGainState(next);
      saveMicGain(next);
      void apply(next).catch(() => {
        setGainState(1);
        saveMicGain(1);
        onError(t('studio.mixer.gainUnsupported'));
      });
    },
    [apply, onError, t],
  );

  useEffect(() => {
    if (Math.abs(gainRef.current - 1) < 0.01) return;
    void apply(gainRef.current).catch(() => undefined);
  }, [apply]);

  // Turning the mic off and on creates a new track; put the fader back on it.
  useEffect(() => {
    const reapply = () => {
      if (Math.abs(gainRef.current - 1) < 0.01) return;
      void apply(gainRef.current).catch(() => undefined);
    };
    room.on(RoomEvent.LocalTrackPublished, reapply);
    room.on(RoomEvent.TrackUnmuted, reapply);
    return () => {
      room.off(RoomEvent.LocalTrackPublished, reapply);
      room.off(RoomEvent.TrackUnmuted, reapply);
    };
  }, [room, apply]);

  return { gain, setGain };
}

function Channel(props: {
  participant: Participant;
  mic?: MediaStreamTrack;
  micMuted: boolean;
  onAir: boolean;
  onPreview: boolean;
  local: boolean;
  gain: number;
  onGain: (value: number) => void;
  gainDisabled: boolean;
  volume: number;
  onVolume: (value: number) => void;
  onToggleMic: () => void;
  micDisabled: boolean;
  programMuted: boolean;
  producerMuted: boolean;
  onToggleProgram: () => void;
  pending: boolean;
}) {
  const t = useT();
  const beforeMute = useRef(VOLUME_DEFAULT);
  const name = displayName(props.participant, t('room.aiAssistant'));
  const monitorMuted = !props.local && props.volume === 0;
  const localMuted = props.local && props.micMuted;
  const status = props.onAir
    ? props.programMuted
      ? t('studio.mixer.mutedOnAir')
      : t('studio.mixer.onAir')
    : props.onPreview
      ? t('studio.mixer.preview')
      : t('studio.mixer.backstage');
  const statusClass = props.onAir
    ? props.programMuted
      ? 'muted-air'
      : 'on-air'
    : props.onPreview
      ? 'preview'
      : '';
  const faderLabel = props.local ? t('studio.mixer.micGain') : t('studio.mixer.monitor');
  const faderValue = props.local ? micGainPercent(props.gain) : volumePercent(props.volume);
  const readout = props.local ? gainReadout(props.gain) : gainReadout(props.volume);
  const localMuteLabel = localMuted ? t('studio.mixer.micOn') : t('studio.mixer.micOff');
  const monitorLabel = monitorMuted ? t('studio.mixer.monitorUnmute') : t('studio.mixer.monitorMute');
  const programLabel = props.pending
    ? t('studio.mixer.programMutePending')
    : props.programMuted
      ? props.producerMuted
        ? t('studio.mixer.programUnmute')
        : t('studio.mixer.programTakeover')
      : t('studio.mixer.programMute');

  function toggleMonitor() {
    if (monitorMuted) {
      props.onVolume(beforeMute.current || VOLUME_DEFAULT);
      return;
    }
    beforeMute.current = props.volume > 0 ? props.volume : VOLUME_DEFAULT;
    props.onVolume(0);
  }

  return (
    <article
      className={[
        'studio-mixer-ch',
        props.onAir ? 'on-air' : '',
        props.onAir && props.programMuted ? 'program-muted' : '',
        monitorMuted ? 'monitor-muted' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      aria-label={name}
    >
      <header className="studio-mixer-ch-head">
        <span className="studio-mixer-ch-name" title={name}>
          {name}
          {props.local && <small> · {t('studio.mixer.you')}</small>}
        </span>
        <span className={`studio-mixer-ch-tag ${statusClass}`}>{status}</span>
      </header>

      <div className="studio-mixer-ch-body">
        <div className="studio-mixer-ch-meter">
          <StudioLevel track={props.mic} muted={props.micMuted} showDb label={name} />
        </div>
        <label className="studio-mixer-ch-fader">
          <span>{faderLabel}</span>
          <input
            type="range"
            min={0}
            max={200}
            step={5}
            value={faderValue}
            disabled={props.local ? props.gainDisabled : false}
            aria-label={`${faderLabel} — ${name}`}
            onChange={(event) =>
              props.local
                ? props.onGain(micGainFromPercent(Number(event.target.value)))
                : props.onVolume(volumeFromPercent(Number(event.target.value)))
            }
          />
          <output>{readout}</output>
        </label>
      </div>

      <div className="studio-mixer-ch-actions">
        {props.local ? (
          <button
            type="button"
            className={['studio-mixer-mute', 'mic', localMuted ? 'on' : ''].filter(Boolean).join(' ')}
            aria-pressed={localMuted}
            aria-label={localMuteLabel}
            title={localMuteLabel}
            disabled={props.micDisabled}
            onClick={props.onToggleMic}
          >
            <Icon name={localMuted ? 'mic_off' : 'mic'} size={15} />
            <span>M</span>
          </button>
        ) : (
          <>
            <button
              type="button"
              className={[
                'studio-mixer-mute',
                'mic',
                props.programMuted ? 'on' : '',
                props.pending ? 'pending' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              aria-pressed={props.programMuted}
              aria-label={programLabel}
              title={programLabel}
              disabled={props.pending}
              onClick={props.onToggleProgram}
            >
              <Icon name={props.programMuted ? 'mic_off' : 'mic'} size={15} />
              <span>M</span>
            </button>
            <button
              type="button"
              className={['studio-mixer-mute', 'monitor', monitorMuted ? 'on' : ''].filter(Boolean).join(' ')}
              aria-pressed={monitorMuted}
              aria-label={monitorLabel}
              title={monitorLabel}
              onClick={toggleMonitor}
            >
              <Icon name={monitorMuted ? 'volume_off' : 'volume_up'} size={15} />
              <span>R</span>
            </button>
          </>
        )}
      </div>
    </article>
  );
}

/**
 * Producer audio desk: one channel per person, broadcast meters, a real microphone fader and
 * a monitor master. Guest faders only change what the producer hears; the program mute button
 * mutes the guest's published microphone through the server, so it reaches the recording too.
 */
export function StudioMixer(props: {
  control: StudioControl;
  audioAllowed: boolean;
  slug: string;
  token: string;
  onError: (message: string) => void;
}) {
  const t = useT();
  const participants = useParticipants();
  const micTracks = useTracks([{ source: Track.Source.Microphone, withPlaceholder: false }]);
  const volumes = useParticipantVolume();
  const { localParticipant } = useLocalParticipant();
  const room = useRoomContext();
  const [audioPrefs] = useAudioPrefs();
  const { gain, setGain } = useMicGain(room, props.onError);
  const program = props.control.program;
  const preview = props.control.preview;
  const programSet = useMemo(() => new Set(program.stage), [program.stage]);
  const previewSet = useMemo(() => new Set(preview.stage), [preview.stage]);
  const beforeMaster = useRef(VOLUME_DEFAULT);
  const [producerMuted, setProducerMuted] = useState<Set<string>>(new Set());
  const [pending, setPending] = useState<Set<string>>(new Set());
  const storageKey = `impa.studio.programMuted.${props.slug}`;

  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(storageKey);
      if (!raw) return;
      const saved = JSON.parse(raw) as unknown;
      if (Array.isArray(saved)) {
        setProducerMuted(new Set(saved.filter((id): id is string => typeof id === 'string')));
      }
    } catch {
      /* private mode */
    }
  }, [storageKey]);

  const ordered = useMemo(() => {
    const rank = (participant: Participant) =>
      participant.isLocal
        ? 0
        : programSet.has(participant.identity)
          ? 1
          : previewSet.has(participant.identity)
            ? 2
            : 3;
    return [...participants].sort(
      (a, b) => rank(a) - rank(b) || displayName(a).localeCompare(displayName(b)),
    );
  }, [participants, programSet, previewSet]);

  const programTracks = useMemo(
    () =>
      program.stage
        .map((identity) => {
          const reference = micTracks.find((track) => track.participant.identity === identity);
          return isTrackReference(reference) ? reference.publication.track?.mediaStreamTrack : undefined;
        })
        .filter((track): track is MediaStreamTrack => track !== undefined),
    [program.stage, micTracks],
  );
  const masterReading = useCombinedAudioLevel(programTracks);
  const masterMuted = volumes.master === 0;
  const masterLabel = masterMuted ? t('studio.mixer.masterUnmute') : t('studio.mixer.masterMute');

  function toggleMasterMute() {
    if (masterMuted) {
      volumes.setMaster(beforeMaster.current || VOLUME_DEFAULT);
      return;
    }
    beforeMaster.current = volumes.master > 0 ? volumes.master : VOLUME_DEFAULT;
    volumes.setMaster(0);
  }

  function toggleLocalMic() {
    const next = !localParticipant.isMicrophoneEnabled;
    void localParticipant
      .setMicrophoneEnabled(next, audioCaptureOptions(audioPrefs))
      .catch(() => props.onError(t('studio.mixer.micFailed')));
  }

  async function toggleProgramMute(identity: string, micMuted: boolean) {
    if (pending.has(identity)) return;
    // A guest who muted themselves is not silently unmuted: the first click takes control.
    const action = micMuted && producerMuted.has(identity) ? 'unmute' : 'mute';
    setPending((current) => new Set(current).add(identity));
    try {
      await api<{ affected: number }>(`/api/rooms/${encodeURIComponent(props.slug)}/moderation`, {
        method: 'POST',
        body: { action, identity },
        headers: { 'x-room-token': props.token },
      });
      setProducerMuted((current) => {
        const next = new Set(current);
        if (action === 'mute') next.add(identity);
        else next.delete(identity);
        try {
          window.sessionStorage.setItem(storageKey, JSON.stringify([...next]));
        } catch {
          /* private mode */
        }
        return next;
      });
    } catch (error) {
      props.onError(error instanceof Error ? error.message : t('studio.mixer.programMuteFailed'));
    } finally {
      setPending((current) => {
        const next = new Set(current);
        next.delete(identity);
        return next;
      });
    }
  }

  return (
    <div className="meet-panel-body studio-mixer">
      <div className="studio-mixer-head">
        <div>
          <h4>{t('studio.mixer.title')}</h4>
          <p className="muted small-print">{t('studio.mixer.intro')}</p>
        </div>
        <span className="studio-mixer-badge pgm">{t('studio.mixer.program')}</span>
      </div>

      <section className="studio-mixer-master" aria-label={t('studio.mixer.master')}>
        <div className="studio-mixer-master-head">
          <span className="studio-mixer-badge pgm">PGM</span>
          <strong>{t('studio.mixer.master')}</strong>
          <button
            type="button"
            className={masterMuted ? 'studio-mixer-master-mute on' : 'studio-mixer-master-mute'}
            aria-pressed={masterMuted}
            aria-label={masterLabel}
            title={masterLabel}
            onClick={toggleMasterMute}
          >
            <Icon name={masterMuted ? 'volume_off' : 'volume_up'} size={16} />
          </button>
        </div>
        <StudioLevel
          reading={masterReading}
          orientation="horizontal"
          showDb
          label={t('studio.mixer.program')}
        />
        <label className="studio-mixer-master-fader">
          <span>{t('studio.mixer.monitor')}</span>
          <input
            type="range"
            min={0}
            max={200}
            step={5}
            value={volumePercent(volumes.master)}
            aria-label={t('studio.mixer.monitor')}
            onChange={(event) => {
              const next = volumeFromPercent(Number(event.target.value));
              if (next > 0) beforeMaster.current = next;
              volumes.setMaster(next);
            }}
          />
          <output>{gainReadout(volumes.master)}</output>
        </label>
        <p className="muted small-print">{t('studio.mixer.monitorHint')}</p>
      </section>

      {ordered.length === 0 ? (
        <p className="muted">{t('studio.mixer.noOne')}</p>
      ) : (
        <div className="studio-mixer-channels" role="list" aria-label={t('studio.mixer.channels')}>
          {ordered.map((participant) => {
            const reference = micTracks.find((track) => track.participant.identity === participant.identity);
            const mic = isTrackReference(reference)
              ? reference.publication.track?.mediaStreamTrack
              : undefined;
            const local = participant.isLocal;
            const micMuted =
              !participant.isMicrophoneEnabled ||
              (isTrackReference(reference) && reference.publication.isMuted);
            return (
              <div role="listitem" key={participant.identity}>
                <Channel
                  participant={participant}
                  mic={mic}
                  micMuted={micMuted}
                  onAir={programSet.has(participant.identity)}
                  onPreview={previewSet.has(participant.identity)}
                  local={local}
                  gain={gain}
                  onGain={setGain}
                  gainDisabled={!props.audioAllowed}
                  volume={volumes.get(participant.identity)}
                  onVolume={(value) => volumes.set(participant.identity, value)}
                  onToggleMic={toggleLocalMic}
                  micDisabled={!props.audioAllowed}
                  programMuted={micMuted}
                  producerMuted={producerMuted.has(participant.identity)}
                  onToggleProgram={() => void toggleProgramMute(participant.identity, micMuted)}
                  pending={pending.has(participant.identity)}
                />
              </div>
            );
          })}
        </div>
      )}

      <div className="studio-mixer-legend" aria-hidden>
        <span>
          <i className="g" /> -18 dBFS
        </span>
        <span>
          <i className="y" /> -6
        </span>
        <span>
          <i className="r" /> 0
        </span>
        <span>{t('studio.mixer.legend')}</span>
      </div>
      <p className="muted small-print">{t('studio.mixer.remoteHint')}</p>
    </div>
  );
}
