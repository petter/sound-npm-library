/**
 * The player: everything a page needs around Web Audio so that `player.play(sound)` just
 * works. Browsers only let a page make sound once the visitor has pressed something, so the
 * audio context is made on the first press; sounds asked for before then are skipped.
 */

import { assignIds } from "../ids.ts";
import type { AudioData, RenderOptions } from "../render/render.ts";
import { render, toAudio } from "../render/render.ts";
import type { Sound } from "../sound.ts";
import { isSound } from "../sound.ts";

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
}

/** A sound that has been asked to play. */
export interface Playing {
  /** Stops it now. Does nothing if it has finished or never started. */
  stop(): void;
}

const NOTHING: Playing = { stop: () => undefined };
const PRESSES = ["pointerdown", "keydown", "touchend"];
/** How many renders asked for by explicit seed are kept per sound. */
const MOST_SEEDED = 16;

/** The renders kept for one sound. */
interface Pool {
  /** How many variations this sound is worth: one, unless it has randomness in it. */
  readonly size: number;
  readonly variations: AudioData[];
  readonly seeded: Map<number, AudioData>;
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
  private readonly pools = new WeakMap<Sound, Pool>();
  private readonly buffers = new WeakMap<AudioData, AudioBuffer>();
  private readonly listeners = new Set<(muted: boolean) => void>();
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private level: number;
  private isMuted: boolean;
  /**
   * A press has asked the context to start and it has yet to answer. Sounds asked for
   * meanwhile are scheduled anyway: they play as soon as it runs.
   */
  private starting = false;

  constructor(options: PlayerOptions = {}) {
    this.level = options.volume ?? 0.55;
    this.muteKey = options.muteKey === undefined ? "sound-muted" : options.muteKey;
    this.variations = Math.max(1, Math.round(options.variations ?? 4));
    this.fallbackRate = options.sampleRate ?? 48_000;
    // Storage is only looked at where sound can play: on a server, touching it is noise.
    this.isMuted = typeof globalThis.AudioContext === "function" && readMuted(this.muteKey);
    const target = options.unlockOn === undefined ? globalThis.window : options.unlockOn;
    if (target) {
      for (const type of PRESSES)
        target.addEventListener(type, this.unlock, { capture: true, passive: true });
    }
  }

  /** The audio context, once the first press has made it. For connecting other audio to. */
  get context(): AudioContext | null {
    return this.ctx;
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
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(this.isMuted ? 0 : this.level, this.ctx.currentTime, 0.03);
    }
  }

  /** Calls `listener` whenever sound is muted or unmuted. Returns a function that stops it. */
  onMuteChange(listener: (muted: boolean) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private build(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Context = globalThis.AudioContext;
    if (typeof Context !== "function") return null;
    const context = new Context({ latencyHint: "interactive" });
    // A compressor set as a limiter: it only acts when a pile-up of sounds would clip.
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -3;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.1;
    limiter.connect(context.destination);
    const master = context.createGain();
    master.gain.value = this.isMuted ? 0 : this.level;
    master.connect(limiter);
    this.master = master;
    this.ctx = context;
    return context;
  }

  /**
   * Makes and starts the audio context. Runs by itself on every press on `unlockOn` until
   * the context runs: not every press is allowed to start sound (a finger's touch is not,
   * its lift is).
   */
  readonly unlock = (): void => {
    const context = this.build();
    if (!context || context.state === "running") return;
    this.starting = true;
    void context.resume().finally(() => {
      this.starting = false;
    });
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
    return this.ctx?.sampleRate ?? this.fallbackRate;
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
   * Plays a sound. A sound with randomness in it plays a different variation each time.
   * Quietly does nothing while muted, before the first press, or where there is no Web Audio.
   */
  play(sound: Sound, options: PlayOptions = {}): Playing {
    if (!isSound(sound))
      throw new TypeError("play takes a Sound: shape it with .pluck(), .env() or .for()");
    const context = this.ctx;
    if (this.isMuted || !context || !this.master) return NOTHING;
    if (context.state !== "running" && !this.starting) return NOTHING;

    // Fixed before rendering: a render that takes a moment must not push the sound later.
    const when = context.currentTime + Math.max(0, options.at ?? 0);
    const buffer = this.bufferOf(context, this.pickAudio(sound, options.seed));
    const source = context.createBufferSource();
    source.buffer = buffer;
    const { gain = 1, pan = 0 } = options;
    let output: AudioNode = source;
    if (pan !== 0) {
      const panner = context.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      output = output.connect(panner);
    }
    // A native panner is 3 dB down at the centre for mono; the language says unity. Make it up.
    const level = gain * (pan !== 0 && buffer.numberOfChannels === 1 ? Math.SQRT2 : 1);
    if (level !== 1) {
      const node = context.createGain();
      node.gain.value = level;
      output = output.connect(node);
    }
    output.connect(this.master);
    source.start(when);
    return {
      stop: () => {
        try {
          source.stop();
        } catch {
          // Already stopped.
        }
      },
    };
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
