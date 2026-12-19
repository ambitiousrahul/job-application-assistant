import { useCallback, useEffect, useState } from 'react';
import { EMPTY_LLM_SETTINGS, type LlmSettings, type ProviderSelection } from '../../../src/llm/provider';
import type { AppStorage } from '../../../src/storage/app-storage';
import { Banner } from '../components/ui';

const ALL_SITES = { origins: ['https://*/*'] };

export function SettingsTab({ storage, onReset }: { storage: AppStorage; onReset: () => void }) {
  const [allSites, setAllSites] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [message, setMessage] = useState('');
  const [llm, setLlm] = useState<LlmSettings>(EMPTY_LLM_SETTINGS);
  useEffect(() => {
    void storage.settings.getLlmSettings().then(setLlm);
  }, [storage]);
  async function saveLlmSettings() {
    try {
      await storage.settings.setLlmSettings(llm);
      setMessage('AI settings saved.');
    } catch (error) {
      setMessage(error instanceof Error ? `Could not save AI settings: ${error.message}` : 'Could not save AI settings.');
    }
  }

  const refresh = useCallback(async () => setAllSites(await chrome.permissions.contains(ALL_SITES)), []);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function toggleAllSites() {
    // permissions.request must run straight from the click handler to count as a user gesture.
    if (allSites) await chrome.permissions.remove(ALL_SITES);
    else if (!(await chrome.permissions.request(ALL_SITES))) setMessage('Permission was not granted.');
    await refresh();
  }

  return (
    <div className="stack">
      <div className="card stack">
        <h2>Page access</h2>
        <p className="muted">
          By default the assistant reads a page only after you click its toolbar icon on that tab. Allow all sites to skip that step.
        </p>
        <p>
          Status: <strong>{allSites ? 'All HTTPS sites allowed' : 'On demand (activeTab)'}</strong>
        </p>
        <button className="btn" onClick={toggleAllSites}>{allSites ? 'Revoke access to all sites' : 'Allow on all sites'}</button>
        {message && <Banner kind="warn">{message}</Banner>}
      </div>

      <div className="card stack">
        <h2>AI providers</h2>
        <p className="muted">
          Resume text and draft context go to the selected provider. Credentials are encrypted in your vault. If parsing fails, the local parser is used.
        </p>
        <label className="field">
          <span>Provider</span>
          <select value={llm.provider} onChange={(e) => setLlm({ ...llm, provider: e.target.value as ProviderSelection })}>
            <option value="auto">Auto (OpenAI → Azure → Gemini)</option>
            <option value="openai">OpenAI</option>
            <option value="azure">Azure OpenAI</option>
            <option value="gemini">Gemini Flash</option>
            <option value="ollama">Ollama (local)</option>
          </select>
        </label>
        <p className="muted">OpenAI</p>
        <input type="password" value={llm.openAiKey} placeholder="sk-..." autoComplete="off"
          onChange={(e) => setLlm({ ...llm, openAiKey: e.target.value })} />
        <p className="muted">Azure OpenAI (deployment: gpt-4o-mini)</p>
        <input type="password" value={llm.azure.apiKey} placeholder="Azure key" autoComplete="off"
          onChange={(e) => setLlm({ ...llm, azure: { ...llm.azure, apiKey: e.target.value } })} />
        <input value={llm.azure.region} placeholder="Azure resource name, e.g. my-openai"
          onChange={(e) => setLlm({ ...llm, azure: { ...llm.azure, region: e.target.value } })} />
        <p className="muted">Gemini Flash</p>
        <input type="password" value={llm.gemini.apiKey} placeholder="Gemini API key" autoComplete="off"
          onChange={(e) => setLlm({ ...llm, gemini: { ...llm.gemini, apiKey: e.target.value } })} />
        <input value={llm.gemini.model} placeholder="gemini-2.5-flash"
          onChange={(e) => setLlm({ ...llm, gemini: { ...llm.gemini, model: e.target.value } })} />
        <p className="muted">Ollama (local)</p>
        <input value={llm.ollama.baseUrl} placeholder="http://localhost:11434"
          onChange={(e) => setLlm({ ...llm, ollama: { ...llm.ollama, baseUrl: e.target.value } })} />
        <input value={llm.ollama.model} placeholder="llama3.2:latest"
          onChange={(e) => setLlm({ ...llm, ollama: { ...llm.ollama, model: e.target.value } })} />
        <p className="muted small">Ollama may require `OLLAMA_ORIGINS=chrome-extension://*` before restarting Ollama.</p>
        <button className="btn" onClick={() => void saveLlmSettings()}>Save AI settings</button>
        {message && <Banner kind={message.startsWith('Could not') ? 'error' : 'ok'}>{message}</Banner>}
      </div>

      <div className="card stack">
        <h2>Privacy</h2>
        <p className="muted">
          Profile and documents stay encrypted on this device. AI requests send only the context needed for the selected feature to its configured provider; Ollama can run locally. Nothing is submitted for you.
        </p>
      </div>

      <div className="card stack">
        <h2>Reset</h2>
        <p className="muted">Deletes the vault, profile, resumes and answers from this browser. This cannot be undone.</p>
        {confirmReset ? (
          <div className="row">
            <button
              className="btn danger"
              onClick={async () => {
                await storage.vault.reset();
                setConfirmReset(false);
                onReset();
              }}
            >
              Yes, delete everything
            </button>
            <button className="btn" onClick={() => setConfirmReset(false)}>Cancel</button>
          </div>
        ) : (
          <button className="btn danger" onClick={() => setConfirmReset(true)}>Reset vault…</button>
        )}
      </div>
    </div>
  );
}
