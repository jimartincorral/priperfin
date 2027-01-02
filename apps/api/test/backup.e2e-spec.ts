import * as path from 'path';
import { Client, Server, startServer } from './server';

const MONTH = '/transactions?filterMode=month&month=11&year=2026';
const fixture = (name: string) => path.join(__dirname, 'fixtures', name);

describe('backups', () => {
  let server: Server;
  let ana: Client;

  const names = async () =>
    ((await ana.get(MONTH).expect(200)).body as any[]).map(
      (t) => t.description,
    );
  const add = (description: string) =>
    ana
      .post('/transactions', {
        date: '2026-11-03T00:00:00.000Z',
        amount: -5,
        description,
      })
      .expect(201);
  const make = async (encryptionKey?: string) => {
    const { body } = await ana
      .post('/backup/create', { encryptionKey })
      .expect(201);
    const file = await ana
      .get(`/backup/download/${body.filename}`)
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      })
      .expect(200);
    return { name: body.filename as string, file: file.body as Buffer };
  };
  const restore = (file: Buffer | string, name: string, key?: string) => {
    const call = ana.post('/backup/restore').field('confirmOverwrite', 'true');
    if (key) call.field('decryptionKey', key);
    return call.attach('file', file, name);
  };

  beforeAll(async () => {
    server = await startServer();
    ana = await server.signIn('Ana');
    await add('PANADERÍA LÚA');
  });
  afterAll(() => server?.stop());

  it('puts everything back as it was', async () => {
    const { name, file } = await make();
    expect((await ana.get('/backup/list')).body).toEqual([name]);
    await add('LATER');
    expect(await names()).toHaveLength(2);
    await restore(file, name).expect(200);
    expect(await names()).toEqual(['PANADERÍA LÚA']);
  });

  it('needs the password it was made with', async () => {
    const { name, file } = await make('a password');
    expect(name).toMatch(/\.tar\.enc$/);
    expect(file.includes('PANADER')).toBe(false);
    await add('LATER');
    await restore(file, name, 'another').expect(400);
    await restore(file, name).expect(400);
    expect(await names()).toHaveLength(2);
    await restore(file, name, 'a password').expect(200);
    expect(await names()).toEqual(['PANADERÍA LÚA']);
  });

  it.each([
    ['backup-v1.53.0.tar', undefined],
    ['backup-v1.53.0.tar.enc', 'a password'],
  ])('reads one made before, %s', async (name, key) => {
    await restore(fixture(name), name, key).expect(200);
    const { body } = await ana.get(MONTH).expect(200);
    expect(body).toHaveLength(2);
    expect(body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          description: 'PANADERÍA LÚA 0042',
          notes: 'bread “and” cake',
          amount: '-25.5',
        }),
      ]),
    );
  });

  it('changes nothing for a file that is no backup', async () => {
    const before = await names();
    for (const file of ['a photo'.repeat(200), '', '\0'.repeat(1024)]) {
      await restore(Buffer.from(file), 'photo.tar').expect(400);
    }
    expect(await names()).toEqual(before);
  });
});
