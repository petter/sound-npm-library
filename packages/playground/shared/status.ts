/** What the snapshot tests say, in the shape the command line prints and the page shows. */

/**
 * - `match`: the sound renders to what its snapshot holds.
 * - `changed`: it renders to something else.
 * - `new`: it has no snapshot yet.
 * - `error`: it could not be loaded or rendered.
 */
export type SnapshotStatus = "match" | "changed" | "new" | "error";

export interface SnapshotResult {
  /** The entry: `file#name`. For a file that failed to load, the file. */
  readonly id: string;
  readonly file: string;
  /** The export name. Empty for a file that failed to load. */
  readonly name: string;
  /** Where the snapshot is kept, from the project root. */
  readonly path: string;
  readonly status: SnapshotStatus;
  /**
   * What differs or went wrong, one thing per line. A line of a change starts with what it
   * is a change of and a colon: `Loudness: +7.2 dB, louder`. Empty for a match.
   */
  readonly details: readonly string[];
  /** The change in passing, for a list: `+0.180 s longer, +7.2 dB louder`. Empty for a match. */
  readonly summary: string;
  /** Whether this run wrote the snapshot. */
  readonly written: boolean;
}

export interface SnapshotReport {
  /** Every sound file of the project, from its root. */
  readonly files: readonly string[];
  readonly results: readonly SnapshotResult[];
  /** Snapshots on disk that no sound claims any more, from the project root. */
  readonly obsolete: readonly string[];
  /** Whether this run deleted the obsolete ones. */
  readonly pruned: boolean;
}
