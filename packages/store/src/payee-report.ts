import { topPayees } from '@allotr/core';
import {
  localDateIn,
  type LocalDate,
  type PayeeReportView,
} from '@allotr/shared';
import type { Kysely } from 'kysely';
import type { DB } from './schema.ts';
import { payeeBook } from './payees.ts';
import { resolveReportPeriod } from './report-period.ts';
import { loadView } from './today.ts';

// Top payees for a payday cycle or a calendar month, computed from the
// ledger on each read. The period is resolved as in the category report.

type Query = Readonly<{
  period: 'cycle' | 'month';
  cycle?: LocalDate | undefined;
  month?: string | undefined;
  limit: number;
}>;

export async function payeeReport(
  db: Kysely<DB>,
  userId: string,
  query: Query,
  now: Date,
): Promise<PayeeReportView> {
  const [loaded, payees] = await db
    .transaction()
    .execute(
      async (trx) =>
        [await loadView(trx, userId), await payeeBook(trx, userId)] as const,
    );
  const today = localDateIn(now, loaded.timeZone);
  const range = resolveReportPeriod(loaded.view, today, query);
  const { from, to } = range;
  return {
    period: query.period,
    from,
    to,
    currencies: topPayees(
      loaded.view,
      { from, to, within: range.span?.has },
      query.limit,
      payees,
    ).map((g) => ({
      currency: g.currency,
      total: g.total,
      payees: g.payees.map((p) => ({
        payeeId: p.payeeId,
        payee: p.payee,
        count: p.count,
        total: p.total,
      })),
      more: g.more,
      unnamed: g.unnamed,
    })),
  };
}
