import "@fontsource-variable/archivo/wdth.css";
import "@fontsource-variable/jetbrains-mono/wght.css";
import "./styles.css";
import { render } from "preact";
import * as catalog from "virtual:sound-playground/catalog";

import { play, refreshSnapshots } from "./actions.ts";
import { App } from "./app.tsx";
import { deck } from "./audio.ts";
import { readCatalog } from "./catalog.ts";
import { app, arrive, findSound, parseRoute } from "./state.ts";

function title(): void {
  const state = app.get();
  const open = findSound(state, state.route);
  const { page } = state.route;
  const name =
    open?.entry.title ?? (page === "find" ? "Search" : page === "review" ? "Snapshots" : "Sounds");
  document.title = `${name} | ${state.info.title}`;
}

function isCatalog(module: unknown): module is typeof catalog {
  return typeof module === "object" && module !== null && "files" in module && "info" in module;
}

/** Takes in the catalog. After a save, the open sound plays again if it is no longer the same. */
function load(module: typeof catalog, saved: boolean): void {
  const before = findSound(app.get(), app.get().route);
  const was = before ? JSON.stringify(before.entry.sound) : "";
  app.set(readCatalog(module));
  title();
  refreshSnapshots(saved ? 150 : 0);
  if (!saved || !app.get().settings.playOnSave || !deck.awake) return;
  const after = findSound(app.get(), app.get().route);
  if (after && JSON.stringify(after.entry.sound) !== was) play(after.entry);
}

load(catalog, false);
window.addEventListener("hashchange", () => {
  arrive(parseRoute(location.hash));
  title();
});
// Snapshots may have changed on disk while the page was out of sight: a checkout, a test run.
window.addEventListener("focus", () => refreshSnapshots(200));

const root = document.querySelector("#app");
if (root) render(<App />, root);

if (import.meta.hot) {
  import.meta.hot.accept("virtual:sound-playground/catalog", (next) => {
    if (isCatalog(next)) load(next, true);
  });
}
