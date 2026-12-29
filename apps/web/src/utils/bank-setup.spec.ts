import { describe, expect, it } from 'vitest';
import { appIdFromKeyFile, codeFromCallback, returnsByItself, suggestedRedirectUrl } from './bank-setup';

const INGRESS = 'https://ha.example/api/hassio_ingress/abc/';

describe('the address the bank sends people back to', () => {
  it('is the Settings page when PriPerFin is opened over HTTPS', () => {
    expect(suggestedRedirectUrl('https://ha.example', INGRESS)).toBe(`${INGRESS}settings`);
    expect(suggestedRedirectUrl('https://money.example', 'https://money.example/')).toBe('https://money.example/settings');
    expect(returnsByItself(`${INGRESS}settings/`, 'https://ha.example', INGRESS)).toBe(true);
  });

  it('is one that stays on the computer otherwise, to copy from the address bar', () => {
    const url = suggestedRedirectUrl('http://127.0.0.1:4310', 'http://127.0.0.1:4310/');
    expect(url).toBe('https://localhost/priperfin');
    expect(returnsByItself(url, 'http://127.0.0.1:4310', 'http://127.0.0.1:4310/')).toBe(false);
  });
});

describe('codeFromCallback', () => {
  it.each([
    ['https://localhost/priperfin?state=1&code=ab%2Fc&x=1', 'ab/c'],
    ['  https://x.example/?code=abc#top ', 'abc'],
    ['5f1c-abc', '5f1c-abc'],
    ['https://x.example/?code=%zz', '%zz'],
  ])('reads %s', (pasted, code) => expect(codeFromCallback(pasted)).toBe(code));

  it.each(['', '   ', 'https://localhost/priperfin?error=access_denied&state=1', 'I copied nothing'])(
    'finds none in "%s"', (pasted) => expect(codeFromCallback(pasted)).toBeNull());
});

describe('appIdFromKeyFile', () => {
  const id = '12345678-abcd-1234-abcd-1234567890ab';
  it('reads the ID Enable Banking names the file after', () => {
    expect(appIdFromKeyFile(`${id}.pem`)).toBe(id);
    expect(appIdFromKeyFile(`${id.toUpperCase()} (1).pem`)).toBe(id);
    expect(appIdFromKeyFile('private.pem')).toBeNull();
  });
});
