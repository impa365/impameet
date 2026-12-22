import type { AudioProcessorOptions, Track, TrackProcessor } from 'livekit-client';

/**
 * Microphone noise filter (DeepFilterNet 3): coughs, traffic, typing and knocks are removed in
 * the browser of who speaks, before the sound reaches the room, so neither people nor the AI hear
 * them. The browser's own noise suppression mostly handles steady noise. It keeps voices: someone
 * talking nearby still goes through. The model is served by this platform, no third party.
 */

/** A context that never starts would publish silence; past this the raw microphone stays. */
const START_TIMEOUT_MS = 3000;
/** The microphone cannot be switched while the model (about 12 MB) loads, so a stuck network gives up. */
const LOAD_TIMEOUT_MS = 30_000;

/** Two speech frames in a row open the gate, so a single keystroke does not. */
const FILTER_OPTIONS = { speechAttenuationDb: 35, pauseAttenuationDb: 60, minSpeechFrames: 2 } as const;

export function supportsNoiseFilter(): boolean {
  return (
    typeof AudioContext !== 'undefined' &&
    typeof AudioWorkletNode !== 'undefined' &&
    typeof WebAssembly !== 'undefined'
  );
}

async function within<T>(work: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

const running = (context: AudioContext) =>
  within(context.resume(), START_TIMEOUT_MS, 'audio context did not start');

/**
 * Any failure in `init` rejects after releasing everything, and LiveKit then keeps publishing
 * the raw microphone.
 */
export class NoiseFilter implements TrackProcessor<Track.Kind.Audio, AudioProcessorOptions> {
  readonly name = 'impa-noise-filter';
  processedTrack?: MediaStreamTrack;
  private context?: AudioContext;
  private source?: MediaStreamAudioSourceNode;
  private worklet?: { node: AudioWorkletNode; dispose(): void };
  private starting?: Promise<void>;
  /** Grows on every start and destroy: a start that is no longer the last one gives up. */
  private generation = 0;

  /**
   * `onProblem`: the caller must take the filter off, so the raw microphone goes on. 'slow': this
   * machine cannot keep up. 'failed': the system stopped the sound and it did not come back.
   */
  constructor(private readonly onProblem: (problem: 'slow' | 'failed') => void) {}

  init = async ({ track }: Pick<AudioProcessorOptions, 'track'>): Promise<void> => {
    this.starting = this.start(track);
    try {
      await this.starting;
    } finally {
      this.starting = undefined;
    }
  };

  private async start(track: MediaStreamTrack): Promise<void> {
    const generation = ++this.generation;
    const stopIfDestroyed = () => {
      if (generation !== this.generation) throw new Error('noise filter destroyed while starting');
    };
    const lib = await within(
      import('@workadventure/noise-suppression/deepfilternet'),
      LOAD_TIMEOUT_MS,
      'noise filter took too long to load',
    );
    stopIfDestroyed();
    // The model runs at 48 kHz only, so it cannot share the room's context.
    const context = new AudioContext({
      sampleRate: lib.DEEPFILTERNET_SAMPLE_RATE,
      latencyHint: 'interactive',
    });
    this.context = context;
    try {
      await running(context);
      const load = async () => {
        const worklet = await lib.createDeepFilterNetAudioWorklet(context, {
          ...FILTER_OPTIONS,
          onOverload: () => this.onProblem('slow'),
        });
        if (generation !== this.generation) worklet.dispose();
        stopIfDestroyed();
        this.worklet = worklet; // from here on `destroy` disposes it, loaded or not
        await worklet.ready;
        stopIfDestroyed();
        return worklet;
      };
      const worklet = await within(load(), LOAD_TIMEOUT_MS, 'noise filter took too long to load');
      const destination = context.createMediaStreamDestination();
      worklet.node.connect(destination);
      this.connect(track);
      // A phone call or a locked screen suspends the context, and the person would go silent.
      context.onstatechange = () => {
        if (context.state === 'running' || context.state === 'closed') return;
        running(context).catch(() => {
          if (this.context === context && context.state !== 'running') this.onProblem('failed');
        });
      };
      // Suspended while the model loaded, before anyone was listening for it.
      if (context.state !== 'running') await running(context);
      stopIfDestroyed();
      this.processedTrack = destination.stream.getAudioTracks()[0];
    } catch (err) {
      // Destroyed meanwhile: what `destroy` released, or a newer start, is not ours to touch.
      if (generation === this.generation) await this.destroy();
      throw err;
    }
  }

  /** Another microphone was picked: same graph, new input. */
  restart = async ({ track }: Pick<AudioProcessorOptions, 'track'>): Promise<void> => {
    const generation = this.generation;
    await this.starting?.catch(() => undefined);
    if (generation !== this.generation) return; // destroyed, or it failed, while starting
    if (this.context && this.worklet) this.connect(track);
    else await this.init({ track });
  };

  destroy = async (): Promise<void> => {
    this.generation++;
    const { context, source, worklet } = this;
    this.context = this.source = this.worklet = undefined;
    this.processedTrack?.stop();
    this.processedTrack = undefined;
    source?.disconnect();
    worklet?.dispose();
    if (context && context.state !== 'closed') {
      context.onstatechange = null;
      await context.close().catch(() => undefined);
    }
  };

  private connect(track: MediaStreamTrack): void {
    if (!this.context || !this.worklet) return;
    const next = this.context.createMediaStreamSource(new MediaStream([track]));
    this.source?.disconnect();
    next.connect(this.worklet.node);
    this.source = next;
  }
}
