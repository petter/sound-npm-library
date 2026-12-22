import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { sine, vary } from "../../src/index.ts";
import { createPlayer } from "../../src/web/index.ts";
import { gains, pressed, renderSlowly, running, setUp, sofar } from "./fake-audio.ts";

const tone = sine(440).pluck(0.1);
const other = sine(880).pluck(0.1);

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("the level", () => {
  it("is the one the player was made with, or 0.55, and each sound's own is 1", () => {
    for (const [options, level] of [
      [{}, 0.55],
      [{ volume: 0 }, 0],
    ] as const) {
      const { player, audio } = running(options);
      player.play(tone);
      const { own, master } = gains(audio.sources[0]);
      expect([own.value, master.value, player.volume]).toEqual([1, level, level]);
      player.volume = -1;
      expect(player.volume).toBe(0);
    }
  });

  it("fades to nothing when sound is muted, and back, and lets what plays go on", async () => {
    const { player, audio } = running();
    const { ended } = player.play(tone);
    player.play(other, { at: 1 });
    audio.pass(0.05);
    player.muted = true;
    player.volume = 0.8;
    player.muted = false;
    const { master } = gains(audio.sources[0]);
    const now = audio.currentTime;
    expect(master.setTargetAtTime.mock.calls).toEqual([
      [0, now, 0.03],
      [0, now, 0.03],
      [0.8, now, 0.03],
    ]);
    expect(audio.going).toHaveLength(2);
    audio.sources[0]?.end();
    await expect(sofar(ended)).resolves.toBe(true);
  });

  it("is there for the first sound of a page that was muted when it was pressed", () => {
    const { target, context } = setUp();
    const player = createPlayer({ unlockOn: target, muteKey: null });
    player.muted = true;
    target.dispatchEvent(new Event("pointerdown"));
    player.muted = false;
    player.play(tone);
    const { master } = gains(context()?.sources[0]);
    expect(master.value).toBe(0);
    expect(master.setValueAtTime).toHaveBeenLastCalledWith(0.55, 10);
  });

  it("is set at once while nothing sounds: a fade would swallow the start of the next", () => {
    const silent = running();
    silent.player.volume = 0.2;
    silent.player.play(tone);
    const waiting = pressed();
    waiting.player.play(tone);
    waiting.player.volume = 0.2;
    // The same, with a device that is slow to start.
    const starting = pressed();
    starting.player.play(tone);
    starting.audio.claimToRun();
    starting.player.volume = 0.2;
    // And with a sound that a phone call has cut into.
    const interrupted = running();
    interrupted.player.play(tone);
    interrupted.audio.pass(0.05);
    interrupted.audio.become("interrupted");
    interrupted.player.volume = 0.2;
    for (const { audio } of [silent, waiting, starting, interrupted]) {
      const { master } = gains(audio.sources[0]);
      expect(master.setValueAtTime.mock.lastCall?.[0]).toBe(0.2);
      expect(master.setValueAtTime.mock.lastCall?.[1]).toBeLessThanOrEqual(audio.currentTime);
      expect(master.setTargetAtTime).not.toHaveBeenCalled();
    }
  });
});

describe("the start of a sound", () => {
  it("is at the moment asked for, however long its render takes, and never before now", () => {
    const { player, audio } = running();
    renderSlowly(audio, 0.1);
    const { currentTime } = audio;
    player.play(tone, { at: 0.5 });
    expect(audio.sources[0]?.start).toHaveBeenCalledWith(currentTime + 0.5);
    player.play(tone, { at: -5 });
    expect(audio.sources[1]?.start).toHaveBeenCalledWith(currentTime + 0.1);
  });

  it("is by the clock as it stands, also while the device starts: or `at` would come early", () => {
    const { player, audio } = pressed();
    audio.claimToRun();
    player.play(tone);
    player.play(other, { at: 0.3 });
    const { currentTime } = audio;
    expect(audio.sources[0]?.start).toHaveBeenCalledWith(currentTime);
    expect(audio.sources[1]?.start).toHaveBeenCalledWith(currentTime + 0.3);
  });
});

describe("a sound asked for again", () => {
  it("plays once when it is the same moment: together they would only be louder", () => {
    const { player, audio } = running();
    renderSlowly(audio, 0.1);
    const varied = sine(vary(440, 0.1)).pluck(0.1);
    for (let time = 0; time < 4; time++) player.play(varied);
    expect(audio.sources).toHaveLength(1);
    player.play(other);
    expect(audio.sources).toHaveLength(2);
  });

  it("plays once within 8 ms, and again after that", () => {
    const { player, audio } = running();
    player.play(tone);
    audio.sources[0]?.end();
    audio.pass(0.007);
    player.play(tone);
    expect(audio.sources).toHaveLength(1);
    audio.pass(0.002);
    player.play(tone);
    expect(audio.sources).toHaveLength(2);
  });

  it("plays once while the audio starts: all that waits begins at the same instant", () => {
    const { player, audio } = pressed();
    player.play(tone);
    audio.pass(0.05);
    player.play(tone);
    player.play(tone, { at: 0.1 });
    expect(audio.sources).toHaveLength(2);
  });

  it("plays once while the device starts, however large a buffer Chromium renders first", () => {
    const { player, audio } = pressed();
    Object.assign(audio, { baseLatency: 0.02 });
    player.play(tone);
    audio.claimToRun();
    audio.pass(0.05);
    player.play(tone);
    expect(audio.sources).toHaveLength(1);
  });

  it("plays each time at another moment, place, level or roll", () => {
    const { player, audio } = running();
    // Each differs from the one before it in one thing only.
    player.play(tone);
    player.play(tone, { at: 0.02 });
    player.play(tone, { at: 0.02, pan: 1 });
    player.play(tone, { at: 0.02, pan: 1, gain: 0.5 });
    player.play(tone, { at: 0.02, pan: 1, gain: 0.5, seed: 7 });
    player.play(tone, { pan: 1, gain: 0.5, seed: 7 });
    expect(audio.sources).toHaveLength(6);
  });

  it("is told by any of its last 16 plays, not only by the very last", () => {
    const { player, audio } = running();
    for (let place = 0; place <= 16; place++) player.play(tone, { pan: place / 16 });
    player.play(tone, { pan: 1 / 16 });
    expect(audio.sources).toHaveLength(17);
    player.play(tone, { pan: 0 });
    expect(audio.sources).toHaveLength(18);

    audio.pass(0.5);
    player.play(tone).stop();
    player.play(tone, { cooldown: 1 });
    expect(audio.going).toHaveLength(18);
  });

  it("goes by the latest play it is a repeat of", async () => {
    const { player, audio } = running();
    player.play(tone);
    audio.pass(0.1);
    audio.sources[0]?.end();
    player.play(tone);
    const { ended } = player.play(tone, { cooldown: 1 });
    await expect(sofar(ended)).resolves.toBe("pending");
  });

  it("is skipped during its cooldown, wherever and however loud", async () => {
    const { player, audio } = running();
    player.play(tone);
    audio.pass(0.9);
    audio.sources[0]?.end();
    const { ended } = player.play(tone, { cooldown: 1, pan: 1, gain: 0.5 });
    expect(audio.sources).toHaveLength(1);
    await expect(sofar(ended)).resolves.toBe(true);
    audio.pass(0.2);
    player.play(tone, { cooldown: 1 });
    expect(audio.sources).toHaveLength(2);
  });

  it("counts its cooldown from the start of the other play, and only when it is asked to", () => {
    const { player, audio } = running();
    player.play(tone);
    audio.pass(1.1);
    player.play(tone, { cooldown: 1, at: 0.5 });
    audio.pass(1.2);
    player.play(tone, { cooldown: 1, seed: 7 });
    expect(audio.sources).toHaveLength(2);
    player.play(tone);
    expect(audio.sources).toHaveLength(3);

    // This one starts half a second after it was asked for.
    const slow = running();
    renderSlowly(slow.audio, 0.5);
    slow.player.play(tone);
    slow.audio.pass(0.7);
    slow.player.play(tone, { cooldown: 1 });
    expect(slow.audio.sources).toHaveLength(1);
  });

  it("measures the cooldown in the page's time: the context's stands still between sounds", () => {
    const { player, audio } = running();
    player.play(tone);
    audio.sources[0]?.end();
    audio.pass(60);
    expect(audio.state).toBe("suspended");
    player.play(tone, { cooldown: 30 });
    expect(audio.sources).toHaveLength(2);
  });

  it("plays when the one before was stopped, muted, or may never be heard", () => {
    const { player, audio } = running();
    const first = player.play(tone);
    audio.pass(0.005);
    first.stop();
    player.play(tone, { cooldown: 1 });
    expect(audio.sources).toHaveLength(2);

    const muted = pressed();
    muted.player.play(tone);
    muted.player.muted = true;
    muted.player.muted = false;
    muted.player.play(tone, { cooldown: 60 });
    expect(muted.audio.going).toEqual([muted.audio.sources[1]]);

    const waiting = pressed();
    for (let time = 0; time < 3; time++) {
      waiting.player.play(tone, { cooldown: 60 });
      waiting.audio.pass(0.9);
      expect(waiting.audio.going).toEqual([waiting.audio.sources[time]]);
    }
  });
});

describe("what play returns", () => {
  it("says at once that nothing will play: no press yet, muted, or no Web Audio", async () => {
    const { target } = setUp();
    const player = createPlayer({ unlockOn: target, muteKey: null });
    await expect(sofar(player.play(tone).ended)).resolves.toBe(false);
    player.muted = true;
    target.dispatchEvent(new Event("pointerdown"));
    await expect(sofar(player.play(tone).ended)).resolves.toBe(false);
    vi.unstubAllGlobals();
    await expect(sofar(createPlayer().play(tone).ended)).resolves.toBe(false);
  });

  // The fade begins after what is already on its way to the speakers.
  it.each([
    { baseLatency: 0.003, ahead: 0.01 },
    { baseLatency: 0.02, ahead: 0.04 },
  ])(
    "stops a sound with a fade, $ahead s from now: cut off at once, it would click",
    async ({ baseLatency, ahead }) => {
      const { player, audio } = running();
      Object.assign(audio, { baseLatency });
      const { stop, ended } = player.play(tone, { gain: 0.5 });
      audio.pass(0.05);
      stop();
      audio.pass(0);
      const [source] = audio.sources;
      const { own } = gains(source);
      const from = audio.currentTime + ahead;
      expect(own.setValueAtTime.mock.calls).toEqual([[0.5, from]]);
      expect(own.linearRampToValueAtTime.mock.calls).toEqual([[0, from + 0.015]]);
      expect(source?.stop.mock.calls).toEqual([[from + 0.015]]);
      await expect(sofar(ended)).resolves.toBe("pending");
      source?.end();
      await expect(sofar(ended)).resolves.toBe(true);
    },
  );

  it("fades from a moment to come, however long the page has been busy when it is stopped", () => {
    const { player, audio } = running();
    const { stop } = player.play(tone);
    audio.pass(0.05);
    // Firefox's clock stands still during a task.
    const clock = vi.spyOn(audio, "currentTime", "get").mockReturnValue(audio.currentTime);
    audio.busy(0.06);
    stop();
    clock.mockRestore();
    audio.pass(0);
    const [[, from] = []] = gains(audio.sources[0]).own.setValueAtTime.mock.calls;
    expect(from).toBeGreaterThan(audio.currentTime);
  });

  it("ends a sound that is stopped while the audio is interrupted: no fade would come", async () => {
    const { player, audio } = running();
    const { stop, ended } = player.play(tone);
    audio.pass(0.05);
    audio.become("interrupted");
    stop();
    await expect(sofar(ended)).resolves.toBe(true);
    expect(audio.sources[0]?.stop.mock.calls).toEqual([[]]);
  });

  it("takes back a sound that has not begun", async () => {
    const { player, audio } = running();
    const { stop, ended } = player.play(tone, { at: 2 });
    audio.pass(1);
    stop();
    expect(audio.sources[0]?.stop.mock.calls).toEqual([[]]);
    await expect(sofar(ended)).resolves.toBe(false);
  });

  it("takes back a sound that waits for the audio, or that its render made late", async () => {
    const waiting = pressed();
    const slow = running();
    renderSlowly(slow.audio, 0.1);
    const plays = [waiting, slow].map(({ player }) => player.play(tone));
    for (const { stop } of plays) stop();
    expect([...waiting.audio.going, ...slow.audio.going]).toEqual([]);
    await expect(Promise.all(plays.map(({ ended }) => sofar(ended)))).resolves.toEqual([
      false,
      false,
    ]);
  });

  it("does nothing when asked to stop a sound that is over", () => {
    const { player, audio } = running();
    const { stop } = player.play(tone);
    audio.pass(0.1);
    audio.sources[0]?.end();
    stop();
    expect(audio.sources[0]?.stop).not.toHaveBeenCalled();
    // It did play, so its cooldown still holds.
    player.play(tone, { cooldown: 1 });
    expect(audio.sources).toHaveLength(1);
  });

  it("stops a sound that two asked for when both have stopped it, and not one of them twice", () => {
    const { player, audio } = running();
    const [one, two] = [player.play(tone), player.play(tone)];
    audio.pass(0.05);
    one.stop();
    one.stop();
    audio.pass(0);
    expect(audio.going).toHaveLength(1);
    two.stop();
    audio.pass(0);
    expect(audio.going).toHaveLength(0);
  });

  it("leaves one sound when a play is stopped just before or after the next begins", () => {
    // React's strict mode does the first; an effect that replaces its sound may do the second.
    const { player, audio } = running();
    player.play(tone).stop();
    player.play(tone);
    expect(audio.going).toEqual([audio.sources[1]]);

    const before = player.play(other);
    player.play(other);
    before.stop();
    expect(audio.going).toEqual([audio.sources[1], audio.sources[2]]);
  });
});
