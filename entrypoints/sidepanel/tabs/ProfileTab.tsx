import { useEffect, useMemo, useState } from 'react';
import type { Education } from '../../../src/profile/education';
import { emptyEducation } from '../../../src/profile/education';
import type { Employment } from '../../../src/profile/employment';
import { computeExperienceYears, emptyEmployment } from '../../../src/profile/employment';
import { profileCompleteness } from '../../../src/profile/completeness';
import { PROFICIENCY_LEVELS, type MasterProfile } from '../../../src/profile/candidate-profile';
import { newId } from '../../../src/profile/schema-utils';
import {
  applyParsedResume,
  defaultImportSelection,
  type ImportSelection,
  type ParsedResume,
} from '../../../src/documents/resume-parser';
import { ProfileValidationError, type AppStorage } from '../../../src/storage/app-storage';
import {
  Banner,
  CheckField,
  NumberField,
  Section,
  SelectField,
  TextAreaField,
  TextField,
  YES_NO_OPTIONS,
} from '../components/ui';

type ScalarKey = Exclude<keyof ImportSelection, 'employment' | 'education' | 'skills'>;

const SCALAR_IMPORT_FIELDS: Array<{ key: ScalarKey; label: string; current: (d: MasterProfile) => string }> = [
  { key: 'firstName', label: 'First name', current: (d) => d.candidate.firstName },
  { key: 'lastName', label: 'Last name', current: (d) => d.candidate.lastName },
  { key: 'email', label: 'Email', current: (d) => d.candidate.email },
  { key: 'phoneCountryCode', label: 'Phone country code', current: (d) => d.candidate.phoneCountryCode },
  { key: 'phone', label: 'Phone', current: (d) => d.candidate.phone },
  { key: 'linkedin', label: 'LinkedIn', current: (d) => d.social.linkedin },
  { key: 'github', label: 'GitHub', current: (d) => d.social.github },
  { key: 'portfolio', label: 'Portfolio', current: (d) => d.social.portfolio },
  { key: 'website', label: 'Website', current: (d) => d.social.website },
  { key: 'currentDesignation', label: 'Current designation', current: (d) => d.professional.currentDesignation },
  { key: 'currentEmployer', label: 'Current employer', current: (d) => d.professional.currentEmployer },
  { key: 'summary', label: 'Professional summary', current: (d) => d.professional.summary },
];

function formatEmploymentSummary(e: Omit<Employment, 'id'>): string {
  const range = `${e.startDate || '?'} – ${e.current ? 'Present' : e.endDate || '?'}`;
  const title = [e.designation, e.employer].filter(Boolean).join(' at ') || 'Untitled role';
  return `${title} (${range})`;
}

function formatEducationSummary(e: Omit<Education, 'id'>): string {
  const title = [e.degree, e.institution].filter(Boolean).join(', ') || 'Untitled entry';
  return e.graduationYear ? `${title} (${e.graduationYear})` : title;
}

export function ProfileTab({
  storage,
  pendingImport,
  onImportConsumed,
}: {
  storage: AppStorage;
  pendingImport?: ParsedResume | null;
  onImportConsumed?: () => void;
}) {
  const [draft, setDraft] = useState<MasterProfile | null>(null);
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [counts, setCounts] = useState({ resumeCount: 0, answerCount: 0 });
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [importParsed, setImportParsed] = useState<ParsedResume | null>(null);
  const [importSelection, setImportSelection] = useState<ImportSelection | null>(null);

  useEffect(() => {
    void (async () => {
      setDraft(await storage.profile.load());
      setCounts({
        resumeCount: (await storage.documents.list()).length,
        answerCount: (await storage.answers.list()).length,
      });
    })();
  }, [storage]);

  useEffect(() => {
    if (pendingImport) {
      setImportParsed(pendingImport);
      setImportSelection(defaultImportSelection(pendingImport));
    }
  }, [pendingImport]);

  const completeness = useMemo(() => (draft ? profileCompleteness(draft, counts) : null), [draft, counts]);
  if (!draft || !completeness) return <p className="muted">Loading…</p>;

  const update = (change: (d: MasterProfile) => void) =>
    setDraft((previous) => {
      const next = structuredClone(previous!);
      change(next);
      return next;
    });
  const err = (path: string) => issues[path];

  async function save() {
    setMessage(null);
    try {
      setDraft(await storage.profile.save(draft!));
      setIssues({});
      setMessage({ kind: 'ok', text: 'Profile saved.' });
    } catch (e) {
      if (e instanceof ProfileValidationError) {
        setIssues(e.issues);
        setMessage({ kind: 'error', text: `Fix ${Object.keys(e.issues).length} highlighted field(s) and save again.` });
      } else {
        setMessage({ kind: 'error', text: e instanceof Error ? e.message : 'Could not save.' });
      }
    }
  }

  function applyImport() {
    if (!importParsed || !importSelection) return;
    setDraft((d) => applyParsedResume(d!, importParsed, importSelection));
    setImportParsed(null);
    setImportSelection(null);
    onImportConsumed?.();
    setMessage({ kind: 'ok', text: 'Resume data applied below — review and save.' });
  }

  function discardImport() {
    setImportParsed(null);
    setImportSelection(null);
    onImportConsumed?.();
  }

  function toggleImportList(key: 'employment' | 'education' | 'skills', index: number, checked: boolean) {
    setImportSelection((s) => {
      if (!s) return s;
      const list = [...s[key]];
      list[index] = checked;
      return { ...s, [key]: list };
    });
  }

  const c = draft.candidate;
  const p = draft.professional;
  return (
    <div>
      <div className="card">
        <div className="row">
          <strong className="grow">Profile completeness</strong>
          <span>{completeness.percent}%</span>
        </div>
        <div className="meter" aria-hidden>
          <div style={{ width: `${completeness.percent}%` }} />
        </div>
        {completeness.missing.length > 0 && (
          <p className="muted small" style={{ marginTop: 6 }}>
            Missing: {completeness.missing.join(', ')}
          </p>
        )}
      </div>

      {importParsed && importSelection && (
        <div className="card stack">
          <strong>Imported from resume</strong>
          <p className="muted small">
            Review what was found, uncheck anything you don't want, then apply. Nothing changes until you press "Apply", and
            nothing is saved until you press "Save profile".
          </p>
          {SCALAR_IMPORT_FIELDS.filter((f) => importParsed[f.key]).map((f) => {
            const parsedValue = importParsed[f.key];
            const currentValue = f.current(draft);
            return (
              <label className="field check small" key={f.key}>
                <input
                  type="checkbox"
                  checked={importSelection[f.key]}
                  onChange={(e) => setImportSelection((s) => (s ? { ...s, [f.key]: e.target.checked } : s))}
                />
                <span style={{ margin: 0 }}>
                  {f.label}: <strong>{parsedValue}</strong>
                  {currentValue && currentValue !== parsedValue && <span className="muted"> (replaces "{currentValue}")</span>}
                </span>
              </label>
            );
          })}
          {importParsed.employment.length > 0 && (
            <div>
              <div className="muted small">Employment ({importParsed.employment.length})</div>
              {importParsed.employment.map((job, i) => (
                <label className="field check small" key={i}>
                  <input
                    type="checkbox"
                    checked={importSelection.employment[i] ?? false}
                    onChange={(e) => toggleImportList('employment', i, e.target.checked)}
                  />
                  <span style={{ margin: 0 }}>{formatEmploymentSummary(job)}</span>
                </label>
              ))}
            </div>
          )}
          {importParsed.education.length > 0 && (
            <div>
              <div className="muted small">Education ({importParsed.education.length})</div>
              {importParsed.education.map((edu, i) => (
                <label className="field check small" key={i}>
                  <input
                    type="checkbox"
                    checked={importSelection.education[i] ?? false}
                    onChange={(e) => toggleImportList('education', i, e.target.checked)}
                  />
                  <span style={{ margin: 0 }}>{formatEducationSummary(edu)}</span>
                </label>
              ))}
            </div>
          )}
          {importParsed.skills.length > 0 && (
            <div>
              <div className="muted small">Skills ({importParsed.skills.length})</div>
              <div className="row wrap">
                {importParsed.skills.map((name, i) => (
                  <label className="field check small" key={i} style={{ marginRight: 12 }}>
                    <input
                      type="checkbox"
                      checked={importSelection.skills[i] ?? false}
                      onChange={(e) => toggleImportList('skills', i, e.target.checked)}
                    />
                    <span style={{ margin: 0 }}>{name}</span>
                  </label>
                ))}
              </div>
            </div>
          )}
          <div className="row">
            <button className="btn primary" type="button" onClick={applyImport}>Apply to form</button>
            <button className="btn" type="button" onClick={discardImport}>Discard</button>
          </div>
        </div>
      )}

      <Section title="Personal" open>
        <div className="grid2">
          <TextField label="First name" value={c.firstName} onChange={(v) => update((d) => void (d.candidate.firstName = v))} error={err('candidate.firstName')} />
          <TextField label="Last name" value={c.lastName} onChange={(v) => update((d) => void (d.candidate.lastName = v))} error={err('candidate.lastName')} />
        </div>
        <TextField label="Email" type="email" value={c.email} onChange={(v) => update((d) => void (d.candidate.email = v))} error={err('candidate.email')} />
        <div className="grid2">
          <TextField label="Country code" placeholder="+91" value={c.phoneCountryCode} onChange={(v) => update((d) => void (d.candidate.phoneCountryCode = v))} error={err('candidate.phoneCountryCode')} />
          <TextField label="Phone (national number)" type="tel" value={c.phone} onChange={(v) => update((d) => void (d.candidate.phone = v))} error={err('candidate.phone')} />
        </div>
        <TextField label="Address line 1" value={c.address.line1} onChange={(v) => update((d) => void (d.candidate.address.line1 = v))} />
        <TextField label="Address line 2" value={c.address.line2} onChange={(v) => update((d) => void (d.candidate.address.line2 = v))} />
        <div className="grid2">
          <TextField label="City" value={c.address.city} onChange={(v) => update((d) => void (d.candidate.address.city = v))} />
          <TextField label="State" value={c.address.state} onChange={(v) => update((d) => void (d.candidate.address.state = v))} />
          <TextField label="Postal code" value={c.address.postalCode} onChange={(v) => update((d) => void (d.candidate.address.postalCode = v))} />
          <TextField label="Country" value={c.address.country} onChange={(v) => update((d) => void (d.candidate.address.country = v))} />
        </div>
      </Section>

      <Section title="Professional">
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <div className="grow">
            <NumberField
              label="Total experience (years)"
              value={p.totalExperienceYears}
              onChange={(v) => update((d) => void (d.professional.totalExperienceYears = v))}
              error={err('professional.totalExperienceYears')}
            />
          </div>
          <button
            className="btn small"
            type="button"
            disabled={draft.employment.length === 0}
            onClick={() => update((d) => void (d.professional.totalExperienceYears = computeExperienceYears(d.employment)))}
          >
            From history
          </button>
        </div>
        <TextField label="Current designation" value={p.currentDesignation} onChange={(v) => update((d) => void (d.professional.currentDesignation = v))} />
        <TextField label="Current employer" value={p.currentEmployer} onChange={(v) => update((d) => void (d.professional.currentEmployer = v))} />
        <TextAreaField label="Professional summary" value={p.summary} onChange={(v) => update((d) => void (d.professional.summary = v))} />
      </Section>

      <Section title="Links">
        {(['linkedin', 'github', 'portfolio', 'website'] as const).map((key) => (
          <TextField
            key={key}
            label={key[0]!.toUpperCase() + key.slice(1)}
            value={draft.social[key]}
            onChange={(v) => update((d) => void (d.social[key] = v))}
            error={err(`social.${key}`)}
          />
        ))}
      </Section>

      <Section title="Preferences">
        <div className="grid2">
          <NumberField label="Current CTC" value={draft.preferences.currentCtc} onChange={(v) => update((d) => void (d.preferences.currentCtc = v))} error={err('preferences.currentCtc')} />
          <NumberField label="Expected CTC" value={draft.preferences.expectedCtc} onChange={(v) => update((d) => void (d.preferences.expectedCtc = v))} error={err('preferences.expectedCtc')} />
          <TextField label="Currency" value={draft.preferences.currency} onChange={(v) => update((d) => void (d.preferences.currency = v))} />
          <NumberField label="Notice period (days)" value={draft.preferences.noticePeriodDays} onChange={(v) => update((d) => void (d.preferences.noticePeriodDays = v))} error={err('preferences.noticePeriodDays')} />
        </div>
        <TextField
          label="Preferred locations"
          hint="Comma separated"
          value={draft.preferences.preferredLocations.join(', ')}
          onChange={(v) => update((d) => void (d.preferences.preferredLocations = v.split(',')))}
        />
        <SelectField label="Willing to relocate" value={draft.preferences.willingToRelocate} options={[...YES_NO_OPTIONS]} onChange={(v) => update((d) => void (d.preferences.willingToRelocate = v))} />
      </Section>

      <Section title="Work authorization">
        <p className="muted small">Used only after you confirm it here, and always shown for review before filling.</p>
        <TextField label="Country you are authorized to work in" value={draft.eligibility.authorizedCountry} onChange={(v) => update((d) => void (d.eligibility.authorizedCountry = v))} />
        <SelectField label="Authorized to work" value={draft.eligibility.authorizedToWork} options={[...YES_NO_OPTIONS]} onChange={(v) => update((d) => void (d.eligibility.authorizedToWork = v))} />
        <SelectField label="Requires visa sponsorship" value={draft.eligibility.requiresSponsorship} options={[...YES_NO_OPTIONS]} onChange={(v) => update((d) => void (d.eligibility.requiresSponsorship = v))} />
        <TextField label="Work authorization status" value={draft.eligibility.workAuthorizationStatus} onChange={(v) => update((d) => void (d.eligibility.workAuthorizationStatus = v))} />
        <CheckField label="I confirm these answers are accurate" checked={draft.eligibility.confirmed} onChange={(v) => update((d) => void (d.eligibility.confirmed = v))} />
      </Section>

      <Section title={`Employment (${draft.employment.length})`}>
        {draft.employment.map((job, i) => (
          <div className="card stack" key={job.id}>
            <TextField label="Employer" value={job.employer} onChange={(v) => update((d) => void (d.employment[i]!.employer = v))} error={err(`employment.${i}.employer`)} />
            <TextField label="Designation" value={job.designation} onChange={(v) => update((d) => void (d.employment[i]!.designation = v))} error={err(`employment.${i}.designation`)} />
            <TextField label="Location" value={job.location} onChange={(v) => update((d) => void (d.employment[i]!.location = v))} />
            <div className="grid2">
              <TextField label="Start" type="month" value={job.startDate} onChange={(v) => update((d) => void (d.employment[i]!.startDate = v))} error={err(`employment.${i}.startDate`)} />
              <TextField label="End" type="month" value={job.endDate} onChange={(v) => update((d) => void (d.employment[i]!.endDate = v))} error={err(`employment.${i}.endDate`)} />
            </div>
            <CheckField label="I currently work here" checked={job.current} onChange={(v) => update((d) => void (d.employment[i]!.current = v))} />
            <TextAreaField label="Responsibilities" value={job.responsibilities} onChange={(v) => update((d) => void (d.employment[i]!.responsibilities = v))} />
            <button className="btn danger small" type="button" onClick={() => update((d) => void d.employment.splice(i, 1))}>Remove</button>
          </div>
        ))}
        <button className="btn small" type="button" onClick={() => update((d) => void d.employment.push(emptyEmployment(newId())))}>Add job</button>
      </Section>

      <Section title={`Education (${draft.education.length})`}>
        {draft.education.map((edu, i) => (
          <div className="card stack" key={edu.id}>
            <TextField label="Degree" value={edu.degree} onChange={(v) => update((d) => void (d.education[i]!.degree = v))} error={err(`education.${i}.degree`)} />
            <TextField label="Field of study" value={edu.fieldOfStudy} onChange={(v) => update((d) => void (d.education[i]!.fieldOfStudy = v))} />
            <TextField label="Institution" value={edu.institution} onChange={(v) => update((d) => void (d.education[i]!.institution = v))} error={err(`education.${i}.institution`)} />
            <div className="grid2">
              <NumberField label="Graduation year" value={edu.graduationYear} onChange={(v) => update((d) => void (d.education[i]!.graduationYear = v))} error={err(`education.${i}.graduationYear`)} />
              <TextField label="Grade" value={edu.grade} onChange={(v) => update((d) => void (d.education[i]!.grade = v))} />
            </div>
            <button className="btn danger small" type="button" onClick={() => update((d) => void d.education.splice(i, 1))}>Remove</button>
          </div>
        ))}
        <button className="btn small" type="button" onClick={() => update((d) => void d.education.push(emptyEducation(newId())))}>Add education</button>
      </Section>

      <Section title={`Skills (${draft.skills.length})`}>
        {draft.skills.map((skill, i) => (
          <div className="row" key={skill.id} style={{ alignItems: 'flex-end' }}>
            <div className="grow">
              <TextField label="Skill" value={skill.name} onChange={(v) => update((d) => void (d.skills[i]!.name = v))} error={err(`skills.${i}.name`)} />
            </div>
            <div style={{ width: 110 }}>
              <SelectField
                label="Level"
                value={skill.proficiency}
                options={PROFICIENCY_LEVELS.map((l) => ({ value: l, label: l }))}
                onChange={(v) => update((d) => void (d.skills[i]!.proficiency = v))}
              />
            </div>
            <button className="btn danger small" type="button" aria-label="Remove skill" onClick={() => update((d) => void d.skills.splice(i, 1))}>×</button>
          </div>
        ))}
        <button
          className="btn small"
          type="button"
          onClick={() => update((d) => void d.skills.push({ id: newId(), name: '', category: '', proficiency: 'intermediate', yearsOfExperience: null }))}
        >
          Add skill
        </button>
      </Section>

      {message && <Banner kind={message.kind}>{message.text}</Banner>}
      <button className="btn primary" type="button" onClick={save}>Save profile</button>
    </div>
  );
}
