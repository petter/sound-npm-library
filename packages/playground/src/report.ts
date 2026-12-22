/** The snapshot report, as the command line prints it. */

import { styleText } from "node:util";

import type { SnapshotReport, SnapshotResult } from "../shared/status.ts";

export interface ReportOptions {
  /** Whether new snapshots count as failures, as they should where nobody can accept them. */
  readonly ci: boolean;
  readonly color: boolean;
}

export interface Printed {
  readonly text: string;
  /** Whether the run is a pass. */
  readonly ok: boolean;
}

type Style = Parameters<typeof styleText>[0];

function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

function failing(result: SnapshotResult, ci: boolean): boolean {
  if (result.status === "error") return true;
  if (result.status === "changed") return !result.written;
  return result.status === "new" && ci && !result.written;
}

export function printReport(report: SnapshotReport, options: ReportOptions): Printed {
  const paint = (style: Style, text: string): string =>
    options.color ? styleText(style, text, { validateStream: false }) : text;
  const lines: string[] = [];

  const files = [...new Set(report.results.map((result) => result.file))];
  for (const file of files) {
    lines.push(paint("bold", file));
    for (const result of report.results.filter((each) => each.file === file)) {
      const name = result.name === "" ? "could not be loaded" : result.name;
      if (result.status === "match") lines.push(`  ${paint("green", "✓")} ${name}`);
      else if (result.status === "new") {
        const note = result.written ? "new, snapshot written" : "new, no snapshot yet";
        lines.push(`  ${paint("cyan", "+")} ${name}  ${paint("dim", note)}`);
      } else if (result.status === "changed" && result.written) {
        lines.push(
          `  ${paint("yellow", "↻")} ${name}  ${paint("dim", "changed, snapshot updated")}`,
        );
      } else {
        const label = result.status === "changed" ? "changed" : "error";
        lines.push(`  ${paint("red", "✗")} ${name}  ${paint("red", label)}`);
      }
      if (result.status === "changed" || result.status === "error") {
        for (const detail of result.details) lines.push(paint("dim", `      ${detail}`));
      }
    }
    lines.push("");
  }

  const count = (test: (result: SnapshotResult) => boolean): number =>
    report.results.filter(test).length;
  const match = count((result) => result.status === "match");
  const changed = count((result) => result.status === "changed" && !result.written);
  const updated = count((result) => result.status === "changed" && result.written);
  const written = count((result) => result.status === "new" && result.written);
  const missing = count((result) => result.status === "new" && !result.written);
  const errors = count((result) => result.status === "error");

  if (report.obsolete.length > 0) {
    const what = plural(report.obsolete.length, "obsolete snapshot");
    lines.push(
      paint("yellow", report.pruned ? `${what} removed` : `${what} (no sound claims them)`),
    );
    for (const path of report.obsolete) lines.push(paint("dim", `  ${path}`));
    lines.push("");
  }

  const summary = [
    match > 0 ? paint("green", `${match} match`) : "",
    changed > 0 ? paint("red", `${changed} changed`) : "",
    updated > 0 ? paint("yellow", `${updated} updated`) : "",
    written > 0 ? paint("cyan", `${written} written`) : "",
    missing > 0 ? paint("cyan", `${missing} without a snapshot`) : "",
    errors > 0 ? paint("red", plural(errors, "error")) : "",
  ].filter((part) => part !== "");
  lines.push(summary.length > 0 ? summary.join(", ") : "no sounds found");

  const stale = options.ci && report.obsolete.length > 0 && !report.pruned;
  const ok = !stale && !report.results.some((result) => failing(result, options.ci));
  if (changed > 0) {
    lines.push(
      "",
      `${paint("dim", "Hear what changed:")}   sound-playground dev`,
      `${paint("dim", "Accept the changes:")}  sound-playground test --update`,
    );
  } else if (missing > 0 || stale) {
    lines.push(
      "",
      `${paint("dim", "Bring the snapshots up to date:")}  sound-playground test --update`,
    );
  }
  return { text: lines.join("\n"), ok };
}
