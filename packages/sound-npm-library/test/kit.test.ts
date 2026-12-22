import { describe, expect, it } from "vitest";

import type { Sound } from "../src/index.ts";
import {
  analyze,
  bell,
  brass,
  chime,
  click,
  coin,
  denied,
  explosion,
  fromJSON,
  hz,
  isSound,
  render,
  slide,
  success,
  thud,
  whoosh,
} from "../src/index.ts";
import * as game from "./fixtures/backgammon.ts";
import { first, peak } from "./helpers.ts";

/** −6 dBFS: the level no kit sound goes above with its default options. */
const CEILING = 10 ** (-6 / 20);

function loudest(sound: Sound, seeds = 8): number {
  let top = 0;
  for (let seed = 0; seed < seeds; seed++) {
    for (const channel of render(sound, { seed }).channels) top = Math.max(top, peak(channel));
  }
  return top;
}

/** How many checkers a clatter throws. */
function parts(strength: number): number {
  return JSON.stringify(game.clatter(strength)).split('"kind":"pick"').length - 1;
}

/** The pitch a flicked coin lands on. */
function landing(heads: boolean): number | null {
  const audio = render(game.coin(heads));
  const from = Math.round(0.4 * audio.sampleRate);
  const tail = { ...audio, channels: audio.channels.map((channel) => channel.subarray(from)) };
  return analyze(tail).pitchHz;
}

describe("kit", () => {
  const kit: Record<string, Sound> = {
    bell: bell("G5"),
    brass: brass(220),
    brassFromNote: brass(hz("C4")),
    brassShort: brass(220, { hold: 0, release: 0.04 }),
    click: click(),
    thud: thud(),
    whoosh: whoosh(),
    whooshFalling: whoosh({ rising: false }),
    chime: chime(),
    coin: coin(),
    denied: denied(),
    success: success(),
    explosion: explosion(),
  };

  it.each(Object.entries(kit))("%s stays at or under -6 dBFS and can be heard", (_, sound) => {
    const top = loudest(sound);
    expect(top).toBeLessThanOrEqual(CEILING);
    expect(top).toBeGreaterThan(0.15);
    expect(analyze(sound).warnings).toEqual([]);
  });

  it("keeps brass under the ceiling across its range", () => {
    for (const pitch of [55, 110, 220, 440, 880, 1760]) {
      expect(loudest(brass(pitch), 1), `brass(${pitch})`).toBeLessThanOrEqual(CEILING);
    }
  });

  it("keeps the noisy ones under the ceiling over many seeds and sample rates", () => {
    for (const sound of [click(), thud(), whoosh(), whoosh({ rising: false }), explosion()]) {
      for (const sampleRate of [8000, 22_050, 96_000]) {
        for (let seed = 0; seed < 24; seed++) {
          for (const channel of render(sound, { seed, sampleRate }).channels) {
            expect(peak(channel)).toBeLessThanOrEqual(CEILING);
          }
        }
      }
    }
  });

  it("keeps them under it for the loudest seeds found in a wide search", () => {
    for (const [sound, sampleRate, seed] of [
      [thud(), 8000, 104_589],
      [click(), 8000, 31_461],
      [whoosh({ rising: false }), 96_000, 2311],
    ] as const) {
      for (const channel of render(sound, { seed, sampleRate }).channels) {
        expect(peak(channel)).toBeLessThanOrEqual(CEILING * 0.9);
      }
    }
  });

  it("keeps the filter curve of a short brass note in order", () => {
    expect(() => brass(220, { hold: 0, release: 0.04 })).not.toThrow();
    expect(() => brass(220, { hold: 0, release: 0 })).not.toThrow();
  });

  it("plays the notes it is given", () => {
    expect(analyze(bell("A4")).pitchHz).toBeCloseTo(440, -1);
    expect(analyze(brass(220)).pitchHz).toBeCloseTo(220, 0);
    expect(analyze(chime(["A5"])).pitchHz).toBeCloseTo(880, -1);
    expect(render(chime(["C6", "E6", "G6", "C7"], { every: 0.1 })).body).toBeCloseTo(0.3 + 0.602);
  });

  it("refuses a bell or a chime with nothing to ring", () => {
    expect(() => bell(440, { ratios: [] })).toThrow("bell needs at least one ratio");
    expect(() => chime([])).toThrow("chime needs at least one note");
  });

  it("lets every partial of a bell glide over its own pluck", () => {
    expect(() => render(bell(slide(880, 440)))).not.toThrow();
  });
});

describe("the backgammon sounds, ported", () => {
  const sounds: Record<string, Sound> = {
    stone: game.stone(),
    felt: game.felt(),
    select: game.select,
    checkerLandsStacked: game.checkerLands(true),
    checkerLands: game.checkerLands(false),
    bearOff: game.bearOff,
    hit: game.hit(0.4),
    boardThump: game.boardThump(1.2),
    clatter: game.clatter(1),
    diceThrown: game.diceThrown,
    dieKnock: game.dieKnock(8),
    diceSettled: game.diceSettled,
    cardFlick: game.cardFlick,
    cardsDealt: game.cardsDealt(3),
    cardPlayed: game.cardPlayed,
    trapSet: game.trapSet,
    trapSprung: game.trapSprung,
    hexCast: game.hexCast,
    hexStruck: game.hexStruck,
    hexWarded: game.hexWarded,
    hexLifted: game.hexLifted,
    shield: game.shield,
    coinHeads: game.coin(true),
    coinTails: game.coin(false, 0.5),
    turnEnded: game.turnEnded,
    yourTurn: game.yourTurn,
    denied: game.denied,
    chatReceived: game.chatReceived,
    matchStarted: game.matchStarted,
    rematchOffered: game.rematchOffered,
    victory: game.result(true, 0.8),
    defeat: game.result(false, 0.8),
  };

  it.each(Object.entries(sounds))(
    "%s renders to something audible that does not clip",
    (_, sound) => {
      for (const seed of [0, 1]) {
        const audio = render(sound, { seed });
        expect(audio.channels.every((channel) => channel.every(Number.isFinite))).toBe(true);
        const report = analyze(audio);
        expect(report.peakDb).toBeGreaterThan(-40);
        expect(report.clippedSamples).toBe(0);
        expect(audio.warnings).toEqual([]);
      }
    },
  );

  it.each(Object.entries(sounds))("%s renders the same after a trip through JSON", (_, sound) => {
    const back = fromJSON(JSON.parse(JSON.stringify(sound)));
    if (!isSound(back)) throw new Error("expected a sound");
    expect(render(back, { seed: 4 }).channels).toEqual(render(sound, { seed: 4 }).channels);
  });

  it("gives the stone click the body its three plucks add up to", () => {
    expect(render(game.stone()).body).toBeCloseTo(0.063);
  });

  it("throws more checkers, louder, the harder the board is slammed", () => {
    expect(parts(1)).toBe(16);
    expect(parts(0)).toBe(10);
    expect(analyze(game.clatter(1.4)).rmsDb).toBeGreaterThan(analyze(game.clatter(0.3)).rmsDb + 3);
  });

  it("rings heads higher than tails", () => {
    expect(landing(true)).toBeCloseTo(2093, -2);
    expect(landing(false)).toBeCloseTo(1397, -2);
  });

  it("lines the fanfare up with the moment of impact", () => {
    const audio = render(game.result(true, 1));
    const samples = first(audio);
    const before = peak(samples.subarray(0, Math.round(0.2 * audio.sampleRate)));
    const after = peak(
      samples.subarray(Math.round(1 * audio.sampleRate), Math.round(1.2 * audio.sampleRate)),
    );
    expect(after).toBeGreaterThan(before * 10);
  });
});
