import type { LineProblem, ParsedLineView } from '@allotr/shared';
import { needsOnlyCategory } from '@/features/quick-entry/from-line';
import { t } from '@/messages/t';

// The reading of a typed line in words (docs/grammar.md "Errors").

/** What Enter does with a line as it is read now. */
export type EnterDoes =
  'log' | 'check' | 'pick' | 'open' | 'go' | 'fix' | 'nothing';

export function enterDoes(line: ParsedLineView): EnterDoes {
  switch (line.status) {
    case 'empty':
      return 'nothing';
    case 'unsupported':
      return 'go';
    case 'ready':
      return 'log';
    case 'incomplete':
    case 'invalid':
      // A payee logged before brings its category along; the panel shows it
      // before anything is saved.
      if (needsOnlyCategory(line))
        return line.lastUsed?.match === 'exact' &&
          line.lastUsed.category !== null
          ? 'check'
          : 'pick';
      if (line.problems.length > 0) return 'fix';
      return line.amount === null && line.foreignAmount === null
        ? 'nothing'
        : 'open';
  }
}

/**
 * True when a name was read from less than all of it. Logging such a line
 * waits until the reading was on screen, so the full name was seen.
 */
export function hasGuess(line: ParsedLineView): boolean {
  const short = (named: { match: string } | null) =>
    named !== null && (named.match === 'prefix' || named.match === 'last-word');
  return (
    short(line.account) ||
    short(line.toAccount) ||
    short(line.category) ||
    line.lines.some((part) => short(part.category)) ||
    line.tags.some(short)
  );
}

/** The first problem as a sentence. */
export function problemText(problem: LineProblem): string {
  return t(`shell.line.problems.${problem.code}`, { text: problem.text });
}

/**
 * What to offer in place of the text with the problem: every reading of an
 * ambiguous one, else the closest valid text. An empty one removes it.
 */
export function fixesFor(problem: LineProblem): string[] {
  const texts = problem.candidates.map((candidate) => candidate.text);
  const all =
    texts.length > 0
      ? texts
      : problem.suggestion === null
        ? []
        : [problem.suggestion];
  return [...new Set(all)].slice(0, 3);
}

/** The line with a fix in place of the text it corrects. */
export function applyFix(
  line: string,
  problem: Pick<LineProblem, 'start' | 'end'>,
  fix: string,
): string {
  const before = line.slice(0, problem.start);
  const after = line.slice(problem.end);
  // Taking a word out leaves two spaces where it stood.
  return fix === ''
    ? `${before.trimEnd()} ${after.trimStart()}`.trim()
    : `${before}${fix}${after}`;
}

/** "still needs a category and an amount", or null when nothing is missing. */
export function missingText(line: ParsedLineView): string | null {
  const parts = line.missing.map((field) => t(`shell.line.missing.${field}`));
  return parts.length === 0
    ? null
    : t('shell.line.needs', {
        parts: new Intl.ListFormat('en').format(parts),
      });
}
