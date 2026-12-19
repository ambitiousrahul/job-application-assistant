import { z } from 'zod';

export const optionalEmail = z.union([z.literal(''), z.email()]);
export const optionalUrl = z.union([z.literal(''), z.url()]);

export function newId(): string {
  return crypto.randomUUID();
}

export function nowIso(): string {
  return new Date().toISOString();
}
