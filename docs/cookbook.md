# Cookbook

Recipes to start from, and what to change when someone says "make it brighter". Every block
here is run by the test suite.

```ts
import {
  bell,
  brass,
  hz,
  lfo,
  mix,
  noise,
  seq,
  semitones,
  sine,
  slide,
  square,
  triangle,
  vary,
} from "sound-npm-library";
```

## How a sound is built

Most effects are two or three layers, each a source, a filter, a shaper and a level:

- **a transient**: filtered noise, 10 to 40 ms. This is the "t" or "k" of the sound;
- **a body**: a tone, often sliding down a little. This is its pitch and size;
- **a ring or tail**: a bell, a longer decay, or reverb. This is the space and material.

Then vary the whole thing a little so it is never the same twice, and put reverb on last.

## By intent

### Click, tap, tick

Hard and bright: short noise high up, a small tone under it.

```ts
const tick = mix(
  noise().bandpass(3200, 1.4).pluck(0.035).gain(0.35),
  sine(slide(1900, 1700)).pluck(0.05).gain(0.1),
).tune(vary(1, 0.08));
```

### Thud, knock, footstep

Soft and low: noise with the highs removed, a tone that falls.

```ts
const knock = mix(
  noise().lowpass(900).pluck(0.07).gain(0.4),
  sine(slide(190, 120)).pluck(0.09).gain(0.25),
).tune(vary(1, 0.08));
```

### Pop, blip, bubble

One tone sliding up fast.

```ts
const pop = sine(slide(400, 900)).pluck(0.07).gain(0.4);
```

### Whoosh, swish, swipe

Noise through a band that moves. Rising leaves, falling arrives. A slow attack makes air.

```ts
const swish = noise("pink")
  .bandpass(slide(500, 5000), 1.2)
  .env({ attack: 0.2, release: 0.15 })
  .gain(0.5);
```

### Chime, sparkle, notification

Bells a few hundredths of a second apart, in a room. Rising feels good, falling feels final.

```ts
const sparkle = mix(bell("C6"), bell("E6").at(0.07), bell("G6").at(0.14)).gain(0.6).reverb(0.2);
```

### Success, confirm, level up

A rising major shape: root, third, fifth. Hold the last note.

```ts
const yes = seq(sine("C5").pluck(0.12), sine("E5").pluck(0.12), sine("G5").pluck(0.4))
  .gain(0.3)
  .reverb(0.15);
```

### Error, denied, wrong

Low, short, falling, twice. No reverb: it should feel closed.

```ts
const no = mix(
  triangle(slide(210, 180)).pluck(0.08),
  triangle(slide(160, 140)).pluck(0.1).at(0.09),
).gain(0.35);
```

### Coin, pickup, power-up

Square waves and slides are the sound of old consoles.

```ts
const pickup = seq(square("B5").for(0.07), square("E6").pluck(0.35)).lowpass(6000).gain(0.3);
const powerUp = square(slide("C4", "C6"))
  .lowpass(5000)
  .env({ attack: 0.01, hold: 0.35, release: 0.1 })
  .gain(0.2);
```

### Laser, zap

A fast fall from high to low.

```ts
const zap = square(slide(1800, 200)).lowpass(4000).pluck(0.18).gain(0.25);
```

### Explosion, impact, boom

A crack, a tone falling into the floor, and a rumble that closes as it dies. Drive glues
them; drive is loud, so the gain comes after it.

```ts
const boom = mix(
  noise().highpass(1500).pluck(0.08).gain(0.4),
  sine(slide(140, 35)).pluck(0.6).gain(0.9),
  noise("brown").lowpass(slide(2500, 150)).pluck(1.2).gain(0.5),
)
  .drive(0.25)
  .gain(0.45);
```

### Alarm, siren, wobble

An `lfo` on the pitch.

```ts
const alarm = sine(lfo(4, { from: 600, to: 900, wave: "triangle" }))
  .env({ hold: 1, release: 0.1 })
  .gain(0.3);
```

### Fanfare, sting

Brass notes placed in time. `brass` takes Hz, so name notes with `hz()`.

```ts
const fanfare = mix(
  brass(hz("C4"), { hold: 0.1, release: 0.2 }),
  brass(hz("E4"), { hold: 0.1, release: 0.2 }).at(0.15),
  brass(hz("G4"), { hold: 0.5, release: 0.8 }).at(0.3),
  brass(hz("C5"), { hold: 0.5, release: 0.8 }).at(0.3),
).reverb(0.2);
```

## By adjective

What to change, and which number in `describe()` should move.

| Asked for                     | Change                                                                               | Check                         |
| ----------------------------- | ------------------------------------------------------------------------------------ | ----------------------------- |
| brighter, crisper, sharper    | raise filter frequencies; `saw`/`square` for `sine`; add a high noise layer          | `centre` up, `high`/`air` up  |
| darker, duller, muffled       | add or lower a `.lowpass()`; `sine`/`triangle` for `saw`                             | `centre` down                 |
| punchier, snappier, tighter   | attack 0.001 to 0.003; shorter decays; add a noise transient; add a falling low tone | first slice louder, shorter   |
| softer, gentler, smoother     | attack 0.01 to 0.05; lower gain; lowpass; drop the noise layer                       | `peak` down, `centre` down    |
| bigger, heavier, deeper       | add `sine(slide(150, 50))`; longer decay; `.reverb()`; a little `.drive()`           | `low` up, longer              |
| smaller, lighter, tinier      | `.highpass(500)`; shorter; `.tune(semitones(7))`                                     | `low` down, shorter           |
| higher / lower                | `.tune(semitones(n))` on the whole sound                                             | `pitch`                       |
| longer / shorter              | decay, `hold`, or `.for()`                                                           | `length`                      |
| louder / quieter              | final `.gain()`; 2× is +6 dB                                                         | `peak`, `rms`                 |
| metallic, glassy              | `bell()`, or a narrow `.bandpass(freq, 8)` on noise                                  | `pitch` appears, `high` up    |
| wooden, hollow                | `triangle` with lowpassed noise; decay 0.05 to 0.1                                   | `mid` dominant                |
| retro, 8-bit, arcade          | `square`, fast `slide`s, `seq` of short notes, no reverb                             | `tail` is 0                   |
| distant, spacious, dreamy     | `.reverb(0.3)` or more; `.lowpass()`; lower gain                                     | `tail` up                     |
| closer, drier, tighter        | less or no reverb                                                                    | `tail` down                   |
| harsher, angrier, dirtier     | `.drive(0.3)` then `.gain()`; `saw`; higher `q`                                      | `centre` up, `rms` up         |
| wobbly, sci-fi, alien         | `lfo` on a frequency or on a filter                                                  | `pitch` differs across slices |
| more natural, less repetitive | `.tune(vary(1, 0.08))` on the whole sound; `rand` on gains and `.at()`               | differs between seeds         |

A whole sound moves in pitch with one `.tune()`:

```ts
const higherTick = tick.tune(semitones(5));
```

## Levels

`mix` adds levels and nothing is turned down for you, so give every layer a gain.

| Kind of sound                         | Peak to aim for |
| ------------------------------------- | --------------- |
| Small interface sounds: ticks, hovers | −18 to −12 dBFS |
| Notifications, chimes, pickups        | −14 to −8 dBFS  |
| Impacts, explosions, fanfares         | −9 to −6 dBFS   |

Kit sounds stay at or under −6 dBFS. Pink and brown noise are as loud as white on average
but peak higher: start them at `.gain(0.4)`.

## Rules of thumb

- Reverb once, outermost. Never inside a recipe that gets repeated.
- Gain after drive.
- Most interface sounds are under 0.3 s. If `length` says 1.2 s for a click, a tail is the cause.
- Phone speakers play little below 250 Hz. A sound that lives only in `sub` and `low` needs
  a mid layer or a noise transient to be heard there.
- Sounds that often play together should not all peak at −6 dBFS.
- A falling pitch reads as landing, closing, failing. A rising pitch reads as lifting,
  opening, succeeding.
