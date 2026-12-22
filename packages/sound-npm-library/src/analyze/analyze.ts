/** `analyze`: what a sound is like, in numbers, for an author who cannot hear it. */

import type { AudioData, RenderOptions } from "../render/render.ts";
import { toAudio } from "../render/render.ts";
import type { Sound } from "../sound.ts";
import { frameSize, pitch, powerSpectrum } from "./spectrum.ts";

/** −1 dBFS as an amplitude: a peak above this leaves too little room. */
const LOW_HEADROOM = 10 ** (-1 / 20);

/** Levels are reported in dB relative to full scale; this stands for silence. */
export const SILENCE_DB = -120;

/** The level of each band of the spectrum, in dBFS. Together they add up to the overall RMS. */
export interface Bands {
  /** Below 60 Hz: felt more than heard, absent on small speakers. */
  readonly sub: number;
  /** 60 to 250 Hz: weight, thump, body. */
  readonly low: number;
  /** 250 Hz to 2 kHz: where most pitch and character sits. */
  readonly mid: number;
  /** 2 to 6 kHz: presence, attack, clarity. */
  readonly high: number;
  /** Above 6 kHz: sparkle, hiss, air. */
  readonly air: number;
}

/** One stretch of the sound. */
export interface Slice {
  /** Seconds from the start of the sound to the start of the slice. */
  readonly time: number;
  /** RMS level in dBFS. */
  readonly levelDb: number;
  /** The centre of mass of the spectrum: higher is brighter. `null` in silence. */
  readonly centroidHz: number | null;
  /** The pitch, or `null` when the slice has none (noise, silence). */
  readonly pitchHz: number | null;
}

/** What `analyze` reports. Plain data. */
export interface Analysis {
  readonly seed: number;
  readonly sampleRate: number;
  readonly channels: number;
  /** Seconds that sequencing sees. */
  readonly body: number;
  /** Seconds that ring on after the body. */
  readonly tail: number;
  /** The highest sample, in dBFS. Above 0 means it clips. */
  readonly peakDb: number;
  /** Overall loudness (RMS), in dBFS. */
  readonly rmsDb: number;
  /** The average sample value: should be near 0. */
  readonly dcOffset: number;
  /** How many samples are outside ±1. */
  readonly clippedSamples: number;
  /** Seconds at which something audibly starts. */
  readonly onsets: readonly number[];
  readonly bands: Bands;
  /** Overall brightness: the centre of mass of the spectrum. `null` in silence. */
  readonly centroidHz: number | null;
  /** The typical pitch across the sound, or `null` when it has none. */
  readonly pitchHz: number | null;
  /** Up to eight equal stretches, in order. */
  readonly slices: readonly Slice[];
  readonly warnings: readonly string[];
}

function toDb(amplitude: number): number {
  return amplitude > 0 ? Math.max(SILENCE_DB, 20 * Math.log10(amplitude)) : SILENCE_DB;
}

function round(value: number, digits = 1): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

type Channels = readonly Float32Array[];

function energy(samples: Float32Array, from: number, to: number): number {
  let total = 0;
  for (let i = from; i < to; i++) total += (samples[i] ?? 0) ** 2;
  return total;
}

/** The level of a stretch across every channel. Channels are never summed first: two that cancel are still heard. */
function rms(channels: Channels, from: number, to: number): number {
  if (to <= from || channels.length === 0) return 0;
  const total = channels.reduce((sum, channel) => sum + energy(channel, from, to), 0);
  return Math.sqrt(total / ((to - from) * channels.length));
}

/** The channel with the most in it over a stretch: the one to take the pitch from. */
function loudest(channels: Channels, from: number, to: number): Float32Array {
  let best = channels[0] ?? new Float32Array(0);
  let most = -1;
  for (const channel of channels) {
    const amount = energy(channel, from, to);
    if (amount > most) {
      most = amount;
      best = channel;
    }
  }
  return best;
}

/** Seconds at which something audibly starts: the level jumps 6 dB above anything in the 50 ms before. */
function findOnsets(channels: Channels, length: number, rate: number): number[] {
  const hop = Math.max(1, Math.round(0.005 * rate));
  const levels: number[] = [];
  for (let start = 0; start < length; start += hop) {
    levels.push(toDb(rms(channels, start, Math.min(length, start + hop))));
  }
  const onsets: number[] = [];
  let last = -Infinity;
  levels.forEach((level, index) => {
    const before = Math.max(SILENCE_DB, ...levels.slice(Math.max(0, index - 10), index));
    if (level > -50 && level - before > 6 && index - last >= 10) {
      onsets.push(round((index * hop) / rate, 2));
      last = index;
    }
  });
  return onsets;
}

interface Spectrum {
  /** Share of the power in each band, adding up to 1. */
  readonly shares: readonly number[];
  readonly centroid: number | null;
  /** Share of the power below 40 Hz and above 16 kHz. */
  readonly unheard: number;
}

const BAND_EDGES = [60, 250, 2000, 6000];

/** The spectrum of a stretch, its power added up over overlapping frames and over channels. */
function spectrumOf(channels: Channels, from: number, to: number, rate: number): Spectrum {
  const size = frameSize(to - from, 1024, 4096);
  const shares = [0, 0, 0, 0, 0];
  let total = 0;
  let weighted = 0;
  let unheard = 0;
  for (const samples of channels) {
    for (let start = from; start < to; start += size / 2) {
      const power = powerSpectrum(samples, start, Math.min(to, start + size), size);
      for (let k = 1; k < power.length; k++) {
        const hz = (k * rate) / size;
        const p = power[k] ?? 0;
        const band = BAND_EDGES.findIndex((edge) => hz < edge);
        const index = band === -1 ? 4 : band;
        shares[index] = (shares[index] ?? 0) + p;
        total += p;
        weighted += p * hz;
        if (hz < 40 || hz > 16_000) unheard += p;
      }
      if (start + size >= to) break;
    }
  }
  if (total <= 0) return { shares, centroid: null, unheard: 0 };
  return {
    shares: shares.map((share) => share / total),
    centroid: weighted / total,
    unheard: unheard / total,
  };
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? null;
}

function signed(value: number): string {
  return `${value >= 0 ? "+" : ""}${value}`;
}

/**
 * Measures a sound: how long, how loud, how bright, what pitch, where it starts, and what
 * is wrong with it. The same numbers `describe()` prints.
 *
 * ```ts
 * const { peakDb, warnings } = analyze(click);
 * ```
 */
export function analyze(input: Sound | AudioData, options: RenderOptions = {}): Analysis {
  const audio = toAudio(input, options);
  const rate = audio.sampleRate;
  const { channels } = audio;
  const length = channels[0]?.length ?? 0;

  let peak = 0;
  let clipped = 0;
  let offset = 0;
  for (const channel of channels) {
    let sum = 0;
    for (const sample of channel) {
      const size = Math.abs(sample);
      if (size > peak) peak = size;
      if (size > 1) clipped++;
      sum += sample;
    }
    // The offset of the worst channel: two that lean opposite ways do not cancel.
    const mean = sum / Math.max(1, channel.length);
    if (Math.abs(mean) > Math.abs(offset)) offset = mean;
  }
  const level = rms(channels, 0, length);
  const peakDb = round(toDb(peak));
  const rmsDb = round(toDb(level));
  const dcOffset = round(offset, 4);

  const whole = spectrumOf(channels, 0, length, rate);
  const band = (index: number): number => {
    const share = whole.shares[index] ?? 0;
    return share > 0
      ? round(Math.max(SILENCE_DB, toDb(level) + 10 * Math.log10(share)))
      : SILENCE_DB;
  };

  const count = Math.min(8, Math.max(1, Math.floor(length / (0.02 * rate))));
  const slices: Slice[] = [];
  for (let index = 0; index < count; index++) {
    const from = Math.floor((index * length) / count);
    const to = Math.floor(((index + 1) * length) / count);
    const levelDb = round(toDb(rms(channels, from, to)));
    const audible = levelDb > -80;
    const centroid = audible ? spectrumOf(channels, from, to, rate).centroid : null;
    const note = audible ? pitch(loudest(channels, from, to), from, to, rate) : null;
    slices.push({
      time: round(from / rate, 3),
      levelDb,
      centroidHz: centroid === null ? null : Math.round(centroid),
      pitchHz: note === null ? null : round(note),
    });
  }

  const warnings = [...audio.warnings];
  if (clipped > 0) {
    warnings.push(
      `clips: ${clipped} samples are outside ±1 (peak ${signed(peakDb)} dBFS): lower the gain by ${round(peakDb + 1)} dB or more`,
    );
  } else if (peak > LOW_HEADROOM) {
    warnings.push(`low headroom: peak is ${signed(peakDb)} dBFS; leave about 1 dB`);
  }
  if (length > 0 && peakDb < -60) {
    warnings.push(
      `nothing above -60 dBFS (peak ${peakDb} dBFS): it will not be heard; raise the gain`,
    );
  }
  const first = Math.max(...channels.map((channel) => Math.abs(channel[0] ?? 0)), 0);
  const final = Math.max(...channels.map((channel) => Math.abs(channel[length - 1] ?? 0)), 0);
  if (first > 0.02)
    warnings.push(
      `starts at ${round(first, 2)}, not at zero: it will click; shape it with .pluck(), .env() or .for()`,
    );
  if (final > 0.02)
    warnings.push(
      `ends at ${round(final, 2)}, not at zero: it will click; shape it with .pluck(), .env() or .for()`,
    );
  if (Math.abs(dcOffset) > 0.02) warnings.push(`DC offset of ${dcOffset}: add .highpass(20)`);
  if (peakDb >= -60 && whole.unheard > 0.8) {
    warnings.push(
      "most of the energy is below 40 Hz or above 16 kHz: most speakers will not play it",
    );
  }

  return {
    seed: audio.seed,
    sampleRate: rate,
    channels: channels.length,
    body: round(audio.body, 4),
    tail: round(audio.tail, 4),
    peakDb,
    rmsDb,
    dcOffset,
    clippedSamples: clipped,
    onsets: findOnsets(channels, length, rate),
    bands: { sub: band(0), low: band(1), mid: band(2), high: band(3), air: band(4) },
    centroidHz: whole.centroid === null || peakDb <= SILENCE_DB ? null : Math.round(whole.centroid),
    pitchHz: median(slices.flatMap((slice) => (slice.pitchHz === null ? [] : [slice.pitchHz]))),
    slices,
    warnings,
  };
}
