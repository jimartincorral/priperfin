import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { LinkStatus, PhoneLink } from './phone-link';

describe('PhoneLink', () => {
  let dir: string;
  let link: PhoneLink | null = null;
  let seen: LinkStatus[];

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'phone-link-'));
    seen = [];
  });

  afterEach(async () => {
    await link?.stop();
    link = null;
    delete process.env.BACKUP_ENCRYPTION_KEY;
    rmSync(dir, { recursive: true, force: true });
  });

  /** Runs `script` in the helper's place. */
  function start(script: string) {
    const path = join(dir, 'helper');
    writeFileSync(path, `#!/usr/bin/env node\n${script}`);
    chmodSync(path, 0o755);
    link = new PhoneLink(path, ['-x'], (s) => seen.push(s), undefined, 20);
    link.start();
  }

  async function until(condition: () => boolean) {
    for (let i = 0; i < 400 && !condition(); i++) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    expect(condition()).toBe(true);
  }

  const say = (status: object) =>
    `console.log(${JSON.stringify(JSON.stringify(status))});`;
  const STAY = `process.stdin.resume(); process.stdin.on('end', () => process.exit(0));`;

  it('passes on what the helper reports, and only that', async () => {
    start(
      `console.log('not for you'); ${say({ state: 'sign-in', url: 'https://x' })} ${STAY}`,
    );
    await until(() => seen.length === 2);
    expect(seen).toEqual([
      { state: 'starting' },
      { state: 'sign-in', url: 'https://x' },
    ]);
  });

  it('stops the helper by closing its input, and reports nothing after', async () => {
    start(`${say({ state: 'ready' })} ${STAY}`);
    await until(() => seen.length === 2);
    await link!.stop();
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(seen.map((s) => s.state)).toEqual(['starting', 'ready']);
  });

  it('starts it again when it stops by itself, saying why', async () => {
    start(`${say({ state: 'error', message: 'no network' })}`);
    await until(() => seen.filter((s) => s.state === 'error').length >= 4);
    expect(seen[2]).toEqual({ state: 'error', message: 'no network' });
  });

  it('reports a helper that cannot run at all', async () => {
    link = new PhoneLink(join(dir, 'missing'), [], (s) => seen.push(s));
    link.start();
    await until(() => seen.length === 2);
    expect(seen[1].state).toBe('error');
    expect(seen[1].message).toContain('ENOENT');
  });

  it('keeps our secrets out of its environment', async () => {
    process.env.BACKUP_ENCRYPTION_KEY = 'secret';
    start(
      `console.log(JSON.stringify({ state: 'error', message: Object.keys(process.env).join() })); ${STAY}`,
    );
    await until(() => seen.length === 2);
    expect(seen[1].message).toContain('PATH');
    expect(seen[1].message).not.toContain('BACKUP_ENCRYPTION_KEY');
    expect(seen[1].message).not.toContain('DATABASE_URL');
  });
});
