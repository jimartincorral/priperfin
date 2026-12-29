/**
 * The Setting table is one flat key-value store for the whole installation.
 * This file is the only place that says which keys a signed-in profile may
 * read or write through the generic settings endpoints and backups, and which
 * of them hold a value of its own per profile. Any other key (PIN resets, bank
 * credentials, Home Assistant bookkeeping…) belongs to the service that owns
 * it and is never reachable by name.
 */

/** Settings every profile shares. */
const SHARED_KEYS = new Set(['currency']);

const MONTH = '\\d{4}-(?:0[1-9]|1[0-2])';

/** Figures about all of a profile's accounts together. */
const PER_PROFILE_KEYS = [
  /^goals_total_savings$/,
  new RegExp(`^starting_balance_all_${MONTH}$`),
  /^balance_verified_account_all$/,
  /^balance_verified_all_\d{4}_\d{1,2}$/,
  /^tidy_names$/,
];

/** Figures about one account; the first group is the account's id. */
const PER_ACCOUNT_KEYS = [
  /^balance_verified_account_(.+)$/,
  /^balance_verified_(?!account_)(.+)_\d{4}_\d{1,2}$/,
];

export type SettingScope =
  | { kind: 'shared' }
  | { kind: 'profile' }
  | { kind: 'account'; accountId: string }
  | { kind: 'internal' };

export function settingScope(key: string): SettingScope {
  if (SHARED_KEYS.has(key)) return { kind: 'shared' };
  if (PER_PROFILE_KEYS.some((re) => re.test(key))) return { kind: 'profile' };
  for (const re of PER_ACCOUNT_KEYS) {
    const match = re.exec(key);
    if (match) return { kind: 'account', accountId: match[1] };
  }
  return { kind: 'internal' };
}

/** What every one of a profile's own keys starts with in the table. */
export const profileSettingPrefix = (profileId: string) =>
  `profile_${profileId}:`;

/** Where a profile's own value for a per-profile key is stored. */
export const profileSettingKey = (profileId: string, key: string) =>
  profileSettingPrefix(profileId) + key;
