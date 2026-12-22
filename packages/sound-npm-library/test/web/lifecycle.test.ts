import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { silence, sine } from "../../src/index.ts";
import type { Player } from "../../src/web/index.ts";
import { pressed, running, sofar } from "./fake-audio.ts";

const tone = sine(440).pluck(0.1);
const other = sine(880).pluck(0.1);

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("the audio device", () => {
  it("is let go once nothing has played for ten seconds", () => {
    const { player, audio } = running();
    player.play(tone);
    audio.pass(0.1);
    audio.sources[0]?.end();
    audio.pass(9.9);
    expect(audio.suspend).not.toHaveBeenCalled();
    audio.pass(0.2);
    expect(audio.suspend).toHaveBeenCalledOnce();
  });

  it("is held all through a long sound, and while one is yet to come", () => {
    const { player, audio } = running();
    player.play(tone);
    audio.pass(11);
    expect(audio.suspend).not.toHaveBeenCalled();
    player.play(other, { at: 15 });
    audio.sources[0]?.end();
    audio.pass(14);
    expect(audio.suspend).not.toHaveBeenCalled();
    audio.pass(1.1);
    audio.sources[1]?.end();
    audio.pass(10.1);
    expect(audio.suspend).toHaveBeenCalledOnce();
  });

  it("is let go after as long as asked for, or never", () => {
    const soon = running({ suspendAfter: 1 });
    soon.audio.pass(1.1);
    expect(soon.audio.suspend).toHaveBeenCalledOnce();

    // A timer asked to wait as long as 3e6 seconds, 35 days, fires at once.
    for (const suspendAfter of [Infinity, 3e6]) {
      const never = running({ suspendAfter });
      never.audio.pass(3600);
      expect(never.audio.suspend).not.toHaveBeenCalled();
    }
  });

  it("is let go after sounds that were stopped, begun or not", () => {
    const { player, audio } = running();
    const plays = [player.play(tone), player.play(other, { at: 8 })];
    audio.pass(6);
    for (const { stop } of plays) stop();
    audio.sources[0]?.end();
    audio.pass(10.1);
    expect(audio.suspend).toHaveBeenCalledOnce();
  });

  it("is held long enough for the end of a sound to be heard, however soon it is let go", () => {
    const { player, audio } = running({ suspendAfter: 0 });
    player.play(tone);
    audio.pass(0.1);
    audio.sources[0]?.end();
    audio.pass(0.24);
    expect(audio.suspend).not.toHaveBeenCalled();
    audio.pass(0.02);
    expect(audio.suspend).toHaveBeenCalledOnce();
  });

  it("is let go again after a press that played nothing, or a sound that could not be made", () => {
    const { player, audio } = running();
    audio.pass(10.1);
    expect(audio.suspend).toHaveBeenCalledTimes(1);

    expect(() => player.play(silence(61))).toThrow(/maxSeconds/);
    audio.run();
    audio.pass(10.1);
    expect(audio.suspend).toHaveBeenCalledTimes(2);
  });

  it("is taken back by the next sound, and not by a press alone", () => {
    const { player, audio, press } = running();
    audio.pass(10.1);
    audio.resume.mockClear();
    press();
    expect(audio.resume).not.toHaveBeenCalled();

    player.play(tone);
    expect(audio.resume).toHaveBeenCalledOnce();
    expect(audio.sources[0]?.start).toHaveBeenCalledWith(audio.currentTime);
  });

  it("is taken back by unlock()", () => {
    const { player, audio } = running();
    audio.pass(10.1);
    audio.resume.mockClear();
    player.unlock();
    expect(audio.resume).toHaveBeenCalledOnce();
  });

  it("is left alone by a play that is skipped, for its cooldown or because sound is muted", () => {
    const { player, audio } = running();
    player.play(tone);
    audio.sources[0]?.end();
    audio.pass(10.1);
    audio.resume.mockClear();
    player.play(tone, { cooldown: 60 });
    player.muted = true;
    player.play(other);
    expect(audio.resume).not.toHaveBeenCalled();
  });

  it("is asked for again by a press, however long ago a sound failed to take it back", () => {
    const { player, audio, press } = running();
    audio.pass(10.1);
    player.play(tone);
    audio.pass(30);
    audio.resume.mockClear();
    press();
    expect(audio.resume).toHaveBeenCalledOnce();
  });

  it("is taken back by a sound asked for while it is being let go", () => {
    const { player, audio } = running();
    // WebKit takes a few milliseconds, during which the context still says it is running.
    audio.suspend.mockImplementation(() => new Promise<void>(() => undefined));
    audio.pass(10.1);
    expect(audio.state).toBe("running");
    audio.resume.mockClear();
    player.play(tone);
    expect(audio.resume).toHaveBeenCalledOnce();
  });

  it("is asked for anew when the audio claims to run but stands still", () => {
    const { player, audio } = pressed();
    audio.become("running", false);
    // Each of these takes the place of the one before, which has not been heard.
    for (const sound of [tone, other, tone]) {
      player.play(sound);
      audio.pass(1);
    }
    expect(audio.suspend).toHaveBeenCalledOnce();
    audio.resume.mockClear();
    player.play(other);
    expect(audio.resume).toHaveBeenCalledOnce();
    // The second of them is given up now, which must not undo the new start.
    audio.pass(0.2);
    expect(audio.suspend).toHaveBeenCalledOnce();
  });

  it("is not let go when a sound is given up just as the audio starts", () => {
    const { player, audio } = pressed();
    player.play(tone);
    audio.pass(2.1);
    // It may run for a moment before its clock moves: the device takes its time to start.
    audio.become("running", false);
    audio.pass(0.1);
    expect(audio.going).toHaveLength(0);
    expect(audio.suspend).not.toHaveBeenCalled();
  });

  it("is let go again after others have taken it back", () => {
    const { audio } = running();
    audio.pass(10.1);
    // As when the app resumes the context itself.
    audio.become("running");
    audio.pass(10.1);
    expect(audio.suspend).toHaveBeenCalledTimes(2);
  });
});

describe("a device that is slow to start, for which Chromium says that it runs", () => {
  it("leaves only the latest of the sounds asked for meanwhile", async () => {
    const { player, audio } = pressed();
    const first = player.play(tone);
    audio.claimToRun();
    audio.pass(0.5);
    const { ended } = player.play(other);
    expect(audio.going).toEqual([audio.sources[1]]);
    await expect(sofar(first.ended)).resolves.toBe(false);
    audio.run();
    audio.pass(3);
    await expect(sofar(ended)).resolves.toBe("pending");
    expect(audio.going).toEqual([audio.sources[1]]);
  });

  it.each([
    ["stopped", (_: Player, stop: () => void): void => stop()],
    ["muted", (player: Player): void => void (player.muted = true)],
    ["given up", (): void => void vi.advanceTimersByTime(2000)],
  ])("does not play the sound it was started for once that is %s", async (_, end) => {
    const { player, audio } = pressed();
    const { ended, stop } = player.play(tone);
    audio.claimToRun();
    audio.pass(0.3);
    end(player, stop);
    expect(audio.going).toHaveLength(0);
    await expect(sofar(ended)).resolves.toBe(false);
  });

  it("counts as slow from the first of several sounds on", () => {
    const { player, audio } = pressed();
    player.play(tone);
    audio.renderFirst();
    player.play(other);
    audio.become("running", false);
    audio.pass(0.5);
    player.play(tone);
    expect(audio.going).toEqual([audio.sources[2]]);
  });

  it("is not given back while it starts: it would have to start anew", () => {
    const { player, audio } = pressed();
    player.play(tone);
    audio.claimToRun();
    audio.pass(1);
    player.play(other);
    audio.pass(5);
    expect(audio.suspend).not.toHaveBeenCalled();
  });
});

describe("sounds asked for before the audio runs", () => {
  it("leaves only the latest of those asked for one after the other", async () => {
    const { player, audio } = pressed();
    const plays = [440, 550, 660, 770, 880].map((frequency) => {
      const playing = player.play(sine(frequency).pluck(0.1));
      audio.pass(0.2);
      return playing.ended;
    });
    expect(audio.going).toEqual([audio.sources[4]]);
    audio.run();
    audio.sources[4]?.end();
    await expect(Promise.all(plays.map(sofar))).resolves.toEqual([
      false,
      false,
      false,
      false,
      true,
    ]);
  });

  it("keeps all that were asked for at one moment, and the time between them", () => {
    const { player, audio } = pressed();
    player.play(tone);
    player.play(other, { at: 0.3 });
    expect(audio.going).toHaveLength(2);
    expect(audio.sources[0]?.start).toHaveBeenCalledWith(10);
    expect(audio.sources[1]?.start).toHaveBeenCalledWith(10.3);
  });

  it("drops each when its moment has passed, 150 ms after it was due, for a later one", () => {
    const { player, audio } = pressed();
    player.play(tone);
    player.play(tone, { at: 0.5 });
    audio.pass(0.14);
    player.play(other);
    expect(audio.going).toHaveLength(3);
    audio.pass(0.02);
    player.play(sine(220).pluck(0.1));
    expect(audio.going).toEqual(audio.sources.slice(1));
  });

  it("keeps one that is late because the audio was: it is on its way", () => {
    const { player, audio } = pressed();
    player.play(tone, { at: 1 });
    audio.pass(0.5);
    audio.run();
    audio.pass(0.7);
    player.play(other);
    expect(audio.going).toHaveLength(2);
  });

  it("drops none for a play that is skipped or that cannot be made", () => {
    const { player, audio } = pressed();
    player.play(tone);
    audio.pass(0.2);
    player.play(other, { at: 1 });
    player.play(sine(220).pluck(0.1));
    expect(audio.going).toEqual(audio.sources.slice(1));
    audio.pass(0.2);
    player.play(other, { cooldown: 5 });
    expect(() => player.play(silence(61))).toThrow(/maxSeconds/);
    expect(audio.going).toEqual(audio.sources.slice(1));
  });

  it("loses none to work that keeps the page busy: Safari and Firefox start no audio in it", () => {
    const { player, audio } = pressed();
    player.play(tone);
    audio.busy(0.5);
    player.play(other);
    expect(audio.going).toHaveLength(2);
    audio.busy(5);
    audio.run();
    audio.pass(3);
    expect(audio.going).toHaveLength(2);
  });

  it("gives a sound up after two seconds: a press long after must not play it", async () => {
    const { player, audio } = pressed();
    const { ended } = player.play(tone);
    audio.pass(2);
    await expect(sofar(ended)).resolves.toBe("pending");
    audio.pass(0.2);
    await expect(sofar(ended)).resolves.toBe(false);
    expect(audio.going).toHaveLength(0);
  });

  it("counts the two seconds from the sound's own moment, not from the asking", async () => {
    const { player, audio } = pressed();
    const { ended } = player.play(tone, { at: 2 });
    audio.pass(4);
    await expect(sofar(ended)).resolves.toBe("pending");
    audio.pass(0.2);
    await expect(sofar(ended)).resolves.toBe(false);
  });

  it("gives up a sound whose moment passes while the browser interrupts the audio", async () => {
    const { player, audio } = running();
    const { ended } = player.play(tone, { at: 2 });
    audio.pass(1);
    // As for a phone call.
    audio.become("interrupted");
    audio.pass(4);
    await expect(sofar(ended)).resolves.toBe(false);
  });

  it("neither drops nor gives up a sound that has begun, however long it is", async () => {
    const { player, audio } = pressed();
    const { ended } = player.play(tone);
    audio.pass(0.5);
    audio.run();
    audio.pass(30);
    audio.become("interrupted");
    audio.pass(30);
    player.play(other);
    expect(audio.going).toHaveLength(2);
    await expect(sofar(ended)).resolves.toBe("pending");
  });

  it("gives them all up when sound is muted, and none when it is unmuted", async () => {
    const { player, audio } = pressed();
    const { ended } = player.play(tone);
    player.play(other, { at: 0.5 });
    player.muted = false;
    expect(audio.going).toHaveLength(2);
    player.muted = true;
    expect(audio.going).toHaveLength(0);
    await expect(sofar(ended)).resolves.toBe(false);
  });

  it("takes a refusal quietly, and asks again on the next press", async () => {
    const { player, audio, press } = pressed();
    let asked = 0;
    // Not a mock: a mock handles the rejection itself, and hides that the player does not.
    Object.assign(audio, {
      resume: () => {
        asked += 1;
        return Promise.reject(new Error("not allowed"));
      },
    });
    player.play(tone);
    // The refusal arrives. Unhandled, it would fail the run.
    await vi.advanceTimersByTimeAsync(0);
    press();
    expect(asked).toBe(2);
  });
});
