import { BadRequestException, NotFoundException } from '@nestjs/common';
import { payeesMock } from '../test/payees-mock';
import { Prisma } from '../generated/client';

jest.mock('../prisma/prisma.service', () => ({
  PrismaService: jest.fn(),
}));

import { RecurringService } from './recurring.service';

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

/** Transactions and recurring payments held in memory, for profile p1. */
function setup(
  transactions: Array<[string, number, string, string?]>,
  account: { lastSyncedAt: Date | null } = { lastSyncedAt: null },
) {
  const table: any[] = [];
  const rows = transactions.map(([date, amount, description, cat], i) => ({
    id: `t${i}`,
    date: day(date),
    amount: new Prisma.Decimal(amount),
    description,
    counterpartyIban: null,
    merchantCategoryCode: null,
    accountId: 'acc',
    categoryId: cat ?? null,
    pending: false,
  }));
  const prisma: any = {
    untilChanged: (_key: string, work: () => Promise<unknown>) => work(),
    recurringPayment: {
      findMany: async ({ where }: any) =>
        table.filter((r) => r.profileId === where.profileId),
      findFirst: async ({ where }: any) =>
        table.find(
          (r) => r.id === where.id && r.profileId === where.profileId,
        ) ?? null,
      create: async ({ data }: any) => {
        const row = {
          id: `r${table.length + 1}`,
          status: 'ACTIVE',
          amountKnownOn: null,
          skippedUntil: null,
          endedAt: null,
          ...data,
          amount: new Prisma.Decimal(data.amount),
        };
        table.push(row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const row = table.find((r) => r.id === where.id);
        for (const [k, v] of Object.entries(data)) {
          if (v === undefined) continue;
          row[k] = k === 'amount' ? new Prisma.Decimal(v as number) : v;
        }
        return row;
      },
      delete: async ({ where }: any) =>
        table.splice(
          table.findIndex((r) => r.id === where.id),
          1,
        ),
    },
    transaction: {
      findMany: async () => rows,
      groupBy: async () => [
        {
          accountId: 'acc',
          _max: {
            date: rows.reduce((a, r) => (r.date > a ? r.date : a), new Date(0)),
          },
        },
      ],
    },
    account: {
      findMany: async () => [{ id: 'acc', bankAccountUid: 'uid', ...account }],
    },
    category: {
      findMany: async () => [
        {
          id: 'home',
          name: 'Home',
          icon: '🏠',
          type: 'EXPENSE',
          parentId: null,
        },
        {
          id: 'fun',
          name: 'Streaming',
          icon: '🎬',
          type: 'EXPENSE',
          parentId: 'home',
        },
      ],
    },
  };
  return { service: new RecurringService(prisma, payeesMock()), table, rows };
}

const netflix = (dates: string[], amount = -12.99) =>
  dates.map(
    (d) =>
      [d, amount, 'NETFLIX.COM', 'fun'] as [string, number, string, string],
  );
const AUTUMN = ['2026-10-05', '2026-11-05', '2026-12-05'];

describe('RecurringService', () => {
  const now = new Date('2026-12-27T10:00:00.000Z');
  const synced = { lastSyncedAt: now };

  it('suggests, and tracks what is accepted', async () => {
    const { service } = setup(netflix(AUTUMN), synced);

    const before = await service.getOverview('p1', now);
    expect(before.payments).toEqual([]);
    expect(before.suggestions).toHaveLength(1);
    const s = before.suggestions[0];
    expect(s).toMatchObject({
      name: 'NETFLIX.COM',
      amount: 12.99,
      nextDate: '2027-01-05',
      category: { id: 'fun' },
      monthlyCost: 12.99,
    });

    await service.create(
      {
        name: 'Netflix',
        cadence: s.cadence,
        amount: s.amount,
        amountVaries: s.amountVaries,
        anchorDate: s.anchorDate,
        matchText: s.matchText,
        matchIban: s.matchIban,
      },
      'p1',
      now,
    );

    const after = await service.getOverview('p1', now);
    expect(after.suggestions).toEqual([]);
    expect(after.payments).toHaveLength(1);
    expect(after.payments[0]).toMatchObject({
      name: 'Netflix',
      state: 'upcoming',
      dueDate: '2027-01-05',
      category: { id: 'fun' },
    });
    expect(after.payments[0].payments[0].date).toBe('2026-12-05');
    expect(after.summary).toMatchObject({
      activeCount: 1,
      monthlyCost: 12.99,
      paidThisMonth: 12.99,
      dueThisMonth: 0,
      next: { name: 'Netflix', amount: 12.99, date: '2027-01-05' },
      alerts: [],
    });
  });

  const base = {
    name: 'Netflix',
    cadence: 'MONTHLY' as const,
    amount: 12.99,
    anchorDate: '2026-12-05',
  };

  it('keeps a suggestion that was turned down away, and out of the list', async () => {
    const { service } = setup(netflix(AUTUMN), synced);
    await service.dismiss({ ...base, matchText: 'netflix com' }, 'p1');
    const overview = await service.getOverview('p1', now);
    expect(overview.suggestions).toEqual([]);
    expect(overview.payments).toEqual([]);
    expect(overview.summary.monthlyCost).toBe(0);
  });

  it('names the category of the last payment, with its parent', async () => {
    const { service } = setup(netflix(AUTUMN), synced);
    const category = {
      id: 'fun',
      name: 'Streaming',
      icon: '🎬',
      type: 'EXPENSE',
      parentName: 'Home',
    };
    const { suggestions } = await service.getOverview('p1', now);
    expect(suggestions[0].category).toEqual(category);
    expect((await service.create(base, 'p1', now)).category).toEqual(category);
  });

  it('announces a payment that is close, then one that is late', async () => {
    const { service } = setup(netflix(AUTUMN), {
      lastSyncedAt: day('2027-01-20'),
    });
    const { id } = await service.create(base, 'p1', now);

    const kinds = async (at: string) =>
      (await service.getSummary('p1', new Date(`${at}T09:00:00Z`))).alerts.map(
        (a) => a.key,
      );
    expect(await kinds('2027-01-01')).toEqual([]);
    expect(await kinds('2027-01-02')).toEqual([`${id}:due_soon:2027-01-05`]);
    expect(await kinds('2027-01-05')).toEqual([`${id}:due_soon:2027-01-05`]);
    expect(await kinds('2027-01-08')).toEqual([]);
    expect(await kinds('2027-01-12')).toEqual([`${id}:late:2027-01-05`]);

    const later = new Date('2027-01-12T09:00:00Z');
    expect((await service.getSummary('p1', later)).dueThisMonth).toBe(12.99);
    const skipped = await service.skip(id, 'p1', later);
    expect(skipped).toMatchObject({ state: 'upcoming', dueDate: '2027-02-05' });
    expect((await service.getSummary('p1', later)).dueThisMonth).toBe(0);
  });

  it('reports a price rise until it is accepted', async () => {
    const { service, rows } = setup(netflix(AUTUMN), {
      lastSyncedAt: day('2027-01-10'),
    });
    const { id } = await service.create(base, 'p1', now);
    rows.push({ ...rows[0], id: 'new', date: day('2027-01-05') });
    rows[rows.length - 1].amount = new Prisma.Decimal(-14.99);

    const later = new Date('2027-01-10T09:00:00Z');
    expect((await service.getSummary('p1', later)).alerts).toEqual([
      {
        key: `${id}:price_change:2027-01-05`,
        kind: 'price_change',
        id,
        name: 'Netflix',
        amount: 14.99,
        previousAmount: 12.99,
        date: '2027-01-05',
      },
    ]);

    await service.update(id, { amount: 14.99 }, 'p1', later);
    expect((await service.getSummary('p1', later)).alerts).toEqual([]);
  });

  it('stops counting one that ended, and says if it is charged again', async () => {
    const { service, rows } = setup(netflix(AUTUMN), {
      lastSyncedAt: day('2027-01-10'),
    });
    const { id } = await service.create(base, 'p1', now);
    await service.update(id, { status: 'ENDED' }, 'p1', now);
    expect(await service.getSummary('p1', now)).toMatchObject({
      activeCount: 0,
      monthlyCost: 0,
      next: null,
      alerts: [],
    });

    rows.push({ ...rows[0], id: 'again', date: day('2027-01-05') });
    const later = new Date('2027-01-10T09:00:00Z');
    expect((await service.getSummary('p1', later)).alerts).toMatchObject([
      { kind: 'charged_again', date: '2027-01-05', amount: 12.99 },
    ]);

    const resumed = await service.update(id, { status: 'ACTIVE' }, 'p1', later);
    expect(resumed).toMatchObject({ state: 'upcoming', dueDate: '2027-02-05' });
  });

  it('lists payments made and to come for a calendar', async () => {
    const { service } = setup(netflix(AUTUMN), synced);
    await service.create(base, 'p1', now);
    expect(
      (await service.getCalendar('p1', '2026-12-01', '2027-02-28', now)).map(
        (e) => [e.date, e.paid],
      ),
    ).toEqual([
      ['2026-12-05', true],
      ['2027-01-05', false],
      ['2027-02-05', false],
    ]);
    for (const [from, to] of [
      ['2026-12-01', '2030-01-01'],
      ['2026-12-31', '2026-12-01'],
      ['yesterday', '2026-12-01'],
      ['2026-02-31', '2026-12-01'],
      [undefined as any, '2026-12-01'],
    ]) {
      await expect(service.getCalendar('p1', from, to, now)).rejects.toThrow(
        BadRequestException,
      );
    }
  });

  it("does not touch another profile's payments", async () => {
    const { service, table } = setup(netflix(AUTUMN), synced);
    const { id } = await service.create(base, 'p1', now);
    for (const attempt of [
      () => service.update(id, { name: 'x' }, 'p2', now),
      () => service.skip(id, 'p2', now),
      () => service.remove(id, 'p2'),
    ]) {
      await expect(attempt()).rejects.toThrow(NotFoundException);
    }
    expect(table).toHaveLength(1);
    expect((await service.getOverview('p2', now)).payments).toEqual([]);
  });

  it('needs something to recognise the payment by', async () => {
    const { service } = setup([], synced);
    await expect(
      service.create({ ...base, name: '***' }, 'p1', now),
    ).rejects.toThrow(BadRequestException);
  });

  it('knows which transactions were payments of a bill, years back', async () => {
    const { service } = setup(
      [
        ['2021-03-01', -300, 'POLIZA COCHE'],
        ['2022-03-01', -310, 'POLIZA COCHE'],
        ['2023-03-02', -320, 'POLIZA COCHE'],
        ['2024-03-01', -330, 'POLIZA COCHE'],
        ['2025-03-01', -340, 'POLIZA COCHE'],
        ['2026-03-01', -350, 'POLIZA COCHE'],
        ['2026-03-05', -20, 'MERCADONA'],
      ],
      synced,
    );
    const { id } = await service.create(
      {
        name: 'Poliza coche',
        cadence: 'YEARLY',
        amount: 350,
        anchorDate: '2026-03-01',
      },
      'p1',
      now,
    );
    const all = await service.paymentsOf('p1', 72, now);
    expect([...all]).toEqual(
      ['t0', 't1', 't2', 't3', 't4', 't5'].map((t) => [t, id]),
    );
    // Usually it looks back two years
    expect((await service.paymentsOf('p1', 25, now)).size).toBe(2);
    await service.dismiss(
      {
        name: 'x',
        cadence: 'YEARLY',
        amount: 20,
        anchorDate: '2026-03-05',
        matchText: 'mercadona',
      },
      'p1',
    );
    expect((await service.paymentsOf('p1', 72, now)).size).toBe(6);
  });

  describe('bills a goal can save for', () => {
    const bills: Array<[string, number, string]> = [
      ['2025-03-10', -580, 'ASEGURADORA'],
      ['2026-03-09', -600, 'ASEGURADORA'],
      ...AUTUMN.map((d): [string, number, string] => [d, -1000, 'LANDLORD']),
      // Money coming in and this month say nothing about a usual month
      ['2026-11-28', 3000, 'SALARY'],
    ];
    const yearly = {
      ...base,
      name: 'Insurance',
      cadence: 'YEARLY' as const,
      amount: 600,
      anchorDate: '2026-03-09',
      matchText: 'aseguradora',
    };

    it('say what is due and what was paid, the newest first', async () => {
      const { service, rows } = setup(bills, synced);
      await service.create(yearly, 'p1', now);
      expect(await service.getBills('p1', now)).toEqual([
        {
          id: 'r1',
          name: 'Insurance',
          amount: 600,
          due: '2027-03-09',
          over: false,
          every: 12,
          seldom: true,
          large: true,
          early: 146,
          payments: [
            {
              id: 't1',
              day: '2026-03-09',
              amount: 600,
              description: 'ASEGURADORA',
            },
            {
              id: 't0',
              day: '2025-03-10',
              amount: 580,
              description: 'ASEGURADORA',
            },
          ],
        },
      ]);
      // It can still change or go away
      rows[1].pending = true;
      const [bill] = await service.getBills('p1', now);
      expect(bill.payments.map((p) => p.id)).toEqual(['t0']);
    });

    it('tell a large one from a small one, and a seldom one from a monthly one', async () => {
      const { service } = setup(bills, synced);
      const add = (name: string, over: object) =>
        service.create(
          { ...yearly, name, matchText: name.toLowerCase(), ...over },
          'p1',
          now,
        );
      await add('Domain', { amount: 12 });
      await add('Tax', { amount: 300, cadence: 'SEMIANNUAL' });
      await add('Rent', { amount: 1000, cadence: 'MONTHLY' });
      const all = await service.getBills('p1', now);
      expect(all.map((b) => [b.name, b.seldom, b.large])).toEqual([
        ['Domain', true, false],
        ['Tax', true, true],
        ['Rent', false, true],
      ]);
    });

    it('are over once they ended, and not there when turned down', async () => {
      const { service, table } = setup(bills, synced);
      await service.create(yearly, 'p1', now);
      table[0].status = 'ENDED';
      table[0].endedAt = day('2026-06-01');
      expect(await service.getBills('p1', now)).toMatchObject([{ over: true }]);
      table[0].status = 'DISMISSED';
      expect(await service.getBills('p1', now)).toEqual([]);
    });
  });
});
