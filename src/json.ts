/** Reading a sound back from plain data, with the same checks the builders make. */

import type { NoiseIR, PickIR, Random, SoundIR } from "./ir.ts";
import { isFiniteNode } from "./ir.ts";
import {
  atNode,
  delayNode,
  driveNode,
  envNode,
  filterNode,
  forNode,
  gainNode,
  mixNode,
  noiseNode,
  oscNode,
  panNode,
  pickNode,
  pluckNode,
  reverbNode,
  seqNode,
  silenceNode,
  tuneNode,
} from "./nodes.ts";
import { Signal, Sound } from "./sound.ts";
import { choice, makeCurve, makeLfo, makeSlide, rand, vary } from "./values.ts";

type Json = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fail(what: string): never {
  throw new TypeError(`fromJSON: ${what}`);
}

function numberAt(json: Json, key: string): number {
  const value = json[key];
  return typeof value === "number"
    ? value
    : fail(`${String(json["kind"])} ${key} must be a number`);
}

function numbers(value: unknown, what: string): number[] {
  if (!Array.isArray(value)) return fail(`${what} must be an array of numbers`);
  return value.map((item: unknown) =>
    typeof item === "number" ? item : fail(`${what} must be numbers`),
  );
}

/** Returns the object already made for `json.id`, or makes and remembers one. */
function shared<T>(known: Map<number, T>, json: Json, make: () => T): T {
  const { id } = json;
  if (typeof id !== "number") return make();
  const existing = known.get(id);
  if (existing !== undefined) return existing;
  const made = make();
  known.set(id, made);
  return made;
}

/**
 * Rebuilds values and nodes. Leaves that share an id in the data become one object again,
 * so they still share a roll.
 */
class Reviver {
  private readonly randoms = new Map<number, Random>();
  private readonly noises = new Map<number, NoiseIR>();
  private readonly picks = new Map<number, PickIR>();

  private random(json: Json): Random {
    return shared(this.randoms, json, () => {
      switch (json["kind"]) {
        case "rand":
          return rand(numberAt(json, "min"), numberAt(json, "max"));
        case "vary":
          return vary(numberAt(json, "base"), numberAt(json, "amount"));
        default:
          return choice(numbers(json["options"], "choice options"), json["weights"]);
      }
    });
  }

  /** A fixed value. Whether it suits its slot is checked by the node it lands in. */
  private leaf(value: unknown): unknown {
    if (!isRecord(value)) return value;
    const kind = value["kind"];
    if (kind === "rand" || kind === "vary" || kind === "choice") return this.random(value);
    return fail(`unknown value kind ${JSON.stringify(kind)}`);
  }

  private value(value: unknown): unknown {
    if (!isRecord(value)) return value;
    switch (value["kind"]) {
      case "slide":
        return makeSlide(
          this.leaf(value["from"]),
          this.leaf(value["to"]),
          value["over"],
          value["shape"],
        );
      case "curve": {
        const points = value["points"];
        if (!Array.isArray(points)) return fail("curve points must be an array");
        return makeCurve(
          points.map((point: unknown) => {
            if (!Array.isArray(point)) return fail("curve points must be [seconds, value] pairs");
            const [time, inner]: unknown[] = point;
            return [time, this.leaf(inner)] as const;
          }),
          value["shape"],
        );
      }
      case "lfo":
        return makeLfo(
          value["rate"],
          this.leaf(value["from"]),
          this.leaf(value["to"]),
          value["wave"] ?? "sine",
          value["shape"],
        );
      default:
        return this.leaf(value);
    }
  }

  private children(value: unknown, kind: string): SoundIR[] {
    if (!Array.isArray(value)) return fail(`${kind} needs an "of" array`);
    return value.map((child: unknown) => this.node(child));
  }

  node(json: unknown): SoundIR {
    if (!isRecord(json)) return fail("a sound must be an object with a kind");
    const value = (key: string): unknown => this.value(json[key]);
    const of = (): SoundIR => this.node(json["of"]);
    switch (json["kind"]) {
      case "osc":
        return oscNode(json["wave"], value("freq"));
      case "noise":
        return shared(this.noises, json, () => noiseNode(json["color"] ?? "white"));
      case "silence":
        return silenceNode(value("seconds"));
      case "pluck":
        return pluckNode(of(), value("decay"), value("attack"));
      case "env":
        return envNode(of(), {
          attack: value("attack"),
          decay: value("decay"),
          sustain: value("sustain"),
          hold: value("hold"),
          release: value("release"),
        });
      case "for":
        return forNode(of(), value("seconds"));
      case "gain":
        return gainNode(of(), value("level"));
      case "pan":
        return panNode(of(), value("pan"));
      case "filter":
        return filterNode(of(), json["type"], value("freq"), value("q"));
      case "drive":
        return driveNode(of(), value("amount"));
      case "delay":
        return delayNode(of(), value("time"), value("feedback"), value("mix"));
      case "reverb":
        return reverbNode(of(), value("mix"), value("decay"), value("damp"));
      case "tune":
        return tuneNode(of(), value("ratio"));
      case "at":
        return atNode(of(), value("time"));
      case "mix":
        return mixNode(this.children(json["of"], "mix"));
      case "seq":
        return seqNode(this.children(json["of"], "seq"), value("gap"));
      case "pick":
        return shared(this.picks, json, () =>
          pickNode(this.children(json["of"], "pick"), json["weights"]),
        );
      default:
        return fail(`unknown sound kind ${JSON.stringify(json["kind"])}`);
    }
  }
}

/**
 * Rebuilds a sound from the data `toJSON()` produced (or from `JSON.parse` of it).
 * Everything is checked again. Use `isSound()` to narrow the result before rendering.
 */
export function fromJSON(json: unknown): Sound | Signal {
  const node = new Reviver().node(json);
  return isFiniteNode(node) ? new Sound(node) : new Signal(node);
}
