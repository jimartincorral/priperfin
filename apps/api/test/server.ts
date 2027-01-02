import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { LoggerService } from '@nestjs/common';
import request from 'supertest';

/** Keeps what would be in the log, for a test to look at. */
class KeptLog implements LoggerService {
  readonly lines: string[] = [];
  private readonly keep = (...said: unknown[]) => {
    this.lines.push(said.map((s) => (s as any)?.stack ?? String(s)).join(' '));
  };
  log = this.keep;
  error = this.keep;
  warn = this.keep;
  debug = this.keep;
  info = this.keep;
}

export interface Server {
  app: NestExpressApplication;
  log: string[];
  /** Without a session, for what needs none. */
  http: () => ReturnType<typeof request>;
  /** Makes a profile and signs in; its requests go to what is under /api. */
  signIn: (name: string) => Promise<Client>;
  stop: () => Promise<void>;
}

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
export type Client = Record<
  Method,
  (url: string, body?: object) => request.Test
> & { token: string };

/** The whole server as it runs, on an empty database and folders of its own. */
export async function startServer(): Promise<Server> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'priperfin-e2e-'));
  const web = path.join(dir, 'web');
  fs.mkdirSync(path.join(web, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(web, 'index.html'), '<head></head>PriPerFin');
  fs.writeFileSync(path.join(web, 'assets', 'app.js'), 'run()');
  Object.assign(process.env, {
    DATABASE_URL: `file:${path.join(dir, 'test.db')}`,
    BACKUP_DIR: path.join(dir, 'backups'),
    STATIC_PATH: web,
    NODE_ENV: 'production',
  });
  delete process.env.BACKUP_ENCRYPTION_KEY;

  // As run.sh and the desktop app do at every start
  execFileSync(
    process.execPath,
    [
      require.resolve('prisma/build/index.js'),
      'db',
      'push',
      '--schema=prisma/schema.prisma',
    ],
    {
      cwd: path.join(__dirname, '..'),
      stdio: 'pipe',
      // Jest's own copy, which a child process does not get by itself
      env: process.env,
    },
  );

  // Only now: loading it reads the environment
  const { NestFactory } = await import('@nestjs/core');
  const { AppModule } = await import('../src/app.module');
  const { configureApp } = await import('../src/configure-app');
  const kept = new KeptLog();
  // Whatever goes past the logger ends up in the same place
  Object.assign(console, kept, { lines: undefined });
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: kept,
    abortOnError: false,
  });
  configureApp(app);
  await app.listen(0, '127.0.0.1');
  const http = () => request(app.getHttpServer());

  let first = true;
  return {
    app,
    log: kept.lines,
    http,
    signIn: async (name) => {
      const made = { name, pin: '2580' };
      if (first) await http().post('/api/auth/setup').send(made).expect(201);
      else {
        const { AuthService } = await import('../src/auth/auth.service');
        await app.get(AuthService, { strict: false }).createProfile(made);
      }
      first = false;
      const { body } = await http()
        .post('/api/auth/login')
        .send(made)
        .expect(201);
      const send = (method: Method) => (url: string, sent?: object) => {
        const call = http()
          [method](`/api${url}`)
          .set('x-session-token', body.token);
        return sent ? call.send(sent) : call;
      };
      return {
        token: body.token,
        get: send('get'),
        post: send('post'),
        put: send('put'),
        patch: send('patch'),
        delete: send('delete'),
      };
    },
    stop: async () => {
      await app.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}
