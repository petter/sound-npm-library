/**
 * A collection: one group, a folder of groups (a scene), or everything. Sounds as rows, to
 * play down the list or take away as a pack.
 */

import type { ComponentChildren, JSX } from "preact";
import { useMemo } from "preact/hooks";

import type { Entry, Group } from "../../shared/model.ts";
import { downloadAll, playAll, playKey, stopAll, toggle } from "../actions.ts";
import { usePlaying } from "../audio.ts";
import { formatOf } from "../download.ts";
import { Icon } from "../icons.tsx";
import { app, groupsIn, hrefOf, resultOf, seedOf, soundRoute } from "../state.ts";
import { useStore } from "../store.ts";
import type { Branch } from "../tree.ts";
import { countOf, groupsOf, treeOf } from "../tree.ts";
import { Lamp } from "./Lamp.tsx";
import { Row } from "./Row.tsx";
import { Thumb } from "./Thumb.tsx";

function Problems({ group }: { group: Group }): JSX.Element | null {
  if (group.problems.length === 0) return null;
  return (
    <div class="problem" role="alert">
      <strong>{group.file} has a problem</strong>
      {group.problems.map((problem) => (
        <pre key={problem}>{problem}</pre>
      ))}
    </div>
  );
}

function Recipes({ group }: { group: Group }): JSX.Element | null {
  const [first] = group.recipes;
  if (first === undefined) return null;
  return (
    <p class="recipes">
      Not listed:{" "}
      {group.recipes.map((name, index) => (
        <>
          {index > 0 ? ", " : ""}
          <code>{name}</code>
        </>
      ))}
      . {group.recipes.length === 1 ? "It is a function" : "They are functions"}, and a function
      needs arguments to become a sound. Export what it returns to list it:{" "}
      <code>export const name = {first}()</code>
    </p>
  );
}

function GroupSection({ group, heading }: { group: Group; heading: boolean }): JSX.Element {
  return (
    <section class="group">
      {heading ? (
        <header class="group-head">
          <h2>
            <a href={hrefOf({ page: "collection", path: group.id })}>
              {group.path.at(-1)} <Icon name="chevron" size={14} />
            </a>
          </h2>
          {group.description ? <p>{group.description}</p> : null}
        </header>
      ) : null}
      <Problems group={group} />
      <ul class="rows">
        {group.entries.map((entry) => (
          <Row key={entry.id} group={group} entry={entry} />
        ))}
      </ul>
      <Recipes group={group} />
    </section>
  );
}

export function plural(count: number, one: string): string {
  return `${count} ${one}${count === 1 ? "" : "s"}`;
}

export interface ActionsProps {
  /** What the ZIP is called. */
  readonly title: string;
  readonly groups: readonly Group[];
  /** More to do, after playing and taking. */
  readonly children?: ComponentChildren;
}

/** Play everything, take everything. While anything plays, it says what, and stops it. */
export function Actions({ title, groups, children }: ActionsProps): JSX.Element {
  // A run of sounds is still on between two of them, when for a moment nothing plays.
  const sounding = usePlaying() !== null;
  const running = useStore(app, (state) => state.running);
  const playing = sounding || running;
  const heard = useStore(app, (state) => state.heard);
  const settings = useStore(app, (state) => state.settings);
  const entries = groups.flatMap((group) => group.entries);
  return (
    <div class="actions">
      {playing ? (
        <button class="key play" onClick={stopAll}>
          <Icon name="stop" /> Stop
        </button>
      ) : (
        <button class="key play" onClick={() => playAll(entries)} disabled={entries.length === 0}>
          <Icon name="play" /> Play all {entries.length}
        </button>
      )}
      <button
        class="key quiet"
        onClick={() => downloadAll(title, groups)}
        disabled={entries.length === 0}
      >
        <Icon name="download" /> Download all as ZIP
      </button>
      {children}
      <span class="actions-note" role="status">
        {playing
          ? `Playing ${heard}`
          : `WAV files at ${formatOf(settings)}, with a list of what each is for`}
      </span>
    </div>
  );
}

const EXAMPLE = `import { mix, noise, sine } from "sound-npm-library";

/** A stone set down on another: a hard, bright click. */
export const click = mix(
  noise().bandpass(3200, 1.4).pluck(0.035).gain(0.5),
  sine(420).pluck(0.06).gain(0.1),
);`;

function Empty({ folder }: { folder: string }): JSX.Element {
  return (
    <div class="empty">
      <h1>No sounds yet</h1>
      <p>
        The playground shows every <code>Sound</code> exported by a file named{" "}
        <code>*.sounds.ts</code> in <code>{folder}</code>. Make one, and it appears here as you save
        it:
      </p>
      <pre class="code">
        <code>{EXAMPLE}</code>
      </pre>
    </div>
  );
}

/** One sound on the front page: a small screen that plays when pressed, and its name, which opens it. */
function Chip({ group, entry }: { group: Group; entry: Entry }): JSX.Element {
  const seed = useStore(app, (state) => seedOf(state, entry));
  const sampleRate = useStore(app, (state) => state.info.sampleRate);
  const status = useStore(app, (state) => resultOf(state.report, entry.id)?.status);
  const playing = usePlaying();
  const mine = playing?.key === playKey(entry, seed);
  return (
    <li class="chip">
      <button
        class="chip-screen"
        aria-label={`${mine ? "Stop" : "Play"} ${entry.title}`}
        aria-pressed={mine}
        onClick={() => toggle(entry)}
      >
        <Thumb entry={entry} seed={seed} sampleRate={sampleRate} width={92} height={34} />
      </button>
      <a class="chip-name" href={hrefOf(soundRoute(group, entry))} title={entry.title}>
        <Lamp status={status === "match" ? undefined : status} /> {entry.title}
      </a>
    </li>
  );
}

function IndexGroup({ group, label }: { group: Group; label: string }): JSX.Element {
  return (
    <li class="index-row">
      <a class="index-main" href={hrefOf({ page: "collection", path: group.id })}>
        <span class="index-title">
          {label} <Icon name="chevron" size={14} />
        </span>
        <span class="index-count">{plural(group.entries.length, "sound")}</span>
      </a>
      <div class="index-body">
        <p class="index-text">{group.description || group.problems[0]}</p>
        <ul class="chips">
          {group.entries.map((entry) => (
            <Chip key={entry.id} group={group} entry={entry} />
          ))}
        </ul>
      </div>
    </li>
  );
}

/** A folder on the front page: the scene as a whole first, then the groups in it. */
function IndexBranch({ branch }: { branch: Branch }): JSX.Element {
  if (branch.children.length === 0 && branch.group) {
    return <IndexGroup group={branch.group} label={branch.label} />;
  }
  const groups = groupsOf(branch);
  return (
    <li class="index-scene">
      <a class="index-scene-head" href={hrefOf({ page: "collection", path: branch.path })}>
        <span class="index-title">
          {branch.label} <Icon name="chevron" size={16} />
        </span>
        <span class="index-count">
          {plural(countOf(branch), "sound")} in {plural(groups.length, "group")}: hear them in
          order, or take them all
        </span>
      </a>
      <ul>
        {groups.map((group) => (
          <IndexGroup key={group.id} group={group} label={group.path.slice(1).join(" / ")} />
        ))}
      </ul>
    </li>
  );
}

function Home({ groups }: { groups: readonly Group[] }): JSX.Element {
  const info = useStore(app, (state) => state.info);
  const tree = useMemo(() => treeOf(groups), [groups]);
  if (groups.length === 0) return <Empty folder={info.folder} />;
  const sounds = groups.reduce((sum, group) => sum + group.entries.length, 0);
  return (
    <article class="collection">
      <header class="collection-head">
        <h1>{info.title}</h1>
        <p class="lede">
          {plural(sounds, "sound")} in {plural(groups.length, "group")}, each one written in code.
          Press a screen to hear a sound, its name to read what it is for, and take them with you.
        </p>
        <Actions title={info.title} groups={groups} />
      </header>
      <ul class="index">
        {tree.map((branch) => (
          <IndexBranch key={branch.path} branch={branch} />
        ))}
      </ul>
    </article>
  );
}

export function CollectionPage({ path }: { path: string }): JSX.Element {
  const all = useStore(app, (state) => state.groups);
  if (path === "") return <Home groups={all} />;
  const groups = groupsIn(all, path);
  const [first] = groups;
  if (!first) {
    return (
      <div class="empty">
        <h1>Nothing here</h1>
        <p>
          No group lives at this address any more. <a href="#/">See every sound</a>
        </p>
      </div>
    );
  }
  const single = groups.length === 1 && first.id === path;
  const title = single ? first.title : first.path.slice(0, path.split("/").length).join(" / ");
  const sounds = groups.reduce((sum, group) => sum + group.entries.length, 0);
  return (
    <article class="collection">
      <header class="collection-head">
        <h1>{single ? first.path.at(-1) : title}</h1>
        <p class="lede">
          {single
            ? first.description || plural(sounds, "sound")
            : `${plural(sounds, "sound")} in ${plural(groups.length, "group")}.`}
        </p>
        <Actions title={title} groups={groups} />
      </header>
      {groups.map((group) => (
        <GroupSection key={group.id} group={group} heading={!single} />
      ))}
    </article>
  );
}
