import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { execFileSync } from 'child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import http from 'http';
import { tmpdir } from 'os';
import { join } from 'path';
import request from 'supertest';
import { PrismaService } from '../prisma/prisma.service';
import { AllExceptionsFilter } from '../all-exceptions.filter';

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const ANDROID =
  'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36';
const PIN = '4821';

/**
 * The whole server with a database of its own. A small script stands in for
 * the connection helper: it says the address is ready and gives the phone
 * entrance itself as that address.
 */
describe('Use on your phone', () => {
  const dir = mkdtempSync(join(tmpdir(), 'phone-access-'));
  const before = { ...process.env };
  let app: INestApplication;
  let prisma: PrismaService;
  let session: string;
  /** Where phones come in; everything else goes to app.getHttpServer(). */
  let outside: string;

  const home = () => request(app.getHttpServer());
  const phone = () => request(outside);
  const asAna = (r: request.Test) => r.set('X-Session-Token', session);

  beforeAll(async () => {
    const helper = join(dir, 'helper');
    writeFileSync(
      helper,
      `#!/usr/bin/env node
const target = process.argv[process.argv.indexOf('-target') + 1];
console.log(JSON.stringify({ state: 'ready', address: 'http://' + target }));
process.stdin.resume();
process.stdin.on('end', () => process.exit(0));`,
    );
    chmodSync(helper, 0o755);
    const client = join(dir, 'client');
    mkdirSync(join(client, 'icons'), { recursive: true });
    writeFileSync(
      join(client, 'index.html'),
      '<html><head></head><body>the app</body></html>',
    );
    for (const icon of ['icon-192.png', 'private.png']) {
      writeFileSync(join(client, 'icons', icon), 'png');
    }

    Object.assign(process.env, {
      DATABASE_URL: `file:${join(dir, 'test.db')}`,
      BACKUP_DIR: join(dir, 'backups'),
      STATIC_PATH: client,
      PRIPERFIN_PHONE_LINK_PATH: helper,
      PRIPERFIN_PHONE_LINK_DIR: join(dir, 'link'),
      PRIPERFIN_LOCAL_ADMIN_SECRET: 'local-secret',
    });
    delete process.env.BACKUP_ENCRYPTION_KEY;
    execFileSync('npx', ['prisma', 'db', 'push'], {
      cwd: join(__dirname, '../..'),
      stdio: 'pipe',
      // Jest's process.env is a copy that child processes don't get by themselves.
      env: { ...process.env },
    });

    Logger.overrideLogger(false);
    // Loaded here because some services read the environment as they load.
    const { AppModule } = await import('../app.module');
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);

    await home()
      .post('/api/auth/setup')
      .send({ name: 'Ana', pin: PIN })
      .expect(201);
    const login = await home()
      .post('/api/auth/login')
      .send({ name: 'Ana', pin: PIN })
      .expect(201);
    session = login.body.token ?? login.body.sessionToken;
    expect(session).toBeTruthy();
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    process.env = before;
    rmSync(dir, { recursive: true, force: true });
  });

  async function status() {
    return (await asAna(home().get('/api/phone-access')).expect(200)).body;
  }

  async function turnOn() {
    await asAna(home().post('/api/phone-access/start')).expect(201);
    for (let i = 0; i < 200; i++) {
      const now = await status();
      if (now.state === 'ready') {
        outside = now.address;
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error('The phone entrance never opened');
  }

  async function newCode() {
    const { body } = await asAna(home().post('/api/phone-access/codes')).expect(
      201,
    );
    return { ...body, code: body.url.split('#')[1] as string };
  }

  /** The cookie a phone gets, as it sends it back. */
  const cookieOf = (res: request.Response) =>
    (res.headers['set-cookie'] as unknown as string[])[0].split(';')[0];

  async function connect(agent = ANDROID) {
    const { code } = await newCode();
    const res = await phone()
      .post('/phone/pair')
      .set('User-Agent', agent)
      .send({ code })
      .expect(200);
    return cookieOf(res);
  }

  it('is off until someone turns it on', async () => {
    expect(await status()).toEqual({
      available: true,
      fromPhone: false,
      state: 'off',
      codeWaiting: false,
      phones: [],
    });
    await asAna(home().post('/api/phone-access/codes')).expect(409);
    await home().post('/api/phone-access/start').expect(401);
  });

  describe('once on', () => {
    beforeAll(turnOn);

    beforeEach(async () => {
      await prisma.phoneDevice.deleteMany();
    });

    /** Every route the server has, straight from Express. */
    function routes(): { method: string; path: string }[] {
      const { stack } = app.getHttpAdapter().getInstance().router;
      return stack
        .filter((layer: any) => layer.route)
        .flatMap((layer: any) =>
          Object.keys(layer.route.methods).map((method) => ({
            method,
            path: String(layer.route.path)
              .replace(/:\w+/g, 'x')
              .replace(/\{?\*\w*\}?/g, 'x'),
          })),
        );
    }

    it('answers a stranger on no route at all', async () => {
      const all = routes();
      expect(all.length).toBeGreaterThan(100);
      for (const { method, path } of all) {
        if (path === '/manifest.webmanifest') continue;
        const res = await (phone() as any)
          [method](path)
          .set('X-Session-Token', session);
        expect([path, res.status]).toEqual([path, 403]);
        expect(res.headers['x-priperfin-phone']).toBe('not-connected');
        expect(res.body).toEqual({
          message: 'This phone is not connected to PriPerFin',
        });
      }
    });

    it('shows a stranger how to connect, and nothing of the app', async () => {
      for (const path of ['/', '/reports', '/phone/connect', '/phone/start']) {
        const { text, headers } = await phone()
          .get(path)
          .set('Accept', 'text/html');
        expect(text).toContain('Connect this phone');
        expect(text).not.toContain('the app<');
        expect(headers['content-security-policy']).toContain(
          "default-src 'none'",
        );
        expect(headers['set-cookie']).toBeUndefined();
      }
      const spanish = await phone()
        .get('/')
        .set('Accept', 'text/html')
        .set('Accept-Language', 'es-ES,es;q=0.9,en;q=0.8');
      expect(spanish.text).toContain('Conecta este móvil');
    });

    it('gives anyone the icon and the manifest, and no other file', async () => {
      await phone().get('/icons/icon-192.png').expect(200);
      await phone().get('/icons/private.png').expect(403);
      const { body } = await phone().get('/manifest.webmanifest').expect(200);
      expect(body).toMatchObject({ start_url: '/', display: 'standalone' });
    });

    it('does not let "../" smuggle another address past the public files', async () => {
      const { port } = new URL(outside);
      const answer = await new Promise<{ status?: number; text: string }>(
        (resolve, reject) => {
          http
            .get(
              {
                port,
                host: '127.0.0.1',
                path: '/api/auth/profiles/../../../icons/icon-192.png',
              },
              (res) => {
                let text = '';
                res.on('data', (chunk) => (text += chunk));
                res.on('end', () => resolve({ status: res.statusCode, text }));
              },
            )
            .on('error', reject);
        },
      );
      expect(answer).toEqual({ status: 200, text: 'png' });
    });

    it('connects a phone with the QR code, once', async () => {
      const { url, code, shortCode } = await newCode();
      expect(url).toBe(`${outside}/phone/connect#${code}`);
      expect((await status()).codeWaiting).toBe(true);

      const res = await phone()
        .post('/phone/pair')
        .set('User-Agent', ANDROID)
        .send({ code })
        .expect(200);
      expect(res.body).toEqual({ next: '/phone/install' });
      const [cookie] = res.headers['set-cookie'] as unknown as string[];
      expect(cookie).toMatch(
        /^__Host-priperfin-phone=[\w-]{43}; Path=\/; Max-Age=34560000; Secure; HttpOnly; SameSite=Lax$/,
      );

      await phone().post('/phone/pair').send({ code }).expect(403);
      await phone().post('/phone/pair').send({ short: shortCode }).expect(403);

      const { phones, codeWaiting } = await status();
      expect(codeWaiting).toBe(false);
      expect(phones).toHaveLength(1);
      expect(phones[0].name).toBe('Android');
      // Neither the key nor anything it can be found by.
      expect(Object.keys(phones[0]).sort()).toEqual([
        'createdAt',
        'id',
        'lastUsedAt',
        'name',
      ]);
    });

    it('opens the app on a connected phone, with only the PIN left', async () => {
      const cookie = await connect();
      const page = await phone()
        .get('/')
        .set('Cookie', cookie)
        .set('Accept', 'text/html')
        .expect(200);
      expect(page.text).toContain('the app');
      expect(page.text).toContain('rel="manifest"');
      expect(cookieOf(page)).toBe(cookie); // renewed

      await phone().get('/api/categories').set('Cookie', cookie).expect(401);
      const who = await phone()
        .get('/api/auth/ha-user')
        .set('Cookie', cookie)
        .expect(200);
      expect(who.body).toMatchObject({ user: null, mappedProfileName: 'Ana' });
      const login = await phone()
        .post('/api/auth/login')
        .set('Cookie', cookie)
        .send({ name: 'Ana', pin: PIN })
        .expect(201);
      expect(login.body.token ?? login.body.sessionToken).toBeTruthy();

      // At home there is nothing to install.
      const normal = await home().get('/').set('Accept', 'text/html');
      expect(normal.text).toContain('the app');
      expect(normal.text).not.toContain('manifest');
    });

    it('connects a phone with the short code', async () => {
      const { shortCode } = await newCode();
      await phone()
        .post('/phone/pair')
        .send({ short: shortCode.toLowerCase() })
        .expect(200);
    });

    it('keeps one place on the list for a phone that connects again', async () => {
      const cookie = await connect();
      const { code } = await newCode();
      const again = await phone()
        .post('/phone/pair')
        .set('Cookie', cookie)
        .send({ code })
        .expect(200);
      expect((await status()).phones).toHaveLength(1);
      await phone().get('/api/auth/status').set('Cookie', cookie).expect(403);
      await phone()
        .get('/api/auth/status')
        .set('Cookie', cookieOf(again))
        .expect(200);
    });

    it('moves an iPhone from Safari to its installed app', async () => {
      const safari = await connect(IPHONE);
      const install = await phone()
        .get('/phone/install')
        .set('Cookie', safari)
        .set('User-Agent', IPHONE)
        .expect(302);
      const page = await phone()
        .get(install.headers.location)
        .set('Cookie', safari)
        .set('User-Agent', IPHONE)
        .expect(200);
      const manifest = /rel="manifest" href="([^"]+)"/.exec(page.text)![1];
      // iOS fetches it without cookies.
      const { body } = await phone().get(manifest).expect(200);
      expect(body.start_url).toMatch(/^\/phone\/start\?c=[\w-]{43}$/);
      const code = body.start_url.split('=')[1];

      const start = await phone().get(body.start_url).expect(200);
      expect(start.text).toContain('Connect this phone');
      const opened = await phone()
        .post('/phone/pair')
        .send({ install: code })
        .expect(200);
      expect(opened.body).toEqual({ next: '/' });
      const installed = cookieOf(opened);

      await phone()
        .get(body.start_url)
        .set('Cookie', installed)
        .expect(302)
        .expect('Location', '/');
      await phone().get('/api/auth/status').set('Cookie', safari).expect(403);
      await phone()
        .get('/api/auth/status')
        .set('Cookie', installed)
        .expect(200);
      await phone().post('/phone/pair').send({ install: code }).expect(403);
      const { phones } = await status();
      expect(phones.map((p: any) => p.name)).toEqual(['iPhone']);
    });

    it('never puts anything but a code of ours in the manifest', async () => {
      const { body } = await phone()
        .get('/phone/manifest.webmanifest')
        .query({ i: '"><script>' })
        .expect(200);
      expect(body.start_url).toBe('/');
    });

    it('keeps a phone away from what belongs to the computer', async () => {
      const cookie = await connect();
      const closed: [string, string][] = [
        ['post', '/api/auth/setup'],
        ['post', '/API/Auth/Setup/'],
        ['post', '/api/auth/reset-pin'],
        ['post', '/api/auth/local-admin/reset-pin'],
        ['post', '/api/phone-access/start'],
        ['post', '/api/phone-access/stop'],
        ['post', '/api/phone-access/codes'],
        ['delete', '/api/phone-access/phones/x'],
      ];
      for (const [method, path] of closed) {
        const res = await (phone() as any)
          [method](path)
          .set('Cookie', cookie)
          .set('X-Session-Token', session)
          .set('X-PriPerFin-Local-Admin', 'local-secret')
          .send({ name: 'Ana', pin: PIN, newPin: PIN });
        expect([path, res.status]).toEqual([path, 403]);
        expect(res.body.error.message).toContain('from a connected phone');
      }
      const { body } = await phone()
        .get('/api/phone-access')
        .set('Cookie', cookie)
        .set('X-Session-Token', session)
        .expect(200);
      expect(body).toEqual({ available: false, fromPhone: true });
    });

    it('does not believe a phone that claims to be Home Assistant', async () => {
      const cookie = await connect();
      const claims = {
        'X-Ingress-Path': '/evil',
        'X-Remote-User-Id': 'someone',
        'X-Forwarded-For': '172.30.32.2',
      };
      const page = await phone()
        .get('/')
        .set('Cookie', cookie)
        .set('Accept', 'text/html')
        .set(claims);
      expect(page.text).toContain('the app');
      expect(page.text).not.toContain('evil');
      const { body } = await phone()
        .get('/api/auth/ha-user')
        .set('Cookie', cookie)
        .set(claims);
      expect(body.user).toBeNull();
    });

    it('refuses what another site sends in the name of the phone', async () => {
      const cookie = await connect();
      for (const origin of ['https://evil.example', 'null']) {
        await phone()
          .post('/api/auth/login')
          .set('Cookie', cookie)
          .set('Origin', origin)
          .send({ name: 'Ana', pin: PIN })
          .expect(403);
      }
      const own = await phone()
        .get('/api/auth/status')
        .set('Cookie', cookie)
        .set('Origin', outside)
        .expect(200);
      expect(own.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('turns down what is not a code', async () => {
      const pair = () => phone().post('/phone/pair');
      await pair().type('text').send('{"code":"x"}').expect(400);
      await pair().type('json').send('[').expect(400);
      await pair().type('json').send('null').expect(400);
      await pair()
        .send({ code: 'x'.repeat(2000) })
        .expect(400);
      await pair()
        .send({ code: { $ne: 1 } })
        .expect(403);
      await pair().send({ install: '' }).expect(403);
    });

    it('cuts a removed phone off at once', async () => {
      const cookie = await connect();
      const [{ id }] = (await status()).phones;
      const { body } = await asAna(
        home().delete(`/api/phone-access/phones/${id}`),
      ).expect(200);
      expect(body.phones).toEqual([]);
      await phone().get('/api/auth/status').set('Cookie', cookie).expect(403);
      await asAna(home().delete(`/api/phone-access/phones/${id}`)).expect(404);
    });

    it('forgets the phones of a profile that is deleted', async () => {
      const luis = await prisma.profile.create({
        data: { name: 'Luis', pinHash: 'x' },
      });
      const cookie = await connect();
      await prisma.phoneDevice.updateMany({ data: { profileId: luis.id } });
      // Someone else's phone is neither shown nor removable.
      expect((await status()).phones).toEqual([]);
      const { id } = await prisma.phoneDevice.findFirstOrThrow();
      await asAna(home().delete(`/api/phone-access/phones/${id}`)).expect(404);
      await phone().get('/api/auth/status').set('Cookie', cookie).expect(200);

      await prisma.profile.delete({ where: { id: luis.id } });
      await phone().get('/api/auth/status').set('Cookie', cookie).expect(403);
    });

    it('closes the address when turned off, and knows the phones afterwards', async () => {
      const cookie = await connect();
      const old = outside;
      const { body } = await asAna(
        home().post('/api/phone-access/stop'),
      ).expect(201);
      expect(body.state).toBe('off');
      expect(body.address).toBeUndefined();
      expect(body.phones).toHaveLength(1);
      await expect(fetch(old)).rejects.toThrow();

      await turnOn();
      await phone().get('/api/auth/status').set('Cookie', cookie).expect(200);
    });
  });
});
