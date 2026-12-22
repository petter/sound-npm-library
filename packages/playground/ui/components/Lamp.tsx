/** The state of a snapshot as a small lamp: its colour and its shape both say which. */

import type { JSX } from "preact";

import type { SnapshotStatus } from "../../shared/status.ts";

export const STATUS_LABEL: Record<SnapshotStatus, string> = {
  match: "Matches its snapshot",
  changed: "Changed since its snapshot",
  new: "No snapshot yet",
  error: "Could not be rendered",
};

/** The one word that goes next to a lamp in a list. */
const STATUS_WORD: Record<SnapshotStatus, string> = {
  match: "matches",
  changed: "changed",
  new: "new",
  error: "error",
};

export interface LampProps {
  readonly status: SnapshotStatus | undefined;
  /** Set where words next to the lamp already say what it shows: it is then only a picture. */
  readonly quiet?: boolean;
  /** Put the word next to the lamp: for lists, where nothing else says it. */
  readonly worded?: boolean;
}

export function Lamp({ status, quiet = false, worded = false }: LampProps): JSX.Element | null {
  if (status === undefined) return null;
  if (quiet) return <span class={`lamp lamp-${status}`} aria-hidden="true" />;
  if (worded) {
    return (
      <span class={`status status-${status}`} title={STATUS_LABEL[status]}>
        <span class={`lamp lamp-${status}`} aria-hidden="true" />
        {STATUS_WORD[status]}
      </span>
    );
  }
  return (
    <span
      class={`lamp lamp-${status}`}
      role="img"
      aria-label={STATUS_LABEL[status]}
      title={STATUS_LABEL[status]}
    />
  );
}
