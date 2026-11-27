import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { render, sine, toDataUri, toWav } from "../src/index.ts";
import { writeWav } from "../src/node/index.ts";

const tone = sine(440).for(0.1);

function text(bytes: Uint8Array, from: number, length: number): string {
  return String.fromCodePoint(...bytes.subarray(from, from + length));
}

describe("toWav", () => {
  it("writes a 16-bit header that matches the audio", () => {
    const bytes = toWav(tone);
    const view = new DataView(bytes.buffer);
    expect(text(bytes, 0, 4) + text(bytes, 8, 8)).toBe("RIFFWAVEfmt ");
    expect(view.getUint32(4, true)).toBe(bytes.length - 8);
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(44_100);
    expect(view.getUint16(34, true)).toBe(16);
    expect(text(bytes, 36, 4)).toBe("data");
    expect(view.getUint32(40, true)).toBe(4410 * 2);
    expect(bytes).toHaveLength(44 + 4410 * 2);
  });

  it("stores the samples, interleaving channels", () => {
    const audio = render(sine(441).for(0.1).pan(-1));
    const view = new DataView(toWav(audio).buffer);
    expect(view.getUint16(22, true)).toBe(2);
    const left = audio.channels[0]?.[300] ?? 0;
    expect(view.getInt16(44 + 300 * 4, true)).toBe(
      Math.round(Math.max(-1, Math.min(1, left)) * 32_767),
    );
    expect(view.getInt16(44 + 300 * 4 + 2, true)).toBe(0);
  });

  it("clips integers at full scale and keeps floats as they are", () => {
    const loud = render(sine(441).gain(3).for(0.1));
    const sixteen = new DataView(toWav(loud).buffer);
    expect(sixteen.getInt16(44 + 2225 * 2, true)).toBe(32_767);
    const float = toWav(loud, { bitDepth: 32 });
    const view = new DataView(float.buffer);
    expect(view.getUint16(20, true)).toBe(3);
    expect(text(float, 38, 4)).toBe("fact");
    expect(view.getFloat32(58 + 2225 * 4, true)).toBeCloseTo(3, 4);
    expect(toWav(tone, { bitDepth: 24 })).toHaveLength(44 + 4410 * 3);
  });

  it("pads a data chunk of odd size to an even one", () => {
    const three = { ...render(tone), channels: [new Float32Array([0.5, -0.5, 0.25])] };
    const bytes = toWav(three, { bitDepth: 24 });
    const view = new DataView(bytes.buffer);
    expect(bytes).toHaveLength(54);
    expect(view.getUint32(4, true)).toBe(46);
    expect(view.getUint32(40, true)).toBe(9);
    expect(toWav(three, { bitDepth: 16 })).toHaveLength(50);
  });

  it("takes render options when given a sound", () => {
    expect(toWav(tone, { sampleRate: 22_050 })).toHaveLength(44 + 2205 * 2);
  });

  it("makes a data URI that decodes back to the same bytes", () => {
    const uri = toDataUri(tone);
    expect(uri.startsWith("data:audio/wav;base64,")).toBe(true);
    const decoded = Buffer.from(uri.slice(uri.indexOf(",") + 1), "base64");
    expect(new Uint8Array(decoded)).toEqual(toWav(tone));
  });
});

describe("writeWav", () => {
  it("writes the file, creating folders, and returns what it rendered", async () => {
    const folder = await mkdtemp(join(tmpdir(), "sound-"));
    const path = join(folder, "nested", "tone.wav");
    const audio = await writeWav(path, tone);
    expect(audio.body).toBe(0.1);
    expect(new Uint8Array(await readFile(path))).toEqual(toWav(tone));
  });
});
