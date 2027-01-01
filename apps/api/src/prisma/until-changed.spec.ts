import { CallHandler, ExecutionContext } from '@nestjs/common';
import Database from 'better-sqlite3';
import { from, lastValueFrom } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { testDatabase } from '../test/test-database';
import { UntilChangedInterceptor } from './until-changed.interceptor';

/** What is kept may never outlive a change, whoever made it. */
describe('answers kept until the database changes', () => {
  let db: Awaited<ReturnType<typeof testDatabase>>;
  let file: string;
  const names = async () =>
    (await db.prisma.account.findMany({ orderBy: { name: 'asc' } })).map(
      (a) => a.name,
    );
  /** The names, and whether they had to be read for it. */
  const ask = async (key = 'names') => {
    let read = false;
    const answer = await db.prisma.untilChanged(key, () => {
      read = true;
      return names();
    });
    return { answer, read };
  };

  beforeAll(async () => {
    db = await testDatabase('until-changed');
    file = process.env.DATABASE_URL!.replace('file:', '');
    await db.prisma.profile.create({
      data: { id: 'p', name: 'Ana', pinHash: 'x' },
    });
    await db.prisma.account.create({
      data: { id: 'a', name: 'Bank', profileId: 'p' },
    });
  }, 60_000);
  afterAll(() => db.close());

  it('are worked out once', async () => {
    expect(await ask()).toEqual({ answer: ['Bank'], read: true });
    expect(await ask()).toEqual({ answer: ['Bank'], read: false });
    expect((await ask('another')).read).toBe(true);
  });

  it('are worked out once for those who ask at the same time', async () => {
    const work = jest.fn(names);
    await Promise.all(
      [1, 2, 3].map(() => db.prisma.untilChanged('together', work)),
    );
    expect(work).toHaveBeenCalledTimes(1);
  });

  it('are worked out again after a change', async () => {
    await ask();
    await db.prisma.account.update({
      where: { id: 'a' },
      data: { name: 'Bank 2' },
    });
    expect(await ask()).toEqual({ answer: ['Bank 2'], read: true });
    await db.prisma.account.create({
      data: { id: 'b', name: 'Card', profileId: 'p' },
    });
    expect((await ask()).answer).toEqual(['Bank 2', 'Card']);
    await db.prisma.account.delete({ where: { id: 'b' } });
    expect((await ask()).answer).toEqual(['Bank 2']);
  });

  it('do not keep what was rolled back', async () => {
    await ask();
    await expect(
      db.prisma.$transaction(async (tx) => {
        await tx.account.update({
          where: { id: 'a' },
          data: { name: 'Never' },
        });
        // Another request, while this one is not finished
        expect((await ask()).answer).toEqual(['Never']);
        throw new Error('no');
      }),
    ).rejects.toThrow('no');
    expect(await ask()).toEqual({ answer: ['Bank 2'], read: true });
  });

  it('are worked out again after a change during the work', async () => {
    await db.prisma.untilChanged('slow', async () => {
      const before = await names();
      await db.prisma.account.update({
        where: { id: 'a' },
        data: { name: 'Bank 3' },
      });
      return before;
    });
    expect((await ask('slow')).answer).toEqual(['Bank 3']);
  });

  it('notice what another program wrote', async () => {
    await ask();
    const other = new Database(file);
    other.exec(`UPDATE Account SET name = 'Elsewhere'`);
    other.close();
    expect(await ask()).toEqual({ answer: ['Elsewhere'], read: true });
  });

  it('do not keep a failure', async () => {
    await expect(
      db.prisma.untilChanged('fails', () => Promise.reject(new Error('no'))),
    ).rejects.toThrow('no');
    expect((await ask('fails')).answer).toEqual(['Elsewhere']);
  });

  it('are not lost because someone uses the app', async () => {
    await db.prisma.session.create({
      data: {
        profileId: 'p',
        token: 't',
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    await ask();
    const auth = new AuthService(db.prisma);
    expect((await auth.validateSession('t'))?.name).toBe('Ana');
    expect((await ask()).read).toBe(false);
  });

  describe('of a route', () => {
    const interceptor = () => new UntilChangedInterceptor(db.prisma);
    const call = (request: object, handle: () => Promise<unknown>) =>
      lastValueFrom(
        interceptor().intercept(
          {
            switchToHttp: () => ({ getRequest: () => request }),
          } as unknown as ExecutionContext,
          { handle: () => from(handle()) } as CallHandler,
        ),
      );
    const get = (id: string, originalUrl = '/api/loans') => ({
      method: 'GET',
      originalUrl,
      profile: { id },
    });

    it('are kept per profile and address', async () => {
      const handle = jest.fn(() => Promise.resolve([]));
      await call(get('p'), handle);
      await call(get('p'), handle);
      expect(handle).toHaveBeenCalledTimes(1);
      await call(get('q'), handle);
      await call(get('p', '/api/loans?x=1'), handle);
      expect(handle).toHaveBeenCalledTimes(3);
    });

    it('are never kept for what changes something, or without a profile', async () => {
      const handle = jest.fn(() => Promise.resolve([]));
      const post = { ...get('p', '/api/post'), method: 'POST' };
      await call(post, handle);
      await call(post, handle);
      const nobody = { ...get('p', '/api/nobody'), profile: undefined };
      await call(nobody, handle);
      await call(nobody, handle);
      expect(handle).toHaveBeenCalledTimes(4);
    });
  });
});
