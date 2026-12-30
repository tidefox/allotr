import { adjustmentOnlyCategories } from './adjustments.ts';
import {
  accountId,
  adjustmentEntries,
  findLastUse,
  lastUses,
  type LastUses,
  type LedgerView,
} from '@allotr/core';
import {
  localDateIn,
  localTimeIn,
  type CurrencyCode,
  type LastUsedView,
  type LedgerSettingsView,
  type LocalDate,
  type LocalTime,
} from '@allotr/shared';
import { sql } from 'kysely';
import { RequestProblem } from './domain-errors.ts';
import { readLedgerSettings } from './ledger-settings.ts';
import { type Db } from './store.ts';
import { listTags } from './tags.ts';
import { loadView } from './today.ts';

// What a typed line is read against (docs/grammar.md "Names"): the names the
// user can type and the settings that decide its defaults. Reads only.

export type LineBook = Readonly<{
  today: LocalDate;
  now: LocalTime;
  locale: string;
  defaultCurrency: CurrencyCode;
  entryTimes: LedgerSettingsView['entryTimes'];
  /** Open accounts, oldest first. */
  accounts: readonly Readonly<{
    id: string;
    name: string;
    currency: CurrencyCode;
  }>[];
  /** Categories that are not merged away. */
  categories: readonly Readonly<{
    id: string;
    name: string;
    kind: 'expense' | 'income' | 'transfer';
    defaultAccountId: string | null;
  }>[];
  tags: readonly Readonly<{ id: string; name: string }>[];
  /** Names from IOUs, the most recently used first. */
  people: readonly string[];
  defaultAccountId: string | null;
}>;

async function knownPeople(db: Db, userId: string): Promise<string[]> {
  const rows = await db
    .selectFrom('ious')
    .select([
      'person',
      (eb) => eb.fn.max('created_at').as('last'),
      sql<string>`lower(person)`.as('key'),
    ])
    .where('user_id', '=', userId)
    .groupBy('key')
    .orderBy('last', 'desc')
    .orderBy('key')
    .execute();
  return rows.map((row) => row.person);
}

/** The account a request names as the default must be an open one. */
async function checkDefaultAccount(
  db: Db,
  userId: string,
  id: string,
): Promise<void> {
  const row = await db
    .selectFrom('accounts')
    .select('archived')
    .where('user_id', '=', userId)
    .where('id', '=', id)
    .where('system_role', 'is', null)
    .executeTakeFirst();
  if (row === undefined) {
    throw new RequestProblem(
      404,
      'account_not_found',
      'There is no such account.',
    );
  }
  if (row.archived === 1) {
    throw new RequestProblem(
      409,
      'account_archived',
      'This account is archived.',
    );
  }
}

export async function loadLineBook(
  db: Db,
  userId: string,
  defaultAccountId: string | null,
  now: Date,
): Promise<LineBook> {
  if (defaultAccountId !== null) {
    await checkDefaultAccount(db, userId, defaultAccountId);
  }
  const [settings, accounts, categories, tags, people, hidden] =
    await Promise.all([
      readLedgerSettings(db, userId),
      db
        .selectFrom('accounts')
        .select(['id', 'name', 'currency'])
        .where('user_id', '=', userId)
        .where('system_role', 'is', null)
        .where('archived', '=', 0)
        .orderBy('created_at')
        .orderBy('id')
        .execute(),
      db
        .selectFrom('categories')
        .select(['id', 'name', 'kind', 'default_account_id'])
        .where('user_id', '=', userId)
        .where('merged_into_id', 'is', null)
        .orderBy('position')
        .orderBy('name')
        .orderBy('id')
        .execute(),
      listTags(db, userId),
      knownPeople(db, userId),
      adjustmentOnlyCategories(db, userId),
    ]);
  return {
    today: localDateIn(now, settings.timeZone),
    now: localTimeIn(now, settings.timeZone),
    locale: settings.locale,
    defaultCurrency: settings.defaultCurrency,
    entryTimes: settings.entryTimes,
    accounts: accounts.map((row) => ({
      ...row,
      currency: row.currency as CurrencyCode,
    })),
    categories: categories
      .filter((c) => !hidden.has(c.id))
      .map((row) => ({
        id: row.id,
        name: row.name,
        kind: row.kind as LineBook['categories'][number]['kind'],
        defaultAccountId: row.default_account_id,
      })),
    tags,
    people,
    defaultAccountId,
  };
}

// The loaded ledger is the same object until something writes, so what is
// read from it once is kept for as long as it lives (ledger-cache.ts).
const usesOf = new WeakMap<LedgerView, LastUses>();

/** Where a merged category's entries count now. */
async function currentCategory(
  db: Db,
  userId: string,
  id: string,
): Promise<{ id: string; name: string } | null> {
  const row = await db
    .selectFrom('categories as c')
    .leftJoin('categories as target', 'target.id', 'c.merged_into_id')
    .select([
      sql<string>`coalesce(target.id, c.id)`.as('id'),
      sql<string>`coalesce(target.name, c.name)`.as('name'),
    ])
    .where('c.user_id', '=', userId)
    .where('c.id', '=', id)
    .executeTakeFirst();
  return row ?? null;
}

/** The category and account last used with a payee like this text. */
export async function lastUsedWith(
  db: Db,
  userId: string,
  kind: 'expense' | 'income',
  text: string,
  book: LineBook,
): Promise<LastUsedView | null> {
  const { view } = await loadView(db, userId);
  let uses = usesOf.get(view);
  if (uses === undefined) {
    uses = lastUses(view.chart, view.ledger, adjustmentEntries(view));
    usesOf.set(view, uses);
  }
  const found = findLastUse(uses, kind, text);
  if (found === null) return null;
  const { use, match } = found;
  const account = book.accounts.find(
    (a) => use.accountId !== null && accountId(a.id) === use.accountId,
  );
  return {
    text,
    note: use.note,
    match,
    category:
      use.categoryId === null
        ? null
        : await currentCategory(db, userId, use.categoryId),
    account:
      account === undefined ? null : { id: account.id, name: account.name },
    on: use.on,
  };
}
