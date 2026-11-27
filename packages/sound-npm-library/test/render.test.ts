import { describe, expect, it } from "vitest";

import { powerSpectrum } from "../src/analyze/spectrum.ts";
import type { Sound } from "../src/index.ts";
import {
  curve,
  fromJSON,
  isSound,
  lfo,
  mix,
  noise,
  pick,
  rand,
  render,
  saw,
  seq,
  silence,
  sine,
  slide,
  square,
  triangle,
  vary,
} from "../src/index.ts";
import { first, peak, risingCrossings, rms, untyped } from "./helpers.ts";

const RATE = 44_100;

const click = (): Sound =>
  mix(
    noise().bandpass(3200, 1.4).pluck(0.035).gain(0.5),
    sine(slide(1900, 1700)).pluck(0.05).gain(0.12),
  ).tune(vary(1, 0.08));

/** Power between the harmonics of `freq`, relative to the power at them, in dB. */
function aliasing(samples: Float32Array, freq: number): number {
  const size = 16_384;
  const power = powerSpectrum(samples, 8000, 8000 + size, size);
  let harmonic = 0;
  let other = 0;
  power.forEach((value, bin) => {
    const hertz = (bin * RATE) / size;
    const nearest = Math.round(hertz / freq) * freq;
    if (nearest > 0 && Math.abs(hertz - nearest) < 40) harmonic += value;
    else if (bin > 0) other += value;
  });
  return 10 * Math.log10(other / harmonic);
}

const loudness = (color: "white" | "pink" | "brown"): number =>
  rms(first(render(noise(color).for(4))), RATE, 4 * RATE);

const level = (sound: Sound): number => rms(first(render(sound)), 4410, 17_640);

/** The largest difference between two channels. */
function difference(a: Float32Array | undefined, b: Float32Array | undefined): number {
  if (!a || !b || a.length !== b.length) return Infinity;
  let most = 0;
  for (let i = 0; i < a.length; i++) most = Math.max(most, Math.abs((a[i] ?? 0) - (b[i] ?? 0)));
  return most;
}

describe("determinism", () => {
  it("renders the same samples for the same seed and different ones for another", () => {
    const sound = click();
    expect(first(render(sound, { seed: 3 }))).toEqual(first(render(sound, { seed: 3 })));
    expect(first(render(sound, { seed: 3 }))).not.toEqual(first(render(sound, { seed: 4 })));
  });

  it("gives one object one roll, and two calls two rolls", () => {
    const one = click();
    const length = first(render(one)).length;
    const same = first(render(seq(one, one)));
    expect(same.subarray(0, length)).toEqual(first(render(one)));
    expect(same.subarray(length, 2 * length)).toEqual(same.subarray(0, length));

    const different = first(render(seq(click(), click())));
    expect(different.subarray(length, 2 * length)).not.toEqual(different.subarray(0, length));
  });

  it("picks one of the numbers it is given, the same one for the same seed", () => {
    const sound = sine(pick([220, 440, 880])).for(0.2);
    const heard = new Set(
      [0, 1, 2, 3, 4, 5, 6, 7].map((seed) =>
        risingCrossings(first(render(sound, { seed })), 0, 8820),
      ),
    );
    expect([...heard].toSorted((a, b) => a - b)).toEqual([44, 88, 176]);
  });

  it("renders the same after a trip through JSON", () => {
    const sound = mix(click(), pick([click(), click()]).at(rand(0.1, 0.2))).reverb(0.2);
    const back = fromJSON(JSON.parse(JSON.stringify(sound)));
    if (!isSound(back)) throw new Error("expected a sound");
    expect(render(back, { seed: 9 }).channels).toEqual(render(sound, { seed: 9 }).channels);
  });
});

describe("duration", () => {
  it("gives shapers their body and no tail", () => {
    expect(render(sine(440).pluck(0.05)).body).toBeCloseTo(0.053);
    expect(render(sine(440).pluck(0.05)).tail).toBe(0);
    expect(render(sine(440).env({ attack: 0.04, hold: 0.2, release: 0.5 })).body).toBeCloseTo(0.74);
    expect(render(noise().for(0.25)).body).toBe(0.25);
    expect(first(render(noise().for(0.25)))).toHaveLength(RATE / 4);
  });

  it("counts an attack under 1 ms as 1 ms", () => {
    expect(render(sine(440).pluck(0.1, 0)).body).toBeCloseTo(0.101);
  });

  it("starts and ends every shaped sound at zero", () => {
    for (const sound of [
      noise().pluck(0.05),
      noise().env({ hold: 0.1 }),
      noise().for(0.02),
      noise().for(0.004),
    ]) {
      const samples = first(render(sound));
      expect(Math.abs(samples[0] ?? 1)).toBe(0);
      expect(Math.abs(samples.at(-1) ?? 1)).toBe(0);
    }
  });

  it("sequences by body and lets tails overlap", () => {
    const ring = sine(440).pluck(0.1).reverb(0.3, { decay: 1 });
    const audio = render(seq(ring, ring));
    expect(audio.body).toBeCloseTo(0.206);
    expect(audio.tail).toBeCloseTo(1);
    expect(render(seq([ring, ring], { gap: 0.5 })).body).toBeCloseTo(0.706);
  });

  it("keeps the one echo of a slapback", () => {
    const audio = render(sine(440).pluck(0.05).delay(0.2, { feedback: 0, mix: 0.5 }));
    expect(audio.tail).toBeCloseTo(0.2);
    const samples = first(audio);
    const echo = rms(samples, Math.round(0.2 * RATE), Math.round(0.25 * RATE));
    const dry = rms(samples, 0, Math.round(0.05 * RATE));
    expect(echo / dry).toBeCloseTo(0.5, 1);
  });

  it("counts delay echoes down to −60 dB", () => {
    expect(render(silence(0.1).delay(0.1, { feedback: 0.5, mix: 1 })).tail).toBeCloseTo(1);
    expect(render(silence(0.1).delay(0.1, { feedback: 0.5, mix: 0.0009 })).tail).toBe(0);
  });

  it("lets a shaper cut the tail that came before it", () => {
    expect(render(sine(440).pluck(0.1).reverb(0.3).for(0.2))).toMatchObject({ body: 0.2, tail: 0 });
  });

  it("places sounds with .at and measures the mix", () => {
    const audio = render(mix(sine(440).pluck(0.1), sine(660).pluck(0.1).at(0.5)));
    expect(audio.body).toBeCloseTo(0.603);
    expect(rms(first(audio), Math.round(0.2 * RATE), Math.round(0.45 * RATE))).toBe(0);
  });
});

describe("moving values", () => {
  it("slides over the body of the sound around it, or over what it is told", () => {
    const whole = first(render(sine(slide(2000, 500)).for(0.4)));
    expect(risingCrossings(whole, 0, 882)).toBeGreaterThan(36);
    expect(risingCrossings(whole, whole.length - 882, whole.length)).toBeLessThan(13);

    const early = first(render(sine(slide(2000, 500, { over: 0.05 })).for(0.4)));
    expect(risingCrossings(early, 4410, 5292)).toBe(10);
  });

  it("follows a curve and holds its ends", () => {
    const samples = first(
      render(
        sine(440)
          .gain(
            curve([
              [0.1, 0],
              [0.2, 1],
            ]),
          )
          .for(0.4),
      ),
    );
    expect(rms(samples, 0, 4410)).toBe(0);
    expect(rms(samples, 8820, 13_230)).toBeCloseTo(Math.SQRT1_2, 2);
  });

  it("swings an lfo between its ends, evenly in pitch for a frequency", () => {
    const tremolo = first(
      render(
        sine(1000)
          .gain(lfo(5, { from: 0, to: 1 }))
          .for(0.4),
      ),
    );
    expect(peak(tremolo.subarray(1764, 2646))).toBeCloseTo(1, 1);
    expect(peak(tremolo.subarray(6174, 7056))).toBeLessThan(0.1);

    const still = first(render(sine(lfo(0, { from: 250, to: 1000 })).for(0.5)));
    expect(risingCrossings(still, 0, still.length)).toBeCloseTo(250, -1);
  });

  it("tunes every frequency beneath it", () => {
    expect(first(render(sine(440).tune(2).for(0.1)))).toEqual(first(render(sine(880).for(0.1))));
    const bright = first(render(noise().lowpass(500).tune(8).for(0.2)));
    const dull = first(render(noise().lowpass(500).for(0.2)));
    expect(rms(bright)).toBeGreaterThan(rms(dull) * 2);
  });
});

describe("sources and effects", () => {
  it("makes oscillators that start at zero, stay in range and hold their pitch", () => {
    for (const source of [sine, triangle, saw, square]) {
      const samples = first(render(source(441).for(0.5)));
      expect(Math.abs(samples[0] ?? 1)).toBe(0);
      expect(peak(samples)).toBeLessThan(1.1);
      expect(peak(samples)).toBeGreaterThan(0.95);
      expect(risingCrossings(samples, 2205, 19_845)).toBe(176);
    }
    expect(first(render(sine(441).for(0.5)))[2225]).toBeCloseTo(1, 3);
  });

  it("band-limits saw, square and triangle: little energy lands between the harmonics", () => {
    for (const [source, ceiling] of [
      [saw, -20],
      [square, -20],
      [triangle, -28],
    ] as const) {
      expect(aliasing(first(render(source(5000).for(1))), 5000)).toBeLessThan(ceiling);
    }
  });

  it("matches the loudness of pink and brown noise to white", () => {
    expect(loudness("pink") / loudness("white")).toBeCloseTo(1, 1);
    expect(loudness("brown") / loudness("white")).toBeCloseTo(1, 1);
  });

  it("filters: lowpass removes highs, highpass lows, bandpass passes its centre at unity", () => {
    expect(level(sine(8000).lowpass(500).for(0.5))).toBeLessThan(0.01);
    expect(level(sine(100).highpass(4000).for(0.5))).toBeLessThan(0.01);
    expect(level(sine(1000).bandpass(1000, 5).for(0.5))).toBeCloseTo(Math.SQRT1_2, 2);
    expect(level(sine(1000).lowpass(8000).for(0.5))).toBeCloseTo(Math.SQRT1_2, 2);
  });

  it("stays stable while a resonant filter is swept every sample", () => {
    const samples = first(render(saw(110).lowpass(slide(200, 12_000), 12).for(0.5)));
    expect(samples.every(Number.isFinite)).toBe(true);
    expect(peak(samples)).toBeLessThan(20);
  });

  it("leaves the sound alone at drive 0 and has no jump just above it", () => {
    const plain = first(render(sine(440).gain(0.5).for(0.1)));
    expect(first(render(sine(440).gain(0.5).drive(0).for(0.1)))).toEqual(
      first(render(sine(440).gain(0.5).for(0.1))),
    );
    const barely = first(render(sine(440).gain(0.5).drive(0.0001).for(0.1)));
    expect(Math.abs(rms(barely) - rms(plain))).toBeLessThan(1e-4);
    expect(peak(first(render(sine(440).drive(1).for(0.1))))).toBeLessThanOrEqual(1);
  });

  it("makes a room as loud wet as dry, that has died away by its decay time", () => {
    const steady = render(noise().for(4).reverb(1));
    const dry = first(render(noise().for(4)));
    expect(rms(first(steady), 2 * RATE, 4 * RATE) / rms(dry, 2 * RATE, 4 * RATE)).toBeCloseTo(1, 1);

    const hit = first(render(noise().for(0.05).reverb(1, { decay: 1 })));
    const start = rms(hit, Math.round(0.05 * RATE), Math.round(0.15 * RATE));
    const end = rms(hit, Math.round(0.9 * RATE), Math.round(1 * RATE));
    expect(20 * Math.log10(end / start)).toBeLessThan(-40);
    expect(20 * Math.log10(end / start)).toBeGreaterThan(-70);
  });
});

describe("channels", () => {
  it("stays mono until something pans or reverberates", () => {
    expect(render(sine(440).for(0.1)).channels).toHaveLength(1);
    expect(render(sine(440).for(0.1).pan(0.3)).channels).toHaveLength(2);
    expect(render(sine(440).for(0.1).reverb(0.2)).channels).toHaveLength(2);
    expect(render(sine(440).for(0.1), { channels: 2 }).channels).toHaveLength(2);
    expect(render(sine(440).for(0.1).pan(-1), { channels: 1 }).channels).toHaveLength(1);
  });

  it("pans with unity at the centre and equal power at the sides", () => {
    const plain = first(render(sine(440).for(0.1)));
    const [centreLeft, centreRight] = render(sine(440).for(0.1).pan(0)).channels;
    expect(centreLeft).toEqual(plain);
    expect(centreRight).toEqual(plain);

    const [left = plain, right = plain] = render(sine(440).for(0.1).pan(-1)).channels;
    expect(rms(left) / rms(plain)).toBeCloseTo(Math.SQRT2, 5);
    expect(peak(right)).toBeLessThan(1e-6);
  });

  it("copies a mono part into both sides of a stereo mix", () => {
    const [left, right] = render(mix(sine(440).for(0.1), sine(660).for(0.1).pan(1))).channels;
    const plain = first(render(sine(440).for(0.1)));
    expect(difference(left, plain)).toBe(0);
    expect(difference(right, plain)).toBeGreaterThan(0.1);
  });
});

describe("render-time checks", () => {
  it("refuses a sound that never ends", () => {
    expect(() => untyped(render)(sine(440))).toThrow(
      "sine(440) never ends: add .pluck(), .env() or .for()",
    );
  });

  it("refuses tails and sounds that are too long, once random values are rolled", () => {
    const long = noise()
      .for(0.1)
      .reverb(0.3, { decay: rand(11, 12) });
    expect(() => render(long)).toThrow(/tail is 1\d(\.\d)? s: shorten the reverb decay/);
    expect(() => render(silence(61))).toThrow("over the 60 s limit");
    expect(() => render(silence(61), { maxSeconds: 90 })).not.toThrow();
  });

  it("clamps an oscillator pushed past the ceiling and says so, but not a filter", () => {
    expect(render(sine(15_000).tune(2).for(0.05)).warnings).toEqual([
      "frequency clamped at 19845 Hz",
    ]);
    expect(render(noise().lowpass(20_000).tune(2).for(0.05)).warnings).toEqual([]);
  });
});

describe("only what will be used is rendered", () => {
  it("does not compute what a shaper above will cut off", () => {
    expect(first(render(silence(1e100).for(0.01)))).toHaveLength(441);
    expect(() => render(noise().for(0.1).reverb(0.3, { decay: 1e6 }).for(0.2))).not.toThrow();
    expect(() => render(mix(sine(440).for(1), silence(0.1).at(1e9)).for(0.5))).not.toThrow();
    expect(() =>
      render(seq(sine(440).for(1), silence(1e9), sine(440).for(1)).for(0.5)),
    ).not.toThrow();
  });

  it("cuts a longer sound without changing its shape up to the cut", () => {
    const whole = first(render(sine(441).pluck(1)));
    const cut = first(render(sine(441).pluck(1).for(0.1)));
    expect(cut).toHaveLength(4410);
    expect(cut[2000]).toBe(whole[2000]);
    expect(Math.abs(cut.at(-1) ?? 1)).toBe(0);
  });

  it("makes a sound of one or two samples silent rather than a click", () => {
    for (const frames of [1, 2]) {
      const samples = first(render(noise().for(frames / 48_000), { sampleRate: 48_000 }));
      expect(samples).toHaveLength(frames);
      expect(peak(samples)).toBe(0);
    }
  });
});

describe("delay", () => {
  it("is exactly as long as its body and tail, however short the delay time", () => {
    const audio = render(silence(0.01).delay(1.5 / 48_000, { mix: 1, feedback: 0.99 }), {
      sampleRate: 48_000,
    });
    expect(first(audio)).toHaveLength(Math.round((audio.body + audio.tail) * 48_000));
    expect(first(audio)).toHaveLength(1512);
  });

  it("places each echo from its own offset, at its own level", () => {
    const hit = sine(441).for(0.01).delay(0.1003, { mix: 0.5, feedback: 0.5 });
    const samples = first(render(hit));
    const dry = peak(samples.subarray(0, 441));
    for (const [echo, gain] of [
      [1, 0.5],
      [2, 0.25],
      [3, 0.125],
    ] as const) {
      const start = Math.round(echo * 0.1003 * RATE);
      expect(peak(samples.subarray(start, start + 441)) / dry).toBeCloseTo(gain, 5);
      expect(Math.abs(samples[start - 1] ?? 1)).toBe(0);
    }
  });

  it("counts every echo towards the tail limit", () => {
    expect(() => render(silence(0.1).delay(0.001, { mix: 1, feedback: 0.9999 }))).toThrow(
      "tail is 69.1 s",
    );
    expect(render(silence(0.1).delay(0.1, { mix: 1, feedback: 0.1 })).tail).toBeCloseTo(0.4);
  });

  it("fades the very end of a tail to zero, after everything applied to it", () => {
    const ringing = square(0).for(0.2).delay(0.05, { feedback: 0, mix: 0.7 }).lowpass(10, 5);
    expect(Math.abs(first(render(ringing)).at(-1) ?? 1)).toBe(0);
  });
});

describe("filter q", () => {
  it("is the gain at the cutoff, however small", () => {
    for (const q of [0.005, 0.05, 2]) {
      const samples = first(render(sine(1000).lowpass(1000, q).for(1)));
      expect(rms(samples, 22_050, 39_690) / Math.SQRT1_2).toBeCloseTo(q, 3);
    }
  });
});

describe("lengths and placement", () => {
  it("makes every sound exactly as long as its body and tail", () => {
    const short = silence(0.015);
    for (const sound of [
      short.delay(0.015, { feedback: 0, mix: 1 }),
      seq(short, short, short),
      mix(short.at(0.0105).at(0.0105), sine(440).pluck(0.0333)).reverb(0.2, { decay: 0.3333 }),
      seq(sine(440).pluck(0.05), sine(660).pluck(0.05).delay(0.0123, { feedback: 0.4 })),
    ]) {
      for (const sampleRate of [44_100, 48_000, 22_050]) {
        const audio = render(sound, { sampleRate });
        expect(first(audio)).toHaveLength(Math.round((audio.body + audio.tail) * sampleRate));
      }
    }
  });

  it("renders a sound the same wherever it is placed, and however deep", () => {
    const part = sine(4000).for(0.01).at(0.005);
    const length = first(render(part)).length;
    const twice = first(render(mix(part, part.at(0.035), silence(0.1))));
    const second = Math.round(0.035 * RATE);
    expect(twice.subarray(0, length)).toEqual(first(render(part)));
    expect(twice.subarray(second, second + length)).toEqual(twice.subarray(0, length));
  });

  it("keeps the channels of a part that is cut off before it starts", () => {
    const cut = render(sine(440).pan(0).for(0.1).at(1).for(0.02));
    expect(cut.channels).toHaveLength(2);
    expect(cut.channels.map((channel) => channel.length)).toEqual([882, 882]);
  });
});

describe("extreme but allowed values", () => {
  it("answers at once for a delay whose feedback is a hair under 1", () => {
    const endless = silence(0.01).delay(0.01, { mix: 1, feedback: 1 - Number.EPSILON });
    expect(() => render(endless)).toThrow(/^tail is \S+ s: shorten/);
  });

  it("renders thousands of echoes a few samples apart as a comb, in one pass", () => {
    const comb = noise().for(2).delay(0.0005, { mix: 0.5, feedback: 0.999 });
    const audio = render(comb);
    expect(first(audio)).toHaveLength(Math.round((audio.body + audio.tail) * RATE));
    expect(first(audio).every(Number.isFinite)).toBe(true);
    expect(rms(first(audio), RATE, 2 * RATE)).toBeGreaterThan(
      rms(first(render(noise().for(2))), RATE, 2 * RATE),
    );
  });

  it("stops a comb where its echoes stop, and matches the echoes summed one by one", () => {
    const dry = first(render(mix(square(0).for(0.02), silence(0.5))));
    const settings = { mix: 0.5, feedback: 0.999 };
    const samples = first(render(mix(square(0).for(0.02), silence(0.5)).delay(1 / RATE, settings)));
    // 6212 echoes a sample apart are loud enough to keep; the pulse is 882 samples long.
    for (const frame of [500, 3000, 7000, 7093]) {
      let expected = dry[frame] ?? 0;
      for (let echo = 1; echo <= 6212 && echo <= frame; echo++) {
        expected += settings.mix * settings.feedback ** (echo - 1) * (dry[frame - echo] ?? 0);
      }
      expect(samples[frame]).toBeCloseTo(expected, 4);
    }
    expect(Math.abs(samples[3000] ?? 0)).toBeGreaterThan(1);
    expect(Math.abs(samples[7100] ?? 1)).toBeLessThan(1e-6);
  });

  it("returns at once when there is nothing to echo", () => {
    const nothing = silence(0).delay(1e-16, { mix: 1, feedback: 1 - Number.EPSILON });
    expect(peak(first(render(nothing)))).toBe(0);
  });

  it("stays finite with the smallest q there is", () => {
    const samples = first(render(sine(1000).bandpass(1000, Number.MIN_VALUE).for(0.01)));
    expect(samples.every(Number.isFinite)).toBe(true);
  });

  it("never picks an option whose weight is 0, however large the others", () => {
    const sound = sine(pick([220, 440, 880], { weights: [1e308, 1e308, 0] })).for(0.2);
    const heard = new Set(
      Array.from({ length: 32 }, (_, seed) =>
        risingCrossings(first(render(sound, { seed })), 0, 8820),
      ),
    );
    expect([...heard].toSorted((a, b) => a - b)).toEqual([44, 88]);
  });
});
