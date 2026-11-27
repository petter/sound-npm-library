/**
 * The level curves of the shapers: what makes an endless signal a finite sound. Each curve
 * is `total` samples long, but only its first `count` are computed: a shaper inside a
 * shorter one never renders what will be cut off.
 */

/** The fade that brings a curve to exactly zero over its last 5 ms, or last 10% if shorter. */
function closing(index: number, total: number, rate: number): number {
  if (index >= total - 1) return 0;
  const length = Math.min(Math.round(0.005 * rate), Math.floor(total / 10));
  return index >= total - length ? (total - 1 - index) / length : 1;
}

/** A fall that covers 60 dB of the way from `from` to `to` in `length` samples. */
function fall(from: number, to: number, index: number, length: number): number {
  return to + (from - to) * 10 ** ((-3 * index) / length);
}

/** A strike: a linear rise over `attack` seconds, then a fall of 60 dB over `decay`. */
export function pluckCurve(
  total: number,
  count: number,
  attack: number,
  decay: number,
  rate: number,
): Float32Array {
  const curve = new Float32Array(count);
  const rise = attack * rate;
  const drop = Math.max(1, decay * rate);
  for (let i = 0; i < count; i++) {
    curve[i] = (i < rise ? i / rise : fall(1, 0, i - rise, drop)) * closing(i, total, rate);
  }
  return curve;
}

export interface Stages {
  readonly attack: number;
  readonly decay: number;
  readonly sustain: number;
  readonly hold: number;
  readonly release: number;
}

/** Rise to 1, fall to the sustain level, hold it, fall to silence. */
export function envCurve(total: number, count: number, stages: Stages, rate: number): Float32Array {
  const curve = new Float32Array(count);
  const rise = stages.attack * rate;
  const drop = stages.decay * rate;
  const held = stages.hold * rate;
  const release = Math.max(1, stages.release * rate);
  const { sustain } = stages;
  for (let i = 0; i < count; i++) {
    let level: number;
    if (i < rise) level = i / rise;
    else if (i < rise + drop) level = fall(1, sustain, i - rise, drop);
    else if (i < rise + drop + held) level = sustain;
    else level = fall(sustain, 0, i - rise - drop - held, release);
    curve[i] = level * closing(i, total, rate);
  }
  return curve;
}

/** Flat, with fades of 5 ms (or half the length, if shorter) at both ends. */
export function gateCurve(total: number, count: number, rate: number): Float32Array {
  const curve = new Float32Array(count);
  const fade = Math.min(Math.round(0.005 * rate), Math.floor(total / 2));
  // A sound of one sample has no room for a fade: it is silent rather than a click.
  if (fade === 0) return curve;
  for (let i = 0; i < count; i++) curve[i] = Math.min(1, i / fade, (total - 1 - i) / fade);
  return curve;
}
