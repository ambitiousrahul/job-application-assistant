import report from '../../bench/results.json';
import type { BenchModelResult, BenchReport, BenchTaskResult } from '../../src/llm/benchmark-report';

const data = report as BenchReport;

const pct = (n: number, d: number) => (d === 0 ? 0 : Math.round((n / d) * 100));

function ms(value: number | null): string {
  if (value === null) return '—';
  if (value < 10) return `${value.toFixed(1)} ms`;
  return value >= 1000 ? `${(value / 1000).toFixed(1)} s` : `${Math.round(value)} ms`;
}

function usd(value: number | null, local: boolean): string {
  if (local) return '$0';
  if (value === null) return 'Unpriced';
  return value < 0.01 ? `$${value.toFixed(4)}` : `$${value.toFixed(2)}`;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
}

interface Summary {
  accuracy: number;
  firstPassJson: number | null;
  finalJson: number | null;
  latencyMs: number | null;
  cost: number | null;
  passed: number;
  total: number;
}

function summarize(model: BenchModelResult): Summary {
  const passed = model.tasks.reduce((s, t) => s + t.success, 0);
  const total = model.tasks.reduce((s, t) => s + t.total, 0);
  const json = model.tasks.filter((t) => t.kind === 'json');
  const jsonTotal = json.reduce((s, t) => s + t.total, 0);
  const costs = model.tasks.map((t) => t.costUsd);
  return {
    accuracy: pct(passed, total),
    firstPassJson: jsonTotal ? pct(json.reduce((s, t) => s + (t.firstPassValid ?? 0), 0), jsonTotal) : null,
    finalJson: jsonTotal ? pct(json.reduce((s, t) => s + (t.finalValid ?? 0), 0), jsonTotal) : null,
    latencyMs: median(model.tasks.map((t) => t.p50Ms).filter((v): v is number => v !== null)),
    cost: costs.some((c) => c === null) ? null : costs.reduce<number>((s, c) => s + (c ?? 0), 0),
    passed,
    total,
  };
}

function tone(accuracy: number): string {
  return accuracy >= 90 ? 'good' : accuracy >= 70 ? 'ok' : 'bad';
}

function headline(models: BenchModelResult[]): { title: string; detail: string } {
  const ran = models.filter((m) => m.provider !== 'rules' && m.status === 'ok');
  const pending = models.filter((m) => m.provider !== 'rules' && m.status !== 'ok');
  if (ran.length === 0) return { title: 'No model has been benchmarked yet', detail: 'Run npm run bench to generate results.' };
  const ranked = ran.map((m) => ({ m, s: summarize(m) })).sort((a, b) => b.s.accuracy - a.s.accuracy || (a.s.latencyMs ?? 0) - (b.s.latencyMs ?? 0));
  const best = ranked[0]!;
  const gap = pending.length > 0 ? ` ${pending.map((p) => p.label).join(', ')} not yet run, so no head-to-head comparison is available.` : '';
  return {
    title: ran.length > 1 ? `${best.m.label} leads on accuracy` : `${best.m.label}: ${best.s.accuracy}% of tasks passed`,
    detail: `${best.s.passed} of ${best.s.total} checks passed${best.s.firstPassJson !== null ? `, ${best.s.firstPassJson}% valid JSON on first try` : ''}.${gap}`,
  };
}

function Bar({ value, tone: t }: { value: number; tone: string }) {
  return (
    <div className="bar" role="img" aria-label={`${value}%`}>
      <div className={`bar-fill ${t}`} style={{ width: `${value}%` }} />
    </div>
  );
}

function ModelCard({ model }: { model: BenchModelResult }) {
  if (model.status !== 'ok') {
    return (
      <section className={`card model ${model.provider}`}>
        <h2>{model.label}</h2>
        <span className="pill pending">Not run</span>
        <p className="muted">{model.note}</p>
        <p className="muted small">Add credentials to <code>.env.local</code> (see <code>.env.example</code>) and run <code>npm run bench</code>.</p>
      </section>
    );
  }
  const s = summarize(model);
  return (
    <section className={`card model ${model.provider}`}>
      <h2>{model.label}</h2>
      <span className="pill">{model.local ? 'Local · free' : 'Cloud'}</span>
      <div className="kpis">
        <div className="kpi">
          <span className="kpi-label">Task success</span>
          <span className={`kpi-value ${tone(s.accuracy)}`}>{s.accuracy}%</span>
          <Bar value={s.accuracy} tone={tone(s.accuracy)} />
          <span className="kpi-sub">{s.passed}/{s.total} checks</span>
        </div>
        <div className="kpi">
          <span className="kpi-label">Valid JSON (first try)</span>
          <span className={`kpi-value ${tone(s.firstPassJson ?? 0)}`}>{s.firstPassJson ?? '—'}%</span>
          <Bar value={s.firstPassJson ?? 0} tone={tone(s.firstPassJson ?? 0)} />
          <span className="kpi-sub">{s.finalJson ?? '—'}% after one retry</span>
        </div>
        <div className="kpi">
          <span className="kpi-label">Typical latency</span>
          <span className="kpi-value">{ms(s.latencyMs)}</span>
          <span className="kpi-sub">median across tasks</span>
        </div>
        <div className="kpi">
          <span className="kpi-label">Total cost</span>
          <span className="kpi-value">{usd(s.cost, model.local)}</span>
          <span className="kpi-sub">{model.local ? 'runs on this machine' : 'for this run'}</span>
        </div>
      </div>
    </section>
  );
}

function Cell({ task, model }: { task?: BenchTaskResult; model: BenchModelResult }) {
  if (model.status !== 'ok' || !task) return <td className="cell na">{model.status === 'ok' ? '—' : 'Not run'}</td>;
  const accuracy = pct(task.success, task.total);
  return (
    <td className="cell">
      <div className="cell-top">
        <strong className={tone(accuracy)}>{accuracy}%</strong>
        <span className="muted small">{task.success}/{task.total}</span>
      </div>
      <Bar value={accuracy} tone={tone(accuracy)} />
      <div className="cell-meta">
        <span>{ms(task.p50Ms)}</span>
        {task.kind === 'json' && <span>JSON {pct(task.firstPassValid ?? 0, task.total)}%</span>}
        {task.kind === 'stream' && <span>1st token {ms(task.ttftMs)}</span>}
      </div>
    </td>
  );
}

function Matrix({ models }: { models: BenchModelResult[] }) {
  return (
    <section className="card">
      <h2>Results by task</h2>
      <table className="matrix">
        <thead>
          <tr>
            <th>Task</th>
            {models.map((m) => <th key={m.label} className={m.provider}>{m.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {data.taskDescriptions.map((desc) => (
            <tr key={desc.id}>
              <th scope="row">
                <span className="task-name">{desc.name}</span>
                <span className="muted small">{desc.description}</span>
              </th>
              {models.map((m) => <Cell key={m.label} model={m} task={m.tasks.find((t) => t.id === desc.id)} />)}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function LatencyChart({ models }: { models: BenchModelResult[] }) {
  const ran = models.filter((m) => m.status === 'ok' && m.provider !== 'rules');
  const max = Math.max(1, ...ran.flatMap((m) => m.tasks.map((t) => t.p95Ms ?? t.p50Ms ?? 0)));
  return (
    <section className="card">
      <h2>Response time</h2>
      <p className="muted small">Solid bar = typical (p50). Lighter extension = slow cases (p95). Shorter is better.</p>
      {data.taskDescriptions.map((desc) => (
        <div key={desc.id} className="lat-group">
          <span className="lat-task">{desc.name}</span>
          {ran.map((m) => {
            const t = m.tasks.find((x) => x.id === desc.id);
            if (!t) return null;
            return (
              <div key={m.label} className="lat-row">
                <span className="lat-model">{m.provider === 'azure' ? 'Azure' : 'Ollama'}</span>
                <div className="lat-track">
                  <div className={`lat-p95 ${m.provider}`} style={{ width: `${((t.p95Ms ?? 0) / max) * 100}%` }} />
                  <div className={`lat-p50 ${m.provider}`} style={{ width: `${((t.p50Ms ?? 0) / max) * 100}%` }} />
                </div>
                <span className="lat-val">{ms(t.p50Ms)}</span>
              </div>
            );
          })}
        </div>
      ))}
    </section>
  );
}

export function App() {
  const hero = headline(data.models);
  const llms = data.models.filter((m) => m.provider !== 'rules');
  const ruleMap = data.models.find((m) => m.provider === 'rules')?.tasks[0];
  const llmMap = llms.find((m) => m.status === 'ok')?.tasks.find((t) => t.id === ruleMap?.id);

  return (
    <main className="page">
      <header className="top">
        <div>
          <h1>LLM Benchmark Report</h1>
          <p className="muted">Job Application Assistant · model comparison on real application tasks</p>
        </div>
        <div className="meta">
          <span>Run {new Date(data.runDate).toLocaleString()}</span>
          <span>{data.repeats}× per case · temperature {data.temperature}</span>
        </div>
      </header>

      <section className="hero">
        <h2>{hero.title}</h2>
        <p>{hero.detail}</p>
        {ruleMap && llmMap && (
          <p className="hero-sub">
            Field mapping: AI {pct(llmMap.success, llmMap.total)}% vs current rule-based {pct(ruleMap.success, ruleMap.total)}% accuracy
            ({ms(llmMap.p50Ms)} vs {ms(ruleMap.p50Ms)} per field).
          </p>
        )}
      </section>

      <div className="models">{llms.map((m) => <ModelCard key={m.label} model={m} />)}</div>
      <Matrix models={data.models} />
      <LatencyChart models={data.models} />

      <footer className="muted small">
        Success = output matches the expected answer. Valid JSON = reply matched the required schema (first try, and after one automatic retry).
        Cost uses token usage × configured Azure prices; local models have no provider charge. Small sample, treat as indicative.
      </footer>
    </main>
  );
}
