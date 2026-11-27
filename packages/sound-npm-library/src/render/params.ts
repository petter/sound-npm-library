/** Turning a resolved parameter into numbers: one constant, or one value per sample. */

import { unreachable } from "../ir.ts";
import type { RParam } from "./resolve.ts";

/** A parameter over a block of samples: constant, or one value for each. */
export type Evaluated = number | Float64Array;

const TAU = Math.PI * 2;

/** A wave from −1 to 1 that starts at 0 and rises; `phase` counts cycles. */
function swing(wave: "sine" | "triangle", phase: number): number {
  if (wave === "sine") return Math.sin(TAU * phase);
  const p = phase + 0.25;
  return 1 - 4 * Math.abs(p - Math.floor(p) - 0.5);
}

function between(from: number, to: number, amount: number, exp: boolean): number {
  return exp ? from * (to / from) ** amount : from + (to - from) * amount;
}

/**
 * The values of `param` for `count` samples.
 *
 * @param span Seconds a slide takes when it names no `over`: the body of the sound around it.
 * @param offset Seconds between the parameter's own clock and the first sample.
 */
export function evaluate(
  param: RParam,
  count: number,
  rate: number,
  span: number,
  offset = 0,
): Evaluated {
  if (typeof param === "number") return param;
  const out = new Float64Array(count);
  switch (param.kind) {
    case "slide": {
      const length = param.over ?? span;
      if (!(length > 0) || param.from === param.to) return param.to;
      for (let i = 0; i < count; i++) {
        const t = offset + i / rate;
        out[i] = t >= length ? param.to : between(param.from, param.to, t / length, param.exp);
      }
      return out;
    }
    case "curve": {
      const { times, values } = param;
      const last = times.length - 1;
      if (last === 0) return values[0] ?? 0;
      let segment = 0;
      for (let i = 0; i < count; i++) {
        const t = offset + i / rate;
        while (segment < last && t >= (times[segment + 1] ?? Infinity)) segment++;
        const start = times[segment] ?? 0;
        const from = values[segment] ?? 0;
        if (t <= start || segment === last) {
          out[i] = from;
          continue;
        }
        const end = times[segment + 1] ?? start;
        out[i] = between(from, values[segment + 1] ?? from, (t - start) / (end - start), param.exp);
      }
      return out;
    }
    case "lfo": {
      const { from, to, exp } = param;
      // An even swing in pitch is a swing in the logarithm; its midpoint is the geometric mean.
      const low = exp ? Math.log(from) : from;
      const high = exp ? Math.log(to) : to;
      const middle = (low + high) / 2;
      const half = (high - low) / 2;
      if (param.rate === 0 || half === 0) return exp ? Math.exp(middle) : middle;
      for (let i = 0; i < count; i++) {
        const value = middle + half * swing(param.wave, param.rate * (offset + i / rate));
        out[i] = exp ? Math.exp(value) : value;
      }
      return out;
    }
    default:
      return unreachable(param);
  }
}

/** The product of two evaluated parameters. */
export function multiply(a: Evaluated, b: Evaluated): Evaluated {
  if (typeof a === "number" && typeof b === "number") return a * b;
  if (typeof a === "number") return multiply(b, a);
  const out = new Float64Array(a.length);
  if (typeof b === "number") {
    for (let i = 0; i < out.length; i++) out[i] = (a[i] ?? 0) * b;
  } else {
    for (let i = 0; i < out.length; i++) out[i] = (a[i] ?? 0) * (b[i] ?? 0);
  }
  return out;
}

/** The value at sample `i`. */
export function at(value: Evaluated, i: number): number {
  return typeof value === "number" ? value : (value[i] ?? 0);
}
