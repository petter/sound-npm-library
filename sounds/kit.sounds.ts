/**
 * The kit that ships with the library, as it sounds with its defaults. Each of these is one
 * call: use them as they are, or open the source and change them.
 */

import type { GroupMeta } from "@sound-npm-library/playground";
import type { Sound } from "sound-npm-library";
import * as kit from "sound-npm-library";

export const meta: GroupMeta = {
  title: "Kit",
  sounds: {
    bell: { use: "A notification, a pickup, anything struck and left to ring.", tags: ["tonal"] },
    bellLow: { use: "A clock, a gong, a heavy door: weight and time.", tags: ["tonal"] },
    brass: { use: "One note of a fanfare. Stack a few for a chord.", tags: ["tonal", "music"] },
    click: { use: "Buttons, switches, toggles: anything pressed.", tags: ["ui", "noise"] },
    thud: { use: "Something set down: a drop, a footstep, a soft landing.", tags: ["noise"] },
    whoosh: {
      use: "Something leaving or speeding up: a swipe, a send.",
      tags: ["noise", "motion"],
    },
    whooshFalling: { use: "Something arriving or slowing down.", tags: ["noise", "motion"] },
    chime: { use: "A sparkle: a reward, a reveal, a new message.", tags: ["tonal", "reward"] },
    coin: { use: "A pickup or a point scored, the arcade way.", tags: ["tonal", "reward"] },
    denied: { use: "No: an action that is not allowed.", tags: ["ui"] },
    success: { use: "Yes: something saved, sent or solved.", tags: ["ui", "reward"] },
    explosion: { use: "A blast, a crash, the end of something big.", tags: ["noise", "impact"] },
  },
};

/** A struck bell at A5: inharmonic partials, the higher ones dying sooner. */
export const bell: Sound = kit.bell("A5");

/** The same bell two octaves down, left to ring for two seconds. */
export const bellLow: Sound = kit.bell("A3", { decay: 2 });

/** A soft brass note at C4: detuned saws through a filter that opens as the note speaks. */
export const brass: Sound = kit.brass(kit.hz("C4"));

/** A hard, bright click: a button, a switch, one stone set down on another. */
export const click: Sound = kit.click();

/** A soft, low knock: something set down on wood or felt. */
export const thud: Sound = kit.thud();

/** Air moving, rising: a swish, a swipe, a card flicked. */
export const whoosh: Sound = kit.whoosh();

/** Air moving, falling, and a little longer. */
export const whooshFalling: Sound = kit.whoosh({ seconds: 0.5, rising: false });

/** Three bell notes one after the other: C, E and G. */
export const chime: Sound = kit.chime();

/** The two bright rising notes of an old arcade. */
export const coin: Sound = kit.coin();

/** A muted, low double knock. */
export const denied: Sound = kit.denied();

/** Two bell notes rising, with a soft tone under the second. */
export const success: Sound = kit.success();

/** A crack, a falling boom, and a rumble that dies away. */
export const explosion: Sound = kit.explosion();
