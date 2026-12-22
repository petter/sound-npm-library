# @sound-npm-library/playground

A workshop for sounds written with [sound-npm-library](../sound-npm-library). It does for
sounds what Storybook does for components and Playwright does for screenshots:

- **Hear them as you write them.** Every sound of your project on one page. Save a file and
  the sound you have open plays again, changed.
- **Say what they are for.** A description, when to play it, tags, groups: a library other
  people can find their way around.
- **Take them away.** Any sound as a WAV file, any group as a ZIP with a list of what each
  sound is for.
- **Hold them still.** A snapshot of every sound, and a test that fails when one no longer
  sounds like its snapshot, with both versions to listen to and the difference in words.

![The playground: a sound that changed, shown over its snapshot](./docs/playground.png)

## Start

```sh
npm install --save-dev @sound-npm-library/playground
```

Put sounds in a file whose name ends in `.sounds.ts`. Every `Sound` it exports is listed:

```ts
// src/sfx/dice.sounds.ts
import { mix, noise, sine, slide } from "sound-npm-library";

/** The dice leave the hand: a short rattle and a swish. */
export const diceThrown = mix(
  noise().bandpass(2600, 3).pluck(0.015).gain(0.1),
  noise().bandpass(slide(600, 2400), 0.9).pluck(0.12, 0.05).gain(0.08),
).reverb(0.1);

/** The dice tuck into the dice shown at the top: a soft pop. */
export const diceSettled = sine(slide(600, 980)).pluck(0.08).gain(0.08);
```

```sh
npx sound-playground dev       # the playground, at http://localhost:4400
npx sound-playground test      # compare every sound with its snapshot
npx sound-playground build     # the playground as a site of plain files, in dist/
```

Nothing else is needed: no configuration, no wrapper around your sounds. The file is still
the module your game imports its sounds from.

## Describing sounds

The doc comment above an export is its description. The comment at the top of the file
describes the group. For everything else, export a `meta`:

```ts
import type { GroupMeta } from "@sound-npm-library/playground";

export const meta: GroupMeta = {
  // Where the group sits in the sidebar. Default: the path of the file.
  title: "Backgammon/Dice",
  description: "The dice: leaving the hand, knocking about the board, coming to rest.",
  sounds: {
    diceThrown: {
      use: "The roll starts: the dice leave the hand.",
      tags: ["dice"],
      seed: 3, // which roll of its random values the page opens with and the snapshot holds
    },
    diceSettled: { snapshot: false }, // keep it out of the tests
  },
};
```

`meta` is plain data and its type is only a type: your sound files never depend on the
playground at run time.

**Groups.** One file is one group. Levels in a title, separated by `/`, become folders, and
a folder is a page of its own: `Backgammon` shows every sound of `Backgammon/Board`,
`Backgammon/Dice` and the rest, plays them in order, and downloads them as one ZIP. That is
the way to keep the sounds of one scene together.

**Recipes.** An exported function is not listed: it needs arguments to become a sound.
Export what it returns, once per version worth hearing:

```ts no-run
const knock = (speed: number): Sound => /* … */;

export const dieKnock = knock(8);
export const dieKnockSoft = knock(2);
```

## Snapshots

A snapshot is a WAV file of what a sound rendered to when it was last accepted, kept next to
the sound file:

```
src/sfx/dice.sounds.ts
src/sfx/__snapshots__/dice.sounds/diceThrown.wav
src/sfx/__snapshots__/dice.sounds/diceSettled.wav
```

Commit them. `sound-playground test` renders every sound again and compares:

```
src/sfx/dice.sounds.ts
  ✗ diceThrown  changed
      Length: 1.270 s became 1.450 s (+0.180 s, longer)
      Loudness: +7.2 dB, louder
      Brightness: +258 Hz, brighter
      Largest difference, sample by sample: −25.3 dBFS; the first is at 0.000 s
  ✓ diceSettled

1 match, 1 changed

Hear what changed:   sound-playground dev
Accept the changes:  sound-playground test --update
```

- A sound **without a snapshot** gets one, and the run passes. Under `--ci`, or where the
  `CI` environment variable is set, nothing is written and the run fails instead: a snapshot
  should be accepted by someone who heard it. (`--ci` with `--update` is refused: one writes
  nothing, the other everything.)
- A sound that **changed** fails the run. In the playground it is marked in the list and
  drawn over its snapshot on one scale, and both can be played (`S` plays the snapshot).
  _Accept as snapshot_ there, or `sound-playground test --update`, makes the new render the
  snapshot. _Review_, at the top, lists every sound that needs a look; accepting one moves on
  to the next, and accepting them all at once asks first.
- A snapshot of a sound that its file **no longer exports** is reported, and removed by
  `--update`. Only the folder a sound file keeps its snapshots in is looked at: other files
  in a `__snapshots__` folder are never touched, and the snapshots of a sound file that was
  deleted or renamed are yours to delete.
- A snapshot file that **cannot be read** counts as changed, so that accepting replaces it.
- `sound-playground test dice` checks only the sounds whose `file#name` contains `dice`.

Two renders count as the same when no sample differs by more than −80 dBFS. That is three
steps of a 16 bit file: nothing anyone can hear, and far more than separates one machine or
JavaScript engine from another, so a snapshot made on a laptop holds in CI.

Snapshots are 16 bit WAV files at 44.1 kHz: about 90 kB per second of mono sound. A project
with many long sounds may want them in [Git LFS](https://git-lfs.com), or a lower
`snapshots.sampleRate`.

## Showing them off

`sound-playground build` writes the playground to `dist/` as plain files, with addresses
relative to wherever it is put: GitHub Pages, a folder of any host, a ZIP. The built site
has everything but the snapshots, which need a server and a working copy.

The folder is emptied before it is built into. `--out <dir>` names another one, from where
the command is run; a folder that holds the project is refused.

## Configuration

Optional, in `sound-playground.config.ts`:

```ts no-run
import { defineConfig } from "@sound-npm-library/playground";

export default defineConfig({
  title: "Backgammon", // default: the name in package.json
  include: ["src/**/*.sounds.ts"], // default: **/*.sounds.{ts,mts,js,mjs}
  exclude: ["src/old/**"],
  snapshots: { sampleRate: 44_100, toleranceDb: -80 },
  outDir: "dist",
  vite: {}, // Vite options: resolve.alias for path aliases, plugins your sound files need
});
```

Sound files are loaded with [Vite](https://vite.dev), in the browser and in the tests alike,
so TypeScript, path aliases and anything else Vite understands work in both.

## Commands

```
sound-playground dev [--port <n>] [--host <name>] [--open]
sound-playground build [--out <dir>]
sound-playground test [filter] [--update] [--ci]

--root <dir>      the project (default: the current folder)
--config <file>   its configuration (default: sound-playground.config.ts)
```

## Keys

| Key        | Does                                              |
| ---------- | ------------------------------------------------- |
| `Space`    | Play or stop the open sound                       |
| `↓` `↑`    | Next or previous sound (also `j` `k`)             |
| `L`        | Loop                                              |
| `R`        | Roll a new variation of a sound with chance in it |
| `S`        | Play the snapshot of a sound that changed         |
| `/`        | Search. `#tag` finds a tag                        |
| the screen | Press anywhere on it to play from there           |

Search shows what it found as a page of its own, to play down the list or download as one
ZIP, and its address can be shared: `#/find/%23impact` is every sound tagged `impact`.
