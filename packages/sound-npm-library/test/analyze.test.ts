import { describe as suite, expect, it } from "vitest";

import { analyze, db, describe, mix, noise, render, saw, silence, sine } from "../src/index.ts";

suite("analyze", () => {
  it("measures length, level and pitch of a plain tone", () => {
    const report = analyze(sine("A4").gain(0.5).for(0.5));
    expect(report).toMatchObject({ body: 0.5, tail: 0, channels: 1, sampleRate: 44_100, seed: 0 });
    expect(report.peakDb).toBeCloseTo(-6, 0);
    expect(report.rmsDb).toBeCloseTo(-9.1, 0);
    expect(report.pitchHz).toBeCloseTo(440, 0);
    expect(report.centroidHz).toBeCloseTo(440, -1);
    expect(report.clippedSamples).toBe(0);
    expect(report.warnings).toEqual([]);
    expect(report.slices).toHaveLength(8);
    expect(report.slices[3]?.pitchHz).toBeCloseTo(440, 0);
  });

  it("finds the band a sound lives in and that noise has no pitch", () => {
    const low = analyze(sine(100).for(0.5)).bands;
    expect(low.low).toBeGreaterThan(low.mid + 20);
    const hiss = analyze(noise().highpass(8000).for(0.5));
    expect(hiss.bands.air).toBeGreaterThan(hiss.bands.mid + 20);
    expect(hiss.pitchHz).toBeNull();
    expect(hiss.centroidHz).toBeGreaterThan(8000);
  });

  it("hears a sound get darker and lower", () => {
    const bright = analyze(saw(440).for(0.3));
    const dark = analyze(saw(220).lowpass(600).for(0.3));
    expect(dark.centroidHz ?? 0).toBeLessThan(bright.centroidHz ?? 0);
    expect(dark.pitchHz).toBeCloseTo(220, 0);
  });

  it("reports each thing that starts, and only those", () => {
    const hits = mix(noise().pluck(0.05), noise().pluck(0.05).at(0.3), noise().pluck(0.05).at(0.6));
    expect(analyze(hits).onsets).toEqual([0, 0.3, 0.6]);
    expect(analyze(sine(440).pluck(0.6)).onsets).toEqual([0]);
    expect(analyze(sine(440).pluck(0.6).reverb(0.3)).onsets).toEqual([0]);
  });

  it("tells clipping from low headroom", () => {
    const loud = analyze(sine(440).gain(2).for(0.2));
    expect(loud.clippedSamples).toBeGreaterThan(0);
    expect(loud.warnings[0]).toMatch(
      /^clips: \d+ samples are outside ±1 \(peak \+6 dBFS\): lower the gain by 7 dB or more$/,
    );

    const close = analyze(sine(440).gain(0.95).for(0.2));
    expect(close.clippedSamples).toBe(0);
    expect(close.warnings).toEqual(["low headroom: peak is -0.4 dBFS; leave about 1 dB"]);
  });

  it("judges headroom on the peak itself, not on its rounded figure", () => {
    const close = analyze(sine(1000).for(0.1).gain(db(-0.98)), { sampleRate: 48_000 });
    expect(close.peakDb).toBe(-1);
    expect(close.warnings).toEqual(["low headroom: peak is -1 dBFS; leave about 1 dB"]);
    expect(analyze(sine(1000).for(0.1).gain(db(-1.5)), { sampleRate: 48_000 }).warnings).toEqual(
      [],
    );
  });

  it("warns about what would not be heard, would click, or was clamped", () => {
    expect(analyze(sine(440).gain(0.0005).for(0.2)).warnings[0]).toContain(
      "nothing above -60 dBFS",
    );
    expect(analyze(silence(0.1)).peakDb).toBe(-120);
    expect(analyze(sine(18_000).gain(0.5).for(0.3)).warnings[0]).toContain(
      "below 40 Hz or above 16 kHz",
    );
    expect(analyze(sine(15_000).tune(2).for(0.05)).warnings).toContain(
      "frequency clamped at 19845 Hz",
    );

    const cut = render(sine(441).for(0.5));
    const abrupt = { ...cut, channels: cut.channels.map((channel) => channel.subarray(0, 2225)) };
    expect(analyze(abrupt).warnings.join("\n")).toContain("ends at 1, not at zero: it will click");
  });

  it("takes render options and reports the seed", () => {
    expect(analyze(sine(440).for(0.1), { seed: 7, sampleRate: 22_050 })).toMatchObject({
      seed: 7,
      sampleRate: 22_050,
    });
  });
});

suite("analyze, on the hard cases", () => {
  it("hears two channels that would cancel if they were summed", () => {
    const left = render(sine(440).gain(0.3).for(0.5));
    const opposite = left.channels.map((channel) => channel.map((sample) => -sample));
    const report = analyze({ ...left, channels: [...left.channels, ...opposite] });
    expect(report.channels).toBe(2);
    expect(report.rmsDb).toBeCloseTo(-13.5, 0);
    expect(report.bands.mid).toBeCloseTo(report.rmsDb, 0);
    expect(report.pitchHz).toBeCloseTo(440, 0);
    expect(report.onsets).toEqual([0]);
    expect(report.slices[3]?.levelDb).toBeGreaterThan(-20);
  });

  it("reports a high pitch as itself, or as none, never as a note below it", () => {
    expect(analyze(sine(5000).gain(0.5).for(0.3)).pitchHz).toBeCloseTo(5000, -2);
    expect(analyze(sine(10_000).gain(0.5).for(0.3)).pitchHz).toBeNull();
  });

  it("finds a low pitch at any sample rate", () => {
    for (const sampleRate of [22_050, 48_000, 96_000]) {
      expect(analyze(sine(82.41).gain(0.5).for(1), { sampleRate }).pitchHz).toBeCloseTo(82.4, 0);
    }
  });
});

suite("the text report", () => {
  it("prints the report as text", () => {
    const text = describe(sine("A4").gain(0.5).for(0.5));
    expect(text).toContain("length   0.500 s (body 0.500 s, tail 0.000 s), mono, 44100 Hz, seed 0");
    expect(text).toContain("level    peak -6.0 dBFS, rms -9.1 dBFS");
    expect(text).toContain("pitch 440 Hz");
    expect(text).toMatch(/0\.250 s {2}-9\.0 dB {2}440 Hz {2}440 Hz {2}#{17}$/m);
    expect(text).not.toContain("warnings");
  });

  it("lists warnings and what changed from another sound", () => {
    const before = saw(440).gain(0.5).for(0.4);
    const after = saw(440).lowpass(900).gain(1.5).for(0.2);
    const text = describe(after, { compare: before });
    expect(text).toContain("warnings\n  - clips:");
    expect(text).toContain("compared with the other\n  length   -0.200 s (shorter)");
    expect(text).toMatch(/centre {3}-\d+ Hz \(darker\)/);
    expect(text).toMatch(/pitch {4}the same/);
  });
});
