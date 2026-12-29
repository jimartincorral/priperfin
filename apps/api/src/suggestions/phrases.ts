import { payeeOf } from './history';

/**
 * The start of a description as the bank writes it, from the first word that
 * names the payee: one to three words in a row, as a rule can look for them.
 */
export function phrasesOf(description: string, filler: Set<string>): string[] {
  const words = description
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  const changes = (w: string) => (w.match(/\d/g) ?? []).length >= 2;
  const start = words.findIndex(
    (w) => w.length > 2 && !/^\d+$/.test(w) && !changes(w) && !isFiller(w),
  );
  function isFiller(word: string) {
    return filler.has(payeeOf(word));
  }
  if (start < 0) return [];
  const phrases: string[] = [];
  for (let n = 1; n <= 3 && start + n <= words.length; n++) {
    if (changes(words[start + n - 1])) break;
    phrases.push(words.slice(start, start + n).join(' '));
  }
  return phrases.filter((p) => p.length > 3);
}
