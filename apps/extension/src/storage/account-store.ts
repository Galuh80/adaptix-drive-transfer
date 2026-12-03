import type { AccountProfile, AccountSlot } from "../services/auth/types";

/**
 * Per ARCHITECTURE.md §8: non-secret account profiles may live in
 * `chrome.storage.local`. Access tokens never go there — they live only in
 * `chrome.storage.session`, which Chrome keeps in memory and clears on
 * browser restart, matching FR-02's "kept in memory where practical."
 */
interface StoredToken {
  accessToken: string;
  expiresAt: number;
}

const profileKey = (slot: AccountSlot) => `adaptix.account.profile.${slot}`;
const tokenKey = (slot: AccountSlot) => `adaptix.account.token.${slot}`;

export async function readProfile(slot: AccountSlot): Promise<AccountProfile | null> {
  const key = profileKey(slot);
  const result = await chrome.storage.local.get(key);
  return (result[key] as AccountProfile | undefined) ?? null;
}

export async function writeProfile(profile: AccountProfile): Promise<void> {
  await chrome.storage.local.set({ [profileKey(profile.slot)]: profile });
}

export async function clearProfile(slot: AccountSlot): Promise<void> {
  await chrome.storage.local.remove(profileKey(slot));
}

export async function readToken(slot: AccountSlot): Promise<StoredToken | null> {
  const key = tokenKey(slot);
  const result = await chrome.storage.session.get(key);
  return (result[key] as StoredToken | undefined) ?? null;
}

export async function writeToken(slot: AccountSlot, token: StoredToken): Promise<void> {
  await chrome.storage.session.set({ [tokenKey(slot)]: token });
}

export async function clearToken(slot: AccountSlot): Promise<void> {
  await chrome.storage.session.remove(tokenKey(slot));
}
