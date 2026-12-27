import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NoiseFilter, supportsNoiseFilter } from '@/lib/noise-filter';

const lib = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('@workadventure/noise-suppression/deepfilternet', () => ({
  DEEPFILTERNET_SAMPLE_RATE: 48000,
  createDeepFilterNetAudioWorklet: lib.create,
}));

const clean = { stop: vi.fn() };
const contexts: FakeContext[] = [];
let resume: () => Promise<void>;

class FakeContext {
  state = 'running';
  onstatechange: (() => void) | null = null;
  sources: { connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }[] = [];
  resume = vi.fn(() => resume());
  close = vi.fn(async () => {
    this.state = 'closed';
  });
  constructor(readonly options: { sampleRate: number }) {
    contexts.push(this);
  }
  createMediaStreamDestination() {
    return { stream: { getAudioTracks: () => [clean] } };
  }
  createMediaStreamSource() {
    const source = { connect: vi.fn(), disconnect: vi.fn() };
    this.sources.push(source);
    return source;
  }
}

const track = {} as MediaStreamTrack;
let worklet: { node: { connect: ReturnType<typeof vi.fn> }; ready: Promise<unknown>; dispose: () => void };

beforeEach(() => {
  contexts.length = 0;
  clean.stop.mockClear();
  resume = async () => undefined;
  worklet = { node: { connect: vi.fn() }, ready: Promise.resolve(), dispose: vi.fn() };
  lib.create.mockReset().mockImplementation(async () => worklet);
  vi.stubGlobal('AudioContext', FakeContext);
  vi.stubGlobal('AudioWorkletNode', class {});
  vi.stubGlobal('MediaStream', class {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('noise filter', () => {
  it('knows when the browser cannot run it', () => {
    expect(supportsNoiseFilter()).toBe(true);
    vi.stubGlobal('AudioWorkletNode', undefined);
    expect(supportsNoiseFilter()).toBe(false);
  });

  it('publishes the clean track and follows a microphone change in the same graph', async () => {
    const slow = vi.fn();
    const filter = new NoiseFilter(slow);
    await filter.init({ track });
    expect(filter.processedTrack).toBe(clean);
    expect(contexts[0].options.sampleRate).toBe(48000);
    lib.create.mock.calls[0][1].onOverload();
    expect(slow).toHaveBeenCalledWith('slow');
    await filter.restart({ track });
    expect(contexts).toHaveLength(1);
    expect(contexts[0].sources[0].disconnect).toHaveBeenCalled();
    expect(contexts[0].sources[1].connect).toHaveBeenCalledWith(worklet.node);
    await filter.destroy();
    expect(worklet.dispose).toHaveBeenCalled();
    expect(clean.stop).toHaveBeenCalled();
    expect(contexts[0].state).toBe('closed');
    expect(filter.processedTrack).toBeUndefined();
  });

  it('wakes the context up when the system suspends it', async () => {
    const filter = new NoiseFilter(vi.fn());
    await filter.init({ track });
    contexts[0].resume.mockClear();
    contexts[0].state = 'suspended';
    contexts[0].onstatechange?.();
    expect(contexts[0].resume).toHaveBeenCalled();
  });

  it('asks to be taken off when the context does not come back, so nobody stays silent', async () => {
    const problem = vi.fn();
    const filter = new NoiseFilter(problem);
    await filter.init({ track });
    vi.useFakeTimers();
    resume = () => new Promise(() => undefined);
    contexts[0].state = 'suspended';
    contexts[0].onstatechange?.();
    await vi.advanceTimersByTimeAsync(3000);
    expect(problem).toHaveBeenCalledWith('failed');
  });

  it('waits for the model when the microphone changes while it loads', async () => {
    let ready = () => {};
    worklet.ready = new Promise<void>((done) => {
      ready = done;
    });
    const filter = new NoiseFilter(vi.fn());
    const first = filter.init({ track });
    const change = filter.restart({ track });
    ready();
    await Promise.all([first, change]);
    expect(contexts).toHaveLength(1);
    expect(contexts[0].sources).toHaveLength(2);
  });

  it('gives up without a track, leaving the raw microphone, when the model does not load', async () => {
    worklet.ready = Promise.reject(new Error('no model'));
    const filter = new NoiseFilter(vi.fn());
    await expect(filter.init({ track })).rejects.toThrow('no model');
    expect(filter.processedTrack).toBeUndefined();
    expect(contexts[0].state).toBe('closed');
  });

  it('does not publish a context suspended while the model loaded', async () => {
    let ready = () => {};
    worklet.ready = new Promise<void>((done) => {
      ready = done;
    });
    const filter = new NoiseFilter(vi.fn());
    const started = expect(filter.init({ track })).rejects.toThrow('did not come back');
    await vi.waitFor(() => expect(lib.create).toHaveBeenCalled());
    resume = async () => Promise.reject(new Error('did not come back'));
    contexts[0].state = 'suspended';
    ready();
    await started;
    expect(filter.processedTrack).toBeUndefined();
  });

  it('gives up when the model never finishes loading, so the microphone is not locked', async () => {
    vi.useFakeTimers();
    worklet.ready = new Promise(() => undefined);
    const filter = new NoiseFilter(vi.fn());
    const failed = expect(filter.init({ track })).rejects.toThrow('too long');
    await vi.advanceTimersByTimeAsync(30_000);
    await failed;
    expect(worklet.dispose).toHaveBeenCalledTimes(1);
    expect(contexts[0].state).toBe('closed');
  });

  it('leaves nothing running when it is destroyed while the library loads', async () => {
    const filter = new NoiseFilter(vi.fn());
    const started = expect(filter.init({ track })).rejects.toThrow('destroyed');
    await filter.destroy();
    await started;
    expect(contexts).toHaveLength(0);
  });

  it('does not come back when it is destroyed while a microphone change waits', async () => {
    const filter = new NoiseFilter(vi.fn());
    const started = expect(filter.init({ track })).rejects.toThrow('destroyed');
    const restarted = filter.restart({ track });
    await filter.destroy();
    await Promise.all([started, restarted]);
    expect(contexts).toHaveLength(0);
  });

  it('disposes a model that finishes loading after it was destroyed', async () => {
    let ready = () => {};
    worklet.ready = new Promise<void>((done) => {
      ready = done;
    });
    const filter = new NoiseFilter(vi.fn());
    const started = expect(filter.init({ track })).rejects.toThrow('destroyed');
    await vi.waitFor(() => expect(lib.create).toHaveBeenCalled());
    await filter.destroy();
    ready();
    await started;
    expect(worklet.dispose).toHaveBeenCalledTimes(1);
    expect(contexts[0].state).toBe('closed');
    expect(filter.processedTrack).toBeUndefined();
  });

  it('gives up when the audio context never starts, instead of publishing silence', async () => {
    vi.useFakeTimers();
    resume = () => new Promise(() => undefined);
    const filter = new NoiseFilter(vi.fn());
    const failed = expect(filter.init({ track })).rejects.toThrow('did not start');
    await vi.advanceTimersByTimeAsync(3000);
    await failed;
    expect(contexts[0].state).toBe('closed');
  });
});
