const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const KDF_ITERATIONS = 600_000;
const IV_BYTES = 12;
const SALT_BYTES = 16;

export interface EncryptedPayload {
  iv: Uint8Array<ArrayBuffer>;
  data: Uint8Array<ArrayBuffer>;
}

export class DecryptionError extends Error {
  constructor(message = 'Unable to decrypt data. Wrong passphrase or corrupted record.') {
    super(message);
    this.name = 'DecryptionError';
  }
}

export function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(new ArrayBuffer(length));
  crypto.getRandomValues(bytes);
  return bytes;
}

export function newSalt(): Uint8Array<ArrayBuffer> {
  return randomBytes(SALT_BYTES);
}

/** PBKDF2-SHA256 -> AES-GCM-256. The key is extractable only so it can live in memory-only session storage. */
export async function deriveKey(
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number = KDF_ITERATIONS,
): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', encoder.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt'],
  );
}

export async function exportKey(key: CryptoKey): Promise<JsonWebKey> {
  return crypto.subtle.exportKey('jwk', key);
}

export async function importKey(jwk: JsonWebKey): Promise<CryptoKey> {
  return crypto.subtle.importKey('jwk', jwk, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
}

/** `aad` binds a ciphertext to its location (store + id) so records cannot be swapped undetected. */
export async function encryptBytes(
  key: CryptoKey,
  bytes: Uint8Array<ArrayBuffer>,
  aad: string,
): Promise<EncryptedPayload> {
  const iv = randomBytes(IV_BYTES);
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encoder.encode(aad) },
    key,
    bytes,
  );
  return { iv, data: new Uint8Array(cipher) };
}

export async function decryptBytes(
  key: CryptoKey,
  payload: EncryptedPayload,
  aad: string,
): Promise<Uint8Array<ArrayBuffer>> {
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: payload.iv, additionalData: encoder.encode(aad) },
      key,
      payload.data,
    );
    return new Uint8Array(plain);
  } catch {
    throw new DecryptionError();
  }
}

export async function encryptJson(key: CryptoKey, value: unknown, aad: string): Promise<EncryptedPayload> {
  return encryptBytes(key, encoder.encode(JSON.stringify(value)) as Uint8Array<ArrayBuffer>, aad);
}

export async function decryptJson<T = unknown>(key: CryptoKey, payload: EncryptedPayload, aad: string): Promise<T> {
  const bytes = await decryptBytes(key, payload, aad);
  return JSON.parse(decoder.decode(bytes)) as T;
}
