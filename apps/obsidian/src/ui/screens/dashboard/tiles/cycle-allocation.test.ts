import { money } from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import { allocationSegments, segmentShare } from './cycle-allocation.ts';

const m = (n: number) => money(n, 'USD');
const labels = {
  paidBills: 'a',
  savings: 'b',
  savingsKept: 'i',
  savingsSpent: 'j',
  spent: 'c',
  other: 'f',
  reserved: 'd',
  owed: 'h',
  free: 'e',
  adjustments: 'g',
};

describe('segmentShare', () => {
  it('is the part over the start', () => {
    expect(segmentShare(m(250), m(1000))).toBe(0.25);
  });
  it('is empty for negative parts and a non-positive start', () => {
    expect(segmentShare(m(-5), m(1000))).toBe(0);
    expect(segmentShare(m(5), m(0))).toBe(0);
    expect(segmentShare(m(5), m(-10))).toBe(0);
  });
});

describe('allocationSegments', () => {
  it('keeps the order with the money left last', () => {
    const segments = allocationSegments(
      {
        start: m(1000),
        paycheck: m(700),
        carried: m(300),
        paidBills: m(100),
        savings: m(-50),
        spent: m(300),
        reserved: m(200),
        free: m(450),
        other: m(-20),
        shareBp: {
          paidBills: 1000,
          savings: 0,
          spent: 3000,
          reserved: 2000,
          free: 4500,
          other: 0,
        },
      },
      labels,
    );
    expect(segments.map((s) => s.id)).toEqual([
      'paidBills',
      'savings',
      'spent',
      'other',
      'reserved',
      'free',
    ]);
    expect(segments[1]?.fraction).toBe(0);
    expect(segments[3]?.fraction).toBe(0);
    expect(segments[3]?.color).toBe('series-3');
    expect(segments[5]?.positive).toBe(true);
    expect(segments[5]?.fraction).toBe(0.45);
    // The printed share is the server's, never derived from the amounts.
    expect(segments.map((s) => s.shareBp)).toEqual([
      1000, 0, 3000, 0, 2000, 4500,
    ]);
  });

  it('splits savings into what was spent and what was kept', () => {
    const allocation = {
      start: m(1000),
      paycheck: m(700),
      carried: m(300),
      paidBills: m(0),
      savings: m(100),
      savingsSpent: m(400),
      spent: m(0),
      reserved: m(0),
      free: m(500),
      other: m(0),
      shareBp: {
        paidBills: 0,
        savings: 1000,
        savingsSpent: 4000,
        spent: 0,
        reserved: 0,
        free: 5000,
        other: 0,
      },
    };
    expect(
      allocationSegments(allocation, labels)
        .slice(1, 3)
        .map((s) => [s.id, s.label, s.shareBp]),
    ).toEqual([
      ['savingsSpent', 'j', 4000],
      ['savings', 'i', 1000],
    ]);
  });

  it('leaves out an `other` part of zero', () => {
    const segments = allocationSegments(
      {
        start: m(1000),
        paycheck: m(700),
        carried: m(300),
        paidBills: m(100),
        savings: m(0),
        spent: m(300),
        reserved: m(200),
        free: m(400),
        other: m(0),
        shareBp: {
          paidBills: 1000,
          savings: 0,
          spent: 3000,
          reserved: 2000,
          free: 4000,
          other: 0,
        },
      },
      labels,
    );
    expect(segments.map((s) => s.id)).toEqual([
      'paidBills',
      'savings',
      'spent',
      'reserved',
      'free',
    ]);
  });

  it('shows money owed on its own line, never as bills', () => {
    const segments = allocationSegments(
      {
        start: m(1000),
        paycheck: m(1000),
        carried: m(0),
        paidBills: m(0),
        savings: m(0),
        spent: m(0),
        reserved: m(150),
        owed: m(300),
        free: m(550),
        other: m(0),
        shareBp: {
          paidBills: 0,
          savings: 0,
          spent: 0,
          reserved: 1500,
          owed: 3000,
          free: 5500,
          other: 0,
        },
      },
      labels,
    );
    expect(segments.slice(-3)).toMatchObject([
      { id: 'reserved', label: 'd', amount: m(150), shareBp: 1500 },
      { id: 'owed', label: 'h', amount: m(300), shareBp: 3000 },
      { id: 'free', label: 'e', amount: m(550), shareBp: 5500 },
    ]);
  });
});
