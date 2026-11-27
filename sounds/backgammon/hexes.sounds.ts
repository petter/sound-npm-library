/** Hexes, wards and shields: the magic of the game, cold when it lands and bright when it lifts. */

import type { GroupMeta } from "@sound-npm-library/playground";
import type { Sound } from "sound-npm-library";
import { cents, hz, mix, noise, sine, slide, triangle } from "sound-npm-library";

import { horn, ring, room } from "./shared.ts";

export const meta: GroupMeta = {
  title: "Backgammon/Hexes",
  sounds: {
    hexCast: { use: "A hex is placed on a player.", tags: ["magic"] },
    hexStruck: { use: "A hex takes effect.", tags: ["magic", "impact"] },
    hexWarded: { use: "A ward blocks a hex.", tags: ["magic", "reward"] },
    hexLifted: { use: "Every hex on a player is removed.", tags: ["magic", "reward"] },
    shield: { use: "A shield goes up around a checker.", tags: ["magic"] },
  },
};

/** A hex settles on someone: two cold voices sliding down out of tune with each other. */
export const hexCast: Sound = room(
  mix(
    triangle(slide(740, 370)).pluck(0.8, 0.08).gain(0.08),
    sine(slide(1046, 523)).tune(cents(30)).pluck(0.8, 0.08).gain(0.05),
    noise().bandpass(slide(3000, 600), 6).pluck(0.7, 0.1).gain(0.05),
  ),
  1.6,
);

/** A hex bites: a dark, dissonant sting. */
export const hexStruck: Sound = room(
  mix(
    horn(110, 0.1, 0.25, 0.5, 3),
    horn(155.6, 0.08, 0.25, 0.5, 3),
    sine(slide(90, 50)).pluck(0.4).gain(0.3),
  ),
  1.2,
);

/** A ward turns a hex away: a bright shimmer. */
export const hexWarded: Sound = room(
  mix(
    ring("C6", 0.07, 1),
    ring("G6", 0.05, 0.9).at(0.07),
    noise().highpass(6000, 1.12).pluck(0.4, 0.05).gain(0.04),
  ),
  1.4,
);

/** Hexes lifted: a light rising sparkle. */
export const hexLifted: Sound = room(
  mix(...(["C6", "E6", "G6"] as const).map((note, i) => ring(note, 0.045, 0.5).at(i * 0.06))),
  1.2,
);

/** A shield raised: a soft metallic swell. */
export const shield: Sound = room(
  mix(
    triangle("G4").pluck(0.7, 0.12).gain(0.07),
    sine(hz("G5") * 1.003)
      .pluck(0.7, 0.15)
      .gain(0.04),
    ring("C6", 0.04, 0.8, [1, 2.76, 5.4]).at(0.12),
  ),
  1.2,
);
