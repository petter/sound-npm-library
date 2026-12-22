/**
 * Rendering and playing. A sound is rendered once per seed and kept; what plays is exactly
 * that render, the same samples its snapshot and its download hold.
 */

import { useEffect, useState } from "preact/hooks";
import type { Analysis, AudioData, Sound } from "sound-npm-library";
import { analyze, render } from "sound-npm-library";
import { toAudioBuffer } from "sound-npm-library/web";

/** One render of a sound. Measuring it takes longer than rendering it, so it waits until asked. */
export interface Take {
  readonly audio: AudioData;
  readonly analysis: Analysis;
  readonly seconds: number;
}

const takes = new WeakMap<Sound, Map<string, Take>>();

/** The render of a sound for a seed. Throws what `render` throws: a sound too long, a tail too long. */
function takeOf(sound: Sound, seed: number, sampleRate: number): Take {
  let known = takes.get(sound);
  if (!known) takes.set(sound, (known = new Map()));
  const key = `${seed}@${sampleRate}`;
  let take = known.get(key);
  if (!take) {
    const audio = render(sound, { seed, sampleRate });
    const seconds = (audio.channels[0]?.length ?? 0) / audio.sampleRate;
    let analysis: Analysis | undefined;
    take = {
      audio,
      seconds,
      get analysis() {
        return (analysis ??= analyze(audio));
      },
    };
    known.set(key, take);
  }
  return take;
}

/** `takeOf`, with what went wrong as a value. */
export function tryTake(sound: Sound, seed: number, sampleRate: number): Take | Error {
  try {
    return takeOf(sound, seed, sampleRate);
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error));
  }
}

/** What is playing now. */
export interface Playing {
  /** Which sound and which version of it: what the caller passed to `play`. */
  readonly key: string;
  readonly seconds: number;
  readonly loop: boolean;
  /** The context's time at which the start of the sound was, or would have been. */
  readonly origin: number;
}

/** One sound at a time: playing another stops the one before. */
class Deck {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private source: AudioBufferSourceNode | null = null;
  private readonly buffers = new WeakMap<AudioData, AudioBuffer>();
  private readonly listeners = new Set<() => void>();
  private level = 0.8;
  private current: Playing | null = null;

  get playing(): Playing | null {
    return this.current;
  }

  /** Whether sound can start without a press: a browser lets a page play only after one. */
  get awake(): boolean {
    return this.context?.state === "running";
  }

  set volume(next: number) {
    this.level = Math.min(1, Math.max(0, next));
    if (this.context && this.master) {
      this.master.gain.setTargetAtTime(this.level, this.context.currentTime, 0.02);
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private changed(next: Playing | null): void {
    this.current = next;
    for (const listener of this.listeners) listener();
  }

  play(audio: AudioData, key: string, options: { loop?: boolean; from?: number } = {}): void {
    this.stop();
    if (!this.context) {
      this.context = new AudioContext({ latencyHint: "interactive" });
      this.master = this.context.createGain();
      this.master.gain.value = this.level;
      this.master.connect(this.context.destination);
    }
    const { context, master } = this;
    if (!master) return;
    void context.resume();
    let buffer = this.buffers.get(audio);
    if (!buffer) this.buffers.set(audio, (buffer = toAudioBuffer(context, audio)));
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = options.loop ?? false;
    source.connect(master);
    const from = Math.min(Math.max(0, options.from ?? 0), buffer.duration);
    source.start(0, from);
    source.addEventListener("ended", () => {
      if (this.source === source) {
        this.source = null;
        this.changed(null);
      }
    });
    this.source = source;
    this.changed({
      key,
      seconds: buffer.duration,
      loop: source.loop,
      origin: context.currentTime - from,
    });
  }

  stop(): void {
    const { source } = this;
    if (!source) return;
    this.source = null;
    try {
      source.stop();
    } catch {
      // Already stopped.
    }
    this.changed(null);
  }

  /** Seconds into the sound that is playing, or `null`. */
  position(): number | null {
    const { current, context } = this;
    if (!current || !context) return null;
    const elapsed = Math.max(0, context.currentTime - current.origin);
    if (current.loop) return current.seconds > 0 ? elapsed % current.seconds : 0;
    return Math.min(elapsed, current.seconds);
  }
}

export const deck: Deck = new Deck();

/** What is playing, for a component to follow. */
export function usePlaying(): Playing | null {
  const [playing, setPlaying] = useState(deck.playing);
  useEffect(() => deck.subscribe(() => setPlaying(deck.playing)), []);
  return playing;
}
