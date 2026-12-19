import { useCallback, useEffect, useState } from 'react';
import { DOCUMENT_KINDS, validateDocumentFile, type DocumentKind, type DocumentMeta } from '../../../src/documents/resume-manager';
import type { AppStorage } from '../../../src/storage/app-storage';
import { Banner, SelectField, TextField } from '../components/ui';

const KIND_LABEL: Record<DocumentKind, string> = { resume: 'Resume', cover_letter: 'Cover letter' };

function formatSize(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function ResumesTab({ storage }: { storage: AppStorage }) {
  const [docs, setDocs] = useState<DocumentMeta[]>([]);
  const [kind, setKind] = useState<DocumentKind>('resume');
  const [label, setLabel] = useState('');
  const [keywords, setKeywords] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => setDocs(await storage.documents.list()), [storage]);
  useEffect(() => {
    void reload();
  }, [reload]);

  async function upload() {
    setError('');
    if (!file) return setError('Choose a file.');
    const problem = validateDocumentFile(file.name, file.size);
    if (problem) return setError(problem);
    if (!label.trim()) return setError('Give this document a label, e.g. "Backend / Cloud".');
    setBusy(true);
    try {
      await storage.documents.add({
        kind,
        label,
        keywords: keywords.split(',').map((k) => k.trim()).filter(Boolean),
        fileName: file.name,
        mimeType: file.type,
        bytes: new Uint8Array(await file.arrayBuffer()),
      });
      setLabel('');
      setKeywords('');
      setFile(null);
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Upload failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="card stack">
        <h2>Add a document</h2>
        <SelectField
          label="Type"
          value={kind}
          options={DOCUMENT_KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] }))}
          onChange={setKind}
        />
        <TextField label="Label" value={label} onChange={setLabel} placeholder="Backend / Cloud" />
        <TextField label="Keywords" hint="Comma separated; used later to suggest the best variant" value={keywords} onChange={setKeywords} />
        <label className="field">
          <span>File (PDF, DOC, DOCX, RTF, TXT, MD; max 5 MB)</span>
          <input
            type="file"
            aria-label="Document file"
            accept=".pdf,.doc,.docx,.rtf,.txt,.md"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </label>
        {error && <Banner kind="error">{error}</Banner>}
        <button className="btn primary" disabled={busy} onClick={upload}>
          {busy ? 'Saving…' : 'Add document'}
        </button>
      </div>

      {docs.length === 0 && <p className="muted">No documents yet.</p>}
      {DOCUMENT_KINDS.map((k) => {
        const list = docs.filter((d) => d.kind === k);
        if (list.length === 0) return null;
        return (
          <div key={k}>
            <h2>{KIND_LABEL[k]}s</h2>
            {list.map((doc) => (
              <div className="card" key={doc.id}>
                <div className="row">
                  <strong className="grow">{doc.label}</strong>
                  {doc.isActive && <span className="chip autofill">Default</span>}
                </div>
                <div className="muted small">
                  {doc.fileName} · {formatSize(doc.size)}
                  {doc.keywords.length > 0 && ` · ${doc.keywords.join(', ')}`}
                </div>
                <div className="row" style={{ marginTop: 6 }}>
                  {!doc.isActive && (
                    <button className="btn small" onClick={async () => { await storage.documents.setActive(doc.id); await reload(); }}>
                      Make default
                    </button>
                  )}
                  <button className="btn danger small" onClick={async () => { await storage.documents.remove(doc.id); await reload(); }}>
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
