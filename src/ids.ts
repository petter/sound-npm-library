/**
 * Identity. Random leaves, noise sources and picks are "one object, one roll": the same
 * object used twice has the same value both times. Ids make that survive serialisation and
 * feed the seed: each such object gets its index in first-visit, depth-first order, so an
 * id depends only on the tree, never on what other code built before it.
 */

import type { Moving, SoundIR } from "./ir.ts";
import { unreachable } from "./ir.ts";
import { isMoving, isRandom } from "./validate.ts";

/** The parameter values of a node, in the fixed order ids are assigned in. */
function nodeValues(node: SoundIR): readonly unknown[] {
  switch (node.kind) {
    case "osc":
      return [node.freq];
    case "silence":
    case "for":
      return [node.seconds];
    case "pluck":
      return [node.decay, node.attack];
    case "env":
      return [node.attack, node.decay, node.sustain, node.hold, node.release];
    case "gain":
      return [node.level];
    case "pan":
      return [node.pan];
    case "filter":
      return [node.freq, node.q];
    case "drive":
      return [node.amount];
    case "delay":
      return [node.time, node.feedback, node.mix];
    case "reverb":
      return [node.mix, node.decay, node.damp];
    case "tune":
      return [node.ratio];
    case "at":
      return [node.time];
    case "seq":
      return [node.gap];
    case "noise":
    case "mix":
    case "pick":
      return [];
    default:
      return unreachable(node);
  }
}

/** The nodes directly beneath a node. */
function nodeChildren(node: SoundIR): readonly SoundIR[] {
  switch (node.kind) {
    case "osc":
    case "noise":
    case "silence":
      return [];
    case "mix":
    case "seq":
    case "pick":
      return node.of;
    case "pluck":
    case "env":
    case "for":
    case "gain":
    case "pan":
    case "filter":
    case "drive":
    case "delay":
    case "reverb":
    case "tune":
    case "at":
      return [node.of];
    default:
      return unreachable(node);
  }
}

/** The values inside a moving value. */
function movingLeaves(value: Moving<unknown>): readonly unknown[] {
  return value.kind === "curve" ? value.points.map(([, v]) => v) : [value.from, value.to];
}

/** Gives every random leaf, noise source and pick in the tree its id. */
export function assignIds(root: SoundIR): Map<object, number> {
  const ids = new Map<object, number>();
  const claim = (item: object): void => {
    if (!ids.has(item)) ids.set(item, ids.size);
  };
  const visit = (node: SoundIR): void => {
    if (node.kind === "noise" || node.kind === "pick") claim(node);
    for (const value of nodeValues(node)) {
      if (isRandom(value)) claim(value);
      else if (isMoving(value)) {
        for (const leaf of movingLeaves(value)) if (isRandom(leaf)) claim(leaf);
      }
    }
    for (const child of nodeChildren(node)) visit(child);
  };
  visit(root);
  return ids;
}

function tagValue<T>(value: T, ids: Map<object, number>): T {
  if (isRandom(value)) {
    const id = ids.get(value) ?? 0;
    if (value.kind !== "choice") return { ...value, id };
    // Copies, so that changing the data handed out cannot change the sound it came from.
    const weights = value.weights ? { weights: [...value.weights] } : {};
    return { ...value, options: [...value.options], ...weights, id };
  }
  if (!isMoving(value)) return value;
  if (value.kind === "curve") {
    return { ...value, points: value.points.map(([time, v]) => [time, tagValue(v, ids)] as const) };
  }
  return { ...value, from: tagValue(value.from, ids), to: tagValue(value.to, ids) };
}

function tagNode(node: SoundIR, ids: Map<object, number>): SoundIR {
  const value = <T>(v: T): T => tagValue(v, ids);
  const child = (n: SoundIR): SoundIR => tagNode(n, ids);
  switch (node.kind) {
    case "osc":
      return { ...node, freq: value(node.freq) };
    case "noise":
      return { ...node, id: ids.get(node) ?? 0 };
    case "silence":
      return { ...node, seconds: value(node.seconds) };
    case "pluck":
      return { ...node, of: child(node.of), decay: value(node.decay), attack: value(node.attack) };
    case "env":
      return {
        ...node,
        of: child(node.of),
        attack: value(node.attack),
        decay: value(node.decay),
        sustain: value(node.sustain),
        hold: value(node.hold),
        release: value(node.release),
      };
    case "for":
      return { ...node, of: child(node.of), seconds: value(node.seconds) };
    case "gain":
      return { ...node, of: child(node.of), level: value(node.level) };
    case "pan":
      return { ...node, of: child(node.of), pan: value(node.pan) };
    case "filter":
      return { ...node, of: child(node.of), freq: value(node.freq), q: value(node.q) };
    case "drive":
      return { ...node, of: child(node.of), amount: value(node.amount) };
    case "delay":
      return {
        ...node,
        of: child(node.of),
        time: value(node.time),
        feedback: value(node.feedback),
        mix: value(node.mix),
      };
    case "reverb":
      return {
        ...node,
        of: child(node.of),
        mix: value(node.mix),
        decay: value(node.decay),
        damp: value(node.damp),
      };
    case "tune":
      return { ...node, of: child(node.of), ratio: value(node.ratio) };
    case "at":
      return { ...node, of: child(node.of), time: value(node.time) };
    case "mix":
      return { ...node, of: node.of.map(child) };
    case "seq":
      return { ...node, of: node.of.map(child), gap: value(node.gap) };
    case "pick": {
      const weights = node.weights ? { weights: [...node.weights] } : {};
      return { ...node, id: ids.get(node) ?? 0, of: node.of.map(child), ...weights };
    }
    default:
      return unreachable(node);
  }
}

/** A plain copy of the tree with ids written in, ready for `JSON.stringify`. */
export function serialise(root: SoundIR): SoundIR {
  return tagNode(root, assignIds(root));
}
