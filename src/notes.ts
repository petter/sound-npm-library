type Letter = "A" | "B" | "C" | "D" | "E" | "F" | "G";
type Accidental = "" | "#" | "b";
type Octave = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

/** A pitch by name: `"C4"`, `"F#3"`, `"Bb2"`. A4 is 440 Hz. */
export type NoteName = `${Letter}${Accidental}${Octave}`;

const SEMITONE: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const NOTE = /^([A-G])([#b]?)(\d)$/;

/** Whether `value` is a note name such as `"C4"`. */
export function isNoteName(value: unknown): value is NoteName {
  return typeof value === "string" && NOTE.test(value);
}

/** The frequency of a note in Hz, for recipes that do arithmetic on a pitch. */
export function hz(note: NoteName): number {
  const match = NOTE.exec(note);
  if (!match) {
    throw new TypeError(
      `"${note}" is not a note name: write a letter, an optional # or b, and an octave, like "C4" or "F#3"`,
    );
  }
  const [, letter = "A", accidental, octave] = match;
  const step = (SEMITONE[letter] ?? 0) + (accidental === "#" ? 1 : accidental === "b" ? -1 : 0);
  const midi = 12 * (Number(octave) + 1) + step;
  return 440 * 2 ** ((midi - 69) / 12);
}
