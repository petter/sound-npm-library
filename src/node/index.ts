/** Node-only helpers: writing sounds to disk. */

import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

import type { AudioData } from "../render/render.ts";
import { toAudio } from "../render/render.ts";
import type { Sound } from "../sound.ts";
import type { WavOptions } from "../wav.ts";
import { toWav } from "../wav.ts";

/**
 * Renders a sound and writes it as a WAV file, creating folders as needed. Returns the
 * rendered audio, so the caller can `analyze()` what was written.
 *
 * ```ts
 * await writeWav("public/sfx/click.wav", click, { seed: 1 });
 * ```
 */
export async function writeWav(
  path: string,
  input: Sound | AudioData,
  options: WavOptions = {},
): Promise<AudioData> {
  const audio = toAudio(input, options);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, toWav(audio, options));
  return audio;
}
