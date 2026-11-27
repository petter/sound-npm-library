/**
 * The match around the board: whose turn it is, what the other player is doing, and how it
 * ends.
 */

import type { GroupMeta } from "@sound-npm-library/playground";
import type { Sound } from "sound-npm-library";
import { hz, mix, noise, slide, triangle, vary } from "sound-npm-library";

import { horn, ring, room, thump } from "./shared.ts";

export const meta: GroupMeta = {
  title: "Backgammon/Match",
  sounds: {
    coinHeads: { use: "The opening coin toss lands heads.", tags: ["coin"] },
    coinTails: { use: "The opening coin toss lands tails, after a longer flight.", tags: ["coin"] },
    turnEnded: { use: "The player passes the turn.", tags: ["turn", "ui"] },
    yourTurn: { use: "The turn comes back to the player.", tags: ["turn", "ui"] },
    denied: { use: "A move the rules do not allow.", tags: ["ui"] },
    chatReceived: { use: "The opponent sends a chat line.", tags: ["ui"] },
    matchStarted: { use: "The opponent has joined and the match begins.", tags: ["music"] },
    rematchOffered: { use: "The opponent asks for another game.", tags: ["ui"] },
    victory: { use: "The match is won. The crest strikes 0.8 s in.", tags: ["music", "impact"] },
    defeat: { use: "The match is lost. The crest strikes 0.8 s in.", tags: ["music", "impact"] },
  },
};

const coin = (heads: boolean, flight = 0.32): Sound => {
  const pings = Math.max(3, Math.round(flight / 0.08));
  return room(
    mix(
      ring(vary(2600, 0.03), 0.05, 0.18, [1, 1.52]),
      ...Array.from({ length: pings - 1 }, (_, index) => {
        const i = index + 1;
        const fade = 1 - i / pings;
        return ring(vary(2400, 0.05), 0.022 * fade + 0.006, 0.1, [1, 1.52]).at(
          (i / pings) * flight * 0.8,
        );
      }),
      ring(heads ? 2093 : 1397, 0.07, 0.6, [1, 1.47, 2.31]).at(flight),
    ),
    0.8,
  );
};

/** A coin flicked up, a shimmer as it spins, and a high ring as it lands heads. */
export const coinHeads: Sound = coin(true);

/** The same coin with a longer flight, landing tails: the ring is lower. */
export const coinTails: Sound = coin(false, 0.5);

/** The turn passes on: a wooden tock. */
export const turnEnded: Sound = room(
  mix(
    triangle(slide(720, 640)).pluck(0.07).gain(0.12),
    noise().bandpass(1500, 3).pluck(0.03, 0.001).gain(0.08),
  ),
  0.5,
);

/** It is now your turn: two gentle bell notes rising. */
export const yourTurn: Sound = room(mix(ring("G5", 0.07, 0.7), ring("C6", 0.07, 0.9).at(0.13)), 1);

/** Something the rules will not allow: a muted, low double knock. */
export const denied: Sound = room(
  mix(
    triangle(slide(210, 180)).pluck(0.08).gain(0.14),
    triangle(slide(160, 140)).pluck(0.1).gain(0.14).at(0.09),
  ),
  0.3,
);

/** A chat line from the opponent: two soft, high bell taps. */
export const chatReceived: Sound = room(
  mix(ring("E6", 0.035, 0.35), ring("G6", 0.03, 0.4).at(0.09)),
  0.6,
);

/** The opponent has sat down and the match begins: a drum, a bell and a rising call. */
export const matchStarted: Sound = mix(
  thump(0.6),
  room(
    mix(
      ring("C5", 0.1, 1.4),
      ring("G5", 0.08, 1.4).at(0.18),
      horn(hz("C4"), 0.06, 0.12, 0.3).at(0.05),
      horn(hz("G4"), 0.06, 0.12, 0.3).at(0.2),
      horn(hz("C5"), 0.07, 0.35, 0.8).at(0.35),
      horn(hz("E4"), 0.04, 0.35, 0.8).at(0.35),
    ),
    1.2,
  ).at(0.05),
);

/** The other player wants a rematch: a friendly two-note call. */
export const rematchOffered: Sound = room(
  mix(ring("E5", 0.06, 0.7), ring("G5", 0.06, 0.9).at(0.12)),
  1,
);

const fanfare = (): Sound =>
  mix(
    // The strike: a full major chord, then a bright run up, then the chord again, held.
    ...(["C4", "E4", "G4", "C5"] as const).map((note) => horn(hz(note), 0.07, 0.18, 0.4)),
    ring("C6", 0.08, 1.4).at(0.02),
    ...(["G4", "C5", "E5"] as const).map((note, i) =>
      horn(hz(note), 0.07, 0.09, 0.15).at(0.42 + i * 0.13),
    ),
    ...(["C4", "G4", "C5", "E5", "G5"] as const).map((note) =>
      horn(hz(note), 0.06, 0.9, 1.4, 7).at(0.82),
    ),
    ...(["C6", "E6", "G6", "C7"] as const).map((note, i) =>
      ring(note, 0.04, 0.9).at(0.85 + i * 0.08),
    ),
  );

const lament = (): Sound => {
  const line = ["G4", "Eb4", "C4", "G3"] as const;
  return mix(
    // The crack of the emblem, then a minor line sinking away.
    noise().highpass(1200, 1.12).pluck(0.12, 0.001).gain(0.35),
    noise().bandpass(3500, 2).pluck(0.05, 0.001).gain(0.15).at(0.08),
    ...line.map((note, i) => {
      const last = i === line.length - 1;
      return horn(hz(note), 0.07, last ? 0.8 : 0.22, last ? 1.4 : 0.25, 3).at(0.3 + i * 0.32);
    }),
    horn(hz("Ab3") / 2, 0.06, 1.6, 1.4, 2).at(0.3),
  );
};

/**
 * The game is won or lost. A swell builds to `impact` seconds in, when the result crest
 * strikes down, and then a fanfare (victory) or a falling lament (defeat).
 */
const result = (victory: boolean, impact: number): Sound =>
  mix(
    room(noise().bandpass(slide(300, 3500), 1.2).pluck(0.08, 0.7).gain(0.12), 0.8).at(
      Math.max(0, impact - 0.75),
    ),
    thump(1.6).at(impact),
    room(victory ? fanfare() : lament(), 1.4).at(impact),
  );

/** The match is won: a swell, the crest striking down, and a fanfare. */
export const victory: Sound = result(true, 0.8);

/** The match is lost: the same swell and strike, and a minor line sinking away. */
export const defeat: Sound = result(false, 0.8);
