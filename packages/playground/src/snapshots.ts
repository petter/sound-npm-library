/**
 * The snapshot tests. A snapshot is a WAV file kept next to the sound file: what the sound
 * rendered to when it was last accepted. Testing renders every sound again and compares.
 */

import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { compare, describeChange, toAudioData } from "../shared/compare.ts";
import type { Entry, Group } from "../shared/model.ts";
import { snapshotPath } from "../shared/model.ts";
import type { SnapshotReport, SnapshotResult } from "../shared/status.ts";
import type { Pcm } from "../shared/wav.ts";
import { readWav } from "../shared/wav.ts";
import type { Project } from "./config.ts";
import { findSnapshots, findSoundFiles } from "./discover.ts";
import type { Library, Loader } from "./loader.ts";
import { collect } from "./loader.ts";

export interface SnapshotOptions {
  /** Which snapshots to write: none, those of sounds that have none yet, or every one that does not match. */
  readonly write?: "none" | "new" | "all";
  /** Only these entries, by id. What is wrong with other files is then not this run's business. */
  readonly only?: (id: string) => boolean;
  /**
   * Which obsolete snapshots to delete: none, every one, or these, by their path from the
   * project root (those among them that are obsolete: nothing else is ever deleted).
   */
  readonly prune?: "none" | "all" | readonly string[];
}

async function readIfThere(path: string): Promise<Uint8Array | null> {
  try {
    return await readFile(path);
  } catch {
    return null;
  }
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, index) => byte === b[index]);
}

function decibels(value: number): string {
  return Number.isFinite(value) ? `${value.toFixed(1).replace("-", "−")} dBFS` : "nothing";
}

/** What differs between the snapshot and the render of today. */
interface Differs {
  /** One thing per line, each labelled. */
  readonly details: readonly string[];
  /** The same in passing. */
  readonly summary: string;
}

const SAME: Differs = { details: [], summary: "" };

function difference(
  library: Library,
  project: Project,
  entry: Entry,
  expected: Uint8Array,
  actual: Uint8Array,
): Differs {
  if (sameBytes(expected, actual)) return SAME;
  const after = readWav(actual);
  let before: Pcm;
  try {
    before = readWav(expected);
  } catch (error) {
    // A snapshot that cannot be read is a sound that changed: accepting it writes a good one.
    const reason = error instanceof Error ? error.message : String(error);
    return {
      details: [`Snapshot: the file cannot be read (${reason})`],
      summary: "its snapshot cannot be read",
    };
  }
  const result = compare(before, after, project.toleranceDb);
  if (result.same) return SAME;
  const heard = describeChange(
    library.analyze(toAudioData(before, entry.seed)),
    library.analyze(toAudioData(after, entry.seed)),
  );
  // What is heard says how the length changed; the shape says it only when nothing else does.
  const shape = result.shape.filter(
    (line) => !(line.startsWith("Length:") && heard.some((change) => change.label === "Length")),
  );
  const from = result.firstAt?.toFixed(3);
  return {
    details: [
      ...heard.map((change) => `${change.label}: ${change.text}`),
      ...shape,
      ...(heard.length === 0 ? ["Heard: the same length, loudness and brightness"] : []),
      ...(from === undefined
        ? []
        : [
            `Largest difference, sample by sample: ${decibels(result.peakDb)}; the first is at ${from} s`,
          ]),
    ],
    summary:
      heard.length > 0 ? heard.map((change) => change.brief).join(", ") : "the detail changed",
  };
}

async function checkEntry(
  library: Library,
  project: Project,
  entry: Entry,
  write: "none" | "new" | "all",
): Promise<SnapshotResult> {
  const [file = "", name = ""] = entry.id.split("#");
  const path = snapshotPath(file, name);
  const base = { id: entry.id, file, name, path };
  try {
    // The name becomes a file name: one that is not a plain identifier could point anywhere.
    if (!/^[\w$]+$/.test(name)) {
      throw new Error(`"${name}" cannot be a file name: export the sound under a plain name`);
    }
    const actual = library.toWav(
      library.render(entry.sound, { seed: entry.seed, sampleRate: project.sampleRate }),
    );
    const expected = await readIfThere(join(project.root, path));
    const { details, summary } =
      expected === null ? SAME : difference(library, project, entry, expected, actual);
    const status = expected === null ? "new" : details.length === 0 ? "match" : "changed";
    const written = status === "new" ? write !== "none" : status === "changed" && write === "all";
    if (written) {
      await mkdir(dirname(join(project.root, path)), { recursive: true });
      await writeFile(join(project.root, path), actual);
    }
    return { ...base, status, details, summary, written };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { ...base, status: "error", details: [reason], summary: reason, written: false };
  }
}

function failed(group: Group): SnapshotResult[] {
  return group.problems.map((problem) => ({
    id: group.file,
    file: group.file,
    name: "",
    path: "",
    status: "error",
    details: [problem],
    summary: problem.split("\n")[0] ?? "",
    written: false,
  }));
}

/** Renders every sound of the project and compares each with its snapshot. */
export async function runSnapshots(
  project: Project,
  loader: Loader,
  options: SnapshotOptions = {},
): Promise<SnapshotReport> {
  const { write = "none", only, prune = "none" } = options;
  const [files, library] = await Promise.all([findSoundFiles(project), loader.library()]);
  const groups = await collect(project, loader, files);
  const kept = groups.flatMap((group) => group.entries.filter((entry) => entry.snapshot));
  const wanted = only ? kept.filter((entry) => only(entry.id)) : kept;

  const results: SnapshotResult[] = [
    ...groups.flatMap(failed).filter((result) => !only || only(result.id)),
    ...(await Promise.all(wanted.map((entry) => checkEntry(library, project, entry, write)))),
  ];

  // A file that failed to load claims nothing: its snapshots must not look abandoned. And a
  // run of a few sounds says nothing of the rest, unless it was told what to delete.
  const broken = groups.some((group) => group.problems.length > 0);
  const claimed = new Set(
    kept.map((entry) => snapshotPath(entry.id.split("#")[0] ?? "", entry.name)),
  );
  const obsolete =
    broken || (only && prune === "none")
      ? []
      : (await findSnapshots(project, files)).filter((path) => !claimed.has(path));
  const doomed = prune === "all" ? obsolete : obsolete.filter((path) => prune.includes(path));
  await Promise.all(doomed.map((path) => rm(join(project.root, path))));
  return {
    files,
    results,
    obsolete: prune === "all" ? obsolete : obsolete.filter((path) => !doomed.includes(path)),
    pruned: prune === "all" && doomed.length > 0,
  };
}

/**
 * The bytes of one snapshot, or `null` when there is none. Only a sound file of the project
 * and a plain export name are looked up: an id made to point elsewhere finds nothing.
 */
export async function readSnapshot(project: Project, id: string): Promise<Uint8Array | null> {
  const [file = "", name = ""] = id.split("#");
  if (!/^[\w$]+$/.test(name) || !(await findSoundFiles(project)).includes(file)) return null;
  return readIfThere(join(project.root, snapshotPath(file, name)));
}
