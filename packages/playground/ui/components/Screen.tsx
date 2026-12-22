/**
 * The screen: a sound as an oscilloscope would show it. The waveform on top, its spectrum
 * over time below, and, when the sound differs from its snapshot, the snapshot in a lane under it.
 */

import type { JSX } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";

import type { Pcm } from "../../shared/wav.ts";
import type { Take } from "../audio.ts";
import { deck } from "../audio.ts";
import {
  drawEnvelope,
  envelopeOf,
  peakOf,
  SPECTRUM_HIGH_HZ,
  SPECTRUM_LOW_HZ,
  spectrogramOf,
  timeMarks,
} from "../draw.ts";

export interface ScreenProps {
  readonly take: Take;
  /** The snapshot, drawn in a lane of its own under the sound when given. */
  readonly ghost: Pcm | null;
  /** The plays this screen follows with its playhead. */
  readonly keys: readonly string[];
  readonly spectrum: boolean;
  /** Called with the time, in seconds, that was pressed. */
  readonly onSeek: (seconds: number) => void;
}

const WAVE_HEIGHT = 168;
const SPECTRUM_HEIGHT = 132;
const AXIS_HEIGHT = 22;

/** From silence to full scale: the glass of the screen, teal, the trace, and its glare. */
const HEAT: readonly (readonly [number, number, number])[] = [
  [13, 39, 48],
  [24, 92, 104],
  [246, 196, 69],
  [255, 244, 204],
];

function heat(level: number): readonly [number, number, number] {
  const scaled = Math.min(0.9999, Math.max(0, level)) * (HEAT.length - 1);
  const from = HEAT[Math.floor(scaled)] ?? [0, 0, 0];
  const to = HEAT[Math.floor(scaled) + 1] ?? from;
  const mix = scaled % 1;
  return [
    from[0] + (to[0] - from[0]) * mix,
    from[1] + (to[1] - from[1]) * mix,
    from[2] + (to[2] - from[2]) * mix,
  ];
}

function secondsOf(pcm: Pcm): number {
  return (pcm.channels[0]?.length ?? 0) / pcm.sampleRate;
}

function label(seconds: number): string {
  if (seconds === 0) return "0";
  return seconds < 1 ? `${Math.round(seconds * 1000)} ms` : `${seconds} s`;
}

export function Screen({ take, ghost, keys, spectrum, onSeek }: ScreenProps): JSX.Element {
  const frame = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const total = Math.max(take.seconds, ghost ? secondsOf(ghost) : 0, 0.001);
  const height = WAVE_HEIGHT + (spectrum ? SPECTRUM_HEIGHT : 0) + AXIS_HEIGHT;

  useEffect(() => {
    const element = frame.current;
    if (!element) return undefined;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    setWidth(element.clientWidth);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context || width === 0) return;
    const ratio = window.devicePixelRatio || 1;
    element.width = Math.round(width * ratio);
    element.height = Math.round(height * ratio);
    const style = getComputedStyle(element);
    const color = (name: string): string => style.getPropertyValue(name).trim();
    const columns = element.width;
    const wave = { x: 0, y: 0, width: columns, height: WAVE_HEIGHT * ratio };

    context.clearRect(0, 0, element.width, element.height);
    // The graticule: time marks down the screen, and the levels a sample can reach.
    context.fillStyle = color("--grid");
    for (const mark of timeMarks(total, width)) {
      context.fillRect(
        Math.round((mark / total) * (columns - 1)),
        0,
        1,
        (height - AXIS_HEIGHT) * ratio,
      );
    }
    if (!ghost) {
      for (const level of [0.25, 0.5, 0.75]) {
        context.fillRect(0, Math.round(wave.height * level), columns, 1);
      }
    }

    const across = (seconds: number): number =>
      Math.max(1, Math.round((seconds / total) * columns));
    const span = across(take.seconds);
    const trace = envelopeOf(take.audio.channels, span);
    const behind = ghost ? envelopeOf(ghost.channels, across(secondsOf(ghost))) : null;
    // A quiet sound is magnified, by a power of two, until it fills the screen: the scale says by how much.
    const peak = Math.max(peakOf(trace), behind ? peakOf(behind) : 0);
    const zoom = peak > 0 && peak < 1 ? Math.min(256, 2 ** Math.floor(Math.log2(1 / peak))) : 1;
    const scale =
      zoom === 1 ? "full height is ±1" : `magnified ${zoom}×, full height is ±${1 / zoom}`;
    /** Words on the screen, on a patch of its glass so that they read over a trace too. */
    const note = (text: string, y: number, ink: string, side: "left" | "right" = "left"): void => {
      context.font = `${12 * ratio}px ${color("--font")}`;
      context.textBaseline = "middle";
      context.textAlign = "left";
      const wide = context.measureText(text).width;
      const x = side === "left" ? 8 * ratio : columns - wide - 8 * ratio;
      context.globalAlpha = 0.85;
      context.fillStyle = color("--screen");
      context.fillRect(x - 4 * ratio, y - 9 * ratio, wide + 8 * ratio, 18 * ratio);
      context.globalAlpha = 1;
      context.fillStyle = ink;
      context.fillText(text, x, y + ratio);
    };
    // Where the body ends and the tail begins: what rings on after the sound is over. It is
    // the sound of now that is marked, so the mark stays out of the snapshot's lane.
    const { body } = take.audio;
    if (body > 0 && take.seconds - body > total * 0.05) {
      const x = Math.round((body / total) * (columns - 1));
      const foot = behind ? wave.height / 2 : wave.height;
      context.fillStyle = color("--screen-ink");
      for (let y = 0; y < foot; y += 6 * ratio) context.fillRect(x, y, ratio, 3 * ratio);
      context.font = `${12 * ratio}px ${color("--font")}`;
      context.textBaseline = "bottom";
      context.textAlign = "left";
      context.fillText("tail", x + 6 * ratio, foot - 5 * ratio);
    }
    if (behind) {
      // Two sounds, two lanes, one scale: what it is now over what the snapshot holds.
      const half = wave.height / 2;
      context.fillStyle = color("--grid");
      context.fillRect(0, Math.round(half), columns, ratio);
      drawEnvelope(context, trace, { ...wave, height: half }, color("--trace"), zoom);
      drawEnvelope(context, behind, { ...wave, y: half, height: half }, color("--ghost"), zoom);
      note(`Now, ${scale}`, 13 * ratio, color("--trace"));
      note("Snapshot, on the same scale", half + 13 * ratio, color("--ghost"));
    } else {
      drawEnvelope(context, trace, wave, color("--trace"), zoom);
      note(scale.charAt(0).toUpperCase() + scale.slice(1), 13 * ratio, color("--screen-ink"));
    }

    if (spectrum) {
      const cells = Math.min(span, 720);
      const rows = 96;
      const levels = spectrogramOf(take.audio.channels, take.audio.sampleRate, cells, rows);
      const image = new ImageData(cells, rows);
      for (let i = 0; i < levels.length; i++) {
        const [r, g, b] = heat(levels[i] ?? 0);
        image.data.set([r, g, b, 255], i * 4);
      }
      const buffer = new OffscreenCanvas(cells, rows);
      buffer.getContext("2d")?.putImageData(image, 0, 0);
      context.imageSmoothingEnabled = true;
      context.drawImage(buffer, 0, wave.height + ratio, span, SPECTRUM_HEIGHT * ratio - ratio);
      for (const hz of [100, 1000, 10_000]) {
        const share =
          1 - Math.log(hz / SPECTRUM_LOW_HZ) / Math.log(SPECTRUM_HIGH_HZ / SPECTRUM_LOW_HZ);
        const y = wave.height + share * SPECTRUM_HEIGHT * ratio;
        note(hz >= 1000 ? `${hz / 1000} kHz` : `${hz} Hz`, y, color("--screen-ink"));
      }
      // Two sounds are drawn above, one spectrum below: say whose.
      if (behind) note("Spectrum of now", wave.height + 13 * ratio, color("--trace"), "right");
    }

    context.fillStyle = color("--screen-ink");
    context.font = `${12 * ratio}px ${color("--font")}`;
    context.textBaseline = "middle";
    const marks = timeMarks(total, width);
    marks.forEach((mark, index) => {
      const x = Math.round((mark / total) * (columns - 1));
      const last = index === marks.length - 1 && x > columns - 48 * ratio;
      context.textAlign = index === 0 ? "left" : last ? "right" : "center";
      const at = index === 0 ? 8 * ratio : last ? columns - 8 * ratio : x;
      context.fillText(label(mark), at, (height - AXIS_HEIGHT / 2) * ratio);
    });
  }, [take, ghost, width, spectrum, total, height]);

  // The playhead follows the deck while one of this screen's sounds plays.
  useEffect(() => {
    let request = 0;
    const tick = (): void => {
      const line = head.current;
      const playing = deck.playing;
      const position = playing && keys.includes(playing.key) ? deck.position() : null;
      if (line) {
        line.hidden = position === null;
        if (position !== null) line.style.left = `${Math.min(100, (position / total) * 100)}%`;
      }
      request = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(request);
  }, [keys.join("|"), total]);

  const seek = (event: MouseEvent): void => {
    const box = frame.current?.getBoundingClientRect();
    if (!box || box.width === 0) return;
    onSeek(Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)) * total);
  };

  /** Left and right play from a twentieth of the sound earlier or later; Home from the start. */
  const step = (event: KeyboardEvent): void => {
    const by = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (by === 0 && event.key !== "Home") return;
    event.preventDefault();
    const from = event.key === "Home" ? 0 : (deck.position() ?? 0) + (by * total) / 20;
    onSeek(Math.min(total, Math.max(0, from)));
  };

  return (
    <div
      class="screen"
      ref={frame}
      style={{ height: `${height}px` }}
      role="slider"
      tabIndex={0}
      aria-label="Where to play from"
      aria-valuemin={0}
      aria-valuemax={Number(total.toFixed(3))}
      aria-valuenow={0}
      aria-valuetext={`${total.toFixed(2)} seconds long; arrow keys play from earlier or later`}
      onClick={seek}
      onKeyDown={step}
    >
      <canvas ref={canvas} style={{ width: "100%", height: `${height}px` }} />
      <div class="screen-head" ref={head} style={{ height: `${height - AXIS_HEIGHT}px` }} hidden />
    </div>
  );
}
