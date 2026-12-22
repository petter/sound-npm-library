/** One sound as a row of a list: play it, read what it is for, see its shape and length, take it. */

import type { JSX } from "preact";
import { useState } from "preact/hooks";

import type { Entry, Group } from "../../shared/model.ts";
import { download, playKey, toggle } from "../actions.ts";
import { usePlaying } from "../audio.ts";
import { Icon } from "../icons.tsx";
import { app, hrefOf, resultOf, seedOf, soundRoute } from "../state.ts";
import { useStore } from "../store.ts";
import { Lamp } from "./Lamp.tsx";
import { Thumb } from "./Thumb.tsx";

export interface RowProps {
  readonly group: Group;
  readonly entry: Entry;
  /** Say which group it is from: for lists that mix groups. */
  readonly from?: boolean;
  /** Say what changed against the snapshot instead of what the sound is for: for the review. */
  readonly changes?: boolean;
}

export function Row({ group, entry, from = false, changes = false }: RowProps): JSX.Element {
  const seed = useStore(app, (state) => seedOf(state, entry));
  const sampleRate = useStore(app, (state) => state.info.sampleRate);
  const status = useStore(app, (state) => resultOf(state.report, entry.id)?.status);
  const summary = useStore(app, (state) => resultOf(state.report, entry.id)?.summary ?? "");
  const text =
    changes && status === "new"
      ? "No snapshot yet: nothing to compare it with."
      : changes && summary !== ""
        ? `Against its snapshot: ${summary}`
        : entry.use || entry.description;
  const playing = usePlaying();
  const [seconds, setSeconds] = useState<number | null>(null);
  const mine = playing?.key === playKey(entry, seed);
  return (
    <li class={`row${mine ? " row-playing" : ""}`}>
      <button
        class="key round"
        aria-label={`${mine ? "Stop" : "Play"} ${entry.title}`}
        onClick={() => toggle(entry)}
      >
        <Icon name={mine ? "stop" : "play"} size={14} />
      </button>
      <a class="row-main" href={hrefOf(soundRoute(group, entry))}>
        <span class="row-title">
          {entry.title}
          <Lamp status={status === "match" ? undefined : status} worded />
          {from ? <span class="row-from">{group.title}</span> : null}
        </span>
        <span class="row-text">{text}</span>
      </a>
      {/* For the pointer only: the button before it does the same for everyone else. */}
      <div class="row-thumb" aria-hidden="true" onClick={() => toggle(entry)}>
        <Thumb
          entry={entry}
          seed={seed}
          sampleRate={sampleRate}
          onTake={(take) => setSeconds(take.seconds)}
        />
      </div>
      <span class="row-length">{seconds === null ? "" : `${seconds.toFixed(2)} s`}</span>
      <button
        class="key quiet round"
        aria-label={`Download ${entry.title} as WAV`}
        title="Download WAV"
        onClick={() => download(entry)}
      >
        <Icon name="download" size={14} />
      </button>
    </li>
  );
}
