/** How a sound stands against its snapshot, with the means to hear both and to accept the new one. */

import type { JSX } from "preact";

import type { Entry } from "../../shared/model.ts";
import { snapshotPath } from "../../shared/model.ts";
import type { SnapshotResult } from "../../shared/status.ts";
import type { Pcm } from "../../shared/wav.ts";
import {
  accept,
  play,
  playKey,
  setSeed,
  snapshotKey,
  stopAll,
  toggleSnapshot,
} from "../actions.ts";
import type { Playing } from "../audio.ts";
import { Icon } from "../icons.tsx";
import type { Found } from "../state.ts";
import { app, hrefOf, listed, soundRoute } from "../state.ts";
import { useStore } from "../store.ts";
import { Lamp, STATUS_LABEL } from "./Lamp.tsx";

export interface SnapshotProps {
  readonly entry: Entry;
  readonly file: string;
  readonly seed: number;
  readonly result: SnapshotResult | undefined;
  readonly ghost: Pcm | null;
  readonly playing: Playing | null;
}

/** Where a sound is among those that need a look, and which one comes after it. */
interface Place {
  readonly at: number;
  readonly of: number;
  readonly next: Found | null;
}

/** While the list is narrowed to what needs a look: this sound's place in it. */
function usePlace(entry: Entry): Place | null {
  const signature = useStore(app, (state) => {
    if (!state.attention) return "";
    const list = listed(state);
    const index = list.findIndex((each) => each.entry.id === entry.id);
    return index === -1 ? "" : `${index}/${list.map((each) => each.entry.id).join("\n")}`;
  });
  if (signature === "") return null;
  const list = listed(app.get());
  const at = list.findIndex((each) => each.entry.id === entry.id);
  // The one after this, round to the first again: every sound can be passed over and come back to.
  const next = list.length > 1 ? (list[(at + 1) % list.length] ?? null) : null;
  return { at: at + 1, of: list.length, next };
}

/** The way through the sounds that need a look, without having to accept one to get to the next. */
function Queue({ place }: { place: Place }): JSX.Element {
  return (
    <p class="snap-queue">
      <a href={hrefOf({ page: "review" })}>
        {place.at} of {place.of} that need a look
      </a>
      {place.next ? (
        <a class="snap-next" href={hrefOf(soundRoute(place.next.group, place.next.entry))}>
          Next: {place.next.entry.title} <Icon name="chevron" size={12} />
        </a>
      ) : null}
    </p>
  );
}

/** What changed, as a table: what it is a change of, and how. A line with no label spans both. */
function Details({ lines }: { lines: readonly string[] }): JSX.Element | null {
  if (lines.length === 0) return null;
  return (
    <ul class="snap-details" aria-label="What changed">
      {lines.map((line) => {
        const cut = line.indexOf(": ");
        // A message of an error has colons of its own, and no label: it is shown whole.
        const labelled = cut > 0 && cut < 40 && !line.slice(0, cut).includes("\n");
        return (
          <li key={line}>
            {labelled ? <span>{line.slice(0, cut)}</span> : null}
            <span class={labelled ? undefined : "snap-whole"}>
              {labelled ? line.slice(cut + 2) : line}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function Snapshot(props: SnapshotProps): JSX.Element | null {
  const { entry, file, seed, result, ghost, playing } = props;
  const place = usePlace(entry);
  if (!entry.snapshot) {
    return (
      <section class="snap">
        <p class="snap-line">
          Kept out of the snapshot tests: <code>meta.sounds.{entry.name}.snapshot</code> is false.
        </p>
      </section>
    );
  }
  if (!result) return null;
  const path = snapshotPath(file, entry.name);
  const other = seed !== entry.seed;
  const back = (
    <button class="link" onClick={() => setSeed(entry, entry.seed)}>
      Go back to seed {entry.seed}
    </button>
  );
  if (result.status === "match") {
    return (
      <section class="snap">
        <p class="snap-line">
          <Lamp status="match" quiet /> {STATUS_LABEL.match}
          <code class="snap-path">{path}</code>
        </p>
        {other ? (
          <p class="snap-line">
            The snapshot holds seed {entry.seed}; you are hearing seed {seed}. {back}
          </p>
        ) : null}
      </section>
    );
  }
  const now = playing?.key === playKey(entry, seed);
  const then = playing?.key === snapshotKey(entry);
  return (
    <section class={`snap snap-${result.status}`}>
      <div class="snap-head">
        <h2>
          <Lamp status={result.status} quiet /> {STATUS_LABEL[result.status]}
        </h2>
        {place ? <Queue place={place} /> : null}
      </div>
      {result.status === "new" ? (
        <p>
          Accept it, and the tests will tell you when it stops sounding like this. The snapshot is a
          WAV file kept at <code>{path}</code>.
        </p>
      ) : null}
      <Details lines={result.details} />
      {result.status === "changed" && other ? (
        <p>
          The snapshot holds seed {entry.seed}, and you are hearing seed {seed}. {back} to see and
          hear the two side by side.
        </p>
      ) : null}
      <div class="snap-actions">
        {result.status === "changed" && ghost ? (
          <div class="listen" role="group" aria-label="Hear both">
            <button
              class="key quiet"
              aria-pressed={now}
              onClick={() => (now ? stopAll() : play(entry))}
            >
              <Icon name={now ? "stop" : "play"} />
              <span class="swatch swatch-now" /> Hear it now
            </button>
            <button
              class="key quiet"
              aria-pressed={then}
              aria-keyshortcuts="S"
              onClick={() => void toggleSnapshot(entry)}
            >
              <Icon name={then ? "stop" : "play"} />
              <span class="swatch swatch-then" /> Hear the snapshot <kbd aria-hidden="true">S</kbd>
            </button>
          </div>
        ) : null}
        {result.status === "error" ? null : (
          <button class="key" onClick={() => void accept([entry])}>
            <Icon name="check" /> Accept as snapshot
          </button>
        )}
      </div>
    </section>
  );
}
