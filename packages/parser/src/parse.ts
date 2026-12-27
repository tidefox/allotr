import { isTypedNumber, type LineForm, type ParsedLine } from '@allotr/shared';
import {
  addPiece,
  addProblem,
  addUnknown,
  emptyLine,
  maxProblems,
  newDraft,
  type Draft,
  type LineContext,
  type Span,
} from './draft.ts';
import { parseEntry } from './entry.ts';
import { findClosest, findPartial, indexNames } from './names.ts';
import { joined, tokensOf, type Token } from './tokens.ts';
import { parseTransfer } from './transfer.ts';

// The command grammar (docs/grammar.md): deterministic, offline and pure.
// The same line, context and day always give the same answer, and no line
// makes it throw.

const maxNote = 500;

const verbs: Readonly<Record<string, LineForm>> = {
  bal: 'balance',
  payday: 'payday',
  rate: 'rate',
  undo: 'undo',
};
const verbNames = indexNames(
  Object.keys(verbs).map((name) => ({ id: name, name })),
);

/** The forms that are read but cannot be saved from a line yet. */
function unsupportedForm(
  tokens: readonly Token[],
): Readonly<{ form: LineForm; span: Span }> | null {
  const [first] = tokens;
  if (first === undefined) return null;
  const { text, start } = first;
  const lower = text.toLowerCase();
  if (text.startsWith('?')) {
    return { form: 'query', span: { start, end: start + 1 } };
  }
  const loan = /^(lend|borrow):/.exec(lower)?.[1];
  if (loan === 'lend' || loan === 'borrow') {
    return { form: loan, span: { start, end: start + loan.length + 1 } };
  }
  const verb = Object.hasOwn(verbs, lower) ? verbs[lower] : undefined;
  if (verb !== undefined) return { form: verb, span: first };
  const from = tokens.find((token) => /^from:/i.test(token.text));
  if (text.startsWith('+') && from !== undefined) {
    return {
      form: 'repay',
      span: { start: from.start, end: from.start + 'from:'.length },
    };
  }
  return null;
}

/** Reads the note and returns the words before it. */
function takeNote(
  draft: Draft,
  tokens: readonly Token[],
): Readonly<{ words: readonly Token[]; note: Span | null }> {
  const at = tokens.findIndex(({ text }) => text.startsWith('//'));
  const mark = tokens[at];
  if (mark === undefined) return { words: tokens, note: null };
  const span = joined(draft.line, tokens.slice(at));
  const note = span.text.slice(2).trim();
  if (note === '') return { words: tokens.slice(0, at), note: null };
  draft.result.note = note;
  addPiece(draft, 'note', span);
  if (note.length > maxNote) addProblem(draft, 'too-long', span);
  return { words: tokens.slice(0, at), note: span };
}

/** A line that starts with none of the grammar's forms. */
function unknownForm(draft: Draft, words: readonly Token[]): void {
  const [first] = words;
  if (first === undefined) return;
  const [verb] =
    findPartial(verbNames, first.text)?.items ??
    findClosest(verbNames, first.text);
  const span = joined(draft.line, words);
  if (verb === undefined) addProblem(draft, 'unknown-form', span);
  else addProblem(draft, 'unknown-form', first, verb.name);
  addUnknown(draft, span);
}

function parseWords(draft: Draft, all: readonly Token[]): void {
  const { result } = draft;
  const unsupported = unsupportedForm(all);
  if (unsupported !== null) {
    result.status = 'unsupported';
    result.form = unsupported.form;
    addPiece(draft, 'form', unsupported.span);
    return;
  }
  const { words, note } = takeNote(draft, all);
  const [first] = words;
  if (first === undefined) {
    // Only a note.
    if (note !== null) addProblem(draft, 'unknown-form', note);
    return;
  }
  const sign = first.text.charAt(0);
  if (sign === '=') {
    parseTransfer(draft, words, note);
  } else if (sign === '-' || sign === '−') {
    parseEntry(draft, words, 'expense', sign, note);
  } else if (sign === '+') {
    parseEntry(draft, words, 'income', sign, note);
  } else if (/^[–—﹣－＋]/.test(sign)) {
    // Dashes that keyboards put in place of a minus.
    const kind = sign === '＋' ? 'income' : 'expense';
    addProblem(
      draft,
      'unknown-sign',
      { start: first.start, end: first.start + 1 },
      kind === 'income' ? '+' : '-',
    );
    parseEntry(draft, words, kind, sign, note);
  } else if (isTypedNumber(first.text.replace(/^\p{Sc}/u, ''))) {
    const signed = ['-', '+'].map((s) => ({ text: s + first.text, id: null }));
    addProblem(draft, 'missing-sign', first, `-${first.text}`, signed);
    parseEntry(draft, words, null, '', note);
  } else {
    unknownForm(draft, words);
  }
}

const byPlace = (a: Span, b: Span) => a.start - b.start || a.end - b.end;

/** What a line means, however much of it is typed. */
export function parseLine(line: string, context: LineContext): ParsedLine {
  // Leading blank lines are only space; the first line with text counts.
  const from = line.length - line.trimStart().length;
  const broken = /[\n\r\u2028\u2029]/.exec(line.slice(from));
  const end = broken === null ? line.length : from + broken.index;
  const text = line.slice(0, end);
  const tokens = tokensOf(text);
  if (tokens.length === 0) return emptyLine();

  const more = tokensOf(line, end);
  const last = tokens.at(-1);
  const typing =
    last !== undefined && more.length === 0 && !/\s/.test(line.slice(last.end));
  const draft = newDraft(text, typing ? last.end : end + 1, context);
  parseWords(draft, tokens);

  const { result } = draft;
  if (more.length > 0 && result.status !== 'unsupported') {
    const { start, end: stop, text: extra } = joined(line, more);
    result.problems.push({
      code: 'several-lines',
      text: extra,
      start,
      end: stop,
      suggestion: '',
      candidates: [],
    });
  }
  result.problems.sort(byPlace).splice(maxProblems);
  result.pieces.sort(byPlace);
  if (result.status === 'unsupported') return result;
  // Only a note mark so far.
  if (result.form === null && result.problems.length === 0) return result;
  result.status =
    result.problems.length > 0
      ? 'invalid'
      : result.missing.length > 0
        ? 'incomplete'
        : 'ready';
  return result;
}
