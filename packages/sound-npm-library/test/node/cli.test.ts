import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { run } from "../../src/node/cli.ts";

const SOUNDS = join(import.meta.dirname, "../fixtures/sounds.ts");

async function cli(...args: string[]): Promise<{ code: number; out: string; err: string }> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await run(args, { out: (text) => out.push(text), err: (text) => err.push(text) });
  return { code, out: out.join("\n"), err: err.join("\n") };
}

describe("the render command", () => {
  it("writes each exported sound to a WAV file and reports what it wrote", async () => {
    const folder = await mkdtemp(join(tmpdir(), "sound-cli-"));
    const { code, out } = await cli("render", SOUNDS, "--out", folder);
    expect(code).toBe(0);
    expect((await readdir(folder)).toSorted()).toEqual(["ping.wav", "tooLoud.wav"]);
    expect(out).toContain(join(folder, "ping.wav"));
    expect(out).toMatch(/ping\.wav {5}0\.40 s {2}peak -\d+\.\d dBFS/);
    expect(out).toContain("tooLoud: clips:");
    expect(out).toContain("skipped knock: a function, not a Sound. Export a value to include it");
    const header = await readFile(join(folder, "ping.wav"));
    expect(header.subarray(0, 4).toString()).toBe("RIFF");
  });

  it("takes a seed, a sample rate and a bit depth", async () => {
    const folder = await mkdtemp(join(tmpdir(), "sound-cli-"));
    await cli("render", `${SOUNDS}#tooLoud`, "--out", folder, "--rate", "22050", "--bits", "24");
    const bytes = await readFile(join(folder, "tooLoud.wav"));
    // 6615 data bytes is odd, so one pad byte follows.
    expect(bytes).toHaveLength(44 + 2205 * 3 + 1);
    expect((await cli("render", SOUNDS, "--bits", "8")).err).toBe(
      "--bits must be 16, 24 or 32, got 8",
    );
  });
});

describe("the describe command", () => {
  it("lists every exported sound in one table", async () => {
    const { code, out } = await cli("describe", SOUNDS);
    expect(code).toBe(0);
    const [head, ping, loud] = out.split("\n");
    expect(head).toMatch(/^sound {4}length {2}peak/);
    expect(ping).toMatch(
      /^ping {5}0\.40 s {2}-\d+\.\d dBFS {2}-\d+\.\d dBFS {2}\d+ Hz {2}8\d\d Hz$/,
    );
    expect(loud).toMatch(/^tooLoud {2}0\.10 s {2}6\.0 dBFS .* 220 Hz {2}1 warning$/);
  });

  it("gives the full report, or its numbers as JSON, for one sound", async () => {
    const report = await cli("describe", `${SOUNDS}#ping`);
    expect(report.out).toContain("length   0.402 s");
    const json = await cli("describe", `${SOUNDS}#ping`, "--json", "--seed", "3");
    expect(JSON.parse(json.out)).toMatchObject({ seed: 3, body: 0.402, channels: 1 });
  });
});

describe("mistakes", () => {
  it("says what the module does export when a name is wrong", async () => {
    const { code, err } = await cli("describe", `${SOUNDS}#pong`);
    expect(code).toBe(1);
    expect(err).toContain('has no exported Sound named "pong" (found: ping, tooLoud)');
  });

  it("explains how Node loads TypeScript when a module will not load", async () => {
    const { code, err } = await cli("describe", "/nowhere/sounds.ts");
    expect(code).toBe(1);
    expect(err).toContain("could not load /nowhere/sounds.ts");
    expect(err).toContain("relative imports need their .ts extension");
  });

  it("says so when a module exports no sound at all", async () => {
    const folder = await mkdtemp(join(tmpdir(), "sound-cli-"));
    const file = join(folder, "empty.mjs");
    await writeFile(file, "export const make = () => 1;\n");
    const { code, err } = await cli("render", file);
    expect(code).toBe(1);
    expect(err).toContain("exports no Sound. skipped make: a function, not a Sound");
  });

  it("prints usage when asked, or when it cannot tell what is wanted", async () => {
    expect((await cli("--help")).out).toContain("Usage:");
    expect(await cli("play", SOUNDS)).toMatchObject({ code: 1 });
  });
});
