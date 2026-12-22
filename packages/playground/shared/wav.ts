/** Reading WAV files back: what a snapshot on disk holds, as samples. */

/** Plain samples: what two sounds are compared as. */
export interface Pcm {
  readonly sampleRate: number;
  /** One `Float32Array` per channel. */
  readonly channels: readonly Float32Array[];
}

function text(view: DataView, offset: number): string {
  return String.fromCodePoint(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3),
  );
}

function sampleAt(view: DataView, offset: number, bits: number, float: boolean): number {
  if (float) return view.getFloat32(offset, true);
  if (bits === 16) return view.getInt16(offset, true) / 32_767;
  const value =
    view.getUint8(offset) | (view.getUint8(offset + 1) << 8) | (view.getInt8(offset + 2) << 16);
  return value / 8_388_607;
}

/**
 * Decodes the bytes of a WAV file: 16 or 24 bit integers or 32 bit floats, which is what
 * `toWav` of the library writes. Throws on anything else, saying what it found.
 */
export function readWav(bytes: Uint8Array): Pcm {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 12 || text(view, 0) !== "RIFF" || text(view, 8) !== "WAVE") {
    throw new TypeError("not a WAV file");
  }
  let format: { code: number; channels: number; sampleRate: number; bits: number } | undefined;
  let offset = 12;
  while (offset + 8 <= bytes.byteLength) {
    const id = text(view, offset);
    const size = view.getUint32(offset + 4, true);
    const start = offset + 8;
    if (id === "fmt ") {
      format = {
        code: view.getUint16(start, true),
        channels: view.getUint16(start + 2, true),
        sampleRate: view.getUint32(start + 4, true),
        bits: view.getUint16(start + 14, true),
      };
    } else if (id === "data") {
      if (!format) throw new TypeError("WAV file has its samples before its format");
      const { code, bits, sampleRate } = format;
      const float = code === 3 && bits === 32;
      if (!float && !(code === 1 && (bits === 16 || bits === 24))) {
        throw new TypeError(`WAV format ${code} at ${bits} bits is not supported`);
      }
      const width = bits / 8;
      const count = Math.max(1, format.channels);
      const frames = Math.floor(Math.min(size, bytes.byteLength - start) / (width * count));
      const channels = Array.from({ length: count }, () => new Float32Array(frames));
      for (let frame = 0; frame < frames; frame++) {
        for (let channel = 0; channel < count; channel++) {
          const at = start + (frame * count + channel) * width;
          const samples = channels[channel];
          if (samples) samples[frame] = sampleAt(view, at, bits, float);
        }
      }
      return { sampleRate, channels };
    }
    // Chunks are word-aligned.
    offset = start + size + (size % 2);
  }
  throw new TypeError("WAV file has no samples");
}
