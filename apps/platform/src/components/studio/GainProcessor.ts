'use client';

import type { AudioProcessorOptions, Track, TrackProcessor } from 'livekit-client';

/**
 * Applies the studio fader to the published microphone. LiveKit swaps the outgoing track for
 * `processedTrack`, so the gain reaches the program and the recording, not just the local meter.
 */
export class GainProcessor implements TrackProcessor<Track.Kind.Audio, AudioProcessorOptions> {
  readonly name = 'impa-mic-gain';
  processedTrack?: MediaStreamTrack;
  private value: number;
  private context?: AudioContext;
  private source?: MediaStreamAudioSourceNode;
  private gain?: GainNode;
  private destination?: MediaStreamAudioDestinationNode;

  constructor(value: number) {
    this.value = value;
  }

  setGain(value: number) {
    this.value = value;
    if (!this.gain || !this.context) return;
    try {
      this.gain.gain.setTargetAtTime(value, this.context.currentTime, 0.02);
    } catch {
      this.gain.gain.value = value;
    }
  }

  async init(options: AudioProcessorOptions): Promise<void> {
    this.context = options.audioContext;
    this.source = options.audioContext.createMediaStreamSource(new MediaStream([options.track]));
    this.gain = options.audioContext.createGain();
    this.gain.gain.value = this.value;
    this.destination = options.audioContext.createMediaStreamDestination();
    this.source.connect(this.gain);
    this.gain.connect(this.destination);
    this.processedTrack = this.destination.stream.getAudioTracks()[0];
    if (options.audioContext.state === 'suspended') {
      await options.audioContext.resume().catch(() => undefined);
    }
  }

  async restart(options: AudioProcessorOptions): Promise<void> {
    await this.destroy();
    await this.init(options);
  }

  async destroy(): Promise<void> {
    this.source?.disconnect();
    this.gain?.disconnect();
    this.destination?.disconnect();
    this.processedTrack?.stop();
    this.source = undefined;
    this.gain = undefined;
    this.destination = undefined;
    this.processedTrack = undefined;
  }
}
