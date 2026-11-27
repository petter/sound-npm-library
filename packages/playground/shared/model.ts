/**
 * The catalog: what the playground makes of a folder of sound files. One file is one group,
 * every `Sound` it exports is one entry. The pages and the snapshot tests both work from this.
 */

import type { Sound } from "sound-npm-library";
import { isSound } from "sound-npm-library";

import { humanize, slug } from "./text.ts";

/** What can be said about one sound, in the `meta` export of its file. */
export interface SoundMeta {
  /** Shown instead of the name made from the export. */
  readonly title?: string;
  /** What it sounds like. Default: the doc comment above the export. */
  readonly description?: string;
  /** When to play it: the moment in the game or the app it is for. */
  readonly use?: string;
  readonly tags?: readonly string[];
  /** Which roll of the random values is shown first and held by the snapshot. Default 0. */
  readonly seed?: number;
  /** `false` keeps this sound out of the snapshot tests. */
  readonly snapshot?: boolean;
}

/**
 * What a sound file can say about itself. Export it as `meta`:
 *
 * ```ts
 * export const meta: GroupMeta = {
 *   title: "Backgammon/Dice",
 *   description: "Everything the dice do.",
 *   sounds: { diceThrown: { use: "When the dice leave the hand." } },
 * };
 * ```
 */
export interface GroupMeta {
  /** Where the group sits in the sidebar, levels separated by `/`. Default: the file's path. */
  readonly title?: string;
  /** What the group is for. Default: the doc comment at the top of the file. */
  readonly description?: string;
  /** Notes on single sounds, by export name. */
  readonly sounds?: Readonly<Record<string, SoundMeta>>;
}

/** What the source of a file says about one export. */
export interface ExportDoc {
  readonly description: string;
  /** The statement that declares it, as written. */
  readonly source: string;
  /** What it leans on from its own file, as written: imports, and helpers with their comments. */
  readonly uses: string;
  /** The line it starts on, from 1. */
  readonly line: number;
}

export interface FileDocs {
  /** The doc comment at the top of the file. */
  readonly description: string;
  /** By export name, in the order they are written. */
  readonly exports: Readonly<Record<string, ExportDoc>>;
}

/** One sound file, as loaded: what it exports, or why it could not be loaded. */
export interface LoadedFile {
  /** Path from the project root, with forward slashes. */
  readonly file: string;
  readonly module?: Readonly<Record<string, unknown>>;
  readonly error?: string;
  readonly docs?: FileDocs;
}

export interface Entry {
  /** `file#name`: the same on the page, in the tests and on the server. */
  readonly id: string;
  /** The export name. */
  readonly name: string;
  readonly title: string;
  readonly sound: Sound;
  readonly description: string;
  readonly use: string;
  readonly tags: readonly string[];
  readonly seed: number;
  readonly snapshot: boolean;
  readonly source: string;
  /** The imports and helpers of its file that its source needs, to be read before it. */
  readonly uses: string;
  readonly line: number | null;
  /** Whether it has random values in it, so that other seeds sound different. */
  readonly varies: boolean;
}

export interface Group {
  /** Its place in the address bar: the levels of its title, as slugs. */
  readonly id: string;
  readonly file: string;
  /** The levels of the title: `["Backgammon", "Dice"]`. */
  readonly path: readonly string[];
  readonly title: string;
  readonly description: string;
  readonly entries: readonly Entry[];
  /** Exported functions: sound recipes that need arguments, so they cannot be shown. */
  readonly recipes: readonly string[];
  /** What is wrong with the file: it failed to load, or its `meta` names something missing. */
  readonly problems: readonly string[];
}

const EXTENSION = /\.sounds?\.[cm]?[jt]sx?$|\.[cm]?[jt]sx?$/;

function entryId(file: string, name: string): string {
  return `${file}#${name}`;
}

/** Where the snapshot of a sound is kept, from the project root. */
export function snapshotPath(file: string, name: string): string {
  const parts = file.split("/");
  const base = (parts.pop() ?? file).replace(/\.[cm]?[jt]sx?$/, "");
  return [...parts, "__snapshots__", base, `${name}.wav`].join("/");
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Whether a sound has random values in it: `vary`, `rand` or `pick`. */
export function usesChance(sound: Sound): boolean {
  const seen = (value: unknown): boolean => {
    if (Array.isArray(value)) return value.some(seen);
    if (!isRecord(value)) return false;
    const { kind } = value;
    if (kind === "rand" || kind === "vary" || kind === "choice" || kind === "pick") return true;
    return Object.values(value).some(seen);
  };
  return seen(sound.toJSON());
}

function pathOf(file: string, title: string): string[] {
  const levels =
    title === "" ? file.replace(EXTENSION, "").split("/").map(humanize) : title.split("/");
  const path = levels.map((level) => level.trim()).filter((level) => level !== "");
  return path.length > 0 ? path : [file];
}

function readEntry(
  file: string,
  name: string,
  sound: Sound,
  meta: Readonly<Record<string, unknown>>,
  doc: ExportDoc | undefined,
): Entry {
  const seed = meta["seed"];
  const tags = meta["tags"];
  return {
    id: entryId(file, name),
    name,
    title: text(meta["title"]) || humanize(name),
    sound,
    description: text(meta["description"]) || (doc?.description ?? ""),
    use: text(meta["use"]),
    tags: Array.isArray(tags) ? tags.filter((tag) => typeof tag === "string") : [],
    seed: typeof seed === "number" && Number.isFinite(seed) ? seed : 0,
    snapshot: meta["snapshot"] !== false,
    source: doc?.source ?? "",
    uses: doc?.uses ?? "",
    line: doc?.line ?? null,
    varies: usesChance(sound),
  };
}

function readGroup(loaded: LoadedFile): Group {
  const { file, docs } = loaded;
  const module = loaded.module ?? {};
  const meta = isRecord(module["meta"]) ? module["meta"] : {};
  const notes = isRecord(meta["sounds"]) ? meta["sounds"] : {};
  const path = pathOf(file, text(meta["title"]));
  const problems = loaded.error === undefined ? [] : [loaded.error];

  const order = Object.keys(docs?.exports ?? {});
  const place = (name: string): number => {
    const index = order.indexOf(name);
    return index === -1 ? order.length : index;
  };
  const names = Object.keys(module)
    .filter((name) => name !== "meta")
    .toSorted((a, b) => place(a) - place(b) || a.localeCompare(b));

  const entries: Entry[] = [];
  const recipes: string[] = [];
  for (const name of names) {
    const value = module[name];
    const note = notes[name];
    if (isSound(value)) {
      entries.push(readEntry(file, name, value, isRecord(note) ? note : {}, docs?.exports[name]));
    } else if (typeof value === "function") recipes.push(name);
  }
  for (const name of Object.keys(notes)) {
    if (!entries.some((entry) => entry.name === name)) {
      problems.push(`meta.sounds.${name}: the file exports no Sound called ${name}`);
    }
  }
  return {
    id: path.map(slug).join("/"),
    file,
    path,
    title: path.join(" / "),
    description: text(meta["description"]) || (docs?.description ?? ""),
    entries,
    recipes,
    problems,
  };
}

/** Turns loaded files into groups, in the order of their titles. Files that export no sound are left out. */
export function buildGroups(files: readonly LoadedFile[]): Group[] {
  const groups = files
    .map(readGroup)
    .filter((group) => group.entries.length > 0 || group.problems.length > 0)
    .toSorted((a, b) => a.title.localeCompare(b.title));
  // Two files may claim one title: keep their addresses apart.
  const taken = new Set<string>();
  const apart: Group[] = [];
  for (const group of groups) {
    let { id } = group;
    for (let n = 2; taken.has(id); n++) id = `${group.id}-${n}`;
    taken.add(id);
    apart.push(id === group.id ? group : { ...group, id });
  }
  return apart;
}
