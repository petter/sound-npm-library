/**
 * What the backgammon sounds share: the room they sit in, the two checkers, and the kit's
 * bell and brass at the levels the game uses.
 *
 * Ported from the imperative Web Audio code of backgammon-roguelike. The original sent each
 * voice to a shared room; here each sound has one reverb, outermost.
 */

import type { Freq, Sound } from "sound-npm-library";
import { bell, brass, mix, noise, sine, slide, vary } from "sound-npm-library";

/** The room the game's sounds sit in; `amount` is how much of the sound is sent there. */
export const room = (sound: Sound, amount: number): Sound =>
  sound.reverb(0.18 * amount, { decay: 1.1, damp: 0.6 });

/** The kit bell at the level the game used: `gain` is the level of its lowest partial. */
export function ring(freq: Freq, gain: number, decay: number, ratios?: readonly number[]): Sound {
  const partials = ratios ?? [1, 2.01, 2.76, 4.07, 5.43];
  const total = partials.reduce((sum, _, index) => sum + 1 / (1 + index * 1.3), 0);
  return bell(freq, { decay, ratios: partials }).gain(gain * total * 2);
}

/** The kit brass at the level the game used. */
export function horn(freq: number, gain: number, hold: number, release = 0.5, bright = 6): Sound {
  return brass(freq, { hold, release, bright }).gain(gain / 0.12);
}

/** A stone checker set down on another: a hard, bright click. */
export const stone = (loud = 1): Sound =>
  mix(
    noise().bandpass(3200, 1.4).pluck(0.035).gain(0.5),
    sine(slide(1900, 1700)).pluck(0.05).gain(0.12),
    sine(420).pluck(0.06).gain(0.1),
  )
    .tune(vary(1, 0.08))
    .gain(loud);

/** A checker set down on felt-lined wood: a soft, low knock. */
export const felt = (loud = 1): Sound =>
  mix(
    noise().lowpass(900, 1.1).pluck(0.07).gain(0.55),
    sine(slide(190, 120)).pluck(0.09).gain(0.32),
    noise().bandpass(2200, 2).pluck(0.02).gain(0.08),
  )
    .tune(vary(1, 0.08))
    .gain(loud);

/** The board slammed: a deep thump that rings in the table. */
export const thump = (strength = 1): Sound => {
  const s = Math.min(strength, 2);
  return room(
    mix(
      sine(slide(75, 38))
        .pluck(0.35 + 0.2 * s)
        .gain(0.45 * s),
      noise()
        .lowpass(260, 1.12)
        .pluck(0.25 + 0.15 * s)
        .gain(0.5 * s),
      noise()
        .bandpass(900, 1.2)
        .pluck(0.06)
        .gain(0.12 * s),
    ),
    1,
  );
};
