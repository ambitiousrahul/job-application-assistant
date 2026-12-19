import { useId, type ReactNode } from 'react';

interface BaseProps {
  label: string;
  error?: string;
  hint?: string;
}

export function Field({ label, error, hint, children }: BaseProps & { children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <label className={`field${error ? ' invalid' : ''}`} htmlFor={id}>
      <span>{label}</span>
      {children(id)}
      {hint && !error && <div className="muted small">{hint}</div>}
      {error && <div className="error" role="alert">{error}</div>}
    </label>
  );
}

export function TextField({
  label,
  value,
  onChange,
  error,
  hint,
  type = 'text',
  placeholder,
}: BaseProps & { value: string; onChange: (v: string) => void; type?: string; placeholder?: string }) {
  return (
    <Field label={label} error={error} hint={hint}>
      {(id) => <input id={id} type={type} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />}
    </Field>
  );
}

export function NumberField({
  label,
  value,
  onChange,
  error,
  hint,
}: BaseProps & { value: number | null; onChange: (v: number | null) => void }) {
  return (
    <Field label={label} error={error} hint={hint}>
      {(id) => (
        <input
          id={id}
          type="number"
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
        />
      )}
    </Field>
  );
}

export function TextAreaField({
  label,
  value,
  onChange,
  error,
  rows = 4,
}: BaseProps & { value: string; onChange: (v: string) => void; rows?: number }) {
  return (
    <Field label={label} error={error}>
      {(id) => <textarea id={id} rows={rows} value={value} onChange={(e) => onChange(e.target.value)} />}
    </Field>
  );
}

export function SelectField<T extends string>({
  label,
  value,
  onChange,
  options,
  error,
}: BaseProps & { value: T; onChange: (v: T) => void; options: Array<{ value: T; label: string }> }) {
  return (
    <Field label={label} error={error}>
      {(id) => (
        <select id={id} value={value} onChange={(e) => onChange(e.target.value as T)}>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

export function CheckField({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="field check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span style={{ margin: 0 }}>{label}</span>
    </label>
  );
}

export function Section({ title, children, open = false }: { title: string; children: ReactNode; open?: boolean }) {
  return (
    <details className="section" open={open}>
      <summary>{title}</summary>
      <div className="body stack">{children}</div>
    </details>
  );
}

export function Banner({ kind, children }: { kind: 'error' | 'warn' | 'ok' | 'info'; children: ReactNode }) {
  return <div className={`banner ${kind}`} role={kind === 'error' ? 'alert' : 'status'}>{children}</div>;
}

export const YES_NO_OPTIONS = [
  { value: '', label: 'Not set' },
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
] as const;
