// Splits a line into words with their places in it (docs/grammar.md `ws`).

export type Token = Readonly<{
  text: string;
  /** Offsets into the line, in UTF-16 units; `end` is exclusive. */
  start: number;
  end: number;
}>;

// Direction marks, joiners and other zero-width characters that a keyboard or
// a paste adds around right-to-left text. They mean nothing at either end of
// a word.
const INVISIBLE =
  /^[\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]$/;
const SPACE = /^\s$/;
const DIGIT = /^\p{Nd}$/u;

const at = (text: string, index: number) => text.charAt(index);

/** The part of `text` between `from` and `to` without invisible ends. */
function trimmed(text: string, from: number, to: number): Token | null {
  let start = from;
  let end = to;
  while (start < end && INVISIBLE.test(at(text, start))) start += 1;
  while (end > start && INVISIBLE.test(at(text, end - 1))) end -= 1;
  return start === end ? null : { text: text.slice(start, end), start, end };
}

// A no-break space inside a pasted number ("1 234,50" in fr-FR) groups its
// digits; anywhere else it separates words like any space.
function groupsDigits(text: string, index: number): boolean {
  const char = at(text, index);
  return (
    (char === '\u00a0' || char === '\u202f') &&
    DIGIT.test(at(text, index - 1)) &&
    [1, 2, 3].every((n) => DIGIT.test(at(text, index + n)))
  );
}

/** The words of `line` from `from` on. */
export function tokensOf(line: string, from = 0): Token[] {
  const tokens: Token[] = [];
  let start = from;
  for (let i = from; i <= line.length; i += 1) {
    const ends =
      i === line.length || (SPACE.test(at(line, i)) && !groupsDigits(line, i));
    if (!ends) continue;
    const token = trimmed(line, start, i);
    if (token !== null) tokens.push(token);
    start = i + 1;
  }
  return tokens;
}

/** One token over several, with the text between them as typed. */
export function joined(line: string, tokens: readonly Token[]): Token {
  const start = tokens[0]?.start ?? 0;
  const end = tokens.at(-1)?.end ?? start;
  return { text: line.slice(start, end), start, end };
}

/** Splits every token at `>`, which becomes a token of its own. */
export function splitAtArrows(tokens: readonly Token[]): Token[] {
  return tokens.flatMap((token) => {
    const parts: Token[] = [];
    let start = 0;
    const push = (end: number) => {
      if (end === start) return;
      parts.push({
        text: token.text.slice(start, end),
        start: token.start + start,
        end: token.start + end,
      });
    };
    for (let i = 0; i < token.text.length; i += 1) {
      if (token.text.charAt(i) !== '>') continue;
      push(i);
      start = i;
      push(i + 1);
      start = i + 1;
    }
    push(token.text.length);
    return parts;
  });
}
