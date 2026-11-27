/**
 * The kit: instruments and effects built only from the primitives. Use them as they are, or
 * read them as examples: your own are written the same way, as functions returning a `Sound`.
 *
 * Every one is levelled to peak at or under −6 dBFS with its default options, so sums stay
 * predictable. For the tonal ones and for `explosion` that is a hard ceiling. `click`,
 * `thud` and `whoosh` are made of noise, which has no hard ceiling: theirs is measured, over
 * some hundred thousand seeds at sample rates from 8 to 96 kHz, with a decibel to spare.
 * None has reverb: add `.reverb()` once, outermost, to whatever you build from them.
 */

import type { Freq } from "./ir.ts";
import type { Sound } from "./sound.ts";
import { mix, noise, saw, seq, sine, square, triangle } from "./sound.ts";
import { cents, curve, rand, slide, vary } from "./values.ts";

export interface BellOptions {
  /** Seconds the lowest partial rings. Default 0.5. */
  readonly decay?: number;
  /** Frequencies of the partials, as multiples of `freq`. The default is a small bell. */
  readonly ratios?: readonly number[];
}

/** A struck bell or piece of metal: inharmonic partials, the higher ones dying sooner. */
export function bell(freq: Freq, options: BellOptions = {}): Sound {
  const { decay = 0.5, ratios = [1, 2.01, 2.76, 4.07, 5.43] } = options;
  if (ratios.length === 0) throw new RangeError("bell needs at least one ratio");
  const gains = ratios.map((_, index) => 1 / (1 + index * 1.3));
  const scale = 0.5 / gains.reduce((sum, gain) => sum + gain, 0);
  return mix(
    ...ratios.map((ratio, index) =>
      sine(freq)
        .tune(ratio)
        .pluck(decay / (1 + index * 0.7), 0.002)
        .gain((gains[index] ?? 0) * scale),
    ),
  );
}

export interface BrassOptions {
  /** Seconds the note is held at full strength before it fades. Default 0.2. */
  readonly hold?: number;
  /** Seconds it takes to fade. Default 0.5. */
  readonly release?: number;
  /** How bright the note opens up, as a multiple of its pitch. Default 6. */
  readonly bright?: number;
}

/** A soft brass note: detuned saws through a filter that opens as the note speaks. `freq` is in Hz. */
export function brass(freq: number, options: BrassOptions = {}): Sound {
  const { hold = 0.2, release = 0.5, bright = 6 } = options;
  const attack = 0.04;
  // The filter opens fast, then has closed again by `settle`; `open` always comes before it.
  const settle = attack + hold + release / 2;
  const open = Math.min(0.06, settle / 2);
  return mix(saw(freq).tune(cents(-8)), saw(freq), saw(freq).tune(cents(7)))
    .lowpass(
      curve([
        [0, freq * 1.2],
        [open, freq * bright],
        [settle, freq * 2.5],
      ]),
      1.26,
    )
    .env({ attack, hold, release })
    .gain(0.12);
}

/** A hard, bright click: a button, a switch, one stone set down on another. */
export function click(): Sound {
  return mix(
    noise().bandpass(3200, 1.4).pluck(0.035).gain(0.5),
    sine(slide(1900, 1700)).pluck(0.05).gain(0.12),
    sine(420).pluck(0.06).gain(0.1),
  )
    .tune(vary(1, 0.08))
    .gain(0.62);
}

/** A soft, low knock: something set down on wood or felt. */
export function thud(): Sound {
  return mix(
    noise().lowpass(900, 1.1).pluck(0.07).gain(0.5),
    sine(slide(190, 120)).pluck(0.09).gain(0.3),
    noise().bandpass(2200, 2).pluck(0.02).gain(0.08),
  )
    .tune(vary(1, 0.08))
    .gain(0.5);
}

export interface WhooshOptions {
  /** How long it lasts. Default 0.35. */
  readonly seconds?: number;
  /** Rising (something leaving, speeding up) or falling. Default rising. */
  readonly rising?: boolean;
}

/** Air moving: a swish, a swipe, a card flicked, something flying past. */
export function whoosh(options: WhooshOptions = {}): Sound {
  const { seconds = 0.35, rising = true } = options;
  const sweep = rising ? slide(500, 5000) : slide(5000, 500);
  return noise("pink")
    .bandpass(sweep, 1.2)
    .env({ attack: seconds * 0.6, release: seconds * 0.4 })
    .gain(0.45);
}

export interface ChimeOptions {
  /** Seconds between one note and the next. Default 0.07. */
  readonly every?: number;
  /** Seconds each note rings. Default 0.6. */
  readonly decay?: number;
}

/** Bell notes one after the other: a sparkle, a notification, something magical. */
export function chime(
  notes: readonly Freq[] = ["C6", "E6", "G6"],
  options: ChimeOptions = {},
): Sound {
  const { every = 0.07, decay = 0.6 } = options;
  if (notes.length === 0) throw new RangeError("chime needs at least one note");
  return mix(...notes.map((note, index) => bell(note, { decay }).at(index * every))).gain(0.6);
}

/** A coin picked up: the two bright rising notes of an old arcade. */
export function coin(): Sound {
  return seq(square("B5").for(0.07), square("E6").pluck(0.35)).lowpass(6000).gain(0.3);
}

/** Not allowed: a muted, low double knock. */
export function denied(): Sound {
  return mix(
    triangle(slide(210, 180)).pluck(0.08).gain(0.5),
    triangle(slide(160, 140)).pluck(0.1).gain(0.5).at(0.09),
  ).gain(0.7);
}

/** It worked: two bell notes rising, with a soft tone under the second. */
export function success(): Sound {
  return mix(
    bell("G5", { decay: 0.5 }),
    bell("C6", { decay: 0.8 }).at(0.12),
    triangle("C5").env({ attack: 0.02, hold: 0.1, release: 0.4 }).gain(0.15).at(0.12),
  ).gain(0.8);
}

export interface ExplosionOptions {
  /** How long the rumble lasts. Default 1.2. */
  readonly seconds?: number;
}

/** A blast: a crack, a falling boom, and a rumble that dies away. */
export function explosion(options: ExplosionOptions = {}): Sound {
  const { seconds = 1.2 } = options;
  return mix(
    noise().highpass(1500).pluck(0.08).gain(0.4),
    sine(slide(140, 35))
      .pluck(seconds * 0.5)
      .gain(0.9),
    noise("brown").lowpass(slide(2500, 150), 0.9).pluck(seconds, 0.005).gain(rand(0.5, 0.6)),
  )
    .drive(0.25)
    .gain(0.45);
}
