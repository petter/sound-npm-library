/** `describe`: the numbers of `analyze`, laid out as text an agent or a person can read. */

import type { AudioData, RenderOptions } from "../render/render.ts";
import type { Sound } from "../sound.ts";
import type { Analysis } from "./analyze.ts";
import { analyze, SILENCE_DB } from "./analyze.ts";

export interface DescribeOptions extends RenderOptions {
  /** Another sound to compare with: the report ends with what differs from it. */
  readonly compare?: Sound | AudioData;
}

const BAR_WIDTH = 20;
const BAR_FLOOR = -60;

function db(value: number): string {
  return value <= SILENCE_DB ? "silent" : `${value.toFixed(1)} dB`;
}

function dbfs(value: number): string {
  return value <= SILENCE_DB ? "silent" : `${value.toFixed(1)} dBFS`;
}

function hz(value: number | null): string {
  return value === null ? "-" : `${Math.round(value)} Hz`;
}

function seconds(value: number): string {
  return `${value.toFixed(3)} s`;
}

/** A bar from −60 dB (empty) to 0 dB (full). */
function bar(levelDb: number): string {
  const share = Math.min(1, Math.max(0, (levelDb - BAR_FLOOR) / -BAR_FLOOR));
  return "#".repeat(Math.round(share * BAR_WIDTH));
}

function table(rows: readonly (readonly string[])[]): string[] {
  const widths =
    rows[0]?.map((_, column) => Math.max(...rows.map((row) => row[column]?.length ?? 0))) ?? [];
  return rows.map((row) =>
    row
      .map((cell, column) => cell.padEnd(widths[column] ?? 0))
      .join("  ")
      .trimEnd(),
  );
}

function report(a: Analysis): string[] {
  const { bands } = a;
  const layout = a.channels === 1 ? "mono" : "stereo";
  const lines = [
    `length   ${seconds(a.body + a.tail)} (body ${seconds(a.body)}, tail ${seconds(a.tail)}), ${layout}, ${a.sampleRate} Hz, seed ${a.seed}`,
    `level    peak ${dbfs(a.peakDb)}, rms ${dbfs(a.rmsDb)}`,
    `bright   centre ${hz(a.centroidHz)}, pitch ${hz(a.pitchHz)}`,
    `bands    sub ${db(bands.sub)} | low ${db(bands.low)} | mid ${db(bands.mid)} | high ${db(bands.high)} | air ${db(bands.air)}`,
    `onsets   ${a.onsets.length === 0 ? "none" : a.onsets.map(seconds).join(", ")}`,
    "",
    ...table([
      ["time", "level", "centre", "pitch", "0 dB = full bar"],
      ...a.slices.map((slice) => [
        seconds(slice.time),
        db(slice.levelDb),
        hz(slice.centroidHz),
        hz(slice.pitchHz),
        bar(slice.levelDb),
      ]),
    ]),
  ];
  if (a.warnings.length > 0)
    lines.push("", "warnings", ...a.warnings.map((warning) => `  - ${warning}`));
  return lines;
}

function change(
  now: number,
  before: number,
  unit: string,
  digits: number,
  words: readonly [string, string],
): string {
  const difference = now - before;
  const amount = Math.abs(difference).toFixed(digits);
  if (Number(amount) === 0) return "the same";
  return `${difference > 0 ? "+" : "-"}${amount} ${unit} (${difference > 0 ? words[0] : words[1]})`;
}

function comparison(a: Analysis, b: Analysis): string[] {
  const lines = [
    `length   ${change(a.body + a.tail, b.body + b.tail, "s", 3, ["longer", "shorter"])}`,
    `peak     ${change(a.peakDb, b.peakDb, "dB", 1, ["louder", "quieter"])}`,
    `rms      ${change(a.rmsDb, b.rmsDb, "dB", 1, ["louder", "quieter"])}`,
  ];
  if (a.centroidHz !== null && b.centroidHz !== null) {
    lines.push(`centre   ${change(a.centroidHz, b.centroidHz, "Hz", 0, ["brighter", "darker"])}`);
  }
  if (a.pitchHz !== null && b.pitchHz !== null) {
    lines.push(`pitch    ${change(a.pitchHz, b.pitchHz, "Hz", 0, ["higher", "lower"])}`);
  }
  for (const name of ["sub", "low", "mid", "high", "air"] as const) {
    const now = a.bands[name];
    const before = b.bands[name];
    if (now <= SILENCE_DB && before <= SILENCE_DB) continue;
    lines.push(`${name.padEnd(8)} ${change(now, before, "dB", 1, ["more", "less"])}`);
  }
  return lines;
}

/**
 * A text report on a sound: length, level, brightness, pitch, a level bar per stretch, and
 * warnings. With `compare`, also what changed from another sound, so an edit meant to make
 * something "shorter and darker" can be checked without hearing it.
 *
 * ```ts
 * console.log(describe(click, { compare: previousClick }));
 * ```
 */
export function describe(input: Sound | AudioData, options: DescribeOptions = {}): string {
  const analysis = analyze(input, options);
  const lines = report(analysis);
  if (options.compare !== undefined) {
    lines.push(
      "",
      "compared with the other",
      ...comparison(analysis, analyze(options.compare, options)).map((line) => `  ${line}`),
    );
  }
  return lines.join("\n");
}
