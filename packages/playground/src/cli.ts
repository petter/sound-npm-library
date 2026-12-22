/** The command line: `dev` to listen and work, `build` to show off, `test` to hold sounds still. */

import { parseArgs } from "node:util";

import { loadProject } from "./config.ts";
import { findSoundFiles } from "./discover.ts";
import { printReport } from "./report.ts";
import { buildSite, createLoader, startDev } from "./server.ts";
import { runSnapshots } from "./snapshots.ts";

/** Where the command writes: swapped out in tests. */
export interface Output {
  out(text: string): void;
  err(text: string): void;
  /** Whether to colour what is written. */
  readonly color?: boolean;
}

const USAGE = `Usage:
  sound-playground dev [--port <n>] [--host <name>] [--open]
      Serves the playground: every sound of the project, to hear, read about and download,
      reloading as you edit, with the state of its snapshot next to each.
  sound-playground build [--out <dir>]
      Builds the playground as a site of plain files (default: dist in the project).
      The folder is emptied first.
  sound-playground test [filter] [--update] [--ci]
      Renders every sound and compares it with its snapshot. Sounds without one get one,
      unless --ci (or the CI environment variable) says nobody is there to hear it.
      --update, -u   accept every change: rewrite what differs, delete the snapshots of
                     sounds that a sound file no longer exports
      filter         only sounds whose file#name contains this

Everywhere:
  --root <dir>      the project (default: the current folder)
  --config <file>   its configuration (default: sound-playground.config.ts)

Sounds are the Sounds exported by files named *.sounds.ts.`;

function number(value: string | undefined, name: string): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new TypeError(`--${name} must be a number, got "${value}"`);
  return parsed;
}

function noSounds(include: readonly string[]): string {
  return `no sound files found (looked for ${include.join(", ")}). Name a file something.sounds.ts and export a Sound from it.`;
}

/**
 * Runs the command line with the given arguments. Returns the exit code, or `null` when
 * the command keeps running (`dev`).
 */
export async function run(argv: readonly string[], output: Output): Promise<number | null> {
  try {
    const { values, positionals } = parseArgs({
      args: [...argv],
      allowPositionals: true,
      options: {
        root: { type: "string" },
        config: { type: "string" },
        port: { type: "string" },
        host: { type: "string" },
        open: { type: "boolean" },
        out: { type: "string" },
        update: { type: "boolean", short: "u" },
        ci: { type: "boolean" },
        help: { type: "boolean", short: "h" },
      },
    });
    const [command, filter] = positionals;
    if (values.help || command === undefined) {
      output.out(USAGE);
      return values.help ? 0 : 1;
    }
    if (command !== "dev" && command !== "build" && command !== "test") {
      output.err(`unknown command "${command}"\n\n${USAGE}`);
      return 1;
    }

    if (values.ci && values.update) {
      output.err("--ci writes nothing and --update writes everything: pick one");
      return 1;
    }
    const project = await loadProject(values.root ?? ".", values.config, values.out);
    const files = await findSoundFiles(project);

    if (command === "dev") {
      const port = number(values.port, "port");
      const server = await startDev(project, {
        ...(port === undefined ? {} : { port }),
        ...(values.host === undefined ? {} : { host: values.host }),
        open: values.open ?? false,
      });
      const urls = [...(server.resolvedUrls?.local ?? []), ...(server.resolvedUrls?.network ?? [])];
      output.out(
        [
          `${project.title}: ${files.length === 0 ? noSounds(project.include) : `${files.length} sound file${files.length === 1 ? "" : "s"}`}`,
          ...urls.map((url) => `  ${url}`),
        ].join("\n"),
      );
      return null;
    }

    if (files.length === 0) {
      output.err(noSounds(project.include));
      return 1;
    }

    if (command === "build") {
      await buildSite(project);
      output.out(`${project.title}: built to ${project.outDir}`);
      return 0;
    }

    const ci = values.ci ?? (process.env["CI"] !== undefined && process.env["CI"] !== "");
    const loader = await createLoader(project);
    try {
      const report = await runSnapshots(project, loader, {
        write: values.update ? "all" : ci ? "none" : "new",
        prune: values.update && filter === undefined ? "all" : "none",
        ...(filter === undefined ? {} : { only: (id: string) => id.includes(filter) }),
      });
      const printed = printReport(report, { ci, color: output.color ?? false });
      if (printed.ok) output.out(printed.text);
      else output.err(printed.text);
      return printed.ok ? 0 : 1;
    } finally {
      await loader.close();
    }
  } catch (error) {
    output.err(error instanceof Error ? error.message : String(error));
    return 1;
  }
}
