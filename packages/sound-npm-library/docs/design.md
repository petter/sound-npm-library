# Design proposal: a sound DSL as an npm library

Status: **approved by the council and implemented** (round 4: Opus 5.5, Astra 6.2, Muse
Wonder and Gemini Neon all approve). Package name is still a placeholder
(`sound-npm-library`).

## As built

The implementation follows this document. Where it adds to it or leaves something open:

- `Analysis` also carries overall `centroidHz` and `pitchHz`, which `describe({ compare })`
  needs. Levels bottom out at −120 dB, which stands for silence.
- The CLI also takes `--json`, `--rate` and `--bits`.
- The player also exposes `volume` and `context`; `isSignal` is exported next to `isSound`.
- Kit: `bell`, `brass`, `click`, `thud`, `whoosh`, `chime`, `coin`, `denied`, `success`,
  `explosion`.
- Measured at 48 kHz on Node 26 (Apple silicon): a 60 ms click 0.4 ms; a click with a 1.1 s
  room 3.5 ms; a 2.7 s jingle 33 ms; a 5 s fanfare with 20 brass notes 90 ms.
- Band-limiting, measured at 5 kHz: saw and square put 24 dB less power between their
  harmonics than at them (naive: 8 to 10 dB); triangle 30 dB.
- Changed after the implementation was reviewed (Astra 6.2, 7/10, fourteen findings, all
  fixed with a test each): nothing is rendered past the point where a shaper cuts it;
  delay echoes are placed from their own offsets so the output is exactly body + tail long;
  the echo count has no cap, so the tail limit always applies; the fade at the end of a
  tail is applied last, at the root; `analyze` never sums channels before measuring; pitch
  is found at any sample rate and a tone too high to resolve reports none; a random value
  written out as data is checked like one from `rand()`; `toJSON` hands out copies; the
  filter no longer floors Q; odd-sized WAV data is padded; a one-sample `.for()` is silent;
  the player does nothing at all without Web Audio, keeps at most 16 seeded renders per
  sound, and starts a play exactly `at` seconds from now; `new Sound()` and `new Signal()`
  refuse the wrong kind; tool configs are type-checked apart from the core sources. Kit
  `brass` is at gain 0.12 and `thud` at 0.7, for headroom at low pitches and across seeds.
- Changed after the second review pass (Astra 6.2, 8/10, ten findings, all fixed with a
  test each): values, nodes and sounds carry a mark from their builders and are frozen, and
  anything without it is refused (`fromJSON()` is the way in for data), which closes every
  route by which unchecked or changeable data could reach the renderer; every sound is
  exactly `round((body + tail) × rate)` samples long; a part cut off before it starts keeps
  its channel count; thousands of echoes a few samples apart are rendered as a comb filter
  in one pass, and counting them never loops; `1 / Q` cannot overflow; huge `pick` weights
  cannot overflow their sum; the player fixes the start time before it renders.
- Changed after the third pass (Astra 6.2, 8/10, six findings and two minor, all fixed with
  a test each): offsets are rounded against the clock of the node they belong to, so a
  sound is the same samples wherever it is placed and however often (rounding against the
  clock of the whole sound, tried after the second pass, made copies differ); the comb stops
  where the echoes stop; `Sound` and `Signal` objects are frozen and the mark must be their
  own; the inert player stores nothing and tells nobody; the low-headroom warning looks at
  the peak, not its rounded figure.
- Added to the player after the third pass: the audio context is suspended when nothing has
  played for a while (option `suspendAfter`) and resumed by the next sound; sounds that pile
  up while it does not run no longer start all together; a sound repeated at the same moment,
  or within its `cooldown`, plays once; `play()` also returns `ended`, and `stop()` fades; the
  limiter no longer swallows the start of a page's first sound.
  The rules are in section 5; the context and what goes through it are in
  `src/web/output.ts`.
- The kit ceiling of −6 dBFS is hard for the tonal sounds and for `explosion`. For `click`,
  `thud` and `whoosh`, which are noise, it is measured: no seed in a hundred thousand at 8
  to 96 kHz comes within a decibel of it.
- Not yet verified: bit-level agreement across JavaScript engines (only V8 was run). The
  player's tests use a stand-in audio context. What section 5 says of the player was also
  checked on recordings of its output, once, in Playwright's Chromium, WebKit and Firefox on a
  Mac; not in Safari itself, on a phone, on Windows, in Electron, or over Bluetooth.

## 0. Review history

### Changes since round 3

Round 3: 9/10 from all four. Opus, Muse and Gemini approved as written. Astra held one
blocker: `brass(220)` at gain 0.3 peaks at about 1.03, breaking the kit's −6 dBFS ceiling
(Gemini noted the same as non-blocking). Fixed: gain 0.14, the ceiling is stated for default
options and asserted by the render tests (4.9).

Clarifications taken from the round 3 notes, none changing the design: `isSound()` guard for
`fromJSON`; empty `mix`/`seq`/`pick`/`curve` and bad `rand`/`vary`/weights are errors;
non-finite numbers rejected; curve times strictly increasing; one fade rule per shaper; tail
fade `min(10 ms, tail)`; body uses the 1 ms attack floor; `lfo` waves limited to sine and
triangle, exponential swing starts at the geometric mean; delay `mix` adds, reverb `mix`
crossfades; no clamp warning for filters; total length cap; `damp` cutoff clamped; player
limiter settings pinned; player option `delay` renamed `at`; `bitDepth` on every WAV output;
`onMuteChange` returns its unsubscribe.

### Changes since round 2

Round 2: 8/10 from all four, all "approve with changes". No design disagreement was left;
every blocker was an edge case the text got wrong. Fixed:

| Defect                                                                        | Raised by           | Fix                                               |
| ----------------------------------------------------------------------------- | ------------------- | ------------------------------------------------- |
| Delay tail undefined at `feedback: 0`; `time: 0` allowed                      | all four            | echo gains and `n` defined, `time > 0` (4.6, 4.7) |
| "Build-time" checks that need the sample rate, the seed or the finished chain | Astra, Opus, Gemini | three validation stages (4.8)                     |
| Moving and random values could leave a slot's range (`q` through 0)           | Muse, Gemini        | the whole interval is checked at the call (4.8)   |
| `mix`/`pick` of mixed kinds put a time offset inside an endless subtree       | Opus                | all `Signal` or all `Sound` (4.1)                 |
| `drive(0)` was not bypass under the stated formula                            | Opus, Gemini        | `g = amount × 16` (4.7)                           |
| `brass` fixture could emit an unsorted curve                                  | Astra, Muse, Opus   | points derived from the envelope (4.9)            |
| "Will clip in 16-bit" warned on peaks that fit                                | Astra               | "low headroom" vs "clips" (5)                     |
| `preload` before the context exists had no sample rate                        | Gemini              | player `sampleRate` fallback (5)                  |

Also taken from the non-blocking notes, because each closes a gap: bandpass gain, reverb wet
level, `lfo` shape, `env` click at `decay: 0`, option renamed `curve` → `shape`, oscillator
start phase, determinism promise, render options on every output function, per-play pan
parity (stereo pan now follows the Web Audio algorithm), `hz()` helper, pool size with
`noise()`, non-negative times, SSR guard, units of `body`/`tail`, `fromJSON` return type.

### Changes since round 1

Round 1: Opus 5.5 7/10, Astra 6.2 7/10, Muse Wonder 6/10, Gemini Neon 7/10, all "approve
with changes". What changed:

| Topic                  | Round 1                       | Now                                                                         | Asked by                  |
| ---------------------- | ----------------------------- | --------------------------------------------------------------------------- | ------------------------- |
| Duration               | "shaper plus tails"           | every sound has a **body** and a **tail**; rules per node (4.6)             | all                       |
| `.env`                 | "sum of stages" incl. sustain | `sustain` is a level, `hold` is time at it                                  | all                       |
| Endless vs finite      | runtime error                 | `Signal` vs `Sound` in the types, runtime check kept                        | all                       |
| `slide` clock          | "life of enclosing shaper"    | nearest finite node at or above the owner, its body; `over` overrides (4.4) | all, three variants       |
| Random identity        | global `id` counter           | tree-local ids, hashed with the seed; "one object, one roll" (4.5)          | all                       |
| `vary(amount)`         | factor leaf                   | `vary(base, amount)`; params throw when used in arithmetic                  | Opus                      |
| Param kinds            | one `Param`                   | time / frequency / level slots with different allowed values (4.4)          | Astra, Gemini             |
| Limiter in `render`    | on by default                 | **removed from core**; `render` returns true samples, player limits         | Opus, Gemini, Muse, Astra |
| Stereo, pan, Q, clamps | unspecified                   | specified (4.7)                                                             | all                       |
| Filters                | RBJ biquad                    | trapezoidal state-variable filter, linear Q                                 | Opus, Gemini              |
| Player cache           | `(sound, seed)`               | variation pool per sound; renders at `ctx.sampleRate`                       | Opus, Gemini, Astra, Muse |
| `analyze`              | text first                    | structured `analyze()` is primary, `describe()` renders it, compare mode    | all                       |
| Examples               | wrong in places               | rewritten; they become compile-and-render test fixtures                     | all                       |
| Packaging              | not planned                   | subpath exports, `bin`, DOM/Node types per entry, explicit return types     | Astra, Muse, Opus, Gemini |

Cut from v1: audio-rate modulation and `.add()` (4 of 4), CLI `play` (4 of 4), published JSON
Schema (3 of 4), `.repeat()` (plain TypeScript does it without re-roll rules), `.notch()`,
the JS limiter, configurable reverb topology, the "every IR node maps to one Web Audio node"
constraint (now only a guideline: keep the IR high-level).

Council splits and how they were settled:

- **`slide` clock.** Astra: always explicit seconds. Muse: the owning node's duration.
  Opus and Gemini: nearest finite node, explicit override. Taken: Opus/Gemini. Muse's rule
  alone rejects `sine(slide(1900, 1700)).pluck(0.05)` because the oscillator is endless;
  Astra's form is available as `{ over }`.
- **Random identity.** Gemini: no identity sharing, add an `(rng) => Sound` factory. Others:
  keep identity, fix the ids. Taken: identity with tree-local ids. A factory is a second way
  to do the same thing and is not serialisable.
- **`curve` and `lfo`.** Muse: cut both. Kept: the brass port needs a three-point filter
  sweep (`curve`), and `lfo` replaces audio-rate modulation for vibrato, tremolo and sirens.
- **Pan law.** Three asked for equal power, Opus for unity at the centre. Taken: equal power
  normalised so the centre is unity (4.7), which gives both.
- **Default slide curve.** Gemini: linear, because exponential breaks at 0. Others:
  exponential with positive endpoints. Taken: by slot (4.4).
- **`.for` → `.take`** (Muse, non-blocking): kept `.for`; it reads as "for 0.2 seconds".

Not taken, to hold scope: SVG spectrograms, LRU byte cache, seamless loops, oversampled
drive, LUFS, worker rendering.

## 1. Goal

A TypeScript library that lets an agent or a human **describe a sound in code** and then

- play it (browser, Web Audio), or
- save it to a file (WAV), or
- hand it to whatever the host project already uses to play sound.

Sound is not a solved problem for code-writing agents. They can't hear, the Web Audio API
is verbose and fails silently, and the alternative is hunting for licence-clean audio files.

Non-goals for v1: a DAW, live coding, music notation, real-time continuous parameter
control, audio input, samples, loops, sprites, MP3/OGG encoding.

## 2. Prior art

**Where this comes from** — `backgammon-roguelike/src/audio/` (~700 LOC, no audio files):
one `AudioContext` unlocked on first press, master gain → limiter, a shared room reverb, and
four building blocks: `tone` (oscillator + pluck envelope + pitch slide), `burst` (noise →
biquad sweep → envelope), `bell` (inharmonic partials), `brass` (detuned saws → opening
lowpass → held envelope), plus `vary` for per-play variation. Recipes read like
descriptions. But it is imperative and browser-only, unseeded, and untestable.

**How others describe sound**

| Approach                 | Examples                                     | Take                               | Leave                               |
| ------------------------ | -------------------------------------------- | ---------------------------------- | ----------------------------------- |
| Flat parameter vector    | sfxr/jsfxr, ZzFX                             | presets by intent, tiny            | unreadable, fixed architecture      |
| Signal graph, functional | Elementary, Faust, SuperCollider, Kabelsalat | sound = pure value; offline render | steep; unbounded signals            |
| Node graph, imperative   | Web Audio API, Tone.js                       | universal browser runtime          | verbose, stateful, silent failure   |
| Pattern / time DSL       | Strudel, Sonic Pi, MML                       | concise sequencing                 | a second language in strings        |
| Text script for LLMs     | SonicRAG, WavJourney                         | method chains suit LLMs            | tied to samples / generative models |

**How projects play sound** (all servable from rendered samples):

1. Files via `<audio>` / `new Audio(url)` / Howler / use-sound / game engines / React
   Native / Electron → WAV file, Blob URL, data URI.
2. Web Audio directly, Tone.js → `AudioBuffer`.
3. Node, CLIs, tests, build scripts → `Float32Array` samples, WAV bytes.

## 3. Core decisions

**D1. A sound is an immutable value over plain data.** Builders and fluent methods only
construct a tree. `Sound`/`Signal` are thin immutable wrappers; `toJSON()` returns the plain
`SoundIR`, `fromJSON()` validates and wraps it. The IR format may change between minor
versions until 1.0; no schema is published yet.

**D2. One renderer, in pure TypeScript, zero dependencies.** `render(sound)` computes
samples into `Float32Array`s, identically in Node, browsers, workers, Deno and Bun.
Everything else adapts the rendered samples:

```
builders ─► Sound ─► render({ seed, sampleRate }) ─► AudioData { sampleRate, channels[], body, tail }
                                                       ├─► toWav() ─► file / Blob URL / data URI
                                                       ├─► toAudioBuffer(ctx) ─► Web Audio, Tone, engines
                                                       ├─► player.play()            (browser)
                                                       └─► analyze() / describe()   (feedback without ears)
```

No Web Audio node-graph backend in v1 (4 of 4 agree): it needs a native dependency in Node,
differs per browser, and doubles the semantics to keep in sync.

Cost, measured on Node 26 (Apple silicon) with a throwaway prototype: 3-voice 60 ms click
≈ 0.4 ms; 60 saw+filter voices × 3 s ≈ 59 ms; 100 voices × 10 s ≈ 320 ms. The reverb
figure from round 1 measured comb filters, not the reverb specified here, so it is dropped;
step 3 of the plan measures the real one. Known costs: no live parameters, about 1 MB per
3 s of stereo, and a large sound rendered on the main thread at first play (mitigated by
`preload`).

**D3. Three layers, one vocabulary.** Primitives (section 4); a small kit written only with
primitives, which doubles as worked examples; outputs (section 5).

**D4. Built for something that can't hear.** `analyze()` returns numbers, `describe()` turns
them into text, errors carry the fix.

## 4. The language

```ts
import { sine, noise, mix, seq, slide, vary, render, type Sound } from "sound-npm-library";
```

### 4.1 Two types

- **`Signal`** — endless. Sources return it.
- **`Sound`** — finite. Only a shaper turns a `Signal` into a `Sound`.

The two are nominally branded. Effects keep the kind. `mix` and `pick` take **all `Signal`s
or all `Sound`s** and return that kind; mixing kinds is a `tsc` error and a runtime error:
`shape sine(220) first: add .pluck(), .env() or .for()`. `render`, `play`, `toWav`, `seq`
and `.at()` accept only `Sound`, so `render(sine(440))` fails in `tsc`; at runtime (plain
JavaScript, `fromJSON`) it throws `sine(440) never ends: add .pluck(), .env() or .for()`.

It follows that an endless subtree never contains a time offset, and that inside any `Sound`
every node has a finite node at or above it.

### 4.2 Sources → `Signal`, mono

```ts
sine(freq)  triangle(freq)  saw(freq)  square(freq)
noise()  noise("pink")  noise("brown")
silence(seconds)                         // the one source that is a Sound
```

### 4.3 Shapers → `Sound`

```ts
.pluck(decay, attack = 0.003)
.env({ attack = 0.005, decay = 0, sustain = 1, hold = 0, release = 0.05 })
.for(seconds)                            // flat, with 5 ms fades at both ends
```

- `pluck`: linear rise over `attack`, then exponential fall that reaches −60 dB after
  `decay`. Body = `attack + decay`.
- `env`: linear rise to 1 over `attack`; fall to the `sustain` **level** (0..1) over
  `decay`; stay there for `hold` seconds; fall to silence over `release`. Falls are
  exponential (−60 dB of the distance over the stage). Body = `attack + decay + hold +
  release`. `decay: 0` with `sustain < 1` would step and click, so it is an error naming the
  fix (`decay ≥ 0.005`).
- An `attack` under 1 ms counts as 1 ms, in the sound and in the body.
- Ending at exactly zero: `pluck` and `env` fade linearly over their last 5 ms, or their
  last 10% if that is shorter. `.for(t)` fades in and out over `min(5 ms, t / 2)`.
- Every shaper **cuts whatever came before it**: a shaper after `.reverb()` removes the
  tail. Chain order is signal order.
- Shapers also apply to a `Sound`: the new body is the shaper's; a shorter input is silent
  after its own end.

### 4.4 Parameter slots and moving values

Three kinds of slot. A value not allowed in a slot is a type error, and an error at the call
(4.8).

| Slot          | Where                                                                                   | Accepts                                                 |
| ------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| **time**      | `.at`, `.for`, `silence`, `pluck`/`env` stages, `seq` gap, delay `time`, reverb `decay` | number, random                                          |
| **frequency** | oscillator `freq`, filter `freq`                                                        | number (Hz), note name, random, `slide`, `curve`, `lfo` |
| **level**     | `.gain`, `.pan`, filter `q`, `.tune` ratio                                              | number, random, `slide`, `curve`, `lfo`                 |

`.drive` amount, delay `feedback`/`mix` and reverb `mix`/`damp` take number or random.

Note names are `"C4"`, `"F#3"`, `"Bb2"` (A4 = 440 Hz), typed as a template literal, valid
only in frequency slots, including as `slide`/`curve` values and `lfo` bounds there.
`hz("C4")` returns the number, for recipes that do arithmetic on a pitch.

```ts
slide(from, to, { over?, shape? })
curve([[0, 261], [0.06, 1570], [0.5, 650]], { shape? })   // [seconds, value], times strictly increasing
lfo(rate, { from, to, wave = "sine", shape? })            // swings between from and to; wave: "sine" | "triangle"
```

The values inside (`from`, `to`, curve values) may be numbers, random values, or note names
in frequency slots. Times (`over`, curve times, `rate`) are plain numbers. The three are
typed by the kind of value they carry, so `slide("C4", "G4")` is rejected in a level slot.

- **Clock.** A moving value starts at the start of the node whose parameter it is. All
  nodes between an endless source and its shaper start at the same instant (4.1).
- **Span of `slide`.** `over` seconds if given. Otherwise the **body** of the nearest finite
  node at or above that node; one always exists (4.1). `sine(slide(1900, 1700)).pluck(0.05)`
  → the oscillator is endless, the pluck above it is finite → 0.053 s.
  `x.pluck(0.5).lowpass(slide(4000, 400))` → the filter is itself finite → 0.503 s. Tails
  never count. A span of 0 gives `to` throughout. One `slide` object used on several nodes
  takes each node's own span (in `bell(slide(a, b))` every partial glides over its own
  pluck); give `over` to make them agree.
- After its span a `slide` holds `to`. A `curve` holds its first value before its first
  point and its last value after its last point.
- **Shape.** `shape: "exp" | "linear"`. Default is `"exp"` in frequency slots and `"linear"`
  in level slots, for `slide`, `curve` and `lfo` alike (an `lfo` on a pitch swings evenly in
  pitch, not in Hz). `"exp"` needs every value > 0.
- `lfo` `rate` is in Hz; the swing starts at its midpoint, rising. With `"exp"` the midpoint
  is the geometric mean of `from` and `to`.

`.tune(ratio)` multiplies every oscillator frequency and filter frequency beneath it,
including `slide`/`curve` values and `lfo` bounds in those slots. It never touches `lfo`
rates, times, Q or gains. Helpers `cents(n)` and `semitones(n)` return ratios; `db(n)`
returns a linear gain.

### 4.5 Randomness

```ts
vary(base, amount)        // base × (1 ± amount):  vary(1900, 0.08), vary(1, 0.08)
rand(min, max)
pick([a, b, c], { weights? })   // numbers → a random number; Sounds → a Sound
```

- Random values are leaves in the tree, each rolled **once per render**; they are constants
  within it. They may also sit inside `slide`, `curve` and `lfo` (4.4).
- **One object, one roll.** Using the same random object in several places gives the same
  value in each. Calling `vary(...)` twice gives two independent values. The same holds one
  level up: `const c = click(); seq(c, c)` plays the same click twice; `seq(click(),
  click())` plays two different ones. A `noise()` object is likewise one stream, read from
  its start wherever the node is placed; two `noise()` calls are decorrelated.
- `vary` takes a number as its base, not a note name: write `.tune(vary(1, 0.02))`.
- **Ids.** When a tree is rendered or serialised, each distinct random leaf and noise source
  gets a tree-local id: its index in first-visit, depth-first order, walking every branch of
  every `pick` before any is chosen. No global counter, so unrelated code cannot change a
  result, and a sound renders the same after a trip through `toJSON` and `fromJSON`.
  `toJSON` writes the id; leaves sharing an id share identity after `fromJSON`.
- **Value** = `hash(seed, id)` feeding a small PRNG. Same tree + same seed → same samples,
  on any machine. Adding a random leaf earlier in the tree shifts later ids; that is accepted.
- **Order.** `render` first resolves every random leaf (including `pick` over sounds), then
  computes durations, then samples. So durations may depend on the seed.
- Random objects define `Symbol.toPrimitive` to throw: `440 * vary(1, 0.05)` fails with
  `a random value can't be used in arithmetic: write vary(440, 0.05) or .tune(vary(1, 0.05))`.
- `render` defaults to `seed: 0`. The player rolls a new seed per variation.

### 4.6 Time and duration

```ts
mix(a, b, c)                   // together, summed, not normalised
seq(a, b, c)   seq([a, b, c], { gap })   // each starts when the previous body ends
.at(seconds)                   // offset inside the parent
```

Every `Sound` has a **body** (what sequencing sees) and a **tail** (what rings on after),
both in seconds.

| Node                              | Body                 | Tail                      |
| --------------------------------- | -------------------- | ------------------------- |
| shaper, `silence`                 | as in 4.3            | 0                         |
| gain, pan, filter, drive, tune    | child's              | child's                   |
| `.delay(time, { feedback, mix })` | child's              | child's + `time × n`      |
| `.reverb(mix, { decay })`         | child's              | child's + `decay`         |
| `.at(t)`                          | `t` + child's        | child's                   |
| `mix`                             | latest body end      | latest end overall − body |
| `seq`                             | sum of bodies + gaps | latest end overall − body |
| `pick`                            | the chosen one's     | the chosen one's          |

**Delay echoes.** Echo `k ≥ 1` arrives `k × time` after the input with gain
`mix × feedback^(k−1)`. `n` is the number of echoes with gain ≥ 0.001: 0 when `mix < 0.001`;
1 when `feedback` is 0; otherwise `1 + floor(log(0.001 / mix) / log(feedback))`. So a
slapback (`feedback: 0`) keeps its one echo.

The rendered buffer is body + tail long; the last `min(10 ms, tail)` of a tail fades to
zero. Repeats, scatters and conditionals are plain TypeScript; each call to a random builder
is a new roll (4.5).

### 4.7 Effects and DSP contract

```ts
.gain(level)   .pan(-1..1)
.lowpass(freq, q = 0.707)   .highpass(freq, q = 0.707)   .bandpass(freq, q = 1)
.drive(amount)                          // 0..1
.delay(time, { feedback = 0.3, mix = 0.3 })
.reverb(mix, { decay = 1.2, damp = 0.5 })
.tune(ratio)
```

- **Oscillators.** Phase starts at 0 and accumulates per sample, so pitch changes never
  click. Sine and triangle start at zero, rising. Saw and square use PolyBLEP, triangle
  PolyBLAMP. Frequency is clamped to `[0, 0.45 × sampleRate]` per sample.
- **Noise.** White: uniform in [−1, 1). Pink: Kellet's filter. Brown: leaky integrator with
  a DC blocker. Pink and brown are scaled to white's RMS.
- **Filters.** Trapezoidal state-variable filter (Simper), stable under per-sample sweeps.
  Q is linear for every type. Bandpass has unity gain at its centre frequency. Frequency is
  clamped to `[10 Hz, 0.45 × sampleRate]` per sample. Port note: Web Audio's
  lowpass/highpass Q is in dB; linear Q = `10^(dB / 20)`.
- **Drive.** `g = amount × 16`; output `tanh(g·x) / tanh(g)`, and the input unchanged when
  `g < 1e-6`. The curve tends to `x` as `amount` → 0, so there is no jump.
- **Delay.** Per channel. Output = input + echoes as defined in 4.6. Note the two meanings
  of `mix`: in a delay the input stays at full level and `mix` is the level of the first
  echo; in a reverb it is a crossfade.
- **Reverb.** One fixed design: 8-line feedback delay network, Householder feedback matrix,
  line lengths fixed in seconds (so sample rate does not change the sound), per-line gain
  from `decay` as RT60, a one-pole lowpass per line whose cutoff in Hz comes from `damp`
  (0 → 20 kHz, 1 → 1 kHz, never above `0.45 × sampleRate`). Mono or stereo in, stereo out. Output = `(1 − mix)` × dry +
  `mix` × wet, with the wet path calibrated so steady white noise has equal RMS wet and dry
  at the default `decay`.
- **Channels.** Sources are mono. A sound stays mono until `.pan()` or `.reverb()`; `mix`
  of mono and stereo copies the mono into both channels. Other effects run per channel.
- **Pan.** Clamped to [−1, 1] per sample. Mono in: `L = √2·cos θ`, `R = √2·sin θ`,
  `θ = (pan + 1)·π/4`: `.pan(0)` equals not panning, and a hard pan is +3 dB in one channel
  with total power constant. Stereo in: the Web Audio `StereoPannerNode` rule. For
  `pan ≤ 0`: `L' = L + R·cos φ`, `R' = R·sin φ`, `φ = (pan + 1)·π/2`. For `pan > 0`:
  `L' = L·cos φ`, `R' = R + L·sin φ`, `φ = pan·π/2`.
- **Output.** `render({ channels })` defaults to what the sound needs (1 or 2). Forcing 2
  copies mono; forcing 1 takes `(L + R) / 2`.
- **Levels.** Core never limits or normalises. Samples may exceed ±1; `analyze` reports the
  sample peak. `toWav` clips integer formats without comment; warnings come from `analyze`.
- **Determinism.** Same tree, seed and sample rate give bit-identical samples on the same
  JavaScript engine. Across engines `Math.sin`/`tanh`/`exp` may differ in the last bits, so
  the promise there, and in golden tests, is equality within 1e-6.
- **Constants.** Reverb line lengths, the wet calibration, noise filter coefficients and the
  `damp` mapping are fixed in code and pinned by golden tests.

### 4.8 When errors appear

1. **In the editor (`tsc`).** Endless sound where a finite one is needed; mixed kinds in
   `mix`/`pick`; a value kind a slot doesn't accept (a note name as a gain, a `slide` as a
   time).
2. **At the call that builds the node.** Everything knowable there, checked over the
   **whole interval** a value can take: a number is itself; `rand` its min..max; `vary` its
   base × (1 ± amount); `pick` its options; `slide`/`curve` their values; `lfo` its
   `from`..`to`. Rules: every number finite; oscillator `freq` ≥ 0, and a plain number above
   20 kHz is rejected (a typo guard; moving values are clamped instead, see 4); filter
   `freq` > 0; `q` > 0; `tune` > 0; `pan` in [−1, 1]; `drive` in [0, 1]; delay `time` > 0,
   `feedback` in [0, 1), `mix` in [0, 1]; reverb `mix` and `damp` in [0, 1], `decay` > 0;
   every time ≥ 0; `lfo` `rate` ≥ 0; `"exp"` values > 0; curve times strictly increasing;
   `env` as in 4.3 with `sustain` in [0, 1]; `rand` `min ≤ max`; `vary` `amount` in [0, 1);
   `pick` weights ≥ 0 with a positive sum; `mix`, `seq`, `pick` and `curve` not empty.
   So `lowpass(800, lfo(2, { from: -1, to: 2 }))` throws at that line.
3. **At `render`, once randoms are resolved.** Total tail over 10 s
   (`tail is 12.3 s: shorten the reverb decay or add .for()`); total length over
   `maxSeconds` (default 60, a render option); and an endless root for callers who bypassed
   the types.
4. **Never an error: per-sample clamps.** Frequencies that `tune` or a moving value pushes
   past the limits in 4.7 are clamped, since the limit depends on the sample rate and the
   seed. For oscillators `AudioData.warnings` records `frequency clamped at 19845 Hz` and
   `analyze` repeats it. A filter held at its ceiling is simply open, so it does not warn.

### 4.9 Examples (ported from the backgammon code; these are test fixtures)

```ts
type Freq = number | NoteName | Random | Slide | Curve | Lfo; // exported from core
interface BellOptions {
  decay?: number;
  ratios?: readonly number[];
}
interface BrassOptions {
  hold?: number;
  release?: number;
  bright?: number;
}
```

```ts
/** A stone checker set down on another: a hard, bright click. */
export const stone = (loud = 1): Sound =>
  mix(
    noise().bandpass(3200, 1.4).pluck(0.035).gain(0.5),
    sine(slide(1900, 1700)).pluck(0.05).gain(0.12),
    sine(420).pluck(0.06).gain(0.1),
  )
    .tune(vary(1, 0.08))
    .gain(loud);

/** A checker set down on felt-lined wood: a soft, low knock. */
export const felt = (loud = 1): Sound =>
  mix(
    noise().lowpass(900, 1.1).pluck(0.07).gain(0.55),
    sine(slide(190, 120)).pluck(0.09).gain(0.32),
    noise().bandpass(2200, 2).pluck(0.02).gain(0.08),
  )
    .tune(vary(1, 0.08))
    .gain(loud);

/** A struck bell: inharmonic partials, the higher ones dying sooner. Never above −6 dBFS. */
export const bell = (
  freq: Freq,
  { decay = 0.5, ratios = [1, 2.01, 2.76, 4.07, 5.43] }: BellOptions = {},
): Sound => {
  if (ratios.length === 0) throw new RangeError("bell needs at least one ratio");
  const gains = ratios.map((_, i) => 1 / (1 + i * 1.3));
  const scale = 0.5 / gains.reduce((sum, g) => sum + g, 0);
  return mix(
    ...ratios.map((ratio, i) =>
      sine(freq)
        .tune(ratio)
        .pluck(decay / (1 + i * 0.7), 0.002)
        .gain(gains[i]! * scale),
    ),
  );
};

/** A soft brass note: detuned saws through a filter that opens as the note speaks. `freq` in Hz. */
export const brass = (
  freq: number,
  { hold = 0.2, release = 0.5, bright = 6 }: BrassOptions = {},
): Sound => {
  const attack = 0.04;
  const settle = attack + hold + release / 2; // the filter has closed again by here
  const open = Math.min(0.06, settle / 2); // always before `settle`, however short the note
  return mix(saw(freq).tune(cents(-8)), saw(freq), saw(freq).tune(cents(7)))
    .lowpass(
      curve([
        [0, freq * 1.2],
        [open, freq * bright],
        [settle, freq * 2.5],
      ]),
      1.26,
    )
    .env({ attack, hold, release })
    .gain(0.14); // three saws sum to 3 before the filter's resonance
};
// Fixtures: brass(220), brass(hz("C4")), brass(220, { hold: 0, release: 0.04 }).
// The render tests assert each peaks at or under 10 ** (-6 / 20).

/** It is now your turn: two gentle bell notes rising. */
export const yourTurn: Sound = mix(bell("G5", { decay: 0.7 }), bell("C6", { decay: 0.9 }).at(0.13))
  .gain(0.14)
  .reverb(0.2);

/** Every checker thrown up and clattering back down. One reverb, outermost. */
export const clatter = (strength = 1): Sound => {
  const count = Math.round(10 + 6 * strength);
  const loud = Math.min(strength, 1.4);
  return mix(
    ...Array.from({ length: count }, (_, i) =>
      pick([stone(), felt()], { weights: [3, 2] })
        .gain(rand(0.25 * loud, 0.7 * loud))
        .at(rand(0.17, 0.17 + 0.45 * (i / count + 0.4))),
    ),
  ).reverb(0.12);
};
```

Cookbook rules these show: put reverb outermost, once; vary a whole group with one
`.tune(vary(1, x))`; put `.gain()` after `.drive()`, which is loud; kit instruments stay at
or under −6 dBFS with their default options so sums stay predictable, and the render tests
assert that ceiling for every kit export.

## 5. Outputs

```ts
// core (any runtime)
render(sound, { sampleRate = 44100, seed = 0, channels?, maxSeconds = 60 }): AudioData
toWav(audio | sound, { bitDepth = 16 }): Uint8Array      // 16, 24, or 32 (float)
toDataUri(audio | sound, { bitDepth? }): string
analyze(audio | sound): Analysis
describe(audio | sound, { compare? }): string
fromJSON(json): Sound | Signal
isSound(value): value is Sound                           // narrows fromJSON's result

// "sound-npm-library/web"
const player = createPlayer({ volume = 0.55, unlockOn?, muteKey = "sound-muted", variations = 4, sampleRate = 48000, suspendAfter = 10 });
player.play(sound, { at, gain, pan, seed, cooldown });    // `at`: seconds from now; returns { ended, stop }
player.unlock();                                  // what a press does, where none is needed
player.preload(...sounds);
player.muted = true;
const off = player.onMuteChange(fn);              // returns its unsubscribe
toAudioBuffer(ctx, sound | audio): AudioBuffer
toBlobUrl(sound | audio, { bitDepth? }): string

// "sound-npm-library/node"
await writeWav("public/sfx/click.wav", sound, { seed, bitDepth });

// CLI
npx sound-npm-library render src/sounds.ts --out public/sfx    // each exported Sound → .wav
npx sound-npm-library describe src/sounds.ts                   // one table, all exported Sounds
npx sound-npm-library describe src/sounds.ts#yourTurn          // full report for one
```

`AudioData` is `{ sampleRate, channels: Float32Array[], body, tail, seed, warnings }`, with
`body` and `tail` in seconds. Every function that takes `audio | sound` also takes the
render options (`seed`, `sampleRate`, `channels`, `maxSeconds`) and uses them when given a
`Sound`.

**Player.** One `AudioContext`, created and resumed on first press and retried on every
press until it runs; `unlock()` does the same where no press is needed (Electron, at
startup); mute persisted; a gain for each play, then a master gain into a native
`DynamicsCompressorNode` set as a limiter (threshold −3 dB, knee 0, ratio 20, attack 3 ms,
release 100 ms). `unlockOn` defaults to `window` when there is one; without Web Audio (server
rendering) the player is inert and every method is a no-op.

- **Limiter.** Browsers start a compressor as if something loud had just played: at a fifth
  of the level, and fully open only after some 100 ms. The first click of a page was all but
  lost in that. So its attack is 1 s for the first 40 ms, too slow for it to close. Firefox
  runs it only while something comes in, which held back the last 6 ms of every sound until
  the next one, and starts it over when a stereo sound follows a mono one. So it is always
  given silence, and always both channels. That takes 0.02 % of a processor core while the
  context runs, 0.2 % in Firefox. Browsers also give it a makeup gain that nothing turns
  off: everything comes out 1.7 dB louder, at 0.67 of its level with the default `volume`.
- **Rest.** A running context holds the audio device open even in silence, which costs power
  and can disturb the sound of other apps. So it is suspended `suspendAfter` seconds
  (default 10, at least 0.25, `Infinity` = never) after the last sound ended, or after it
  was started for nothing. The next `play()` resumes it, and so does `unlock()`: once a
  press has started a context, browsers let it resume without another. A press alone does
  not: someone typing would hold the device all along. Waking has its price, so the rest
  does not come sooner: it delays the sound by 25 to 30 ms (measured on a Mac's built-in
  speakers), and as Safari and Firefox start no audio while the page is busy, there it also
  waits for the end of the task that asked for the sound. Other audio connected to `context`
  stops at rest too, and needs `suspendAfter: Infinity`. If others resume the context, it is
  let go again after as long; if they suspend it, the next play or press resumes it. A
  context that claims to run while its clock does not move at all, as WebKit's can once it
  was refused the device, is suspended too when a sound is given up, so that the next one
  starts it anew.
- **Waiting.** Sounds asked for while the context does not run are scheduled at once on its
  standing clock. So that a backlog never starts all together, each new sound takes back the
  waiting ones whose moment has passed, 150 ms after they were due; the others are kept, and
  begin `at` seconds after the audio starts. A sound that has not begun 2 s later is given
  up. Timers count this, in steps, and not the clock: work that keeps the page busy holds up
  the timers as it holds up the audio in Safari and Firefox, and must not cost a sound.
  Muting gives up everything that waits. Chromium says that a context runs as soon as it is
  asked to, renders one buffer, and only then waits for the device. That can take seconds:
  when a Mac has just woken up, Chromium itself puts it off by five, going by its source. So
  after each start the clock counts as standing still for its first 10 ms, or for twice the
  context's `baseLatency` if that is more.
- **Repeats.** The same `Sound` object with the same `gain`, `pan` and `seed`, less than
  8 ms (a frame at 120 Hz) from another play of it, plays once: two together would only be
  louder. This goes by the context's clock; sounds that wait for it are compared by their
  `at`, as all of them begin that long after the audio starts. `cooldown` skips a play of
  that `Sound` within so many seconds of another, from start to start, whatever the `gain`,
  `pan` and `seed`. This goes by the page's clock, as the context's stands still at rest.
  The last 16 plays count, except those that were stopped or may never be heard.
- **What `play()` returns.** `{ ended, stop }`. `ended` resolves to `true` when the sound is
  over and did play, also when `stop()` cut it short, and to `false` when it never plays, as
  soon as that is known (muted, no press yet, no Web Audio, taken back, given up). It never
  rejects. `stop()` fades over 15 ms if the sound has begun, takes it back if it has not,
  does nothing once it is over, and may be called detached from its object. The fade begins
  10 ms ahead, or twice the context's `baseLatency` if that is more: the audio thread is
  past the time the page can read, and a fade that begins in its past clicks. It is timed in
  a task of its own, because Firefox's clock stands still during a task. While the context
  does not run, `stop()` cuts the sound off instead, so that `ended` need not wait. A play
  skipped as a repeat returns the `ended` of the one it repeats and a `stop` of its own: a
  sound that several asked for is cut short only once each has stopped it, so that one
  message going away cannot silence another's chime.
- **Level.** `volume` and `muted` are eased while something sounds (time constant 30 ms:
  96 % of the way after 100 ms), and set at once otherwise: on a standing clock an ease
  would wait for the next sound and swallow its start.

Each `Sound` object has a pool of up to `variations` rendered `AudioData` in a `WeakMap`,
filled lazily, one per play until full, then picked at random; a sound with no random
leaves and no `noise()` has a pool of one. `preload` fills pools ahead of time and needs no
context: it renders at `ctx.sampleRate` if the context exists, otherwise at the player's
`sampleRate` option. Each `AudioData` becomes an `AudioBuffer` at its own rate once the
context exists; Web Audio resamples if the device differs. An explicit `seed` always plays
that seed. Parametrised sounds (`knock(speed)`) build a new object per call: each renders on
the spot, and none is a repeat of another.

Per-play `gain` and `pan` use native nodes, so they don't re-render. Per-play `pan` follows
4.7: a `StereoPannerNode`, plus `√2` makeup gain when the buffer is mono, so
`play(s, { pan: 0 })` equals `play(s)` equals `play(s.pan(0))`.

**`analyze` → `Analysis`** (plain data): `seed`, `sampleRate`, `channels`, `body`, `tail`,
`peakDb`, `rmsDb`, `dcOffset`, `clippedSamples`, `onsets[]`, `bands` (energy in dB for
sub < 60, low < 250, mid < 2k, high < 6k, air), `slices[]` of `{ time, levelDb, centroidHz,
pitchHz | null }`, and `warnings[]`. `peakDb` is the sample peak. Warnings: **clips** (
`clippedSamples` > 0, i.e. samples outside ±1, which integer WAV and speakers cut off);
**low headroom** (peak above −1 dBFS but inside ±1); starts or ends away from zero (will
click); nothing above −60 dBFS; DC offset; energy mostly below 40 Hz or above 16 kHz
(inaudible on most speakers); and anything the renderer recorded, such as a clamped
frequency.

**`describe`** renders that as text with an ASCII level envelope. `describe(a, { compare:
b })` prints differences: duration, peak, RMS, bands, pitch. That is the loop for an agent
asked to make something "shorter and darker": edit, describe against the previous version,
check the numbers moved the right way.

**CLI.** Loads `.ts` with Node's own type stripping (Node ≥ 22.18; no path aliases, no
enums, relative imports need their `.ts` extension; a failed import prints that hint).
Exported factories are listed as skipped, with the hint to export a value
(`export const click: Sound = stone()`). `render` and `describe` print `analyze` warnings.

## 6. Agent accessibility

- One way to do each thing; about 35 exported names; audio-textbook words.
- Units fixed: seconds, Hz or note names, linear gain. No milliseconds anywhere.
- Mistakes are caught by `tsc` first (endless sounds, wrong slot), then at build time with
  the fix in the message, never silently.
- `analyze`/`describe`/CLI give a feedback loop without ears.
- Ships `llms.txt` and a cookbook by intent (click, thud, whoosh, chime, error, success,
  explosion) and by adjective ("brighter → raise the filter or add high partials"), with
  target level ranges per intent to check against `analyze`.

## 7. Packaging

- Entries: `.` (core, no platform globals), `./web` (DOM types), `./node` (Node types),
  plus a `bin`. Multi-entry tsdown, `exports` map, checked by the existing publint and attw
  steps.
- Core compiles with `lib: ES2023`, `types: []`. `web` and `node` get their own tsconfig
  with DOM and `@types/node`.
- `isolatedDeclarations` is on: every export has an explicit type.
- `engines.node` moves to `>=22.18` for the CLI.

## 8. Implementation plan (each step a commit)

1. IR types, branded `Signal`/`Sound` wrappers, builders, call-time interval validation
   (4.8), `toJSON`/`fromJSON`.
2. Renderer core: resolve randoms, durations, oscillators, noise, shapers, gain, `mix`,
   `seq`, `.at`, `slide`/`curve`/`lfo`, `tune`.
3. Effects: filters, pan and channels, drive, delay, reverb; measure render cost.
4. WAV encoder, `toDataUri`, `/node` `writeWav`.
5. `analyze` / `describe` with compare.
6. `/web`: `createPlayer`, `toAudioBuffer`, `toBlobUrl`.
7. Kit: `bell`, `brass`, eight effect recipes; the examples in 4.9 and a port of the
   backgammon sounds as compile-and-render tests.
8. CLI (`render`, `describe`), README, `llms.txt`, cookbook.
