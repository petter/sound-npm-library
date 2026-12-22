# sound-npm-library

Describe sounds in code. A small language for sound effects that renders to WAV files or
plays through Web Audio. No audio files, no dependencies, the same samples everywhere.

```ts
import { mix, noise, sine, slide, vary } from "sound-npm-library";

/** A stone set down on another: a hard, bright click, a little different every time. */
export const click = mix(
  noise().bandpass(3200, 1.4).pluck(0.035).gain(0.5),
  sine(slide(1900, 1700)).pluck(0.05).gain(0.12),
  sine(420).pluck(0.06).gain(0.1),
).tune(vary(1, 0.08));
```

It is written for agents as much as for people: sound is not something code-writing agents
can look up or hear, so the library gives them a vocabulary, checks what they write, and
reports what a sound is like in numbers.

Agents: read [`llms.txt`](./llms.txt) (the whole language on one page) and
[`docs/cookbook.md`](./docs/cookbook.md) (recipes by intent, and what to change for
"brighter", "punchier", "softer").

## Install

```sh
npm install sound-npm-library
```

Node 22.18 or later, any modern browser, Deno, Bun. ESM only.

## Use a sound

A sound is a value. Nothing makes noise until you play or render it.

**In the browser**

```ts no-run
import { createPlayer } from "sound-npm-library/web";

const player = createPlayer();
button.addEventListener("click", () => player.play(click));
```

The player handles what Web Audio makes awkward: the audio context is created on the first
press (browsers require that), mute is remembered, a limiter guards the output, and a sound
with randomness in it plays in one of four variations, picked at random. After ten quiet
seconds (option `suspendAfter`) the player lets go of the audio device, and takes it back
for the next sound. Sounds asked for while the audio starts do not pile up, and a sound
asked for several times at the same moment plays once.

`player.play(sound, { at: 0.3 })` lines a sound up with an animation; `gain` and `pan`
adjust one play. For a notification, `cooldown` makes one chime of several messages, and
`ended` says whether it played, so you can show something when it did not:

```ts no-run
import { chime } from "sound-npm-library";

const ping = chime(); // made once: a second chime() would be another sound

async function onMessage() {
  const { ended } = player.play(ping, { cooldown: 2 }); // at most once in two seconds
  if (!(await ended)) showBadge(); // muted, or no press on the page yet
}
```

In an Electron window no press is needed, but the player waits for one until told otherwise:
call `player.unlock()` at startup.

**To a file**

```ts no-run
import { writeWav } from "sound-npm-library/node";

await writeWav("public/sfx/click.wav", click, { seed: 1 });
```

or from the command line, for every `Sound` a module exports:

```sh
npx sound-npm-library render src/sounds.ts --out public/sfx
```

**Into whatever already plays sound**

| You have                            | Use                                                           |
| ----------------------------------- | ------------------------------------------------------------- |
| `<audio>`, `new Audio(url)`, Howler | `toBlobUrl(sound)` (web) or `toDataUri(sound)`, or a WAV file |
| Web Audio, Tone.js (`Tone.Player`)  | `toAudioBuffer(audioContext, sound)`                          |
| Phaser, Pixi, Three.js, Babylon     | a WAV file, a blob URL, or an `AudioBuffer`                   |
| An Electron window                  | the player, with `player.unlock()` at startup                 |
| React Native, native apps           | a WAV file                                                    |
| Tests, build scripts, your own DSP  | `render(sound)` gives `Float32Array` samples; `toWav` bytes   |

## The language

Two kinds of thing. A **`Signal`** is endless (a source, perhaps with effects). A
**`Sound`** is finite: only a shaper makes one. Only a `Sound` can be placed in time,
rendered or played, so `render(sine(440))` is a type error.

| Group   | Functions                                                                                                                                                       |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sources | `sine(freq)` `triangle(freq)` `saw(freq)` `square(freq)` `noise()` `noise("pink")` `noise("brown")` `silence(seconds)`                                          |
| Shapers | `.pluck(decay, attack?)` `.env({ attack, decay, sustain, hold, release })` `.for(seconds)`                                                                      |
| Effects | `.gain()` `.pan()` `.lowpass(freq, q?)` `.highpass()` `.bandpass()` `.drive()` `.delay(time, { feedback, mix })` `.reverb(mix, { decay, damp })` `.tune(ratio)` |
| Time    | `mix(a, b)` `seq(a, b)` `seq([a, b], { gap })` `.at(seconds)`                                                                                                   |
| Moving  | `slide(from, to)` `curve([[seconds, value], …])` `lfo(rate, { from, to })`                                                                                      |
| Random  | `vary(base, amount)` `rand(min, max)` `pick([a, b], { weights })`                                                                                               |
| Helpers | `hz("C4")` `cents(n)` `semitones(n)` `db(n)`                                                                                                                    |

Units never change: seconds, Hz (or note names like `"C4"`, `"F#3"`), linear gain.

A few rules do most of the work:

- **Chain order is signal order.** `noise().bandpass(3200).pluck(0.04)` filters, then shapes.
- **A sound has a body and a tail.** The body is what its shaper says; reverb and delay add
  a tail. `seq` starts each sound when the previous body ends, so tails overlap.
- **A `slide` takes the whole body** of the sound around it, unless you say
  `slide(a, b, { over: 0.05 })`. In a frequency it moves evenly in pitch, in a level evenly
  in amount.
- **One object, one roll.** `vary(1, 0.08)` is rolled once per render; use the same object
  twice and both places get the same value. Call a recipe twice to get two different ones.
- **Loops and parameters are just TypeScript.** A parametrised sound is a function that
  returns a `Sound`.

Mistakes are caught as early as they can be: by the types (an endless sound where a finite
one is needed, a note name as a gain), then at the call that built the node, with the fix in
the message (`bandpass frequency must be above 0, got 0`), and never silently.

## Hearing without ears

```ts
import { analyze, describe } from "sound-npm-library";

console.log(describe(click));
```

```
length   0.063 s (body 0.063 s, tail 0.000 s), mono, 44100 Hz, seed 0
level    peak -10.6 dBFS, rms -28.2 dBFS
bright   centre 1680 Hz, pitch 444 Hz
bands    sub -87.1 dB | low -76.0 dB | mid -29.1 dB | high -36.5 dB | air -43.8 dB
onsets   0.000 s

time     level     centre   pitch   0 dB = full bar
0.000 s  -23.5 dB  2284 Hz  -       ############
0.021 s  -45.9 dB  899 Hz   444 Hz  #####
0.042 s  -68.3 dB  505 Hz   426 Hz
```

`analyze(sound)` returns the same as data, with warnings for what would go wrong: clipping,
low headroom, clicks at the edges, sounds too quiet or too low to hear. To check an edit
did what was asked ("shorter and darker"), compare with the version before:

```ts no-run
console.log(describe(after, { compare: before }));
// compared with the other
//   length   -0.200 s (shorter)
//   centre   -880 Hz (darker)
```

The same from the command line:

```sh
npx sound-npm-library describe src/sounds.ts            # one line per exported Sound
npx sound-npm-library describe src/sounds.ts#click      # the full report
npx sound-npm-library describe src/sounds.ts --json     # the numbers
```

## The kit

Instruments and effects written with nothing but the language above. Use them, or read
[their source](./src/kit.ts) as examples.

`bell(freq)` `brass(hz)` `click()` `thud()` `whoosh()` `chime(notes)` `coin()` `denied()`
`success()` `explosion()`

Each is levelled to peak at or under −6 dBFS, and none has reverb: add `.reverb()` once,
outermost.

```ts
import { bell, mix } from "sound-npm-library";

/** It is now your turn: two gentle bell notes rising. */
export const yourTurn = mix(bell("G5", { decay: 0.7 }), bell("C6", { decay: 0.9 }).at(0.13))
  .gain(0.5)
  .reverb(0.2);
```

## Good to know

- **Deterministic.** The same sound, seed and sample rate give the same samples: bit for bit
  on one JavaScript engine, within a millionth across engines. `render` uses seed 0 unless
  told otherwise; the player rolls a new seed per variation.
- **Nothing is limited or normalised** by `render`. Samples can pass ±1; `analyze` says so.
  The browser player has a limiter; integer WAV files clip.
- **Cost.** Rendering is fast but not free: a click takes well under a millisecond, a sound
  with a second of reverb a few, a five-second fanfare around 90 ms. `player.preload(...)`
  renders ahead of time.
- **Data.** `sound.toJSON()` gives plain data and `fromJSON()` reads it back, with every
  check applied again. The format may change before 1.0.
- **Not in scope:** live parameter changes while a sound plays, loops, samples, MP3/OGG.

## The playground

[`@sound-npm-library/playground`](../playground) shows every sound of a project on one page:
hear them as you write them, describe them, download them, and test that none changed by
accident.

## Development

See the [README of the repository](../../README.md). The design, and how it was reviewed, is
in [`docs/design.md`](./docs/design.md).
