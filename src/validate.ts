/**
 * Checks made at the call that builds a node. Each is made over the whole interval a value
 * can take, so a random or moving value that could leave a slot's range fails here, at the
 * line that wrote it, with the fix in the message.
 */

import { isBuilt } from "./brand.ts";
import type { Freq, Level, Moving, Random, Scalar, Time } from "./ir.ts";
import { unreachable } from "./ir.ts";
import { hz, isNoteName } from "./notes.ts";

export interface Bounds {
  /** Lowest allowed value. */
  readonly min?: number;
  /** Highest allowed value. */
  readonly max?: number;
  /** Whether `min` itself is excluded. */
  readonly above?: boolean;
  /** Whether `max` itself is excluded. */
  readonly below?: boolean;
}

export function isRandom(value: unknown): value is Random {
  if (typeof value !== "object" || value === null || !("kind" in value)) return false;
  return value.kind === "rand" || value.kind === "vary" || value.kind === "choice";
}

export function isMoving(value: unknown): value is Moving<unknown> {
  if (typeof value !== "object" || value === null || !("kind" in value)) return false;
  return value.kind === "slide" || value.kind === "curve" || value.kind === "lfo";
}

function show(value: unknown): string {
  if (typeof value === "string") return `"${value}"`;
  if (typeof value === "number" || typeof value === "boolean" || value === undefined)
    return String(value);
  if (value === null) return "null";
  if (isRandom(value) || isMoving(value)) return `a ${value.kind}`;
  return Array.isArray(value) ? "an array" : "an object";
}

/** Throws unless `value` is a finite number. */
export function checkNumber(what: string, value: unknown): asserts value is number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new TypeError(`${what} must be a finite number, got ${show(value)}`);
  }
}

/** The lowest and highest a random leaf can roll. */
export function randomInterval(value: Random): readonly [number, number] {
  switch (value.kind) {
    case "rand":
      return [value.min, value.max];
    case "vary": {
      const a = value.base * (1 - value.amount);
      const b = value.base * (1 + value.amount);
      return [Math.min(a, b), Math.max(a, b)];
    }
    case "choice":
      return [Math.min(...value.options), Math.max(...value.options)];
    default:
      return unreachable(value);
  }
}

/**
 * Throws unless a random or moving value came from its builder. The builders check and
 * freeze what they make; data written out by hand has had neither.
 */
function requireBuilt(what: string, value: { readonly kind: string }, makers: string): void {
  if (!isBuilt(value)) {
    throw new TypeError(
      `${what}: a ${value.kind} is made with ${makers}, or read back with fromJSON()`,
    );
  }
}

/** The interval of a fixed value: a number, a random leaf, or (if allowed) a note name. */
function leafInterval(what: string, value: unknown, notes: boolean): readonly [number, number] {
  if (typeof value === "number") {
    checkNumber(what, value);
    return [value, value];
  }
  if (isRandom(value)) {
    requireBuilt(what, value, "rand(), vary() or pick()");
    return randomInterval(value);
  }
  if (typeof value === "string") {
    if (!notes) {
      throw new TypeError(
        `${what} can't be the note ${show(value)}: note names are only valid as frequencies`,
      );
    }
    if (!isNoteName(value)) {
      throw new TypeError(
        `${what}: ${show(value)} is not a note name: write a letter, an optional # or b, and an octave, like "C4"`,
      );
    }
    const pitch = hz(value);
    return [pitch, pitch];
  }
  throw new TypeError(
    `${what} must be a number${notes ? ", a note name" : ""} or a random value, got ${show(value)}`,
  );
}

function movingValues(value: Moving<unknown>): readonly unknown[] {
  switch (value.kind) {
    case "slide":
    case "lfo":
      return [value.from, value.to];
    case "curve":
      return value.points.map(([, v]) => v);
    default:
      return unreachable(value);
  }
}

function describeBounds({ min, max, above, below }: Bounds): string {
  const low = min === undefined ? "" : above ? `above ${min}` : `at least ${min}`;
  const high = max === undefined ? "" : below ? `below ${max}` : `at most ${max}`;
  return low && high ? `${low} and ${high}` : low || high;
}

function checkInterval(what: string, [low, high]: readonly [number, number], bounds: Bounds): void {
  const { min, max, above, below } = bounds;
  const tooLow = min !== undefined && (above ? low <= min : low < min);
  const tooHigh = max !== undefined && (below ? high >= max : high > max);
  if (tooLow || tooHigh) {
    const got = low === high ? String(low) : `${low} to ${high}`;
    throw new RangeError(`${what} must be ${describeBounds(bounds)}, got ${got}`);
  }
}

/** A number or a random value, within `bounds`. For times, amounts and mixes. */
export function checkScalar(
  what: string,
  value: unknown,
  bounds: Bounds = {},
): asserts value is Scalar {
  if (isMoving(value)) {
    throw new TypeError(
      `${what} can't be a ${value.kind}: it takes one number per render (a number, rand() or vary())`,
    );
  }
  checkInterval(what, leafInterval(what, value, false), bounds);
}

/** A time in seconds: never negative. */
export function checkTime(
  what: string,
  value: unknown,
  bounds: Bounds = { min: 0 },
): asserts value is Time {
  checkScalar(what, value, bounds);
}

interface SlotOptions {
  /** Whether note names are valid here. */
  readonly notes: boolean;
  /** The shape a moving value takes when it names none. */
  readonly shape: "exp" | "linear";
}

function checkSlot(what: string, value: unknown, bounds: Bounds, slot: SlotOptions): void {
  if (!isMoving(value)) {
    checkInterval(what, leafInterval(what, value, slot.notes), bounds);
    return;
  }
  requireBuilt(what, value, "slide(), curve() or lfo()");
  let low = Infinity;
  let high = -Infinity;
  for (const inner of movingValues(value)) {
    const [a, b] = leafInterval(`${what} (in ${value.kind})`, inner, slot.notes);
    low = Math.min(low, a);
    high = Math.max(high, b);
  }
  checkInterval(what, [low, high], bounds);
  if ((value.shape ?? slot.shape) === "exp" && low <= 0) {
    throw new RangeError(
      `${what}: a ${value.kind} with shape "exp" needs every value above 0, got ${low}: pass { shape: "linear" }`,
    );
  }
}

/** A level slot: gain, pan, Q, tune ratio. Fixed or moving, never a note name. */
export function checkLevel(
  what: string,
  value: unknown,
  bounds: Bounds = {},
): asserts value is Level {
  checkSlot(what, value, bounds, { notes: false, shape: "linear" });
}

/** A frequency slot: Hz or a note name, fixed or moving. */
export function checkFreq(what: string, value: unknown, bounds: Bounds): asserts value is Freq {
  checkSlot(what, value, bounds, { notes: true, shape: "exp" });
}

/** Weights for a random choice among `count` options. */
export function checkWeights(
  what: string,
  weights: unknown,
  count: number,
): asserts weights is readonly number[] {
  if (!Array.isArray(weights) || weights.length !== count) {
    throw new TypeError(`${what} weights must be an array of ${count} numbers, one per option`);
  }
  let total = 0;
  for (const weight of weights) {
    checkNumber(`${what} weight`, weight);
    if (weight < 0) throw new RangeError(`${what} weights must be at least 0, got ${weight}`);
    total += weight;
  }
  if (total <= 0) throw new RangeError(`${what} weights must not all be 0`);
}
