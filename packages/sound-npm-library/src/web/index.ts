/** Browser-only helpers: playing sounds through Web Audio and handing them to other players. */

import type { AudioData } from "../render/render.ts";
import type { Sound } from "../sound.ts";
import type { WavOptions } from "../wav.ts";
import { toWav } from "../wav.ts";

export type { Playing } from "./output.ts";
export {
  createPlayer,
  Player,
  toAudioBuffer,
  type PlayerOptions,
  type PlayOptions,
} from "./player.ts";

/**
 * A `blob:` URL holding the sound as a WAV file: for `new Audio(url)`, an `<audio>` tag,
 * Howler, or anything that loads sound from a URL. Call `URL.revokeObjectURL(url)` when done.
 */
export function toBlobUrl(input: Sound | AudioData, options: WavOptions = {}): string {
  return URL.createObjectURL(new Blob([toWav(input, options)], { type: "audio/wav" }));
}
