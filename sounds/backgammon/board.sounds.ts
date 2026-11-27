/**
 * The checkers and the board: every sound a move can make, from picking a checker up to
 * slamming the table.
 */

import type { GroupMeta } from "@sound-npm-library/playground";
import type { Sound } from "sound-npm-library";
import { hz, mix, noise, pick, rand, sine, slide, triangle, vary } from "sound-npm-library";

import { felt, horn, ring, room, stone, thump } from "./shared.ts";

export const meta: GroupMeta = {
  title: "Backgammon/Board",
  sounds: {
    select: { use: "The player picks a checker up.", tags: ["checker", "ui"] },
    checkerLands: { use: "A move ends on an empty point or a single checker.", tags: ["checker"] },
    checkerLandsStacked: { use: "A move ends on a stack.", tags: ["checker"] },
    bearOff: { use: "A checker leaves the board for the tray.", tags: ["checker", "reward"] },
    hit: { use: "A blot is hit and sent to the bar.", tags: ["checker", "impact"] },
    boardThump: { use: "The board is slammed: a big moment, a win.", tags: ["impact"] },
    clatter: { use: "Follows the thump: the checkers jump and fall back.", tags: ["impact"] },
  },
};

/** A checker picked up to move: a quick, airy lift. */
export const select: Sound = room(
  mix(
    sine(slide(vary(880, 0.03), 1320))
      .pluck(0.07)
      .gain(0.07),
    noise().bandpass(2600, 3).pluck(0.03).gain(0.05),
  ),
  0.3,
);

const lands = (stacked: boolean): Sound => room(stacked ? stone() : felt(), stacked ? 0.6 : 0.5);

/** A checker landing after a move, on felt-lined wood. */
export const checkerLands: Sound = lands(false);

/** A checker landing on another checker: stone on stone. */
export const checkerLandsStacked: Sound = lands(true);

/** A checker borne off into the tray: a hollow wooden clunk, and a little reward. */
export const bearOff: Sound = room(
  mix(
    felt(0.7),
    triangle(vary(330, 0.03)).pluck(0.16).gain(0.18),
    triangle(vary(495, 0.03)).pluck(0.12).gain(0.1),
    ring(vary(hz("G5"), 0.01), 0.05, 0.4).at(0.04),
  ),
  0.8,
);

const strike = (barDelay: number): Sound =>
  room(
    mix(
      stone(1.4),
      sine(slide(140, 55)).pluck(0.22).gain(0.5),
      noise().highpass(1800, 1.08).pluck(0.08).gain(0.22),
      // A low, wry two-note sting: someone just lost ground.
      horn(hz("G3"), 0.06, 0.06, 0.18, 4).at(0.06),
      horn(hz("C3") * 1.06, 0.07, 0.1, 0.3).at(0.16),
      stone(0.8).at(barDelay),
    ),
    0.8,
  );

/** A blot hit: the attacker cracks down, and the victim lands on the bar a moment later. */
export const hit: Sound = strike(0.4);

/** The board slammed: a deep thump that rings in the table. */
export const boardThump: Sound = thump(1.2);

const thrown = (strength: number): Sound => {
  const count = Math.round(10 + 6 * strength);
  const loud = Math.min(strength, 1.4);
  return room(
    mix(
      ...Array.from({ length: count }, (_, i) =>
        pick([stone(), felt()], { weights: [3, 2] })
          .gain(rand(0.25 * loud, 0.7 * loud))
          .at(rand(0.17, 0.17 + 0.45 * (i / count + 0.4))),
      ),
    ),
    0.55,
  );
};

/** Every checker thrown up and clattering back down. */
export const clatter: Sound = thrown(1);
