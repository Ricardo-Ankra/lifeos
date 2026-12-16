function singular(word: string): string {
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && word.endsWith('oes')) return word.slice(0, -2);
  return word.endsWith('s') ? word.slice(0, -1) : word;
}

/** The words of a food or category name that can be searched on: 3 or more letters, lower case, singular. */
export function foodWords(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter((w) => w.length >= 3)
      .map(singular),
  );
}

/** How many of `wanted` the text has. */
export function sharedWords(wanted: Set<string>, text: string): number {
  return [...foodWords(text)].filter((w) => wanted.has(w)).length;
}

/**
 * True when two names are the same words, in any order, singular or plural. Every word and number
 * counts, so "chicken breast" is not "chicken" and "2% milk" is not "milk".
 */
export function sameFood(a: string, b: string): boolean {
  const key = (text: string) =>
    [...new Set((text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).map(singular))].sort().join(' ');
  return key(a) !== '' && key(a) === key(b);
}
