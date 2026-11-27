/** Filters, drive, delay, reverb and pan, each on plain sample arrays. */

import type { FilterType } from "../ir.ts";
import type { Evaluated } from "./params.ts";
import { at } from "./params.ts";
import { CEILING } from "./sources.ts";

/** One or two channels of equal length. */
export type Buffer = readonly Float32Array[];

/** The lowest filter frequency rendered, in Hz. */
const FILTER_FLOOR = 10;

/**
 * A state-variable filter in trapezoidal form (Simper). It stays stable while its frequency
 * is swept every sample. Q is linear for every type; the bandpass has unity gain at its centre.
 */
export function filter(
  input: Float32Array,
  type: FilterType,
  freq: Evaluated,
  q: Evaluated,
  rate: number,
): Float32Array {
  const out = new Float32Array(input.length);
  const fixed = typeof freq === "number" && typeof q === "number";
  const top = CEILING * rate;
  let ic1 = 0;
  let ic2 = 0;
  let k = 0;
  let a1 = 0;
  let a2 = 0;
  let a3 = 0;
  for (let i = 0; i < input.length; i++) {
    if (i === 0 || !fixed) {
      const cutoff = Math.min(top, Math.max(FILTER_FLOOR, at(freq, i)));
      const g = Math.tan((Math.PI * cutoff) / rate);
      // Q is the gain at the cutoff; below a billionth it is silence, and 1 / Q would overflow.
      k = Math.min(1 / at(q, i), 1e9);
      a1 = 1 / (1 + g * (g + k));
      a2 = g * a1;
      a3 = g * a2;
    }
    const v0 = input[i] ?? 0;
    const v3 = v0 - ic2;
    const v1 = a1 * ic1 + a2 * v3;
    const v2 = ic2 + a2 * ic1 + a3 * v3;
    ic1 = 2 * v1 - ic1;
    ic2 = 2 * v2 - ic2;
    out[i] = type === "lowpass" ? v2 : type === "bandpass" ? k * v1 : v0 - k * v1 - v2;
  }
  return out;
}

/** Soft clipping. The curve tends to the input itself as `amount` tends to 0. */
export function drive(input: Float32Array, amount: number): Float32Array {
  const g = amount * 16;
  if (g < 1e-6) return input;
  const out = new Float32Array(input.length);
  const scale = 1 / Math.tanh(g);
  for (let i = 0; i < input.length; i++) out[i] = Math.tanh(g * (input[i] ?? 0)) * scale;
  return out;
}

export interface Echoes {
  readonly time: number;
  readonly feedback: number;
  readonly mix: number;
  /** How many echoes are loud enough to keep. */
  readonly count: number;
}

/** The most sample additions spent placing echoes one by one. */
const ECHO_BUDGET = 1e8;

/**
 * Echoes: echo k arrives k × `time` after the input with gain mix × feedback^(k−1), up to
 * `count` of them. Each is placed from its own offset, so rounding to whole samples never
 * adds up. At most `limit` samples are made.
 */
export function delay(
  input: Float32Array,
  echoes: Echoes,
  rate: number,
  limit: number,
): Float32Array {
  const { time, feedback, mix, count } = echoes;
  const offsetOf = (echo: number): number => Math.round(echo * time * rate);
  const length = Math.min(limit, input.length + offsetOf(count));
  const out = new Float32Array(length);
  out.set(input.length > length ? input.subarray(0, length) : input);
  if (input.length === 0 || count === 0) return out;
  if (count * input.length > ECHO_BUDGET) {
    // Thousands of echoes a few samples apart: a comb filter. Run it as one, in a single
    // pass, with the delay rounded to whole samples. Feeding the wet signal back would ring
    // for ever; taking each input out again once its last echo has sounded stops it where
    // the echoes stop.
    const step = Math.max(1, Math.round(time * rate));
    const last = (count + 1) * step;
    const expired = feedback ** count;
    const wet = new Float64Array(length);
    for (let i = step; i < length; i++) {
      const echo =
        (input[i - step] ?? 0) + feedback * (wet[i - step] ?? 0) - expired * (input[i - last] ?? 0);
      wet[i] = echo;
      out[i] = (out[i] ?? 0) + mix * echo;
    }
    return out;
  }
  let gain = mix;
  for (let echo = 1; echo <= count; echo++) {
    const offset = offsetOf(echo);
    if (offset >= length) break;
    const span = Math.min(input.length, length - offset);
    for (let i = 0; i < span; i++)
      out[offset + i] = (out[offset + i] ?? 0) + (input[i] ?? 0) * gain;
    gain *= feedback;
  }
  return out;
}

/** Seconds each of the eight delay lines holds: fixed, so the room is the same at any sample rate. */
const LINES = [0.0297, 0.0371, 0.0411, 0.0437, 0.0533, 0.0617, 0.0683, 0.0797];
/** Makes steady white noise as loud wet as dry at the default decay. Pinned by a test. */
const WET_LEVEL = 0.45;

/**
 * A room: an eight-line feedback delay network with a Householder matrix. `decay` is the
 * time to fall by 60 dB; `damp` sets how fast the highs die. Mono or stereo in, stereo out.
 * At most `limit` samples are made.
 */
export function reverb(
  input: Buffer,
  mix: number,
  decay: number,
  damp: number,
  rate: number,
  limit: number,
): Buffer {
  const left = input[0] ?? new Float32Array(0);
  const right = input[1] ?? left;
  const length = Math.min(limit, left.length + Math.round(decay * rate));
  const outLeft = new Float32Array(length);
  const outRight = new Float32Array(length);

  const count = LINES.length;
  const sizes = LINES.map((seconds) => Math.max(1, Math.round(seconds * rate)));
  const lines = sizes.map((size) => new Float32Array(size));
  const gains = LINES.map((seconds) => 10 ** ((-3 * seconds) / decay));
  const heads = new Int32Array(count);
  const lows = new Float64Array(count);
  const taps = new Float64Array(count);
  const cutoff = Math.min(CEILING * rate, 20_000 * (1000 / 20_000) ** damp);
  const smooth = 1 - Math.exp((-2 * Math.PI * cutoff) / rate);
  const dry = 1 - mix;
  const wet = mix * WET_LEVEL;

  for (let i = 0; i < length; i++) {
    const inLeft = left[i] ?? 0;
    const inRight = right[i] ?? 0;
    let sum = 0;
    let wetLeft = 0;
    let wetRight = 0;
    for (let line = 0; line < count; line++) {
      const tap = lines[line]?.[heads[line] ?? 0] ?? 0;
      const sign = line & 2 ? -1 : 1;
      if (line & 1) wetRight += tap * sign;
      else wetLeft += tap * sign;
      const low = (lows[line] ?? 0) + smooth * (tap - (lows[line] ?? 0));
      lows[line] = low;
      const fed = low * (gains[line] ?? 0);
      taps[line] = fed;
      sum += fed;
    }
    const spread = (2 / count) * sum;
    for (let line = 0; line < count; line++) {
      const buffer = lines[line];
      const head = heads[line] ?? 0;
      if (buffer) buffer[head] = (line & 1 ? inRight : inLeft) + (taps[line] ?? 0) - spread;
      heads[line] = head + 1 === (sizes[line] ?? 1) ? 0 : head + 1;
    }
    outLeft[i] = dry * inLeft + wet * wetLeft;
    outRight[i] = dry * inRight + wet * wetRight;
  }
  return [outLeft, outRight];
}

const QUARTER = Math.PI / 4;
const HALF = Math.PI / 2;

/**
 * Pan. Mono in: equal power with unity at the centre, so `pan(0)` changes nothing and a
 * hard pan is +3 dB on one side. Stereo in: the Web Audio `StereoPannerNode` rule.
 */
export function pan(input: Buffer, position: Evaluated): Buffer {
  const left = input[0] ?? new Float32Array(0);
  const right = input[1];
  const outLeft = new Float32Array(left.length);
  const outRight = new Float32Array(left.length);
  for (let i = 0; i < left.length; i++) {
    const p = Math.min(1, Math.max(-1, at(position, i)));
    const l = left[i] ?? 0;
    if (!right) {
      const angle = (p + 1) * QUARTER;
      outLeft[i] = Math.SQRT2 * Math.cos(angle) * l;
      outRight[i] = Math.SQRT2 * Math.sin(angle) * l;
      continue;
    }
    const r = right[i] ?? 0;
    if (p <= 0) {
      const angle = (p + 1) * HALF;
      outLeft[i] = l + r * Math.cos(angle);
      outRight[i] = r * Math.sin(angle);
    } else {
      const angle = p * HALF;
      outLeft[i] = l * Math.cos(angle);
      outRight[i] = r + l * Math.sin(angle);
    }
  }
  return [outLeft, outRight];
}
