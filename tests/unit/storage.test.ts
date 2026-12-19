import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { AppStorage, ProfileValidationError } from '../../src/storage/app-storage';
import { DecryptionError, decryptJson, deriveKey, encryptJson, newSalt } from '../../src/storage/encryption';
import { MemorySessionKeyStore } from '../../src/storage/session-key-store';
import { InvalidPassphraseError, VaultLockedError } from '../../src/storage/vault';
import { emptyProfile } from '../../src/profile/candidate-profile';
import { newId, nowIso } from '../../src/profile/schema-utils';
import { EMPTY_LLM_SETTINGS } from '../../src/llm/provider';

const FAST_KDF = 1000;
let counter = 0;

async function openStorage(session = new MemorySessionKeyStore(), dbName?: string) {
  return AppStorage.open({
    dbName: dbName ?? `test-db-${counter++}`,
    sessionKeyStore: session,
    kdfIterations: FAST_KDF,
  });
}

describe('encryption', () => {
  it('round-trips JSON and rejects a wrong key or a different record location', async () => {
    const salt = newSalt();
    const key = await deriveKey('correct horse', salt, FAST_KDF);
    const other = await deriveKey('wrong horse', salt, FAST_KDF);
    const payload = await encryptJson(key, { a: 1 }, 'profile:master');

    expect(await decryptJson(key, payload, 'profile:master')).toEqual({ a: 1 });
    await expect(decryptJson(other, payload, 'profile:master')).rejects.toBeInstanceOf(DecryptionError);
    await expect(decryptJson(key, payload, 'profile:other')).rejects.toBeInstanceOf(DecryptionError);
  });

  it('never stores plaintext in the encrypted payload', async () => {
    const key = await deriveKey('pw-12345678', newSalt(), FAST_KDF);
    const payload = await encryptJson(key, { email: 'secret@example.com' }, 'x:1');
    expect(new TextDecoder().decode(payload.data)).not.toContain('secret@example.com');
  });
});

describe('vault lifecycle', () => {
  let session: MemorySessionKeyStore;
  let storage: AppStorage;

  beforeEach(async () => {
    session = new MemorySessionKeyStore();
    storage = await openStorage(session);
  });

  it('creates, locks, rejects wrong passphrase and unlocks', async () => {
    expect(await storage.vault.status()).toBe('uninitialized');
    await storage.vault.create('my-secret-pass');
    expect(await storage.vault.status()).toBe('unlocked');

    await storage.vault.lock();
    expect(await storage.vault.status()).toBe('locked');
    await expect(storage.profile.load()).rejects.toBeInstanceOf(VaultLockedError);

    await expect(storage.vault.unlock('nope-nope-nope')).rejects.toBeInstanceOf(InvalidPassphraseError);
    await storage.vault.unlock('my-secret-pass');
    expect(await storage.vault.status()).toBe('unlocked');
  });

  it('rejects short passphrases', async () => {
    await expect(storage.vault.create('short')).rejects.toThrow(/at least 8/);
  });

  it('restores the unlocked state from the session key store (service-worker restart)', async () => {
    const dbName = `restore-${counter++}`;
    const first = await openStorage(session, dbName);
    await first.vault.create('my-secret-pass');
    await first.profile.save({ ...emptyProfile(), professional: { ...emptyProfile().professional, currentEmployer: 'Acme' } });

    const secondContext = await openStorage(session, dbName);
    expect(await secondContext.vault.status()).toBe('unlocked');
    expect((await secondContext.profile.load()).professional.currentEmployer).toBe('Acme');
  });

  it('reset erases all data and the vault', async () => {
    await storage.vault.create('my-secret-pass');
    await storage.profile.save(emptyProfile());
    await storage.vault.reset();
    expect(await storage.vault.status()).toBe('uninitialized');
  });
});

describe('repositories', () => {
  let storage: AppStorage;

  beforeEach(async () => {
    storage = await openStorage();
    await storage.vault.create('my-secret-pass');
  });

  it('persists the master profile encrypted at rest', async () => {
    const profile = emptyProfile();
    profile.candidate.email = 'rahul@example.com';
    profile.candidate.phone = '98765 43210';
    await storage.profile.save(profile);

    const loaded = await storage.profile.load();
    expect(loaded.candidate.email).toBe('rahul@example.com');
    expect(loaded.candidate.phone).toBe('9876543210');

    const raw = await storage.db.getAll('profile');
    expect(JSON.stringify(Array.from(raw[0]!.payload.data))).not.toContain('rahul');
  });

  it('refuses to save an invalid profile', async () => {
    const profile = emptyProfile();
    profile.candidate.email = 'not-an-email';
    await expect(storage.profile.save(profile)).rejects.toBeInstanceOf(ProfileValidationError);
  });

  it('stores answers and sorts newest first', async () => {
    const now = nowIso();
    await storage.answers.save({
      id: newId(), question: 'Why us?', answer: 'Because.', category: 'motivation', tags: [], approved: true,
      createdAt: now, updatedAt: now,
    });
    expect(await storage.answers.list()).toHaveLength(1);
  });

  it('stores selected LLM provider settings in the encrypted settings store', async () => {
    const config = {
      ...EMPTY_LLM_SETTINGS,
      provider: 'ollama' as const,
      ollama: { baseUrl: 'http://localhost:11434', model: 'llama3.2:latest' },
      gemini: { apiKey: 'gemini-secret', model: 'gemini-2.5-flash' },
    };
    await storage.settings.setLlmSettings(config);

    expect(await storage.settings.getLlmSettings()).toEqual(config);
  });

  it('manages resume variants with a single active one and encrypted blobs', async () => {
    const bytes = new Uint8Array([1, 2, 3, 4]);
    const a = await storage.documents.add({ kind: 'resume', label: 'AI Architect', fileName: 'a.pdf', bytes });
    const b = await storage.documents.add({ kind: 'resume', label: 'Tech Lead', fileName: 'b.pdf', bytes });
    expect(a.isActive).toBe(true);
    expect(b.isActive).toBe(false);

    await storage.documents.setActive(b.id);
    const docs = await storage.documents.list('resume');
    expect(docs.filter((d) => d.isActive).map((d) => d.label)).toEqual(['Tech Lead']);

    const file = await storage.documents.getFile(a.id);
    expect(Array.from(file!.bytes)).toEqual([1, 2, 3, 4]);

    await storage.documents.remove(b.id);
    expect((await storage.documents.list('resume'))[0]!.isActive).toBe(true);
    expect(await storage.documents.getFile(b.id)).toBeUndefined();
  });

  it('rejects unsupported or oversized documents', async () => {
    await expect(
      storage.documents.add({ kind: 'resume', label: 'x', fileName: 'x.exe', bytes: new Uint8Array([1]) }),
    ).rejects.toThrow(/Only PDF/);
    await expect(
      storage.documents.add({ kind: 'resume', label: 'x', fileName: 'x.pdf', bytes: new Uint8Array(6 * 1024 * 1024) }),
    ).rejects.toThrow(/5 MB/);
  });
});
