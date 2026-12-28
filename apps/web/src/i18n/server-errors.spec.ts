import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { i18n } from './i18n';
import { translateServerError } from './server-errors';

// Tests run from apps/web
const API = resolve('../api/src');

/** Every message the API's source can put in an exception or a validator. */
function apiMessages(): Map<string, string> {
  const found = new Map<string, string>();
  const literals = /'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`|"((?:[^"\\\n]|\\.)*)"/g;
  const add = (code: string, file: string) => {
    for (const m of code.matchAll(literals)) {
      const text = (m[1] ?? m[2] ?? m[3]).replace(/\\(.)/g, '$1').replace(/\$\{[^}]*\}/g, 'X1');
      if (text) found.set(text, file);
    }
  };
  for (const name of readdirSync(API, { recursive: true }) as string[]) {
    if (!name.endsWith('.ts') || name.endsWith('.spec.ts') || /^(generated|test)\//.test(name)) continue;
    const code = readFileSync(join(API, name), 'utf8');
    for (const m of code.matchAll(/new \w+Exception\(/g)) {
      const start = m.index + m[0].length;
      let end = start;
      for (let depth = 1; depth > 0; end++) depth += code[end] === '(' ? 1 : code[end] === ')' ? -1 : 0;
      add(code.slice(start, end - 1), name);
    }
    // A message kept in a constant because more than one place throws it
    for (const [, constant] of code.matchAll(/new \w+Exception\((\w+)\)/g)) {
      const value = code.match(new RegExp(`const ${constant} =\\s*((['"\`]).*?\\2);`))?.[1];
      if (value) add(value, name);
    }
    if (/dtos?[./]/.test(name)) {
      for (const m of code.matchAll(/message:\s*(['"`].*['"`])/g)) add(m[1], name);
    }
  }
  return found;
}

describe('translateServerError', () => {
  beforeEach(() => i18n.setLocale('es'));
  afterEach(() => i18n.setLocale('en'));

  it('knows every message the API can send', () => {
    const messages = apiMessages();
    expect(messages.size).toBeGreaterThan(80);
    const untranslated = [...messages].filter(([text]) => translateServerError(text) === text);
    expect(untranslated).toEqual([]);
  });

  it('keeps the parts that vary', () => {
    expect(translateServerError('This bank account is already linked to "Casa (común)"'))
      .toBe('Esta cuenta del banco ya está vinculada a "Casa (común)"');
    expect(translateServerError('Splits sum (-50) does not match parent amount (-120)'))
      .toBe('Las divisiones suman -50 y la transacción es de -120');
  });

  it('names the field when the validator refuses one', () => {
    expect(translateServerError('amount must be a number conforming to the specified constraints'))
      .toBe('El dato «importe» no es válido');
    expect(translateServerError('splits.0.categoryId must be a UUID')).toBe('El dato «categoría» no es válido');
    expect(translateServerError('property foo should not exist')).toBe('El dato «foo» no es válido');
  });

  it('leaves what it does not know, such as the words of the bank, as it was sent', () => {
    expect(translateServerError('ASPSP_ERROR: try later')).toBe('ASPSP_ERROR: try later');
    expect(translateServerError('constructor')).toBe('constructor');
  });

  it('changes nothing in English', () => {
    i18n.setLocale('en');
    expect(translateServerError('Account not found')).toBe('Account not found');
  });
});
