/** Pictures of sound: the waveform as an envelope, and the spectrum over time. */

/** The lowest and highest sample of each column, across every channel. */
export interface Envelope {
  readonly low: Float32Array;
  readonly high: Float32Array;
}

export function envelopeOf(channels: readonly Float32Array[], columns: number): Envelope {
  const low = new Float32Array(columns);
  const high = new Float32Array(columns);
  const frames = channels[0]?.length ?? 0;
  if (frames === 0) return { low, high };
  for (let column = 0; column < columns; column++) {
    const from = Math.floor((column / columns) * frames);
    const to = Math.max(from + 1, Math.floor(((column + 1) / columns) * frames));
    let min = Infinity;
    let max = -Infinity;
    for (const channel of channels) {
      for (let i = from; i < to && i < frames; i++) {
        const sample = channel[i] ?? 0;
        if (sample < min) min = sample;
        if (sample > max) max = sample;
      }
    }
    low[column] = Number.isFinite(min) ? min : 0;
    high[column] = Number.isFinite(max) ? max : 0;
  }
  return { low, high };
}

/** The largest sample an envelope reaches, either way. */
export function peakOf(envelope: Envelope): number {
  let peak = 0;
  for (let column = 0; column < envelope.low.length; column++) {
    peak = Math.max(
      peak,
      Math.abs(envelope.low[column] ?? 0),
      Math.abs(envelope.high[column] ?? 0),
    );
  }
  return peak;
}

/**
 * Draws an envelope as a filled trace around the middle of a box. One column is one pixel.
 * `gain` magnifies it; what would leave the box is cut off at its edge. A `curve` below 1
 * lifts the quiet parts, so that a tail shows next to the strike it follows.
 */
export function drawEnvelope(
  context: CanvasRenderingContext2D,
  envelope: Envelope,
  box: { x: number; y: number; width: number; height: number },
  color: string,
  gain = 1,
  curve = 1,
): void {
  const middle = box.y + box.height / 2;
  const scale = box.height / 2;
  const shape = (sample: number): number => {
    const level = Math.min(1, Math.abs(sample) * gain);
    return Math.sign(sample) * (curve === 1 ? level : level ** curve);
  };
  context.fillStyle = color;
  for (let column = 0; column < envelope.low.length; column++) {
    const top = middle - shape(envelope.high[column] ?? 0) * scale;
    const bottom = middle - shape(envelope.low[column] ?? 0) * scale;
    // Never thinner than a pixel: silence is still a line.
    context.fillRect(box.x + column, Math.min(top, bottom - 1), 1, Math.max(1, bottom - top));
  }
}

/** In-place radix-2 FFT. */
function fft(real: Float32Array, imaginary: Float32Array): void {
  const size = real.length;
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const r = real[i] ?? 0;
      real[i] = real[j] ?? 0;
      real[j] = r;
      const m = imaginary[i] ?? 0;
      imaginary[i] = imaginary[j] ?? 0;
      imaginary[j] = m;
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
        const br = (real[b] ?? 0) * wr - (imaginary[b] ?? 0) * wi;
        const bi = (real[b] ?? 0) * wi + (imaginary[b] ?? 0) * wr;
        real[b] = (real[a] ?? 0) - br;
        imaginary[b] = (imaginary[a] ?? 0) - bi;
        real[a] = (real[a] ?? 0) + br;
        imaginary[a] = (imaginary[a] ?? 0) + bi;
        const next = wr * stepR - wi * stepI;
        wi = wr * stepI + wi * stepR;
        wr = next;
      }
    }
  }
}

export const SPECTRUM_LOW_HZ = 40;
export const SPECTRUM_HIGH_HZ = 18_000;
const FFT_SIZE = 2048;
const FLOOR_DB = -84;

/**
 * The spectrum over time, as `columns` by `rows` levels from 0 (silent) to 1 (full scale).
 * Rows run from high to low on a logarithmic scale, the way pitch is heard.
 */
export function spectrogramOf(
  channels: readonly Float32Array[],
  sampleRate: number,
  columns: number,
  rows: number,
): Float32Array {
  const levels = new Float32Array(columns * rows);
  const frames = channels[0]?.length ?? 0;
  if (frames === 0) return levels;
  const window = Float32Array.from(
    { length: FFT_SIZE },
    (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1)),
  );
  const real = new Float32Array(FFT_SIZE);
  const imaginary = new Float32Array(FFT_SIZE);
  const top = Math.min(SPECTRUM_HIGH_HZ, sampleRate / 2);
  // The bin each row reads, lowest row last.
  const bins = Array.from({ length: rows + 1 }, (_, row) => {
    const hz = SPECTRUM_LOW_HZ * (top / SPECTRUM_LOW_HZ) ** (1 - row / rows);
    return (hz / sampleRate) * FFT_SIZE;
  });
  for (let column = 0; column < columns; column++) {
    const centre = Math.floor(((column + 0.5) / columns) * frames);
    for (let i = 0; i < FFT_SIZE; i++) {
      const at = centre - FFT_SIZE / 2 + i;
      let sample = 0;
      if (at >= 0 && at < frames) {
        for (const channel of channels) sample += channel[at] ?? 0;
        sample /= channels.length;
      }
      real[i] = sample * (window[i] ?? 0);
      imaginary[i] = 0;
    }
    fft(real, imaginary);
    for (let row = 0; row < rows; row++) {
      const from = Math.floor(bins[row + 1] ?? 0);
      const to = Math.max(from + 1, Math.ceil(bins[row] ?? 0));
      let power = 0;
      for (let bin = from; bin < to && bin < FFT_SIZE / 2; bin++) {
        power = Math.max(power, (real[bin] ?? 0) ** 2 + (imaginary[bin] ?? 0) ** 2);
      }
      // A full-scale sine through a Hann window peaks at a quarter of the size.
      const db = 10 * Math.log10(power / (FFT_SIZE / 4) ** 2 + 1e-12);
      levels[row * columns + column] = Math.min(1, Math.max(0, 1 - db / FLOOR_DB));
    }
  }
  return levels;
}

/** Steps a time axis can take, in seconds. */
const STEPS = [0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10];

/** The marks of a time axis: about one per `spacing` pixels, on round numbers. */
export function timeMarks(seconds: number, width: number, spacing = 90): number[] {
  const wanted = Math.max(1, width / spacing);
  const step = STEPS.find((each) => seconds / each <= wanted) ?? 10;
  const marks: number[] = [];
  for (let at = 0; at <= seconds + 1e-9; at += step) marks.push(Math.round(at * 1000) / 1000);
  return marks;
}
