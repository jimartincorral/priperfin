import { Client, Server, startServer } from './server';

describe('who gets in', () => {
  let server: Server;
  let ana: Client;
  let jose: Client;

  beforeAll(async () => {
    server = await startServer();
    ana = await server.signIn('Ana');
    jose = await server.signIn('José');
  });
  afterAll(() => server?.stop());

  it('says that it is up', async () => {
    const { body } = await server.http().get('/health').expect(200);
    expect(body).toEqual({ status: 'ok' });
  });

  it('serves the app, below the address Home Assistant gives it', async () => {
    const page = await server
      .http()
      .get('/reports')
      .set('x-ingress-path', '/api/hassio_ingress/abc')
      .expect(200);
    expect(page.text).toContain('<base href="/api/hassio_ingress/abc/">');
    const script = await server.http().get('/assets/app.js').expect(200);
    expect(script.headers['content-type']).toMatch(/javascript/);
    await server.http().get('/assets/none.js').expect(404);
    await server.http().get('/api/none').expect(404);
  });

  it('takes the right PIN only', async () => {
    const login = (body: object) =>
      server.http().post('/api/auth/login').send(body);
    await login({ name: 'José', pin: '2581' }).expect(401);
    await login({ name: 5 }).expect(400);
    const { body } = await login({ name: 'José', pin: '2580' }).expect(201);
    expect(body.profile.name).toBe('José');
  });

  it('asks for a session everywhere else', async () => {
    await server.http().get('/api/accounts').expect(401);
    await server
      .http()
      .get('/api/accounts')
      .set('x-session-token', 'made-up')
      .expect(401);
  });

  it("keeps one profile out of another one's money", async () => {
    const { body: account } = await ana
      .post('/accounts', { name: 'Hers', initialBalance: 10, type: 'DEBIT' })
      .expect(201);
    expect((await ana.get('/accounts').expect(200)).body).toHaveLength(1);
    expect((await jose.get('/accounts').expect(200)).body).toEqual([]);
    await jose
      .post('/monthly-balances', {
        month: '2026-12',
        balance: 1,
        accountId: account.id,
      })
      .expect(404);
  });

  it('lets a token read the summary for Home Assistant and nothing else', async () => {
    const { body } = await ana
      .post('/auth/api-tokens', { name: 'HA' })
      .expect(201);
    const read = (url: string) =>
      server
        .http()
        .get(`/api${url}`)
        .set('authorization', `Bearer ${body.token}`);
    expect((await read('/ha/summary').expect(200)).body).toBeTruthy();
    await read('/transactions').expect(401);
  });

  it('forgets the session when signing out', async () => {
    await jose.post('/auth/logout').expect(201);
    await jose.get('/accounts').expect(401);
  });
});
