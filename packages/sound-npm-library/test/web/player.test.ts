import { afterEach, describe, expect, it, vi } from "vitest";

import { noise, render, silence, sine, vary } from "../../src/index.ts";
import { createPlayer, toAudioBuffer, toBlobUrl } from "../../src/web/index.ts";
import { contexts, setUp, type FakeNode } from "./fake-audio.ts";

/** The chain of nodes a source plays through. */
function chain(source: FakeNode | undefined): string[] {
  const kinds: string[] = [];
  for (let node = source; node; node = node.to ?? undefined) kinds.push(node.kind);
  return kinds;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const tone = sine(440).pluck(0.1);

describe("createPlayer", () => {
  it("makes no context and plays nothing before the first press", () => {
    const { target, context } = setUp();
    const player = createPlayer({ unlockOn: target, muteKey: null });
    player.play(tone);
    expect(context()).toBeUndefined();
    expect(player.context).toBeNull();
  });

  it("plays sounds asked for while the first press is still starting the context", () => {
    const { target, context } = setUp();
    const player = createPlayer({ unlockOn: target, muteKey: null });
    // The press that starts a game also starts the context, and the game's first sound is
    // asked for before the context reports that it is running.
    target.dispatchEvent(new Event("pointerdown"));
    player.play(tone, { at: 0.5 });
    const source = context()?.sources[0];
    expect(source?.start).toHaveBeenCalledWith(10.5);
    expect(chain(source)).toEqual(["source", "gain", "gain", "limiter", "destination"]);
  });

  // The stand-in cannot tell what these values are good for. Recordings did: see `makeLimiter`.
  it("sends everything through a limiter that is open at the start and always given input", () => {
    const { target, context } = setUp();
    createPlayer({ unlockOn: target }).unlock();
    const limiter = context()?.destination.from[0];
    expect(limiter).toMatchObject({
      threshold: { value: -3 },
      knee: { value: 0 },
      ratio: { value: 20 },
      release: { value: 0.1 },
      attack: { value: 1 },
      channelCountMode: "explicit",
    });
    expect(limiter?.attack.setValueAtTime.mock.calls).toEqual([[0.003, 0.04]]);
    const input = limiter?.from.find(({ kind }) => kind === "constant");
    expect(input?.offset.value).toBe(0);
    expect(input?.start).toHaveBeenCalledOnce();
    expect(input?.stop).not.toHaveBeenCalled();
  });

  it("asks again on a later press while the context has still not started", () => {
    const { target, context } = setUp();
    createPlayer({ unlockOn: target, muteKey: null });
    // A finger's touch does not allow sound to start; its lift does.
    target.dispatchEvent(new Event("pointerdown"));
    target.dispatchEvent(new Event("touchend"));
    expect(context()?.resume).toHaveBeenCalledTimes(2);
    context()?.run();
    target.dispatchEvent(new Event("pointerdown"));
    expect(context()?.resume).toHaveBeenCalledTimes(2);
    expect(contexts()).toBe(1);
  });

  it("renders at the context's rate and reuses the render of a sound with nothing random in it", () => {
    const { target, context } = setUp();
    const player = createPlayer({ unlockOn: target, muteKey: null });
    target.dispatchEvent(new Event("keydown"));
    player.play(tone);
    player.play(tone, { at: 1 });
    const [first, second] = context()?.sources ?? [];
    expect(first?.buffer?.sampleRate).toBe(32_000);
    expect(first?.buffer?.length).toBe(Math.round(0.103 * 32_000));
    expect(second?.buffer).toBe(first?.buffer);
  });

  it("keeps a pool of variations of a sound that has randomness in it", () => {
    const { target, context } = setUp();
    const player = createPlayer({ unlockOn: target, muteKey: null, variations: 3 });
    target.dispatchEvent(new Event("keydown"));
    const varied = sine(vary(440, 0.2)).pluck(0.1);
    for (let at = 0; at < 12; at++) player.play(varied, { at });
    const buffers = new Set(context()?.sources.map((source) => source.buffer));
    expect(buffers.size).toBe(3);

    player.play(varied, { seed: 5 });
    player.play(varied, { seed: 5, at: 1 });
    const [a, b] = context()?.sources.slice(-2) ?? [];
    expect(a?.buffer).toBe(b?.buffer);
    expect(buffers.has(a?.buffer ?? null)).toBe(false);
  });

  it("preloads before any press, at the fallback rate, and plays those renders afterwards", () => {
    const { target, context } = setUp();
    const player = createPlayer({ unlockOn: target, muteKey: null, sampleRate: 24_000 });
    const hiss = noise().pluck(0.1);
    player.preload(hiss, tone);
    expect(context()).toBeUndefined();
    target.dispatchEvent(new Event("pointerdown"));
    player.play(hiss);
    expect(context()?.sources[0]?.buffer?.sampleRate).toBe(24_000);
  });

  it("pans a play with unity at the centre: a mono sound gets the makeup gain", () => {
    const { target, context } = setUp();
    const player = createPlayer({ unlockOn: target, muteKey: null });
    target.dispatchEvent(new Event("pointerdown"));
    player.play(tone, { pan: -0.5, gain: 0.5 });
    const source = context()?.sources[0];
    expect(chain(source)).toEqual(["source", "panner", "gain", "gain", "limiter", "destination"]);
    expect(source?.to?.pan.value).toBe(-0.5);
    expect(source?.to?.to?.gain.value).toBeCloseTo(0.5 * Math.SQRT2);
    player.play(sine(440).for(0.1).pan(0.5), { pan: -0.5 });
    expect(context()?.sources[1]?.to?.to?.gain.value).toBe(1);
  });

  it("stays silent while muted, remembers mute, and tells listeners", () => {
    const { target, context } = setUp();
    const stored = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
    });
    const player = createPlayer({ unlockOn: target });
    const heard = vi.fn<(muted: boolean) => void>();
    const off = player.onMuteChange(heard);
    target.dispatchEvent(new Event("pointerdown"));
    player.muted = true;
    player.play(tone);
    expect(context()?.sources).toHaveLength(0);
    expect(stored.get("sound-muted")).toBe("1");
    expect(heard).toHaveBeenCalledWith(true);
    expect(createPlayer({ unlockOn: target }).muted).toBe(true);

    off();
    player.muted = false;
    expect(heard).toHaveBeenCalledTimes(1);
    player.play(tone);
    expect(context()?.sources).toHaveLength(1);
  });

  it("keeps only the latest renders asked for by seed", () => {
    const { target, context } = setUp();
    const player = createPlayer({ unlockOn: target, muteKey: null });
    target.dispatchEvent(new Event("keydown"));
    const varied = sine(vary(440, 0.2)).pluck(0.05);
    for (let seed = 0; seed < 40; seed++) player.play(varied, { seed });
    const before = context()?.sources.map((source) => source.buffer) ?? [];
    player.play(varied, { seed: 39, at: 1 });
    player.play(varied, { seed: 0 });
    const [recent, old] = context()?.sources.slice(-2) ?? [];
    expect(recent?.buffer).toBe(before[39]);
    expect(old?.buffer).not.toBe(before[0]);
  });

  it("is inert where there is no Web Audio, as on a server", () => {
    const getItem = vi.fn<(key: string) => string | null>(() => null);
    const setItem = vi.fn<(key: string, value: string) => void>();
    vi.stubGlobal("localStorage", { getItem, setItem });
    const player = createPlayer();
    player.unlock();
    player.preload(tone);
    const heard = vi.fn<(muted: boolean) => void>();
    player.onMuteChange(heard);
    player.muted = true;
    expect(player.muted).toBe(false);
    expect(getItem).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
    expect(heard).not.toHaveBeenCalled();
    // Not even a sound that could not be rendered is looked at.
    expect(() => player.preload(silence(61))).not.toThrow();
    expect(() => player.play(tone).stop()).not.toThrow();
    expect(player.context).toBeNull();
  });
});

describe("toAudioBuffer and toBlobUrl", () => {
  it("copies rendered samples into a buffer at their own rate", () => {
    setUp();
    const context = new AudioContext();
    const audio = render(sine(440).for(0.1).pan(0.5), { sampleRate: 22_050 });
    const buffer = toAudioBuffer(context, audio);
    expect(buffer.numberOfChannels).toBe(2);
    expect(buffer.sampleRate).toBe(22_050);
    expect(buffer.getChannelData(1)).toEqual(audio.channels[1]);
    expect(toAudioBuffer(context, sine(440).for(0.1)).sampleRate).toBe(32_000);
  });

  it("wraps the WAV bytes in a blob URL", () => {
    const createObjectURL = vi.fn<(blob: Blob) => string>(() => "blob:made");
    vi.stubGlobal("URL", { createObjectURL });
    expect(toBlobUrl(tone)).toBe("blob:made");
    const blob = createObjectURL.mock.calls[0]?.[0];
    expect(blob?.type).toBe("audio/wav");
    expect(blob?.size).toBe(44 + Math.round(0.103 * 44_100) * 2);
  });
});
