import { describe, expect, it } from "vitest";

import {
  curve,
  fromJSON,
  hz,
  isSignal,
  isSound,
  lfo,
  mix,
  noise,
  pick,
  rand,
  render,
  saw,
  seq,
  Signal,
  silence,
  sine,
  slide,
  Sound,
  vary,
} from "../src/index.ts";
import { untyped } from "./helpers.ts";

describe("kinds", () => {
  it("makes sources endless and shaped sources finite", () => {
    expect(isSignal(sine(440))).toBe(true);
    expect(isSound(sine(440).pluck(0.1))).toBe(true);
    expect(isSound(sine(440).lowpass(800).gain(0.5))).toBe(false);
    expect(isSound(noise().for(0.2).lowpass(800))).toBe(true);
  });

  it("keeps a mix of endless signals endless until it is shaped", () => {
    const saws = mix(saw(220), saw(221));
    expect(isSignal(saws)).toBe(true);
    expect(isSound(saws.env({ hold: 0.2 }))).toBe(true);
  });

  it("refuses to mix an endless signal with a finite sound", () => {
    // @ts-expect-error mixed kinds are a type error too
    expect(() => mix(sine(220), silence(0.2))).toThrow(
      "mix can't combine endless and finite sounds: shape sine(220) first: add .pluck(), .env() or .for()",
    );
    // @ts-expect-error mixed kinds are a type error too
    expect(() => pick([sine(220), silence(0.2)])).toThrow("shape sine(220) first");
  });

  it("refuses to place or sequence something that never ends", () => {
    // @ts-expect-error seq takes sounds
    expect(() => seq(sine(440))).toThrow(
      "seq: sine(440) never ends: add .pluck(), .env() or .for()",
    );
    // @ts-expect-error a signal has no .at
    expect(() => noise().at(1)).toThrow("at is not a function");
  });
});

describe("checks at the call", () => {
  it("names the slot, the rule and what it got", () => {
    expect(() => noise().bandpass(0)).toThrow("bandpass frequency must be above 0, got 0");
    expect(() => sine(440).pan(2)).toThrow("pan must be at least -1 and at most 1, got 2");
    expect(() => sine(440).delay(0)).toThrow("delay time must be above 0, got 0");
    expect(() => sine(440).delay(0.1, { feedback: 1 })).toThrow(
      "delay feedback must be at least 0 and below 1",
    );
    expect(() => sine(440).pluck(-1)).toThrow("pluck decay must be at least 0, got -1");
    expect(() => sine(Number.NaN)).toThrow("sine frequency must be a finite number, got NaN");
    expect(() => sine(21_000)).toThrow("above hearing");
  });

  it("checks the whole interval of a random or moving value", () => {
    expect(() => saw(110).lowpass(800, lfo(2, { from: -1, to: 2 }))).toThrow(
      "lowpass q must be above 0, got -1 to 2",
    );
    expect(() => sine(440).pan(rand(0, 1.5))).toThrow(
      "pan must be at least -1 and at most 1, got 0 to 1.5",
    );
    expect(() => sine(440).tune(vary(0, 0.5))).toThrow("tune ratio must be above 0");
  });

  it("gives each slot the shape that suits it", () => {
    expect(() => sine(slide(0, 440))).toThrow('a slide with shape "exp" needs every value above 0');
    expect(() => sine(slide(0, 440, { shape: "linear" }))).not.toThrow();
    expect(() => sine(440).pan(slide(-1, 1))).not.toThrow();
  });

  it("lets a moving value mix numbers, notes and random values", () => {
    expect(() => sine(slide(vary(880, 0.03), 1320)).pluck(0.1)).not.toThrow();
    expect(() => sine(lfo(5, { from: "C4", to: rand(300, 400) })).pluck(0.1)).not.toThrow();
    expect(() =>
      sine(
        curve([
          [0, "C4"],
          [0.1, vary(500, 0.1)],
          [0.2, 300],
        ]),
      ).pluck(0.1),
    ).not.toThrow();
    expect(() =>
      sine(440)
        .gain(slide(rand(0.5, 1), 0))
        .pluck(0.1),
    ).not.toThrow();
  });

  it("keeps note names to frequencies and moving values out of times", () => {
    expect(() => sine("C4").lowpass(slide("C6", "C3"))).not.toThrow();
    // @ts-expect-error a note is not a level
    expect(() => sine(440).gain("C4")).toThrow(
      'gain can\'t be the note "C4": note names are only valid as frequencies',
    );
    // @ts-expect-error a slide of notes is not a level
    expect(() => sine(440).gain(slide("C4", "G4"))).toThrow(
      "note names are only valid as frequencies",
    );
    // @ts-expect-error a time takes one number per render
    expect(() => sine(440).pluck(slide(0.1, 0.2))).toThrow("pluck decay can't be a slide");
    // @ts-expect-error not a note name
    expect(() => sine("H4")).toThrow('"H4" is not a note name');
  });

  it("rejects an envelope that would step, and bad random values and curves", () => {
    expect(() => sine(440).env({ sustain: 0.5 })).toThrow("give decay at least 0.005");
    expect(() => sine(440).env({ decay: 0.1, sustain: 0.5 })).not.toThrow();
    expect(() => rand(2, 1)).toThrow("rand needs min ≤ max");
    expect(() => vary(1, 1)).toThrow("vary amount must be at least 0 and below 1");
    expect(() => pick([])).toThrow("pick needs at least one option");
    expect(() => pick([1, 2], { weights: [0, 0] })).toThrow("weights must not all be 0");
    expect(() => curve([])).toThrow("curve needs at least one");
    expect(() =>
      curve([
        [0, 1],
        [0, 2],
      ]),
    ).toThrow("curve times must increase");
    expect(() => mix()).toThrow("mix needs at least one sound");
  });

  it("stops a random value from being used in arithmetic", () => {
    const pitch: unknown = vary(1, 0.05);
    expect(() => 440 * Number(pitch)).toThrow("write vary(440, 0.05) or .tune(vary(1, 0.05))");
  });
});

describe("notes", () => {
  it("turns note names into Hz", () => {
    expect(hz("A4")).toBe(440);
    expect(hz("C4")).toBeCloseTo(261.63, 2);
    expect(hz("F#3")).toBeCloseTo(185, 1);
    expect(hz("Bb2")).toBeCloseTo(116.54, 2);
  });
});

describe("plain data", () => {
  const pitch = vary(1, 0.08);
  const click = mix(noise().bandpass(3200, 1.4).pluck(0.035), sine(slide(1900, 1700)).pluck(0.05))
    .tune(pitch)
    .gain(pitch);

  it("serialises to JSON with tree-local ids, shared leaves sharing one", () => {
    const text = JSON.stringify(click);
    expect(text).toContain('"kind":"vary","base":1,"amount":0.08,"id":0');
    expect(text.match(/"id":0/g)).toHaveLength(2);
    expect(text).toContain('"kind":"noise","color":"white","id":1');
  });

  it("does not let other sounds built earlier change the ids", () => {
    const first = JSON.stringify(sine(vary(440, 0.1)).pluck(0.1));
    rand(0, 1);
    noise();
    expect(JSON.stringify(sine(vary(440, 0.1)).pluck(0.1))).toBe(first);
  });

  it("round-trips, keeping shared identity", () => {
    const back = fromJSON(JSON.parse(JSON.stringify(click)));
    expect(isSound(back)).toBe(true);
    expect(JSON.stringify(back)).toBe(JSON.stringify(click));
  });

  it("checks data as strictly as the builders do", () => {
    const bad = {
      kind: "pluck",
      decay: 0.1,
      attack: 0.003,
      of: { kind: "osc", wave: "sine", freq: -5 },
    };
    expect(() => fromJSON(bad)).toThrow("sine frequency must be at least 0, got -5");
    expect(() => fromJSON({ kind: "whistle" })).toThrow('unknown sound kind "whistle"');
    expect(isSignal(fromJSON({ kind: "osc", wave: "sine", freq: "A4" }))).toBe(true);
  });
});

/** A short sine as plain data, with `value` as its frequency. */
function freq(value: unknown): unknown {
  return { kind: "for", seconds: 0.1, of: { kind: "osc", wave: "sine", freq: value } };
}

describe("values that did not come from the builders", () => {
  it("takes values only from their builders, which check and freeze them", () => {
    expect(() => untyped(sine)({ kind: "rand", min: 1, max: Number.NaN })).toThrow(
      "sine frequency: a rand is made with rand(), vary() or pick(), or read back with fromJSON()",
    );
    expect(() =>
      untyped(sine)({ kind: "lfo", rate: Number.NaN, wave: "sine", from: 100, to: 200 }),
    ).toThrow(
      "sine frequency: a lfo is made with slide(), curve() or lfo(), or read back with fromJSON()",
    );
    expect(Object.isFrozen(rand(1, 2))).toBe(true);
    expect(Object.isFrozen(slide(1, 2))).toBe(true);
    expect(Object.isFrozen(sine(440).ir)).toBe(true);
  });

  it("checks data read with fromJSON as the builders would", () => {
    expect(() => fromJSON(freq({ kind: "rand", min: 1 }))).toThrow("rand max must be a number");
    expect(() => fromJSON(freq({ kind: "rand", min: 5, max: 1 }))).toThrow("rand needs min ≤ max");
    expect(() => fromJSON(freq({ kind: "lfo", rate: "fast", from: 1, to: 2 }))).toThrow(
      "lfo rate must be a finite number",
    );
    expect(isSound(fromJSON(freq({ kind: "vary", base: 440, amount: 0.1 })))).toBe(true);
  });

  it("does not let a wrapper claim the wrong kind, or wrap data written by hand", () => {
    expect(() => new Sound(sine(440).ir)).toThrow(
      "sine(440) never ends: add .pluck(), .env() or .for()",
    );
    expect(() => new Signal(silence(1).ir)).toThrow("it is a Sound, not a Signal");
    expect(() => new Sound({ kind: "silence", seconds: -1 })).toThrow(
      "not from data written by hand",
    );
  });

  it("cannot be changed once built", () => {
    const sound = silence(1);
    expect(Object.isFrozen(sound)).toBe(true);
    expect(Reflect.set(sound, "ir", { kind: "silence", seconds: -1 })).toBe(false);
    expect(render(sound).body).toBe(1);
    expect(Object.isFrozen(sine(440))).toBe(true);
  });

  it("does not take a copy of a sound for a sound", () => {
    expect(isSound(Object.assign({}, silence(1)))).toBe(false);
    expect(isSignal(Object.assign({}, sine(440)))).toBe(false);
    expect(isSound(Object.create(silence(1)))).toBe(false);
    expect(isSound(silence(1).gain(0.5))).toBe(true);
  });

  it("hands out data that cannot change the sound it came from", () => {
    const sound = silence(pick([0.1]));
    const seconds: unknown = Reflect.get(sound.toJSON(), "seconds");
    const options: unknown = Reflect.get(Object(seconds), "options");
    if (Array.isArray(options)) options[0] = 0.2;
    expect(render(sound).body).toBe(0.1);
    expect(Object.isFrozen(pick([1, 2]).options)).toBe(true);
  });
});
