import { useCallback, useEffect, useState } from 'react';
import type { ParsedResume } from '../../src/documents/resume-parser';
import { getAppStorage, type AppStorage } from '../../src/storage/app-storage';
import type { VaultStatus } from '../../src/storage/vault';
import { VaultGate } from './components/VaultGate';
import { AnswersTab } from './tabs/AnswersTab';
import { AutofillTab } from './tabs/AutofillTab';
import { ProfileTab } from './tabs/ProfileTab';
import { ResumesTab } from './tabs/ResumesTab';
import { SettingsTab } from './tabs/SettingsTab';
import { VerifyTab } from './tabs/VerifyTab';

const TABS = [
  { id: 'autofill', label: 'Autofill' },
  { id: 'verify', label: 'Verify' },
  { id: 'profile', label: 'Profile' },
  { id: 'resumes', label: 'Resumes' },
  { id: 'answers', label: 'Answers' },
  { id: 'settings', label: 'Settings' },
] as const;

type TabId = (typeof TABS)[number]['id'];

export function App() {
  const [storage, setStorage] = useState<AppStorage | null>(null);
  const [status, setStatus] = useState<VaultStatus | null>(null);
  const [tab, setTab] = useState<TabId>('autofill');
  const [resumeImport, setResumeImport] = useState<ParsedResume | null>(null);

  const goToProfileWithImport = useCallback((parsed: ParsedResume) => {
    setResumeImport(parsed);
    setTab('profile');
  }, []);

  useEffect(() => {
    void getAppStorage().then(setStorage);
  }, []);

  const refresh = useCallback(async () => {
    if (storage) setStatus(await storage.vault.status());
  }, [storage]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!storage || !status) return <div className="content muted">Loading…</div>;
  if (status !== 'unlocked') return <VaultGate vault={storage.vault} status={status} onUnlocked={refresh} />;

  return (
    <div className="app">
      <header className="header">
        <h1>Job Application Assistant</h1>
        <span style={{ display: 'flex', gap: 6 }}>
          <button
            className="btn small"
            onClick={() => chrome.tabs.create({ url: chrome.runtime.getURL('/benchmarks.html') })}
          >
            Benchmarks
          </button>
          <button
            className="btn small"
            onClick={async () => {
              await storage.vault.lock();
              await refresh();
            }}
          >
            Lock
          </button>
        </span>
      </header>
      <nav className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </nav>
      <main className="content">
        {tab === 'autofill' && <AutofillTab storage={storage} onNavigate={setTab} onImportResume={goToProfileWithImport} />}
        {tab === 'verify' && <VerifyTab storage={storage} />}
        {tab === 'profile' && <ProfileTab storage={storage} pendingImport={resumeImport} onImportConsumed={() => setResumeImport(null)} />}
        {tab === 'resumes' && <ResumesTab storage={storage} />}
        {tab === 'answers' && <AnswersTab storage={storage} />}
        {tab === 'settings' && <SettingsTab storage={storage} onReset={refresh} />}
      </main>
    </div>
  );
}
