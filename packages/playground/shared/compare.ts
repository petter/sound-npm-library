/** Telling two renders of a sound apart: by their samples, and in words. */

import type { Analysis, AudioData } from "sound-npm-library";

import type { Pcm } from "./wav.ts";

/**
 * The largest difference between two samples that still counts as the same, in dBFS. A
 * snapshot is a 16 bit file, whose steps are 90 dB down, and JavaScript engines differ from
 * each other by far less than that: −80 dBFS is three steps, and nothing anyone can hear.
 */
export const DEFAULT_TOLERANCE_DB = -80;

export interface Difference {
  /** Whether the two are the same, within the tolerance. */
  readonly same: boolean;
  /** The largest difference between two samples, in dBFS. −Infinity when there is none. */
  readonly peakDb: number;
  /** Seconds to the first sample that differs by more than the tolerance. */
  readonly firstAt: number | null;
  /** What differs in shape, one line each, labelled: `Sample rate`, `Channels`, `Length`. */
  readonly shape: readonly string[];
}

function seconds(value: number): string {
  return `${value.toFixed(3)} s`;
}

function layout(channels: number): string {
  return channels === 1 ? "mono" : channels === 2 ? "stereo" : `${channels} channels`;
}

function durationOf(pcm: Pcm): number {
  return (pcm.channels[0]?.length ?? 0) / pcm.sampleRate;
}

/** Compares what was expected (the snapshot) with what is (the render of today). */
export function compare(
  expected: Pcm,
  actual: Pcm,
  toleranceDb: number = DEFAULT_TOLERANCE_DB,
): Difference {
  const shape: string[] = [];
  if (expected.sampleRate !== actual.sampleRate) {
    shape.push(`Sample rate: ${expected.sampleRate} Hz became ${actual.sampleRate} Hz`);
  }
  if (expected.channels.length !== actual.channels.length) {
    shape.push(
      `Channels: ${layout(expected.channels.length)} became ${layout(actual.channels.length)}`,
    );
  }
  const before = expected.channels[0]?.length ?? 0;
  const after = actual.channels[0]?.length ?? 0;
  if (before !== after && expected.sampleRate === actual.sampleRate) {
    const [was, is] = [seconds(durationOf(expected)), seconds(durationOf(actual))];
    // A few samples do not show in milliseconds: then the samples are what to count.
    shape.push(
      was === is ? `Length: ${before} samples became ${after}` : `Length: ${was} became ${is}`,
    );
  }

  const tolerance = 10 ** (toleranceDb / 20);
  const frames = Math.min(before, after);
  let peak = 0;
  let first = -1;
  for (let c = 0; c < Math.min(expected.channels.length, actual.channels.length); c++) {
    const a = expected.channels[c];
    const b = actual.channels[c];
    if (!a || !b) continue;
    for (let i = 0; i < frames; i++) {
      const diff = Math.abs((a[i] ?? 0) - (b[i] ?? 0));
      if (diff > peak) peak = diff;
      if (diff > tolerance && (first === -1 || i < first)) first = i;
    }
  }
  return {
    same: shape.length === 0 && peak <= tolerance,
    peakDb: peak > 0 ? 20 * Math.log10(peak) : -Infinity,
    firstAt: first === -1 ? null : first / actual.sampleRate,
    shape,
  };
}

/** Samples as the audio the library's `analyze` takes. */
export function toAudioData(pcm: Pcm, seed = 0): AudioData {
  return { ...pcm, body: durationOf(pcm), tail: 0, seed, warnings: [] };
}

function signed(value: number, digits: number, unit: string): string {
  return `${value > 0 ? "+" : "−"}${Math.abs(value).toFixed(digits)} ${unit}`;
}

/** One thing that changed between two renders, as someone would hear it. */
export interface Change {
  /** What it is a change of: `Length`, `Loudness`, `Brightness`, `Pitch`. */
  readonly label: string;
  /** In full: `1.270 s became 1.450 s (+0.180 s, longer)`. */
  readonly text: string;
  /** In passing: `+0.180 s longer`. */
  readonly brief: string;
}

/**
 * What changed between two renders, as someone would hear it: longer or shorter, louder or
 * quieter, brighter or darker, higher or lower. Empty when nothing of that kind moved.
 */
export function describeChange(before: Analysis, after: Analysis): Change[] {
  const changes: Change[] = [];
  const was = before.body + before.tail;
  const length = after.body + after.tail - was;
  if (Math.abs(length) >= 0.001) {
    const word = length > 0 ? "longer" : "shorter";
    const by = signed(length, 3, "s");
    changes.push({
      label: "Length",
      text: `${seconds(was)} became ${seconds(was + length)} (${by}, ${word})`,
      brief: `${by} ${word}`,
    });
  }
  const level = after.rmsDb - before.rmsDb;
  if (Math.abs(level) >= 0.1) {
    const word = level > 0 ? "louder" : "quieter";
    const by = signed(level, 1, "dB");
    changes.push({ label: "Loudness", text: `${by}, ${word}`, brief: `${by} ${word}` });
  }
  if (before.centroidHz !== null && after.centroidHz !== null) {
    const centre = after.centroidHz - before.centroidHz;
    if (Math.abs(centre) >= Math.max(10, before.centroidHz * 0.02)) {
      const word = centre > 0 ? "brighter" : "darker";
      const by = signed(centre, 0, "Hz");
      changes.push({ label: "Brightness", text: `${by}, ${word}`, brief: `${by} ${word}` });
    }
  }
  if (before.pitchHz !== null && after.pitchHz !== null) {
    const pitch = after.pitchHz - before.pitchHz;
    if (Math.abs(pitch) >= Math.max(1, before.pitchHz * 0.01)) {
      const word = pitch > 0 ? "higher" : "lower";
      const by = signed(pitch, 0, "Hz");
      changes.push({ label: "Pitch", text: `${by}, ${word}`, brief: `${by} ${word}` });
    }
  }
  return changes;
}
