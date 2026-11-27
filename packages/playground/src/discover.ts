/** Finding files: the sound files of a project, and the snapshots it has on disk. */

import { glob } from "tinyglobby";

import type { Project } from "./config.ts";

/** The sound files of a project, as paths from its root with forward slashes, in order. */
export async function findSoundFiles(project: Project): Promise<string[]> {
  const files = await glob([...project.include], {
    cwd: project.root,
    ignore: [...project.exclude],
    expandDirectories: false,
  });
  return files.map((file) => file.replaceAll("\\", "/")).toSorted();
}

/** Every snapshot on disk, as paths from the project root. */
export async function findSnapshots(project: Project): Promise<string[]> {
  const files = await glob(["**/__snapshots__/**/*.wav"], {
    cwd: project.root,
    ignore: [...project.exclude],
    expandDirectories: false,
  });
  return files.map((file) => file.replaceAll("\\", "/")).toSorted();
}
