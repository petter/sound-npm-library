/** One sound: what it is for, how it looks, how it measures, and the code behind it. */

import type { JSX } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import type { Analysis } from "sound-npm-library";
import { describe } from "sound-npm-library";

import type { Entry, Group } from "../../shared/model.ts";
import type { Pcm } from "../../shared/wav.ts";
import {
  download,
  play,
  playKey,
  playSnapshot,
  roll,
  setLoop,
  setSeed,
  snapshotKey,
  snapshotOf,
  toggle,
} from "../actions.ts";
import { tryTake, usePlaying } from "../audio.ts";
import { Icon } from "../icons.tsx";
import { app, navigate, resultOf, seedOf } from "../state.ts";
import { useStore } from "../store.ts";
import type { Tab } from "./Code.tsx";
import { Tabs } from "./Code.tsx";
import { Screen } from "./Screen.tsx";
import { Snapshot } from "./Snapshot.tsx";

const NOTES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];

function noteOf(hz: number): string {
  const midi = Math.round(69 + 12 * Math.log2(hz / 440));
  return `${NOTES[((midi % 12) + 12) % 12] ?? ""}${Math.floor(midi / 12) - 1}`;
}

function level(db: number): string {
  return db <= -120 ? "silent" : `${db.toFixed(1).replace("-", "−")} dBFS`;
}

const BANDS: readonly (readonly [keyof Analysis["bands"], string, string])[] = [
  ["sub", "Sub", "below 60 Hz"],
  ["low", "Low", "60 to 250 Hz"],
  ["mid", "Mid", "250 Hz to 2 kHz"],
  ["high", "High", "2 to 6 kHz"],
  ["air", "Air", "above 6 kHz"],
];

function Measurements({ analysis, varies }: { analysis: Analysis; varies: boolean }): JSX.Element {
  const total = analysis.body + analysis.tail;
  return (
    <section class="measure">
      <h2>Measured</h2>
      <dl class="facts">
        <div>
          <dt>Length</dt>
          <dd>
            {total.toFixed(3)} s
            {analysis.tail > 0.0005 ? (
              <small>{analysis.tail.toFixed(2)} s of it is tail</small>
            ) : null}
          </dd>
        </div>
        <div>
          <dt>Peak</dt>
          <dd>{level(analysis.peakDb)}</dd>
        </div>
        <div>
          <dt>Loudness, RMS</dt>
          <dd>{level(analysis.rmsDb)}</dd>
        </div>
        <div>
          <dt>Brightness</dt>
          <dd>{analysis.centroidHz === null ? "none" : `${Math.round(analysis.centroidHz)} Hz`}</dd>
        </div>
        <div>
          <dt>Pitch</dt>
          <dd>
            {analysis.pitchHz === null
              ? "none"
              : `${Math.round(analysis.pitchHz)} Hz, about ${noteOf(analysis.pitchHz)}`}
          </dd>
        </div>
        <div>
          <dt>Channels</dt>
          <dd>{analysis.channels === 1 ? "Mono" : "Stereo"}</dd>
        </div>
        <div>
          <dt>Every play</dt>
          <dd>
            {varies ? "A little different" : "The same"}
            <small>{varies ? "it has random values in it" : "it has no random values"}</small>
          </dd>
        </div>
      </dl>
      <table class="bands">
        <caption>Level in each band</caption>
        <tbody>
          {BANDS.map(([key, label, range]) => {
            const db = analysis.bands[key];
            return (
              <tr key={key} title={range}>
                <th scope="row">{label}</th>
                <td class="bands-bar">
                  <span
                    style={{ width: `${Math.min(100, Math.max(0, ((db + 72) / 72) * 100))}%` }}
                  />
                </td>
                <td class="bands-value">
                  {db <= -120 ? "silent" : `${db.toFixed(0).replace("-", "−")} dB`}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {analysis.warnings.length > 0 ? (
        <ul class="warnings">
          {analysis.warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function usage(group: Group, entry: Entry): string {
  return [
    "// In this project, the sound is an import away:",
    'import { createPlayer } from "sound-npm-library/web";',
    "",
    `import { ${entry.name} } from "./${group.file}";`,
    "",
    "const player = createPlayer();",
    `button.addEventListener("click", () => player.play(${entry.name}));`,
    "",
    "// As files, for anything that plays WAV:",
    `// npx sound-npm-library render ${group.file} --out public/sfx`,
    "",
    "// In a project of your own: copy the Source tab, which has the sound and what it",
    "// uses from its file, or download the WAV, above.",
  ].join("\n");
}

export function SoundPage({ group, entry }: { group: Group; entry: Entry }): JSX.Element {
  const seed = useStore(app, (state) => seedOf(state, entry));
  const sampleRate = useStore(app, (state) => state.info.sampleRate);
  const mode = useStore(app, (state) => state.info.mode);
  const loop = useStore(app, (state) => state.settings.loop);
  const spectrum = useStore(app, (state) => state.settings.spectrum);
  const result = useStore(app, (state) => resultOf(state.report, entry.id));
  const playing = usePlaying();
  const take = useMemo(
    () => tryTake(entry.sound, seed, sampleRate),
    [entry.sound, seed, sampleRate],
  );
  const [ghost, setGhost] = useState<Pcm | null>(null);

  // The snapshot is drawn behind the sound only where the two can be compared: same seed, and different.
  const compare = mode === "dev" && result?.status === "changed" && seed === entry.seed;
  useEffect(() => {
    let current = true;
    setGhost(null);
    if (compare) void snapshotOf(entry).then((pcm) => current && setGhost(pcm));
    return () => {
      current = false;
    };
  }, [entry.id, compare, result]);

  const key = playKey(entry, seed);
  // The snapshot of this sound is this sound too: the one button stops either.
  const mine = playing?.key === key || playing?.key === snapshotKey(entry);
  const helped = entry.uses !== "";
  const tabs: Tab[] = [
    ...(entry.source === ""
      ? []
      : [
          {
            id: "source",
            label: "Source",
            code: true,
            text: () => (helped ? `${entry.uses}\n\n${entry.source}` : entry.source),
            note:
              (entry.line === null ? group.file : `${group.file}, line ${entry.line}`) +
              (helped ? ", with what it uses from that file" : ""),
          },
        ]),
    { id: "use", label: "Use it", code: true, text: () => usage(group, entry) },
    {
      id: "report",
      label: "Report",
      code: false,
      text: () => describe(entry.sound, { seed, sampleRate }),
      note: "What describe() says: the sound in numbers, for an author who cannot hear it.",
    },
    {
      id: "data",
      label: "Data",
      code: false,
      text: () => JSON.stringify(entry.sound, null, 2),
      note: "What toJSON() gives: the sound as plain data.",
    },
  ];

  return (
    <article class="sound">
      <header class="sound-head">
        <h1>{entry.title}</h1>
        <p class="sound-name">
          <code>{entry.name}</code>
          {entry.tags.map((tag) => (
            <button
              key={tag}
              class="tag"
              title={`Show every sound tagged ${tag}`}
              onClick={() => navigate({ page: "find", query: `#${tag}` })}
            >
              {tag}
            </button>
          ))}
        </p>
        {entry.description ? <p class="lede">{entry.description}</p> : null}
        {entry.use ? (
          <p class="use">
            <span>When to play it</span> {entry.use}
          </p>
        ) : null}
      </header>

      <div class="bench">
        {take instanceof Error ? (
          <div class="screen screen-error">
            <p>This sound cannot be rendered.</p>
            <p>{take.message}</p>
          </div>
        ) : (
          <Screen
            take={take}
            ghost={ghost}
            keys={[key, snapshotKey(entry)]}
            spectrum={spectrum}
            onSeek={(from) =>
              playing?.key === snapshotKey(entry) && ghost
                ? playSnapshot(entry, ghost, from)
                : play(entry, { from })
            }
          />
        )}
        <div class="transport">
          <button
            class="key play"
            aria-keyshortcuts="Space"
            onClick={() => toggle(entry)}
            disabled={take instanceof Error}
          >
            <Icon name={mine ? "stop" : "play"} /> {mine ? "Stop" : "Play"}{" "}
            <kbd aria-hidden="true">Space</kbd>
          </button>
          <button class="key quiet" aria-pressed={loop} onClick={() => setLoop(!loop)}>
            <Icon name="loop" /> Loop
          </button>
          {entry.varies ? (
            <div class="variation" role="group" aria-label="Variation">
              <span class="variation-label">Variation</span>
              <button
                class="key quiet square"
                aria-label="Previous seed"
                disabled={seed <= 0}
                onClick={() => setSeed(entry, seed - 1)}
              >
                ‹
              </button>
              <output title="The seed: which roll of this sound's random values you hear">
                seed {seed}
              </output>
              <button
                class="key quiet square"
                aria-label="Next seed"
                onClick={() => setSeed(entry, seed + 1)}
              >
                ›
              </button>
              <button
                class="key quiet"
                onClick={() => roll(entry)}
                title="Hear a variation nobody has heard yet"
              >
                <Icon name="dice" /> Roll
              </button>
            </div>
          ) : null}
          <button
            class="key quiet push"
            onClick={() => download(entry)}
            disabled={take instanceof Error}
          >
            <Icon name="download" /> Download WAV
          </button>
        </div>
      </div>

      {mode === "dev" ? (
        <Snapshot
          entry={entry}
          file={group.file}
          seed={seed}
          result={result}
          ghost={ghost}
          playing={playing}
        />
      ) : null}

      <div class="columns">
        {take instanceof Error ? null : (
          <Measurements analysis={take.analysis} varies={entry.varies} />
        )}
        <Tabs key={entry.id} tabs={tabs} />
      </div>
    </article>
  );
}
