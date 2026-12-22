/**
 * The Vite plugin behind the playground: it gives the page the list of sound files, keeps
 * that list fresh as files come and go, and answers the page's questions about snapshots.
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import { basename, join } from "node:path";
import { text as readText } from "node:stream/consumers";

import type { Plugin, ViteDevServer } from "vite";

import type { SnapshotReport } from "../shared/status.ts";
import type { Project } from "./config.ts";
import { findSoundFiles } from "./discover.ts";
import { API, API_HEADER, CATALOG, FILE, LIBRARY } from "./ids.ts";
import { loaderOf } from "./loader.ts";
import { readSnapshot, runSnapshots } from "./snapshots.ts";

/**
 * - `dev`: a server; the page can ask about snapshots and accept them.
 * - `static`: a built site; no snapshots.
 * - `node`: no page at all, only loading sound files for the tests.
 */
export type PluginMode = "dev" | "static" | "node";

/** The code of the catalog module: every sound file, loaded one by one so that one broken file breaks only itself. */
function catalogCode(project: Project, files: readonly string[], mode: PluginMode): string {
  const info = {
    title: project.title,
    mode,
    folder: basename(project.root),
    sampleRate: project.sampleRate,
  };
  const loads = files.map((file) => {
    const id = JSON.stringify(FILE + file);
    const raw = JSON.stringify(`${FILE}${file}?raw`);
    return `  read(${JSON.stringify(file)}, () => import(${id}), () => import(${raw})),`;
  });
  return [
    "async function read(file, load, text) {",
    '  let source = "";',
    "  try {",
    "    source = (await text()).default;",
    "  } catch {}",
    "  try {",
    "    return { file, source, module: await load() };",
    "  } catch (error) {",
    "    return { file, source, error: error instanceof Error ? error.message : String(error) };",
    "  }",
    "}",
    "export const files = await Promise.all([",
    ...loads,
    "]);",
    `export const info = ${JSON.stringify(info)};`,
  ].join("\n");
}

function send(response: ServerResponse, status: number, body: unknown): void {
  response.statusCode = status;
  response.setHeader("content-type", "application/json");
  response.setHeader("cache-control", "no-store");
  response.end(JSON.stringify(body));
}

async function readBody(request: IncomingMessage): Promise<unknown> {
  const text = await readText(request);
  return text === "" ? {} : JSON.parse(text);
}

/** A list of strings under `key`, or `null` when what is there is anything else. */
function listAt(body: unknown, key: string): string[] | null {
  if (typeof body !== "object" || body === null || !(key in body)) return null;
  const list: unknown = Reflect.get(body, key);
  return Array.isArray(list) && list.every((item) => typeof item === "string") ? list : null;
}

/** Answers the page: how the snapshots stand, what one holds, and accepting what changed. */
function api(server: ViteDevServer, project: Project) {
  const loader = loaderOf(server, project);
  // One run at a time: two would render everything twice and could write over each other.
  let queue: Promise<unknown> = Promise.resolve();
  const inTurn = (task: () => Promise<SnapshotReport>): Promise<SnapshotReport> => {
    const next = queue.then(task, task);
    queue = next.catch(() => undefined);
    return next;
  };

  return async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const url = new URL(request.url ?? "/", "http://localhost");
    const route = url.pathname.replace(/^\//, "");
    try {
      if (route === "status" && request.method === "GET") {
        send(response, 200, await inTurn(() => runSnapshots(project, loader)));
      } else if (route === "snapshot" && request.method === "GET") {
        const bytes = await readSnapshot(project, url.searchParams.get("id") ?? "");
        if (bytes === null) return send(response, 404, { error: "no snapshot" });
        response.statusCode = 200;
        response.setHeader("content-type", "audio/wav");
        response.setHeader("cache-control", "no-store");
        response.end(bytes);
      } else if (route === "update" && request.method === "POST") {
        // Only this page may change files: another site cannot set the header.
        if (request.headers[API_HEADER] !== "1") return send(response, 403, { error: "forbidden" });
        // Exactly what the page showed is accepted, and nothing it did not: the sounds by id,
        // the obsolete snapshots by path. A request that names neither is not understood.
        let body: unknown;
        try {
          body = await readBody(request);
        } catch {
          return send(response, 400, { error: "the body is not JSON" });
        }
        const ids = listAt(body, "ids");
        const prune = listAt(body, "prune") ?? [];
        if (ids === null) return send(response, 400, { error: "ids must be a list of sound ids" });
        const wanted = new Set(ids);
        await inTurn(() =>
          runSnapshots(project, loader, { write: "all", only: (id) => wanted.has(id), prune }),
        );
        send(response, 200, await inTurn(() => runSnapshots(project, loader)));
      } else send(response, 404, { error: "not found" });
    } catch (error) {
      send(response, 500, { error: error instanceof Error ? error.message : String(error) });
    }
  };
}

export function playgroundPlugin(project: Project, mode: PluginMode): Plugin {
  const catalogId = `\0${CATALOG}`;
  const libraryId = `\0${LIBRARY}`;
  return {
    name: "sound-playground",

    resolveId(id) {
      if (id === CATALOG) return catalogId;
      if (id === LIBRARY) return libraryId;
      if (id.startsWith(FILE)) return join(project.root, id.slice(FILE.length));
      return null;
    },

    async load(id) {
      if (id === libraryId) return 'export * from "sound-npm-library";';
      if (id === catalogId) return catalogCode(project, await findSoundFiles(project), mode);
      return null;
    },

    async configureServer(server) {
      if (mode !== "dev") return;
      let known = (await findSoundFiles(project)).join("\n");
      // A sound file added or removed changes the catalog itself: load the page again.
      const recheck = async (): Promise<void> => {
        const now = (await findSoundFiles(project)).join("\n");
        if (now === known) return;
        known = now;
        for (const environment of Object.values(server.environments)) {
          const module = environment.moduleGraph.getModuleById(catalogId);
          if (module) environment.moduleGraph.invalidateModule(module);
        }
        server.hot.send({ type: "full-reload" });
      };
      server.watcher.add(project.root);
      server.watcher.on("add", () => void recheck());
      server.watcher.on("unlink", () => void recheck());

      const handle = api(server, project);
      server.middlewares.use(API.replace(/\/$/, ""), (request, response) => {
        void handle(request, response);
      });
    },
  };
}
