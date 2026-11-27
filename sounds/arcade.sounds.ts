/**
 * An arcade cabinet's worth of effects, written with the primitives alone: the recipes of
 * the cookbook, ready to play. Nothing here has reverb, the way a small speaker would have it.
 */

import type { GroupMeta } from "@sound-npm-library/playground";
import type { Sound } from "sound-npm-library";
import { lfo, mix, noise, seq, sine, slide, square, triangle, vary } from "sound-npm-library";

export const meta: GroupMeta = {
  title: "Arcade",
  sounds: {
    blip: { use: "Moving through a menu.", tags: ["ui"] },
    pop: { use: "A bubble, a small thing appearing.", tags: ["ui"] },
    jump: { use: "The player leaves the ground.", tags: ["player", "motion"] },
    zap: { use: "A shot fired.", tags: ["player", "impact"] },
    powerUp: { use: "A power-up collected: something got better.", tags: ["reward"] },
    hurt: { use: "The player takes damage.", tags: ["player", "impact"] },
    alarm: { use: "Time is running out.", tags: ["ui"] },
    levelUp: { use: "A level cleared.", tags: ["reward", "music"] },
    gameOver: { use: "The last life is gone.", tags: ["music"] },
  },
};

/** A short square tick, a little different every time. */
export const blip: Sound = square(vary(880, 0.03)).lowpass(5000).pluck(0.05).gain(0.2);

/** A quick rise: a bubble bursting. */
export const pop: Sound = sine(slide(400, 900)).pluck(0.07).gain(0.4);

/** A square wave sliding up an octave and a half. */
export const jump: Sound = square(slide(220, 620)).lowpass(3000).pluck(0.22, 0.005).gain(0.22);

/** A fast fall from high to low. */
export const zap: Sound = square(slide(1800, 200)).lowpass(4000).pluck(0.18).gain(0.25);

/** Two octaves up in a third of a second, with a wobble on top. */
export const powerUp: Sound = mix(
  square(slide("C4", "C6")).lowpass(5000).env({ hold: 0.3, release: 0.08 }).gain(0.2),
  sine(lfo(18, { from: 1400, to: 2100 }))
    .env({ attack: 0.2, hold: 0.1, release: 0.1 })
    .gain(0.06),
);

/** A buzz falling away, with a burst of noise at the front. */
export const hurt: Sound = mix(
  square(slide(320, 90)).lowpass(1800).pluck(0.22).gain(0.25),
  noise().bandpass(1200, 1.5).pluck(0.05).gain(0.2),
);

/** A tone swinging between two pitches, four times a second. */
export const alarm: Sound = sine(lfo(4, { from: 600, to: 900, wave: "triangle" }))
  .env({ hold: 1, release: 0.1 })
  .gain(0.3);

/** A major arpeggio, the last note held. */
export const levelUp: Sound = seq(
  square("C5").for(0.08),
  square("E5").for(0.08),
  square("G5").for(0.08),
  square("C6").pluck(0.5),
)
  .lowpass(5000)
  .gain(0.22);

/** Four notes down a minor scale, each longer than the last. */
export const gameOver: Sound = seq(
  triangle("G4").pluck(0.25),
  triangle("Eb4").pluck(0.3),
  triangle("C4").pluck(0.35),
  triangle("G3").pluck(0.9),
).gain(0.4);
