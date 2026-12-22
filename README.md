# sound-npm-library

Describe sounds in code, hear them as you write them, and keep them from changing by
accident.

```ts
import { mix, noise, sine, slide, vary } from "sound-npm-library";

/** A stone set down on another: a hard, bright click, a little different every time. */
export const click = mix(
  noise().bandpass(3200, 1.4).pluck(0.035).gain(0.5),
  sine(slide(1900, 1700)).pluck(0.05).gain(0.12),
  sine(420).pluck(0.06).gain(0.1),
).tune(vary(1, 0.08));
```

![The playground: a sound that changed, shown over its snapshot](./packages/playground/docs/playground.png)

## What is here

| Folder                                                       | What it is                                                                                                                                                  |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`packages/sound-npm-library`](./packages/sound-npm-library) | The library: a small language for sound effects that renders to WAV files or plays through Web Audio. No audio files, no dependencies.                      |
| [`packages/playground`](./packages/playground)               | `@sound-npm-library/playground`: every sound of a project on one page, to hear, describe and download, with snapshot tests that catch a sound that changed. |
| [`sounds`](./sounds)                                         | The sounds being worked on here: the kit, an arcade set, and every sound of a backgammon game, with their snapshots.                                        |

Agents: read [`llms.txt`](./packages/sound-npm-library/llms.txt) (the whole language on one
page) and the [cookbook](./packages/sound-npm-library/docs/cookbook.md).

## Working on sounds

```sh
pnpm install
pnpm dev          # the playground on the sounds in sounds/, at http://localhost:4400
```

Edit a file in [`sounds/`](./sounds), or the kit in
[`packages/sound-npm-library/src/kit.ts`](./packages/sound-npm-library/src/kit.ts), and the
sound you have open plays again as you save. A new file named `*.sounds.ts` appears by
itself. When a sound is as it should be, accept it in the playground, or:

```sh
pnpm --filter @sound-npm-library/sounds test:update
```

## Development

A pnpm workspace, with [Turborepo](https://turborepo.dev) running each package's scripts in
order and remembering what has not changed.

```sh
pnpm check        # the full gate: format, then build, typecheck and test everywhere, then lint and knip
pnpm test         # every package's tests, the snapshots of sounds/ among them
pnpm test:e2e     # the playground in a real browser (once: pnpm --filter @sound-npm-library/playground exec playwright install chromium)
pnpm build        # the library, the playground, and the playground of sounds/ as a site
pnpm format       # oxfmt
pnpm lint:fix     # oxlint --fix
```

One package at a time: `pnpm --filter sound-npm-library test`, or `pnpm exec turbo run test
--filter=@sound-npm-library/playground`.

The design of the library, and how it was reviewed, is in
[`docs/design.md`](./packages/sound-npm-library/docs/design.md).
