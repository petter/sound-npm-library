/**
 * Every sound of backgammon-roguelike, ported from its imperative Web Audio code to the
 * language. One recipe per game moment. These are fixtures: the tests compile and render
 * each of them.
 *
 * Port notes: the original sent each voice to a shared room; here each sound has one
 * reverb, outermost. Web Audio's lowpass and highpass Q is in dB, so those became
 * 10^(dB / 20).
 */

import type { Freq, Sound } from "../../src/index.ts";
import {
  bell,
  brass,
  cents,
  hz,
  mix,
  noise,
  pick,
  rand,
  sine,
  slide,
  square,
  triangle,
  vary,
} from "../../src/index.ts";

/** The room the game's sounds sit in; `amount` is how much of the sound is sent there. */
const room = (sound: Sound, amount: number): Sound =>
  sound.reverb(0.18 * amount, { decay: 1.1, damp: 0.6 });

/** The kit bell at the level the game used: `gain` is the level of its lowest partial. */
function ring(freq: Freq, gain: number, decay: number, ratios?: readonly number[]): Sound {
  const partials = ratios ?? [1, 2.01, 2.76, 4.07, 5.43];
  const total = partials.reduce((sum, _, index) => sum + 1 / (1 + index * 1.3), 0);
  return bell(freq, { decay, ratios: partials }).gain(gain * total * 2);
}

/** The kit brass at the level the game used. */
function horn(freq: number, gain: number, hold: number, release = 0.5, bright = 6): Sound {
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

/** A checker landing after a move. */
export const checkerLands = (stacked: boolean): Sound =>
  room(stacked ? stone() : felt(), stacked ? 0.6 : 0.5);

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

/** A blot hit: the attacker cracks down, and the victim lands on the bar `barDelay` seconds later. */
export const hit = (barDelay: number): Sound =>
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

/** The board slammed: a deep thump that rings in the table. */
export const boardThump = (strength = 1): Sound => {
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

/** Every checker thrown up and clattering back down. */
export const clatter = (strength = 1): Sound => {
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

/** A die striking the board, a rim, a checker or the other die, at `speed` units a second. */
export const dieKnock = (speed: number): Sound => {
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

/** The thrown dice tuck into the dice shown at the top: a soft pop. */
export const diceSettled: Sound = room(
  mix(
    sine(slide(600, 980)).pluck(0.08).gain(0.08),
    sine(slide(1200, 1960)).pluck(0.06).gain(0.03).at(0.05),
  ),
  0.4,
);

/** A card flicked from the offer or the hand: a quick paper swish. */
export const cardFlick: Sound = room(
  mix(
    noise().bandpass(slide(1500, 5200), 1.3).pluck(0.09, 0.02).gain(0.3),
    noise().lowpass(1400, 1.12).pluck(0.04, 0.001).gain(0.18).at(0.1),
  ),
  0.4,
);

/** Cards dealt into the offer, one quick swish each. */
export const cardsDealt = (count: number): Sound =>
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

/**
 * A coin flicked up and landing `flight` seconds later: a bright ping off the thumb, a
 * shimmer fading as it spins away, then heads rings high, tails low.
 */
export const coin = (heads: boolean, flight = 0.32): Sound => {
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
  boardThump(0.6),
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
export const result = (victory: boolean, impact: number): Sound =>
  mix(
    room(noise().bandpass(slide(300, 3500), 1.2).pluck(0.08, 0.7).gain(0.12), 0.8).at(
      Math.max(0, impact - 0.75),
    ),
    boardThump(1.6).at(impact),
    room(victory ? fanfare() : lament(), 1.4).at(impact),
  );
