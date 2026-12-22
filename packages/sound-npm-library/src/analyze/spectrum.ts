/** A small FFT and a pitch estimate: enough to say how bright a sound is and what note it plays. */

/** In-place radix-2 FFT. Both arrays must have a power-of-two length. */
function fft(real: Float64Array, imag: Float64Array): void {
  const size = real.length;
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const r = real[i] ?? 0;
      real[i] = real[j] ?? 0;
      real[j] = r;
      const m = imag[i] ?? 0;
      imag[i] = imag[j] ?? 0;
      imag[j] = m;
    }
  }
  for (let length = 2; length <= size; length <<= 1) {
    const angle = (-2 * Math.PI) / length;
    const stepR = Math.cos(angle);
    const stepI = Math.sin(angle);
    for (let start = 0; start < size; start += length) {
      let wr = 1;
      let wi = 0;
      for (let k = 0; k < length / 2; k++) {
        const a = start + k;
        const b = a + length / 2;
        const br = (real[b] ?? 0) * wr - (imag[b] ?? 0) * wi;
        const bi = (real[b] ?? 0) * wi + (imag[b] ?? 0) * wr;
        real[b] = (real[a] ?? 0) - br;
        imag[b] = (imag[a] ?? 0) - bi;
        real[a] = (real[a] ?? 0) + br;
        imag[a] = (imag[a] ?? 0) + bi;
        const next = wr * stepR - wi * stepI;
        wi = wr * stepI + wi * stepR;
        wr = next;
      }
    }
  }
}

/**
 * The power in each frequency bin of `samples[from, to)`, Hann-windowed and zero-padded to
 * `size` (a power of two). Bin `k` is at `k × rate / size` Hz.
 */
export function powerSpectrum(
  samples: Float32Array,
  from: number,
  to: number,
  size: number,
): Float64Array {
  const real = new Float64Array(size);
  const imag = new Float64Array(size);
  const count = Math.min(size, to - from);
  for (let i = 0; i < count; i++) {
    const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / count);
    real[i] = (samples[from + i] ?? 0) * window;
  }
  fft(real, imag);
  const power = new Float64Array(size / 2 + 1);
  for (let k = 0; k < power.length; k++) power[k] = (real[k] ?? 0) ** 2 + (imag[k] ?? 0) ** 2;
  return power;
}

/** The smallest power of two that is at least `count`, within the given limits. */
export function frameSize(count: number, least: number, most: number): number {
  let size = least;
  while (size < count && size < most) size *= 2;
  return size;
}

/** How much of one frequency a stretch of samples holds (Goertzel). Zero at or above Nyquist. */
function strength(
  samples: Float32Array,
  from: number,
  count: number,
  hertz: number,
  rate: number,
): number {
  if (hertz >= rate / 2) return 0;
  const coefficient = 2 * Math.cos((2 * Math.PI * hertz) / rate);
  let previous = 0;
  let before = 0;
  for (let i = 0; i < count; i++) {
    const next = (samples[from + i] ?? 0) + coefficient * previous - before;
    before = previous;
    previous = next;
  }
  return previous * previous + before * before - coefficient * previous * before;
}

const LOWEST_PITCH = 50;
const HIGHEST_PITCH = 6000;

/**
 * The pitch of `samples[from, to)` in Hz, or `null` when it has none that can be told:
 * noise, silence, too short, or too high for a period to be measured in whole samples.
 * Uses the normalised square difference function of McLeod and Wyvill.
 */
export function pitch(
  samples: Float32Array,
  from: number,
  to: number,
  rate: number,
): number | null {
  // Long enough for two periods of the lowest pitch, at any sample rate.
  const count = Math.min(to - from, Math.ceil((2.3 * rate) / LOWEST_PITCH));
  const longest = Math.min(Math.floor(rate / LOWEST_PITCH), Math.floor(count / 2));
  if (longest < 2) return null;
  const score = new Float64Array(longest + 2);
  for (let lag = 1; lag <= longest + 1; lag++) {
    let product = 0;
    let energy = 0;
    for (let i = 0; i + lag < count; i++) {
      const a = samples[from + i] ?? 0;
      const b = samples[from + i + lag] ?? 0;
      product += a * b;
      energy += a * a + b * b;
    }
    score[lag] = energy > 0 ? (2 * product) / energy : 0;
  }
  // Skip the first lobe around lag 0, then take the first clear peak: the true period,
  // not a multiple of it.
  let start = 1;
  while (start <= longest && (score[start] ?? 0) > 0) start++;
  let best = 0;
  for (let lag = start; lag <= longest; lag++) best = Math.max(best, score[lag] ?? 0);
  if (best < 0.8) return null;
  for (let lag = start; lag <= longest; lag++) {
    const here = score[lag] ?? 0;
    if (here >= 0.9 * best && here >= (score[lag - 1] ?? 0) && here >= (score[lag + 1] ?? 0)) {
      const before = score[lag - 1] ?? here;
      const after = score[lag + 1] ?? here;
      const bend = before - 2 * here + after;
      const shift = bend === 0 ? 0 : (0.5 * (before - after)) / bend;
      const found = rate / (lag + shift);
      if (found > HIGHEST_PITCH) return null;
      // A tone too high to resolve repeats at two or three of its periods too. Such a match
      // has nothing at its own frequency and everything at a multiple: not a pitch.
      const own = strength(samples, from, count, found, rate);
      const above = Math.max(
        strength(samples, from, count, found * 2, rate),
        strength(samples, from, count, found * 3, rate),
      );
      return own < 0.01 * above ? null : found;
    }
  }
  return null;
}
