/** Values that vary per render (`rand`, `vary`) or move over time (`slide`, `curve`, `lfo`). */

import { built } from "./brand.ts";
import type {
  ChoiceIR,
  Curve,
  FreqValue,
  Lfo,
  LfoWave,
  RandIR,
  Random,
  Shape,
  Slide,
  VaryIR,
} from "./ir.ts";
import { isNoteName } from "./notes.ts";
import { checkNumber, checkWeights, isRandom } from "./validate.ts";

function refuseArithmetic(): never {
  throw new TypeError(
    "a random value can't be used in arithmetic: write vary(440, 0.05) or .tune(vary(1, 0.05))",
  );
}

/** Freezes a random leaf and makes `440 * leaf` throw instead of yielding NaN. */
function randomLeaf<T extends Random>(spec: T): T {
  return built(Object.defineProperty(spec, Symbol.toPrimitive, { value: refuseArithmetic }));
}

/**
 * A random number between `min` and `max`, rolled once per render.
 * The same object used in several places has the same value in each.
 */
export function rand(min: number, max: number): RandIR {
  checkNumber("rand min", min);
  checkNumber("rand max", max);
  if (min > max) throw new RangeError(`rand needs min ≤ max, got rand(${min}, ${max})`);
  return randomLeaf({ kind: "rand", min, max });
}

/**
 * `base × (1 ± amount)`, rolled once per render: `vary(1900, 0.08)`, or `vary(1, 0.08)` as
 * a ratio for `.tune()`.
 */
export function vary(base: number, amount: number): VaryIR {
  const given: unknown = base;
  if (typeof given === "string") {
    throw new TypeError(
      `vary takes a number as its base, got "${given}": write .tune(vary(1, ${amount}))`,
    );
  }
  checkNumber("vary base", base);
  checkNumber("vary amount", amount);
  if (amount < 0 || amount >= 1) {
    throw new RangeError(`vary amount must be at least 0 and below 1, got ${amount}`);
  }
  return randomLeaf({ kind: "vary", base, amount });
}

/** One of `options`, chosen once per render. The public name for this is `pick`. */
export function choice(options: readonly number[], weights?: unknown): ChoiceIR {
  if (options.length === 0) throw new TypeError("pick needs at least one option: pick([a, b])");
  for (const option of options) checkNumber("pick option", option);
  const frozen = Object.freeze([...options]);
  if (weights === undefined) return randomLeaf({ kind: "choice", options: frozen });
  checkWeights("pick", weights, options.length);
  return randomLeaf({ kind: "choice", options: frozen, weights: Object.freeze([...weights]) });
}

function checkValue(what: string, value: unknown): asserts value is FreqValue {
  if (typeof value === "number") checkNumber(what, value);
  else if (typeof value === "string") {
    if (!isNoteName(value)) {
      throw new TypeError(
        `${what}: "${value}" is not a note name: write a letter, an optional # or b, and an octave, like "C4"`,
      );
    }
  } else if (!isRandom(value)) {
    throw new TypeError(`${what} must be a number, a note name or a random value`);
  }
}

function checkShape(what: string, shape: unknown): asserts shape is Shape | undefined {
  if (shape !== undefined && shape !== "exp" && shape !== "linear") {
    throw new TypeError(`${what} shape must be "exp" or "linear", got ${JSON.stringify(shape)}`);
  }
}

/** Builds a slide from unchecked parts. `slide` and `fromJSON` both come through here. */
export function makeSlide<V>(from: V, to: V, over: unknown, shape: unknown): Slide<V> {
  checkValue("slide from", from);
  checkValue("slide to", to);
  checkShape("slide", shape);
  if (over !== undefined) {
    checkNumber("slide over", over);
    if (over < 0) throw new RangeError(`slide over must be at least 0 seconds, got ${over}`);
  }
  return built({
    kind: "slide",
    from,
    to,
    ...(over === undefined ? {} : { over }),
    ...(shape === undefined ? {} : { shape }),
  });
}

/** Builds a curve from unchecked parts. */
export function makeCurve<V>(points: readonly (readonly [unknown, V])[], shape: unknown): Curve<V> {
  if (!Array.isArray(points) || points.length === 0) {
    throw new TypeError("curve needs at least one [seconds, value] point");
  }
  checkShape("curve", shape);
  let previous = -Infinity;
  const checked = points.map((point) => {
    if (!isPair(point)) throw new TypeError("curve points must be [seconds, value] pairs");
    const [time, value] = point;
    checkNumber("curve time", time);
    if (time < 0) throw new RangeError(`curve times must be at least 0 seconds, got ${time}`);
    if (time <= previous)
      throw new RangeError(`curve times must increase: ${time} comes after ${previous}`);
    previous = time;
    const inner: unknown = value;
    checkValue("curve value", inner);
    return Object.freeze([time, value] as const);
  });
  return built({
    kind: "curve",
    points: Object.freeze(checked),
    ...(shape === undefined ? {} : { shape }),
  });
}

function isPair(value: unknown): boolean {
  return Array.isArray(value) && value.length === 2;
}

function isLfoWave(value: unknown): value is LfoWave {
  return value === "sine" || value === "triangle";
}

/** Builds an lfo from unchecked parts. */
export function makeLfo<V>(rate: unknown, from: V, to: V, wave: unknown, shape: unknown): Lfo<V> {
  checkNumber("lfo rate", rate);
  if (rate < 0) throw new RangeError(`lfo rate must be at least 0 Hz, got ${rate}`);
  checkValue("lfo from", from);
  checkValue("lfo to", to);
  checkShape("lfo", shape);
  if (!isLfoWave(wave)) {
    throw new TypeError(`lfo wave must be "sine" or "triangle", got ${JSON.stringify(wave)}`);
  }
  return built({
    kind: "lfo",
    rate,
    from,
    to,
    wave,
    ...(shape === undefined ? {} : { shape }),
  });
}

export interface SlideOptions {
  /** Seconds the slide takes. Default: the body of the sound it is in. */
  readonly over?: number;
  /** Default: `"exp"` for frequencies, `"linear"` for levels. */
  readonly shape?: Shape;
}

/**
 * A value that travels from `from` to `to`, then holds `to`. It starts when the node it is
 * on starts, and by default takes the whole body of the sound around it.
 */
export function slide<A extends FreqValue, B extends FreqValue>(
  from: A,
  to: B,
  options: SlideOptions = {},
): Slide<A | B> {
  return makeSlide<A | B>(from, to, options.over, options.shape);
}

export interface CurveOptions {
  /** Default: `"exp"` for frequencies, `"linear"` for levels. */
  readonly shape?: Shape;
}

/**
 * A value that follows breakpoints of `[seconds, value]`, counted from the start of the
 * node it is on. It holds the first value before the first point and the last after the last.
 */
export function curve<const P extends readonly (readonly [number, FreqValue])[]>(
  points: P,
  options: CurveOptions = {},
): Curve<P[number][1]> {
  return makeCurve<P[number][1]>(points, options.shape);
}

export interface LfoOptions<A, B = A> {
  /** One end of the swing. */
  readonly from: A;
  /** The other end of the swing. */
  readonly to: B;
  /** Default `"sine"`. */
  readonly wave?: LfoWave;
  /** Default: `"exp"` for frequencies (an even swing in pitch), `"linear"` for levels. */
  readonly shape?: Shape;
}

/**
 * A value that swings between `from` and `to`, `rate` times a second, starting at the
 * midpoint and rising. For vibrato, tremolo, sirens and wobble.
 */
export function lfo<A extends FreqValue, B extends FreqValue>(
  rate: number,
  options: LfoOptions<A, B>,
): Lfo<A | B> {
  if (typeof options !== "object" || options === null) {
    throw new TypeError("lfo needs its range: lfo(5, { from: 400, to: 800 })");
  }
  return makeLfo<A | B>(rate, options.from, options.to, options.wave ?? "sine", options.shape);
}

/** A ratio for `.tune()`: `cents(7)` is seven hundredths of a semitone up. */
export function cents(amount: number): number {
  checkNumber("cents", amount);
  return 2 ** (amount / 1200);
}

/** A ratio for `.tune()`: `semitones(12)` is an octave up. */
export function semitones(amount: number): number {
  checkNumber("semitones", amount);
  return 2 ** (amount / 12);
}

/** A linear gain from decibels: `db(-6)` is about 0.5. */
export function db(decibels: number): number {
  checkNumber("db", decibels);
  return 10 ** (decibels / 20);
}
