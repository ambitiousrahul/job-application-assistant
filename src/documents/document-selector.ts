import type { DocumentKind, DocumentMeta } from './resume-manager';

/** Picks the document to attach: explicit choice, then the active variant, then the first one. */
export function pickDocument(
  documents: DocumentMeta[],
  kind: DocumentKind,
  preferredId?: string,
): DocumentMeta | undefined {
  const ofKind = documents.filter((d) => d.kind === kind);
  return (
    ofKind.find((d) => d.id === preferredId) ?? ofKind.find((d) => d.isActive) ?? ofKind[0]
  );
}
