/** The sounds the list holds now, for a component to follow. */

import { useMemo } from "preact/hooks";

import type { Found } from "./state.ts";
import { app, listed } from "./state.ts";
import { useStore } from "./store.ts";

/**
 * What the list holds now: narrowed by the search, and by what needs a look. It is made
 * anew when the sounds in it change and when the catalog does: after a save the same names
 * stand for other sounds.
 */
export function useListed(): Found[] {
  const groups = useStore(app, (state) => state.groups);
  const signature = useStore(app, (state) =>
    listed(state)
      .map((each) => each.entry.id)
      .join("\n"),
  );
  return useMemo(() => listed(app.get()), [signature, groups]);
}
