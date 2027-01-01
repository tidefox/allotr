import { billSchedule, isDueDate } from '@allotr/core';
import type { CoverRequest, Transaction } from '@allotr/core';
import {
  DEFAULT_APPEARANCE,
  money,
  type Appearance,
  type Bundle,
  type BundleTransaction,
  type Money,
} from '@allotr/shared';
import type {
  Snapshot,
  SnapshotCategory,
  SnapshotIou,
} from './export-snapshot.ts';
import { carryFromMatters, latestDay } from './bill-carry.ts';
import { optionalSettingDefaults } from './ledger-settings.ts';

// The native JSON export (FR-U3): a bundle that `POST /v1/import` takes
// back on an empty ledger. It holds the ledger as it stands: undone entries
// and the entries an edit replaced are left out with their undos, which
// leaves every balance and every day's figure as it was.

type Mutable<T> = { -readonly [K in keyof T]: T[K] };
type BundleAccount = Mutable<Bundle['accounts'][number]>;

const maxName = 100;

/** Live entries: not an undo, and not undone. */
export function liveEntries(entries: readonly Transaction[]): Transaction[] {
  const undone = new Set(
    entries.flatMap((t) => (t.reversesId === null ? [] : [t.reversesId])),
  );
  return entries.filter((t) => t.kind !== 'reversal' && !undone.has(t.id));
}

/**
 * Account names as the bundle writes them. Only open account names are
 * unique, so an archived account whose name is taken gets a suffix.
 */
export function bundleAccountNames(
  accounts: Snapshot['accounts'],
): Map<string, string> {
  return distinctNames(
    [
      ...accounts.filter((a) => !a.archived),
      ...accounts.filter((a) => a.archived),
    ],
    'archived',
  );
}

// Names as the bundle writes them: those in use come first and keep theirs,
// and one that gave its name up (archived, ended) gets a suffix when the
// name is taken.
function distinctNames(
  ordered: readonly { id: string; name: string }[],
  suffixWord: string,
): Map<string, string> {
  const names = new Map<string, string>();
  const taken = new Set<string>();
  const key = (name: string) => name.trim().toLowerCase();
  for (const item of ordered) {
    let name = item.name;
    for (let n = 1; taken.has(key(name)); n += 1) {
      const suffix =
        n === 1 ? ` (${suffixWord})` : ` (${suffixWord} ${String(n)})`;
      name = `${item.name.slice(0, maxName - suffix.length).trimEnd()}${suffix}`;
    }
    taken.add(key(name));
    names.set(item.id, name);
  }
  return names;
}

// A bundle path separates levels with "/", so a name keeps a lookalike.
function bundleCategoryName(name: string): string {
  return name.replaceAll('/', '∕');
}

/** "Top" or "Top/Child" for a category id, following merges. */
export function categoryPaths(
  categories: readonly SnapshotCategory[],
): (id: string) => string {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const live = (id: string): SnapshotCategory => {
    let category = byId.get(id);
    for (let hops = 0; category?.mergedIntoId != null && hops < 10; hops += 1) {
      category = byId.get(category.mergedIntoId);
    }
    if (category === undefined) throw new Error(`export: no category ${id}`);
    return category;
  };
  return (id) => {
    const category = live(id);
    const parent = category.parentId === null ? null : live(category.parentId);
    const name = bundleCategoryName(category.name);
    return parent === null
      ? name
      : `${bundleCategoryName(parent.name)}/${name}`;
  };
}

function negate(m: Money): Money {
  return money(-m.amountMinor, m.currency);
}

function sum(amounts: readonly Money[]): Money {
  const [first] = amounts;
  if (first === undefined) throw new Error('export: an empty sum');
  return money(
    amounts.reduce((total, m) => total + m.amountMinor, 0),
    first.currency,
  );
}

function payeeOfEntry(snapshot: Snapshot, id: string) {
  const payee = snapshot.entryPayees.get(id);
  return payee === undefined ? {} : { payee };
}

// An import records a refund after its purchase, so one that the user moved
// before it within their day is written right after it.
function purchasesFirst(
  entries: readonly Transaction[],
  snapshot: Snapshot,
): Transaction[] {
  const written = new Set<string>();
  const waiting = new Map<string, Transaction[]>();
  const ordered: Transaction[] = [];
  const write = (entry: Transaction) => {
    ordered.push(entry);
    written.add(entry.id);
    for (const held of waiting.get(entry.id) ?? []) write(held);
    waiting.delete(entry.id);
  };
  for (const entry of entries) {
    const of = snapshot.refundLinks.get(entry.id)?.purchaseId;
    if (of === undefined || written.has(of)) write(entry);
    else waiting.set(of, [...(waiting.get(of) ?? []), entry]);
  }
  return [...ordered, ...[...waiting.values()].flat()];
}

export function toBundle(snapshot: Snapshot): Bundle {
  const accountNames = bundleAccountNames(snapshot.accounts);
  const accountName = (id: string): string => {
    const name = accountNames.get(id);
    if (name === undefined) throw new Error(`export: no account ${id}`);
    return name;
  };
  const isUser = (id: string) => accountNames.has(id);
  const path = categoryPaths(snapshot.categories);
  const poolNames = distinctNames(
    [
      ...snapshot.pools.filter((p) => !p.archived),
      ...snapshot.pools.filter((p) => p.archived),
    ],
    'archived',
  );
  const { budgets: planned } = snapshot.budgetSetup;
  const coverOrder = snapshot.budgetSetup.coverOrder ?? [];
  const coverOverrides: ReadonlyMap<string, readonly CoverRequest[]> =
    snapshot.budgetSetup.coverOverrides ?? new Map();
  const budgetNames = distinctNames(
    [
      ...planned.filter((b) => b.endedOn === null),
      ...planned.filter((b) => b.endedOn !== null),
    ],
    'ended',
  );
  // The cover works with budgets in use; ended ones are not named.
  const inUse = new Set<string>(
    planned.filter((b) => b.endedOn === null).map((b) => b.id),
  );
  const coverSource = (source: string) =>
    source === 'free'
      ? ('free' as const)
      : inUse.has(source)
        ? { budget: budgetNames.get(source) ?? '' }
        : undefined;

  const live = purchasesFirst(liveEntries(snapshot.entries), snapshot);
  const liveIds = new Set<string>(live.map((t) => t.id));
  // Only entries something links to carry a ref.
  const linked = new Set<string>();
  for (const bill of snapshot.bills) {
    for (const p of bill.payments) {
      if (p.transactionId !== null && liveIds.has(p.transactionId)) {
        linked.add(p.transactionId);
      }
    }
  }
  for (const template of snapshot.recurring) {
    for (const d of template.dates) {
      if (d.transactionId !== null && liveIds.has(d.transactionId)) {
        linked.add(d.transactionId);
      }
    }
  }
  for (const { transactionId: id } of snapshot.statementKeys) {
    if (id !== null && liveIds.has(id)) linked.add(id);
  }
  for (const r of snapshot.reconciliations) {
    if (r.adjustmentId !== null && liveIds.has(r.adjustmentId)) {
      linked.add(r.adjustmentId);
    }
  }

  const overrides: Bundle['coverOverrides'] = [];
  for (const [entryId, covers] of coverOverrides) {
    if (!liveIds.has(entryId)) continue;
    const kept = covers.flatMap((cover) => {
      const source = coverSource(cover.source);
      return source === undefined ? [] : [{ source, amount: cover.amount }];
    });
    if (kept.length === 0) continue;
    linked.add(entryId);
    overrides.push({ transaction: entryId, covers: kept });
  }

  for (const entry of live) {
    const link = snapshot.refundLinks.get(entry.id);
    if (link !== undefined) linked.add(link.purchaseId);
  }

  // Only links whose entries both stand: core counts no others.
  for (const link of snapshot.withdrawalLinks) {
    if (liveIds.has(link.withdrawalId) && liveIds.has(link.expenseId)) {
      linked.add(link.withdrawalId);
      linked.add(link.expenseId);
    }
  }

  // IOUs whose entry stands, by the entry that lent or borrowed, and the
  // payments that settle them, by the entry that paid (ADR 0024). Their
  // entries are not plain transfers or expenses, so they are written as the
  // bundle's IOU kinds.
  const iousByOrigin = new Map<string, SnapshotIou[]>();
  const settlements = new Map<
    string,
    { iou: SnapshotIou; kind: 'repayment' | 'write-off'; amount: Money }[]
  >();
  for (const iou of snapshot.ious) {
    if (!liveIds.has(iou.originId)) continue;
    iousByOrigin.set(iou.originId, [
      ...(iousByOrigin.get(iou.originId) ?? []),
      iou,
    ]);
    for (const s of iou.settlements) {
      if (!liveIds.has(s.transactionId)) continue;
      settlements.set(s.transactionId, [
        ...(settlements.get(s.transactionId) ?? []),
        { iou, kind: s.kind, amount: s.amount },
      ]);
    }
  }

  const accounts = new Map<string, BundleAccount>(
    snapshot.accounts.map((a) => [
      a.id,
      {
        name: accountName(a.id),
        kind: a.kind,
        currency: a.currency as BundleAccount['currency'],
        budgetGroup: a.budgetGroup,
        ...(a.archived ? { archived: true } : {}),
        ...(a.colour === null ? {} : { colour: a.colour }),
        ...(a.icon === null ? {} : { icon: a.icon }),
        ...(a.creditLimitMinor === null
          ? {}
          : {
              creditLimit: money(a.creditLimitMinor, a.currency),
            }),
        ...(a.dueDay === null ? {} : { dueDay: a.dueDay }),
        ...(a.minPaymentMinor === null
          ? {}
          : {
              minPayment: money(a.minPaymentMinor, a.currency),
            }),
        ...(a.subtype === null ? {} : { subtype: a.subtype }),
      },
    ]),
  );
  for (const move of snapshot.poolMoves) {
    const account = accounts.get(move.accountId);
    const pool = poolNames.get(move.poolId);
    if (account === undefined || pool === undefined) continue;
    account.poolMoves = [...(account.poolMoves ?? []), { on: move.on, pool }];
  }

  const byId = new Map(live.map((t) => [t.id as string, t]));
  const transactions: BundleTransaction[] = [];
  for (const entry of live) {
    const own = entry.postings.filter((p) => isUser(p.accountId));
    const common = {
      ...(linked.has(entry.id) ? { ref: entry.id } : {}),
      occurredOn: entry.occurredOn,
      ...(entry.occurredTime === null ? {} : { time: entry.occurredTime }),
      ...(entry.note === null ? {} : { note: entry.note }),
      ...payeeOfEntry(snapshot, entry.id),
      ...tagsOf(snapshot, entry.id),
    };
    const refunded = snapshot.refundLinks.get(entry.id);
    if (refunded !== undefined) {
      const [leg] = own;
      const bought = byId.get(refunded.purchaseId);
      if (leg === undefined || bought === undefined) continue;
      const lines = entry.postings.flatMap((p) =>
        p.categoryId === null
          ? []
          : [{ category: path(p.categoryId), amount: negate(p.amount) }],
      );
      const boughtSplit =
        bought.postings.filter((p) => p.categoryId !== null).length > 1;
      // A refund's payee is its purchase's, which an import takes from there.
      const rest = Object.fromEntries(
        Object.entries(common).filter(([key]) => key !== 'payee'),
      ) as Omit<typeof common, 'payee'>;
      transactions.push({
        kind: 'refund',
        purchase: refunded.purchaseId,
        account: accountName(leg.accountId),
        amount: leg.amount,
        ...(boughtSplit ? { lines } : {}),
        ...(refunded.incomeCategoryId === null
          ? {}
          : {
              wasIncome: {
                category: path(refunded.incomeCategoryId),
                ...(refunded.incomePayee === null
                  ? {}
                  : { payee: refunded.incomePayee }),
              },
            }),
        ...rest,
      });
      continue;
    }
    const lent = iousByOrigin.get(entry.id);
    const settled = settlements.get(entry.id);
    const [first] = lent ?? [];
    if (lent !== undefined && first !== undefined) {
      const [leg] = own;
      if (leg === undefined) continue;
      const share = entry.postings.find(
        (p) =>
          snapshot.systemRoles.get(p.accountId) === 'expenses' &&
          p.categoryId !== null,
      );
      transactions.push({
        kind: 'iou',
        direction: first.direction,
        account: accountName(leg.accountId),
        people: lent.map((iou) => ({
          ref: iou.id,
          person: iou.person,
          amount: iou.amount,
          ...(iou.dueOn === null ? {} : { dueOn: iou.dueOn }),
        })),
        ...(share === undefined || share.categoryId === null
          ? {}
          : {
              ownShare: {
                amount: share.amount,
                category: path(share.categoryId),
                ...(share.spreadChoice === undefined
                  ? {}
                  : { spread: share.spreadChoice }),
              },
            }),
        ...common,
      });
      continue;
    }
    if (settled !== undefined) {
      const [leg] = own;
      const [line] = settled;
      if (line === undefined) continue;
      if (line.kind === 'write-off') {
        if (entry.categoryId === null) continue;
        transactions.push({
          kind: 'iou_write_off',
          iou: line.iou.id,
          category: path(entry.categoryId),
          ...common,
        });
      } else if (leg !== undefined) {
        transactions.push({
          kind: 'iou_payment',
          account: accountName(leg.accountId),
          settles: settled.map((x) => ({ iou: x.iou.id, amount: x.amount })),
          ...common,
        });
      }
      continue;
    }
    switch (entry.kind) {
      case 'opening': {
        const [leg] = own;
        const account =
          leg === undefined ? undefined : accounts.get(leg.accountId);
        if (leg === undefined || account === undefined) break;
        if (account.openingBalance === undefined) {
          account.openingBalance = leg.amount;
          account.openedOn = entry.occurredOn;
        }
        break;
      }
      case 'budget_switch': {
        const change = entry.budgetSwitch;
        const account =
          change === null ? undefined : accounts.get(change.accountId);
        if (change === null || account === undefined) break;
        account.switches = [
          ...(account.switches ?? []),
          { on: entry.occurredOn, budgetGroup: change.budgetGroup },
        ];
        break;
      }
      case 'write_off': {
        const [leg] = own;
        if (leg === undefined) break;
        transactions.push({
          kind: 'write_off',
          account: accountName(leg.accountId),
          balance: negate(leg.amount),
          ...common,
        });
        break;
      }
      case 'transfer': {
        const from = own.find((p) => p.amount.amountMinor < 0);
        const to = own.find((p) => p.amount.amountMinor > 0);
        if (from === undefined || to === undefined) break;
        transactions.push({
          kind: 'transfer',
          from: accountName(from.accountId),
          to: accountName(to.accountId),
          sent: negate(from.amount),
          ...(to.amount.currency === from.amount.currency
            ? {}
            : { received: to.amount }),
          ...(entry.categoryId === null
            ? {}
            : { category: path(entry.categoryId) }),
          ...common,
        });
        break;
      }
      case 'expense':
      case 'income': {
        const [leg] = own;
        if (leg === undefined) break;
        const sign = entry.kind === 'expense' ? negate : (m: Money) => m;
        const lines = entry.postings
          .filter((p) => p.categoryId !== null)
          .map((p) => ({
            categoryId: p.categoryId ?? '',
            amount: sign(negate(p.amount)),
            ...(p.spreadChoice === undefined ? {} : { spread: p.spreadChoice }),
          }));
        // A balance adjustment has no category, whatever it was filed under.
        if (snapshot.adjustments.has(entry.id)) {
          transactions.push({
            kind: entry.kind,
            account: accountName(leg.accountId),
            amount: sign(leg.amount),
            ...common,
          });
          break;
        }
        const total = sum(lines.map((l) => l.amount));
        transactions.push({
          kind: entry.kind,
          account: accountName(leg.accountId),
          amount: sign(leg.amount),
          ...(entry.categoryId === null
            ? {
                lines: lines.map((l) => ({
                  category: path(l.categoryId),
                  amount: l.amount,
                  ...(l.spread === undefined ? {} : { spread: l.spread }),
                })),
              }
            : { category: path(entry.categoryId) }),
          ...(total.currency === leg.amount.currency
            ? {}
            : { foreignAmount: total }),
          ...(entry.kind === 'expense' && snapshot.outsideFunded.has(entry.id)
            ? { funding: 'outside' as const }
            : {}),
          ...(entry.kind === 'expense' &&
          entry.categoryId !== null &&
          lines[0]?.spread !== undefined
            ? { spread: lines[0].spread }
            : {}),
          ...common,
        });
        break;
      }
      case 'reversal':
        break;
    }
  }

  const categories = snapshot.categories
    .filter(
      (c) =>
        c.mergedIntoId === null && !snapshot.adjustmentCategories.has(c.id),
    )
    .map((c) => {
      const parent =
        c.parentId === null
          ? undefined
          : snapshot.categories.find((p) => p.id === c.parentId);
      return {
        name: bundleCategoryName(c.name),
        ...(parent === undefined
          ? { kind: c.kind }
          : { parent: bundleCategoryName(parent.name) }),
        isPaycheck: c.isPaycheck,
        ...(c.incomeClass === 'earned' ? {} : { incomeClass: c.incomeClass }),
        ...(c.spread === null ? {} : { spread: c.spread }),
        ...(c.colour === null ? {} : { colour: c.colour }),
        ...(c.icon === null ? {} : { icon: c.icon }),
      };
    });

  const bills = snapshot.bills.map((bill) => ({
    name: bill.name,
    account: accountName(bill.accountId),
    amount: bill.amount,
    ...(bill.price === null ? {} : { price: bill.price }),
    ...(bill.categoryId === null ? {} : { category: path(bill.categoryId) }),
    dueDay: bill.dueDay,
    ...(bill.schedule === null ? {} : { schedule: [...bill.schedule] }),
    active: bill.active,
    // A payment for a day the bill is no longer due on settles nothing.
    payments: bill.payments
      .filter((p) => isDueDate(billSchedule(bill), p.dueOn))
      .map((p) => ({
        dueOn: p.dueOn,
        paidOn: p.paidOn,
        ...(p.transactionId !== null && liveIds.has(p.transactionId)
          ? {
              transaction: p.transactionId,
              ...(p.recorded ? { recorded: true } : {}),
              // Left out of a whole mark, so an earlier build still reads a
              // ledger without parts.
              ...(p.amount === null ? {} : { amount: p.amount }),
              ...(p.due === null ? {} : { due: p.due }),
            }
          : {}),
      })),
    ...skipsOf(bill),
  }));
  // Added last: what stands for `carryFrom` depends on the whole bundle.
  const latest = latestDay({ transactions, bills });
  const carried = bills.map((bill, at) => {
    const from = snapshot.bills[at]?.carryFrom;
    return from != null && carryFromMatters(bill, from, latest)
      ? { ...bill, carryFrom: from }
      : bill;
  });

  const recurring = snapshot.recurring.map((template) => {
    const dates = template.dates.map((d) => {
      // An entry the bundle leaves out cannot be named: the date waits.
      const ref =
        d.transactionId !== null && liveIds.has(d.transactionId)
          ? d.transactionId
          : undefined;
      return {
        dueOn: d.dueOn,
        outcome:
          d.outcome === 'logged' && ref === undefined ? 'open' : d.outcome,
        ...(ref === undefined ? {} : { transaction: ref }),
        ...(d.auto ? { auto: true as const } : {}),
      };
    });
    const shared = {
      amount: template.amount,
      ...(template.note === null ? {} : { note: template.note }),
      ...(template.tags.length === 0 ? {} : { tags: [...template.tags] }),
      mode: template.mode,
      schedule: [...template.schedule],
      since: template.since,
      autoFrom: template.autoFrom,
      ...(dates.length === 0 ? {} : { dates }),
    };
    return template.kind === 'income'
      ? {
          kind: 'income' as const,
          account: accountName(template.accountId),
          category: path(template.categoryId ?? ''),
          ...(template.payee === null ? {} : { payee: template.payee }),
          ...shared,
        }
      : {
          kind: 'transfer' as const,
          from: accountName(template.accountId),
          to: accountName(template.toAccountId ?? ''),
          ...(template.received === null
            ? {}
            : { received: template.received }),
          ...shared,
        };
  });

  const reconciliations = snapshot.reconciliations.map((r) => ({
    account: accountName(r.accountId),
    on: r.on,
    stated: r.stated,
    computed: r.computed,
    ...(r.adjustmentId !== null && liveIds.has(r.adjustmentId)
      ? { adjustment: r.adjustmentId }
      : {}),
    ...(r.explained && r.stated.amountMinor !== r.computed.amountMinor
      ? { explained: true as const }
      : {}),
  }));

  const statementKeys = snapshot.statementKeys.map((k) => ({
    account: accountName(k.accountId),
    ...(k.transactionId !== null && liveIds.has(k.transactionId)
      ? { transaction: k.transactionId }
      : {}),
    date: k.rowDate,
    ...(k.kind === 'bank' ? { bankId: k.key } : { print: k.key }),
  }));

  const pools = snapshot.pools.map((pool) => ({
    name: poolNames.get(pool.id) ?? pool.name,
    kind: pool.kind,
    countsTowardDaily: pool.countsTowardDaily,
    ...(pool.archived ? { archived: true } : {}),
    ...(pool.defaultFor === null ? {} : { defaultFor: pool.defaultFor }),
    ...(pool.colour === null ? {} : { colour: pool.colour }),
    ...(pool.icon === null ? {} : { icon: pool.icon }),
  }));

  const budgets = planned.flatMap((budget): Bundle['budgets'] => {
    const { target } = budget;
    const tag =
      target.kind === 'tag' ? snapshot.tagNames.get(target.tagId) : '';
    if (tag === undefined) return [];
    return [
      {
        name: budgetNames.get(budget.id) ?? budget.name,
        target:
          target.kind === 'category'
            ? { kind: 'category', category: path(target.categoryId) }
            : target.kind === 'tag'
              ? { kind: 'tag', tag: tag }
              : { kind: 'buffer' },
        mode: budget.mode,
        leftover: budget.leftover,
        startedOn: budget.startedOn,
        ...(budget.endedOn === null ? {} : { endedOn: budget.endedOn }),
        amounts: budget.amounts.map((a) => ({
          from: a.from,
          amount: a.amount,
        })),
      },
    ];
  });
  const order = coverOrder.flatMap((source) => {
    const named = coverSource(source);
    return named === undefined ? [] : [named];
  });

  // The bundle kind each ref was written as: a link needs a transfer and an
  // expense, not an IOU entry that happens to be one in core.
  const kindOfRef = new Map<string, string>();
  for (const t of transactions) {
    if (t.ref !== undefined) kindOfRef.set(t.ref, t.kind);
  }

  const goals = snapshot.goals.map((goal) => ({
    name: goal.name,
    ...(goal.accountId === null
      ? { pool: poolNames.get(goal.poolId ?? '') ?? '' }
      : { account: accountName(goal.accountId) }),
    target: goal.target,
    ...(goal.targetOn === null ? {} : { targetOn: goal.targetOn }),
    ...(goal.archived ? { archived: true } : {}),
  }));

  const payees = snapshot.payees.map((payee) => ({
    name: payee.name,
    ...(payee.expenseCategoryId === null
      ? {}
      : { expenseCategory: path(payee.expenseCategoryId) }),
    ...(payee.incomeCategoryId === null
      ? {}
      : { incomeCategory: path(payee.incomeCategoryId) }),
    ...(payee.archived ? { archived: true } : {}),
  }));

  const { settings, look } = snapshot;
  const { appearance } = look;
  return {
    format: 'allotr.bundle',
    version: 1,
    ...(payees.length === 0 ? {} : { payees }),
    settings: {
      locale: settings.locale,
      timeZone: settings.timeZone,
      defaultCurrency: settings.defaultCurrency,
      paydayRule: settings.paydayRule,
      paydayDay: settings.paydayDay,
      paydayOverride: settings.paydayOverride,
      iouWriteOffAfterDays: settings.iouWriteOffAfterDays,
      countSavingsInDaily: settings.countSavingsInDaily,
      budgetPeriod: settings.budgetPeriod,
      dailyMode: settings.dailyMode,
      outsideConsumesBudgets: settings.outsideConsumesBudgets,
      ...changedSettings(settings),
    },
    categories,
    accounts: [...accounts.values()],
    rates: [...snapshot.rates].sort(
      (a, b) =>
        a.asOf.localeCompare(b.asOf) ||
        a.base.localeCompare(b.base) ||
        a.quote.localeCompare(b.quote),
    ),
    transactions,
    bills: carried,
    ...(recurring.length === 0 ? {} : { recurring }),
    reconciliations,
    ...(statementKeys.length === 0 ? {} : { statementKeys }),
    pools,
    budgets,
    ...(order.length === 0 ? {} : { coverOrder: order }),
    coverOverrides: overrides,
    withdrawalLinks: snapshot.withdrawalLinks.flatMap((link) =>
      kindOfRef.get(link.withdrawalId) === 'transfer' &&
      kindOfRef.get(link.expenseId) === 'expense'
        ? [
            {
              withdrawal: link.withdrawalId,
              expense: link.expenseId,
              amount: link.amount,
            },
          ]
        : [],
    ),
    ...(goals.length === 0 ? {} : { goals }),
    ...(appearance === null || isDefaultLook(appearance) ? {} : { appearance }),
    ...(look.themes.length === 0 ? {} : { themes: [...look.themes] }),
  };
}

/**
 * The settings a bundle carries only when they are not at their default, so
 * that an earlier build, which refuses fields it does not know, still reads
 * a ledger that does not use them.
 */
function changedSettings(
  settings: Snapshot['settings'],
): NonNullable<Bundle['settings']> {
  const { payYourselfFirst } = settings;
  const defaults = optionalSettingDefaults;
  return {
    ...(payYourselfFirst === null ? {} : { payYourselfFirst }),
    ...(settings.emergencyMonths === defaults.emergencyMonths
      ? {}
      : { emergencyMonths: settings.emergencyMonths }),
    ...(settings.entryTimes === defaults.entryTimes
      ? {}
      : { entryTimes: settings.entryTimes }),
    ...(settings.reportPeriod === defaults.reportPeriod
      ? {}
      : { reportPeriod: settings.reportPeriod }),
    ...(settings.categoryCards === defaults.categoryCards
      ? {}
      : { categoryCards: settings.categoryCards }),
  };
}

function isDefaultLook(look: Appearance): boolean {
  return (
    look.mode === DEFAULT_APPEARANCE.mode &&
    look.light === DEFAULT_APPEARANCE.light &&
    look.dark === DEFAULT_APPEARANCE.dark
  );
}

function skipsOf(bill: Snapshot['bills'][number]) {
  const skips = bill.skips.filter((s) =>
    isDueDate(billSchedule(bill), s.dueOn),
  );
  return skips.length === 0 ? {} : { skips: skips.map((s) => ({ ...s })) };
}

function tagsOf(snapshot: Snapshot, id: string): { tags?: string[] } {
  const names = snapshot.tags.get(id);
  return names === undefined || names.length === 0 ? {} : { tags: [...names] };
}
