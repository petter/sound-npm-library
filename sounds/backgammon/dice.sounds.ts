/** The dice: leaving the hand, knocking about the board, and coming to rest. */

import type { GroupMeta } from "@sound-npm-library/playground";
import type { Sound } from "sound-npm-library";
import { mix, noise, sine, slide, vary } from "sound-npm-library";

import { room } from "./shared.ts";

export const meta: GroupMeta = {
  title: "Backgammon/Dice",
  sounds: {
    diceThrown: { use: "The roll starts: the dice leave the hand.", tags: ["dice"] },
    dieKnock: { use: "Each bounce of a die, from the physics.", tags: ["dice", "impact"] },
    dieKnockSoft: { use: "The last, slow bounces before a die stops.", tags: ["dice", "impact"] },
    diceSettled: { use: "The roll is read and shown at the top.", tags: ["dice", "ui"] },
  },
};

/** The dice leave the hand: a short rattle and a swish. */
export const diceThrown: Sound = room(
  mix(
    ...Array.from({ length: 4 }, (_, i) =>
      noise()
        .bandpass(vary(2600, 0.2), 3)
        .pluck(0.015, 0.001)
        .gain(0.1)
        .at(vary(i * 0.035, 0.3)),
    ),
    noise().bandpass(slide(600, 2400), 0.9).pluck(0.12, 0.05).gain(0.08),
  ),
  0.3,
);

const knock = (speed: number): Sound => {
  const loud = Math.min(1, speed / 11) ** 0.8;
  return room(
    mix(
      noise().bandpass(2400, 1.6).pluck(0.025, 0.001).gain(0.55),
      sine(1500).pluck(0.035).gain(0.1),
      sine(slide(260, 180)).pluck(0.05).gain(0.22),
    )
      .tune(vary(1, 0.12))
      .gain(loud),
    0.5,
  );
};

/** A die striking the board, a rim, a checker or the other die, at speed. */
export const dieKnock: Sound = knock(8);

/** The same die nearly at rest: the knock is quieter the slower it goes. */
export const dieKnockSoft: Sound = knock(2);

/** The thrown dice tuck into the dice shown at the top: a soft pop. */
export const diceSettled: Sound = room(
  mix(
    sine(slide(600, 980)).pluck(0.08).gain(0.08),
    sine(slide(1200, 1960)).pluck(0.06).gain(0.03).at(0.05),
  ),
  0.4,
);
