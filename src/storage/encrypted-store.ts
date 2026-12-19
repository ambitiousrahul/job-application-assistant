import { decryptBytes, decryptJson, encryptBytes, encryptJson } from './encryption';
import type { EncryptedStoreName, JobDb } from './database';
import type { Vault } from './vault';

/** Typed CRUD over an object store whose records are AES-GCM encrypted JSON. */
export class EncryptedStore<T> {
  constructor(
    private readonly vault: Vault,
    private readonly db: JobDb,
    private readonly name: EncryptedStoreName,
    private readonly parse: (raw: unknown) => T,
  ) {}

  private aad(id: string): string {
    return `${this.name}:${id}`;
  }

  async put(id: string, value: T): Promise<void> {
    const payload = await encryptJson(this.vault.requireKey(), value, this.aad(id));
    await this.db.put(this.name, { id, updatedAt: new Date().toISOString(), payload });
  }

  async get(id: string): Promise<T | undefined> {
    const key = this.vault.requireKey();
    const record = await this.db.get(this.name, id);
    if (!record) return undefined;
    return this.parse(await decryptJson(key, record.payload, this.aad(id)));
  }

  async list(): Promise<T[]> {
    const key = this.vault.requireKey();
    const records = await this.db.getAll(this.name);
    return Promise.all(
      records.map(async (r) => this.parse(await decryptJson(key, r.payload, this.aad(r.id)))),
    );
  }

  async delete(id: string): Promise<void> {
    await this.db.delete(this.name, id);
  }

  async count(): Promise<number> {
    return this.db.count(this.name);
  }
}

/** Encrypted raw bytes (resume PDFs etc.). */
export class EncryptedBlobStore {
  constructor(
    private readonly vault: Vault,
    private readonly db: JobDb,
  ) {}

  private aad(id: string): string {
    return `blobs:${id}`;
  }

  async put(id: string, bytes: Uint8Array<ArrayBuffer>): Promise<void> {
    const payload = await encryptBytes(this.vault.requireKey(), bytes, this.aad(id));
    await this.db.put('blobs', { id, updatedAt: new Date().toISOString(), payload });
  }

  async get(id: string): Promise<Uint8Array<ArrayBuffer> | undefined> {
    const key = this.vault.requireKey();
    const record = await this.db.get('blobs', id);
    if (!record) return undefined;
    return decryptBytes(key, record.payload, this.aad(id));
  }

  async delete(id: string): Promise<void> {
    await this.db.delete('blobs', id);
  }
}
