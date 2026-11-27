/** The command line: render the sounds a module exports to WAV files, or report on them. */

import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import type { Analysis } from "../analyze/analyze.ts";
import { analyze } from "../analyze/analyze.ts";
import { describe } from "../analyze/describe.ts";
import type { RenderOptions } from "../render/render.ts";
import { render } from "../render/render.ts";
import type { Sound } from "../sound.ts";
import { isSound } from "../sound.ts";
import { writeWav } from "./index.ts";

/** Where the command writes: swapped out in tests. */
export interface Output {
  out(text: string): void;
  err(text: string): void;
}

const USAGE = `Usage:
  render <file> [--out <dir>] [--seed <n>] [--rate <hz>] [--bits 16|24|32]
      Writes every Sound the module exports to <dir>/<name>.wav (default: the current folder).
  describe <file> [--seed <n>] [--rate <hz>] [--json]
      One line per exported Sound: length, level, brightness, pitch, warnings.
  describe <file>#<name> [--seed <n>] [--rate <hz>] [--json]
      The full report for one exported Sound.

<file> is a .js or .ts module. Export sounds as values: export const click: Sound = ...`;

const IMPORT_HINT =
  "Node runs .ts files by stripping their types: relative imports need their .ts extension, and path aliases and enums are not supported.";

interface Loaded {
  readonly sounds: readonly (readonly [string, Sound])[];
  /** Exported functions: probably sound factories, which need arguments to become sounds. */
  readonly factories: readonly string[];
}

async function load(file: string): Promise<Loaded> {
  const module: unknown = await import(pathToFileURL(resolve(file)).href);
  const sounds: [string, Sound][] = [];
  const factories: string[] = [];
  if (typeof module === "object" && module !== null) {
    for (const [name, value] of Object.entries(module)) {
      if (isSound(value)) sounds.push([name, value]);
      else if (typeof value === "function") factories.push(name);
    }
  }
  return { sounds, factories };
}

function table(rows: readonly (readonly string[])[]): string {
  const widths =
    rows[0]?.map((_, column) => Math.max(...rows.map((row) => row[column]?.length ?? 0))) ?? [];
  return rows
    .map((row) =>
      row
        .map((cell, column) => cell.padEnd(widths[column] ?? 0))
        .join("  ")
        .trimEnd(),
    )
    .join("\n");
}

function summary(name: string, a: Analysis): string[] {
  return [
    name,
    `${(a.body + a.tail).toFixed(2)} s`,
    `${a.peakDb.toFixed(1)} dBFS`,
    `${a.rmsDb.toFixed(1)} dBFS`,
    a.centroidHz === null ? "-" : `${a.centroidHz} Hz`,
    a.pitchHz === null ? "-" : `${Math.round(a.pitchHz)} Hz`,
    a.warnings.length === 0
      ? ""
      : `${a.warnings.length} warning${a.warnings.length === 1 ? "" : "s"}`,
  ];
}

function warningLines(reports: readonly (readonly [string, Analysis])[]): string[] {
  return reports.flatMap(([name, report]) =>
    report.warnings.map((warning) => `${name}: ${warning}`),
  );
}

function skipped(factories: readonly string[]): string[] {
  if (factories.length === 0) return [];
  return [
    `skipped ${factories.join(", ")}: ${factories.length === 1 ? "a function, not a Sound" : "functions, not Sounds"}. Export a value to include it: export const name: Sound = ${factories[0] ?? "make"}()`,
  ];
}

function number(value: string | undefined, name: string): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new TypeError(`--${name} must be a number, got "${value}"`);
  return parsed;
}

/**
 * Runs the command line with the given arguments. Returns the exit code: 0 when everything
 * asked for was done, 1 otherwise.
 */
export async function run(argv: readonly string[], output: Output): Promise<number> {
  try {
    const { values, positionals } = parseArgs({
      args: [...argv],
      allowPositionals: true,
      options: {
        out: { type: "string" },
        seed: { type: "string" },
        rate: { type: "string" },
        bits: { type: "string" },
        json: { type: "boolean" },
        help: { type: "boolean", short: "h" },
      },
    });
    const [command, target] = positionals;
    if (values.help || command === undefined) {
      output.out(USAGE);
      return values.help ? 0 : 1;
    }
    if ((command !== "render" && command !== "describe") || target === undefined) {
      output.err(USAGE);
      return 1;
    }

    const seed = number(values.seed, "seed");
    const sampleRate = number(values.rate, "rate");
    const options: RenderOptions = {
      ...(seed === undefined ? {} : { seed }),
      ...(sampleRate === undefined ? {} : { sampleRate }),
    };
    const [file = target, wanted] = target.split("#");

    let loaded: Loaded;
    try {
      loaded = await load(file);
    } catch (error) {
      output.err(
        `could not load ${file}: ${error instanceof Error ? error.message : String(error)}\n${IMPORT_HINT}`,
      );
      return 1;
    }
    const sounds =
      wanted === undefined ? loaded.sounds : loaded.sounds.filter(([name]) => name === wanted);
    if (sounds.length === 0) {
      const found = loaded.sounds.map(([name]) => name).join(", ") || "none";
      output.err(
        wanted === undefined
          ? `${file} exports no Sound. ${skipped(loaded.factories).join(" ")}`.trim()
          : `${file} has no exported Sound named "${wanted}" (found: ${found})`,
      );
      return 1;
    }

    if (command === "render") {
      const bits = number(values.bits, "bits") ?? 16;
      if (bits !== 16 && bits !== 24 && bits !== 32)
        throw new RangeError(`--bits must be 16, 24 or 32, got ${bits}`);
      const written = await Promise.all(
        sounds.map(async ([name, sound]) => {
          const path = join(values.out ?? ".", `${name}.wav`);
          const report = analyze(await writeWav(path, sound, { ...options, bitDepth: bits }));
          return { name, path, report };
        }),
      );
      const reports = written.map(({ name, report }) => [name, report] as const);
      const rows = written.map(({ path, report }) => [
        path,
        `${(report.body + report.tail).toFixed(2)} s`,
        `peak ${report.peakDb.toFixed(1)} dBFS`,
      ]);
      output.out([table(rows), ...warningLines(reports), ...skipped(loaded.factories)].join("\n"));
      return 0;
    }

    if (wanted !== undefined) {
      const [, sound] = sounds[0] ?? [];
      if (sound)
        output.out(
          values.json ? JSON.stringify(analyze(sound, options), null, 2) : describe(sound, options),
        );
      return 0;
    }
    const reports = sounds.map(([name, sound]) => [name, analyze(render(sound, options))] as const);
    if (values.json) {
      output.out(JSON.stringify(Object.fromEntries(reports), null, 2));
      return 0;
    }
    const rows = [
      ["sound", "length", "peak", "rms", "centre", "pitch", ""],
      ...reports.map(([name, report]) => summary(name, report)),
    ];
    output.out([table(rows), ...warningLines(reports), ...skipped(loaded.factories)].join("\n"));
    return 0;
  } catch (error) {
    output.err(error instanceof Error ? error.message : String(error));
    return 1;
  }
}
