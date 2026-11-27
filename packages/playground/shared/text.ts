/** Names into words: how a file or an export becomes something to read. */

/** The words of an identifier or a file name: `diceThrown`, `dice-thrown` and `dice_thrown` alike. */
export function words(name: string): string[] {
  return name
    .replaceAll(/([a-z\d])([A-Z])/g, "$1 $2")
    .replaceAll(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .split(/[\s\-_.]+/)
    .filter((word) => word !== "");
}

/** A capitalised word in lower case; an abbreviation as it is. */
function lower(word: string): string {
  return /^[A-Z][a-z]/.test(word) ? word.toLowerCase() : word;
}

/** `diceThrown` becomes `Dice thrown`; `bellC5` becomes `Bell C5`. */
export function humanize(name: string): string {
  const [first = "", ...rest] = words(name);
  return [first.charAt(0).toUpperCase() + first.slice(1), ...rest.map(lower)].join(" ");
}

/** Lower case, dashes: safe in a URL and as a file name. */
export function slug(text: string): string {
  return words(text)
    .map((word) => word.toLowerCase().replaceAll(/[^a-z\d]+/g, ""))
    .filter((word) => word !== "")
    .join("-");
}
