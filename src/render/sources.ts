/** Oscillators and noise: where every sound starts. */

import type { NoiseColor, Wave } from "../ir.ts";
import type { Evaluated } from "./params.ts";
import { at } from "./params.ts";
import { stream } from "./rng.ts";

const TAU = Math.PI * 2;

/** The highest frequency rendered, as a share of the sample rate: a little under Nyquist. */
export const CEILING = 0.45;

/** Smooths the step of a saw or square (`t` is the phase, `dt` the phase step per sample). */
function polyBlep(t: number, dt: number): number {
  if (t < dt) {
    const x = t / dt;
    return x + x - x * x - 1;
  }
  if (t > 1 - dt) {
    const x = (t - 1) / dt;
    return x * x + x + x + 1;
  }
  return 0;
}

/** Smooths the corner of a triangle the same way. */
function polyBlamp(t: number, dt: number): number {
  if (t < dt) {
    const x = t / dt - 1;
    return (-1 / 3) * x * x * x;
  }
  if (t > 1 - dt) {
    const x = (t - 1) / dt + 1;
    return (1 / 3) * x * x * x;
  }
  return 0;
}

function frac(x: number): number {
  return x - Math.floor(x);
}

export interface Tone {
  readonly samples: Float32Array;
  /** Whether any frequency had to be pulled down to the ceiling. */
  readonly clamped: boolean;
}

/**
 * An oscillator. Phase starts at 0 and accumulates per sample, so a moving pitch never
 * clicks. Saw and square are band-limited with PolyBLEP, triangle with PolyBLAMP.
 */
export function oscillator(wave: Wave, freq: Evaluated, count: number, rate: number): Tone {
  const samples = new Float32Array(count);
  const limit = CEILING;
  let clamped = false;
  let phase = 0;
  for (let i = 0; i < count; i++) {
    let dt = at(freq, i) / rate;
    if (dt > limit) {
      dt = limit;
      clamped = true;
    } else if (!(dt > 0)) {
      dt = 0;
    }
    switch (wave) {
      case "sine":
        samples[i] = Math.sin(TAU * phase);
        break;
      case "saw": {
        // Starts mid-ramp, at zero.
        const p = frac(phase + 0.5);
        samples[i] = 2 * p - 1 - polyBlep(p, dt);
        break;
      }
      case "square":
        samples[i] = (phase < 0.5 ? 1 : -1) + polyBlep(phase, dt) - polyBlep(frac(phase + 0.5), dt);
        break;
      case "triangle": {
        // Starts at zero, rising: the trough is at p = 0 and the peak at p = 0.5.
        const p = frac(phase + 0.25);
        const naive = 1 - 4 * Math.abs(p - 0.5);
        samples[i] = naive + 8 * dt * (polyBlamp(p, dt) - polyBlamp(frac(p + 0.5), dt));
        break;
      }
    }
    phase += dt;
    if (phase >= 1) phase -= 1;
  }
  return { samples, clamped };
}

/** Scales pink and brown noise to the loudness (RMS) of white. Pinned by a test. */
const PINK_LEVEL = 0.331;
const BROWN_LEVEL = 11.15;

/**
 * Noise, always read from the start of its stream. White is uniform in [−1, 1); pink uses
 * Paul Kellet's filter; brown is a leaky integrator with its DC removed.
 */
export function noise(color: NoiseColor, seed: number, count: number): Float32Array {
  const next = stream(seed);
  const samples = new Float32Array(count);
  if (color === "white") {
    for (let i = 0; i < count; i++) samples[i] = next() * 2 - 1;
    return samples;
  }
  if (color === "pink") {
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < count; i++) {
      const white = next() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      samples[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * PINK_LEVEL;
      b6 = white * 0.115926;
    }
    return samples;
  }
  let level = 0;
  let before = 0;
  let out = 0;
  for (let i = 0; i < count; i++) {
    level = (level + 0.02 * (next() * 2 - 1)) / 1.02;
    out = level - before + 0.995 * out;
    before = level;
    samples[i] = out * BROWN_LEVEL;
  }
  return samples;
}
