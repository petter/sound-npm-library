/**
 * The data a sound is made of. Builders only ever construct this tree; nothing here makes
 * sound. The format may change between minor versions until 1.0.
 *
 * Random leaves, noise sources and picks carry an `id` in serialised form only. In memory
 * their identity is the object itself: one object, one roll.
 */

import type { NoteName } from "./notes.ts";

/** A random number between `min` and `max`, rolled once per render. */
export interface RandIR {
  readonly kind: "rand";
  readonly id?: number;
  readonly min: number;
  readonly max: number;
}

/** `base × (1 ± amount)`, rolled once per render. */
export interface VaryIR {
  readonly kind: "vary";
  readonly id?: number;
  readonly base: number;
  readonly amount: number;
}

/** One of `options`, chosen once per render. */
export interface ChoiceIR {
  readonly kind: "choice";
  readonly id?: number;
  readonly options: readonly number[];
  readonly weights?: readonly number[];
}

/** A value rolled once per render from the seed. */
export type Random = RandIR | VaryIR | ChoiceIR;

/** How a moving value travels between two values. */
export type Shape = "exp" | "linear";

/** A value that travels from `from` to `to`. */
export interface Slide<V> {
  readonly kind: "slide";
  readonly from: V;
  readonly to: V;
  readonly over?: number;
  readonly shape?: Shape;
}

/** A value that follows breakpoints of `[seconds, value]`. */
export interface Curve<V> {
  readonly kind: "curve";
  readonly points: readonly (readonly [number, V])[];
  readonly shape?: Shape;
}

/** The wave an `lfo` follows. */
export type LfoWave = "sine" | "triangle";

/** A value that swings between `from` and `to`, `rate` times a second. */
export interface Lfo<V> {
  readonly kind: "lfo";
  readonly rate: number;
  readonly from: V;
  readonly to: V;
  readonly wave: LfoWave;
  readonly shape?: Shape;
}

/** A value that changes over time. */
export type Moving<V> = Slide<V> | Curve<V> | Lfo<V>;

/** A number, or a number rolled once per render. */
export type Scalar = number | Random;
/** What a time slot accepts: seconds. */
export type Time = Scalar;
/** What may sit inside a moving value in a level slot. */
export type LevelValue = number | Random;
/** What may sit inside a moving value in a frequency slot. */
export type FreqValue = number | NoteName | Random;
/** What a level slot accepts: gain, pan, Q, tune ratio. */
export type Level = LevelValue | Moving<LevelValue>;
/** What a frequency slot accepts: Hz or a note name, fixed or moving. */
export type Freq = FreqValue | Moving<FreqValue>;

export type Wave = "sine" | "triangle" | "saw" | "square";
export type NoiseColor = "white" | "pink" | "brown";
export type FilterType = "lowpass" | "highpass" | "bandpass";

export interface OscIR {
  readonly kind: "osc";
  readonly wave: Wave;
  readonly freq: Freq;
}
export interface NoiseIR {
  readonly kind: "noise";
  readonly id?: number;
  readonly color: NoiseColor;
}
export interface SilenceIR {
  readonly kind: "silence";
  readonly seconds: Time;
}
export interface PluckIR {
  readonly kind: "pluck";
  readonly of: SoundIR;
  readonly decay: Time;
  readonly attack: Time;
}
export interface EnvIR {
  readonly kind: "env";
  readonly of: SoundIR;
  readonly attack: Time;
  readonly decay: Time;
  readonly sustain: Scalar;
  readonly hold: Time;
  readonly release: Time;
}
export interface ForIR {
  readonly kind: "for";
  readonly of: SoundIR;
  readonly seconds: Time;
}
export interface GainIR {
  readonly kind: "gain";
  readonly of: SoundIR;
  readonly level: Level;
}
export interface PanIR {
  readonly kind: "pan";
  readonly of: SoundIR;
  readonly pan: Level;
}
export interface FilterIR {
  readonly kind: "filter";
  readonly of: SoundIR;
  readonly type: FilterType;
  readonly freq: Freq;
  readonly q: Level;
}
export interface DriveIR {
  readonly kind: "drive";
  readonly of: SoundIR;
  readonly amount: Scalar;
}
export interface DelayIR {
  readonly kind: "delay";
  readonly of: SoundIR;
  readonly time: Scalar;
  readonly feedback: Scalar;
  readonly mix: Scalar;
}
export interface ReverbIR {
  readonly kind: "reverb";
  readonly of: SoundIR;
  readonly mix: Scalar;
  readonly decay: Scalar;
  readonly damp: Scalar;
}
export interface TuneIR {
  readonly kind: "tune";
  readonly of: SoundIR;
  readonly ratio: Level;
}
export interface AtIR {
  readonly kind: "at";
  readonly of: SoundIR;
  readonly time: Time;
}
export interface MixIR {
  readonly kind: "mix";
  readonly of: readonly SoundIR[];
}
export interface SeqIR {
  readonly kind: "seq";
  readonly of: readonly SoundIR[];
  readonly gap: Time;
}
export interface PickIR {
  readonly kind: "pick";
  readonly id?: number;
  readonly of: readonly SoundIR[];
  readonly weights?: readonly number[];
}

/** One node of a sound: plain, JSON-serialisable data. */
export type SoundIR =
  | OscIR
  | NoiseIR
  | SilenceIR
  | PluckIR
  | EnvIR
  | ForIR
  | GainIR
  | PanIR
  | FilterIR
  | DriveIR
  | DelayIR
  | ReverbIR
  | TuneIR
  | AtIR
  | MixIR
  | SeqIR
  | PickIR;

/** Marks a branch the types rule out; reached only by data that bypassed them. */
export function unreachable(value: never): never {
  throw new TypeError(`unknown kind in ${JSON.stringify(value)}`);
}

const finiteness = new WeakMap<SoundIR, boolean>();

/** Whether a node has an end. Sources are endless until a shaper bounds them. */
export function isFiniteNode(node: SoundIR): boolean {
  let known = finiteness.get(node);
  if (known === undefined) {
    known = hasEnd(node);
    finiteness.set(node, known);
  }
  return known;
}

function hasEnd(node: SoundIR): boolean {
  switch (node.kind) {
    case "osc":
    case "noise":
      return false;
    case "silence":
    case "pluck":
    case "env":
    case "for":
    case "at":
    case "seq":
      return true;
    case "mix":
    case "pick":
      return node.of.every(isFiniteNode);
    case "gain":
    case "pan":
    case "filter":
    case "drive":
    case "delay":
    case "reverb":
    case "tune":
      return isFiniteNode(node.of);
    default:
      return unreachable(node);
  }
}

/** A short name for a node, for error messages: `sine(440)`, `noise()`. */
export function describeNode(node: SoundIR): string {
  switch (node.kind) {
    case "osc":
      return `${node.wave}(${typeof node.freq === "object" ? "…" : String(node.freq)})`;
    case "noise":
      return node.color === "white" ? "noise()" : `noise("${node.color}")`;
    case "mix":
    case "pick": {
      const endless = node.of.find((child) => !isFiniteNode(child));
      return endless ? describeNode(endless) : node.kind;
    }
    case "silence":
    case "seq":
      return node.kind;
    case "pluck":
    case "env":
    case "for":
    case "gain":
    case "pan":
    case "filter":
    case "drive":
    case "delay":
    case "reverb":
    case "tune":
    case "at":
      return describeNode(node.of);
    default:
      return unreachable(node);
  }
}
