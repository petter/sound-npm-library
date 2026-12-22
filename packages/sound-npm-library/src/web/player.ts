/**
 * The player: everything a page needs around Web Audio so that `player.play(sound)` just
 * works. Browsers only let a page make sound once the visitor has pressed something, so the
 * audio context is made on the first press; sounds asked for before then are skipped. How
 * that context starts, rests and plays is in `output.ts`.
 */

import { assignIds } from "../ids.ts";
import type { AudioData, RenderOptions } from "../render/render.ts";
import { render, toAudio } from "../render/render.ts";
import type { Sound } from "../sound.ts";
import { isSound } from "../sound.ts";
import { Output, pageTime, type Playing, type Voice } from "./output.ts";

export interface PlayerOptions {
  /** Master level, 0 to 1. Default 0.55. */
  readonly volume?: number;
  /** Where to listen for the first press. Default `window`; `null` to call `unlock()` yourself. */
  readonly unlockOn?: EventTarget | null;
  /** `localStorage` key that remembers mute. Default `"sound-muted"`; `null` to not remember. */
  readonly muteKey?: string | null;
  /** How many different renders to keep of a sound that has randomness in it. Default 4. */
  readonly variations?: number;
  /** Sample rate used for `preload` before the audio context exists. Default 48000. */
  readonly sampleRate?: number;
  /**
   * Seconds without a sound after which the audio device is let go, until the next one. Default
   * 10. Held open, it keeps a Mac awake and can disturb the sound of other apps. Taking it back
   * delays a sound by some 30 ms, in Safari and Firefox until the page is done with the task at
   * hand. `Infinity` never lets go.
   */
  readonly suspendAfter?: number;
}

export interface PlayOptions {
  /** Seconds from now, to line a sound up with an animation. Default 0. */
  readonly at?: number;
  /** Level of this play, on top of the sound's own. Default 1. */
  readonly gain?: number;
  /** Position of this play, −1 (left) to 1 (right). Default 0. */
  readonly pan?: number;
  /** Play exactly this roll of the sound's random values instead of a variation. */
  readonly seed?: number;
  /**
   * Skips this play if the same `Sound` starts within so many seconds of it: for one chime when
   * several messages arrive. Default 0. Whatever it is, a play within 8 ms of another with the
   * same `gain`, `pan` and `seed` is skipped: together they would only be louder.
   */
  readonly cooldown?: number;
}

const NOTHING: Playing = { ended: Promise.resolve(false), stop: () => undefined };
const PRESSES = ["pointerdown", "keydown", "touchend"];
/** Plays of a sound closer than this, in seconds, are heard as one: a frame at 120 Hz. */
const TOGETHER = 0.008;
/** How many renders asked for by explicit seed are kept per sound. */
const MOST_SEEDED = 16;
/** How many plays of a sound are remembered, to tell a repeat by. */
const MOST_RECENT = 16;

/** The renders kept for one sound. */
interface Pool {
  /** How many variations this sound is worth: one, unless it has randomness in it. */
  readonly size: number;
  readonly variations: AudioData[];
  readonly seeded: Map<number, AudioData>;
}

/** A play of a sound, to tell a repeat by. */
interface Play {
  readonly voice: Voice;
  readonly at: number;
  readonly gain: number;
  readonly pan: number;
  readonly seed: number | undefined;
}

function readMuted(key: string | null): boolean {
  if (key === null) return false;
  try {
    return globalThis.localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

export class Player {
  private readonly muteKey: string | null;
  private readonly variations: number;
  private readonly fallbackRate: number;
  private readonly suspendAfter: number;
  private readonly pools = new WeakMap<Sound, Pool>();
  private readonly buffers = new WeakMap<AudioData, AudioBuffer>();
  private readonly recent = new WeakMap<Sound, readonly Play[]>();
  private readonly listeners = new Set<(muted: boolean) => void>();
  private output: Output | null = null;
  private level: number;
  private isMuted: boolean;

  constructor(options: PlayerOptions = {}) {
    this.level = options.volume ?? 0.55;
    this.muteKey = options.muteKey === undefined ? "sound-muted" : options.muteKey;
    this.variations = Math.max(1, Math.round(options.variations ?? 4));
    this.fallbackRate = options.sampleRate ?? 48_000;
    this.suspendAfter = options.suspendAfter ?? 10;
    // Storage is only looked at where sound can play: on a server, touching it is noise.
    this.isMuted = typeof globalThis.AudioContext === "function" && readMuted(this.muteKey);
    const target = options.unlockOn === undefined ? globalThis.window : options.unlockOn;
    if (target) {
      for (const type of PRESSES)
        target.addEventListener(type, this.pressed, { capture: true, passive: true });
    }
  }

  /**
   * The audio context, once the first press has made it. For connecting other audio to: make
   * the player with `suspendAfter: Infinity` then, or that audio stops when the player rests.
   * If others suspend it, the next play or press resumes it.
   */
  get context(): AudioContext | null {
    return this.output?.context ?? null;
  }

  /** Whether sound is off. Setting it is remembered across visits. */
  get muted(): boolean {
    return this.isMuted;
  }

  set muted(next: boolean) {
    // Where there is no Web Audio (a server), nothing is stored and nobody is told.
    if (typeof globalThis.AudioContext !== "function") return;
    this.isMuted = next;
    if (this.muteKey !== null) {
      try {
        globalThis.localStorage.setItem(this.muteKey, next ? "1" : "0");
      } catch {
        // Private mode or blocked storage: muting still holds for this visit.
      }
    }
    if (next) this.output?.dropWaiting();
    this.applyLevel();
    for (const listener of this.listeners) listener(next);
  }

  /** Master level, 0 to 1. */
  get volume(): number {
    return this.level;
  }

  set volume(next: number) {
    this.level = Math.max(0, next);
    this.applyLevel();
  }

  private applyLevel(): void {
    this.output?.setLevel(this.isMuted ? 0 : this.level);
  }

  /** Calls `listener` whenever sound is muted or unmuted. Returns a function that stops it. */
  onMuteChange(listener: (muted: boolean) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Makes and starts the audio context. Runs by itself on every press on `unlockOn` until
   * the context runs: not every press is allowed to start sound (a finger's touch is not,
   * its lift is). Call it at startup where no press is needed, as in Electron.
   */
  readonly unlock = (): void => {
    if (typeof globalThis.AudioContext !== "function") return;
    this.output ??= new Output(this.isMuted ? 0 : this.level, this.suspendAfter);
    this.output.wake();
  };

  private readonly pressed = (): void => {
    if (!this.output?.resting) this.unlock();
  };

  private poolOf(sound: Sound): Pool {
    let pool = this.pools.get(sound);
    if (!pool) {
      const size = assignIds(sound.ir).size > 0 ? this.variations : 1;
      pool = { size, variations: [], seeded: new Map() };
      this.pools.set(sound, pool);
    }
    return pool;
  }

  private rate(): number {
    return this.context?.sampleRate ?? this.fallbackRate;
  }

  private renderNew(sound: Sound, pool: Pool): AudioData {
    const audio = render(sound, {
      seed: Math.floor(Math.random() * 4_294_967_296),
      sampleRate: this.rate(),
    });
    pool.variations.push(audio);
    return audio;
  }

  private pickAudio(sound: Sound, seed: number | undefined): AudioData {
    const pool = this.poolOf(sound);
    if (seed !== undefined) {
      let audio = pool.seeded.get(seed);
      if (!audio) {
        audio = render(sound, { seed, sampleRate: this.rate() });
        pool.seeded.set(seed, audio);
        // Keep only the most recent few: a caller passing a new seed every time must not fill memory.
        const oldest = pool.seeded.keys().next();
        if (pool.seeded.size > MOST_SEEDED && !oldest.done) pool.seeded.delete(oldest.value);
      }
      return audio;
    }
    if (pool.variations.length < pool.size) return this.renderNew(sound, pool);
    return (
      pool.variations[Math.floor(Math.random() * pool.variations.length)] ??
      this.renderNew(sound, pool)
    );
  }

  /**
   * Renders sounds ahead of time, so the first play of each costs nothing. Works before the
   * first press: there is no audio context yet, and none is needed.
   */
  preload(...sounds: Sound[]): void {
    // Where there is no Web Audio (a server), nothing will ever play: do nothing at all.
    if (typeof globalThis.AudioContext !== "function") return;
    for (const sound of sounds) {
      if (!isSound(sound)) throw new TypeError("preload takes Sounds");
      const pool = this.poolOf(sound);
      while (pool.variations.length < pool.size) this.renderNew(sound, pool);
    }
  }

  private bufferOf(context: AudioContext, audio: AudioData): AudioBuffer {
    let buffer = this.buffers.get(audio);
    if (!buffer) {
      buffer = toAudioBuffer(context, audio);
      this.buffers.set(audio, buffer);
    }
    return buffer;
  }

  /**
   * Plays a sound. One with randomness in it plays in one of its `variations`, at random.
   * Quietly does nothing while muted, before the first press, or where there is no Web Audio:
   * `ended` tells. For a repeat that is skipped, it tells about the play that it repeats.
   */
  play(sound: Sound, options: PlayOptions = {}): Playing {
    if (!isSound(sound))
      throw new TypeError("play takes a Sound: shape it with .pluck(), .env() or .for()");
    const { output } = this;
    if (this.isMuted || !output) return NOTHING;
    const { gain = 1, pan = 0, seed, cooldown = 0 } = options;
    const at = Math.max(0, options.at ?? 0);
    // Fixed before rendering: a render that takes a moment must not push the sound later.
    const when = output.context.currentTime + at;
    const due = pageTime() + at;

    const plays = (this.recent.get(sound) ?? []).filter(
      ({ voice }) => !voice.cancelled && !voice.overdue,
    );
    const repeated = plays.findLast((play) => {
      const same = play.gain === gain && play.pan === pan && play.seed === seed;
      // All that waits for the audio begins `at` seconds after it starts, whenever asked for.
      const apart = play.voice.waiting ? at - play.at : when - play.voice.begins;
      return (same && Math.abs(apart) < TOGETHER) || Math.abs(due - play.voice.due) < cooldown;
    });
    if (repeated) return repeated.voice.hold();

    // Before the render: Chromium starts the audio meanwhile. After it, the sound would be late.
    output.wake();
    const buffer = this.bufferOf(output.context, this.pickAudio(sound, seed));
    const voice = output.play(buffer, { when, due, gain, pan });
    this.recent.set(sound, [...plays, { voice, at, gain, pan, seed }].slice(-MOST_RECENT));
    return voice.hold();
  }
}

/**
 * Turns a sound, or rendered audio, into a Web Audio `AudioBuffer`: for an
 * `AudioBufferSourceNode`, Tone.js, Howler, or a game engine's sound system. A sound is
 * rendered at the context's sample rate.
 */
export function toAudioBuffer(
  context: BaseAudioContext,
  input: Sound | AudioData,
  options: RenderOptions = {},
): AudioBuffer {
  const audio = toAudio(input, { sampleRate: context.sampleRate, ...options });
  const frames = Math.max(1, audio.channels[0]?.length ?? 0);
  const buffer = context.createBuffer(Math.max(1, audio.channels.length), frames, audio.sampleRate);
  audio.channels.forEach((channel, index) => {
    buffer.getChannelData(index).set(channel);
  });
  return buffer;
}

/**
 * Makes a player. One per page is enough.
 *
 * ```ts
 * const player = createPlayer();
 * button.onclick = () => player.play(click);
 * ```
 */
export function createPlayer(options: PlayerOptions = {}): Player {
  return new Player(options);
}
