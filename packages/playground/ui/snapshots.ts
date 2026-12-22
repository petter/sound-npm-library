/** Asking the server about snapshots. Only a served playground has one to ask. */

import type { SnapshotReport } from "../shared/status.ts";
import type { Pcm } from "../shared/wav.ts";
import { readWav } from "../shared/wav.ts";

function url(route: string): string {
  return new URL(`__sound-playground/${route}`, document.baseURI).href;
}

function isReport(body: unknown): body is SnapshotReport {
  return (
    typeof body === "object" &&
    body !== null &&
    "files" in body &&
    Array.isArray(body.files) &&
    "results" in body &&
    Array.isArray(body.results) &&
    "obsolete" in body &&
    Array.isArray(body.obsolete)
  );
}

async function answer(response: Response): Promise<SnapshotReport> {
  const body: unknown = await response.json();
  if (response.ok && isReport(body)) return body;
  const reason =
    typeof body === "object" && body !== null && "error" in body ? String(body.error) : "";
  throw new Error(reason || `the server answered ${response.status}`);
}

export async function fetchReport(): Promise<SnapshotReport> {
  return answer(await fetch(url("status"), { cache: "no-store" }));
}

/**
 * Accepts what these sounds render to now as their snapshots, and deletes these obsolete
 * snapshots. Exactly these: the server does nothing that is not named here.
 */
export async function acceptSnapshots(
  ids: readonly string[],
  prune: readonly string[] = [],
): Promise<SnapshotReport> {
  return answer(
    await fetch(url("update"), {
      method: "POST",
      headers: { "content-type": "application/json", "x-sound-playground": "1" },
      body: JSON.stringify({ ids, prune }),
    }),
  );
}

/** The samples a snapshot holds, or `null` when the sound has none. */
export async function fetchSnapshot(id: string): Promise<Pcm | null> {
  const response = await fetch(url(`snapshot?id=${encodeURIComponent(id)}`), { cache: "no-store" });
  if (!response.ok) return null;
  return readWav(new Uint8Array(await response.arrayBuffer()));
}
