import { promises as fs, createWriteStream } from 'fs';
import * as os from 'os';
import * as path from 'path';
import { pipeline } from 'stream/promises';
import { Headers, pack } from 'tar-stream';
import { readArchive, writeArchive } from './archive';

describe('the archive of a backup', () => {
  let dir: string;
  const at = (name: string) => path.join(dir, name);

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'archive-'));
  });
  afterEach(() => fs.rm(dir, { recursive: true, force: true }));

  const archiveOf = async (...entries: [Partial<Headers>, string?][]) => {
    const archive = pack();
    for (const [header, text] of entries) {
      archive.entry(header as Headers, text ?? '');
    }
    archive.finalize();
    await pipeline(archive, createWriteStream(at('some.tar')));
    return at('some.tar');
  };

  it('gives back what went in, however long and in any script', async () => {
    const data = JSON.stringify({
      note: 'pão, 東京 “€” ',
      more: 'ñ'.repeat(3e5),
    });
    await writeArchive(at('backup.tar'), data);
    expect(await readArchive(at('backup.tar'))).toBe(data);
  });

  it('reads the ones made by v1.53.0', async () => {
    const old = path.join(__dirname, '../../test/fixtures/backup-v1.53.0.tar');
    const data = JSON.parse((await readArchive(old))!);
    expect(data).toMatchObject({ version: 2 });
    expect(data.transactions).toHaveLength(2);
  });

  it('reads one that was packed again by hand', async () => {
    const file = await archiveOf(
      [{ name: './', type: 'directory' }],
      [{ name: './export.json' }, '{"version":2}'],
      [{ name: './._export.json' }, 'from a Mac'],
    );
    expect(await readArchive(file)).toBe('{"version":2}');
  });

  it('writes nothing of what is in it, wherever that says it goes', async () => {
    const file = await archiveOf(
      [{ name: '../outside.txt' }, 'x'],
      [{ name: at('absolute.txt') }, 'x'],
      [{ name: 'link', type: 'symlink', linkname: '/etc/passwd' }],
      [{ name: 'export.json', type: 'symlink', linkname: '/etc/passwd' }],
      [{ name: 'deep/export.json' }, '{}'],
    );
    expect(await readArchive(file)).toBeNull();
    expect(await fs.readdir(dir)).toEqual(['some.tar']);
  });

  it('refuses what is no archive, and one that stops halfway', async () => {
    await fs.writeFile(at('photo.jpg'), 'not an archive '.repeat(100));
    await expect(readArchive(at('photo.jpg'))).rejects.toThrow();

    await writeArchive(at('backup.tar'), 'x'.repeat(5000));
    await fs.truncate(at('backup.tar'), 2000);
    await expect(readArchive(at('backup.tar'))).rejects.toThrow();
  });
});
