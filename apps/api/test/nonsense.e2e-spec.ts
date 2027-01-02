import { Client, Server, startServer } from './server';

const MARK = 'PRIVATE-TEXT';
const wrong = {
  name: 5,
  description: MARK,
  notes: 5,
  date: 'x',
  day: 'x',
  month: 'x',
  year: 'x',
  amount: 'x',
  balance: 'x',
  value: 5,
  accountId: 5,
  categoryId: 5,
  conditionsJson: MARK,
  parts: 5,
  splits: [{ amount: 'x' }],
  transactions: [{ date: 'x', amount: 'x', description: 5 }],
  transactionIds: 5,
  ruleIds: 'x',
  asOfDate: 'x',
  pin: 5,
};
const query = (value: string) =>
  'month year date day limit months from to q id key accountId categoryId transactionId filterMode period startDate endDate beforeDate accounts mode'
    .split(' ')
    .map((name) => `${name}=${value}`)
    .join('&');

/** Left alone: it stops the session, or goes to the bank. */
const SKIPPED = /^\/api\/(auth\/logout|bank-sync)/;

/**
 * Whatever is sent, the answer has to say what is wrong with it. "Internal
 * server error" means that a route takes what it gets without looking: give
 * its input a class with validators, and the controller a ValidationPipe.
 */
describe('nonsense', () => {
  let server: Server;
  let ana: Client;
  let routes: { method: string; path: string }[];

  beforeAll(async () => {
    server = await startServer();
    ana = await server.signIn('Ana');
    const { stack } = server.app.getHttpAdapter().getInstance().router;
    routes = stack
      .filter((layer: any) => layer.route?.path?.startsWith?.('/api/'))
      .flatMap(({ route }: any) =>
        Object.keys(route.methods).map((method) => ({
          method,
          path: route.path,
        })),
      )
      .filter((route: any) => !SKIPPED.test(route.path));
  });
  afterAll(() => server?.stop());

  const failing = async (
    methods: string[],
    tries: (url: string) => [string, object?][],
  ) => {
    const failed: string[] = [];
    for (const { method, path } of routes) {
      if (!methods.includes(method)) continue;
      const url = path.slice('/api'.length).replace(/:\w+/g, 'none');
      for (const [to, body] of tries(url)) {
        const { status } = await ana[method as 'get'](to, body);
        if (status >= 500) failed.push(`${method} ${to}`);
      }
    }
    return failed;
  };

  it('knows all routes', () => {
    expect(routes.length).toBeGreaterThan(150);
  });

  it('is refused in a question', async () => {
    const failed = await failing(['get'], (url) => [
      [url],
      [`${url}?${query('x')}`],
      [`${url}?${query('-1')}`],
      [`${url}?${query('x')}&${query('y')}`],
    ]);
    expect(failed).toEqual([]);
  });

  it('is refused in a change', async () => {
    const failed = await failing(['post', 'put', 'patch', 'delete'], (url) => [
      [url, {}],
      [url, []],
      [url, wrong],
    ]);
    expect(failed).toEqual([]);
  });

  it('is not repeated in the log', () => {
    expect(server.log.join('\n')).not.toContain(MARK);
  });
});
