/**
 * The characters of a text, one per code point: what takes a cell each in the
 * monospace and pixel faces. Not grapheme clusters, which neither face joins.
 */
export function charsOf(text: string): string[] {
  return Array.from(text);
}
