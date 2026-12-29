import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PrismaService } from '../prisma/prisma.service';

/**
 * A real, empty database, for tests about which rows are in it after
 * something happened: a mock would only repeat the code.
 */
export async function testDatabase(name: string) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), `priperfin-${name}-`));
  const url = `file:${path.join(folder, 'test.db')}`;
  const before = process.env.DATABASE_URL;
  process.env.DATABASE_URL = url;
  execFileSync(
    process.execPath,
    [
      require.resolve('prisma/build/index.js'),
      'db',
      'push',
      '--schema=prisma/schema.prisma',
    ],
    {
      cwd: path.join(__dirname, '../..'),
      env: { ...process.env, DATABASE_URL: url },
      stdio: 'pipe',
    },
  );
  const prisma = new PrismaService();
  await prisma.$executeRawUnsafe('PRAGMA foreign_keys = ON;');
  return {
    prisma,
    close: async () => {
      await prisma.$disconnect();
      if (before === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = before;
      fs.rmSync(folder, { recursive: true, force: true });
    },
  };
}
