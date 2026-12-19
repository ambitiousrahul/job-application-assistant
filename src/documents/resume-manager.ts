import { z } from 'zod';
import type { EncryptedBlobStore, EncryptedStore } from '../storage/encrypted-store';
import { newId, nowIso } from '../profile/schema-utils';

export const DOCUMENT_KINDS = ['resume', 'cover_letter'] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;

const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  rtf: 'application/rtf',
  txt: 'text/plain',
  md: 'text/markdown',
};

export const DocumentMetaSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(DOCUMENT_KINDS),
  label: z.string().trim().min(1, 'Label is required'),
  description: z.string().trim().default(''),
  // Used later to recommend the best variant for a job description.
  keywords: z.array(z.string().trim().min(1)).default([]),
  fileName: z.string().min(1),
  mimeType: z.string().min(1),
  size: z.number().int().nonnegative(),
  isActive: z.boolean().default(false),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type DocumentMeta = z.infer<typeof DocumentMetaSchema>;

export interface NewDocumentInput {
  kind: DocumentKind;
  label: string;
  description?: string;
  keywords?: string[];
  fileName: string;
  mimeType?: string;
  bytes: Uint8Array<ArrayBuffer>;
}

export interface StoredFile {
  meta: DocumentMeta;
  bytes: Uint8Array<ArrayBuffer>;
}

export function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot < 0 ? '' : fileName.slice(dot + 1).toLowerCase();
}

export function validateDocumentFile(fileName: string, size: number): string | null {
  if (!(extensionOf(fileName) in MIME_BY_EXTENSION)) return 'Only PDF, DOC, DOCX, RTF, TXT or MD files are supported.';
  if (size === 0) return 'The file is empty.';
  if (size > MAX_DOCUMENT_BYTES) return 'File is larger than 5 MB.';
  return null;
}

/** Stores resume/cover-letter variants. The uploaded bytes are never modified. */
export class ResumeManager {
  constructor(
    private readonly metaStore: EncryptedStore<DocumentMeta>,
    private readonly blobs: EncryptedBlobStore,
  ) {}

  async list(kind?: DocumentKind): Promise<DocumentMeta[]> {
    const all = await this.metaStore.list();
    return all.filter((d) => !kind || d.kind === kind).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async add(input: NewDocumentInput): Promise<DocumentMeta> {
    const problem = validateDocumentFile(input.fileName, input.bytes.byteLength);
    if (problem) throw new Error(problem);

    const existing = await this.list(input.kind);
    const now = nowIso();
    const meta = DocumentMetaSchema.parse({
      id: newId(),
      kind: input.kind,
      label: input.label,
      description: input.description ?? '',
      keywords: input.keywords ?? [],
      fileName: input.fileName,
      mimeType: input.mimeType || MIME_BY_EXTENSION[extensionOf(input.fileName)] || 'application/octet-stream',
      size: input.bytes.byteLength,
      isActive: existing.length === 0,
      createdAt: now,
      updatedAt: now,
    });
    await this.blobs.put(meta.id, input.bytes);
    await this.metaStore.put(meta.id, meta);
    return meta;
  }

  async update(
    id: string,
    patch: Partial<Pick<DocumentMeta, 'label' | 'description' | 'keywords'>>,
  ): Promise<DocumentMeta> {
    const current = await this.metaStore.get(id);
    if (!current) throw new Error('Document not found.');
    const next = DocumentMetaSchema.parse({ ...current, ...patch, updatedAt: nowIso() });
    await this.metaStore.put(id, next);
    return next;
  }

  async setActive(id: string): Promise<void> {
    const target = await this.metaStore.get(id);
    if (!target) throw new Error('Document not found.');
    for (const doc of await this.list(target.kind)) {
      const isActive = doc.id === id;
      if (doc.isActive !== isActive) await this.metaStore.put(doc.id, { ...doc, isActive, updatedAt: nowIso() });
    }
  }

  async remove(id: string): Promise<void> {
    const target = await this.metaStore.get(id);
    if (!target) return;
    await this.metaStore.delete(id);
    await this.blobs.delete(id);
    if (target.isActive) {
      const [next] = await this.list(target.kind);
      if (next) await this.setActive(next.id);
    }
  }

  async getFile(id: string): Promise<StoredFile | undefined> {
    const meta = await this.metaStore.get(id);
    const bytes = await this.blobs.get(id);
    return meta && bytes ? { meta, bytes } : undefined;
  }
}
