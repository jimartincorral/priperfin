import type { CashService } from '../cash/cash.service';
import type { LoansService } from '../loans/loans.service';
import { PayeesService } from '../payees/payees.service';
import { PrismaService } from '../prisma/prisma.service';
import type { RulesService } from '../rules/rules.service';
import { divisionsMock } from '../test/divisions-mock';
import { testDatabase } from '../test/test-database';
import { TransactionsService } from './transactions.service';

const P = 'profile';

describe('the list of transactions', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;
  let transactions: TransactionsService;

  beforeAll(async () => {
    ({ prisma, close } = await testDatabase('transactions-list'));
    transactions = new TransactionsService(
      prisma,
      {} as RulesService,
      {} as LoansService,
      {} as CashService,
      new PayeesService(prisma),
      divisionsMock(),
    );
  }, 60_000);
  afterAll(() => close?.());

  it('says only what there is to say of each', async () => {
    await prisma.profile.create({ data: { id: P, name: 'Me', pinHash: 'x' } });
    const account = await prisma.account.create({
      data: { name: 'Main', initialBalance: 0, profileId: P },
    });
    const category = await prisma.category.create({
      data: { name: 'Food', icon: 'x', type: 'EXPENSE', profileId: P },
    });
    const of = (id: string, more: object) =>
      prisma.transaction.create({
        data: {
          id,
          date: new Date('2026-12-01T00:00:00.000Z'),
          description: 'SHOP',
          amount: -10,
          accountId: account.id,
          profileId: P,
          ...more,
        },
      });
    await of('plain', { categoryId: category.id, exceptional: true });
    await of('divided', {
      splits: {
        create: [
          { id: 's1', amount: -4, categoryId: category.id },
          { id: 's2', amount: -6, exceptional: true },
        ],
      },
    });

    const list = await transactions.findAll({}, P);
    const plain = JSON.parse(
      JSON.stringify(list.find((t) => t.id === 'plain')),
    ) as unknown;
    expect(plain).toEqual({
      id: 'plain',
      date: '2026-12-01T00:00:00.000Z',
      amount: '-10',
      description: 'SHOP',
      title: 'SHOP',
      payeeKey: 'shop',
      accountId: account.id,
      account: { name: 'Main' },
      categoryId: category.id,
      exceptional: true,
      splits: [],
    });
    const divided = list.find((t) => t.id === 'divided');
    expect(divided?.splits).toEqual([
      expect.objectContaining({ id: 's1', categoryId: category.id }),
      expect.objectContaining({ id: 's2', exceptional: true }),
    ]);
  });
});
