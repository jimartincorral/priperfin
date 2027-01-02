import { Client, Server, startServer } from './server';

const MONTH = '/transactions?filterMode=month&month=11&year=2026';

describe('from the bank to the reports', () => {
  let server: Server;
  let ana: Client;
  let account: string;
  const category: Record<string, string> = {};

  const list = async () => (await ana.get(MONTH).expect(200)).body as any[];
  const called = async (words: string) =>
    (await list()).find((t) => t.description.includes(words));
  const spent = async () => {
    const { body } = await ana
      .get('/budgets?filterMode=month&year=2026&month=11')
      .expect(200);
    return Object.fromEntries(body.items.map((b: any) => [b.id, b.spent]));
  };

  beforeAll(async () => {
    server = await startServer();
    ana = await server.signIn('Ana');
    account = (
      await ana
        .post('/accounts', { name: 'Main', initialBalance: 100, type: 'DEBIT' })
        .expect(201)
    ).body.id;
    for (const name of ['Groceries', 'Cleaning', 'Health']) {
      const made = { name, icon: 'home', color: '#00aa00', type: 'EXPENSE' };
      category[name] = (
        await ana.post('/categories', made).expect(201)
      ).body.id;
    }
    await ana
      .post('/rules', {
        name: 'Market',
        mode: 'AUTO_APPLY',
        categoryId: category.Groceries,
        conditionsJson: JSON.stringify({
          operator: 'AND',
          conditions: [
            { field: 'description', operator: 'contains', value: 'MARKET' },
          ],
        }),
      })
      .expect(201);
  });
  afterAll(() => server?.stop());

  const rows = () =>
    [
      ['2026-11-03', -40, 'CARD 4821 CENTRAL MARKET 0042'],
      ['2026-11-04', -60, 'DR SMITH CLINIC'],
      ['2026-11-05', 2000, 'SALARY ACME'],
    ].map(([day, amount, description]) => ({
      date: `${day}T00:00:00.000Z`,
      amount,
      description,
      notes: '',
      accountId: account,
    }));

  it('imports what is new, with the category a rule gives it', async () => {
    const first = await ana
      .post('/transactions/bulk', { transactions: rows(), force: false })
      .expect(201);
    expect(first.body).toMatchObject({ newCount: 3, duplicateCount: 0 });
    expect(await list()).toHaveLength(3);
    expect((await called('MARKET')).categoryId).toBe(category.Groceries);

    const again = await ana
      .post('/transactions/bulk', { transactions: rows(), force: false })
      .expect(201);
    expect(again.body).toMatchObject({ duplicateCount: 3 });
    expect(await list()).toHaveLength(3);
  });

  it('reads a CSV file', async () => {
    const file = 'Date,Amount,Description\n2026-11-09,-12.50,"BAKERY, LUA"\n';
    await ana
      .post('/transactions/import')
      .attach('file', Buffer.from(file), 'bank.csv')
      .expect(201);
    expect(await called('BAKERY')).toMatchObject({
      description: 'BAKERY, LUA',
      amount: '-12.5',
    });
  });

  it('changes a payment, divides it and adds the parts up', async () => {
    const { id } = await called('SMITH');
    await ana
      .patch(`/transactions/${id}`, {
        notes: 'knee again',
        categoryId: category.Health,
      })
      .expect(200);
    expect(await called('SMITH')).toMatchObject({
      notes: 'knee again',
      categoryId: category.Health,
    });
    await ana
      .post(`/transactions/${id}/splits`, {
        splits: [
          { amount: -45, categoryId: category.Health },
          { amount: -15, categoryId: category.Cleaning },
        ],
      })
      .expect(201);
    for (const [name, amount] of [
      ['Health', 1000],
      ['Cleaning', 10],
    ] as const) {
      await ana
        .put(`/budgets/${category[name]}`, {
          amount,
          period: 'MONTHLY',
          rollover: false,
          month: '2026-11',
        })
        .expect(200);
    }
    expect(await spent()).toMatchObject({
      [category.Health]: 45,
      [category.Cleaning]: 15,
    });
  });

  it('finds it in all years, and knows the balance', async () => {
    const { body } = await ana.get('/transactions/search?q=smith').expect(200);
    expect(JSON.stringify(body)).toContain('DR SMITH CLINIC');
    const { body: opening } = await ana
      .get('/monthly-balances/opening/2026-12-01')
      .expect(200);
    expect(opening.balance).toBeCloseTo(100 - 40 - 60 + 2000 - 12.5);
  });

  it('deletes it, and the reports follow', async () => {
    const { id } = await called('SMITH');
    await ana.delete(`/transactions/${id}`).expect(200);
    expect(await called('SMITH')).toBeUndefined();
    expect(await spent()).toMatchObject({ [category.Health]: 0 });
  });

  it('says nothing about the payments in the log', async () => {
    // What fails is where the most would be said
    await ana.get('/transactions/search?q=smith&limit=x').expect(400);
    await ana.post('/cost-objects', { name: 'SMITH', color: 5 });
    await ana.post('/savings-goals', { name: 'SMITH', targetAmount: 'x' });
    await ana
      .post('/savings-goals', { name: 'SMITH', targetAmount: 500 })
      .expect(201);
    expect(server.log.join('\n')).toMatch(/Updating|createMany/);
    expect(server.log.join('\n')).not.toMatch(/smith|market|knee|acme|lua/i);
  });
});
