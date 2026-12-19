import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { bytesToBase64 } from '../../../src/documents/base64';
import type { DocumentMeta } from '../../../src/documents/resume-manager';
import { CANONICAL_FIELDS } from '../../../src/core/canonical-fields';
import { mapWithOverrides, marksFor, runAutofill, shouldFill, type FileLoader } from '../../../src/core/autofill-runner';
import type { FieldMapping, MapContext, MappingAction } from '../../../src/core/field-mapper';
import type { FillResult, FormField, ValidationReport } from '../../../src/core/types';
import { extensionOf } from '../../../src/documents/resume-manager';
import type { ParsedResume } from '../../../src/documents/resume-parser';
import { parseResume } from '../../../src/documents/llm-resume-parser';
import { configuredProviders } from '../../../src/llm/provider';
import { createPageGateway, onFormChanged, PageError, resolveTargetTab } from '../../../src/messaging/client';
import type { TabScan } from '../../../src/messaging/protocol';
import type { Answer } from '../../../src/profile/answer-library';
import type { MasterProfile } from '../../../src/profile/candidate-profile';
import type { AppStorage } from '../../../src/storage/app-storage';
import { Banner, SelectField } from '../components/ui';

type TabId = 'autofill' | 'profile' | 'resumes' | 'answers' | 'settings';
type Busy = 'scan' | 'fill' | 'validate' | null;

const ACTION_LABEL: Record<MappingAction, string> = {
  autofill: 'Autofill',
  review: 'Review',
  confirm: 'Confirm',
  manual: 'Manual',
  missing: 'Missing',
};

const ALL_SITES = { origins: ['https://*/*'] };

interface Data {
  profile: MasterProfile;
  docs: DocumentMeta[];
  answers: Answer[];
}

export function AutofillTab({
  storage,
  onNavigate,
  onImportResume,
}: {
  storage: AppStorage;
  onNavigate: (tab: TabId) => void;
  onImportResume: (parsed: ParsedResume) => void;
}) {
  const [data, setData] = useState<Data | null>(null);
  const [target, setTarget] = useState<{ id: number; url?: string } | null>(null);
  const [scan, setScan] = useState<TabScan | null>(null);
  const [overrides, setOverrides] = useState<Record<string, string | null>>({});
  const [approved, setApproved] = useState<Set<string>>(new Set());
  const [results, setResults] = useState<Map<string, FillResult>>(new Map());
  const [report, setReport] = useState<ValidationReport | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<PageError | Error | null>(null);
  const [pageChanged, setPageChanged] = useState(false);
  const [resumeId, setResumeId] = useState('');
  const [coverId, setCoverId] = useState('');
  const [importError, setImportError] = useState('');
  const [draft, setDraft] = useState('');
  const [draftError, setDraftError] = useState('');
  const [drafting, setDrafting] = useState(false);
  const pinned = useRef(new URLSearchParams(location.search).has('tabId'));
  const draftAbort = useRef<AbortController | null>(null);

  const loadData = useCallback(async () => {
    const [profile, docs, answers] = await Promise.all([storage.profile.load(), storage.documents.list(), storage.answers.list()]);
    setData({ profile, docs, answers });
    setResumeId((current) => current || docs.find((d) => d.kind === 'resume' && d.isActive)?.id || '');
    setCoverId((current) => current || docs.find((d) => d.kind === 'cover_letter' && d.isActive)?.id || '');
  }, [storage]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const resetPage = useCallback(() => {
    setScan(null);
    setResults(new Map());
    setReport(null);
    setApproved(new Set());
    setOverrides({});
    setPageChanged(false);
    setError(null);
  }, []);

  // Follow the focused tab, and drop stale results when it navigates.
  useEffect(() => {
    let alive = true;
    const pick = async () => {
      const tab = await resolveTargetTab();
      if (alive) setTarget(tab);
    };
    void pick();
    const onActivated = () => {
      if (pinned.current) return;
      resetPage();
      void pick();
    };
    const onUpdated = (tabId: number, change: chrome.tabs.OnUpdatedInfo) => {
      if (tabId === target?.id && change.status === 'loading') resetPage();
    };
    chrome.tabs.onActivated.addListener(onActivated);
    chrome.tabs.onUpdated.addListener(onUpdated);
    return () => {
      alive = false;
      chrome.tabs.onActivated.removeListener(onActivated);
      chrome.tabs.onUpdated.removeListener(onUpdated);
    };
  }, [resetPage, target?.id]);

  useEffect(() => (target ? onFormChanged(target.id, () => setPageChanged(true)) : undefined), [target]);

  const gateway = useMemo(() => (target ? createPageGateway(target.id) : null), [target]);

  const mapCtx: MapContext | null = useMemo(
    () =>
      data
        ? {
            profile: data.profile,
            documents: data.docs,
            answers: data.answers,
            selectedResumeId: resumeId || undefined,
            selectedCoverLetterId: coverId || undefined,
          }
        : null,
    [data, resumeId, coverId],
  );

  const mappings = useMemo(
    () => (scan && mapCtx ? mapWithOverrides(scan.fields, mapCtx, overrides) : []),
    [scan, mapCtx, overrides],
  );

  const loadFile: FileLoader = useCallback(
    async (id) => {
      const stored = await storage.documents.getFile(id);
      return stored ? { name: stored.meta.fileName, mimeType: stored.meta.mimeType, dataBase64: bytesToBase64(stored.bytes) } : null;
    },
    [storage],
  );

  async function guarded(kind: Exclude<Busy, null>, work: () => Promise<void>) {
    setBusy(kind);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e : new Error(String(e)));
    } finally {
      setBusy(null);
    }
  }

  const scanPage = () =>
    guarded('scan', async () => {
      const next = await gateway!.scan();
      setScan(next);
      setResults(new Map());
      setReport(null);
      setPageChanged(false);
      await gateway!.observe(true);
    });

  const autofill = () =>
    guarded('fill', async () => {
      const outcome = await runAutofill(gateway!, mapCtx!, loadFile, { approved, overrides });
      setScan(outcome.scan);
      setResults(new Map(outcome.results.map((r) => [r.fieldId, r])));
      setReport(outcome.report);
      setPageChanged(false);
      await gateway!.mark(marksFor(outcome.mappings, outcome.results, outcome.scan.fields, outcome.report));
    });

  const validate = () =>
    guarded('validate', async () => {
      const next = await gateway!.validate();
      setReport(next);
      await gateway!.mark(marksFor(mappings, [...results.values()], scan?.fields ?? [], next));
    });

  async function allowAllSites() {
    if (await chrome.permissions.request(ALL_SITES)) await scanPage();
  }

  async function fillProfileFromResume() {
    setImportError('');
    const docId = resumeId || data?.docs.find((d) => d.kind === 'resume' && d.isActive)?.id;
    const stored = docId ? await storage.documents.getFile(docId) : undefined;
    if (!stored) {
      console.info('[resume-import] no resume found; skipped parsing');
      onNavigate('profile');
      return;
    }
    if (!['txt', 'md'].includes(extensionOf(stored.meta.fileName))) {
      console.info(`[resume-import] unsupported file type: ${stored.meta.fileName}; skipped parsing`);
      setImportError('Only .txt or .md resumes can be auto-filled right now. Upload one of those, or fill in your profile manually.');
      onNavigate('profile');
      return;
    }
    const text = new TextDecoder().decode(stored.bytes);
    const settings = await storage.settings.getLlmSettings();
    const { parsed, source, llmError } = await parseResume(text, settings);
    const configured = configuredProviders(settings).map((provider) => provider.id).join(', ') || 'none';
    console.info(`[resume-import] file="${stored.meta.fileName}" configured=[${configured}] parsedWith=${source}`);
    if (llmError) console.warn(`[resume-import] LLM failed, fell back to regex: ${llmError}`);
    if (llmError) setImportError(`AI parsing failed (${llmError}); used basic parser instead. Review carefully.`);
    onImportResume(parsed);
  }

  async function draftCoverLetter() {
    if (!scan || !data) return;
    setDraft('');
    setDraftError('');
    const controller = new AbortController();
    draftAbort.current = controller;
    setDrafting(true);
    try {
      const settings = await storage.settings.getLlmSettings();
      const provider = configuredProviders(settings)[0];
      if (!provider) throw new Error('Select and configure an AI provider in Settings first.');
      const profile = data.profile;
      const experience = profile.employment
        .slice(0, 3)
        .map((job) => `${job.designation} at ${job.employer}: ${job.responsibilities}`)
        .join('\n');
      const prompt = [
        'Write a concise, specific cover letter for this job. Use only candidate facts provided. Do not invent qualifications or contact details. Return plain text, no markdown heading.',
        `Job page title: ${scan.title}`,
        `Job page URL: ${scan.url}`,
        `Candidate name: ${profile.candidate.firstName} ${profile.candidate.lastName}`,
        `Profile summary: ${profile.professional.summary}`,
        `Current role: ${profile.professional.currentDesignation} at ${profile.professional.currentEmployer}`,
        `Skills: ${profile.skills.map((skill) => skill.name).join(', ')}`,
        `Recent experience:\n${experience}`,
        `Application form labels: ${scan.fields.map((field) => field.label || field.name).filter(Boolean).slice(0, 40).join('; ')}`,
      ].join('\n\n');
      await provider.streamText(prompt, (token) => setDraft((current) => current + token), controller.signal);
    } catch (error) {
      if (!controller.signal.aborted) setDraftError(error instanceof Error ? error.message : String(error));
    } finally {
      if (draftAbort.current === controller) draftAbort.current = null;
      setDrafting(false);
    }
  }

  const counts = useMemo(() => {
    const tally: Record<MappingAction, number> = { autofill: 0, review: 0, confirm: 0, manual: 0, missing: 0 };
    mappings.forEach((m) => (tally[m.action] += 1));
    return tally;
  }, [mappings]);

  if (!data || !mapCtx) return <p className="muted">Loading…</p>;

  const fillable = mappings.filter((m) => shouldFill(m, approved)).length;
  const issuesByField = new Map<string, string[]>();
  report?.issues.forEach((i) => issuesByField.set(i.fieldId, [...(issuesByField.get(i.fieldId) ?? []), i.message]));
  const resumes = data.docs.filter((d) => d.kind === 'resume');
  const covers = data.docs.filter((d) => d.kind === 'cover_letter');
  const formTitles = new Map(scan?.forms.map((f) => [f.id, f.title || 'Form']) ?? []);
  const groups = new Map<string, Array<{ field: FormField; mapping: FieldMapping }>>();
  scan?.fields.forEach((field, index) => {
    const mapping = mappings[index];
    if (!mapping) return;
    const list = groups.get(field.formId) ?? [];
    list.push({ field, mapping });
    groups.set(field.formId, list);
  });

  const profileEmpty = !data.profile.candidate.email && !data.profile.candidate.firstName;

  return (
    <div>
      {profileEmpty && (
        <Banner kind="info">
          Your profile is empty. <button className="btn small" onClick={() => void fillProfileFromResume()}>Fill it in</button>
        </Banner>
      )}
      {importError && <Banner kind="warn">{importError}</Banner>}

      <div className="card stack">
        <div className="row">
          <strong className="grow">This page</strong>
          {scan && <span className="chip manual">{scan.ats === 'generic' ? 'Generic form' : scan.ats}</span>}
        </div>
        {scan && (
          <p className="muted small value">
            {scan.title || scan.url} · {scan.pageType.replace('-', ' ')} · {scan.fields.length} field(s)
            {scan.frameCount > 1 && ` · ${scan.frameCount} frames`}
          </p>
        )}
        {resumes.length > 0 && (
          <SelectField
            label="Resume to attach"
            value={resumeId}
            options={resumes.map((d) => ({ value: d.id, label: d.label }))}
            onChange={setResumeId}
          />
        )}
        {covers.length > 0 && (
          <SelectField
            label="Cover letter"
            value={coverId}
            options={[{ value: '', label: 'None' }, ...covers.map((d) => ({ value: d.id, label: d.label }))]}
            onChange={setCoverId}
          />
        )}
        <div className="row wrap">
          <button className="btn" disabled={!gateway || busy !== null} onClick={scanPage}>
            {busy === 'scan' ? 'Scanning…' : scan ? 'Rescan' : 'Scan page'}
          </button>
          <button className="btn primary" disabled={!scan || fillable === 0 || busy !== null} onClick={autofill}>
            {busy === 'fill' ? 'Filling…' : `Autofill${fillable ? ` (${fillable})` : ''}`}
          </button>
          <button className="btn" disabled={!scan || busy !== null} onClick={validate}>
            {busy === 'validate' ? 'Checking…' : 'Validate'}
          </button>
          <button className="btn" disabled={!scan || busy !== null} onClick={() => void gateway?.clearMarks()}>
            Clear highlights
          </button>
        </div>
        <p className="muted small">Nothing is submitted. You review and press the site's own buttons.</p>
        <div className="stack">
          <div className="row wrap">
            <strong className="grow">Cover letter draft</strong>
            <button className="btn" disabled={!scan || drafting} onClick={() => void draftCoverLetter()}>
              {drafting ? 'Drafting…' : 'Draft cover letter'}
            </button>
            {drafting && (
              <button className="btn" onClick={() => draftAbort.current?.abort()}>Stop</button>
            )}
          </div>
          {draftError && <Banner kind="error">{draftError}</Banner>}
          {draft && <textarea aria-label="Cover letter draft" rows={10} value={draft} onChange={(e) => setDraft(e.target.value)} />}
          {!scan && <p className="muted small">Scan the job page first. The draft stays editable and is never submitted automatically.</p>}
        </div>
      </div>

      {error && (
        <Banner kind="error">
          <div>{error.message}</div>
          {error instanceof PageError && error.code === 'NO_ACCESS' && (
            <button className="btn small" style={{ marginTop: 6 }} onClick={allowAllSites}>Allow on all sites</button>
          )}
        </Banner>
      )}
      {pageChanged && scan && !busy && (
        <Banner kind="warn">
          The page changed. <button className="btn small" onClick={scanPage}>Rescan</button>
        </Banner>
      )}
      {report && (
        <Banner kind={report.canProceed ? 'ok' : 'error'}>
          {report.canProceed
            ? 'No blocking problems found. Review the highlighted fields, then continue on the site.'
            : `${report.issues.filter((i) => i.severity === 'error').length} problem(s) must be fixed before continuing.`}
        </Banner>
      )}

      {scan && scan.fields.length === 0 && <p className="muted">No fillable fields found on this page.</p>}

      {scan && scan.fields.length > 0 && (
        <>
          <div className="row wrap small" style={{ marginBottom: 8 }}>
            {(Object.keys(counts) as MappingAction[]).map((k) => (
              <span key={k} className={`chip ${k}`}>{counts[k]} {ACTION_LABEL[k].toLowerCase()}</span>
            ))}
          </div>
          {[...groups].map(([formId, rows]) => (
            <div className="card" key={formId}>
              <h2>{formTitles.get(formId) ?? 'Form'}</h2>
              <table className="fields">
                <tbody>
                  {rows.map(({ field, mapping }) => (
                    <FieldRow
                      key={field.id}
                      field={field}
                      mapping={mapping}
                      result={results.get(field.id)}
                      issues={issuesByField.get(field.id)}
                      override={field.id in overrides ? (overrides[field.id] ?? '') : undefined}
                      approved={approved.has(field.id)}
                      onApprove={(on) =>
                        setApproved((prev) => {
                          const next = new Set(prev);
                          if (on) next.add(field.id);
                          else next.delete(field.id);
                          return next;
                        })
                      }
                      onRemap={(key) => {
                        setOverrides((prev) => ({ ...prev, [field.id]: key === '' ? null : key }));
                        setApproved((prev) => {
                          const next = new Set(prev);
                          next.delete(field.id);
                          return next;
                        });
                      }}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

interface RowProps {
  field: FormField;
  mapping: FieldMapping;
  result?: FillResult;
  issues?: string[];
  override?: string;
  approved: boolean;
  onApprove: (on: boolean) => void;
  onRemap: (key: string) => void;
}

function FieldRow({ field, mapping, result, issues, override, approved, onApprove, onRemap }: RowProps) {
  const selected = override ?? mapping.canonicalField ?? '';
  const isAnswer = selected.startsWith('answer.');
  const shown = result?.status === 'filled' ? 'Filled' : result?.status === 'failed' ? 'Failed' : result?.status === 'skipped' ? 'Skipped' : '';
  return (
    <tr data-testid={`row-${field.name || field.id}`}>
      <td style={{ width: '45%' }}>
        <div>
          {field.label || field.name || '(unlabeled)'}
          {field.required && <span className="req"> *</span>}
        </div>
        <div className="muted small">{field.type}</div>
      </td>
      <td>
        <select
          aria-label={`Map ${field.label || field.name}`}
          value={selected}
          onChange={(e) => onRemap(e.target.value)}
          style={{ width: '100%' }}
        >
          <option value="">{mapping.canonicalField === null && override === undefined ? 'Not matched' : 'Leave to me'}</option>
          {isAnswer && <option value={selected}>Saved answer</option>}
          {CANONICAL_FIELDS.map((def) => (
            <option key={def.key} value={def.key}>{def.label}</option>
          ))}
        </select>
        <div className="row small" style={{ marginTop: 4 }}>
          <span className={`chip ${mapping.action}`} title={mapping.reason}>
            {ACTION_LABEL[mapping.action]}
            {mapping.canonicalField && mapping.confidence > 0 ? ` ${Math.round(mapping.confidence * 100)}%` : ''}
          </span>
          {shown && <span className={`chip ${result?.status === 'failed' ? 'error' : 'autofill'}`}>{shown}{result?.status === 'filled' && !result.verified ? ' (unverified)' : ''}</span>}
        </div>
        <div className="muted small value">{mapping.display ?? mapping.reason}</div>
        {mapping.action === 'confirm' && mapping.value && (
          <label className="field check small">
            <input type="checkbox" checked={approved} onChange={(e) => onApprove(e.target.checked)} />
            <span style={{ margin: 0 }}>Approve and fill</span>
          </label>
        )}
        {result?.reason && <div className="small" style={{ color: 'var(--danger)' }}>{result.reason}</div>}
        {issues?.map((message) => (
          <div key={message} className="small" style={{ color: 'var(--danger)' }}>{message}</div>
        ))}
      </td>
    </tr>
  );
}
