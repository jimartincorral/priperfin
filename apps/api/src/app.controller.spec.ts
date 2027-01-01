import { Logger } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import request from 'supertest';
import { AppController } from './app.controller';
import { AppService } from './app.service';

describe('AppController', () => {
  let appController: AppController;

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [AppService],
    }).compile();

    appController = app.get<AppController>(AppController);
  });

  it('should be defined', () => {
    expect(appController).toBeDefined();
  });

  describe('health', () => {
    it('should return ok status', () => {
      const result = appController.getHealth() as { status: string };
      expect(result.status).toBe('ok');
    });
  });

  describe('files of the web app', () => {
    const folder = mkdtempSync(join(tmpdir(), 'priperfin-web-'));
    const before = process.env.STATIC_PATH;

    beforeAll(() => {
      mkdirSync(join(folder, 'assets'));
      writeFileSync(join(folder, 'assets/icons.woff2'), 'font');
      writeFileSync(join(folder, 'index.html'), '<head></head>');
      process.env.STATIC_PATH = folder;
    });
    afterAll(() => {
      if (before === undefined) delete process.env.STATIC_PATH;
      else process.env.STATIC_PATH = before;
      rmSync(folder, { recursive: true });
    });

    it('are served without writing who asks to the log', async () => {
      const written = jest.spyOn(Logger.prototype, 'log').mockImplementation();
      const module = await Test.createTestingModule({
        controllers: [AppController],
        providers: [AppService],
      }).compile();
      const app = module.createNestApplication();
      await app.init();
      const get = (path: string) =>
        request(app.getHttpServer()).get(path).set('Cookie', 'session=secret');

      await get('/assets/icons.woff2')
        .expect(200)
        .expect('Content-Type', 'font/woff2')
        .expect('Cache-Control', /max-age=31536000/);
      await get('/')
        .expect(200)
        .expect('Content-Type', /text\/html/);
      expect(JSON.stringify(written.mock.calls)).not.toContain('secret');
      await app.close();
      written.mockRestore();
    });
  });
});
