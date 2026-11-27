/** A ZIP file with nothing compressed: enough to hand over a folder of sounds in one download. */

export interface ZipEntry {
  /** Path inside the archive, with forward slashes. */
  readonly name: string;
  readonly data: Uint8Array;
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xed_b8_83_20 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});

export function crc32(data: Uint8Array): number {
  let crc = 0xff_ff_ff_ff;
  for (const byte of data) crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  return (crc ^ 0xff_ff_ff_ff) >>> 0;
}

/** MS-DOS date and time, which is what ZIP stores. */
function dosTime(date: Date): { time: number; day: number } {
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    day:
      (Math.max(0, date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

/** Packs files into the bytes of a ZIP archive, stored as they are. */
export function zip(
  entries: readonly ZipEntry[],
  date: Date = new Date(),
): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  const { time, day } = dosTime(date);
  const files = entries.map((entry) => ({
    name: encoder.encode(entry.name),
    data: entry.data,
    crc: crc32(entry.data),
  }));
  const bodySize = files.reduce((sum, file) => sum + 30 + file.name.length + file.data.length, 0);
  const directorySize = files.reduce((sum, file) => sum + 46 + file.name.length, 0);
  const bytes = new Uint8Array(bodySize + directorySize + 22);
  const view = new DataView(bytes.buffer);

  /** The fields a local header and a directory record share. */
  const common = (offset: number, file: (typeof files)[number]): void => {
    view.setUint16(offset, 20, true); // version needed
    view.setUint16(offset + 2, 0x08_00, true); // names are UTF-8
    view.setUint16(offset + 4, 0, true); // stored
    view.setUint16(offset + 6, time, true);
    view.setUint16(offset + 8, day, true);
    view.setUint32(offset + 10, file.crc, true);
    view.setUint32(offset + 14, file.data.length, true);
    view.setUint32(offset + 18, file.data.length, true);
    view.setUint16(offset + 22, file.name.length, true);
    view.setUint16(offset + 24, 0, true); // no extra field
  };

  let offset = 0;
  const starts: number[] = [];
  for (const file of files) {
    starts.push(offset);
    view.setUint32(offset, 0x04_03_4b_50, true);
    common(offset + 4, file);
    bytes.set(file.name, offset + 30);
    bytes.set(file.data, offset + 30 + file.name.length);
    offset += 30 + file.name.length + file.data.length;
  }
  files.forEach((file, index) => {
    view.setUint32(offset, 0x02_01_4b_50, true);
    view.setUint16(offset + 4, 20, true); // version made by
    common(offset + 6, file);
    // Comment length, disk number, internal and external attributes stay 0.
    view.setUint32(offset + 42, starts[index] ?? 0, true);
    bytes.set(file.name, offset + 46);
    offset += 46 + file.name.length;
  });
  view.setUint32(offset, 0x06_05_4b_50, true);
  view.setUint16(offset + 8, files.length, true);
  view.setUint16(offset + 10, files.length, true);
  view.setUint32(offset + 12, directorySize, true);
  view.setUint32(offset + 16, bodySize, true);
  return bytes;
}
