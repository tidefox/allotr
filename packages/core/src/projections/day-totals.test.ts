import { currencyCode, money, parseRate } from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import { transfer } from '../ledger/build.ts';
import { reverse } from '../ledger/reverse.ts';
import { food, meta } from '../ledger/testing.ts';
import {
  transactionId,
  type AccountId,
  type Transaction,
} from '../ledger/types.ts';
import { dayNetTotals } from './day-totals.ts';
import type { ExchangeRate } from './types.ts';
import {
  card,
  cash,
  chart,
  day,
  paycheck,
  spend,
  usd,
  view,
  wallet,
} from './testing.ts';

/** The totals of `entries`, asked about at the end of April. */
const totals = (
  entries: readonly Transaction[],
  rates: readonly ExchangeRate[] = [],
  accounts?: readonly AccountId[],
) =>
  dayNetTotals(view(entries, { rates }), entries, day('2026-04-30'), accounts);

const dollars = (amountMinor: number) => money(amountMinor, 'USD');

describe('dayNetTotals', () => {
  it('nets spending and income per day, newest first', () => {
    const entries = [
      paycheck('2026-04-01', 300000),
      spend('2026-04-01', 2500),
      spend('2026-04-02', 1000),
      spend('2026-04-02', 500),
    ];
    expect(totals(entries)).toEqual([
      { date: '2026-04-02', net: dollars(-1500), missingRates: [] },
      { date: '2026-04-01', net: dollars(297500), missingRates: [] },
    ]);
  });

  it('nets a transfer between own accounts to nothing', () => {
    const moved = transfer(chart, meta('2026-04-03'), {
      fromId: card,
      toId: cash,
      sent: dollars(4000),
      received: dollars(4000),
    });
    expect(totals([moved])).toEqual([
      { date: '2026-04-03', net: dollars(0), missingRates: [] },
    ]);
    // Filtered to one account, the list shows only its side.
    expect(totals([moved], [], [cash])[0]?.net).toEqual(dollars(4000));
    // Both accounts filtered: both sides count and net to nothing again.
    expect(totals([moved], [], [card, cash])[0]?.net).toEqual(dollars(0));
  });

  it('cancels an entry with its undo', () => {
    const lunch = spend('2026-04-04', 1250);
    const undo = reverse(chart, [lunch], lunch.id, {
      id: transactionId('undo'),
      createdAt: '2026-04-05T09:00:00.000Z',
    });
    expect(totals([lunch, undo])[0]?.net).toEqual(dollars(0));
  });

  it('converts at the day’s rate and lists missing rates', () => {
    const euros = spend('2026-04-06', 1000, food, wallet);
    const withRate = totals(
      [euros],
      [
        {
          base: currencyCode('EUR'),
          quote: usd,
          rate: parseRate('1.1'),
          asOf: day('2026-04-01'),
        },
      ],
    );
    expect(withRate[0]).toEqual({
      date: '2026-04-06',
      net: dollars(-1100),
      missingRates: [],
    });
    expect(totals([euros])[0]).toMatchObject({
      net: dollars(0),
      missingRates: ['EUR'],
    });
  });
});
