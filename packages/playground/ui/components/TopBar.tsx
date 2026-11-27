/** Across the top: where you are, how the snapshots stand, and the settings. */

import type { JSX } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";

import type { Group } from "../../shared/model.ts";
import { refreshSnapshots } from "../actions.ts";
import { deck } from "../audio.ts";
import { Icon } from "../icons.tsx";
import type { Route } from "../state.ts";
import { app, hrefOf, setSettings } from "../state.ts";
import { useStore } from "../store.ts";
import { Lamp } from "./Lamp.tsx";

interface Crumb {
  readonly label: string;
  /** Where it leads, or `null` for the page you are on when no address stands for it. */
  readonly route: Route | null;
  /** The way up from here: the one crumb a narrow screen has room for. */
  readonly up: boolean;
}

function crumbsOf(route: Route, groups: readonly Group[], title: string): Crumb[] {
  const path = route.page === "sound" ? route.group : route.page === "collection" ? route.path : "";
  const ids = path === "" ? [] : path.split("/");
  const group = groups.find((each) => each.id === path || each.id.startsWith(`${path}/`));
  // The way up: from a sound, its last crumb; from a collection, the one before its own;
  // from a search or the review, the top.
  const up = route.page === "sound" ? ids.length : route.page === "collection" ? ids.length - 1 : 0;
  const place = (label: string, to: Route | null, index: number): Crumb => ({
    label,
    route: to,
    up: index === up,
  });
  return [
    place(title, { page: "collection", path: "" }, 0),
    ...ids.map((id, index) =>
      place(
        group?.path[index] ?? id,
        { page: "collection", path: ids.slice(0, index + 1).join("/") },
        index + 1,
      ),
    ),
    ...(route.page === "find" ? [place("Search", null, -1)] : []),
    ...(route.page === "review" ? [place("Review", null, -1)] : []),
  ];
}

function Crumbs(): JSX.Element {
  const route = useStore(app, (state) => state.route);
  const groups = useStore(app, (state) => state.groups);
  const title = useStore(app, (state) => state.info.title);
  const crumbs = useMemo(() => crumbsOf(route, groups, title), [route, groups, title]);
  return (
    <ol class="crumbs" aria-label="Where you are">
      {crumbs.map((crumb) => (
        <li key={crumb.label} class={crumb.up ? "crumb-up" : undefined}>
          {crumb.route ? <a href={hrefOf(crumb.route)}>{crumb.label}</a> : crumb.label}
        </li>
      ))}
    </ol>
  );
}

function plural(count: number, one: string): string {
  return `${count} ${one}${count === 1 ? "" : "s"}`;
}

/** How the snapshots stand, and the way to the ones that need a look. */
function SnapshotSummary(): JSX.Element | null {
  const mode = useStore(app, (state) => state.info.mode);
  const report = useStore(app, (state) => state.report);
  const checking = useStore(app, (state) => state.checking);
  const error = useStore(app, (state) => state.snapshotError);
  const reviewing = useStore(app, (state) => state.route.page === "review");
  if (mode !== "dev") return null;
  if (error !== "") {
    return (
      <button class="summary" title={error} onClick={() => refreshSnapshots()}>
        <Lamp status="error" quiet /> Snapshots could not be checked. Try again
      </button>
    );
  }
  if (!report) return <span class="summary quiet">Checking snapshots…</span>;
  const count = (status: string): number =>
    report.results.filter((result) => result.status === status).length;
  const changed = count("changed");
  const fresh = count("new");
  const errors = count("error");
  const obsolete = report.obsolete.length;
  if (changed + fresh + errors + obsolete === 0) {
    return (
      <span class={`summary quiet${checking ? " busy" : ""}`}>
        <Lamp status="match" quiet /> All {plural(count("match"), "snapshot")} match
      </span>
    );
  }
  const parts = [
    changed > 0 ? `${changed} changed` : "",
    fresh > 0 ? `${fresh} new` : "",
    errors > 0 ? plural(errors, "error") : "",
    obsolete > 0 ? `${obsolete} obsolete` : "",
  ].filter((part) => part !== "");
  const status = errors > 0 ? "error" : changed > 0 ? "changed" : "new";
  return (
    <a
      class={`summary summary-${status}${checking ? " busy" : ""}`}
      href={hrefOf({ page: "review" })}
      aria-current={reviewing ? "page" : undefined}
      title="See the sounds whose snapshot needs a look"
    >
      <Lamp status={status} quiet />
      <span class="summary-long">{parts.join(", ")}</span>
      <span class="summary-short">{changed + fresh + errors + obsolete} to review</span>
      <span class="summary-go">Review</span>
    </a>
  );
}

function Choice<T extends string | number>(props: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
}): JSX.Element {
  return (
    <fieldset class="choice">
      <legend>{props.label}</legend>
      <div class="segments">
        {props.options.map(([value, label]) => (
          <button
            key={value}
            aria-pressed={props.value === value}
            onClick={() => props.onChange(value)}
          >
            {label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

const SHORTCUTS: readonly (readonly [string, string])[] = [
  ["Space", "Play or stop"],
  ["↓ ↑", "Next or previous sound"],
  ["L", "Loop"],
  ["R", "Roll a new variation"],
  ["/", "Search"],
];

const SNAPSHOT_SHORTCUT = ["S", "Hear the snapshot of a changed sound"] as const;

function SettingsMenu(): JSX.Element {
  const [open, setOpen] = useState(false);
  const settings = useStore(app, (state) => state.settings);
  const mode = useStore(app, (state) => state.info.mode);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (event: Event): void => {
      const outside = !(event.target instanceof Node && box.current?.contains(event.target));
      if (event instanceof KeyboardEvent ? event.key === "Escape" : outside) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  return (
    <div class="menu" ref={box}>
      <button
        class="key quiet"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen(!open)}
      >
        <Icon name="settings" /> Settings
      </button>
      {open ? (
        <div class="menu-panel" role="dialog" aria-label="Settings">
          {/* Where the bar has no room for it. */}
          <div class="menu-volume">
            <Volume />
          </div>
          <Choice
            label="Appearance"
            value={settings.theme}
            options={[
              ["system", "System"],
              ["light", "Light"],
              ["dark", "Dark"],
            ]}
            onChange={(theme) => setSettings({ theme })}
          />
          <Choice
            label="Downloads: sample rate"
            value={settings.rate}
            options={[
              [44_100, "44.1 kHz"],
              [48_000, "48 kHz"],
            ]}
            onChange={(rate) => setSettings({ rate })}
          />
          <Choice
            label="Downloads: bit depth"
            value={settings.bits}
            options={[
              [16, "16 bit"],
              [24, "24 bit"],
              [32, "32 bit float"],
            ]}
            onChange={(bits) => setSettings({ bits })}
          />
          <label class="check">
            <input
              type="checkbox"
              checked={settings.spectrum}
              onChange={(event) => setSettings({ spectrum: event.currentTarget.checked })}
            />
            Show the spectrum under the waveform
          </label>
          <label class="check">
            <input
              type="checkbox"
              checked={settings.playOnOpen}
              onChange={(event) => setSettings({ playOnOpen: event.currentTarget.checked })}
            />
            Play a sound when it is picked from the list
          </label>
          {mode === "dev" ? (
            <label class="check">
              <input
                type="checkbox"
                checked={settings.playOnSave}
                onChange={(event) => setSettings({ playOnSave: event.currentTarget.checked })}
              />
              Play the open sound when its file is saved
            </label>
          ) : null}
          <dl class="shortcuts">
            {[...SHORTCUTS, ...(mode === "dev" ? [SNAPSHOT_SHORTCUT] : [])].map(([keys, what]) => (
              <div key={keys}>
                <dt>
                  <kbd>{keys}</kbd>
                </dt>
                <dd>{what}</dd>
              </div>
            ))}
          </dl>
        </div>
      ) : null}
    </div>
  );
}

function Volume(): JSX.Element {
  const volume = useStore(app, (state) => state.settings.volume);
  useEffect(() => {
    deck.volume = volume;
  }, [volume]);
  return (
    <label class="volume" title="Volume">
      <Icon name="volume" />
      <input
        type="range"
        min="0"
        max="1"
        step="0.01"
        value={volume}
        aria-label="Volume"
        onInput={(event) => setSettings({ volume: Number(event.currentTarget.value) })}
      />
    </label>
  );
}

export function TopBar(): JSX.Element {
  return (
    <header class="top">
      <button
        class="key quiet top-menu"
        aria-label="Show the list of sounds"
        onClick={() => app.set({ menu: true })}
      >
        <Icon name="menu" />
      </button>
      <Crumbs />
      <div class="top-tools">
        <SnapshotSummary />
        <Volume />
        <SettingsMenu />
      </div>
    </header>
  );
}
