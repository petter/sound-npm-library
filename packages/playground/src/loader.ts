/**
 * Loading sound files in Node, through Vite: TypeScript, path aliases and whatever else the
 * project's page understands work here too, and a file edited while the server runs is
 * loaded again as it now is.
 */

import { readFile } from "node:fs/promises";
import { join } from "node:path";

import type * as library from "sound-npm-library";
import type { ViteDevServer } from "vite";

import { extractDocs } from "../shared/docs.ts";
import type { Group, LoadedFile } from "../shared/model.ts";
import { buildGroups } from "../shared/model.ts";
import type { Project } from "./config.ts";
import { LIBRARY } from "./ids.ts";

/** What the snapshot tests use of the library: the copy the project's sounds are made with. */
export type Library = Pick<typeof library, "analyze" | "render" | "toWav">;

function isLibrary(value: Readonly<Record<string, unknown>>): value is Library {
  return ["analyze", "render", "toWav"].every((name) => typeof value[name] === "function");
}

export interface Loader {
  /** Loads a sound file, by its path from the project root. */
  load(file: string): Promise<Readonly<Record<string, unknown>>>;
  library(): Promise<Library>;
  close(): Promise<void>;
}

/** A loader on a server that already runs. Closing it leaves the server running. */
export function loaderOf(server: ViteDevServer, project: Project): Loader {
  return {
    load: (file) => server.ssrLoadModule(join(project.root, file)),
    async library() {
      const module: Readonly<Record<string, unknown>> = await server.ssrLoadModule(LIBRARY);
      if (!isLibrary(module)) {
        throw new Error("sound-npm-library could not be loaded from the project");
      }
      return module;
    },
    close: () => Promise.resolve(),
  };
}

/** The sound files of the project, loaded and turned into groups. */
export async function collect(
  project: Project,
  loader: Loader,
  files: readonly string[],
): Promise<Group[]> {
  const loaded = await Promise.all(
    files.map(async (file): Promise<LoadedFile> => {
      // The source gives the order the sounds are written in, and their doc comments.
      const docs = extractDocs(await readFile(join(project.root, file), "utf8").catch(() => ""));
      try {
        return { file, docs, module: await loader.load(file) };
      } catch (error) {
        return { file, docs, error: error instanceof Error ? error.message : String(error) };
      }
    }),
  );
  return buildGroups(loaded);
}
