import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runReminders } from './reminders.ts';
import { startWithTwoUsers, type TwoUsers } from './testing/users.ts';

// Reminders through the API against SQLite and the migrations: the job
// records each reminder once and keeps users apart. The clock is fixed;
// everything is made up.

type Money = { amountMinor: number; currency: string };
const usd = (amountMinor: number): Money => ({ amountMinor, currency: 'USD' });

let clock = new Date('2026-03-15T12:00:00Z');
let h: TwoUsers;

type Feed = {
  reminders: {
    id: string;
    kind: string;
    title: string;
    body: string;
    url: string;
    readAt: string | null;
  }[];
  unread: number;
};
const feed = async (who: TwoUsers['alice']) =>
  (await who.get('/v1/reminders')).body as Feed;

beforeAll(async () => {
  h = await startWithTwoUsers({ now: () => clock });
  await h.db
    .updateTable('users')
    .set({ created_at: clock.toISOString() })
    .execute();
  const account = (
    (
      await h.alice.post('/v1/accounts', {
        name: 'Everyday',
        currency: 'USD',
        openingBalance: usd(500000),
      })
    ).body as { id: string }
  ).id;
  const categories = (
    (await h.alice.get('/v1/categories')).body as {
      categories: { id: string; name: string }[];
    }
  ).categories;
  const housing = categories.find((c) => c.name === 'Housing')?.id ?? '';
  await h.alice.post('/v1/bills', {
    name: 'Rent',
    amount: usd(80000),
    dueDay: 16,
    accountId: account,
    categoryId: housing,
  });
  await h.alice.post('/v1/ious', {
    direction: 'owed-to-me',
    accountId: account,
    people: [
      { person: 'Alex Example', amount: usd(2000), dueOn: '2026-03-10' },
    ],
    occurredOn: '2026-03-01',
  });
});

afterAll(async () => {
  await h.close();
});

describe('reminders job', () => {
  it('records each reminder once, however often it runs', async () => {
    const first = await runReminders(h.db, clock);
    expect(first.created).toBeGreaterThanOrEqual(3);
    const kinds = (await feed(h.alice)).reminders.map((r) => r.kind).sort();
    expect(kinds).toEqual(['bill_due', 'iou_overdue', 'weekly_review']);
    const again = await runReminders(h.db, clock);
    expect(again.created).toBe(0);
    expect((await feed(h.alice)).reminders).toHaveLength(3);
  });

  it('words them with the made-up names and amounts', async () => {
    const { reminders } = await feed(h.alice);
    const bill = reminders.find((r) => r.kind === 'bill_due');
    expect(bill).toMatchObject({
      title: 'Rent is due 2026-03-16',
      url: '/budget#bills',
    });
    expect(bill?.body).toContain('$800.00');
    expect(reminders.find((r) => r.kind === 'iou_overdue')?.title).toBe(
      'Alex Example is 5 days late',
    );
  });

  it('keeps users apart', async () => {
    expect((await feed(h.bob)).reminders.map((r) => r.kind)).toEqual([
      'weekly_review',
    ]);
  });

  it("adds the next week's reminders, and an overdue IOU again a week on", async () => {
    clock = new Date('2026-03-23T12:00:00Z');
    const run = await runReminders(h.db, clock);
    expect(run.created).toBeGreaterThan(0);
    const kinds = (await feed(h.alice)).reminders.map((r) => r.kind);
    expect(kinds.filter((k) => k === 'iou_overdue')).toHaveLength(2);
    expect(kinds.filter((k) => k === 'weekly_review')).toHaveLength(2);
  });
});

describe('read state', () => {
  it('marks some, then all, read', async () => {
    const before = await feed(h.alice);
    const [one] = before.reminders;
    expect(
      (await h.alice.post('/v1/reminders/read', { ids: [one?.id] })).status,
    ).toBe(204);
    expect((await feed(h.alice)).unread).toBe(before.unread - 1);
    expect((await h.alice.post('/v1/reminders/read', {})).status).toBe(204);
    expect((await feed(h.alice)).unread).toBe(0);
    expect((await feed(h.bob)).unread).toBe(2);
  });
});
