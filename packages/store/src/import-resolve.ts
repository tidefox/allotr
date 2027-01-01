import type { Bundle } from '@allotr/shared';
import type { PathError } from './domain-errors.ts';

// Checks every name a bundle refers to before anything is written, so most
// mistakes come back together, each with its place in the bundle. Pure: the
// caller passes the categories the user already has. Names compare without
// case, as the database's unique indexes do.

type Kind = 'expense' | 'income' | 'transfer';

export type ExistingCategory = Readonly<{
  id: string;
  name: string;
  kind: Kind;
  parentId: string | null;
  isPaycheck: boolean;
}>;

export type CategoryToCreate = Readonly<{
  index: number;
  /** The lower-cased path, "top" or "top/child". */
  key: string;
  parentKey: string | null;
  kind: Kind;
}>;

export type ResolvedBundle = Readonly<{
  errors: PathError[];
  /** Categories the user already has, by lower-cased path. */
  existingIds: ReadonlyMap<string, string>;
  /** Parents before children. */
  toCreate: readonly CategoryToCreate[];
  /** Bundle categories that reuse one the user already has. */
  matched: number;
  /**
   * Matched categories whose paycheck flag the bundle changes. The ledger
   * is empty, so no figure depends on the flag yet.
   */
  paycheckFlags: ReadonlyMap<string, boolean>;
}>;

const maxErrors = 100;

export function nameKey(name: string): string {
  return name.trim().toLowerCase();
}

export function categoryKey(path: string): string {
  return path.split('/').map(nameKey).join('/');
}

/** A JSON Pointer (RFC 6901) to a place in the bundle. */
export function pointer(path: readonly PropertyKey[]): string {
  return path
    .map(
      (part) => `/${String(part).replaceAll('~', '~0').replaceAll('/', '~1')}`,
    )
    .join('');
}

/** Every category path a bundle's items name, wherever they name it. */
function categoryRefs(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(categoryRefs);
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, held]: [string, unknown]) =>
    typeof held === 'string' && /^(category|\w+Category)$/.test(key)
      ? [held]
      : categoryRefs(held),
  );
}

/**
 * Whether a bundle lists every category of its ledger, as an export does. An
 * export says of each whether it is the paycheck one; a short list written
 * by hand, which only adds some, rarely does.
 */
export function listsEveryCategory(bundle: Bundle): boolean {
  return (
    bundle.categories.length > 0 &&
    bundle.categories.every((c) => c.isPaycheck !== undefined)
  );
}

/**
 * The categories to remove when a bundle replaces them: those it neither
 * lists nor uses, and those whose name it lists for another kind.
 */
export function categoriesToRemove(
  bundle: Bundle,
  existing: readonly ExistingCategory[],
): string[] {
  // The kind each path must have, where the bundle says.
  const wanted = new Map<string, Kind | undefined>();
  for (const path of categoryRefs(bundle)) {
    const key = categoryKey(path);
    wanted.set(key, undefined);
    wanted.set(key.split('/')[0] ?? key, undefined);
  }
  for (const { name, parent, kind } of bundle.categories) {
    if (parent === undefined) continue;
    const parentKey = nameKey(parent);
    wanted.set(parentKey, undefined);
    wanted.set(`${parentKey}/${nameKey(name)}`, kind);
  }
  for (const { name, parent, kind } of bundle.categories) {
    if (parent === undefined) wanted.set(nameKey(name), kind);
  }
  const byId = new Map(existing.map((c) => [c.id, c]));
  const kept = (category: ExistingCategory): boolean => {
    const parent =
      category.parentId === null ? undefined : byId.get(category.parentId);
    if (parent !== undefined && !kept(parent)) return false;
    const key =
      parent === undefined
        ? nameKey(category.name)
        : `${nameKey(parent.name)}/${nameKey(category.name)}`;
    return (
      wanted.has(key) && (wanted.get(key) ?? category.kind) === category.kind
    );
  };
  return existing.filter((c) => !kept(c)).map((c) => c.id);
}

type Report = (path: readonly PropertyKey[], message: string) => void;

type Categories = {
  existingIds: Map<string, string>;
  kinds: Map<string, Kind>;
  toCreate: CategoryToCreate[];
  matched: number;
  paycheckFlags: Map<string, boolean>;
};

function resolveCategories(
  bundle: Bundle,
  existing: readonly ExistingCategory[],
  report: Report,
): Categories {
  const byId = new Map(existing.map((c) => [c.id, c]));
  const existingIds = new Map<string, string>();
  const kinds = new Map<string, Kind>();
  const topLevel = new Set<string>();
  for (const c of existing) {
    const parent = c.parentId === null ? undefined : byId.get(c.parentId);
    const key =
      parent === undefined
        ? nameKey(c.name)
        : `${nameKey(parent.name)}/${nameKey(c.name)}`;
    existingIds.set(key, c.id);
    kinds.set(key, c.kind);
    if (c.parentId === null) topLevel.add(key);
  }

  const declared = new Set<string>();
  const parents: CategoryToCreate[] = [];
  const children: CategoryToCreate[] = [];
  let matched = 0;
  const paycheckFlags = new Map<string, boolean>();
  // Top-level categories first, so a child may come before its parent.
  const ordered = bundle.categories
    .map((category, index) => ({ category, index }))
    .sort(
      (a, b) =>
        Number(a.category.parent !== undefined) -
        Number(b.category.parent !== undefined),
    );
  for (const { category, index } of ordered) {
    const at = ['categories', index] as const;
    const parentKey =
      category.parent === undefined ? null : nameKey(category.parent);
    const key =
      parentKey === null
        ? nameKey(category.name)
        : `${parentKey}/${nameKey(category.name)}`;
    if (declared.has(key)) {
      report(
        [...at, 'name'],
        `The category "${category.name}" is listed twice.`,
      );
      continue;
    }
    declared.add(key);
    if (parentKey !== null && !topLevel.has(parentKey)) {
      report(
        [...at, 'parent'],
        `There is no top-level category "${category.parent ?? ''}".`,
      );
      continue;
    }
    const known =
      kinds.get(key) ?? (parentKey === null ? undefined : kinds.get(parentKey));
    const kind = known ?? category.kind;
    if (kind === undefined) {
      report(
        [...at, 'kind'],
        'Say whether a top-level category is for expenses, income or transfers.',
      );
      continue;
    }
    if (category.kind !== undefined && category.kind !== kind) {
      report([...at, 'kind'], `"${category.name}" is a ${kind} category.`);
      continue;
    }
    if (category.isPaycheck === true && kind !== 'income') {
      report(
        [...at, 'isPaycheck'],
        'Only an income category can be the paycheck category.',
      );
      continue;
    }
    if (
      category.incomeClass !== undefined &&
      category.incomeClass !== 'earned' &&
      (kind !== 'income' || category.isPaycheck === true)
    ) {
      report(
        [...at, 'incomeClass'],
        kind === 'income'
          ? 'The paycheck category is always earned income.'
          : 'Only an income category has an income class.',
      );
      continue;
    }
    if (category.spread !== undefined && kind !== 'expense') {
      report(
        [...at, 'spread'],
        'Only an expense category says how spending counts in the daily number.',
      );
      continue;
    }
    const existingId = existingIds.get(key);
    if (existingId !== undefined) {
      const flag = byId.get(existingId)?.isPaycheck;
      if (category.isPaycheck !== undefined && category.isPaycheck !== flag) {
        paycheckFlags.set(existingId, category.isPaycheck);
      }
      matched += 1;
      continue;
    }
    kinds.set(key, kind);
    if (parentKey === null) {
      topLevel.add(key);
      parents.push({ index, key, parentKey, kind });
    } else {
      children.push({ index, key, parentKey, kind });
    }
  }
  return {
    existingIds,
    kinds,
    toCreate: [...parents, ...children],
    matched,
    paycheckFlags,
  };
}

// The path as the user wrote the names, for hints.
function displayPath(key: string, names: readonly string[]): string {
  return key
    .split('/')
    .map((part) => names.find((n) => nameKey(n) === part) ?? part)
    .join('/');
}

export function resolveBundle(
  bundle: Bundle,
  existing: readonly ExistingCategory[],
): ResolvedBundle {
  const errors: PathError[] = [];
  const report: Report = (path, message) => {
    if (errors.length < maxErrors)
      errors.push({ path: pointer(path), message });
  };

  const categories = resolveCategories(bundle, existing, report);
  const names = [
    ...existing.map((c) => c.name),
    ...bundle.categories.map((c) => c.name),
  ];
  const checkCategory = (
    path: readonly PropertyKey[],
    ref: string,
    want: Kind,
  ) => {
    const parts = ref.split('/');
    const key = categoryKey(ref);
    const kind = parts.length <= 2 ? categories.kinds.get(key) : undefined;
    if (kind === undefined) {
      const full =
        parts.length === 1
          ? [...categories.kinds.keys()].find((k) => k.endsWith(`/${key}`))
          : undefined;
      const hint =
        full === undefined
          ? ''
          : ` Did you mean "${displayPath(full, names)}"?`;
      report(path, `There is no category "${ref}".${hint}`);
    } else if (kind !== want) {
      report(path, `"${ref}" is not a ${want} category.`);
    }
  };

  bundle.payees?.forEach((payee, index) => {
    for (const [field, kind] of [
      ['expenseCategory', 'expense'],
      ['incomeCategory', 'income'],
    ] as const) {
      const ref = payee[field];
      if (ref !== undefined) {
        checkCategory(['payees', index, field], ref, kind);
      }
    }
  });

  const accounts = new Set<string>();
  bundle.accounts.forEach((account, index) => {
    const key = nameKey(account.name);
    if (accounts.has(key)) {
      report(
        ['accounts', index, 'name'],
        `The account "${account.name}" is listed twice.`,
      );
    }
    accounts.add(key);
  });
  const checkAccount = (path: readonly PropertyKey[], name: string) => {
    if (!accounts.has(nameKey(name))) {
      report(path, `There is no account "${name}" in the bundle.`);
    }
  };

  const rateDays = new Set<string>();
  bundle.rates.forEach((rate, index) => {
    const key = `${rate.base}/${rate.quote}/${rate.asOf}`;
    if (rateDays.has(key)) {
      report(
        ['rates', index],
        `There is already a ${rate.base}/${rate.quote} rate for ${rate.asOf}.`,
      );
    }
    rateDays.add(key);
  });

  const adjustmentRefs = new Set(
    bundle.reconciliations.flatMap((r) => r.adjustment ?? []),
  );
  const refs = new Set<string>();
  // Entries a later refund may name: expenses, split bills included.
  const purchaseRefs = new Set<string>();
  // IOUs a later payment or write-off may name, with the way each goes.
  const iouRefs = new Map<string, 'owed-to-me' | 'owed-by-me'>();
  const checkIou = (path: readonly PropertyKey[], ref: string) => {
    const direction = iouRefs.get(ref);
    if (direction === undefined) {
      report(path, `No earlier entry has an IOU with the ref "${ref}".`);
    }
    return direction;
  };
  bundle.transactions.forEach((entry, index) => {
    const at = ['transactions', index] as const;
    if (entry.kind === 'iou') {
      checkAccount([...at, 'account'], entry.account);
      if (entry.ownShare !== undefined) {
        if (entry.direction !== 'owed-to-me') {
          report(
            [...at, 'ownShare'],
            'Only money owed to you can be a split bill.',
          );
        }
        checkCategory(
          [...at, 'ownShare', 'category'],
          entry.ownShare.category,
          'expense',
        );
      }
      entry.people.forEach((person, p) => {
        if (person.ref === undefined) return;
        if (iouRefs.has(person.ref)) {
          report(
            [...at, 'people', p, 'ref'],
            `The IOU ref "${person.ref}" is used twice.`,
          );
        }
        iouRefs.set(person.ref, entry.direction);
      });
    } else if (entry.kind === 'iou_payment') {
      checkAccount([...at, 'account'], entry.account);
      const ways = new Set<string>();
      entry.settles.forEach((line, l) => {
        const way = checkIou([...at, 'settles', l, 'iou'], line.iou);
        if (way !== undefined) ways.add(way);
      });
      if (ways.size > 1) {
        report(
          [...at, 'settles'],
          'Settle money owed to you and money you owe in separate entries.',
        );
      }
    } else if (entry.kind === 'iou_write_off') {
      const way = checkIou([...at, 'iou'], entry.iou);
      if (way === 'owed-by-me') {
        report([...at, 'iou'], 'Only money owed to you can be written off.');
      }
      checkCategory([...at, 'category'], entry.category, 'expense');
    } else if (entry.kind === 'write_off') {
      checkAccount([...at, 'account'], entry.account);
    } else if (entry.kind === 'refund') {
      checkAccount([...at, 'account'], entry.account);
      if (!purchaseRefs.has(entry.purchase)) {
        report(
          [...at, 'purchase'],
          `No earlier expense has the ref "${entry.purchase}".`,
        );
      }
      entry.lines?.forEach((line, l) => {
        checkCategory(
          [...at, 'lines', l, 'category'],
          line.category,
          'expense',
        );
      });
      if (entry.wasIncome !== undefined) {
        checkCategory(
          [...at, 'wasIncome', 'category'],
          entry.wasIncome.category,
          'income',
        );
      }
    } else if (entry.kind === 'transfer') {
      checkAccount([...at, 'from'], entry.from);
      checkAccount([...at, 'to'], entry.to);
      if (entry.category !== undefined) {
        checkCategory([...at, 'category'], entry.category, 'transfer');
      }
    } else {
      checkAccount([...at, 'account'], entry.account);
      if (entry.category !== undefined) {
        checkCategory([...at, 'category'], entry.category, entry.kind);
      } else if (
        entry.lines === undefined &&
        (entry.ref === undefined || !adjustmentRefs.has(entry.ref))
      ) {
        report([...at, 'category'], 'Give either category or lines.');
      }
      entry.lines?.forEach((line, l) => {
        checkCategory(
          [...at, 'lines', l, 'category'],
          line.category,
          entry.kind,
        );
      });
    }
    if (entry.ref !== undefined) {
      if (refs.has(entry.ref)) {
        report([...at, 'ref'], `The ref "${entry.ref}" is used twice.`);
      }
      refs.add(entry.ref);
      if (entry.kind === 'expense' || entry.kind === 'iou') {
        purchaseRefs.add(entry.ref);
      }
    }
  });

  // Whether the entry's first mark stated how much of it was paid: only
  // then may another due date share it.
  const linked = new Map<string, boolean>();
  const logged = new Set<string>();
  bundle.bills.forEach((bill, index) => {
    checkAccount(['bills', index, 'account'], bill.account);
    if (bill.category !== undefined) {
      checkCategory(['bills', index, 'category'], bill.category, 'expense');
    }
    bill.payments.forEach((payment, p) => {
      const ref = payment.transaction;
      if (ref === undefined) return;
      const path = ['bills', index, 'payments', p, 'transaction'];
      if (!refs.has(ref)) {
        report(path, `No entry has the ref "${ref}".`);
      } else if (
        linked.has(ref) &&
        (linked.get(ref) !== true || payment.amount === undefined)
      ) {
        report(path, `The entry "${ref}" already pays another due date.`);
      }
      linked.set(ref, payment.amount !== undefined);
    });
  });

  bundle.recurring?.forEach((template, index) => {
    const at = ['recurring', index] as const;
    if (template.kind === 'income') {
      checkAccount([...at, 'account'], template.account);
      checkCategory([...at, 'category'], template.category, 'income');
    } else {
      checkAccount([...at, 'from'], template.from);
      checkAccount([...at, 'to'], template.to);
    }
    template.dates?.forEach((date, d) => {
      const ref = date.transaction;
      if (ref === undefined) return;
      const path = [...at, 'dates', d, 'transaction'];
      if (!refs.has(ref)) {
        report(path, `No entry has the ref "${ref}".`);
      } else if (logged.has(ref)) {
        report(path, `The entry "${ref}" already logs another due date.`);
      }
      logged.add(ref);
    });
  });

  bundle.reconciliations.forEach((item, index) => {
    const at = ['reconciliations', index] as const;
    checkAccount([...at, 'account'], item.account);
    if (item.adjustment !== undefined && !refs.has(item.adjustment)) {
      report(
        [...at, 'adjustment'],
        `No entry has the ref "${item.adjustment}".`,
      );
    }
  });

  const statementKeys = new Set<string>();
  bundle.statementKeys?.forEach((item, index) => {
    const at = ['statementKeys', index] as const;
    checkAccount([...at, 'account'], item.account);
    if (item.transaction !== undefined && !refs.has(item.transaction)) {
      report(
        [...at, 'transaction'],
        `No entry has the ref "${item.transaction}".`,
      );
    }
    const key = JSON.stringify([
      nameKey(item.account),
      item.bankId,
      item.print,
    ]);
    if (statementKeys.has(key)) {
      report(at, 'This statement row is listed twice.');
    }
    statementKeys.add(key);
  });

  // Pools and budgets are named once, as the database's unique indexes
  // have it, and the places that name them must exist.
  const pools = new Set<string>();
  const defaults = new Set<string>();
  bundle.pools.forEach((pool, index) => {
    const at = ['pools', index] as const;
    const key = nameKey(pool.name);
    if (pools.has(key)) {
      report([...at, 'name'], `The pool "${pool.name}" is listed twice.`);
    }
    pools.add(key);
    if (pool.defaultFor !== undefined) {
      if (defaults.has(pool.defaultFor)) {
        report([...at, 'defaultFor'], 'Each default pool is listed once.');
      }
      defaults.add(pool.defaultFor);
    }
  });
  bundle.accounts.forEach((account, index) => {
    account.poolMoves?.forEach((move, m) => {
      if (!pools.has(nameKey(move.pool))) {
        report(
          ['accounts', index, 'poolMoves', m, 'pool'],
          `There is no pool "${move.pool}" in the bundle.`,
        );
      }
    });
  });

  bundle.goals?.forEach((goal, index) => {
    if (goal.account !== undefined) {
      checkAccount(['goals', index, 'account'], goal.account);
    }
    if (goal.pool !== undefined && !pools.has(nameKey(goal.pool))) {
      report(
        ['goals', index, 'pool'],
        `There is no pool "${goal.pool}" in the bundle.`,
      );
    }
  });

  const budgets = new Set<string>();
  const budgetTargets = new Set<string>();
  let buffers = 0;
  bundle.budgets.forEach((budget, index) => {
    const at = ['budgets', index] as const;
    const key = nameKey(budget.name);
    // An ended budget gives its name up.
    if (budget.endedOn === undefined) {
      if (budgets.has(key)) {
        report([...at, 'name'], `The budget "${budget.name}" is listed twice.`);
      }
      budgets.add(key);
    }
    const { target } = budget;
    if (target.kind === 'category') {
      checkCategory([...at, 'target', 'category'], target.category, 'expense');
    }
    if (target.kind === 'buffer') {
      buffers += 1;
      if (buffers > 1) {
        report([...at, 'target'], 'A ledger has one Buffer.');
      }
    } else if (budget.endedOn === undefined) {
      const used = `${target.kind}:${
        target.kind === 'category'
          ? categoryKey(target.category)
          : nameKey(target.tag)
      }`;
      if (budgetTargets.has(used)) {
        report(
          [...at, 'target'],
          'Only one budget in use can plan for the same category or tag.',
        );
      }
      budgetTargets.add(used);
    }
    const days = new Set<string>();
    budget.amounts.forEach((amount, a) => {
      if (days.has(amount.from)) {
        report(
          [...at, 'amounts', a, 'from'],
          `The budget has two amounts from ${amount.from}.`,
        );
      }
      days.add(amount.from);
    });
  });
  const checkSource = (
    path: readonly PropertyKey[],
    source: 'free' | { budget: string },
  ) => {
    if (source === 'free') return;
    // The cover works with budgets in use.
    const found = bundle.budgets.some(
      (b) =>
        b.endedOn === undefined && nameKey(b.name) === nameKey(source.budget),
    );
    if (!found) {
      report([...path, 'budget'], `There is no budget "${source.budget}".`);
    }
  };
  const ordered = new Set<string>();
  bundle.coverOrder?.forEach((source, index) => {
    checkSource(['coverOrder', index], source);
    const key = source === 'free' ? 'free' : `b:${nameKey(source.budget)}`;
    if (ordered.has(key)) {
      report(['coverOrder', index], 'A source appears twice.');
    }
    ordered.add(key);
  });
  const refKinds = new Map<string, string>();
  for (const t of bundle.transactions) {
    if (t.ref !== undefined) refKinds.set(t.ref, t.kind);
  }
  const overridden = new Set<string>();
  bundle.coverOverrides.forEach((override, index) => {
    const at = ['coverOverrides', index] as const;
    const kind = refKinds.get(override.transaction);
    if (kind === undefined) {
      report(
        [...at, 'transaction'],
        `No entry has the ref "${override.transaction}".`,
      );
    } else if (
      kind !== 'expense' &&
      kind !== 'write_off' &&
      kind !== 'iou' &&
      kind !== 'iou_write_off'
    ) {
      report([...at, 'transaction'], 'Only spending has a shortfall to cover.');
    }
    if (overridden.has(override.transaction)) {
      report([...at, 'transaction'], 'An entry is listed once.');
    }
    overridden.add(override.transaction);
    const seen = new Set<string>();
    override.covers.forEach((cover, c) => {
      checkSource([...at, 'covers', c, 'source'], cover.source);
      const key =
        cover.source === 'free' ? 'free' : nameKey(cover.source.budget);
      if (seen.has(key)) {
        report([...at, 'covers', c, 'source'], 'A source appears twice.');
      }
      seen.add(key);
    });
  });

  bundle.withdrawalLinks.forEach((link, index) => {
    const at = ['withdrawalLinks', index] as const;
    const check = (field: 'withdrawal' | 'expense', kind: string) => {
      const ref = link[field];
      const found = refKinds.get(ref);
      if (found === undefined) {
        report([...at, field], `No entry has the ref "${ref}".`);
      } else if (found !== kind) {
        report([...at, field], `The entry "${ref}" must be a ${kind}.`);
      }
    };
    check('withdrawal', 'transfer');
    check('expense', 'expense');
  });

  return {
    errors,
    existingIds: categories.existingIds,
    paycheckFlags: categories.paycheckFlags,
    toCreate: categories.toCreate,
    matched: categories.matched,
  };
}
