/** Vite, set up three ways: serving the playground, building it as a site, and loading sound files for the tests. */

import { isAbsolute, join, relative } from "node:path";

import type { InlineConfig, ViteDevServer } from "vite";
import { build, createLogger, createServer, mergeConfig, searchForWorkspaceRoot } from "vite";

import type { Project } from "./config.ts";
import { PACKAGE_ROOT, UI_ROOT } from "./ids.ts";
import type { Loader } from "./loader.ts";
import { loaderOf } from "./loader.ts";
import type { PluginMode } from "./plugin.ts";
import { playgroundPlugin } from "./plugin.ts";

const JSX = { runtime: "automatic", importSource: "preact" } as const;

function config(project: Project, mode: PluginMode, more: InlineConfig): InlineConfig {
  const base: InlineConfig = {
    configFile: false,
    // Kept with the project, not inside this package: a package folder is not ours to write in.
    cacheDir: join(project.root, "node_modules/.sound-playground"),
    plugins: [playgroundPlugin(project, mode)],
  };
  return mergeConfig(mergeConfig(base, more), project.vite);
}

/** The page is written with Preact; it lives in this package, the sounds in the project. */
function page(project: Project): InlineConfig {
  return {
    root: UI_ROOT,
    base: "./",
    clearScreen: false,
    oxc: { jsx: JSX },
    // The scan for dependencies reads the page too, and must read its JSX the same way.
    optimizeDeps: { rolldownOptions: { transform: { jsx: JSX } } },
    resolve: { dedupe: ["preact"] },
    server: { fs: { allow: [searchForWorkspaceRoot(project.root), PACKAGE_ROOT] } },
  };
}

export interface DevOptions {
  readonly port?: number;
  /** A host name, or `true` to listen on every address. */
  readonly host?: string | boolean;
  readonly open?: boolean;
}

/** Starts the playground. The server that comes back is listening. */
export async function startDev(project: Project, options: DevOptions = {}): Promise<ViteDevServer> {
  const { port = 4400, host, open = false } = options;
  // A sound file that throws is shown on the page, every time the snapshots are checked:
  // the terminal need not print its stack trace each of those times.
  const logger = createLogger("warn");
  const logError = logger.error.bind(logger);
  logger.error = (message, details) => {
    if (!message.includes("Error when evaluating SSR module")) logError(message, details);
  };
  const server = await createServer(
    config(project, "dev", {
      ...page(project),
      customLogger: logger,
      server: { ...page(project).server, port, open, ...(host === undefined ? {} : { host }) },
    }),
  );
  return server.listen();
}

/** Whether `inner` is `outer`, or somewhere in it. */
function within(outer: string, inner: string): boolean {
  const path = relative(outer, inner);
  return path === "" || (!path.startsWith("..") && !isAbsolute(path));
}

/** Builds the playground as a site of plain files, into the project's `outDir`. */
export async function buildSite(project: Project): Promise<void> {
  // The folder is emptied before it is built into: it must not hold what is not a build.
  for (const kept of [project.root, PACKAGE_ROOT]) {
    if (within(project.outDir, kept)) {
      throw new Error(
        `cannot build into ${project.outDir}: the folder is emptied first, and ${kept} is in it`,
      );
    }
  }
  // Nor may it be a folder of the playground itself, unless the project lives there too.
  if (within(PACKAGE_ROOT, project.outDir) && !within(project.root, project.outDir)) {
    throw new Error(`cannot build into ${project.outDir}: it is inside the playground itself`);
  }
  await build(
    config(project, "static", {
      ...page(project),
      logLevel: "warn",
      build: { outDir: project.outDir, emptyOutDir: true, target: "es2022" },
    }),
  );
}

/** A loader of its own, for the command line: a Vite server that serves nothing. */
export async function createLoader(project: Project): Promise<Loader> {
  const server = await createServer(
    config(project, "node", {
      root: project.root,
      // What goes wrong in a sound file is in the report: Vite need not say it too.
      logLevel: "silent",
      appType: "custom",
      server: { middlewareMode: true, ws: false, hmr: false, watch: null },
      optimizeDeps: { noDiscovery: true },
    }),
  );
  return { ...loaderOf(server, project), close: () => server.close() };
}
