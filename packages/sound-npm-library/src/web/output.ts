/**
 * The way from the player to the speakers: the audio context, the level and limiter every
 * sound goes through, and the sounds on their way. A context that runs holds the audio device
 * open even in silence, so this one runs only while there is something to hear, and for a
 * while after.
 */

/** Seconds in each of the two timers after which the moment of a sound has passed: see `watch`. */
const STEP = 0.075;
/** Seconds a sound may wait on after that for the audio to start, before it is given up. */
const PATIENCE = 2;
/** Seconds a stopped sound takes to fade. Cut off at once, it would click. */
const FADE = 0.015;
/** The least time, in seconds, the context runs on: what is rendered has yet to reach the ear. */
const RING_OUT = 0.25;
/** The first seconds of a context, in which its limiter is kept from closing: see `makeLimiter`. */
const OPENING = 0.04;
/** The longest a timer can wait, in milliseconds. Asked to wait longer, it fires too soon. */
const LONGEST_TIMER = 2 ** 31 - 1;

const ignore = (): void => undefined;

/** The page's clock, in seconds. The context's own stands still while it is suspended. */
export function pageTime(): number {
  return performance.now() / 1000;
}

/** How far, in seconds, a context may have rendered ahead of its clock, or of a device yet to start. */
function ahead({ baseLatency }: AudioContext): number {
  return Math.max(0.01, 2 * baseLatency);
}

/** A sound that has been asked to play. */
export interface Playing {
  /**
   * Resolves once the sound is over: to `true` if it played, even if `stop()` cut it short, and
   * to `false` if it did not, as soon as that is known. It never rejects.
   */
  readonly ended: Promise<boolean>;
  /**
   * Stops it now, with a fade too short to notice, or takes it back if it has not begun. Where
   * a repeat was skipped, several share one sound: it is cut short only once all of them have
   * stopped it.
   */
  readonly stop: () => void;
}

/** When and how to play a buffer. */
interface Cue {
  /** When it starts, by the context's clock. */
  readonly when: number;
  /** The same moment by the page's clock. */
  readonly due: number;
  readonly gain: number;
  readonly pan: number;
}

/** One sound on its way to the speakers. */
export class Voice {
  readonly ended: Promise<boolean>;
  /** When it begins, by the context's clock, and by the page's. */
  readonly begins: number;
  readonly due: number;
  /** Whether it was stopped, or taken back before it played. */
  cancelled = false;
  /** Whether its moment has passed. */
  passed = false;
  private over = false;
  private holds = 0;
  private settle: (played: boolean) => void = ignore;
  private readonly output: Output;
  private readonly source: AudioBufferSourceNode;
  private readonly fader: GainNode;
  /** What `Output.now` was when this was scheduled. */
  private readonly asked: number;

  constructor(output: Output, buffer: AudioBuffer, cue: Cue) {
    const { context } = output;
    this.output = output;
    this.asked = output.now;
    // The moment asked for may be past: the render came in between.
    this.begins = Math.max(cue.when, context.currentTime);
    this.due = Math.max(cue.due, pageTime());

    this.source = context.createBufferSource();
    this.source.buffer = buffer;
    let last: AudioNode = this.source;
    if (cue.pan !== 0) {
      const panner = context.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, cue.pan));
      last = last.connect(panner);
    }
    // A native panner is 3 dB down at the centre for mono; the language says unity. Make it up.
    const makeup = cue.pan !== 0 && buffer.numberOfChannels === 1 ? Math.SQRT2 : 1;
    this.fader = context.createGain();
    this.fader.gain.value = cue.gain * makeup;
    last.connect(this.fader).connect(output.master);

    this.ended = new Promise((resolve) => {
      this.settle = resolve;
    });
    this.source.addEventListener("ended", () => this.finish(true));
    this.source.start(cue.when);
  }

  /** Whether the context has stood still since this was asked for, so that none of it was heard. */
  get waiting(): boolean {
    return this.output.now === this.asked;
  }

  /** Whether it waits though its moment has passed. */
  get overdue(): boolean {
    return this.passed && this.waiting;
  }

  /** Whether the context has got to it. */
  get begun(): boolean {
    return this.output.now > this.begins;
  }

  /** What one who asked for this sound gets. It stops once all of them have stopped it. */
  hold(): Playing {
    this.holds += 1;
    let held = true;
    const stop = (): void => {
      if (!held) return;
      held = false;
      this.holds -= 1;
      if (this.holds === 0) this.stop();
    };
    return { ended: this.ended, stop };
  }

  private stop(): void {
    if (this.over) return;
    this.cancelled = true;
    // The fade is timed in a task of its own: Firefox's clock stands still during a task, and a
    // fade that begins in the past begins midway, with a click.
    if (this.begun) setTimeout(() => this.fade());
    else this.drop();
  }

  private fade(): void {
    const { context } = this.output;
    if (context.state !== "running") {
      // There is nothing to fade, and no telling when it would be over.
      this.drop();
      return;
    }
    const from = context.currentTime + ahead(context);
    const { gain } = this.fader;
    gain.setValueAtTime(gain.value, from);
    gain.linearRampToValueAtTime(0, from + FADE);
    this.source.stop(from + FADE);
  }

  /** Cuts it off at once: for a sound that is not heard now. */
  drop(): void {
    this.cancelled = true;
    this.source.stop();
    this.finish(this.begun);
  }

  private finish(played: boolean): void {
    if (this.over) return;
    this.over = true;
    this.settle(played);
    this.output.forget(this);
  }
}

/**
 * A compressor set as a limiter: it holds back what passes −3 dB, as a pile-up of sounds does.
 * It also makes everything 1.7 dB louder: a makeup gain that browsers add and nothing turns off.
 */
function makeLimiter(context: AudioContext): AudioNode {
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = -3;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.release.value = 0.1;
  // Browsers start it as if something loud had just played, and the first sound of a page would
  // lose its start. With a slow attack it does not close before it knows better.
  limiter.attack.value = 1;
  limiter.attack.setValueAtTime(0.003, OPENING);
  // Firefox runs it only while it is given something, and would hold back the last 6 ms of every
  // sound until the next. It would also start it over when a stereo sound follows a mono one. So
  // it is always given silence, and always both channels.
  limiter.channelCountMode = "explicit";
  const silence = context.createConstantSource();
  silence.offset.value = 0;
  silence.connect(limiter);
  silence.start();
  return limiter;
}

/** A player's audio context, and what its sounds go through. */
export class Output {
  readonly context: AudioContext;
  /** The level of everything. */
  readonly master: GainNode;
  /**
   * Whether the context is suspended, or about to be, because nothing was playing. The next
   * sound ends that. A press does not: someone typing would hold the device all along.
   */
  resting = false;
  /** The context's time when it last began to start. */
  private woken = 0;
  private readonly suspendAfter: number;
  private readonly voices = new Set<Voice>();
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(level: number, suspendAfter: number) {
    this.suspendAfter = suspendAfter;
    this.context = new AudioContext({ latencyHint: "interactive" });
    this.master = this.context.createGain();
    this.master.gain.value = level;
    this.master.connect(makeLimiter(this.context)).connect(this.context.destination);
    this.context.addEventListener("statechange", () => {
      // It runs again without having been asked to here: others may resume it too.
      if (this.context.state === "running") this.resting = false;
      this.restLater();
    });
  }

  /** Whether the context runs, by what it says. About to be suspended, it may still say so. */
  private get awake(): boolean {
    return this.context.state === "running" && !this.resting;
  }

  /**
   * The context's time, to tell by what still waits for the audio. It counts as standing still
   * until the device has started: Chromium says that it runs as soon as it is asked to, renders
   * one buffer, and only then waits for the device.
   */
  get now(): number {
    const { currentTime } = this.context;
    return currentTime - this.woken > ahead(this.context) ? currentTime : this.woken;
  }

  /** Starts or resumes the context. If the browser refuses, the next sound or press asks again. */
  wake(): void {
    if (this.awake) return;
    this.resting = false;
    // As `now` has it: asked for a second time, the context may have rendered its first buffer.
    this.woken = this.now;
    this.context.resume().catch(ignore);
  }

  private rest(): void {
    this.resting = true;
    this.context.suspend().catch(ignore);
  }

  /** Suspends the context once nothing has played for a while. */
  private restLater(): void {
    clearTimeout(this.timer);
    const wait = Math.max(RING_OUT, this.suspendAfter) * 1000;
    if (wait > LONGEST_TIMER) return;
    this.timer = setTimeout(() => {
      if (this.voices.size === 0 && this.awake) this.rest();
    }, wait);
  }

  /**
   * Sets the level of everything. Eased while something sounds, and at once otherwise: on a
   * clock that stands still, easing would wait for the next sound and swallow its start.
   */
  setLevel(level: number): void {
    const { currentTime } = this.context;
    const { gain } = this.master;
    const sounding = this.awake && [...this.voices].some((voice) => voice.begun);
    if (sounding) gain.setTargetAtTime(level, currentTime, 0.03);
    else gain.setValueAtTime(level, currentTime);
  }

  /** Takes back every sound that waits for the context. */
  dropWaiting(): void {
    for (const voice of this.voices) if (voice.waiting) voice.drop();
  }

  /**
   * Plays a buffer, in place of the sounds that still wait though their moment has passed: when
   * the context runs, all that wait start together and add up.
   */
  play(buffer: AudioBuffer, cue: Cue): Voice {
    for (const voice of this.voices) if (voice.overdue) voice.drop();
    const voice = new Voice(this, buffer, cue);
    this.voices.add(voice);
    this.watch(voice);
    return voice;
  }

  /** A sound says that it is over. */
  forget(voice: Voice): void {
    this.voices.delete(voice);
    this.restLater();
  }

  /**
   * Notes when the moment of a sound has passed, and gives it up if it has not begun a while
   * after. Timers tell, and not the clock: while the page is busy no timer fires, and Safari
   * and Firefox do not start the audio then either. Two in a row: one that came due meanwhile
   * fires as soon as the page is free, and the second gives the audio time to start.
   */
  private watch(voice: Voice): void {
    const pass = (): void => {
      voice.passed = true;
      const { awake } = this;
      setTimeout(() => {
        if (!voice.begun) voice.drop();
        // The context said all along that it runs, but its clock has not moved at all: it never
        // got the device. Suspended, it is started anew by the next sound.
        const stuck = voice.waiting && this.context.currentTime === this.now;
        if (awake && this.awake && stuck) this.rest();
      }, PATIENCE * 1000);
    };
    const wait = voice.due - pageTime() + STEP;
    setTimeout(() => setTimeout(pass, STEP * 1000), wait * 1000);
  }
}
