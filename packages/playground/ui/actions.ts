/** What the reader can do: play, move between sounds, accept snapshots, download. */

import { toAudioData } from "../shared/compare.ts";
import type { Entry, Group } from "../shared/model.ts";
import type { Pcm } from "../shared/wav.ts";
import { deck, tryTake } from "./audio.ts";
import { downloadPack, downloadSound, formatOf } from "./download.ts";
import { acceptSnapshots, fetchReport, fetchSnapshot } from "./snapshots.ts";
import {
  app,
  findSound,
  listed,
  navigate,
  resultOf,
  seedOf,
  setSettings,
  soundRoute,
  toast,
} from "./state.ts";

/** What the deck calls the render of a sound it plays. */
export function playKey(entry: Entry, seed: number): string {
  return `${entry.id}@${seed}`;
}

export function snapshotKey(entry: Entry): string {
  return `${entry.id}@snapshot`;
}

export interface PlayOptions {
  /** Seconds into the sound to start from. */
  readonly from?: number;
  readonly loop?: boolean;
  /** What to call it while it plays, when its title is not enough: its place in a run. */
  readonly heard?: string;
}

export function play(entry: Entry, options: PlayOptions = {}): void {
  const state = app.get();
  const seed = seedOf(state, entry);
  const take = tryTake(entry.sound, seed, state.info.sampleRate);
  if (take instanceof Error) return toast(`${entry.name} cannot be rendered: ${take.message}`);
  app.set({ heard: options.heard ?? entry.title });
  deck.play(take.audio, playKey(entry, seed), {
    loop: options.loop ?? state.settings.loop,
    ...(options.from === undefined ? {} : { from: options.from }),
  });
}

/** Whether a sound is what plays now: as it is, or as its snapshot holds it. */
function isPlaying(entry: Entry): boolean {
  const key = deck.playing?.key;
  return key === playKey(entry, seedOf(app.get(), entry)) || key === snapshotKey(entry);
}

/** Plays a sound, or stops it if it is the one playing. */
export function toggle(entry: Entry): void {
  if (isPlaying(entry)) stopAll();
  else play(entry);
}

export function playSnapshot(entry: Entry, pcm: Pcm, from?: number): void {
  app.set({ heard: `${entry.title}, as its snapshot holds it` });
  deck.play(toAudioData(pcm, entry.seed), snapshotKey(entry), {
    loop: app.get().settings.loop,
    ...(from === undefined ? {} : { from }),
  });
}

/** Plays the snapshot of a sound, or stops it if it is what plays. For comparing by ear. */
export async function toggleSnapshot(entry: Entry): Promise<void> {
  if (deck.playing?.key === snapshotKey(entry)) return stopAll();
  // Only a sound that differs from its snapshot has two versions to tell apart.
  if (resultOf(app.get().report, entry.id)?.status !== "changed") return;
  const pcm = await snapshotOf(entry);
  if (pcm) playSnapshot(entry, pcm);
}

export function setSeed(entry: Entry, seed: number): void {
  const seeds = { ...app.get().seeds, [entry.id]: Math.max(0, Math.round(seed)) };
  app.set({ seeds });
  play(entry);
}

/** A seed nobody has heard yet. */
export function roll(entry: Entry): void {
  setSeed(entry, Math.floor(Math.random() * 100_000));
}

export function setLoop(loop: boolean): void {
  setSettings({ loop });
  // The sound that is playing takes the change with it: looping one keeps going, unlooping lets it end.
  const found = findSound(app.get(), app.get().route);
  if (found && deck.playing?.key === playKey(found.entry, seedOf(app.get(), found.entry))) {
    play(found.entry, { from: deck.position() ?? 0, loop });
  }
}

/** Moves to the sound after or before the open one in the sidebar. */
export function step(by: 1 | -1): void {
  const state = app.get();
  const list = listed(state);
  if (list.length === 0) return;
  const open = findSound(state, state.route);
  const index = open ? list.findIndex((each) => each.entry.id === open.entry.id) : -1;
  const next =
    list[
      index === -1 ? (by === 1 ? 0 : list.length - 1) : (index + by + list.length) % list.length
    ];
  if (!next) return;
  navigate(soundRoute(next.group, next.entry));
  if (state.settings.playOnOpen) play(next.entry);
}

let pending: ReturnType<typeof setTimeout> | undefined;
let asked = 0;

const RELOADED_KEY = "sound-playground:reloaded-for";

/**
 * Whether the server has other sound files than this page was loaded with: one was added or
 * removed while the page could not be told. Loading again fixes that; it is tried once per
 * list of files, so that a page which still differs afterwards is left in peace.
 */
function outOfDate(files: readonly string[]): boolean {
  const theirs = files.toSorted().join("\n");
  const mine = app.get().files.toSorted().join("\n");
  try {
    if (theirs === mine) {
      sessionStorage.removeItem(RELOADED_KEY);
      return false;
    }
    if (sessionStorage.getItem(RELOADED_KEY) === theirs) return false;
    sessionStorage.setItem(RELOADED_KEY, theirs);
    return true;
  } catch {
    return false;
  }
}

async function check(): Promise<void> {
  const mine = ++asked;
  app.set({ checking: true });
  try {
    const report = await fetchReport();
    if (mine !== asked) return;
    if (outOfDate(report.files)) return location.reload();
    app.set({ report, checking: false, snapshotError: "" });
  } catch (error) {
    if (mine !== asked) return;
    app.set({
      checking: false,
      snapshotError: error instanceof Error ? error.message : String(error),
    });
  }
}

/** Asks the server how the snapshots stand. Asked often, it answers the last question only. */
export function refreshSnapshots(delay = 0): void {
  if (app.get().info.mode !== "dev") return;
  clearTimeout(pending);
  pending = setTimeout(() => void check(), delay);
}

/**
 * While the list is narrowed to what needs a look, accepting a sound is done with it: go to
 * the next one, or, when none is left, to the page that says so.
 */
function moveOn(): void {
  const state = app.get();
  if (!state.attention) return;
  const left = listed(state);
  const open = findSound(state, state.route);
  if (left.length === 0) return navigate({ page: "review" });
  if (!open || left.some((each) => each.entry.id === open.entry.id)) return;
  const [next] = left;
  if (next) navigate(soundRoute(next.group, next.entry));
}

/** Accepts what sounds render to now as their snapshots: these ones, or every one that differs. */
export async function accept(entries?: readonly Entry[]): Promise<void> {
  const mine = ++asked;
  app.set({ checking: true });
  try {
    const report = await acceptSnapshots(entries?.map((entry) => entry.id));
    if (mine === asked) app.set({ report, checking: false, snapshotError: "" });
    const [only] = entries ?? [];
    toast(
      entries?.length === 1 && only
        ? `Accepted ${only.name} as its snapshot`
        : "Accepted every change",
    );
    moveOn();
  } catch (error) {
    app.set({ checking: false });
    toast(`Could not accept: ${error instanceof Error ? error.message : String(error)}`);
  }
}

const snapshots = new Map<string, Promise<Pcm | null>>();

/** The samples of a sound's snapshot. Kept until the snapshots are checked again. */
export function snapshotOf(entry: Entry): Promise<Pcm | null> {
  let known = snapshots.get(entry.id);
  if (!known) {
    known = fetchSnapshot(entry.id).catch(() => null);
    snapshots.set(entry.id, known);
  }
  return known;
}

app.subscribe(
  (() => {
    let last = app.get().report;
    return () => {
      const { report } = app.get();
      if (report !== last) snapshots.clear();
      last = report;
    };
  })(),
);

export function download(entry: Entry): void {
  try {
    downloadSound(app.get(), entry);
    toast(`Downloaded ${entry.name}.wav (${formatOf(app.get().settings)})`);
  } catch (error) {
    toast(`Could not download: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export function downloadAll(title: string, groups: readonly Group[]): void {
  try {
    const count = downloadPack(app.get(), title, groups);
    toast(`Downloaded ${count} sounds as a ZIP (${formatOf(app.get().settings)})`);
  } catch (error) {
    toast(`Could not download: ${error instanceof Error ? error.message : String(error)}`);
  }
}

let queue: Entry[] = [];

/** Plays sounds one after the other. Anything else that plays or stops ends the run. */
export function playAll(entries: readonly Entry[]): void {
  queue = [...entries];
  const total = entries.length;
  app.set({ running: total > 0 });
  const next = (): void => {
    const entry = queue.shift();
    if (!entry) return app.set({ running: false });
    const key = playKey(entry, seedOf(app.get(), entry));
    play(entry, { loop: false, heard: `${entry.title}, ${total - queue.length} of ${total}` });
    const stop = deck.subscribe(() => {
      if (deck.playing?.key === key) return;
      stop();
      // Ended by itself: go on. Replaced by something else: the run is over.
      if (deck.playing === null && queue.length > 0) setTimeout(next, 180);
      else {
        queue = [];
        app.set({ running: false });
      }
    });
  };
  next();
}

export function stopAll(): void {
  queue = [];
  app.set({ running: false });
  deck.stop();
}
