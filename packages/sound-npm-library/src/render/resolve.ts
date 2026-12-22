/**
 * The first half of a render: roll every random value, choose every pick, turn note names
 * into Hz, and work out how long each node lasts. What comes out has only numbers in it.
 */

import { assignIds } from "../ids.ts";
import type {
  FilterType,
  Freq,
  FreqValue,
  Level,
  LfoWave,
  NoiseColor,
  Random,
  Scalar,
  SoundIR,
  Wave,
} from "../ir.ts";
import { unreachable } from "../ir.ts";
import { hz } from "../notes.ts";
import { hash, stream } from "./rng.ts";

/** A parameter with every value resolved: a constant, or a shape over time. */
export type RParam =
  | number
  | {
      readonly kind: "slide";
      readonly from: number;
      readonly to: number;
      readonly over: number | undefined;
      readonly exp: boolean;
    }
  | {
      readonly kind: "curve";
      readonly times: readonly number[];
      readonly values: readonly number[];
      readonly exp: boolean;
    }
  | {
      readonly kind: "lfo";
      readonly rate: number;
      readonly from: number;
      readonly to: number;
      readonly wave: LfoWave;
      readonly exp: boolean;
    };

interface Lasting {
  /** Seconds that sequencing sees. Infinity for an endless node. */
  readonly body: number;
  /** Seconds that ring on after the body. */
  readonly tail: number;
}

export type RNode = Lasting &
  (
    | { readonly kind: "osc"; readonly wave: Wave; readonly freq: RParam }
    | { readonly kind: "noise"; readonly color: NoiseColor; readonly seed: number }
    | { readonly kind: "silence" }
    | {
        readonly kind: "pluck";
        readonly of: RNode;
        readonly attack: number;
        readonly decay: number;
      }
    | {
        readonly kind: "env";
        readonly of: RNode;
        readonly attack: number;
        readonly decay: number;
        readonly sustain: number;
        readonly hold: number;
        readonly release: number;
      }
    | { readonly kind: "for"; readonly of: RNode }
    | { readonly kind: "gain"; readonly of: RNode; readonly level: RParam }
    | { readonly kind: "pan"; readonly of: RNode; readonly pan: RParam }
    | {
        readonly kind: "filter";
        readonly of: RNode;
        readonly type: FilterType;
        readonly freq: RParam;
        readonly q: RParam;
      }
    | { readonly kind: "drive"; readonly of: RNode; readonly amount: number }
    | {
        readonly kind: "delay";
        readonly of: RNode;
        readonly time: number;
        readonly feedback: number;
        readonly mix: number;
        readonly echoes: number;
      }
    | {
        readonly kind: "reverb";
        readonly of: RNode;
        readonly mix: number;
        readonly decay: number;
        readonly damp: number;
      }
    | { readonly kind: "tune"; readonly of: RNode; readonly ratio: RParam }
    | { readonly kind: "at"; readonly of: RNode; readonly time: number }
    | { readonly kind: "mix"; readonly of: readonly RNode[] }
    | { readonly kind: "seq"; readonly of: readonly RNode[]; readonly starts: readonly number[] }
  );

/** An attack shorter than this is rendered, and counted, as this: no envelope starts with a step. */
const SHORTEST_ATTACK = 0.001;
/** An echo quieter than this (−60 dB) is not worth rendering. */
const SILENT = 0.001;

/** How many echoes of a delay are loud enough to keep: echo k has gain mix × feedback^(k−1). */
function countEchoes(mix: number, feedback: number): number {
  if (mix < SILENT) return 0;
  if (feedback === 0) return 1;
  const gain = (echo: number): number => mix * feedback ** (echo - 1);
  // The closed form can land one off through rounding: step once, never loop, since with
  // feedback a hair under 1 the count is too large to count up to.
  const count = 1 + Math.floor(Math.log(SILENT / mix) / Math.log(feedback));
  if (gain(count + 1) >= SILENT) return count + 1;
  return count > 1 && gain(count) < SILENT ? count - 1 : count;
}

class Resolver {
  private readonly ids: Map<object, number>;
  private readonly seed: number;
  private readonly done = new Map<SoundIR, RNode>();

  constructor(root: SoundIR, seed: number) {
    this.ids = assignIds(root);
    this.seed = seed;
  }

  /** The seed of the stream belonging to one random leaf, noise source or pick. */
  private seedOf(item: object): number {
    return hash(this.seed, this.ids.get(item) ?? 0);
  }

  private roll(item: object): number {
    return stream(this.seedOf(item))();
  }

  private choose(item: object, count: number, weights: readonly number[] | undefined): number {
    const u = this.roll(item);
    if (!weights) return Math.min(count - 1, Math.floor(u * count));
    // Scaled by the largest first, so that huge weights cannot overflow their sum.
    const most = Math.max(...weights);
    const shares = weights.map((weight) => weight / most);
    let mark = u * shares.reduce((sum, share) => sum + share, 0);
    let chosen = 0;
    for (let i = 0; i < count; i++) {
      const share = shares[i] ?? 0;
      if (share <= 0) continue;
      chosen = i;
      mark -= share;
      if (mark < 0) break;
    }
    return chosen;
  }

  private random(value: Random): number {
    switch (value.kind) {
      case "rand":
        return value.min + this.roll(value) * (value.max - value.min);
      case "vary":
        return value.base * (1 + (this.roll(value) * 2 - 1) * value.amount);
      case "choice":
        return value.options[this.choose(value, value.options.length, value.weights)] ?? 0;
      default:
        return unreachable(value);
    }
  }

  private scalar(value: Scalar): number {
    return typeof value === "number" ? value : this.random(value);
  }

  private fixed(value: FreqValue): number {
    return typeof value === "string" ? hz(value) : this.scalar(value);
  }

  /** `frequency` picks the default shape: exponential for frequencies, linear for levels. */
  private param(value: Freq | Level, frequency: boolean): RParam {
    if (
      typeof value !== "object" ||
      value.kind === "rand" ||
      value.kind === "vary" ||
      value.kind === "choice"
    ) {
      return this.fixed(value);
    }
    const exp = (value.shape ?? (frequency ? "exp" : "linear")) === "exp";
    switch (value.kind) {
      case "slide":
        return {
          kind: "slide",
          from: this.fixed(value.from),
          to: this.fixed(value.to),
          over: value.over,
          exp,
        };
      case "curve":
        return {
          kind: "curve",
          times: value.points.map(([time]) => time),
          values: value.points.map(([, v]) => this.fixed(v)),
          exp,
        };
      case "lfo":
        return {
          kind: "lfo",
          rate: value.rate,
          from: this.fixed(value.from),
          to: this.fixed(value.to),
          wave: value.wave,
          exp,
        };
      default:
        return unreachable(value);
    }
  }

  node(node: SoundIR): RNode {
    const known = this.done.get(node);
    if (known) return known;
    const made = this.resolve(node);
    this.done.set(node, made);
    return made;
  }

  private resolve(node: SoundIR): RNode {
    switch (node.kind) {
      case "osc":
        return {
          kind: "osc",
          wave: node.wave,
          freq: this.param(node.freq, true),
          body: Infinity,
          tail: 0,
        };
      case "noise":
        return {
          kind: "noise",
          color: node.color,
          seed: this.seedOf(node),
          body: Infinity,
          tail: 0,
        };
      case "silence":
        return { kind: "silence", body: this.scalar(node.seconds), tail: 0 };
      case "pluck": {
        const attack = Math.max(SHORTEST_ATTACK, this.scalar(node.attack));
        const decay = this.scalar(node.decay);
        return {
          kind: "pluck",
          of: this.node(node.of),
          attack,
          decay,
          body: attack + decay,
          tail: 0,
        };
      }
      case "env": {
        const attack = Math.max(SHORTEST_ATTACK, this.scalar(node.attack));
        const decay = this.scalar(node.decay);
        const hold = this.scalar(node.hold);
        const release = this.scalar(node.release);
        const sustain = this.scalar(node.sustain);
        const body = attack + decay + hold + release;
        return {
          kind: "env",
          of: this.node(node.of),
          attack,
          decay,
          sustain,
          hold,
          release,
          body,
          tail: 0,
        };
      }
      case "for":
        return { kind: "for", of: this.node(node.of), body: this.scalar(node.seconds), tail: 0 };
      case "gain": {
        const of = this.node(node.of);
        return {
          kind: "gain",
          of,
          level: this.param(node.level, false),
          body: of.body,
          tail: of.tail,
        };
      }
      case "pan": {
        const of = this.node(node.of);
        return { kind: "pan", of, pan: this.param(node.pan, false), body: of.body, tail: of.tail };
      }
      case "filter": {
        const of = this.node(node.of);
        const freq = this.param(node.freq, true);
        const q = this.param(node.q, false);
        return { kind: "filter", of, type: node.type, freq, q, body: of.body, tail: of.tail };
      }
      case "drive": {
        const of = this.node(node.of);
        return {
          kind: "drive",
          of,
          amount: this.scalar(node.amount),
          body: of.body,
          tail: of.tail,
        };
      }
      case "delay": {
        const of = this.node(node.of);
        const time = this.scalar(node.time);
        const feedback = this.scalar(node.feedback);
        const mix = this.scalar(node.mix);
        const echoes = countEchoes(mix, feedback);
        return {
          kind: "delay",
          of,
          time,
          feedback,
          mix,
          echoes,
          body: of.body,
          tail: of.tail + time * echoes,
        };
      }
      case "reverb": {
        const of = this.node(node.of);
        const mix = this.scalar(node.mix);
        const decay = this.scalar(node.decay);
        const damp = this.scalar(node.damp);
        return { kind: "reverb", of, mix, decay, damp, body: of.body, tail: of.tail + decay };
      }
      case "tune": {
        const of = this.node(node.of);
        return {
          kind: "tune",
          of,
          ratio: this.param(node.ratio, false),
          body: of.body,
          tail: of.tail,
        };
      }
      case "at": {
        const of = this.node(node.of);
        const time = this.scalar(node.time);
        return { kind: "at", of, time, body: time + of.body, tail: of.tail };
      }
      case "mix": {
        const of = node.of.map((child) => this.node(child));
        const body = Math.max(...of.map((child) => child.body));
        if (!Number.isFinite(body)) return { kind: "mix", of, body, tail: 0 };
        const end = Math.max(...of.map((child) => child.body + child.tail));
        return { kind: "mix", of, body, tail: end - body };
      }
      case "seq": {
        const of = node.of.map((child) => this.node(child));
        const gap = this.scalar(node.gap);
        const starts: number[] = [];
        let cursor = 0;
        let end = 0;
        for (const child of of) {
          starts.push(cursor);
          end = Math.max(end, cursor + child.body + child.tail);
          cursor += child.body + gap;
        }
        const body = Math.max(0, cursor - gap);
        return { kind: "seq", of, starts, body, tail: Math.max(0, end - body) };
      }
      case "pick":
        return this.node(node.of[this.choose(node, node.of.length, node.weights)] ?? node);
      default:
        return unreachable(node);
    }
  }
}

const stereo = new WeakMap<RNode, boolean>();

/** Whether a node has two channels: true from the first pan or reverb upwards. */
export function isStereo(node: RNode): boolean {
  let known = stereo.get(node);
  if (known === undefined) {
    known = hasTwoChannels(node);
    stereo.set(node, known);
  }
  return known;
}

function hasTwoChannels(node: RNode): boolean {
  switch (node.kind) {
    case "osc":
    case "noise":
    case "silence":
      return false;
    case "pan":
    case "reverb":
      return true;
    case "mix":
    case "seq":
      return node.of.some(isStereo);
    case "pluck":
    case "env":
    case "for":
    case "gain":
    case "filter":
    case "drive":
    case "delay":
    case "tune":
    case "at":
      return isStereo(node.of);
    default:
      return unreachable(node);
  }
}

/** Resolves a whole sound for one seed. */
export function resolve(root: SoundIR, seed: number): RNode {
  return new Resolver(root, seed).node(root);
}
