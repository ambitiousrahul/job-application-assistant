/**
 * Holds the unlocked AES key outside the service-worker lifetime.
 * Chrome's `storage.session` lives in memory only (never written to disk), is cleared when the
 * browser closes and is not exposed to content scripts by default.
 */
export interface SessionKeyStore {
  get(): Promise<JsonWebKey | null>;
  set(jwk: JsonWebKey): Promise<void>;
  clear(): Promise<void>;
}

const SESSION_KEY = 'jaa.vaultKey';

export class ChromeSessionKeyStore implements SessionKeyStore {
  async get(): Promise<JsonWebKey | null> {
    const stored = await chrome.storage.session.get(SESSION_KEY);
    return (stored[SESSION_KEY] as JsonWebKey | undefined) ?? null;
  }

  async set(jwk: JsonWebKey): Promise<void> {
    await chrome.storage.session.set({ [SESSION_KEY]: jwk });
  }

  async clear(): Promise<void> {
    await chrome.storage.session.remove(SESSION_KEY);
  }
}

export class MemorySessionKeyStore implements SessionKeyStore {
  private jwk: JsonWebKey | null = null;

  async get(): Promise<JsonWebKey | null> {
    return this.jwk;
  }

  async set(jwk: JsonWebKey): Promise<void> {
    this.jwk = jwk;
  }

  async clear(): Promise<void> {
    this.jwk = null;
  }
}
