/** The language: sources, shapers, effects and time, as chainable immutable values. */

import { isBuilt, mark } from "./brand.ts";
import { serialise } from "./ids.ts";
import { describeNode, isFiniteNode } from "./ir.ts";
import type { ChoiceIR, Freq, Level, NoiseColor, Scalar, SoundIR, Time, Wave } from "./ir.ts";
import {
  atNode,
  delayNode,
  driveNode,
  envNode,
  filterNode,
  forNode,
  gainNode,
  mixNode,
  noiseNode,
  oscNode,
  panNode,
  pickNode,
  pluckNode,
  reverbNode,
  seqNode,
  silenceNode,
  tuneNode,
} from "./nodes.ts";
import { choice } from "./values.ts";

export interface EnvOptions {
  /** Seconds to rise to full level. Default 0.005. */
  readonly attack?: Time;
  /** Seconds to fall to the sustain level. Default 0. */
  readonly decay?: Time;
  /** The level held, 0 to 1. Default 1. */
  readonly sustain?: Scalar;
  /** Seconds held at the sustain level. Default 0. */
  readonly hold?: Time;
  /** Seconds to fall to silence. Default 0.05. */
  readonly release?: Time;
}

export interface DelayOptions {
  /** How much of each echo feeds the next, 0 up to 1. Default 0.3. */
  readonly feedback?: Scalar;
  /** Level of the first echo; the input stays at full level. Default 0.3. */
  readonly mix?: Scalar;
}

export interface ReverbOptions {
  /** Seconds for the room to fall by 60 dB. Default 1.2. */
  readonly decay?: Scalar;
  /** How quickly the highs die, 0 to 1. Default 0.5. */
  readonly damp?: Scalar;
}

/** What `Signal` and `Sound` share: effects that keep the kind, shapers that make a `Sound`. */
abstract class Chain<Self> {
  /** The data this is made of. */
  readonly ir: SoundIR;

  constructor(ir: SoundIR) {
    if (!isBuilt(ir)) {
      throw new TypeError(
        "a sound is made with the builders (sine(), noise(), mix(), …) or read with fromJSON(), not from data written by hand",
      );
    }
    this.ir = ir;
    mark(this);
  }

  protected abstract wrap(ir: SoundIR): Self;

  /** Multiplies the level. Linear: 0.5 is about −6 dB. See `db()`. */
  gain(level: Level): Self {
    return this.wrap(gainNode(this.ir, level));
  }

  /** Places the sound between left (−1) and right (1). `pan(0)` changes nothing. */
  pan(position: Level): Self {
    return this.wrap(panNode(this.ir, position));
  }

  /** Removes what is above `freq`. Darker, duller, further away. */
  lowpass(freq: Freq, q: Level = Math.SQRT1_2): Self {
    return this.wrap(filterNode(this.ir, "lowpass", freq, q));
  }

  /** Removes what is below `freq`. Thinner, lighter. */
  highpass(freq: Freq, q: Level = Math.SQRT1_2): Self {
    return this.wrap(filterNode(this.ir, "highpass", freq, q));
  }

  /** Keeps a band around `freq`; a higher `q` is narrower and more pitched. */
  bandpass(freq: Freq, q: Level = 1): Self {
    return this.wrap(filterNode(this.ir, "bandpass", freq, q));
  }

  /** Distortion, 0 to 1. It is loud: follow it with `.gain()`. */
  drive(amount: Scalar): Self {
    return this.wrap(driveNode(this.ir, amount));
  }

  /** Echoes every `time` seconds. */
  delay(time: Scalar, options: DelayOptions = {}): Self {
    return this.wrap(delayNode(this.ir, time, options.feedback ?? 0.3, options.mix ?? 0.3));
  }

  /** A room. `mix` crossfades from dry (0) to all room (1). Put it outermost, once. */
  reverb(mix: Scalar, options: ReverbOptions = {}): Self {
    return this.wrap(reverbNode(this.ir, mix, options.decay ?? 1.2, options.damp ?? 0.5));
  }

  /** Multiplies every oscillator and filter frequency beneath it. See `cents()`, `semitones()`. */
  tune(ratio: Level): Self {
    return this.wrap(tuneNode(this.ir, ratio));
  }

  /** A strike: fast in, exponential out. Lasts `attack + decay` seconds. */
  pluck(decay: Time, attack: Time = 0.003): Sound {
    return new Sound(pluckNode(this.ir, decay, attack));
  }

  /** A general envelope. Lasts `attack + decay + hold + release` seconds. */
  env(options: EnvOptions = {}): Sound {
    const { attack = 0.005, decay = 0, sustain = 1, hold = 0, release = 0.05 } = options;
    return new Sound(envNode(this.ir, { attack, decay, sustain, hold, release }));
  }

  /** A flat length of `seconds`, with short fades at both ends so it never clicks. */
  for(seconds: Time): Sound {
    return new Sound(forNode(this.ir, seconds));
  }

  /** The sound as plain data, with ids on everything random. */
  toJSON(): SoundIR {
    return serialise(this.ir);
  }
}

/** An endless signal: a source, perhaps with effects. Shape it to get a `Sound`. */
export class Signal extends Chain<Signal> {
  readonly kind = "signal" as const;

  constructor(ir: SoundIR) {
    if (isFiniteNode(ir)) throw new TypeError("this has an end, so it is a Sound, not a Signal");
    super(ir);
    Object.freeze(this);
  }

  protected wrap(ir: SoundIR): Signal {
    return new Signal(ir);
  }
}

/** A finite sound: it can be placed in time, rendered, played and saved. */
export class Sound extends Chain<Sound> {
  readonly kind = "sound" as const;

  constructor(ir: SoundIR) {
    if (!isFiniteNode(ir)) {
      throw new TypeError(`${describeNode(ir)} never ends: add .pluck(), .env() or .for()`);
    }
    super(ir);
    Object.freeze(this);
  }

  protected wrap(ir: SoundIR): Sound {
    return new Sound(ir);
  }

  /** Starts the sound `seconds` later inside whatever it is put in. */
  at(seconds: Time): Sound {
    return new Sound(atNode(this.ir, seconds));
  }
}

function hasKind(value: unknown, kind: string): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    "kind" in value &&
    value.kind === kind &&
    "ir" in value &&
    isBuilt(value)
  );
}

/** Whether `value` is a finite `Sound`. Narrows the result of `fromJSON`. */
export function isSound(value: unknown): value is Sound {
  return hasKind(value, "sound");
}

/** Whether `value` is an endless `Signal`. */
export function isSignal(value: unknown): value is Signal {
  return hasKind(value, "signal");
}

function irOf(what: string, value: unknown): SoundIR {
  if (isSound(value) || isSignal(value)) return value.ir;
  throw new TypeError(
    `${what} takes sounds, got ${typeof value === "object" ? "an object that is not one" : typeof value}`,
  );
}

function osc(wave: Wave, freq: Freq): Signal {
  return new Signal(oscNode(wave, freq));
}

/** A pure tone: soft, round, no overtones. */
export function sine(freq: Freq): Signal {
  return osc("sine", freq);
}

/** A hollow, woody tone: odd overtones that fall away fast. */
export function triangle(freq: Freq): Signal {
  return osc("triangle", freq);
}

/** A bright, buzzy tone with every overtone: brass and strings start here. */
export function saw(freq: Freq): Signal {
  return osc("saw", freq);
}

/** A hollow, reedy, retro tone: odd overtones only. */
export function square(freq: Freq): Signal {
  return osc("square", freq);
}

/**
 * Noise: the raw stuff of clicks, knocks, swishes and rumbles, by how it is filtered.
 * `"pink"` is softer than white, `"brown"` is a low rumble.
 */
export function noise(color: NoiseColor = "white"): Signal {
  return new Signal(noiseNode(color));
}

/** Nothing, for `seconds`. Useful in `seq`. */
export function silence(seconds: Time): Sound {
  return new Sound(silenceNode(seconds));
}

/** Plays sounds together, summed. Levels add up: nothing is turned down for you. */
export function mix(...sounds: Sound[]): Sound;
export function mix(...signals: Signal[]): Signal;
export function mix(...parts: (Sound | Signal)[]): Sound | Signal {
  const node = mixNode(parts.map((part) => irOf("mix", part)));
  return parts.every(isSound) ? new Sound(node) : new Signal(node);
}

export interface SeqOptions {
  /** Seconds of silence between one body and the next. Default 0. */
  readonly gap?: Time;
}

/** Plays sounds one after the other. Each starts when the previous body ends; tails overlap. */
export function seq(...sounds: Sound[]): Sound;
export function seq(sounds: readonly Sound[], options?: SeqOptions): Sound;
export function seq(
  ...args: readonly (Sound | readonly Sound[] | SeqOptions | undefined)[]
): Sound {
  const [first, second] = args;
  if (isList(first)) {
    const gap = second !== undefined && !isSound(second) && !isList(second) ? (second.gap ?? 0) : 0;
    return new Sound(
      seqNode(
        first.map((part) => irOf("seq", part)),
        gap,
      ),
    );
  }
  return new Sound(
    seqNode(
      args.map((part) => irOf("seq", part)),
      0,
    ),
  );
}

function isList(value: unknown): value is readonly Sound[] {
  return Array.isArray(value);
}

function isArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

export interface PickOptions {
  /** How likely each option is, one number per option. Default: all equal. */
  readonly weights?: readonly number[];
}

/** One of the options, chosen once per render: numbers give a number, sounds a sound. */
export function pick(options: readonly number[], settings?: PickOptions): ChoiceIR;
export function pick(options: readonly Sound[], settings?: PickOptions): Sound;
export function pick(options: readonly Signal[], settings?: PickOptions): Signal;
export function pick(
  options: readonly unknown[],
  settings: PickOptions = {},
): ChoiceIR | Sound | Signal {
  if (!isArray(options) || options.length === 0) {
    throw new TypeError("pick needs at least one option: pick([a, b])");
  }
  const numeric = options.filter((option) => typeof option === "number");
  if (numeric.length === options.length) return choice(numeric, settings.weights);
  const node = pickNode(
    options.map((option) => irOf("pick", option)),
    settings.weights,
  );
  return options.every(isSound) ? new Sound(node) : new Signal(node);
}
