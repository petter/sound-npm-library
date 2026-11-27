/** What the `sound-playground` command runs. */

import { run } from "./cli.ts";

export async function main(argv: readonly string[] = process.argv.slice(2)): Promise<void> {
  const code = await run(argv, {
    out: (text) => process.stdout.write(`${text}\n`),
    err: (text) => process.stderr.write(`${text}\n`),
    color: process.stdout.isTTY && process.env["NO_COLOR"] === undefined,
  });
  if (code !== null) process.exitCode = code;
}
