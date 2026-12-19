import {
  DecryptionError,
  decryptJson,
  deriveKey,
  encryptJson,
  exportKey,
  importKey,
  KDF_ITERATIONS,
  newSalt,
} from './encryption';
import { clearAllStores, type JobDb, type VaultMeta } from './database';
import type { SessionKeyStore } from './session-key-store';

export type VaultStatus = 'uninitialized' | 'locked' | 'unlocked';

export const MIN_PASSPHRASE_LENGTH = 8;
const VERIFIER_TEXT = 'jaa-vault-ok';
const VERIFIER_AAD = 'meta:verifier';

export class VaultLockedError extends Error {
  constructor() {
    super('Vault is locked. Unlock it with your passphrase first.');
    this.name = 'VaultLockedError';
  }
}

export class InvalidPassphraseError extends Error {
  constructor() {
    super('Incorrect passphrase.');
    this.name = 'InvalidPassphraseError';
  }
}

/**
 * Owns the encryption key. The passphrase is never stored; the derived key is kept in memory and
 * mirrored to memory-only session storage so service-worker restarts do not force a re-unlock.
 */
export class Vault {
  private key: CryptoKey | null = null;

  constructor(
    private readonly db: JobDb,
    private readonly session: SessionKeyStore,
    private readonly iterations: number = KDF_ITERATIONS,
  ) {}

  private async readMeta(): Promise<VaultMeta | undefined> {
    return this.db.get('meta', 'vault');
  }

  private async verify(key: CryptoKey, meta: VaultMeta): Promise<boolean> {
    try {
      return (await decryptJson<string>(key, meta.verifier, VERIFIER_AAD)) === VERIFIER_TEXT;
    } catch (error) {
      if (error instanceof DecryptionError) return false;
      throw error;
    }
  }

  async status(): Promise<VaultStatus> {
    const meta = await this.readMeta();
    if (!meta) return 'uninitialized';
    if (this.key) return 'unlocked';

    const jwk = await this.session.get();
    if (jwk) {
      const restored = await importKey(jwk);
      if (await this.verify(restored, meta)) {
        this.key = restored;
        return 'unlocked';
      }
      await this.session.clear();
    }
    return 'locked';
  }

  async create(passphrase: string): Promise<void> {
    if (passphrase.length < MIN_PASSPHRASE_LENGTH) {
      throw new Error(`Passphrase must be at least ${MIN_PASSPHRASE_LENGTH} characters.`);
    }
    if (await this.readMeta()) throw new Error('Vault already exists.');

    const salt = newSalt();
    const key = await deriveKey(passphrase, salt, this.iterations);
    const meta: VaultMeta = {
      id: 'vault',
      version: 1,
      kdf: 'PBKDF2-SHA256',
      iterations: this.iterations,
      salt,
      verifier: await encryptJson(key, VERIFIER_TEXT, VERIFIER_AAD),
    };
    await this.db.put('meta', meta);
    await this.setKey(key);
  }

  async unlock(passphrase: string): Promise<void> {
    const meta = await this.readMeta();
    if (!meta) throw new Error('Vault has not been created yet.');
    const key = await deriveKey(passphrase, meta.salt, meta.iterations);
    if (!(await this.verify(key, meta))) throw new InvalidPassphraseError();
    await this.setKey(key);
  }

  async lock(): Promise<void> {
    this.key = null;
    await this.session.clear();
  }

  requireKey(): CryptoKey {
    if (!this.key) throw new VaultLockedError();
    return this.key;
  }

  /** Erases every record, including the vault metadata. Irreversible. */
  async reset(): Promise<void> {
    await this.lock();
    await clearAllStores(this.db);
  }

  private async setKey(key: CryptoKey): Promise<void> {
    this.key = key;
    await this.session.set(await exportKey(key));
  }
}
