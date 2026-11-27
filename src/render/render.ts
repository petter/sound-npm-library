/** `render`: from a described sound to samples. Pure, deterministic, and the same everywhere. */

import { describeNode } from "../ir.ts";
import type { Sound } from "../sound.ts";
import { isSignal, isSound } from "../sound.ts";
import { checkNumber } from "../validate.ts";
import { Engine } from "./engine.ts";
import { resolve } from "./resolve.ts";

export interface RenderOptions {
  /** Samples per second. Default 44100. */
  readonly sampleRate?: number;
  /** Which roll of the random values to render. Default 0. The same seed gives the same samples. */
  readonly seed?: number;
  /** 1 or 2. Default: what the sound needs (2 once anything is panned or reverberated). */
  readonly channels?: 1 | 2;
  /** The longest sound allowed, in seconds. Default 60. */
  readonly maxSeconds?: number;
}

/** A rendered sound: plain samples, ready to play, save or measure. */
export interface AudioData {
  readonly sampleRate: number;
  /** One `Float32Array` per channel. Samples may go beyond ±1: nothing is limited here. */
  readonly channels: readonly Float32Array[];
  /** Seconds that sequencing sees. */
  readonly body: number;
  /** Seconds that ring on after the body. */
  readonly tail: number;
  readonly seed: number;
  /** Notes from the renderer, such as a frequency that had to be clamped. */
  readonly warnings: readonly string[];
}

/** The longest tail allowed, in seconds. */
const LONGEST_TAIL = 10;

function round(seconds: number): string {
  return String(Math.round(seconds * 10) / 10);
}

/** Whether `value` is already rendered audio rather than a sound to render. */
function isAudioData(value: unknown): value is AudioData {
  return (
    typeof value === "object" && value !== null && "channels" in value && "sampleRate" in value
  );
}

/**
 * Computes the samples of a sound.
 *
 * ```ts
 * const audio = render(sine("A4").pluck(0.3), { seed: 1 });
 * ```
 */
export function render(sound: Sound, options: RenderOptions = {}): AudioData {
  const given: unknown = sound;
  if (isSignal(given)) {
    throw new TypeError(`${describeNode(given.ir)} never ends: add .pluck(), .env() or .for()`);
  }
  if (!isSound(given)) {
    throw new TypeError("render takes a Sound: build one with sine(), noise(), mix() and friends");
  }
  const { sampleRate = 44_100, seed = 0, channels, maxSeconds = 60 } = options;
  checkNumber("sampleRate", sampleRate);
  checkNumber("seed", seed);
  checkNumber("maxSeconds", maxSeconds);
  if (sampleRate < 3000 || sampleRate > 384_000) {
    throw new RangeError(`sampleRate must be between 3000 and 384000, got ${sampleRate}`);
  }
  if (channels !== undefined && channels !== 1 && channels !== 2) {
    throw new RangeError(`channels must be 1 or 2, got ${String(channels)}`);
  }

  const root = resolve(sound.ir, seed);
  if (root.tail > LONGEST_TAIL) {
    throw new RangeError(
      `tail is ${round(root.tail)} s: shorten the reverb decay or delay, or add .for()`,
    );
  }
  if (root.body + root.tail > maxSeconds) {
    throw new RangeError(
      `sound is ${round(root.body + root.tail)} s, over the ${maxSeconds} s limit: shorten it or pass { maxSeconds }`,
    );
  }

  const engine = new Engine(sampleRate);
  let buffer = engine.renderRoot(root);
  // The end of a tail fades to zero, after everything else has been applied to it.
  const fade = Math.min(Math.round(0.01 * sampleRate), Math.round(root.tail * sampleRate));
  for (const channel of buffer) {
    const length = Math.min(fade, channel.length);
    for (let i = 0; i < length; i++) {
      const index = channel.length - length + i;
      channel[index] = (channel[index] ?? 0) * (1 - (i + 1) / length);
    }
  }
  const [left, right] = buffer;
  if (channels === 2 && left && !right) buffer = [left, left.slice()];
  if (channels === 1 && left && right)
    buffer = [left.map((sample, i) => (sample + (right[i] ?? 0)) / 2)];
  return {
    sampleRate,
    channels: buffer,
    body: root.body,
    tail: root.tail,
    seed,
    warnings: [...engine.warnings],
  };
}

/** Renders a sound, or passes already rendered audio through. */
export function toAudio(input: Sound | AudioData, options?: RenderOptions): AudioData {
  return isAudioData(input) ? input : render(input, options);
}
