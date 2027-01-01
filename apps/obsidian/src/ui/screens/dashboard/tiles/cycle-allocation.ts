import type { CycleAllocationView, Money } from '@allotr/shared';
import type { AllocationSegment } from '@/charts/allocation';

// The server sends the parts of the cycle start and each part's share in
// basis points; the percentage under a segment is that share. The ratio here
// only sizes a bar segment and is never shown. Parts that are negative or
// zero get an empty bar.

export function segmentShare(part: Money, start: Money): number {
  if (start.amountMinor <= 0 || part.amountMinor <= 0) return 0;
  return Math.min(1, part.amountMinor / start.amountMinor);
}

export type AllocationLabels = Readonly<{
  paidBills: string;
  savings: string;
  /** `savings` once some of it was spent: what is left of it. */
  savingsKept: string;
  savingsSpent: string;
  spent: string;
  other: string;
  reserved: string;
  owed: string;
  free: string;
  adjustments: string;
}>;

/**
 * Segments in display order; the money still left comes last: bills set
 * aside, what is owed to people and free money. The `other` part shows only
 * when it is not zero, and balance adjustments and money owed only when
 * there are any.
 */
export function allocationSegments(
  a: CycleAllocationView,
  labels: AllocationLabels,
): readonly AllocationSegment[] {
  const parts: readonly (readonly [
    Exclude<keyof AllocationLabels, 'savingsKept'>,
    Money | undefined,
    AllocationSegment['color'],
  ])[] = [
    ['paidBills', a.paidBills, 'outline'],
    ['savingsSpent', a.savingsSpent, 'series-1'],
    ['savings', a.savings, 'series-2'],
    ['spent', a.spent, 'text'],
    ['adjustments', a.adjustments, 'series-4'],
    ['other', a.other, 'series-3'],
    ['reserved', a.reserved, 'reserved'],
    ['owed', a.owed, 'series-5'],
    ['free', a.free, 'success'],
  ];
  return parts
    .flatMap(([id, amount, color]) =>
      amount === undefined || (id === 'other' && amount.amountMinor === 0)
        ? []
        : [[id, amount, color] as const],
    )
    .map(([id, amount, color]) => ({
      id,
      label:
        id === 'savings' && a.savingsSpent !== undefined
          ? labels.savingsKept
          : labels[id],
      amount,
      fraction: segmentShare(amount, a.start),
      shareBp: a.shareBp[id] ?? 0,
      color,
      ...(id === 'free' ? { positive: true } : {}),
    }));
}
