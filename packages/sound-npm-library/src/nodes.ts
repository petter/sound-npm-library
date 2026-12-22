/**
 * Constructors for the nodes of a sound. Every check that can be made when a node is built
 * is made here, so the fluent builders and `fromJSON` reject the same things with the same
 * words. Values arrive as `unknown` and leave typed: the checks are the proof.
 */

import { built } from "./brand.ts";
import type {
  AtIR,
  DelayIR,
  DriveIR,
  EnvIR,
  FilterIR,
  FilterType,
  ForIR,
  GainIR,
  MixIR,
  NoiseColor,
  NoiseIR,
  OscIR,
  PanIR,
  PickIR,
  PluckIR,
  ReverbIR,
  Scalar,
  SeqIR,
  SilenceIR,
  SoundIR,
  TuneIR,
  Wave,
} from "./ir.ts";
import { describeNode, isFiniteNode } from "./ir.ts";
import {
  checkFreq,
  checkLevel,
  checkScalar,
  checkTime,
  checkWeights,
  isRandom,
  randomInterval,
} from "./validate.ts";

const ADVICE = "add .pluck(), .env() or .for()";

/** The highest plain number accepted as an oscillator frequency: a guard against typos. */
const HEARING_LIMIT = 20_000;

function isWave(value: unknown): value is Wave {
  return value === "sine" || value === "triangle" || value === "saw" || value === "square";
}

function isColor(value: unknown): value is NoiseColor {
  return value === "white" || value === "pink" || value === "brown";
}

function isFilterType(value: unknown): value is FilterType {
  return value === "lowpass" || value === "highpass" || value === "bandpass";
}

export function oscNode(wave: unknown, freq: unknown): OscIR {
  if (!isWave(wave)) {
    throw new TypeError(
      `wave must be "sine", "triangle", "saw" or "square", got ${JSON.stringify(wave)}`,
    );
  }
  checkFreq(`${wave} frequency`, freq, { min: 0 });
  if (typeof freq === "number" && freq > HEARING_LIMIT) {
    throw new RangeError(
      `${wave} frequency ${freq} Hz is above hearing (${HEARING_LIMIT} Hz): check the number`,
    );
  }
  return built({ kind: "osc", wave, freq });
}

export function noiseNode(color: unknown): NoiseIR {
  if (!isColor(color)) {
    throw new TypeError(
      `noise colour must be "white", "pink" or "brown", got ${JSON.stringify(color)}`,
    );
  }
  return built({ kind: "noise", color });
}

export function silenceNode(seconds: unknown): SilenceIR {
  checkTime("silence seconds", seconds);
  return built({ kind: "silence", seconds });
}

export function pluckNode(of: SoundIR, decay: unknown, attack: unknown): PluckIR {
  checkTime("pluck decay", decay);
  checkTime("pluck attack", attack);
  return built({ kind: "pluck", of, decay, attack });
}

function lowest(value: Scalar): number {
  return isRandom(value) ? randomInterval(value)[0] : value;
}

export interface EnvStages {
  readonly attack: unknown;
  readonly decay: unknown;
  readonly sustain: unknown;
  readonly hold: unknown;
  readonly release: unknown;
}

export function envNode(of: SoundIR, { attack, decay, sustain, hold, release }: EnvStages): EnvIR {
  checkTime("env attack", attack);
  checkTime("env decay", decay);
  checkScalar("env sustain", sustain, { min: 0, max: 1 });
  checkTime("env hold", hold);
  checkTime("env release", release);
  if (lowest(sustain) < 1 && lowest(decay) < 0.005) {
    throw new RangeError(
      `env decay ${lowest(decay)} with sustain ${lowest(sustain)} would step and click: give decay at least 0.005`,
    );
  }
  return built({ kind: "env", of, attack, decay, sustain, hold, release });
}

export function forNode(of: SoundIR, seconds: unknown): ForIR {
  checkTime(".for seconds", seconds);
  return built({ kind: "for", of, seconds });
}

export function gainNode(of: SoundIR, level: unknown): GainIR {
  checkLevel("gain", level);
  return built({ kind: "gain", of, level });
}

export function panNode(of: SoundIR, pan: unknown): PanIR {
  checkLevel("pan", pan, { min: -1, max: 1 });
  return built({ kind: "pan", of, pan });
}

export function filterNode(of: SoundIR, type: unknown, freq: unknown, q: unknown): FilterIR {
  if (!isFilterType(type)) {
    throw new TypeError(
      `filter type must be "lowpass", "highpass" or "bandpass", got ${JSON.stringify(type)}`,
    );
  }
  checkFreq(`${type} frequency`, freq, { min: 0, above: true });
  checkLevel(`${type} q`, q, { min: 0, above: true });
  return built({ kind: "filter", of, type, freq, q });
}

export function driveNode(of: SoundIR, amount: unknown): DriveIR {
  checkScalar("drive amount", amount, { min: 0, max: 1 });
  return built({ kind: "drive", of, amount });
}

export function delayNode(of: SoundIR, time: unknown, feedback: unknown, mix: unknown): DelayIR {
  checkScalar("delay time", time, { min: 0, above: true });
  checkScalar("delay feedback", feedback, { min: 0, max: 1, below: true });
  checkScalar("delay mix", mix, { min: 0, max: 1 });
  return built({ kind: "delay", of, time, feedback, mix });
}

export function reverbNode(of: SoundIR, mix: unknown, decay: unknown, damp: unknown): ReverbIR {
  checkScalar("reverb mix", mix, { min: 0, max: 1 });
  checkScalar("reverb decay", decay, { min: 0, above: true });
  checkScalar("reverb damp", damp, { min: 0, max: 1 });
  return built({ kind: "reverb", of, mix, decay, damp });
}

export function tuneNode(of: SoundIR, ratio: unknown): TuneIR {
  checkLevel("tune ratio", ratio, { min: 0, above: true });
  return built({ kind: "tune", of, ratio });
}

/** Throws the "never ends" error for an endless node used where a finite one is needed. */
function requireFinite(node: SoundIR, where: string): void {
  if (!isFiniteNode(node)) {
    throw new TypeError(`${where}: ${describeNode(node)} never ends: ${ADVICE}`);
  }
}

export function atNode(of: SoundIR, time: unknown): AtIR {
  requireFinite(of, ".at");
  checkTime(".at seconds", time);
  return built({ kind: "at", of, time });
}

/** `mix` and `pick` take all endless or all finite nodes, never both. */
function requireOneKind(what: string, nodes: readonly SoundIR[]): void {
  if (nodes.length === 0) throw new TypeError(`${what} needs at least one sound`);
  const endless = nodes.find((node) => !isFiniteNode(node));
  if (endless && nodes.some(isFiniteNode)) {
    throw new TypeError(
      `${what} can't combine endless and finite sounds: shape ${describeNode(endless)} first: ${ADVICE}`,
    );
  }
}

export function mixNode(of: readonly SoundIR[]): MixIR {
  requireOneKind("mix", of);
  return built({ kind: "mix", of: Object.freeze([...of]) });
}

export function seqNode(of: readonly SoundIR[], gap: unknown): SeqIR {
  if (of.length === 0) throw new TypeError("seq needs at least one sound");
  for (const node of of) requireFinite(node, "seq");
  checkTime("seq gap", gap);
  return built({ kind: "seq", of: Object.freeze([...of]), gap });
}

export function pickNode(of: readonly SoundIR[], weights?: unknown): PickIR {
  requireOneKind("pick", of);
  if (weights === undefined) return built({ kind: "pick", of: Object.freeze([...of]) });
  checkWeights("pick", weights, of.length);
  return built({
    kind: "pick",
    of: Object.freeze([...of]),
    weights: Object.freeze([...weights]),
  });
}
