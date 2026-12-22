/** The configuration of a playground: where its sounds are, and how its snapshots are taken. */

import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import type { UserConfig } from "vite";

import { DEFAULT_TOLERANCE_DB } from "../shared/compare.ts";

export interface SnapshotConfig {
  /** Samples per second of the snapshots. Default 44100. */
  readonly sampleRate?: number;
  /**
   * The largest difference between two samples that still counts as the same, in dBFS.
   * Default −80: far below what can be heard, far above what separates one machine from another.
   */
  readonly toleranceDb?: number;
}

/** What `sound-playground.config.ts` exports by default. Everything is optional. */
export interface PlaygroundConfig {
  /** The name shown at the top of the playground. Default: the name in `package.json`. */
  readonly title?: string;
  /** Which files hold sounds, as globs from the project root. Default `**\/*.sounds.{ts,mts,js,mjs}`. */
  readonly include?: readonly string[];
  /** Globs to leave out, on top of `node_modules` and the build folder. */
  readonly exclude?: readonly string[];
  readonly snapshots?: SnapshotConfig;
  /** Where `sound-playground build` writes the site. Default `dist`. */
  readonly outDir?: string;
  /** Vite options to add: `resolve.alias` for path aliases, plugins for what your sound files import. */
  readonly vite?: UserConfig;
}

/** Gives a configuration its types. */
export function defineConfig(config: PlaygroundConfig): PlaygroundConfig {
  return config;
}

/** A configuration with every default filled in. */
export interface Project {
  /** Absolute path of the folder everything is relative to. */
  readonly root: string;
  readonly title: string;
  readonly include: readonly string[];
  readonly exclude: readonly string[];
  readonly sampleRate: number;
  readonly toleranceDb: number;
  /** Absolute path. */
  readonly outDir: string;
  readonly vite: UserConfig;
}

const CONFIG_FILES = ["ts", "mts", "js", "mjs"].map((ext) => `sound-playground.config.${ext}`);

async function packageName(root: string): Promise<string | undefined> {
  try {
    const manifest: unknown = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
    if (typeof manifest === "object" && manifest !== null && "name" in manifest) {
      return typeof manifest.name === "string" ? manifest.name : undefined;
    }
  } catch {
    // No package.json, or not one that can be read: the folder name will do.
  }
  return undefined;
}

async function readConfig(path: string): Promise<PlaygroundConfig> {
  const module: { default?: unknown } = await import(pathToFileURL(path).href);
  const config = module.default;
  if (typeof config !== "object" || config === null) {
    throw new TypeError(
      `${path} must export a configuration by default: export default defineConfig({})`,
    );
  }
  return config;
}

/** Reads the configuration of the project in `root`, from `configFile` or the usual file names. */
export async function loadProject(
  root: string,
  configFile?: string,
  /** Where to build instead, as given on the command line: from the current folder. */
  out?: string,
): Promise<Project> {
  const base = resolve(root);
  let path: string | undefined;
  if (configFile !== undefined) {
    path = isAbsolute(configFile) ? configFile : join(base, configFile);
    if (!existsSync(path)) throw new Error(`no configuration at ${path}`);
  } else {
    path = CONFIG_FILES.map((name) => join(base, name)).find((candidate) => existsSync(candidate));
  }
  const config = path === undefined ? {} : await readConfig(path);
  const outDir = out === undefined ? resolve(base, config.outDir ?? "dist") : resolve(out);
  // Globs are matched from the root: the build folder is left out by its path from there.
  const built = relative(base, outDir).replaceAll("\\", "/");
  return {
    root: base,
    title: config.title ?? (await packageName(base)) ?? basename(base),
    include: config.include ?? ["**/*.sounds.{ts,mts,js,mjs}"],
    exclude: [
      "**/node_modules/**",
      "**/.git/**",
      ...(built === "" || built.startsWith("..") ? [] : [`${built}/**`]),
      ...(config.exclude ?? []),
    ],
    sampleRate: config.snapshots?.sampleRate ?? 44_100,
    toleranceDb: config.snapshots?.toleranceDb ?? DEFAULT_TOLERANCE_DB,
    outDir,
    vite: config.vite ?? {},
  };
}
