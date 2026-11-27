/** WAV: the one file format every player, engine and tool reads. */

import type { AudioData, RenderOptions } from "./render/render.ts";
import { toAudio } from "./render/render.ts";
import type { Sound } from "./sound.ts";

export interface WavOptions extends RenderOptions {
  /** 16 or 24 (integers, clipped at full scale) or 32 (floating point, unclipped). Default 16. */
  readonly bitDepth?: 16 | 24 | 32;
}

function writeText(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
}

/**
 * Encodes a sound, or already rendered audio, as the bytes of a WAV file. Integer formats
 * clip at full scale without comment: `analyze()` is what warns about clipping.
 */
export function toWav(input: Sound | AudioData, options: WavOptions = {}): Uint8Array<ArrayBuffer> {
  const { bitDepth = 16 } = options;
  if (bitDepth !== 16 && bitDepth !== 24 && bitDepth !== 32) {
    throw new RangeError(`bitDepth must be 16, 24 or 32, got ${String(bitDepth)}`);
  }
  const audio = toAudio(input, options);
  const channels = audio.channels.length;
  const frames = audio.channels[0]?.length ?? 0;
  const float = bitDepth === 32;
  const bytes = bitDepth / 8;
  const dataSize = frames * channels * bytes;
  // Floating-point files carry a longer format chunk and a "fact" chunk.
  const formatSize = float ? 18 : 16;
  const headerSize = 12 + 8 + formatSize + (float ? 12 : 0) + 8;
  // Chunks are word-aligned: an odd number of data bytes is followed by one pad byte.
  const pad = dataSize % 2;
  const view = new DataView(new ArrayBuffer(headerSize + dataSize + pad));

  writeText(view, 0, "RIFF");
  view.setUint32(4, headerSize - 8 + dataSize + pad, true);
  writeText(view, 8, "WAVE");
  writeText(view, 12, "fmt ");
  view.setUint32(16, formatSize, true);
  view.setUint16(20, float ? 3 : 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, audio.sampleRate, true);
  view.setUint32(28, audio.sampleRate * channels * bytes, true);
  view.setUint16(32, channels * bytes, true);
  view.setUint16(34, bitDepth, true);
  let offset = 36;
  if (float) {
    view.setUint16(offset, 0, true);
    writeText(view, offset + 2, "fact");
    view.setUint32(offset + 6, 4, true);
    view.setUint32(offset + 10, frames, true);
    offset += 14;
  }
  writeText(view, offset, "data");
  view.setUint32(offset + 4, dataSize, true);
  offset += 8;

  for (let frame = 0; frame < frames; frame++) {
    for (const channel of audio.channels) {
      const sample = channel[frame] ?? 0;
      if (float) {
        view.setFloat32(offset, sample, true);
      } else {
        const clipped = Math.max(-1, Math.min(1, sample));
        if (bitDepth === 16) {
          view.setInt16(offset, Math.round(clipped * 32_767), true);
        } else {
          const value = Math.round(clipped * 8_388_607);
          view.setUint8(offset, value & 0xff);
          view.setUint8(offset + 1, (value >> 8) & 0xff);
          view.setUint8(offset + 2, (value >> 16) & 0xff);
        }
      }
      offset += bytes;
    }
  }
  return new Uint8Array(view.buffer);
}

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function base64(bytes: Uint8Array): string {
  let text = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] ?? 0;
    const b = bytes[i + 1] ?? 0;
    const c = bytes[i + 2] ?? 0;
    text += BASE64.charAt(a >> 2) + BASE64.charAt(((a & 3) << 4) | (b >> 4));
    text += i + 1 < bytes.length ? BASE64.charAt(((b & 15) << 2) | (c >> 6)) : "=";
    text += i + 2 < bytes.length ? BASE64.charAt(c & 63) : "=";
  }
  return text;
}

/**
 * A `data:audio/wav;base64,…` URI: a sound as a string, for `new Audio(uri)`, an `<audio>`
 * tag, or anything else that takes a URL.
 */
export function toDataUri(input: Sound | AudioData, options: WavOptions = {}): string {
  return `data:audio/wav;base64,${base64(toWav(input, options))}`;
}
