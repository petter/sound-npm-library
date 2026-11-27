/** A small module of sounds, as a project would write one: what the command line is tested on. */

import type { Sound } from "../../src/index.ts";
import { bell, mix, noise, sine } from "../../src/index.ts";

export const ping: Sound = bell("A5", { decay: 0.4 });

export const tooLoud: Sound = sine(220).gain(2).for(0.1);

/** A factory: the command line cannot guess its arguments, so it skips it. */
export const knock = (loud = 1): Sound =>
  mix(noise().lowpass(900).pluck(0.07), sine(150).pluck(0.09)).gain(loud);

export const notASound = 42;
