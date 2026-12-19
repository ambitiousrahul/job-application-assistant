import { useCallback, useEffect, useState } from 'react';
import { ANSWER_CATEGORIES, emptyAnswer, type Answer } from '../../../src/profile/answer-library';
import { newId, nowIso } from '../../../src/profile/schema-utils';
import type { AppStorage } from '../../../src/storage/app-storage';
import { Banner, CheckField, SelectField, TextAreaField, TextField } from '../components/ui';

export function AnswersTab({ storage }: { storage: AppStorage }) {
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [editing, setEditing] = useState<Answer | null>(null);
  const [error, setError] = useState('');

  const reload = useCallback(async () => setAnswers(await storage.answers.list()), [storage]);
  useEffect(() => {
    void reload();
  }, [reload]);

  async function save() {
    if (!editing) return;
    setError('');
    try {
      await storage.answers.save(editing);
      setEditing(null);
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.');
    }
  }

  if (editing) {
    const set = (patch: Partial<Answer>) => setEditing({ ...editing, ...patch });
    return (
      <div className="stack">
        <TextField label="Question" value={editing.question} onChange={(v) => set({ question: v })} />
        <TextAreaField label="Answer" rows={6} value={editing.answer} onChange={(v) => set({ answer: v })} />
        <SelectField
          label="Category"
          value={editing.category}
          options={ANSWER_CATEGORIES.map((c) => ({ value: c, label: c }))}
          onChange={(v) => set({ category: v })}
        />
        <TextField
          label="Tags"
          hint="Comma separated"
          value={editing.tags.join(', ')}
          onChange={(v) => set({ tags: v.split(',').map((t) => t.trim()).filter(Boolean) })}
        />
        <CheckField label="Approved for autofill (still shown for review)" checked={editing.approved} onChange={(v) => set({ approved: v })} />
        {error && <Banner kind="error">{error}</Banner>}
        <div className="row">
          <button className="btn primary" onClick={save}>Save answer</button>
          <button className="btn" onClick={() => { setEditing(null); setError(''); }}>Cancel</button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <p className="muted">Reusable answers for free-text questions. Only approved answers are ever suggested.</p>
      <button className="btn primary" style={{ marginBottom: 10 }} onClick={() => setEditing(emptyAnswer(newId(), nowIso()))}>
        New answer
      </button>
      {answers.length === 0 && <p className="muted">No answers yet.</p>}
      {answers.map((a) => (
        <div className="card" key={a.id}>
          <div className="row">
            <strong className="grow">{a.question}</strong>
            <span className={`chip ${a.approved ? 'autofill' : 'manual'}`}>{a.approved ? 'Approved' : 'Draft'}</span>
          </div>
          <p className="muted small value" style={{ margin: '4px 0' }}>
            {a.answer.length > 160 ? `${a.answer.slice(0, 160)}…` : a.answer}
          </p>
          <div className="row">
            <button className="btn small" onClick={() => setEditing(a)}>Edit</button>
            <button className="btn danger small" onClick={async () => { await storage.answers.delete(a.id); await reload(); }}>Delete</button>
          </div>
        </div>
      ))}
    </div>
  );
}
