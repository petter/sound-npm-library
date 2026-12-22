/** Finding files: the sound files of a project, and the snapshots it has on disk. */

import { dirname } from "node:path/posix";

import { escapePath, glob } from "tinyglobby";

import { snapshotPath } from "../shared/model.ts";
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

/**
 * The snapshots on disk that belong to the given sound files, as paths from the project
 * root. Only the folder each sound file keeps its snapshots in is looked at, and only the
 * WAV files directly in it: a `__snapshots__` folder may hold other things, of other tools,
 * and those are not the playground's to list, let alone to delete.
 */
export async function findSnapshots(project: Project, files: readonly string[]): Promise<string[]> {
  if (files.length === 0) return [];
  const folders = files.map((file) => dirname(snapshotPath(file, "any")));
  const found = await glob(
    folders.map((folder) => `${escapePath(folder)}/*.wav`),
    { cwd: project.root, ignore: [...project.exclude], expandDirectories: false },
  );
  return found.map((file) => file.replaceAll("\\", "/")).toSorted();
}
