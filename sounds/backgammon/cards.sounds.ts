/** The cards and the traps: paper on a table, and what waits face down. */

import type { GroupMeta } from "@sound-npm-library/playground";
import type { Sound } from "sound-npm-library";
import { mix, noise, sine, slide, square, vary } from "sound-npm-library";

import { ring, room } from "./shared.ts";

export const meta: GroupMeta = {
  title: "Backgammon/Cards",
  sounds: {
    cardFlick: { use: "A card leaves the offer or the hand.", tags: ["card"] },
    cardsDealt: { use: "The offer is dealt: three cards in a row.", tags: ["card"] },
    cardPlayed: { use: "A card is played face up.", tags: ["card", "reward"] },
    trapSet: { use: "A trap card is laid face down.", tags: ["card", "trap"] },
    trapSprung: { use: "The opponent walks into a trap.", tags: ["trap", "impact"] },
  },
};

/** A card flicked from the offer or the hand: a quick paper swish. */
export const cardFlick: Sound = room(
  mix(
    noise().bandpass(slide(1500, 5200), 1.3).pluck(0.09, 0.02).gain(0.3),
    noise().lowpass(1400, 1.12).pluck(0.04, 0.001).gain(0.18).at(0.1),
  ),
  0.4,
);

const dealt = (count: number): Sound =>
  room(
    mix(
      ...Array.from({ length: count }, (_, i) =>
        noise()
          .bandpass(slide(vary(2200, 0.1), 4800), 1.5)
          .pluck(0.05, 0.015)
          .gain(0.2)
          .at(i * 0.08),
      ),
    ),
    0.3,
  );

/** Cards dealt into the offer, one quick swish each. */
export const cardsDealt: Sound = dealt(3);

/** A card slapped down face up. */
export const cardPlayed: Sound = mix(
  cardFlick,
  room(mix(ring("E5", 0.05, 0.5), ring("C6", 0.03, 0.5).at(0.06)), 0.8).at(0.1),
);

/** A trap laid face down: a card set down with a dull click. */
export const trapSet: Sound = room(
  mix(
    noise().bandpass(slide(2200, 900), 1).pluck(0.08, 0.02).gain(0.15),
    sine(160).pluck(0.08).gain(0.15).at(0.08),
    noise().bandpass(1800, 4).pluck(0.02, 0.001).gain(0.12).at(0.1),
  ),
  0.4,
);

/** A trap springs: a metal snap that rings. */
export const trapSprung: Sound = room(
  mix(
    noise().highpass(3000, 1.12).pluck(0.03, 0.001).gain(0.45),
    square(slide(150, 70)).pluck(0.12).gain(0.35),
    ring(610, 0.1, 0.7, [1, 2.43, 3.71, 5.12]).at(0.01),
  ),
  1,
);
