import type { CurrencyCode, IouDirectionView, IouView } from '@allotr/shared';

// IOUs as the tab shows them: a line per person, direction and currency, and
// the person behind it. The amounts are the server's (`personOpen`); open
// IOUs are never added together here, and what someone owes me is never set
// against what I owe them.

/** What one person owes me, or I owe them, in one currency. */
export type IouLine = Readonly<{
  id: string;
  /** The person's key, see `personKey`. */
  person: string;
  name: string;
  direction: IouDirectionView;
  currency: CurrencyCode;
  /** The server's open total for this person, direction and currency. */
  amount: IouView['outstanding'];
  /** Oldest first, the order a payment settles them in. */
  ious: readonly [IouView, ...IouView[]];
  /** The earliest due date, if any has one. */
  dueOn: IouView['dueOn'];
  /** The most days any of them is past its due date; 0 when none is. */
  daysOverdue: number;
  writeOffOffered: boolean;
}>;

export type Person = Readonly<{
  /** Lower-cased name: the same person however it was typed. */
  key: string;
  name: string;
  /** Every IOU with this person, newest first. */
  ious: readonly IouView[];
  /** What is open, one line per direction and currency. */
  lines: readonly IouLine[];
  settled: boolean;
}>;

export function personKey(name: string): string {
  return name.trim().toLowerCase();
}

function newestFirst(a: IouView, b: IouView): number {
  return b.recordedOn.localeCompare(a.recordedOn) || b.id.localeCompare(a.id);
}

function grouped<K>(
  ious: readonly IouView[],
  keyOf: (iou: IouView) => K,
): Map<K, IouView[]> {
  const groups = new Map<K, IouView[]>();
  for (const iou of ious) {
    const key = keyOf(iou);
    groups.set(key, [...(groups.get(key) ?? []), iou]);
  }
  return groups;
}

/** Late first, then the soonest due, then no due date; then by name. */
function byUrgency(a: IouLine, b: IouLine): number {
  return (
    b.daysOverdue - a.daysOverdue ||
    (a.dueOn ?? '9999').localeCompare(b.dueOn ?? '9999') ||
    a.name.localeCompare(b.name) ||
    a.id.localeCompare(b.id)
  );
}

/** The open IOUs as lines, the most urgent first. */
export function iouLines(ious: readonly IouView[]): IouLine[] {
  const lines: IouLine[] = [];
  const groups = grouped(
    ious.filter((iou) => !iou.settled),
    (iou) =>
      [personKey(iou.person), iou.direction, iou.outstanding.currency].join(
        ':',
      ),
  );
  for (const [id, group] of groups) {
    const [oldest, ...rest] = [...group].sort((a, b) => newestFirst(b, a));
    if (oldest === undefined) continue;
    const due = group.map((i) => i.dueOn).filter((date) => date !== null);
    lines.push({
      id,
      person: personKey(oldest.person),
      name: (rest.at(-1) ?? oldest).person,
      direction: oldest.direction,
      currency: oldest.outstanding.currency,
      amount: oldest.personOpen.outstanding,
      ious: [oldest, ...rest],
      dueOn: due.sort()[0] ?? null,
      daysOverdue: Math.max(0, ...group.map((i) => i.daysOverdue)),
      writeOffOffered:
        oldest.direction === 'owed-to-me' &&
        group.some((i) => i.writeOffOffered),
    });
  }
  return lines.sort(byUrgency);
}

/** Everyone with an IOU, by name: those with something open come first. */
export function groupPeople(ious: readonly IouView[]): Person[] {
  const lines = iouLines(ious);
  const people: Person[] = [];
  for (const [key, group] of grouped(ious, (iou) => personKey(iou.person))) {
    const all = [...group].sort(newestFirst);
    const [first] = all;
    if (first === undefined) continue;
    const own = lines.filter((line) => line.person === key);
    people.push({
      key,
      name: first.person,
      ious: all,
      lines: own,
      settled: own.length === 0,
    });
  }
  return people.sort(
    (a, b) =>
      Number(a.settled) - Number(b.settled) || a.name.localeCompare(b.name),
  );
}
