/**
 * The mark of the builders. Everything the language is made of (values, nodes, sounds) is
 * checked when it is built and frozen afterwards, and carries this mark to say so. Data
 * written out by hand does not carry it and is refused: read it with `fromJSON()`, which
 * builds it properly. The mark is not enumerable, so copies and JSON never carry it along.
 */
const BUILT = Symbol.for("sound-npm-library.built");

/** Marks a value as built, without freezing it. */
export function mark<T extends object>(value: T): T {
  return Object.defineProperty(value, BUILT, { value: true });
}

/** Marks a value as built and freezes it. */
export function built<T extends object>(value: T): T {
  return Object.freeze(mark(value));
}

/** Whether a value was made by the builders of this library (any copy of it). */
export function isBuilt(value: unknown): boolean {
  return typeof value === "object" && value !== null && Object.hasOwn(value, BUILT);
}
