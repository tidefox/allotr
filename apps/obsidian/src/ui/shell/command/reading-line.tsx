import type { CategoryView, Money, ParsedLineView } from '@allotr/shared';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Button } from '@/components/buttons';
import { formatTerminalDay } from '@/features/today/format';
import { categoryStyles } from '@/lib/category-style';
import { formatMoney } from '@/lib/format-money';
import { categoriesQuery } from '@/lib/ledger';
import { cn } from '@/lib/utils';
import { t } from '@/messages/t';
import {
  applyFix,
  enterDoes,
  fixesFor,
  missingText,
  problemText,
} from './line-text.ts';
import { CategoryMark } from './log-parts.tsx';

// The live reading over the command line: everything the line was understood
// as, with names in full, then what is wrong or missing and what Enter does.

const locale = 'en';

const kindTone = {
  expense: 'text-negative',
  income: 'text-positive',
  transfer: 'text-text',
} as const;

function Understood({
  line,
  categories,
}: {
  line: ParsedLineView;
  categories: readonly CategoryView[];
}) {
  const styles = categoryStyles(categories);
  const category = (named: { id: string; name: string }) => (
    <span className="inline-flex items-center gap-2">
      <CategoryMark id={named.id} styles={styles} />
      {named.name}
    </span>
  );
  const typedDay = line.pieces.some((piece) => piece.field === 'date');
  const words = line.unknown.map((word) => word.text).join(' ');
  const parts: ReactNode[] = [];
  if (line.kind !== null)
    parts.push(
      <span className={cn('whitespace-nowrap', kindTone[line.kind])}>
        {t(`shell.log.kinds.${line.kind}`)}{' '}
        {[line.amount, line.foreignAmount]
          .filter((amount) => amount !== null)
          .map((amount) => formatMoney(amount, 'symbol', locale))
          .join(' · ')}
      </span>,
    );
  if (line.note !== null || words !== '')
    parts.push(<span>{line.note ?? words}</span>);
  if (line.category !== null) parts.push(category(line.category));
  for (const part of line.lines)
    parts.push(
      <span className="inline-flex items-center gap-2">
        {part.category === null ? '…' : category(part.category)}
        <span className="text-text-muted">
          {part.amount === null
            ? '…'
            : formatMoney(part.amount, 'symbol', locale)}
        </span>
      </span>,
    );
  for (const person of line.people)
    parts.push(
      <span>
        {t('shell.line.owes', {
          name: person.name ?? '…',
          amount:
            person.amount === null
              ? '…'
              : formatMoney(person.amount, 'symbol', locale),
        })}
        {person.known || person.suggestion === null ? null : (
          <span className="text-text-muted">
            {' '}
            {t('shell.line.newPerson', { known: person.suggestion })}
          </span>
        )}
      </span>,
    );
  if (line.account !== null)
    parts.push(
      <span className="text-text-muted">
        {line.toAccount === null
          ? line.account.name
          : `${line.account.name} → ${line.toAccount.name}`}
        {line.received === null
          ? ''
          : ` ${formatMoney(line.received, 'symbol', locale)}`}
      </span>,
    );
  if (typedDay && line.date !== null)
    parts.push(
      <span className="whitespace-nowrap text-text-muted">
        {formatTerminalDay(line.date, locale)}
      </span>,
    );
  if (line.time !== null)
    parts.push(<span className="text-text-muted">{line.time}</span>);
  for (const tag of line.tags)
    parts.push(<span className="text-text-muted">#{tag.name}</span>);
  if (line.funding === 'outside')
    parts.push(
      <span className="text-text-muted">
        {t('shell.log.switches.outside')}
      </span>,
    );
  if (line.spread !== null)
    parts.push(
      <span className="text-text-muted">
        {t(
          line.spread
            ? 'shell.log.switches.spread'
            : 'shell.log.switches.countToday',
        )}
      </span>,
    );
  return parts.map((part, index) => (
    <span key={index} className="flex min-w-0 items-center gap-1 wrap-anywhere">
      {part}
    </span>
  ));
}

export function ReadingLine({
  line,
  parsed,
  refused,
  left,
  leftIsStale,
  insteadLabel,
  onFix,
  onInstead,
}: {
  line: string;
  parsed: ParsedLineView;
  /** Enter was pressed on a line that cannot be logged. */
  refused: boolean;
  /** What a complete line would leave today, from the server's preview. */
  left: Money | null;
  /** It answers an earlier version of the line. */
  leftIsStale: boolean;
  /** What to do instead of a form that is not supported; null for nothing. */
  insteadLabel: string | null;
  onFix: (line: string) => void;
  onInstead: () => void;
}) {
  const categories = useQuery(categoriesQuery).data?.categories ?? [];
  const does = enterDoes(parsed);
  const picks = does === 'pick' || does === 'check';
  // With only the category to pick, an unknown word is a payee, not a slip.
  const [problem] = parsed.problems;
  const fixes = problem === undefined ? [] : fixesFor(problem);
  const { lastUsed } = parsed;
  const missing = picks ? null : missingText(parsed);
  return (
    <div
      role={refused ? 'alert' : 'status'}
      className="enter-pop flex min-h-bar flex-wrap items-center gap-x-3 bg-card px-pad py-1"
    >
      {parsed.status === 'unsupported' && parsed.form !== null ? (
        <>
          <span className="min-w-0">
            {t(`shell.line.unsupported.${parsed.form as 'lend'}`)}
          </span>
          {insteadLabel === null ? null : (
            <Button kind="bare" onPress={onInstead}>
              {insteadLabel}
            </Button>
          )}
        </>
      ) : (
        <>
          <Understood line={parsed} categories={categories} />
          {left === null ? null : (
            <span className="whitespace-nowrap">
              {t('shell.command.left')}{' '}
              <span
                className={cn(
                  'font-semibold',
                  leftIsStale
                    ? 'text-text-muted'
                    : left.amountMinor < 0
                      ? 'text-negative'
                      : 'text-positive',
                )}
              >
                {formatMoney(left, 'symbol', locale).replace('-', '−')}
              </span>
            </span>
          )}
          {does === 'pick' &&
          lastUsed !== null &&
          lastUsed.category !== null ? (
            <span className="text-text-muted">
              {t('shell.line.lastTime', {
                note: lastUsed.note,
                category: lastUsed.category.name,
              })}
            </span>
          ) : null}
          {problem === undefined || picks ? null : (
            <span className="min-w-0 text-negative wrap-anywhere">
              {problemText(problem)}
            </span>
          )}
          {missing === null ? null : (
            <span className="text-text-muted">{missing}</span>
          )}
          {parsed.notices.map((notice) => (
            <span key={notice} className="text-text-muted">
              {t(`shell.line.notices.${notice}`)}
            </span>
          ))}
          {problem === undefined
            ? null
            : fixes.map((fix) => (
                <Button
                  key={fix}
                  kind="bare"
                  className="hover:bg-canvas"
                  onPress={() => {
                    onFix(applyFix(line, problem, fix));
                  }}
                >
                  {fix === ''
                    ? t('shell.line.remove', { text: problem.text })
                    : t('shell.line.use', { text: fix })}
                </Button>
              ))}
        </>
      )}
      <span className="ml-auto whitespace-nowrap text-text-muted">
        {does === 'nothing' || (does === 'go' && insteadLabel === null)
          ? ''
          : t(`shell.line.enter.${does}`)}
      </span>
    </div>
  );
}
