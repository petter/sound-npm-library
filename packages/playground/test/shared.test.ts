import { bell, mix, noise, pick, render, sine, toWav, vary } from "sound-npm-library";
import { describe, expect, it } from "vitest";

import { compare, describeChange, toAudioData } from "../shared/compare.ts";
import { extractDocs } from "../shared/docs.ts";
import { buildGroups, snapshotPath, usesChance } from "../shared/model.ts";
import { humanize, slug, words } from "../shared/text.ts";
import { readWav } from "../shared/wav.ts";
import { crc32, zip } from "../shared/zip.ts";

describe("names", () => {
  it("splits identifiers and file names into words", () => {
    expect(words("diceThrown")).toEqual(["dice", "Thrown"]);
    expect(words("dice-thrown_twice")).toEqual(["dice", "thrown", "twice"]);
    expect(words("playWAVFile")).toEqual(["play", "WAV", "File"]);
  });

  it("makes a title of an export name", () => {
    expect(humanize("diceThrown")).toBe("Dice thrown");
    expect(humanize("checkerLandsStacked")).toBe("Checker lands stacked");
    expect(humanize("bellC5")).toBe("Bell C5");
    expect(humanize("ui")).toBe("Ui");
  });

  it("makes a slug that is safe in an address", () => {
    expect(slug("Backgammon")).toBe("backgammon");
    expect(slug("Power-ups & Coins")).toBe("power-ups-coins");
    expect(slug("levelUp")).toBe("level-up");
  });
});

describe("reading WAV files", () => {
  // Quiet enough never to clip: integer files cut off what goes over full scale.
  const sound = mix(sine(440).pluck(0.05), noise().pluck(0.02).pan(0.5)).gain(0.2);

  it.each([16, 24, 32] as const)("reads back what toWav wrote at %i bits", (bitDepth) => {
    const audio = render(sound);
    const pcm = readWav(toWav(audio, { bitDepth }));
    expect(pcm.sampleRate).toBe(44_100);
    expect(pcm.channels).toHaveLength(2);
    expect(pcm.channels[0]).toHaveLength(audio.channels[0]?.length ?? -1);
    const worst = compare(audio, pcm, 0).peakDb;
    // Half a step of the format, at most: −96 dB at 16 bits.
    expect(worst).toBeLessThan(bitDepth === 16 ? -90 : -130);
  });

  it("says what is wrong with a file that is not one", () => {
    expect(() => readWav(new Uint8Array(20))).toThrow("not a WAV file");
    expect(() => readWav(toWav(render(sound)).slice(0, 40))).toThrow("no samples");
  });
});

describe("comparing two renders", () => {
  const before = render(sine(440).for(0.2).gain(0.5));

  it("calls a render the same as itself, and as its own 16 bit file", () => {
    expect(compare(before, before).same).toBe(true);
    expect(compare(before, readWav(toWav(before))).same).toBe(true);
  });

  it("finds a change of level, and where it starts", () => {
    const after = render(mix(sine(440).for(0.2).gain(0.5), sine(880).for(0.05).gain(0.2).at(0.1)));
    const result = compare(before, after);
    expect(result.same).toBe(false);
    expect(result.firstAt).toBeCloseTo(0.1, 2);
    expect(result.peakDb).toBeGreaterThan(-20);
    expect(result.shape).toEqual([]);
  });

  it("names a change of length, of channels and of sample rate", () => {
    const longer = render(sine(440).for(0.3).gain(0.5));
    expect(compare(before, longer).shape).toEqual(["Length: 0.200 s became 0.300 s"]);
    const stereo = render(sine(440).for(0.2).gain(0.5).pan(0.3));
    expect(compare(before, stereo).shape).toEqual(["Channels: mono became stereo"]);
    const faster = render(sine(440).for(0.2).gain(0.5), { sampleRate: 48_000 });
    expect(compare(before, faster).shape).toEqual(["Sample rate: 44100 Hz became 48000 Hz"]);
    // Three samples more do not show in milliseconds: then the samples are counted.

    const grown = {
      ...before,
      channels: [Float32Array.from([...(before.channels[0] ?? []), 0, 0, 0])],
    };
    expect(compare(before, grown).shape).toEqual(["Length: 8820 samples became 8823"]);
    expect(compare(before, faster).same).toBe(false);
  });

  it("lets through what is under the tolerance, and nothing over it", () => {
    const nudged = {
      ...before,
      channels: before.channels.map((channel) => channel.map((s) => s + 5e-5)),
    };
    expect(compare(before, nudged).same).toBe(true);
    expect(compare(before, nudged, -100).same).toBe(false);
  });
});

describe("saying what changed", () => {
  it("puts a change in the words of someone listening", async () => {
    const { analyze } = await import("sound-npm-library");
    const before = analyze(sine(440).for(0.2).gain(0.2));
    const after = analyze(sine(1760).for(0.4).gain(0.6));
    const changes = describeChange(before, after);
    expect(changes.map((change) => change.label)).toEqual([
      "Length",
      "Loudness",
      "Brightness",
      "Pitch",
    ]);
    expect(changes[0]).toEqual({
      label: "Length",
      text: "0.200 s became 0.400 s (+0.200 s, longer)",
      brief: "+0.200 s longer",
    });
    expect(changes.map((change) => change.brief).join("; ")).toMatch(
      /louder; \+\d+ Hz brighter; \+1320 Hz higher$/,
    );
    expect(describeChange(before, before)).toEqual([]);
  });

  it("measures samples read from a file as audio", async () => {
    const { analyze } = await import("sound-npm-library");
    const audio = render(sine(440).for(0.2).gain(0.5));
    const report = analyze(toAudioData(readWav(toWav(audio)), 3));
    expect(report.body).toBeCloseTo(0.2, 3);
    expect(report.seed).toBe(3);
  });
});

describe("the ZIP writer", () => {
  it("computes the checksum every ZIP reader checks", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcb_f4_39_26);
  });

  it("writes an archive whose directory lists every file", () => {
    const files = [
      { name: "a/one.wav", data: new Uint8Array([1, 2, 3]) },
      { name: "sounds.json", data: new TextEncoder().encode("{}") },
    ];
    const bytes = zip(files, new Date(2026, 0, 2, 3, 4, 6));
    const view = new DataView(bytes.buffer);
    const end = bytes.length - 22;
    expect(view.getUint32(0, true)).toBe(0x04_03_4b_50);
    expect(view.getUint32(end, true)).toBe(0x06_05_4b_50);
    expect(view.getUint16(end + 10, true)).toBe(2);
    const directory = view.getUint32(end + 16, true);
    expect(view.getUint32(directory, true)).toBe(0x02_01_4b_50);
    expect(directory + view.getUint32(end + 12, true)).toBe(end);
    // Stored, not compressed: the bytes of a file follow its name as they are.
    expect(bytes.slice(30 + 9, 30 + 9 + 3)).toEqual(new Uint8Array([1, 2, 3]));
    expect(new TextDecoder().decode(bytes)).toContain("sounds.json");
  });
});

const SOURCE = `/**
 * The dice: leaving the hand,
 * and coming to rest.
 */

import { sine } from "sound-npm-library";

const helper = 1;

export const meta = { title: "Game/Dice" };

/** The dice leave the hand. */
export const diceThrown: Sound = room(
  mix(sine(440).pluck(0.1)),
  0.3,
);

// Not a doc comment.
export const plain = sine(220).pluck(0.1);

/**
 * A die striking the board.
 *
 * Louder the faster it goes.
 * @internal
 */
export function dieKnock(speed: number): Sound {
  const loud = speed / 11;

  return sine(loud).pluck(0.1);
}
`;

describe("reading a sound file as text", () => {
  const docs = extractDocs(SOURCE);

  it("takes the comment at the top as the description of the file", () => {
    expect(docs.description).toBe("The dice: leaving the hand, and coming to rest.");
  });

  it("finds each export in order, with its comment, its source and its line", () => {
    expect(Object.keys(docs.exports)).toEqual(["meta", "diceThrown", "plain", "dieKnock"]);
    expect(docs.exports["diceThrown"]).toEqual({
      description: "The dice leave the hand.",
      source: "export const diceThrown: Sound = room(\n  mix(sine(440).pluck(0.1)),\n  0.3,\n);",
      uses: 'import { sine } from "sound-npm-library";',
      line: 13,
    });
    expect(docs.exports["plain"]?.description).toBe("");
  });

  it("keeps paragraphs, drops tags, and reads a body with blank lines to its end", () => {
    const knock = docs.exports["dieKnock"];
    expect(knock?.description).toBe("A die striking the board.\n\nLouder the faster it goes.");
    expect(knock?.source.endsWith("  return sine(loud).pluck(0.1);\n}")).toBe(true);
  });

  it("gathers what an export leans on: its helpers, theirs, and the imports they all use", () => {
    const uses = extractDocs(`import type { Sound } from "sound-npm-library";
import {
  noise,
  sine,
  square,
} from "sound-npm-library";

import { room } from "./shared.ts";

const loud = 0.5;

/** A knock at a speed. */
const knock = (speed: number): Sound =>
  room(sine(speed * 20).pluck(0.1).gain(loud), 0.5);

const unused = square(220);

/** A die at speed. */
export const dieKnock: Sound = knock(8);

export const hiss = noise().pluck(0.2);
`).exports;
    expect(uses["dieKnock"]?.uses).toBe(
      [
        'import type { Sound } from "sound-npm-library";',
        'import {\n  noise,\n  sine,\n  square,\n} from "sound-npm-library";',
        'import { room } from "./shared.ts";',
        "",
        "const loud = 0.5;",
        "",
        "/** A knock at a speed. */",
        "const knock = (speed: number): Sound =>",
        "  room(sine(speed * 20).pluck(0.1).gain(loud), 0.5);",
      ].join("\n"),
    );
    // Only what it uses: no helper, and a method called .gain is not a helper called gain.
    expect(uses["hiss"]?.uses).toBe(
      'import {\n  noise,\n  sine,\n  square,\n} from "sound-npm-library";',
    );
  });

  it("does not take the comment of the first export for the file's", () => {
    const only = extractDocs("/** A tap. */\nexport const tap = 1;\n");
    expect(only.description).toBe("");
    expect(only.exports["tap"]?.description).toBe("A tap.");
  });
});

describe("the catalog", () => {
  const tap = sine(880).pluck(0.05);
  const knock = pick([sine(220).pluck(0.1), sine(vary(200, 0.1)).pluck(0.1)]);

  it("knows which sounds have chance in them", () => {
    expect(usesChance(tap)).toBe(false);
    expect(usesChance(knock)).toBe(true);
    expect(usesChance(bell("A4"))).toBe(false);
  });

  it("makes one group of one file, titled by its path", () => {
    const [group] = buildGroups([
      { file: "game/dice.sounds.ts", module: { tap, knock, helper: 3 } },
    ]);
    expect(group?.title).toBe("Game / Dice");
    expect(group?.id).toBe("game/dice");
    expect(group?.entries.map((entry) => [entry.name, entry.title, entry.varies])).toEqual([
      ["knock", "Knock", true],
      ["tap", "Tap", false],
    ]);
  });

  it("lets meta and doc comments say what a sound is", () => {
    const [group] = buildGroups([
      {
        file: "dice.sounds.ts",
        docs: extractDocs(
          "/** About dice. */\n\n/** A tap. */\nexport const tap = 1;\nexport const knock = 2;\n",
        ),
        module: {
          knock,
          tap,
          recipe: () => tap,
          meta: {
            title: "Backgammon/Dice",
            sounds: {
              knock: {
                title: "The knock",
                description: "From meta.",
                use: "On a bounce.",
                tags: ["dice", 3],
                seed: 4,
                snapshot: false,
              },
              gone: { use: "Nothing." },
            },
          },
        },
      },
    ]);
    expect(group?.path).toEqual(["Backgammon", "Dice"]);
    expect(group?.description).toBe("About dice.");
    // The order they are written in, not the alphabet's.
    expect(group?.entries.map((entry) => entry.name)).toEqual(["tap", "knock"]);
    expect(group?.entries[0]).toMatchObject({
      description: "A tap.",
      seed: 0,
      snapshot: true,
      line: 4,
    });
    expect(group?.entries[1]).toMatchObject({
      title: "The knock",
      description: "From meta.",
      use: "On a bounce.",
      tags: ["dice"],
      seed: 4,
      snapshot: false,
    });
    expect(group?.recipes).toEqual(["recipe"]);
    expect(group?.problems).toEqual(["meta.sounds.gone: the file exports no Sound called gone"]);
  });

  it("keeps a file that failed to load, to say so, and drops one with nothing in it", () => {
    const groups = buildGroups([
      { file: "broken.sounds.ts", error: "boom" },
      { file: "empty.sounds.ts", module: { helper: 1 } },
    ]);
    expect(groups.map((group) => [group.file, group.problems])).toEqual([
      ["broken.sounds.ts", ["boom"]],
    ]);
  });

  it("gives two files with one title different addresses", () => {
    const groups = buildGroups([
      { file: "a.sounds.ts", module: { tap, meta: { title: "Same" } } },
      { file: "b.sounds.ts", module: { tap, meta: { title: "Same" } } },
    ]);
    expect(groups.map((group) => group.id)).toEqual(["same", "same-2"]);
  });

  it("keeps a snapshot next to the file it is of", () => {
    expect(snapshotPath("game/dice.sounds.ts", "tap")).toBe(
      "game/__snapshots__/dice.sounds/tap.wav",
    );
    expect(snapshotPath("kit.sounds.ts", "bell")).toBe("__snapshots__/kit.sounds/bell.wav");
  });
});
