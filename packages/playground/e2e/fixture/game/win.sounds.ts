/** How a game ends. */

import type { Sound } from "sound-npm-library";
import { bell, mix } from "sound-npm-library";

/** Two bells rising: the game is won. */
export const fanfare: Sound = mix(bell("C5"), bell("G5").at(0.15)).gain(0.5);
