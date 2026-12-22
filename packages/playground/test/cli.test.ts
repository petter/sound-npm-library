import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";

import { isSound, render, toWav } from "sound-npm-library";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { run } from "../src/cli.ts";

/** Inside the package, so that the projects find the library the way a real one would. */
const TMP = join(import.meta.dirname, ".tmp");

const TAP = `import { sine } from "sound-npm-library";

/** A short tap. */
export const tap = sine(880).for(0.05).gain(0.3);
`;

async function project(files: Record<string, string>): Promise<string> {
  await mkdir(TMP, { recursive: true });
  const root = await mkdtemp(join(TMP, "project-"));
  await Promise.all(
    Object.entries(files).map(async ([path, text]) => {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), text);
    }),
  );
  return root;
}

async function cli(...argv: string[]): Promise<{ code: number | null; out: string; err: string }> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await run(argv, { out: (text) => out.push(text), err: (text) => err.push(text) });
  return { code, out: out.join("\n"), err: err.join("\n") };
}

beforeEach(() => {
  // Where these tests run must not decide what they expect.
  vi.stubEnv("CI", "");
});

afterAll(async () => {
  await rm(TMP, { recursive: true, force: true });
});

describe("the command line", () => {
  it("explains itself", async () => {
    expect((await cli("--help")).code).toBe(0);
    expect((await cli("--help")).out).toContain("sound-playground test [filter] [--update] [--ci]");
    expect((await cli()).code).toBe(1);
    const unknown = await cli("serve");
    expect(unknown.code).toBe(1);
    expect(unknown.err).toContain('unknown command "serve"');
  });

  it("says how to start when a project has no sound files", async () => {
    const root = await project({ "notes.ts": "export const x = 1;\n" });
    const result = await cli("test", "--root", root);
    expect(result.code).toBe(1);
    expect(result.err).toContain("no sound files found");
    expect(result.err).toContain("something.sounds.ts");
  });

  it("refuses a port that is not a number", async () => {
    const root = await project({ "a.sounds.ts": TAP });
    const result = await cli("dev", "--root", root, "--port", "many");
    expect(result.code).toBe(1);
    expect(result.err).toBe('--port must be a number, got "many"');
  });
});

describe("sound-playground test", () => {
  it("gives a new sound a snapshot, and then holds the sound to it", async () => {
    const root = await project({ "ui/buttons.sounds.ts": TAP });
    const snapshot = join(root, "ui/__snapshots__/buttons.sounds/tap.wav");

    const first = await cli("test", "--root", root);
    expect(first.code).toBe(0);
    expect(first.out).toContain("+ tap  new, snapshot written");
    expect(first.out).toContain("1 written");
    expect((await readFile(snapshot)).subarray(0, 4).toString()).toBe("RIFF");

    const second = await cli("test", "--root", root);
    expect(second.code).toBe(0);
    expect(second.out).toContain("✓ tap");
    expect(second.out).toContain("1 match");
  });

  it("fails when a sound changed, and says how", async () => {
    const root = await project({ "a.sounds.ts": TAP });
    await cli("test", "--root", root);
    await writeFile(
      join(root, "a.sounds.ts"),
      TAP.replace("for(0.05).gain(0.3)", "for(0.1).gain(0.6)"),
    );

    const result = await cli("test", "--root", root);
    expect(result.code).toBe(1);
    expect(result.err).toContain("✗ tap  changed");
    expect(result.err).toContain("Length: 0.050 s became 0.100 s (+0.050 s, longer)");
    expect(result.err).toMatch(/Loudness: \+6\.\d dB, louder/);
    expect(result.err).toContain("Largest difference, sample by sample:");
    expect(result.err).toContain("sound-playground test --update");
  });

  it("accepts every change with --update", async () => {
    const root = await project({ "a.sounds.ts": TAP });
    await cli("test", "--root", root);
    const before = await readFile(join(root, "__snapshots__/a.sounds/tap.wav"));
    await writeFile(join(root, "a.sounds.ts"), TAP.replace("880", "440"));

    const update = await cli("test", "--root", root, "-u");
    expect(update.code).toBe(0);
    expect(update.out).toContain("↻ tap  changed, snapshot updated");
    expect(await readFile(join(root, "__snapshots__/a.sounds/tap.wav"))).not.toEqual(before);
    expect((await cli("test", "--root", root)).out).toContain("1 match");
  });

  it("writes nothing where nobody is there to hear it", async () => {
    const root = await project({ "a.sounds.ts": TAP });
    const flag = await cli("test", "--root", root, "--ci");
    expect(flag.code).toBe(1);
    expect(flag.err).toContain("+ tap  new, no snapshot yet");
    expect(flag.err).toContain("1 without a snapshot");
    expect(existsSync(join(root, "__snapshots__"))).toBe(false);

    vi.stubEnv("CI", "true");
    expect((await cli("test", "--root", root)).code).toBe(1);
    expect(existsSync(join(root, "__snapshots__"))).toBe(false);
  });

  it("notices snapshots no sound claims, and removes them with --update", async () => {
    const both = `${TAP}\nexport const tone = sine(440).for(0.1).gain(0.2);\n`;
    const root = await project({ "a.sounds.ts": both });
    await cli("test", "--root", root);
    await writeFile(join(root, "a.sounds.ts"), TAP);

    const local = await cli("test", "--root", root);
    expect(local.code).toBe(0);
    expect(local.out).toContain("1 obsolete snapshot (no sound claims them)");
    expect(local.out).toContain("__snapshots__/a.sounds/tone.wav");
    expect((await cli("test", "--root", root, "--ci")).code).toBe(1);

    const update = await cli("test", "--root", root, "--update");
    expect(update.out).toContain("1 obsolete snapshot removed");
    expect(existsSync(join(root, "__snapshots__/a.sounds/tone.wav"))).toBe(false);
    expect(existsSync(join(root, "__snapshots__/a.sounds/tap.wav"))).toBe(true);
  });

  it("deletes only snapshots of its own: nothing else that a __snapshots__ folder holds", async () => {
    const both = `${TAP}\nexport const tone = sine(440).for(0.1).gain(0.2);\n`;
    const root = await project({
      "a.sounds.ts": both,
      // Another tool's files, and a stray one next to the folders of ours.
      "__snapshots__/player.test/voice.wav": "not ours",
      "__snapshots__/stray.wav": "not ours either",
      "other/__snapshots__/fixture.wav": "nor this",
    });
    await cli("test", "--root", root);
    await writeFile(join(root, "a.sounds.ts"), TAP);

    const update = await cli("test", "--root", root, "--update");
    expect(update.out).toContain("1 obsolete snapshot removed");
    expect(update.out).not.toContain("voice.wav");
    expect(existsSync(join(root, "__snapshots__/a.sounds/tone.wav"))).toBe(false);
    const others = [
      "__snapshots__/player.test/voice.wav",
      "__snapshots__/stray.wav",
      "other/__snapshots__/fixture.wav",
    ];
    expect(others.filter((path) => existsSync(join(root, path)))).toEqual(others);
  });

  it("replaces a snapshot that cannot be read, when told to update", async () => {
    const root = await project({ "a.sounds.ts": TAP });
    await cli("test", "--root", root);
    const snapshot = join(root, "__snapshots__/a.sounds/tap.wav");
    await writeFile(snapshot, "this is not sound");

    const broken = await cli("test", "--root", root);
    expect(broken.code).toBe(1);
    expect(broken.err).toContain("Snapshot: the file cannot be read (not a WAV file)");

    expect((await cli("test", "--root", root, "--update")).code).toBe(0);
    expect((await readFile(snapshot)).subarray(0, 4).toString()).toBe("RIFF");
    expect((await cli("test", "--root", root)).out).toContain("1 match");
  });

  it("refuses to be told to write nothing and everything at once", async () => {
    const root = await project({ "a.sounds.ts": TAP });
    const result = await cli("test", "--root", root, "--ci", "--update");
    expect(result.code).toBe(1);
    expect(result.err).toContain("pick one");
    expect(existsSync(join(root, "__snapshots__"))).toBe(false);
  });

  it("reports a file that cannot be loaded, checks the rest, and leaves its snapshots alone", async () => {
    const root = await project({ "a.sounds.ts": TAP, "b.sounds.ts": TAP });
    await cli("test", "--root", root);
    await writeFile(
      join(root, "b.sounds.ts"),
      `import { sine } from "sound-npm-library";\nexport const tap = sine(-1).for(0.1);\n`,
    );

    const result = await cli("test", "--root", root);
    expect(result.code).toBe(1);
    expect(result.err).toContain("b.sounds.ts");
    expect(result.err).toContain("could not be loaded");
    expect(result.err).toContain("✓ tap");
    expect(result.err).not.toContain("obsolete");
    expect(result.err).toContain("1 match, 1 error");
  });

  it("checks only the sounds a filter names", async () => {
    const root = await project({
      "a.sounds.ts": TAP,
      "b.sounds.ts": TAP.replace("const tap", "const tone"),
    });
    const result = await cli("test", "b.sounds", "--root", root);
    expect(result.out).toContain("+ tone");
    expect(result.out).not.toContain("a.sounds.ts");
    expect(existsSync(join(root, "__snapshots__/a.sounds"))).toBe(false);

    // What is wrong with a file the filter leaves out is not this run's business.
    await writeFile(join(root, "a.sounds.ts"), "export const tap = nothing;\n");
    const narrowed = await cli("test", "b.sounds", "--root", root);
    expect(narrowed.code).toBe(0);
    expect(narrowed.out).toContain("1 match");
  });

  it("follows meta: a seed for the snapshot, and sounds kept out of the tests", async () => {
    const source = `import { sine, vary } from "sound-npm-library";

export const meta = { sounds: { loose: { snapshot: false }, tap: { seed: 7 } } };

export const tap = sine(vary(880, 0.2)).for(0.05).gain(0.3);
export const loose = sine(vary(440, 0.2)).for(0.05).gain(0.3);
`;
    const root = await project({ "a.sounds.ts": source });
    const result = await cli("test", "--root", root);
    expect(result.out).toContain("+ tap");
    expect(result.out).not.toContain("loose");

    const module: Record<string, unknown> = await import(join(root, "a.sounds.ts"));
    const { tap } = module;
    if (!isSound(tap)) throw new Error("expected a sound");
    const written = await readFile(join(root, "__snapshots__/a.sounds/tap.wav"));
    expect(Buffer.from(toWav(render(tap, { seed: 7 }))).equals(written)).toBe(true);
    expect(Buffer.from(toWav(render(tap, { seed: 0 }))).equals(written)).toBe(false);
  });

  it("reads its configuration: other file names, another sample rate", async () => {
    const config = `export default { include: ["sfx/*.ts"], snapshots: { sampleRate: 22050 } };\n`;
    const root = await project({
      "sound-playground.config.ts": config,
      "sfx/taps.ts": TAP,
      "other.sounds.ts": TAP,
    });
    const result = await cli("test", "--root", root);
    expect(result.out).toContain("sfx/taps.ts");
    expect(result.out).not.toContain("other.sounds.ts");
    const written = await readFile(join(root, "sfx/__snapshots__/taps/tap.wav"));
    expect(written.readUInt32LE(24)).toBe(22_050);
  });
});

describe("sound-playground build", () => {
  it("builds a site of plain files", async () => {
    const root = await project({ "a.sounds.ts": TAP });
    const result = await cli("build", "--root", root, "--out", join(root, "site"));
    expect(result.code).toBe(0);
    const html = await readFile(join(root, "site/index.html"), "utf8");
    // Relative addresses: the site works from any folder of any host.
    expect(html).toMatch(/src="\.\/assets\/[^"]+\.js"/);
    expect(html).not.toContain("/@vite/client");
  });

  it("takes --out from where the command is run, not from inside the package", async () => {
    const root = await project({ "a.sounds.ts": TAP });
    const out = relative(process.cwd(), join(root, "site"));
    expect((await cli("build", "--root", root, "--out", out)).code).toBe(0);
    expect(existsSync(join(root, "site/index.html"))).toBe(true);
  });

  it("refuses to build into a folder that holds the project: building empties it first", async () => {
    const root = await project({ "a.sounds.ts": TAP });
    const result = await cli("build", "--root", root, "--out", root);
    expect(result.code).toBe(1);
    expect(result.err).toContain("cannot build into");
    expect(existsSync(join(root, "a.sounds.ts"))).toBe(true);
  });
});
