import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { describe, expect, it } from "vitest";

import * as library from "../src/index.ts";
import * as web from "../src/web/index.ts";

const ROOT = join(import.meta.dirname, "..");
const SOURCE = pathToFileURL(join(ROOT, "src/index.ts")).href;

/** The code blocks of a document that are meant to run: those fenced as plain `ts`. */
function blocks(markdown: string): string[] {
  return [...markdown.matchAll(/^```ts\n([\s\S]*?)^```$/gm)].map((match) => match[1] ?? "");
}

/**
 * Runs a document's examples as one program and returns everything they declare. Imports
 * are replaced by one import of the whole library, so a block can use what an earlier
 * block of the same document defined.
 */
async function runExamples(file: string): Promise<Record<string, unknown>> {
  const code = blocks(await readFile(join(ROOT, file), "utf8"))
    .join("\n")
    .replaceAll(/^import[\s\S]*?;\n/gm, "")
    .replaceAll(/^export /gm, "")
    .replaceAll("console.log(", "void (");
  const names = [...code.matchAll(/^const (\w+)/gm)].map((match) => match[1] ?? "");
  const program = [
    `import { ${Object.keys(library).join(", ")} } from ${JSON.stringify(SOURCE)};`,
    code,
    `export const declared = { ${names.join(", ")} };`,
  ].join("\n");
  const folder = await mkdtemp(join(tmpdir(), "sound-docs-"));
  const path = join(folder, "examples.ts");
  await writeFile(path, program);
  const module: { declared: Record<string, unknown> } = await import(pathToFileURL(path).href);
  return module.declared;
}

describe.each(["README.md", "docs/cookbook.md"])("the examples in %s", (file) => {
  it("build, render, can be heard and do not clip", async () => {
    const declared = await runExamples(file);
    const sounds = Object.entries(declared).filter(([, value]) => library.isSound(value));
    expect(sounds.length).toBeGreaterThan(1);
    for (const [name, sound] of sounds) {
      if (!library.isSound(sound)) continue;
      for (const seed of [0, 1, 2]) {
        const report = library.analyze(sound, { seed });
        expect(report.warnings, `${name} in ${file}`).toEqual([]);
        expect(report.peakDb, `${name} in ${file}`).toBeGreaterThan(-30);
      }
    }
  });
});

describe("llms.txt", () => {
  it("names only things the library exports", async () => {
    const text = await readFile(join(ROOT, "llms.txt"), "utf8");
    const imports = [...text.matchAll(/^import \{([\s\S]*?)\} from "([^"]+)";/gm)];
    expect(imports).toHaveLength(3);
    for (const [, list = "", from] of imports) {
      const names = list
        .replaceAll(/\/\/.*$/gm, "")
        .split(",")
        .map((name) => name.trim())
        .filter((name) => name !== "" && !name.startsWith("type "));
      const exported =
        from === "sound-npm-library" ? library : from?.endsWith("/web") ? web : { writeWav: true };
      for (const name of names)
        expect(Object.keys(exported), `${name} from ${from}`).toContain(name);
    }
  });
});
