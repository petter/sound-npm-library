/** The sounds of a small app: what its buttons say. */

import type { Sound } from "sound-npm-library";
import { sine, vary } from "sound-npm-library";

export const meta = {
  title: "App/Buttons",
  sounds: {
    tap: { use: "Any button pressed.", tags: ["ui", "short"] },
    tone: { tags: ["tonal"] },
  },
};

/** A short tap, a little different every time. */
export const tap: Sound = sine(vary(880, 0.05)).pluck(0.05).gain(0.3);

/** A soft tone, the same every time. */
export const tone: Sound = sine(440).pluck(0.3).gain(0.3);

/** A recipe: it needs a pitch to become a sound. */
export const beep = (hz: number): Sound => sine(hz).pluck(0.1);
