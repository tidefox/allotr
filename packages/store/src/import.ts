import {
  accountId,
  balanceOf,
  budgetSwitch,
  payeeId,
  writeOff,
  transactionId,
  type TransactionId,
} from '@allotr/core';
import type {
  Bundle,
  BundleTransaction,
  CreateTransactionBody,
  ImportResult,
  LocalDate,
  Money,
} from '@allotr/shared';
import type { Kysely } from 'kysely';
import type { DB } from './schema.ts';
import { finishSetup } from './setup.ts';
import { atPath, isDomainError, RequestProblem } from './domain-errors.ts';
import { insertAccount } from './accounts.ts';
import { latestDay } from './bill-carry.ts';
import { insertBill, insertBillSkip, insertImportedPayment } from './bills.ts';
import { insertCategory } from './categories.ts';
import { findOrCreatePayee, setPayeeDetails } from './payees.ts';
import {
  importBudgets,
  importCover,
  importPoolMoves,
  importPools,
} from './import-budgets.ts';
import { createIouIn, recordRepaymentIn, writeOffIouIn } from './ious.ts';
import {
  categoriesToRemove,
  categoryKey,
  listsEveryCategory,
  nameKey,
  resolveBundle,
  type ExistingCategory,
} from './import-resolve.ts';
import { importLook } from './appearance-settings.ts';
import { applyLedgerSettings, recordLedgerStart } from './ledger-settings.ts';
import { uniquely } from './sqlite-errors.ts';
import { upsertRate } from './rates.ts';
import {
  appendTransaction,
  ensureSystemAccounts,
  loadChart,
  loadLedger,
  newEntry,
  userToday,
  type Db,
} from './store.ts';
import { createTag, listTags } from './tags.ts';
import { saveStatementKey } from './statement-keys.ts';
import { recordTransaction, storeTransaction } from './transactions.ts';
import { newId } from './ids.ts';
import { recordRefundIn } from './refunds.ts';
import {
  checkRecurringAccounts,
  insertRecurring,
  setRecurringDate,
  type NewRecurring,
} from './recurring.ts';
import { importWithdrawalLinks } from './withdrawal-links.ts';

// Fills an empty ledger from a bundle (docs/architecture.md "Import
// bundle"). One database transaction and the same writes the API uses; a
// refusal names the bundle item it came from, and nothing is written.

async function isEmpty(db: Db, userId: string): Promise<boolean> {
  const first = (table: 'transactions' | 'bills' | 'fx_rates' | 'recurring') =>
    db
      .selectFrom(table)
      .select('id')
      .where('user_id', '=', userId)
      .executeTakeFirst();
  const found = await Promise.all([
    db
      .selectFrom('accounts')
      .select('id')
      .where('user_id', '=', userId)
      .where('system_role', 'is', null)
      .executeTakeFirst(),
    first('transactions'),
    first('bills'),
    first('fx_rates'),
    first('recurring'),
    // The pools and the Buffer every user starts with do not count.
    db
      .selectFrom('pools')
      .select('id')
      .where('user_id', '=', userId)
      .where('default_for', 'is', null)
      .executeTakeFirst(),
    db
      .selectFrom('budgets')
      .select('id')
      .where('user_id', '=', userId)
      .where('kind', '<>', 'buffer')
      .executeTakeFirst(),
  ]);
  return found.every((row) => row === undefined);
}

async function existingCategories(
  db: Db,
  userId: string,
): Promise<ExistingCategory[]> {
  const rows = await db
    .selectFrom('categories')
    .select(['id', 'name', 'kind', 'parent_id', 'is_paycheck'])
    .where('user_id', '=', userId)
    .where('merged_into_id', 'is', null)
    .execute();
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    kind: row.kind as ExistingCategory['kind'],
    parentId: row.parent_id,
    isPaycheck: row.is_paycheck === 1,
  }));
}

/** Removes the starter categories the bundle does not have. */
async function removeOtherCategories(
  trx: Db,
  userId: string,
  bundle: Bundle,
): Promise<void> {
  const removed = categoriesToRemove(
    bundle,
    await existingCategories(trx, userId),
  );
  if (removed.length === 0) return;
  // In one statement, so a parent can go together with its children.
  await trx
    .deleteFrom('categories')
    .where('user_id', '=', userId)
    .where('id', 'in', removed)
    .execute();
}

/** Gives each listed category what the bundle says, or the plain default. */
async function applyCategoryDetails(
  trx: Db,
  userId: string,
  bundle: Bundle,
  categoryIds: ReadonlyMap<string, string>,
  now: Date,
): Promise<void> {
  for (const category of bundle.categories) {
    const { name, parent, incomeClass, spread, colour, icon } = category;
    const key =
      parent === undefined
        ? nameKey(name)
        : `${nameKey(parent)}/${nameKey(name)}`;
    await trx
      .updateTable('categories')
      .set({
        name,
        income_class: incomeClass ?? 'earned',
        spread: spread === undefined ? null : spread ? 1 : 0,
        colour: colour ?? null,
        icon: icon ?? null,
        updated_at: now.toISOString(),
      })
      .where('user_id', '=', userId)
      .where('id', '=', lookup(categoryIds, key))
      .execute();
  }
}

// Runs one item's write; a refusal points at that item.
async function at<T>(path: string, write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (isDomainError(error)) throw atPath(error, path);
    throw error;
  }
}

// The resolve pass checked every name, so a miss is a bug.
function lookup(map: ReadonlyMap<string, string>, key: string): string {
  const id = map.get(key);
  if (id === undefined) throw new Error(`import: unresolved "${key}"`);
  return id;
}

function earliestDay(bundle: Bundle): LocalDate | undefined {
  return bundle.transactions.map((t) => t.occurredOn).sort()[0];
}

type SpendOrTransfer = Exclude<
  BundleTransaction,
  { kind: 'write_off' | 'iou' | 'iou_payment' | 'iou_write_off' | 'refund' }
>;

function toBody(
  entry: SpendOrTransfer,
  account: (name: string) => string,
  category: (path: string) => string,
  tagIds: string[],
): CreateTransactionBody {
  const common = {
    occurredOn: entry.occurredOn,
    ...(entry.time === undefined ? {} : { occurredTime: entry.time }),
    ...(entry.note === undefined ? {} : { note: entry.note }),
    ...(tagIds.length === 0 ? {} : { tagIds }),
  };
  if (entry.kind === 'transfer') {
    return {
      kind: 'transfer',
      fromAccountId: account(entry.from),
      toAccountId: account(entry.to),
      sent: entry.sent,
      ...(entry.received === undefined ? {} : { received: entry.received }),
      ...(entry.category === undefined
        ? {}
        : { categoryId: category(entry.category) }),
      ...common,
    };
  }
  return {
    kind: entry.kind,
    accountId: account(entry.account),
    amount: entry.amount,
    ...(entry.lines === undefined
      ? entry.category === undefined
        ? {}
        : { categoryId: category(entry.category) }
      : {
          lines: entry.lines.map((line) => ({
            categoryId: category(line.category),
            amount: line.amount,
            // Said either way: the bundle has the entry as it was recorded,
            // whatever its category says now.
            ...(entry.kind === 'expense'
              ? { spread: line.spread === true }
              : {}),
          })),
        }),
    ...(entry.foreignAmount === undefined
      ? {}
      : { foreignAmount: entry.foreignAmount }),
    ...(entry.payee === undefined ? {} : { payee: entry.payee }),
    ...(entry.kind === 'expense' && entry.funding !== undefined
      ? { funding: entry.funding }
      : {}),
    ...(entry.kind === 'expense' ? { spread: entry.spread === true } : {}),
    ...common,
  };
}

// A write-off, as archiving with `settle: write_off` records it.
async function recordWriteOff(
  db: Db,
  userId: string,
  entry: Extract<BundleTransaction, { kind: 'write_off' }>,
  id: string,
  tagIds: readonly string[],
  now: Date,
  placeAfter: TransactionId | undefined,
): Promise<string> {
  const chart = await ensureSystemAccounts(
    db,
    userId,
    await loadChart(db, userId),
    [entry.balance.currency],
    now,
  );
  const account = chart.get(accountId(id));
  if (account !== undefined && account.currency !== entry.balance.currency) {
    throw new RequestProblem(
      400,
      'currency_mismatch',
      `The write-off must be in ${account.currency}.`,
    );
  }
  const transaction = writeOff(
    chart,
    newEntry(now, entry.occurredOn, entry.note, entry.time),
    { accountId: accountId(id), balance: entry.balance },
  );
  await storeTransaction(
    db,
    userId,
    transaction,
    tagIds,
    null,
    'import',
    placeAfter,
  );
  return transaction.id;
}

async function recordSwitch(
  db: Db,
  userId: string,
  id: string,
  on: LocalDate,
  budgetGroup: 'on' | 'off',
  now: Date,
): Promise<void> {
  const chart = await loadChart(db, userId);
  const ledger = await loadLedger(db, userId, chart);
  const entry = budgetSwitch(chart, ledger, newEntry(now, on), {
    accountId: accountId(id),
    budgetGroup,
  });
  await appendTransaction(db, userId, entry, { source: 'import' });
}

async function insertReconciliation(
  db: Db,
  userId: string,
  item: Bundle['reconciliations'][number],
  account: Readonly<{ id: string; currency: string }>,
  adjustmentId: string | null,
  now: Date,
): Promise<void> {
  const mismatch = (['stated', 'computed'] as const).find(
    (field) => item[field].currency !== account.currency,
  );
  if (mismatch !== undefined) {
    throw atPath(
      new RequestProblem(
        400,
        'currency_mismatch',
        `The balances must be in ${account.currency}.`,
      ),
      `/${mismatch}`,
    );
  }
  if (
    (adjustmentId !== null || item.explained === true) &&
    same(item.stated, item.computed)
  ) {
    throw atPath(
      new RequestProblem(
        400,
        'invalid_reconciliation',
        'Only a difference is adjusted.',
      ),
      adjustmentId === null ? '/explained' : '/adjustment',
    );
  }
  await db
    .insertInto('reconciliations')
    .values({
      id: newId(),
      user_id: userId,
      account_id: account.id,
      currency: account.currency,
      on_date: item.on,
      stated_minor: item.stated.amountMinor,
      computed_minor: item.computed.amountMinor,
      adjustment_transaction_id: adjustmentId,
      explained: item.explained === true ? 1 : 0,
      created_at: now.toISOString(),
    })
    .execute();
}

function same(a: Money, b: Money): boolean {
  return a.amountMinor === b.amountMinor && a.currency === b.currency;
}

// Archives the bundle's archived accounts once everything else is in. As
// in the API, only an account at zero is archived.
async function archiveAccounts(
  db: Db,
  userId: string,
  ids: ReadonlyMap<number, string>,
  now: Date,
): Promise<void> {
  if (ids.size === 0) return;
  const chart = await loadChart(db, userId);
  const ledger = await loadLedger(db, userId, chart);
  for (const [index, id] of ids) {
    const balance = balanceOf(chart, ledger, accountId(id));
    if (balance.amountMinor !== 0) {
      throw atPath(
        new RequestProblem(
          409,
          'account_not_empty',
          'An archived account must end at zero. Add the transfer or write-off that emptied it.',
        ),
        `/accounts/${String(index)}/archived`,
      );
    }
    await db
      .updateTable('accounts')
      .set({ archived: 1, updated_at: now.toISOString() })
      .where('user_id', '=', userId)
      .where('id', '=', id)
      .execute();
  }
}

/**
 * The bundle's goals. Where a goal sits is not checked as it is when one is
 * made: its account may have left savings since, and a backup of that ledger
 * still has to come back. Each is a millisecond after the one before, so they
 * keep their order.
 */
async function importGoals(
  db: Db,
  userId: string,
  bundle: Bundle,
  accountIds: ReadonlyMap<string, string>,
  poolIds: ReadonlyMap<string, string>,
  now: Date,
): Promise<number> {
  const goals = bundle.goals ?? [];
  for (const [index, goal] of goals.entries()) {
    const stamp = new Date(now.getTime() + index).toISOString();
    await at(`/goals/${String(index)}`, () =>
      uniquely(
        () =>
          db
            .insertInto('goals')
            .values({
              id: newId(),
              user_id: userId,
              name: goal.name,
              account_id:
                goal.account === undefined
                  ? null
                  : lookup(accountIds, nameKey(goal.account)),
              pool_id:
                goal.pool === undefined
                  ? null
                  : lookup(poolIds, nameKey(goal.pool)),
              target_minor: goal.target.amountMinor,
              currency: goal.target.currency,
              target_on: goal.targetOn ?? null,
              archived: goal.archived === true ? 1 : 0,
              created_at: stamp,
              updated_at: stamp,
            })
            .execute(),
        () =>
          new RequestProblem(
            409,
            'goal_target_taken',
            'This name, pool or account already has a goal in use.',
          ),
      ),
    );
  }
  return goals.length;
}

/**
 * The bundle's payees: their default categories and whether they are
 * archived. Those only entries name were created with the entries.
 */
async function importPayees(
  db: Db,
  userId: string,
  bundle: Bundle,
  category: (path: string) => string,
  now: Date,
): Promise<void> {
  for (const [index, payee] of (bundle.payees ?? []).entries()) {
    await at(`/payees/${String(index)}`, async () => {
      const id = await findOrCreatePayee(db, userId, payee.name, now);
      await setPayeeDetails(
        db,
        userId,
        id,
        {
          ...(payee.expenseCategory === undefined
            ? {}
            : { expenseCategoryId: category(payee.expenseCategory) }),
          ...(payee.incomeCategory === undefined
            ? {}
            : { incomeCategoryId: category(payee.incomeCategory) }),
          ...(payee.archived === true ? { archived: true } : {}),
        },
        now,
      );
    });
  }
}

export async function importBundle(
  db: Kysely<DB>,
  userId: string,
  bundle: Bundle,
  now: Date,
  options: {
    /** `replace`: an export's categories instead of the starter ones. */
    categories?: 'add' | 'replace' | undefined;
  } = {},
): Promise<ImportResult> {
  return db.transaction().execute(async (trx) => {
    if (!(await isEmpty(trx, userId))) {
      throw new RequestProblem(
        409,
        'ledger_not_empty',
        'Import fills a new ledger. This one already has accounts, entries, bills, rates, pools or budgets.',
      );
    }
    const replaces =
      options.categories === 'replace' && listsEveryCategory(bundle);
    if (replaces) {
      await removeOtherCategories(trx, userId, bundle);
    }
    const resolved = resolveBundle(
      bundle,
      await existingCategories(trx, userId),
    );
    if (resolved.errors.length > 0) {
      throw new RequestProblem(
        400,
        'invalid_reference',
        'Some names in the bundle do not match anything.',
        resolved.errors,
      );
    }

    const { settings } = bundle;
    if (settings !== undefined) {
      await at('/settings', () =>
        applyLedgerSettings(trx, userId, settings, now),
      );
    }
    await importLook(trx, userId, bundle, now);

    for (const [id, isPaycheck] of resolved.paycheckFlags) {
      await trx
        .updateTable('categories')
        .set({ is_paycheck: isPaycheck ? 1 : 0, updated_at: now.toISOString() })
        .where('user_id', '=', userId)
        .where('id', '=', id)
        .execute();
    }

    const categoryIds = new Map(resolved.existingIds);
    for (const item of resolved.toCreate) {
      const category = bundle.categories[item.index];
      if (category === undefined) continue;
      const placement =
        item.parentKey === null
          ? { kind: item.kind }
          : { parentId: lookup(categoryIds, item.parentKey) };
      const id = await at(`/categories/${String(item.index)}`, () =>
        insertCategory(
          trx,
          userId,
          {
            name: category.name,
            isPaycheck: category.isPaycheck ?? false,
            incomeClass: category.incomeClass,
            spread: category.spread,
            colour: category.colour,
            icon: category.icon,
            ...placement,
          },
          now,
        ),
      );
      categoryIds.set(item.key, id);
    }
    if (replaces) {
      await applyCategoryDetails(trx, userId, bundle, categoryIds, now);
    }

    const accountIds = new Map<string, string>();
    const toArchive = new Map<number, string>();
    const firstDay = earliestDay(bundle);
    for (const [index, account] of bundle.accounts.entries()) {
      // Switches are recorded after the entries; insertAccount ignores them.
      const { archived, ...fields } = account;
      const openedOn = fields.openedOn ?? firstDay;
      const input = {
        ...fields,
        ...(openedOn === undefined ? {} : { openedOn }),
      };
      const id = await at(`/accounts/${String(index)}`, () =>
        insertAccount(trx, userId, input, now, 'import'),
      );
      accountIds.set(nameKey(account.name), id);
      if (archived === true) toArchive.set(index, id);
    }

    const poolIds = await importPools(trx, userId, bundle, now);

    for (const [index, rate] of bundle.rates.entries()) {
      await at(`/rates/${String(index)}`, () =>
        upsertRate(trx, userId, rate, now),
      );
    }

    const tagIds = new Map(
      (await listTags(trx, userId)).map((tag) => [nameKey(tag.name), tag.id]),
    );
    let tagsCreated = 0;
    for (const [index, entry] of bundle.transactions.entries()) {
      for (const [t, name] of (entry.tags ?? []).entries()) {
        if (tagIds.has(nameKey(name))) continue;
        const tag = await at(
          `/transactions/${String(index)}/tags/${String(t)}`,
          () => createTag(trx, userId, name, now),
        );
        tagIds.set(nameKey(name), tag.id);
        tagsCreated += 1;
      }
    }

    const account = (name: string) => lookup(accountIds, nameKey(name));
    const category = (path: string) => lookup(categoryIds, categoryKey(path));
    const refs = new Map<string, string>();
    // IOU refs to the IOUs they stand for, as the entries are recorded.
    const iouIds = new Map<string, string>();
    let ious = 0;
    // The last entry recorded on each day. The next one of that day goes
    // right after it, so the file's order holds: placed by its time alone, a
    // timed entry would jump ahead of an untimed one (ADR 0025).
    const lastOfDay = new Map<LocalDate, TransactionId>();
    for (const [index, entry] of bundle.transactions.entries()) {
      const tags = [
        ...new Set(
          (entry.tags ?? []).map((name) => lookup(tagIds, nameKey(name))),
        ),
      ];
      const placeAfter = lastOfDay.get(entry.occurredOn);
      const place = { time: entry.time, placeAfter };
      const id = await at(`/transactions/${String(index)}`, async () => {
        if (entry.kind === 'iou') {
          if (entry.payee !== undefined && entry.ownShare === undefined) {
            throw atPath(
              new RequestProblem(
                400,
                'loan_has_no_payee',
                'Only a split bill, one with your own share, has a payee.',
              ),
              '/payee',
            );
          }
          const payee =
            entry.payee === undefined
              ? null
              : payeeId(await findOrCreatePayee(trx, userId, entry.payee, now));
          const created = await createIouIn(
            trx,
            userId,
            {
              direction: entry.direction,
              accountId: account(entry.account),
              people: entry.people.map((p) => ({
                person: p.person,
                amount: p.amount,
                ...(p.dueOn === undefined ? {} : { dueOn: p.dueOn }),
              })),
              ...(entry.ownShare === undefined
                ? {}
                : {
                    ownShare: {
                      amount: entry.ownShare.amount,
                      categoryId: category(entry.ownShare.category),
                      spread: entry.ownShare.spread === true,
                    },
                  }),
              occurredOn: entry.occurredOn,
              ...(entry.note === undefined ? {} : { note: entry.note }),
              ...(tags.length === 0 ? {} : { tagIds: tags }),
            },
            null,
            'import',
            now,
            { ...place, payeeId: payee },
          );
          entry.people.forEach((p, i) => {
            const made = created.ious[i];
            if (p.ref !== undefined && made !== undefined) {
              iouIds.set(p.ref, made);
            }
          });
          ious += entry.people.length;
          return created.id;
        }
        if (entry.kind === 'refund') {
          const was = entry.wasIncome;
          return recordRefundIn(
            trx,
            userId,
            {
              purchaseId: lookup(refs, entry.purchase),
              accountId: account(entry.account),
              amount: entry.amount,
              occurredOn: entry.occurredOn,
              ...(entry.note === undefined ? {} : { note: entry.note }),
              tagIds: tags,
              ...(entry.lines === undefined
                ? {}
                : {
                    lines: entry.lines.map((line) => ({
                      categoryId: category(line.category),
                      amount: line.amount,
                    })),
                  }),
              ...(entry.time === undefined ? {} : { importedTime: entry.time }),
              ...(was === undefined
                ? {}
                : {
                    wasIncome: {
                      categoryId: category(was.category),
                      payeeId:
                        was.payee === undefined
                          ? null
                          : await findOrCreatePayee(
                              trx,
                              userId,
                              was.payee,
                              now,
                            ),
                    },
                  }),
            },
            { key: null, source: 'import', placeAfter },
            now,
          );
        }
        if (entry.kind === 'iou_payment') {
          return (
            await recordRepaymentIn(
              trx,
              userId,
              {
                accountId: account(entry.account),
                direction: 'owed-to-me' as const,
                settles: entry.settles.map((line) => ({
                  iouId: lookup(iouIds, line.iou),
                  amount: line.amount,
                })),
                occurredOn: entry.occurredOn,
                ...(entry.note === undefined ? {} : { note: entry.note }),
                ...(tags.length === 0 ? {} : { tagIds: tags }),
              },
              'import',
              now,
              place,
            )
          ).id;
        }
        if (entry.kind === 'iou_write_off') {
          return writeOffIouIn(
            trx,
            userId,
            lookup(iouIds, entry.iou),
            {
              categoryId: category(entry.category),
              occurredOn: entry.occurredOn,
              ...(entry.note === undefined ? {} : { note: entry.note }),
            },
            'import',
            now,
            place,
          );
        }
        return entry.kind === 'write_off'
          ? recordWriteOff(
              trx,
              userId,
              entry,
              account(entry.account),
              tags,
              now,
              placeAfter,
            )
          : recordTransaction(
              trx,
              userId,
              toBody(entry, account, category, tags),
              'import',
              now,
              placeAfter,
              // Resolved above: only a reconciliation's entry has none.
              true,
            );
      });
      lastOfDay.set(entry.occurredOn, transactionId(id));
      if (entry.ref !== undefined) refs.set(entry.ref, id);
    }

    for (const [index, item] of bundle.accounts.entries()) {
      for (const [s, change] of (item.switches ?? []).entries()) {
        await at(`/accounts/${String(index)}/switches/${String(s)}`, () =>
          recordSwitch(
            trx,
            userId,
            account(item.name),
            change.on,
            change.budgetGroup,
            now,
          ),
        );
      }
    }

    await importPoolMoves(trx, userId, bundle, accountIds, poolIds, now);

    const { inUse } = await importBudgets(
      trx,
      userId,
      bundle,
      {
        category,
        firstDay,
        tag: async (name) => {
          const known = tagIds.get(nameKey(name));
          if (known !== undefined) return known;
          const tag = await createTag(trx, userId, name, now);
          tagIds.set(nameKey(name), tag.id);
          tagsCreated += 1;
          return tag.id;
        },
      },
      now,
    );
    const coverOverrides = await importCover(
      trx,
      userId,
      bundle,
      inUse,
      refs,
      now,
    );

    // Where a bill does not say from when it carries over, the last day the
    // bundle records anything stands in, but never a day after today.
    const today = await userToday(trx, userId, now);
    const latest = latestDay(bundle) ?? today;
    const carryDefault = latest < today ? latest : today;
    let billPayments = 0;
    for (const [index, bill] of bundle.bills.entries()) {
      const id = await at(`/bills/${String(index)}`, () =>
        insertBill(
          trx,
          userId,
          {
            name: bill.name,
            amount: bill.amount,
            ...(bill.price === undefined ? {} : { price: bill.price }),
            accountId: account(bill.account),
            ...(bill.category === undefined
              ? {}
              : { categoryId: category(bill.category) }),
            dueDay: bill.dueDay,
            ...(bill.schedule === undefined ? {} : { history: bill.schedule }),
            active: bill.active,
            carryFrom: bill.carryFrom ?? carryDefault,
          },
          now,
        ),
      );
      for (const [p, payment] of bill.payments.entries()) {
        const link =
          payment.transaction === undefined
            ? {}
            : {
                transactionId: lookup(refs, payment.transaction),
                recorded: payment.recorded === true,
              };
        await at(`/bills/${String(index)}/payments/${String(p)}`, () =>
          insertImportedPayment(
            trx,
            userId,
            id,
            {
              dueOn: payment.dueOn,
              paidOn: payment.paidOn,
              ...link,
              ...(payment.amount === undefined
                ? {}
                : { amount: payment.amount }),
              ...(payment.due === undefined ? {} : { due: payment.due }),
            },
            now,
          ),
        );
        billPayments += 1;
      }
      for (const [s, skip] of (bill.skips ?? []).entries()) {
        await at(`/bills/${String(index)}/skips/${String(s)}`, () =>
          insertBillSkip(trx, userId, id, skip, now),
        );
      }
    }

    // Templates and what became of their dates, as they were. Nothing is
    // posted here: that is the scheduled job's, later.
    for (const [index, item] of (bundle.recurring ?? []).entries()) {
      await at(`/recurring/${String(index)}`, async () => {
        const tags: string[] = [];
        for (const name of item.tags ?? []) {
          let id = tagIds.get(nameKey(name));
          if (id === undefined) {
            id = (await createTag(trx, userId, name, now)).id;
            tagIds.set(nameKey(name), id);
            tagsCreated += 1;
          }
          tags.push(id);
        }
        const template: NewRecurring = {
          kind: item.kind,
          mode: item.mode,
          ...(item.kind === 'income'
            ? {
                accountId: account(item.account),
                toAccountId: null,
                received: null,
                categoryId: category(item.category),
                payee: item.payee ?? null,
              }
            : {
                accountId: account(item.from),
                toAccountId: account(item.to),
                received: item.received ?? null,
                categoryId: null,
                payee: null,
              }),
          amount: item.amount,
          note: item.note ?? null,
          tagIds: [...new Set(tags)],
          schedule: item.schedule,
          since: item.since,
          autoFrom: item.autoFrom ?? item.since,
        };
        await checkRecurringAccounts(trx, userId, template, { open: false });
        // Each a millisecond later, so they keep their order.
        const id = await insertRecurring(
          trx,
          userId,
          template,
          new Date(now.getTime() + index),
        );
        for (const date of item.dates ?? []) {
          await setRecurringDate(
            trx,
            userId,
            {
              recurringId: id,
              dueOn: date.dueOn,
              outcome: date.outcome,
              transactionId:
                date.transaction === undefined
                  ? null
                  : lookup(refs, date.transaction),
              auto: date.auto,
            },
            now,
          );
        }
      });
    }

    // After the entries: using an archived payee would bring it back.
    await importPayees(trx, userId, bundle, category, now);

    const goals = await importGoals(
      trx,
      userId,
      bundle,
      accountIds,
      poolIds,
      now,
    );

    const withdrawalLinks = await importWithdrawalLinks(
      trx,
      userId,
      bundle,
      refs,
      now,
    );

    for (const [index, item] of bundle.reconciliations.entries()) {
      const id = account(item.account);
      const currency =
        bundle.accounts.find((a) => nameKey(a.name) === nameKey(item.account))
          ?.currency ?? '';
      const adjustment =
        item.adjustment === undefined ? null : lookup(refs, item.adjustment);
      await at(`/reconciliations/${String(index)}`, () =>
        insertReconciliation(
          trx,
          userId,
          item,
          { id, currency },
          adjustment,
          now,
        ),
      );
    }

    for (const [index, item] of (bundle.statementKeys ?? []).entries()) {
      await at(`/statementKeys/${String(index)}`, () =>
        saveStatementKey(trx, userId, {
          accountId: account(item.account),
          kind: item.bankId === undefined ? 'print' : 'bank',
          key: item.bankId ?? item.print ?? '',
          transactionId:
            item.transaction === undefined
              ? null
              : lookup(refs, item.transaction),
          importId: null,
          rowDate: item.date,
        }),
      );
    }

    await archiveAccounts(trx, userId, toArchive, now);

    // The first cycle opens with the imported history, not on the day of
    // the import.
    await recordLedgerStart(trx, userId, now);
    // Setup would only ask for what the bundle already set.
    await finishSetup(trx, userId, now);

    return {
      accounts: bundle.accounts.length,
      categoriesCreated: resolved.toCreate.length,
      categoriesMatched: resolved.matched,
      rates: bundle.rates.length,
      tags: tagsCreated,
      transactions: bundle.transactions.length,
      bills: bundle.bills.length,
      billPayments,
      reconciliations: bundle.reconciliations.length,
      ious,
      pools: bundle.pools.length,
      budgets: bundle.budgets.length,
      coverOverrides,
      withdrawalLinks,
      goals,
      recurring: bundle.recurring?.length ?? 0,
    };
  });
}
