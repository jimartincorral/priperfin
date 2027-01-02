import { createReadStream, createWriteStream } from 'fs';
import { posix } from 'path';
import { pipeline } from 'stream/promises';
import { extract, pack } from 'tar-stream';

/** A backup is a tar archive with this one file in it. */
const EXPORT_FILE = 'export.json';

/** Makes the archive of a backup. */
export async function writeArchive(path: string, data: string): Promise<void> {
  const archive = pack();
  archive.entry({ name: EXPORT_FILE }, data);
  archive.finalize();
  await pipeline(archive, createWriteStream(path));
}

/**
 * What a backup holds, or null when it is some other archive. The file is
 * whatever was uploaded, so nothing of it is ever written to disk and
 * everything but the one file is passed over.
 */
export async function readArchive(path: string): Promise<string | null> {
  const archive = extract();
  let data: string | null = null;
  archive.on('entry', (header, content, next) => {
    const wanted =
      header.type === 'file' && posix.normalize(header.name) === EXPORT_FILE;
    const chunks: Buffer[] = [];
    content.on('data', (chunk: Buffer) => {
      if (wanted) chunks.push(chunk);
    });
    content.on('end', () => {
      if (wanted) data = Buffer.concat(chunks).toString('utf8');
      next();
    });
    content.on('error', next);
  });
  await pipeline(createReadStream(path), archive);
  return data;
}
