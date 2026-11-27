/** The page: the list on the left, the open sound or collection on the right, and the keys that drive it. */

import type { JSX } from "preact";
import { useEffect, useState } from "preact/hooks";

import { roll, setLoop, step, toggle, toggleSnapshot } from "./actions.ts";
import { CollectionPage } from "./components/CollectionPage.tsx";
import { FindPage, ReviewPage } from "./components/ResultsPage.tsx";
import { Sidebar } from "./components/Sidebar.tsx";
import { SoundPage } from "./components/SoundPage.tsx";
import { TopBar } from "./components/TopBar.tsx";
import { app, findSound, search as find } from "./state.ts";
import { useStore } from "./store.ts";

/** The width at which the stylesheet turns the list into a drawer. */
const NARROW = "(max-width: 860px)";

function typing(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    target.closest("input, textarea, select, button, a, [contenteditable]") !== null
  );
}

function onKey(event: KeyboardEvent): void {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  const search = document.querySelector<HTMLInputElement>("#search");
  if (event.target === search) {
    if (event.key === "Escape") {
      find("");
      search?.blur();
    } else if (event.key === "ArrowDown" || event.key === "Enter") {
      event.preventDefault();
      search?.blur();
      step(1);
    }
    return;
  }
  const field =
    event.target instanceof HTMLElement && event.target.closest("input, textarea, select") !== null;
  if (field) return;
  const state = app.get();
  const open = findSound(state, state.route);
  if (event.key === "/") {
    event.preventDefault();
    app.set({ menu: true });
    // Once the drawer is open: until then, on a narrow screen, nothing in it can take the focus.
    requestAnimationFrame(() => search?.focus());
  } else if (event.key === "ArrowDown" || event.key === "j") {
    event.preventDefault();
    step(1);
  } else if (event.key === "ArrowUp" || event.key === "k") {
    event.preventDefault();
    step(-1);
  } else if (event.key === " " && !typing(event.target) && open) {
    event.preventDefault();
    toggle(open.entry);
  } else if (event.key === "l" && open) setLoop(!state.settings.loop);
  else if (event.key === "r" && open?.entry.varies) roll(open.entry);
  else if (event.key === "s" && open) void toggleSnapshot(open.entry);
  else if (event.key === "Escape") app.set({ menu: false });
}

function useTheme(): void {
  const theme = useStore(app, (state) => state.settings.theme);
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    const apply = (): void => {
      document.documentElement.dataset["theme"] =
        theme === "dark" || (theme === "system" && media.matches) ? "dark" : "light";
    };
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme]);
}

function Page(): JSX.Element {
  const route = useStore(app, (state) => state.route);
  // Following the groups too: a save may have changed the sound this route points at.
  const groups = useStore(app, (state) => state.groups);
  useEffect(() => {
    document.querySelector(".main")?.scrollTo(0, 0);
  }, [route]);
  if (route.page === "collection") return <CollectionPage path={route.path} />;
  if (route.page === "find") return <FindPage query={route.query} />;
  if (route.page === "review") return <ReviewPage />;
  const found = findSound({ ...app.get(), groups }, route);
  if (!found) {
    return (
      <div class="empty">
        <h1>This sound is gone</h1>
        <p>
          Nothing called <code>{route.name}</code> is exported there any more.{" "}
          <a href="#/">See every sound</a>
        </p>
      </div>
    );
  }
  return <SoundPage key={found.entry.id} group={found.group} entry={found.entry} />;
}

/** Whether the screen is narrow enough for the list to be a drawer over the page. */
function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => matchMedia(NARROW).matches);
  useEffect(() => {
    const media = matchMedia(NARROW);
    const update = (): void => setNarrow(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return narrow;
}

export function App(): JSX.Element {
  const menu = useStore(app, (state) => state.menu);
  const message = useStore(app, (state) => state.toast);
  // An open drawer covers the page: what is under it is out of reach of keys and readers too.
  // A closed one is out of sight, and so out of reach as well.
  const narrow = useNarrow();
  const covered = narrow && menu;
  useEffect(() => {
    if (covered && document.activeElement?.id !== "search") {
      document.querySelector<HTMLElement>(".side-close")?.focus();
    }
  }, [covered]);
  useTheme();
  useEffect(() => {
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  return (
    <div class={`shell${menu ? " shell-menu" : ""}`}>
      <Sidebar away={narrow && !menu} />
      <button
        class="scrim"
        aria-label="Close the list of sounds"
        onClick={() => app.set({ menu: false })}
      />
      <div class="main" inert={covered}>
        <TopBar />
        <main>
          <Page />
        </main>
      </div>
      <div class="toast" role="status" aria-live="polite">
        {message ? <span>{message}</span> : null}
      </div>
    </div>
  );
}
