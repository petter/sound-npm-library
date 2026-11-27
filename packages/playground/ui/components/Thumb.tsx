/**
 * A small screen: the waveform of a sound in a list. Rendered when it comes into view and
 * there is time, and until then shown as a screen that is waiting, not as a silent sound.
 */

import type { JSX } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";

import type { Entry } from "../../shared/model.ts";
import { playKey } from "../actions.ts";
import type { Take } from "../audio.ts";
import { deck, tryTake } from "../audio.ts";
import { drawEnvelope, envelopeOf, peakOf } from "../draw.ts";

const waiting: (() => void)[] = [];
let running = false;

/** Does things one after the other, letting the page breathe in between. */
function later(task: () => void): () => void {
  waiting.push(task);
  const run = (): void => {
    const next = waiting.shift();
    if (!next) {
      running = false;
      return;
    }
    next();
    setTimeout(run, 0);
  };
  if (!running) {
    running = true;
    setTimeout(run, 0);
  }
  return () => {
    const index = waiting.indexOf(task);
    if (index !== -1) waiting.splice(index, 1);
  };
}

export interface ThumbProps {
  readonly entry: Entry;
  readonly seed: number;
  readonly sampleRate: number;
  /** Called with the length of the sound once it is rendered. */
  readonly onTake?: (take: Take) => void;
  readonly width?: number;
  readonly height?: number;
}

export function Thumb(props: ThumbProps): JSX.Element {
  const { entry, seed, sampleRate, onTake, width = 168, height = 36 } = props;
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const [take, setTake] = useState<Take | Error | null>(null);
  const [seen, setSeen] = useState(false);
  const key = playKey(entry, seed);

  // Only what is on the page, or about to be, is worth rendering: a list may be hundreds long.
  useEffect(() => {
    const element = box.current;
    if (!element) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((each) => each.isIntersecting)) setSeen(true);
      },
      { rootMargin: "300px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setTake(null);
    if (!seen) return undefined;
    return later(() => {
      const made = tryTake(entry.sound, seed, sampleRate);
      setTake(made);
      if (!(made instanceof Error)) onTake?.(made);
    });
  }, [entry.sound, seed, sampleRate, seen]);

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context) return;
    const ratio = window.devicePixelRatio || 1;
    element.width = width * ratio;
    element.height = height * ratio;
    context.clearRect(0, 0, element.width, element.height);
    if (!take || take instanceof Error) return;
    const color = getComputedStyle(element).getPropertyValue("--trace").trim();
    const area = { x: 0, y: 2 * ratio, width: element.width, height: element.height - 4 * ratio };
    // The shape, not the level: as tall as it goes, with the quiet parts lifted into view.
    const envelope = envelopeOf(take.audio.channels, element.width);
    drawEnvelope(context, envelope, area, color, 1 / Math.max(peakOf(envelope), 1e-4), 0.5);
  }, [take, width, height]);

  useEffect(() => {
    let request = 0;
    const follow = (): void => {
      const line = head.current;
      const position = deck.playing?.key === key ? deck.position() : null;
      if (line) {
        line.hidden = position === null;
        if (position !== null && deck.playing) {
          line.style.left = `${Math.min(100, (position / Math.max(0.001, deck.playing.seconds)) * 100)}%`;
        }
      }
      if (deck.playing?.key === key) request = requestAnimationFrame(follow);
    };
    follow();
    const stop = deck.subscribe(follow);
    return () => {
      stop();
      cancelAnimationFrame(request);
    };
  }, [key]);

  const state = take === null ? " thumb-waiting" : take instanceof Error ? " thumb-failed" : "";
  return (
    <div
      ref={box}
      class={`thumb${state}`}
      style={{ width: `${width}px`, height: `${height}px` }}
      title={take instanceof Error ? take.message : undefined}
    >
      <canvas ref={canvas} style={{ width: `${width}px`, height: `${height}px` }} />
      <div class="screen-head" ref={head} hidden />
      {take instanceof Error ? (
        <span class="thumb-error">{width > 100 ? "cannot be rendered" : "!"}</span>
      ) : null}
    </div>
  );
}
