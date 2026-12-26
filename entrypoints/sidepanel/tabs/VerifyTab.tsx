import { useEffect, useRef, useState } from 'react';
import { MAX_STEPS, runAgent, type AgentEvent, type Step } from '../../../src/agent/loop';
import type { ToolDeps } from '../../../src/agent/tools';
import { configuredProviders } from '../../../src/llm/provider';
import { resolveTargetTab } from '../../../src/messaging/client';
import type { AppStorage } from '../../../src/storage/app-storage';
import { Banner } from '../components/ui';

type Pending = { text: string } | null;

function useElapsed(active: boolean): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    setSeconds(0);
    if (!active) return;
    const id = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [active]);
  return seconds;
}

export function VerifyTab({ storage }: { storage: AppStorage }) {
  const [steps, setSteps] = useState<Step[]>([]);
  const [event, setEvent] = useState<AgentEvent | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const abort = useRef<AbortController | null>(null);
  const waitingForLlm = running && event?.type === 'thinking';
  const elapsed = useElapsed(waitingForLlm);

  async function start() {
    setError('');
    setSteps([]);
    const providers = configuredProviders(await storage.settings.getLlmSettings());
    const [provider] = providers;
    if (!provider) {
      setError('No AI provider is configured. Add one in the Settings tab first.');
      return;
    }
    const tab = await resolveTargetTab();
    if (!tab) {
      setError('No active browser tab found. Open a job posting and try again.');
      return;
    }
    const deps: ToolDeps = {
      profile: () => storage.profile.load(),
      applications: () => storage.applications.list(),
      readPage: async () => {
        const [res] = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: () => ({ title: document.title, url: location.href, text: document.body?.innerText.slice(0, 4000) ?? '' }),
        });
        if (!res?.result) throw new Error('Could not read this page. Chrome blocks extension pages and some protected sites.');
        return res.result;
      },
    };

    const controller = new AbortController();
    abort.current = controller;
    setRunning(true);
    try {
      await runAgent({
        provider,
        deps,
        query: 'Check the job posting in my active tab.',
        signal: controller.signal,
        onEvent: (e) => {
          setEvent(e);
          if (e.type === 'step') setSteps((prev) => [...prev, e.step]);
        },
      });
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'The agent failed.');
    } finally {
      setRunning(false);
      setEvent(null);
    }
  }

  const pending: Pending = !running || !event
    ? null
    : event.type === 'thinking'
      ? {
          text: `Waiting for the AI to respond… (step ${event.round} of ${MAX_STEPS})${elapsed >= 10 ? ' Still waiting, local models can take a while.' : ''}`,
        }
      : event.type === 'running_tool'
        ? { text: `Running ${event.tool}…` }
        : null;

  return (
    <div>
      <p className="muted">An agent that reads the job in your active tab, checks it against your profile and history, and shows every step it takes.</p>
      <div className="row" style={{ marginBottom: 10 }}>
        <button className="btn primary" disabled={running} onClick={() => void start()}>
          Verify this job
        </button>
        {running && <button className="btn" onClick={() => abort.current?.abort()}>Cancel</button>}
      </div>
      {error && <Banner kind="error">{error}</Banner>}

      {steps.map((s) =>
        s.kind === 'tool' ? (
          <div className="card" key={s.round}>
            <strong>Step {s.round}</strong>
            <p className="muted small" style={{ margin: '4px 0' }}>{s.thought}</p>
            <div className="small"><code>{s.tool}({JSON.stringify(s.args)})</code></div>
            <pre className={`agent-result${s.isError ? ' error' : ''}`}>{s.result}</pre>
          </div>
        ) : (
          <div className="card agent-final" key={s.round}>
            <strong>Verdict</strong>
            <p style={{ whiteSpace: 'pre-wrap', margin: '6px 0 0' }}>{s.answer}</p>
          </div>
        ),
      )}

      {pending && (
        <div className="card row" role="status">
          <span className="spinner" aria-hidden />
          <span className="muted">{pending.text}</span>
        </div>
      )}
    </div>
  );
}
