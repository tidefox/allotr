import { localDate, money, type IouView } from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import { groupPeople, iouLines, personKey } from './ious-model.ts';

function iou(patch: Partial<IouView> & { id: string }): IouView {
  return {
    direction: 'owed-to-me',
    person: 'Alex',
    amount: money(5000, 'USD'),
    repaid: money(0, 'USD'),
    writtenOff: money(0, 'USD'),
    outstanding: money(5000, 'USD'),
    settled: false,
    originId: `o-${patch.id}`,
    recordedOn: localDate('2026-09-01'),
    dueOn: null,
    overdue: false,
    daysOverdue: 0,
    writeOffOfferedOn: null,
    writeOffOffered: false,
    personOpen: { count: 1, outstanding: money(5000, 'USD') },
    settlements: [],
    ...patch,
  };
}

describe('personKey', () => {
  it('trims and lower-cases', () => {
    expect(personKey('  Alex ')).toBe('alex');
  });
});

describe('iouLines', () => {
  it("uses the server's total for a person with several IOUs", () => {
    const total = money(9000, 'USD');
    const lines = iouLines([
      iou({
        id: '1',
        person: 'alex',
        personOpen: { count: 2, outstanding: total },
      }),
      iou({
        id: '2',
        person: 'Alex',
        recordedOn: localDate('2026-09-20'),
        personOpen: { count: 2, outstanding: total },
      }),
    ]);
    expect(lines).toHaveLength(1);
    expect(lines[0]?.amount).toEqual(total);
    // Named as last typed; a payment goes to the oldest first.
    expect(lines[0]?.name).toBe('Alex');
    expect(lines[0]?.ious.map((i) => i.id)).toEqual(['1', '2']);
  });

  it('never sets one direction or currency against another', () => {
    const lines = iouLines([
      iou({ id: '1' }),
      iou({ id: '2', direction: 'owed-by-me' }),
      iou({
        id: '3',
        outstanding: money(900, 'JPY'),
        personOpen: { count: 1, outstanding: money(900, 'JPY') },
      }),
    ]);
    expect(lines.map((l) => [l.direction, l.currency])).toEqual([
      ['owed-by-me', 'USD'],
      ['owed-to-me', 'JPY'],
      ['owed-to-me', 'USD'],
    ]);
  });

  it('puts late ones first, then the soonest due, then by name', () => {
    const lines = iouLines([
      iou({ id: '1', person: 'Bea' }),
      iou({ id: '2', person: 'Alex' }),
      iou({ id: '3', person: 'Cy', dueOn: localDate('2026-11-02') }),
      iou({ id: '4', person: 'Dee', dueOn: localDate('2026-10-20') }),
      iou({
        id: '5',
        person: 'Eve',
        dueOn: localDate('2026-10-01'),
        overdue: true,
        daysOverdue: 4,
      }),
      iou({ id: '6', person: 'Flo', settled: true }),
    ]);
    expect(lines.map((l) => l.name)).toEqual([
      'Eve',
      'Dee',
      'Cy',
      'Alex',
      'Bea',
    ]);
  });

  it('takes the earliest due date and the worst delay', () => {
    const [line] = iouLines([
      iou({ id: '1', dueOn: localDate('2026-11-02') }),
      iou({ id: '2', dueOn: localDate('2026-10-02'), daysOverdue: 3 }),
      iou({ id: '3' }),
    ]);
    expect(line?.dueOn).toBe('2026-10-02');
    expect(line?.daysOverdue).toBe(3);
  });

  it('offers a write-off only for money owed to me', () => {
    const offered = (direction: IouView['direction']) =>
      iouLines([iou({ id: '1', direction, writeOffOffered: true })])[0]
        ?.writeOffOffered;
    expect(offered('owed-to-me')).toBe(true);
    expect(offered('owed-by-me')).toBe(false);
  });
});

describe('groupPeople', () => {
  const people = groupPeople([
    iou({ id: '1', person: 'alex' }),
    iou({ id: '2', person: 'Alex', recordedOn: localDate('2026-09-20') }),
    iou({ id: '3', person: 'Bea', direction: 'owed-by-me' }),
    iou({ id: '4', person: 'Abe', settled: true }),
    iou({ id: '5', person: 'Bea' }),
  ]);

  it('merges names that differ only in case, newest IOU first', () => {
    const alex = people.find((p) => p.key === 'alex');
    expect(alex?.ious.map((i) => i.id)).toEqual(['2', '1']);
    expect(alex?.lines).toHaveLength(1);
  });

  it('lists settled people last', () => {
    expect(people.map((p) => p.name)).toEqual(['Alex', 'Bea', 'Abe']);
    expect(people.map((p) => p.settled)).toEqual([false, false, true]);
  });

  it('keeps both directions of one person', () => {
    const bea = people.find((p) => p.key === 'bea');
    expect(bea?.lines.map((l) => l.direction).sort()).toEqual([
      'owed-by-me',
      'owed-to-me',
    ]);
  });
});
