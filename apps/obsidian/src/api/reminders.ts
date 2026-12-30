import { dueReminders, type DueReminder } from '@allotr/core';
import {
  formatMoney,
  localDateIn,
  type ReminderListView,
} from '@allotr/shared';
import type { Kysely } from 'kysely';
import {
  type DB,
  listRecurring,
  readLedgerSettings,
  loadView,
} from '@allotr/store';
import type { Logger } from './logger.ts';
import { t } from './messages/t.ts';

// Reminders (ADR 0024): the plugin asks the core for what is due today and
// records each reminder once. The wording comes from the message catalogue in the
// user's locale and is stored as composed; the web app shows it as it is.

type Texts = Readonly<{ title: string; body: string; url: string }>;

/** Where a repeating entry's reminder leads: the list it is in. */
const RECURRING_URL = '/budget/bills';

// The due dates of repeating entries that wait for the user (docs/domain.md
// "Recurring entries"): each is reminded of once.
async function recurringReminders(
  db: Kysely<DB>,
  userId: string,
  locale: string,
  now: Date,
): Promise<(Texts & { key: string })[]> {
  const waiting = await listRecurring(db, userId, now);
  if (waiting.every((r) => r.open.length === 0)) return [];
  const accounts = await db
    .selectFrom('accounts')
    .select(['id', 'name'])
    .where('user_id', '=', userId)
    .execute();
  const name = (id: string | null) =>
    accounts.find((a) => a.id === id)?.name ?? '';
  return waiting.flatMap((r) =>
    r.open.map(({ dueOn }) => ({
      key: `recurring:${r.id}:${dueOn}`,
      title: t(locale, 'reminders.recurringDue.title', {
        name:
          r.note ??
          r.payee ??
          (r.kind === 'income'
            ? name(r.accountId)
            : `${name(r.accountId)} → ${name(r.toAccountId)}`),
        date: dueOn,
      }),
      body: t(locale, 'reminders.recurringDue.body', {
        amount: formatMoney(r.amount, locale),
      }),
      url: RECURRING_URL,
    })),
  );
}

function describe(
  reminder: DueReminder,
  names: ReadonlyMap<string, string>,
  locale: string,
): Texts {
  switch (reminder.kind) {
    case 'bill_due': {
      const name =
        names.get(reminder.billId) ?? t(locale, 'reminders.unnamedBill');
      return {
        title: t(locale, 'reminders.billDue.title', {
          name,
          date: reminder.dueOn,
        }),
        body: t(locale, 'reminders.billDue.body', {
          amount: formatMoney(reminder.amount, locale),
        }),
        url: '/budget#bills',
      };
    }
    case 'iou_due': {
      const amount = formatMoney(reminder.outstanding, locale);
      const { person } = reminder;
      return reminder.direction === 'owed-to-me'
        ? {
            title: t(locale, 'reminders.iouDue.owedToMe.title', { person }),
            body: t(locale, 'reminders.iouDue.owedToMe.body', { amount }),
            url: '/budget#ious',
          }
        : {
            title: t(locale, 'reminders.iouDue.owedByMe.title', { person }),
            body: t(locale, 'reminders.iouDue.owedByMe.body', { amount }),
            url: '/budget#ious',
          };
    }
    case 'iou_overdue': {
      const amount = formatMoney(reminder.outstanding, locale);
      const { person, daysOverdue: count } = reminder;
      return reminder.direction === 'owed-to-me'
        ? {
            title: t(locale, 'reminders.iouOverdue.owedToMe.title', {
              person,
              count,
            }),
            body: t(locale, 'reminders.iouOverdue.owedToMe.body', { amount }),
            url: '/budget#ious',
          }
        : {
            title: t(locale, 'reminders.iouOverdue.owedByMe.title', {
              person,
              count,
            }),
            body: t(locale, 'reminders.iouOverdue.owedByMe.body', { amount }),
            url: '/budget#ious',
          };
    }
    case 'weekly_review':
      return {
        title: t(locale, 'reminders.weeklyReview.title'),
        body: t(locale, 'reminders.weeklyReview.body'),
        url: '/',
      };
  }
}

export type RunSummary = Readonly<{ created: number }>;

/** One pass over every user. Safe to run as often as wanted. */
export async function runReminders(
  db: Kysely<DB>,
  now: Date,
  logger?: Logger,
): Promise<RunSummary> {
  const users = await db.selectFrom('users').select('id').execute();
  let created = 0;
  for (const { id: userId } of users) {
    try {
      const { view, timeZone } = await db
        .transaction()
        .execute((trx) => loadView(trx, userId));
      const { locale } = await readLedgerSettings(db, userId);
      const today = localDateIn(now, timeZone);
      const bills = await db
        .selectFrom('bills')
        .select(['id', 'name'])
        .where('user_id', '=', userId)
        .execute();
      const names = new Map(bills.map((b) => [b.id, b.name]));
      const due = [
        ...dueReminders(view, today).map((reminder) => ({
          kind: reminder.kind,
          key: reminder.key,
          ...describe(reminder, names, locale),
        })),
        ...(await recurringReminders(db, userId, locale, now)).map(
          (reminder) => ({ kind: 'recurring_due' as const, ...reminder }),
        ),
      ];
      for (const reminder of due) {
        const inserted = await db
          .insertInto('reminders')
          .values({
            id: globalThis.crypto.randomUUID(),
            user_id: userId,
            kind: reminder.kind,
            dedupe_key: reminder.key,
            title: reminder.title,
            body: reminder.body,
            url: reminder.url,
            created_at: now.toISOString(),
          })
          .onConflict((oc) => oc.columns(['user_id', 'dedupe_key']).doNothing())
          .executeTakeFirst();
        if (inserted.numInsertedOrUpdatedRows === 0n) continue;
        created += 1;
      }
    } catch (error) {
      // One user's problem must not stop the others' reminders.
      logger?.error({ err: error, userId }, 'reminders failed for a user');
    }
  }
  return { created };
}

export async function listReminders(
  db: Kysely<DB>,
  userId: string,
): Promise<ReminderListView> {
  const rows = await db
    .selectFrom('reminders')
    .selectAll()
    .where('user_id', '=', userId)
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
    .limit(50)
    .execute();
  const unread = await db
    .selectFrom('reminders')
    .select((eb) => eb.fn.countAll<number>().as('count'))
    .where('user_id', '=', userId)
    .where('read_at', 'is', null)
    .executeTakeFirstOrThrow();
  return {
    reminders: rows.map((row) => ({
      id: row.id,
      kind: row.kind as ReminderListView['reminders'][number]['kind'],
      title: row.title,
      body: row.body,
      url: row.url,
      createdAt: row.created_at,
      readAt: row.read_at,
    })),
    unread: unread.count,
  };
}

export async function markRead(
  db: Kysely<DB>,
  userId: string,
  ids: readonly string[] | undefined,
  now: Date,
): Promise<void> {
  let query = db
    .updateTable('reminders')
    .set({ read_at: now.toISOString() })
    .where('user_id', '=', userId)
    .where('read_at', 'is', null);
  if (ids !== undefined) query = query.where('id', 'in', [...ids]);
  await query.execute();
}
