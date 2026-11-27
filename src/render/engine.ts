/** The second half of a render: walk the resolved tree and compute samples. */

import { unreachable } from "../ir.ts";
import type { Buffer } from "./effects.ts";
import { delay, drive, filter, pan, reverb } from "./effects.ts";
import type { Evaluated } from "./params.ts";
import { evaluate, multiply } from "./params.ts";
import type { RNode, RParam } from "./resolve.ts";
import { isStereo } from "./resolve.ts";
import { envCurve, gateCurve, pluckCurve } from "./shapers.ts";
import { CEILING, noise, oscillator } from "./sources.ts";

/** A `.tune()` above the node being rendered. */
interface Tuning {
  readonly ratio: RParam;
  /** The span its moving ratio runs over. */
  readonly span: number;
  /** Seconds from the tune's own start to the start of the node being rendered. */
  readonly offset: number;
}

/** What a node inherits from the nodes above it. */
interface Scope {
  /** Body, in seconds, of the nearest finite node at or above: the default span of a slide. */
  readonly span: number;
  readonly tunings: readonly Tuning[];
}

function later(scope: Scope, seconds: number): Scope {
  if (seconds === 0 || scope.tunings.length === 0) return scope;
  return {
    span: scope.span,
    tunings: scope.tunings.map((t) => ({ ...t, offset: t.offset + seconds })),
  };
}

function scale(buffer: Buffer, level: Evaluated | Float32Array): Buffer {
  return buffer.map((channel) => {
    const out = new Float32Array(channel.length);
    if (typeof level === "number") {
      for (let i = 0; i < out.length; i++) out[i] = (channel[i] ?? 0) * level;
    } else {
      for (let i = 0; i < out.length; i++) out[i] = (channel[i] ?? 0) * (level[i] ?? 0);
    }
    return out;
  });
}

/** Adds `source` into `target` starting at sample `start`, copying mono into both sides of stereo. */
function addInto(target: Float32Array[], source: Buffer, start: number): void {
  target.forEach((channel, index) => {
    const from = source[index] ?? source[0];
    if (!from) return;
    const count = Math.min(from.length, channel.length - start);
    for (let i = 0; i < count; i++) channel[start + i] = (channel[start + i] ?? 0) + (from[i] ?? 0);
  });
}

function lengthOf(buffer: Buffer): number {
  return buffer[0]?.length ?? 0;
}

/** Sums buffers placed at sample offsets, up to `limit` samples. Stereo if any part is. */
function sum(
  parts: readonly { readonly buffer: Buffer; readonly start: number }[],
  limit: number,
): Buffer {
  const channels = Math.max(1, ...parts.map((part) => part.buffer.length));
  const length = Math.min(
    limit,
    Math.max(0, ...parts.map((part) => part.start + lengthOf(part.buffer))),
  );
  const out = Array.from({ length: channels }, () => new Float32Array(length));
  for (const part of parts) addInto(out, part.buffer, part.start);
  return out;
}

/** Cuts or pads every channel to exactly `count` samples, and makes `channels` of them. */
function fit(buffer: Buffer, count: number, channels: number = buffer.length): Buffer {
  return Array.from({ length: channels }, (_, index) => {
    const own = buffer[index];
    if (own?.length === count) return own;
    const channel = own ?? buffer[0] ?? new Float32Array(0);
    const out = new Float32Array(count);
    out.set(channel.length > count ? channel.subarray(0, count) : channel);
    return out;
  });
}

export class Engine {
  readonly rate: number;
  /** Things worth telling the author, such as a frequency that had to be clamped. */
  readonly warnings: Set<string> = new Set<string>();

  constructor(rate: number) {
    this.rate = rate;
  }

  /**
   * A number of seconds as a number of samples. Offsets and lengths are rounded against the
   * clock of the node they belong to, never the clock of the whole sound: so a sound is the
   * same samples wherever it is placed, and however often.
   */
  private count(seconds: number): number {
    return Math.max(0, Math.round(seconds * this.rate));
  }

  /** A frequency parameter with every `.tune()` above it applied. */
  private frequency(param: RParam, scope: Scope, count: number): Evaluated {
    let value = evaluate(param, count, this.rate, scope.span);
    for (const tuning of scope.tunings) {
      value = multiply(value, evaluate(tuning.ratio, count, this.rate, tuning.span, tuning.offset));
    }
    return value;
  }

  /** A child placed `seconds` into its parent, rendered only as far as the parent will use. */
  private placed(
    node: RNode,
    scope: Scope,
    seconds: number,
    wanted: number,
  ): { buffer: Buffer; start: number } {
    const start = this.count(seconds);
    // Past what will be used: nothing to compute, but still the channels it would have had.
    if (start >= wanted) return { buffer: fit([], 0, isStereo(node) ? 2 : 1), start: 0 };
    return { buffer: this.render(node, later(scope, seconds), wanted - start), start };
  }

  /** Renders a whole sound. */
  renderRoot(root: RNode): Buffer {
    return this.render(root, { span: root.body, tunings: [] }, Infinity);
  }

  /**
   * Renders a node from its own start. `wanted` is how many samples the caller will use:
   * an endless node produces exactly that many; a finite one produces its body and tail,
   * or `wanted` if that is less. So nothing is computed past where a shaper above cuts,
   * and a finite node is always exactly as long as its duration says.
   */
  private render(node: RNode, outer: Scope, wanted: number): Buffer {
    if (!Number.isFinite(node.body)) return this.compute(node, outer, wanted);
    const scope: Scope = { span: node.body, tunings: outer.tunings };
    const length = Math.min(this.count(node.body + node.tail), wanted);
    return fit(this.compute(node, scope, length), length, isStereo(node) ? 2 : 1);
  }

  private compute(node: RNode, scope: Scope, wanted: number): Buffer {
    const level = (param: RParam, count: number): Evaluated =>
      evaluate(param, count, this.rate, scope.span);
    switch (node.kind) {
      case "osc": {
        const tone = oscillator(
          node.wave,
          this.frequency(node.freq, scope, wanted),
          wanted,
          this.rate,
        );
        if (tone.clamped)
          this.warnings.add(`frequency clamped at ${Math.round(CEILING * this.rate)} Hz`);
        return [tone.samples];
      }
      case "noise":
        return [noise(node.color, node.seed, wanted)];
      case "silence":
        return [new Float32Array(wanted)];
      case "pluck": {
        const input = fit(this.render(node.of, scope, wanted), wanted);
        const total = this.count(node.body);
        return scale(input, pluckCurve(total, wanted, node.attack, node.decay, this.rate));
      }
      case "env": {
        const input = fit(this.render(node.of, scope, wanted), wanted);
        return scale(input, envCurve(this.count(node.body), wanted, node, this.rate));
      }
      case "for": {
        const input = fit(this.render(node.of, scope, wanted), wanted);
        return scale(input, gateCurve(this.count(node.body), wanted, this.rate));
      }
      case "gain": {
        const input = this.render(node.of, scope, wanted);
        return scale(input, level(node.level, lengthOf(input)));
      }
      case "pan": {
        const input = this.render(node.of, scope, wanted);
        return pan(input, level(node.pan, lengthOf(input)));
      }
      case "filter": {
        const input = this.render(node.of, scope, wanted);
        const count = lengthOf(input);
        const freq = this.frequency(node.freq, scope, count);
        const q = level(node.q, count);
        return input.map((channel) => filter(channel, node.type, freq, q, this.rate));
      }
      case "drive":
        return this.render(node.of, scope, wanted).map((channel) => drive(channel, node.amount));
      case "delay": {
        const echoes = {
          time: node.time,
          feedback: node.feedback,
          mix: node.mix,
          count: node.echoes,
        };
        return this.render(node.of, scope, wanted).map((channel) =>
          delay(channel, echoes, this.rate, wanted),
        );
      }
      case "reverb":
        return reverb(
          this.render(node.of, scope, wanted),
          node.mix,
          node.decay,
          node.damp,
          this.rate,
          wanted,
        );
      case "tune": {
        const tuning: Tuning = { ratio: node.ratio, span: scope.span, offset: 0 };
        return this.render(node.of, { ...scope, tunings: [...scope.tunings, tuning] }, wanted);
      }
      case "at":
        return sum([this.placed(node.of, scope, node.time, wanted)], wanted);
      case "mix":
        return sum(
          node.of.map((child) => ({ buffer: this.render(child, scope, wanted), start: 0 })),
          wanted,
        );
      case "seq":
        return sum(
          node.of.map((child, index) => this.placed(child, scope, node.starts[index] ?? 0, wanted)),
          wanted,
        );
      default:
        return unreachable(node);
    }
  }
}
