/**
 * Starts the playground the browser tests run against: a copy of the fixture project, so
 * that the tests can edit sound files and accept snapshots without touching the fixture.
 */

import { cp, rm } from "node:fs/promises";
import { join } from "node:path";

export const PROJECT: string = join(import.meta.dirname, ".tmp/project");
export const PORT = 4410;

if (import.meta.main) {
  await rm(PROJECT, { recursive: true, force: true });
  await cp(join(import.meta.dirname, "fixture"), PROJECT, { recursive: true });
  const { main } = await import("../dist/cli.js");
  await main(["dev", "--root", PROJECT, "--port", String(PORT)]);
}
