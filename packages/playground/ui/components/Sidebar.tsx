/** The list of everything: groups as a tree, a search box, and how each sound's snapshot stands. */

import type { JSX } from "preact";
import { useEffect, useMemo, useRef } from "preact/hooks";

import type { Entry, Group } from "../../shared/model.ts";
import type { SnapshotStatus } from "../../shared/status.ts";
import { play } from "../actions.ts";
import { Icon } from "../icons.tsx";
import type { AppState, Route } from "../state.ts";
import { app, endReview, hrefOf, listed, resultOf, search, soundRoute } from "../state.ts";
import { useStore } from "../store.ts";
import type { Branch } from "../tree.ts";
import { countOf, groupsOf, treeOf } from "../tree.ts";
import { Lamp } from "./Lamp.tsx";

/** With more sounds than this, the list starts folded up to where the reader is. */
const UNFOLDED_UP_TO = 60;

function isOpen(route: Route, group: Group, entry: Entry): boolean {
  return route.page === "sound" && route.group === group.id && route.name === entry.name;
}

/** Whether the reader is at a branch, or somewhere below it. */
function holds(branch: Branch, route: Route): boolean {
  const at = route.page === "sound" ? route.group : route.page === "collection" ? route.path : null;
  return at !== null && (at === branch.path || at.startsWith(`${branch.path}/`));
}

/** The state that most needs a look among the sounds of a branch. */
function worstOf(branch: Branch, state: AppState): SnapshotStatus | undefined {
  const order: SnapshotStatus[] = ["error", "changed", "new"];
  const statuses = new Set(
    groupsOf(branch).flatMap((group) =>
      group.entries.map((entry) => resultOf(state.report, entry.id)?.status),
    ),
  );
  return order.find((status) => statuses.has(status));
}

function SoundLink({ group, entry }: { group: Group; entry: Entry }): JSX.Element {
  const current = useStore(app, (state) => isOpen(state.route, group, entry));
  const status = useStore(app, (state) => resultOf(state.report, entry.id)?.status);
  const link = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (current) link.current?.scrollIntoView({ block: "nearest" });
  }, [current]);
  return (
    <a
      ref={link}
      class="side-sound"
      href={hrefOf(soundRoute(group, entry))}
      aria-current={current ? "page" : undefined}
      onClick={(event) => {
        app.set({ menu: false });
        // A plain press picks the sound and plays it; one that opens a new tab only opens it.
        const plain = !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);
        if (plain && app.get().settings.playOnOpen) play(entry);
      }}
    >
      <span class="side-label">{entry.title}</span>
      <Lamp status={status === "match" ? undefined : status} worded />
    </a>
  );
}

function BranchView({ branch, depth }: { branch: Branch; depth: number }): JSX.Element {
  const current = useStore(
    app,
    (state) => state.route.page === "collection" && state.route.path === branch.path,
  );
  // Open if the reader said so; otherwise if the list is short, or the reader is in here.
  const open = useStore(
    app,
    (state) =>
      state.open[branch.path] ??
      (state.groups.reduce((sum, group) => sum + group.entries.length, 0) <= UNFOLDED_UP_TO ||
        holds(branch, state.route)),
  );
  const worst = useStore(app, (state) => (open ? undefined : worstOf(branch, state)));
  const link = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (current) link.current?.scrollIntoView({ block: "nearest" });
  }, [current]);
  const toggle = (): void =>
    app.set((state) => ({ open: { ...state.open, [branch.path]: !open } }));
  return (
    <li>
      <div class="side-branch" style={{ paddingLeft: `${depth * 14}px` }}>
        <button
          class="side-toggle"
          aria-expanded={open}
          aria-label={`${open ? "Fold" : "Unfold"} ${branch.label}`}
          onClick={toggle}
        >
          <Icon name="chevron" size={12} />
        </button>
        <a
          ref={link}
          class="side-group"
          href={hrefOf({ page: "collection", path: branch.path })}
          aria-current={current ? "page" : undefined}
          onClick={() => app.set({ menu: false })}
        >
          <span class="side-label">{branch.label}</span>
          <Lamp status={worst} worded />
          <span class="side-count">{countOf(branch)}</span>
        </a>
      </div>
      {open ? (
        <ul>
          {branch.children.map((child) => (
            <BranchView key={child.path} branch={child} depth={depth + 1} />
          ))}
          {branch.group?.entries.map((entry) => (
            <li key={entry.id} style={{ paddingLeft: `${(depth + 1) * 14 + 8}px` }}>
              {branch.group ? <SoundLink group={branch.group} entry={entry} /> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function Results(): JSX.Element {
  // The list itself is new on every change; its ids say whether it differs.
  const signature = useStore(app, (state) =>
    listed(state)
      .map((each) => each.entry.id)
      .join("\n"),
  );
  const found = useMemo(() => listed(app.get()), [signature]);
  if (found.length === 0) return <p class="side-empty">No sound matches.</p>;
  const groups = [...new Set(found.map((each) => each.group))];
  return (
    <>
      <p class="side-found" role="status">
        {found.length} {found.length === 1 ? "sound" : "sounds"}
      </p>
      <ul>
        {groups.map((group) => (
          <li key={group.id}>
            <div class="side-heading">{group.title}</div>
            <ul>
              {found
                .filter((each) => each.group === group)
                .map(({ entry }) => (
                  <li key={entry.id} style={{ paddingLeft: "8px" }}>
                    <SoundLink group={group} entry={entry} />
                  </li>
                ))}
            </ul>
          </li>
        ))}
      </ul>
    </>
  );
}

export interface SidebarProps {
  /** Whether the list is a drawer that is closed: there, but not to be reached. */
  readonly away: boolean;
}

export function Sidebar({ away }: SidebarProps): JSX.Element {
  const groups = useStore(app, (state) => state.groups);
  const title = useStore(app, (state) => state.info.title);
  const query = useStore(app, (state) => state.query);
  const attention = useStore(app, (state) => state.attention);
  const home = useStore(
    app,
    (state) => state.route.page === "collection" && state.route.path === "",
  );
  const tree = useMemo(() => treeOf(groups), [groups]);
  const filtering = query.trim() !== "" || attention;
  return (
    <nav class="side" aria-label="Sounds" inert={away}>
      <div class="side-top">
        <a
          class="side-title"
          href="#/"
          aria-current={home ? "page" : undefined}
          onClick={() => app.set({ menu: false })}
        >
          <svg width="22" height="22" viewBox="0 0 32 32" aria-hidden="true">
            <rect width="32" height="32" rx="7" fill="var(--screen)" />
            <path
              d="M4 16h4l3-9 5 18 4-13 2 4h6"
              fill="none"
              stroke="var(--trace)"
              stroke-width="2.4"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          <span>{title}</span>
        </a>
        <button
          class="key quiet round side-close"
          aria-label="Close the list of sounds"
          onClick={() => app.set({ menu: false })}
        >
          <Icon name="close" size={14} />
        </button>
      </div>
      <label class="side-search">
        <Icon name="search" size={14} />
        <input
          id="search"
          type="search"
          placeholder="Search sounds and #tags"
          aria-label="Search sounds"
          value={query}
          onInput={(event) => search(event.currentTarget.value)}
        />
        {query === "" ? <kbd aria-hidden="true">/</kbd> : null}
      </label>
      {attention ? (
        <button class="side-filter" onClick={endReview}>
          Only sounds whose snapshot needs a look
          <span>
            Show all <Icon name="close" size={12} />
          </span>
        </button>
      ) : null}
      <div class="side-list">
        {filtering ? (
          <Results />
        ) : (
          <ul>
            {tree.map((branch) => (
              <BranchView key={branch.path} branch={branch} depth={0} />
            ))}
          </ul>
        )}
      </div>
    </nav>
  );
}
