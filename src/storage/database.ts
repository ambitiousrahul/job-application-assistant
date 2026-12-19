import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { EncryptedPayload } from './encryption';

export const DB_NAME = 'job-application-assistant';
export const DB_VERSION = 2;

export interface EncryptedRecord {
  id: string;
  updatedAt: string;
  payload: EncryptedPayload;
}

export interface VaultMeta {
  id: 'vault';
  version: 1;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: Uint8Array<ArrayBuffer>;
  /** Encrypted known string, used only to check a passphrase without touching real data. */
  verifier: EncryptedPayload;
}

export const ENCRYPTED_STORES = ['profile', 'answers', 'documents', 'blobs', 'applications', 'settings'] as const;
export type EncryptedStoreName = (typeof ENCRYPTED_STORES)[number];

export interface JobDbSchema extends DBSchema {
  meta: { key: string; value: VaultMeta };
  profile: { key: string; value: EncryptedRecord };
  answers: { key: string; value: EncryptedRecord };
  documents: { key: string; value: EncryptedRecord };
  blobs: { key: string; value: EncryptedRecord };
  applications: { key: string; value: EncryptedRecord };
  settings: { key: string; value: EncryptedRecord };
}

export type JobDb = IDBPDatabase<JobDbSchema>;

export function openJobDb(name: string = DB_NAME): Promise<JobDb> {
  return openDB<JobDbSchema>(name, DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'id' });
      for (const store of ENCRYPTED_STORES) {
        if (!db.objectStoreNames.contains(store)) db.createObjectStore(store, { keyPath: 'id' });
      }
    },
  });
}

export async function clearAllStores(db: JobDb): Promise<void> {
  const tx = db.transaction(['meta', ...ENCRYPTED_STORES], 'readwrite');
  await Promise.all([tx.objectStore('meta').clear(), ...ENCRYPTED_STORES.map((s) => tx.objectStore(s).clear())]);
  await tx.done;
}
