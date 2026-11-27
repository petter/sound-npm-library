/** Lists that cut across the groups: what a search found, and the sounds whose snapshot needs a look. */

import type { JSX } from "preact";
import { useMemo, useState } from "preact/hooks";

import type { Group } from "../../shared/model.ts";
import { accept } from "../actions.ts";
import { Icon } from "../icons.tsx";
import type { Found } from "../state.ts";
import { app, endReview, listed, search } from "../state.ts";
import { useStore } from "../store.ts";
import { Actions, plural } from "./CollectionPage.tsx";
import { Row } from "./Row.tsx";

/** What the list holds now. It is new on every change; its ids say whether it differs. */
function useListed(): Found[] {
  const signature = useStore(app, (state) =>
    listed(state)
      .map((each) => each.entry.id)
      .join("\n"),
  );
  return useMemo(() => listed(app.get()), [signature]);
}

/** The found sounds as groups of their own, so that they can be played and taken away together. */
function asGroups(found: readonly Found[]): Group[] {
  const groups = [...new Set(found.map((each) => each.group))];
  return groups.map((group) =>
    Object.assign({}, group, {
      entries: found.filter((each) => each.group === group).map((each) => each.entry),
    }),
  );
}

export function FindPage({ query }: { query: string }): JSX.Element {
  const found = useListed();
  const tag = /^#\S+$/.test(query.trim());
  const clear = (
    <button class="key quiet" onClick={() => search("")}>
      <Icon name="close" /> Clear the search
    </button>
  );
  return (
    <article class="collection">
      <header class="collection-head">
        <h1>
          {found.length === 0 ? "No sound" : plural(found.length, "sound")}{" "}
          {tag ? "tagged" : found.length > 1 ? "match" : "matches"}{" "}
          <q>{tag ? query.trim().slice(1) : query.trim()}</q>
        </h1>
        {/* Where the list, and the search box in it, is out of sight: one to change the search with. */}
        <label class="find-box">
          <Icon name="search" size={14} />
          <input
            type="search"
            aria-label="Search sounds"
            value={query}
            onInput={(event) => search(event.currentTarget.value)}
          />
        </label>
        <p class="lede">
          {found.length === 0
            ? "Search looks at names, descriptions, when to play a sound, and tags. A word after # finds a tag."
            : "From every group. Search looks at names, descriptions, when to play a sound, and tags."}
        </p>
        {found.length > 0 ? (
          <Actions title={query.trim()} groups={asGroups(found)}>
            {clear}
          </Actions>
        ) : (
          <div class="actions">{clear}</div>
        )}
      </header>
      {found.length > 0 ? (
        <ul class="rows results">
          {found.map(({ group, entry }) => (
            <Row key={entry.id} group={group} entry={entry} from />
          ))}
        </ul>
      ) : null}
    </article>
  );
}

/** Names in a sentence, the first few of them: `Dice thrown, Credit and 3 more`. */
function names(found: readonly Found[]): string {
  const shown = found.slice(0, 4).map((each) => each.entry.title);
  return found.length > shown.length
    ? `${shown.join(", ")} and ${found.length - shown.length} more`
    : shown.join(", ");
}

/** What accepting everything will do to the files, part by part. */
function consequences(found: readonly Found[], obsolete: number): string[] {
  const { report } = app.get();
  const status = (each: Found): string | undefined =>
    report?.results.find((result) => result.id === each.entry.id)?.status;
  const changed = found.filter((each) => status(each) === "changed");
  const fresh = found.filter((each) => status(each) === "new");
  return [
    changed.length > 0 ? `replace ${changed.length} (${names(changed)})` : "",
    fresh.length > 0 ? `create ${fresh.length} (${names(fresh)})` : "",
    obsolete > 0 ? `delete ${obsolete} that no sound claims` : "",
  ].filter((part) => part !== "");
}

/** Accepting everything at once: asked twice, with what it will do spelled out. */
function AcceptAll({
  found,
  obsolete,
}: {
  found: readonly Found[];
  obsolete: number;
}): JSX.Element {
  const [asking, setAsking] = useState(false);
  const files = plural(found.length + obsolete, "snapshot file");
  if (!asking) {
    return (
      <button class="key quiet" onClick={() => setAsking(true)}>
        <Icon name="check" /> Accept all {found.length + obsolete}…
      </button>
    );
  }
  return (
    <div class="confirm" role="alertdialog" aria-label="Accept all">
      <p>
        This changes {files}: {consequences(found, obsolete).join(", ")}.
        {found.length > 0 ? " Have you heard them?" : ""}
      </p>
      <button
        class="key"
        onClick={() => {
          setAsking(false);
          void accept();
        }}
      >
        <Icon name="check" /> Accept {plural(found.length + obsolete, "snapshot")}
      </button>
      <button class="key quiet" onClick={() => setAsking(false)}>
        Cancel
      </button>
    </div>
  );
}

export function ReviewPage(): JSX.Element {
  const found = useListed();
  const report = useStore(app, (state) => state.report);
  const mode = useStore(app, (state) => state.info.mode);
  const obsolete = report?.obsolete ?? [];
  const errors =
    report?.results.filter((result) => result.status === "error" && result.name === "") ?? [];
  if (mode !== "dev") {
    return (
      <div class="empty">
        <h1>No snapshots here</h1>
        <p>
          Snapshots are compared where the sounds are worked on: run{" "}
          <code>sound-playground dev</code>. <a href="#/">See every sound</a>
        </p>
      </div>
    );
  }
  if (!report) {
    return (
      <div class="empty">
        <h1>Checking snapshots…</h1>
      </div>
    );
  }
  const clean = found.length + obsolete.length + errors.length === 0;
  return (
    <article class="collection">
      <header class="collection-head">
        <h1>
          {clean
            ? "Every sound matches its snapshot"
            : found.length === 0
              ? "The snapshots need a look"
              : `${plural(found.length, "sound")} need${found.length === 1 ? "s" : ""} a look`}
        </h1>
        <p class="lede">
          {clean
            ? "Nothing renders differently from what was last accepted. Change a sound, and it shows up here."
            : "A changed sound no longer renders to what its snapshot holds; a new one has no snapshot yet. Open one to hear it against its snapshot, and accept it when it is as it should be."}
        </p>
        <div class="actions">
          {found.length + obsolete.length > 0 ? (
            <AcceptAll found={found} obsolete={obsolete.length} />
          ) : null}
          {/* While the list is narrowed, the note at its top is the way out; here, when there is nothing left. */}
          {clean ? (
            <button class="key quiet" onClick={endReview}>
              Back to the sounds
            </button>
          ) : null}
        </div>
      </header>
      {errors.map((result) => (
        <div class="problem" role="alert" key={result.id}>
          <strong>{result.file} has a problem</strong>
          {result.details.map((detail) => (
            <pre key={detail}>{detail}</pre>
          ))}
        </div>
      ))}
      {found.length > 0 ? (
        <ul class="rows results">
          {found.map(({ group, entry }) => (
            <Row key={entry.id} group={group} entry={entry} from changes />
          ))}
        </ul>
      ) : null}
      {obsolete.length > 0 ? (
        <section class="group">
          <header class="group-head">
            <h2>{plural(obsolete.length, "snapshot")} no sound claims</h2>
            <p>Their sounds were renamed or removed. Accepting all deletes them.</p>
          </header>
          <ul class="paths">
            {obsolete.map((path) => (
              <li key={path}>
                <code>{path}</code>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </article>
  );
}
