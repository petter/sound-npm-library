/** Sounds as files: one WAV, or a ZIP of a whole collection with a list of what is in it. */

import { render, toWav } from "sound-npm-library";

import type { Entry, Group } from "../shared/model.ts";
import { slug } from "../shared/text.ts";
import type { ZipEntry } from "../shared/zip.ts";
import { zip } from "../shared/zip.ts";
import type { AppState, Settings } from "./state.ts";
import { seedOf } from "./state.ts";

function save(bytes: Uint8Array<ArrayBuffer>, name: string, type: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([bytes], { type }));
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

function wavOf(entry: Entry, seed: number, settings: Settings): Uint8Array<ArrayBuffer> {
  return toWav(render(entry.sound, { seed, sampleRate: settings.rate }), {
    bitDepth: settings.bits,
  });
}

/** What a download holds, in words: `44.1 kHz, 16 bit`. */
export function formatOf(settings: Settings): string {
  return `${settings.rate / 1000} kHz, ${settings.bits} bit${settings.bits === 32 ? " float" : ""}`;
}

export function downloadSound(state: AppState, entry: Entry): void {
  const seed = seedOf(state, entry);
  const name = seed === entry.seed ? entry.name : `${entry.name}-seed${seed}`;
  save(wavOf(entry, seed, state.settings), `${name}.wav`, "audio/wav");
}

/** Every sound of the groups as WAV files in folders, with `sounds.json` saying what each is for. */
export function downloadPack(state: AppState, title: string, groups: readonly Group[]): number {
  const files: ZipEntry[] = [];
  const list: unknown[] = [];
  for (const group of groups) {
    for (const entry of group.entries) {
      const seed = seedOf(state, entry);
      const path = `${group.id}/${entry.name}.wav`;
      const audio = render(entry.sound, { seed, sampleRate: state.settings.rate });
      files.push({ name: path, data: toWav(audio, { bitDepth: state.settings.bits }) });
      list.push({
        file: path,
        name: entry.name,
        title: entry.title,
        group: group.title,
        description: entry.description,
        use: entry.use,
        tags: entry.tags,
        seconds: Math.round(((audio.channels[0]?.length ?? 0) / audio.sampleRate) * 1000) / 1000,
        seed,
      });
    }
  }
  const manifest = { title, format: formatOf(state.settings), sounds: list };
  files.push({
    name: "sounds.json",
    data: new TextEncoder().encode(`${JSON.stringify(manifest, null, 2)}\n`),
  });
  save(zip(files), `${slug(title) || "sounds"}.zip`, "application/zip");
  return list.length;
}
