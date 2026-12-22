/** What the page knows: the catalog, where the reader is, what they chose, how the snapshots stand. */

import type { Entry, Group } from "../shared/model.ts";
import type { SnapshotReport, SnapshotResult } from "../shared/status.ts";
import { createStore, type Store } from "./store.ts";

/**
 * Where the reader is: a sound; a collection (a group, a folder of groups, or, with an
 * empty path, everything); what a search found; or the sounds whose snapshot needs a look.
 */
export type Route =
  | { readonly page: "collection"; readonly path: string }
  | { readonly page: "sound"; readonly group: string; readonly name: string }
  | { readonly page: "find"; readonly query: string }
  | { readonly page: "review" };

export interface Settings {
  readonly theme: "system" | "light" | "dark";
  /** Play the open sound again whenever its source is saved. */
  readonly playOnSave: boolean;
  /** Play a sound when it is picked from the list. */
  readonly playOnOpen: boolean;
  readonly loop: boolean;
  readonly volume: number;
  /** Downloads: samples per second. */
  readonly rate: 44_100 | 48_000;
  /** Downloads: bits per sample. 32 is floating point. */
  readonly bits: 16 | 24 | 32;
  /** Show the spectrum under the waveform. */
  readonly spectrum: boolean;
}

export interface Info {
  readonly title: string;
  /** `dev` has a server behind it that knows about snapshots; `static` is a built site. */
  readonly mode: "dev" | "static" | "node";
  readonly folder: string;
  readonly sampleRate: number;
}

export interface AppState {
  /** The sound files the page was loaded with, from the project root. */
  readonly files: readonly string[];
  readonly groups: readonly Group[];
  readonly info: Info;
  readonly route: Route;
  readonly query: string;
  /** Show only the sounds whose snapshot needs a look. */
  readonly attention: boolean;
  /** The folders and groups of the list the reader opened or closed, by path. */
  readonly open: Readonly<Record<string, boolean>>;
  /** What was last asked to play, in words. */
  readonly heard: string;
  /** Whether sounds are being played one after the other: between two of them, nothing plays. */
  readonly running: boolean;
  /** The seed chosen for a sound, by entry id, where it is not the sound's own. */
  readonly seeds: Readonly<Record<string, number>>;
  readonly report: SnapshotReport | null;
  readonly checking: boolean;
  /** Why the snapshots could not be checked. */
  readonly snapshotError: string;
  readonly settings: Settings;
  readonly toast: string;
  /** Whether the sidebar is open, where it is a drawer. */
  readonly menu: boolean;
}

const SETTINGS_KEY = "sound-playground:settings";

const DEFAULTS: Settings = {
  theme: "system",
  playOnSave: true,
  playOnOpen: true,
  loop: false,
  volume: 0.8,
  rate: 44_100,
  bits: 16,
  spectrum: true,
};

function readSettings(): Settings {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}");
    return typeof stored === "object" && stored !== null ? { ...DEFAULTS, ...stored } : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
}

export function parseRoute(hash: string): Route {
  const parts = hash
    .replace(/^#\/?/, "")
    .split("/")
    .filter((part) => part !== "")
    .map((part) => decodeURIComponent(part));
  const [kind, ...rest] = parts;
  if (kind === "review") return { page: "review" };
  if (kind === "find") return { page: "find", query: rest.join("/") };
  if (kind === "s" && rest.length >= 2) {
    return { page: "sound", group: rest.slice(0, -1).join("/"), name: rest.at(-1) ?? "" };
  }
  return { page: "collection", path: kind === "g" ? rest.join("/") : "" };
}

export function hrefOf(route: Route): string {
  if (route.page === "sound") return `#/s/${route.group}/${encodeURIComponent(route.name)}`;
  if (route.page === "review") return "#/review";
  if (route.page === "find") return `#/find/${encodeURIComponent(route.query)}`;
  return route.path === "" ? "#/" : `#/g/${route.path}`;
}

export function soundRoute(group: Group, entry: Entry): Route {
  return { page: "sound", group: group.id, name: entry.name };
}

function startsAt(route: Route): Pick<AppState, "query" | "attention"> {
  return { query: route.page === "find" ? route.query : "", attention: route.page === "review" };
}

export const app: Store<AppState> = createStore<AppState>({
  files: [],
  groups: [],
  info: { title: "", mode: "static", folder: "", sampleRate: 44_100 },
  route: parseRoute(location.hash),
  ...startsAt(parseRoute(location.hash)),
  open: {},
  heard: "",
  running: false,
  seeds: {},
  report: null,
  checking: false,
  snapshotError: "",
  settings: readSettings(),
  toast: "",
  menu: false,
});

export function setSettings(patch: Partial<Settings>): void {
  const settings = { ...app.get().settings, ...patch };
  app.set({ settings });
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Blocked storage: the choice still holds for this visit.
  }
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;

/** Says something briefly at the bottom of the page. */
export function toast(text: string): void {
  app.set({ toast: text });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => app.set({ toast: "" }), 2600);
}

export function navigate(route: Route): void {
  location.hash = hrefOf(route);
}

/** The last page that was not a search: where clearing the search box goes back to. */
let before: Route = { page: "collection", path: "" };

/** Takes in a new address: the page, and what the page implies for the list. */
export function arrive(route: Route): void {
  const state = app.get();
  if (state.route.page !== "find") before = state.route;
  app.set({
    route,
    menu: false,
    // A search page is its query; the review page is the list narrowed to what needs a look.
    ...(route.page === "find" ? { query: route.query } : {}),
    // The review is of every sound that needs a look: a search left in the box would hide some.
    ...(route.page === "review" ? { attention: true, query: "" } : {}),
  });
}

/**
 * Searches as the reader types: what is found is the page. One entry in the history for a
 * whole search, however many letters it took, and an emptied box goes back where it began.
 */
export function search(query: string): void {
  app.set({ query });
  const { route } = app.get();
  if (query.trim() === "") {
    if (route.page === "find") navigate(before);
    return;
  }
  const address = hrefOf({ page: "find", query });
  if (route.page === "find") {
    history.replaceState(null, "", address);
    app.set({ route: { page: "find", query } });
  } else location.hash = address;
}

/** Stops narrowing the list to what needs a look. */
export function endReview(): void {
  app.set({ attention: false });
  if (app.get().route.page === "review") navigate(before);
}

/** How a snapshot stands, for the sounds that need a look: what is wrong first. */
const URGENCY = { error: 0, changed: 1, new: 2, match: 3 } as const;

/** The seed a sound is shown with: the one chosen here, or its own. */
export function seedOf(state: AppState, entry: Entry): number {
  return state.seeds[entry.id] ?? entry.seed;
}

export interface Found {
  readonly group: Group;
  readonly entry: Entry;
}

/** The sound a route points at. */
export function findSound(state: AppState, route: Route): Found | null {
  if (route.page !== "sound") return null;
  const group = state.groups.find((each) => each.id === route.group);
  const entry = group?.entries.find((each) => each.name === route.name);
  return group && entry ? { group, entry } : null;
}

/** The groups a collection holds: the one at `path`, and every one below it. */
export function groupsIn(groups: readonly Group[], path: string): Group[] {
  return groups.filter(
    (group) => path === "" || group.id === path || group.id.startsWith(`${path}/`),
  );
}

export function resultOf(report: SnapshotReport | null, id: string): SnapshotResult | undefined {
  return report?.results.find((result) => result.id === id);
}

/** Whether a sound matches what is typed in the search box. `#tag` matches a tag exactly. */
function matches(group: Group, entry: Entry, query: string): boolean {
  const terms = query
    .toLowerCase()
    .split(/\s+/)
    .filter((term) => term !== "");
  const text = [entry.name, entry.title, entry.description, entry.use, group.title, ...entry.tags]
    .join("\n")
    .toLowerCase();
  return terms.every((term) =>
    term.startsWith("#") && term.length > 1
      ? entry.tags.some((tag) => tag.toLowerCase() === term.slice(1))
      : text.includes(term),
  );
}

/** Every sound the sidebar lists now, in its order: what the arrow keys walk through. */
export function listed(state: AppState): Found[] {
  const found: Found[] = [];
  for (const group of state.groups) {
    for (const entry of group.entries) {
      if (!matches(group, entry, state.query)) continue;
      const status = resultOf(state.report, entry.id)?.status;
      if (state.attention && (status === undefined || status === "match")) continue;
      found.push({ group, entry });
    }
  }
  if (!state.attention) return found;
  const urgency = ({ entry }: Found): number =>
    URGENCY[resultOf(state.report, entry.id)?.status ?? "match"];
  return found.toSorted((a, b) => urgency(a) - urgency(b));
}
