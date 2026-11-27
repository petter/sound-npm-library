/**
 * Reading a sound file as text: the doc comment and the source of each export, and what of
 * the file each one leans on. Done on the text, line by line, so it works in the browser on
 * whatever the file holds, and expects what a formatter produces: statements start in the
 * first column.
 */

import type { ExportDoc, FileDocs } from "./model.ts";

const DECLARATION =
  /^(export\s+)?(?:declare\s+)?(?:async\s+)?(?:const|let|var|function\*?|class)\s+([\w$]+)/;

/** The words of a doc comment: no stars, no tags, paragraphs kept. */
function proseOf(lines: readonly string[]): string {
  const cleaned = lines
    .join("\n")
    .replace(/^\s*\/\*\*/, "")
    .replace(/\*\/\s*$/, "")
    .split("\n")
    .map((line) => line.replace(/^\s*\*? ?/, "").trimEnd());
  const paragraphs: string[] = [];
  let current: string[] = [];
  let code = false;
  for (const line of cleaned) {
    if (line.startsWith("```")) code = !code;
    if (line.startsWith("@")) break;
    if (line === "" && !code) {
      if (current.length > 0) paragraphs.push(current.join(" "));
      current = [];
    } else current.push(line);
  }
  if (current.length > 0) paragraphs.push(current.join(code ? "\n" : " "));
  return paragraphs.join("\n\n").trim();
}

/** Whether a line carries a statement on: indented, or closing what the statement opened. */
function continues(line: string): boolean {
  return line === "" || /^[\s)\]}]/.test(line);
}

/** A doc comment just read: its words, its text as written, and the line after its end. */
interface Comment {
  readonly prose: string;
  readonly raw: string;
  readonly end: number;
}

/** Something the file declares at its top level, exported or not. */
interface Declaration {
  readonly name: string;
  readonly source: string;
  /** Its doc comment, as written. */
  readonly comment: string;
}

interface Import {
  readonly source: string;
  /** The names it brings in. */
  readonly names: readonly string[];
}

/** Whether a piece of code mentions a name: as a word of its own, and not as a property. */
function mentions(code: string, name: string): boolean {
  const word = name.replaceAll("$", String.raw`\$`);
  return new RegExp(String.raw`(?<![\w$.])${word}(?![\w$])`).test(code);
}

function namesOf(statement: string): string[] {
  const clause = statement.replace(/\bfrom\s*["'][^"']*["'];?\s*$/, "");
  return (clause.match(/[A-Za-z_$][\w$]*/g) ?? []).filter(
    (word) => word !== "import" && word !== "type" && word !== "as",
  );
}

/**
 * What an export needs from its own file to mean anything to a reader: the helpers it
 * calls, the helpers those call, and the imports all of them use. As written, in file order.
 */
function usesOf(
  name: string,
  declarations: readonly Declaration[],
  imports: readonly Import[],
): string {
  const own = declarations.find((each) => each.name === name);
  if (!own) return "";
  const needed = new Set<Declaration>();
  const visit = (code: string): void => {
    for (const other of declarations) {
      if (other === own || needed.has(other) || !mentions(code, other.name)) continue;
      needed.add(other);
      visit(other.source);
    }
  };
  visit(own.source);
  const helpers = declarations.filter((each) => needed.has(each));
  const code = [own, ...helpers].map((each) => each.source).join("\n");
  const brought = imports.filter((each) => each.names.some((word) => mentions(code, word)));
  return [
    brought.map((each) => each.source).join("\n"),
    ...helpers.map((each) =>
      each.comment === "" ? each.source : `${each.comment}\n${each.source}`,
    ),
  ]
    .filter((part) => part !== "")
    .join("\n\n");
}

export function extractDocs(code: string): FileDocs {
  const lines = code.split(/\r?\n/);
  const declarations: Declaration[] = [];
  const imports: Import[] = [];
  const found: { name: string; description: string; source: string; line: number }[] = [];
  let description = "";
  let pending: Comment | undefined;
  let statements = 0;

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index] ?? "";
    if (line.startsWith("/**")) {
      // A comment followed by another comment belongs to nothing: at the top, it is about the file.
      if (pending && statements === 0 && description === "") description = pending.prose;
      let end = index;
      while (end < lines.length - 1 && !(lines[end] ?? "").includes("*/")) end++;
      const raw = lines.slice(index, end + 1);
      pending = { prose: proseOf(raw), raw: raw.join("\n"), end: end + 1 };
      index = end;
      continue;
    }
    if (line.trim() === "" || line.startsWith("//") || line.startsWith("#!")) continue;

    const match = DECLARATION.exec(line);
    const attached = pending?.end === index ? pending : undefined;
    // A comment that opens the file and belongs to no export is about the file.
    if (statements === 0 && description === "" && pending && !(attached && match?.[1])) {
      description = pending.prose;
    }
    statements++;
    pending = undefined;

    let end = index + 1;
    if (/^import\b/.test(line)) {
      while (end < lines.length && !/["'];?\s*$/.test(lines[end - 1] ?? "")) end++;
      const source = lines.slice(index, end).join("\n");
      imports.push({ source, names: namesOf(source) });
      index = end - 1;
      continue;
    }
    const name = match?.[2];
    if (name === undefined) continue;

    while (end < lines.length && continues(lines[end] ?? "")) end++;
    const source = lines.slice(index, end).join("\n").trimEnd();
    declarations.push({ name, source, comment: attached?.raw ?? "" });
    if (match?.[1]) {
      found.push({ name, description: attached?.prose ?? "", source, line: index + 1 });
    }
    index += source.split("\n").length - 1;
  }

  const exports: Record<string, ExportDoc> = {};
  for (const { name, ...rest } of found) {
    exports[name] = { ...rest, uses: usesOf(name, declarations, imports) };
  }
  return { description, exports };
}
