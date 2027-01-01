import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

const read = (path: string) => readFileSync(resolve(__dirname, '../..', path), 'utf8');

// The screen shows nothing until its styles are there, so waiting for another
// server would keep it blank, for good without internet.
it('needs nothing from another server to show the app', () => {
  expect(read('index.html')).not.toMatch(/(src|href)="(https?:)?\/\//);
  expect(read('index.html')).toContain('href="/src/styles/fonts.css"');
  expect(read('src/styles/fonts.css')).not.toMatch(/url\(['"]?(https?:)?\/\//);
});
