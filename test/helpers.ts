/** Root mean square of a stretch of samples. */
export function rms(samples: Float32Array, from = 0, to: number = samples.length): number {
  let total = 0;
  for (let i = from; i < to; i++) total += (samples[i] ?? 0) ** 2;
  return Math.sqrt(total / Math.max(1, to - from));
}

/** The largest absolute sample. */
export function peak(samples: Float32Array): number {
  let top = 0;
  for (const sample of samples) top = Math.max(top, Math.abs(sample));
  return top;
}

/** How many times a stretch of samples crosses zero going up: its frequency, roughly. */
export function risingCrossings(samples: Float32Array, from: number, to: number): number {
  let count = 0;
  for (let i = from + 1; i < to; i++)
    if ((samples[i - 1] ?? 0) < 0 && (samples[i] ?? 0) >= 0) count++;
  return count;
}

/** The first channel of rendered audio. */
export function first(audio: { readonly channels: readonly Float32Array[] }): Float32Array {
  return audio.channels[0] ?? new Float32Array(0);
}

/** Calls a function the way plain JavaScript would: no type checks on the arguments. */
export function untyped(fn: (...args: never[]) => unknown): (...args: unknown[]) => unknown {
  return (...args) => Reflect.apply(fn, undefined, args) as unknown;
}
