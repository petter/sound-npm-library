/** A stand-in for Web Audio: records what was connected and started, and runs when told to. */

import { vi, type Mock } from "vitest";

import { createPlayer, type Player, type PlayerOptions } from "../../src/web/index.ts";

type Automation = (value: number, time: number, constant?: number) => void;

export class FakeNode extends EventTarget {
  readonly gain: {
    value: number;
    setTargetAtTime: Mock<Automation>;
    setValueAtTime: Mock<Automation>;
    linearRampToValueAtTime: Mock<Automation>;
  } = {
    value: 1,
    setTargetAtTime: vi.fn<Automation>(),
    setValueAtTime: vi.fn<Automation>(),
    linearRampToValueAtTime: vi.fn<Automation>(),
  };
  readonly pan = { value: 0 };
  readonly offset = { value: 1 };
  readonly threshold = { value: 0 };
  readonly knee = { value: 0 };
  readonly ratio = { value: 0 };
  readonly attack: { value: number; setValueAtTime: Mock<Automation> } = {
    value: 0,
    setValueAtTime: vi.fn<Automation>(),
  };
  readonly release = { value: 0 };
  channelCountMode = "max";
  readonly kind: string;
  buffer: FakeBuffer | null = null;
  to: FakeNode | null = null;
  readonly from: FakeNode[] = [];
  readonly start: Mock<(when: number) => void> = vi.fn<(when: number) => void>();
  readonly stop: Mock<(when?: number) => void> = vi.fn<(when?: number) => void>();

  constructor(kind: string) {
    super();
    this.kind = kind;
  }

  connect(node: FakeNode): FakeNode {
    this.to = node;
    node.from.push(this);
    return node;
  }

  /** The browser reports that this source has played to its end. */
  end(): void {
    this.dispatchEvent(new Event("ended"));
  }
}

class FakeBuffer {
  readonly numberOfChannels: number;
  readonly length: number;
  readonly sampleRate: number;
  private readonly data: Float32Array[];

  constructor(channels: number, length: number, sampleRate: number) {
    this.numberOfChannels = channels;
    this.length = length;
    this.sampleRate = sampleRate;
    this.data = Array.from({ length: channels }, () => new Float32Array(length));
  }

  getChannelData(index: number): Float32Array {
    return this.data[index] ?? new Float32Array(0);
  }
}

let made: FakeContext[] = [];
/** Timers that came due while the page was busy: see `busy`. */
let late: (() => void)[] | null = null;

export class FakeContext extends EventTarget {
  state: AudioContextState = "suspended";
  /** Whether the device has started: the clock goes only then. */
  private live = false;
  /** What the clock last stood at, and when that was by the page's. */
  private stood = 10;
  private since = 0;
  readonly baseLatency: number = 0.008;
  readonly sampleRate = 32_000;
  readonly destination: FakeNode = new FakeNode("destination");
  readonly sources: FakeNode[] = [];
  /** A browser starts the context some time after it is asked to, if at all: see `run`. */
  readonly resume: Mock<() => Promise<void>> = vi.fn<() => Promise<void>>(
    () => new Promise<void>(() => undefined),
  );
  readonly suspend: Mock<() => Promise<void>> = vi.fn<() => Promise<void>>(() => {
    this.become("suspended");
    return Promise.resolve();
  });

  constructor() {
    super();
    made.push(this);
  }

  /** Goes with the page's clock while the device runs, and stands still otherwise. */
  get currentTime(): number {
    return this.stood + (this.live ? performance.now() / 1000 - this.since : 0);
  }

  become(state: AudioContextState, live: boolean = state === "running"): void {
    this.stood = this.currentTime;
    this.since = performance.now() / 1000;
    this.state = state;
    this.live = live;
    this.dispatchEvent(new Event("statechange"));
  }

  /** The browser lets the context run. */
  run(): void {
    this.become("running");
  }

  /** What Chromium does before the device starts: it renders a buffer, and says that it runs. */
  claimToRun(): void {
    this.renderFirst();
    this.become("running", false);
  }

  /** The first half of that. */
  renderFirst(): void {
    this.stood += this.baseLatency;
  }

  /** Time passes: always for the page, and for the context while its device runs. */
  pass(seconds: number): void {
    vi.advanceTimersByTime(seconds * 1000);
  }

  /** Time passes in which the page is busy: timers that come due meanwhile fire at the end. */
  busy(seconds: number): void {
    const due: (() => void)[] = [];
    late = due;
    this.pass(seconds);
    late = null;
    for (const callback of due) callback();
  }

  /** The sources that were started and not stopped since. */
  get going(): FakeNode[] {
    return this.sources.filter((source) => source.stop.mock.calls.length === 0);
  }

  createGain(): FakeNode {
    return new FakeNode("gain");
  }
  createDynamicsCompressor(): FakeNode {
    return new FakeNode("limiter");
  }
  createConstantSource(): FakeNode {
    return new FakeNode("constant");
  }
  createStereoPanner(): FakeNode {
    return new FakeNode("panner");
  }
  createBuffer(channels: number, length: number, sampleRate: number): FakeBuffer {
    return new FakeBuffer(channels, length, sampleRate);
  }
  createBufferSource(): FakeNode {
    const source = new FakeNode("source");
    this.sources.push(source);
    return source;
  }
}

export function setUp(): { target: EventTarget; context: () => FakeContext | undefined } {
  made = [];
  vi.stubGlobal("AudioContext", FakeContext);
  const { setTimeout } = globalThis;
  vi.stubGlobal("setTimeout", (callback: () => void, wait: number) =>
    setTimeout(() => {
      if (late) late.push(callback);
      else callback();
    }, wait),
  );
  return { target: new EventTarget(), context: () => made[0] };
}

/** How many audio contexts were made since `setUp`. */
export function contexts(): number {
  return made.length;
}

interface Pressed {
  readonly player: Player;
  readonly audio: FakeContext;
  /** Presses once more. */
  readonly press: () => void;
}

/** A player on a page that has been pressed once. Its context has yet to run. */
export function pressed(options: PlayerOptions = {}): Pressed {
  const { target, context } = setUp();
  const player = createPlayer({ unlockOn: target, muteKey: null, ...options });
  const press = (): void => {
    target.dispatchEvent(new Event("pointerdown"));
  };
  press();
  const audio = context();
  if (!audio) throw new Error("expected a context");
  return { player, audio, press };
}

/** The same, with its context running, and past what counts as its start. */
export function running(options: PlayerOptions = {}): Pressed {
  const page = pressed(options);
  page.audio.run();
  page.audio.pass(0.02);
  return page;
}

/** What a promise has resolved to by now, or `"pending"`. */
export async function sofar(promise: Promise<boolean>): Promise<boolean | "pending"> {
  await vi.advanceTimersByTimeAsync(0);
  return Promise.race([promise, Promise.resolve("pending" as const)]);
}

/** The gain a source goes through that is its own, and the one after it that all share. */
export function gains(source: FakeNode | undefined): {
  own: FakeNode["gain"];
  master: FakeNode["gain"];
} {
  const own = source?.to;
  const master = own?.to;
  if (own?.kind !== "gain" || master?.kind !== "gain") throw new Error("expected two gains");
  return { own: own.gain, master: master.gain };
}

/** Has every sound take this many seconds to render. */
export function renderSlowly(audio: FakeContext, seconds: number): void {
  const createBuffer = audio.createBuffer.bind(audio);
  audio.createBuffer = (...format) => {
    audio.busy(seconds);
    return createBuffer(...format);
  };
}
