import { mkdir, writeFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import fieldCases from './fields.json';
import optionCases from './options.json';
import resumes from './resumes.json';
import { rankMatches, THRESHOLDS } from '../../src/core/field-mapper';
import type { FieldType } from '../../src/core/types';
import { ParsedResumeSchema, SYSTEM_PROMPT } from '../../src/documents/llm-resume-parser';
import { mapFieldWithLlm, pickOptionWithLlm } from '../../src/llm/field-tasks';
import {
  createAzureProvider,
  createOllamaProvider,
  generateStructured,
  StructuredGenerationError,
  type LlmProvider,
  type StructuredResult,
  type Usage,
} from '../../src/llm/provider';
import type { BenchModelResult, BenchReport, BenchTaskResult } from '../../src/llm/benchmark-report';
import { field, options } from '../unit/helpers';

interface ResumeCase {
  text: string;
  expected: { firstName: string; lastName: string; email: string; skill: string; employer: string };
}
interface FieldCase {
  label: string;
  type: FieldType;
  placeholder?: string;
  expected: string | null;
}
interface OptionCase {
  label: string;
  profileValue: string;
  options: string[];
  expected: string;
}

interface ModelConfig {
  label: string;
  local?: boolean;
  provider?: LlmProvider;
  notRun?: string;
  inputPrice?: number;
  outputPrice?: number;
}

interface TaskMetrics {
  task: string;
  json: boolean;
  success: number;
  total: number;
  firstValid: number;
  finalValid: number;
  latencies: number[];
  firstTokens: number[];
  usage: Usage;
  failures: string[];
}

interface ModelMetrics {
  config: ModelConfig;
  tasks: TaskMetrics[];
  error?: string;
}

const RESUMES = resumes as ResumeCase[];
const FIELDS = fieldCases as FieldCase[];
const OPTIONS = optionCases as OptionCase[];
const REPEATS = Math.max(1, Math.floor(Number(process.env.BENCH_REPEATS)) || 1);
const OLLAMA_URL = process.env.OLLAMA_BASE_URL || 'http://localhost:11434';
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'llama3.2:latest';

function priceEnv(name: string): number | undefined {
  const value = Number(process.env[name]);
  return process.env[name] && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function modelConfigs(): ModelConfig[] {
  const key = process.env.AZURE_OPENAI_API_KEY ?? '';
  const resource = process.env.AZURE_OPENAI_RESOURCE ?? '';
  const azure = 'Azure OpenAI / gpt-4o-mini';
  return [
    key && resource
      ? {
          label: azure,
          provider: createAzureProvider({ apiKey: key, region: resource }),
          inputPrice: priceEnv('AZURE_INPUT_USD_PER_1M'),
          outputPrice: priceEnv('AZURE_OUTPUT_USD_PER_1M'),
        }
      : { label: azure, notRun: 'missing AZURE_OPENAI_API_KEY or AZURE_OPENAI_RESOURCE' },
    {
      label: `Ollama / ${OLLAMA_MODEL}`,
      local: true,
      provider: createOllamaProvider({ baseUrl: OLLAMA_URL, model: OLLAMA_MODEL }),
    },
  ];
}

function newTask(task: string, json: boolean): TaskMetrics {
  return {
    task, json, success: 0, total: 0, firstValid: 0, finalValid: 0,
    latencies: [], firstTokens: [], usage: { inputTokens: 0, outputTokens: 0 }, failures: [],
  };
}

function addUsage(task: TaskMetrics, usage: Usage): void {
  task.usage.inputTokens += usage.inputTokens;
  task.usage.outputTokens += usage.outputTokens;
}

async function runJson<T>(
  task: TaskMetrics,
  call: () => Promise<StructuredResult<T>>,
  isCorrect: (data: T) => boolean,
): Promise<void> {
  task.total += 1;
  try {
    const result = await call();
    task.firstValid += Number(result.firstAttemptValid);
    task.finalValid += 1;
    task.success += Number(isCorrect(result.data));
    task.latencies.push(result.latencyMs);
    addUsage(task, result.usage);
  } catch (error) {
    if (!(error instanceof StructuredGenerationError)) throw error;
    task.firstValid += Number(error.firstAttemptValid);
    task.latencies.push(error.latencyMs);
    addUsage(task, error.usage);
    task.failures.push('schema invalid after retry');
  }
}

function isResumeCorrect(data: z.infer<typeof ParsedResumeSchema>, expected: ResumeCase['expected']): boolean {
  return data.firstName === expected.firstName
    && data.lastName === expected.lastName
    && data.email.toLowerCase() === expected.email
    && data.skills.some((skill) => skill.toLowerCase() === expected.skill.toLowerCase())
    && data.employment.some((job) => job.employer.toLowerCase().includes(expected.employer.toLowerCase()));
}

const DRAFT_PROMPT = [
  'Write a concise, specific cover letter using only the supplied candidate facts. Return plain text, no markdown heading.',
  'Job: Software Engineer, Platform Reliability at Example Cloud.',
  'Candidate: Jordan Lee; 5 years building TypeScript and PostgreSQL services; led reliability improvements at Northstar Labs.',
].join('\n\n');

async function benchmarkModel(config: ModelConfig): Promise<ModelMetrics> {
  const metrics: ModelMetrics = { config, tasks: [] };
  const provider = config.provider;
  if (!provider) return metrics;

  // Load the model before timing so first-call load time doesn't skew latency.
  await provider.streamText('Reply with OK.', () => undefined).catch(() => undefined);

  const resume = newTask('1. Resume extraction', true);
  const mapping = newTask('2. Field mapping', true);
  const picking = newTask('3. Option picking', true);
  const draft = newTask('4. Cover-letter draft (stream)', false);
  metrics.tasks.push(resume, mapping, picking, draft);

  try {
    for (let run = 0; run < REPEATS; run++) {
      for (const sample of RESUMES) {
        const prompt = `${SYSTEM_PROMPT}\n\nResume:\n${sample.text}`;
        await runJson(resume, () => generateStructured(provider, ParsedResumeSchema, prompt), (data) =>
          isResumeCorrect(data, sample.expected));
      }
      for (const sample of FIELDS) {
        const input = field({ label: sample.label, type: sample.type, placeholder: sample.placeholder ?? '' });
        await runJson(mapping, () => mapFieldWithLlm(provider, input), (data) => data === sample.expected);
      }
      for (const sample of OPTIONS) {
        const input = { label: sample.label, profileValue: sample.profileValue, options: options(...sample.options) };
        await runJson(picking, () => pickOptionWithLlm(provider, input), (data) => data.label === sample.expected);
      }
      draft.total += 1;
      let text = '';
      const stats = await provider.streamText(DRAFT_PROMPT, (token) => { text += token; });
      draft.success += Number(text.trim().length >= 80);
      draft.latencies.push(stats.latencyMs);
      if (stats.timeToFirstTokenMs !== null) draft.firstTokens.push(stats.timeToFirstTokenMs);
      addUsage(draft, stats.usage);
    }
  } catch (error) {
    metrics.error = error instanceof Error ? error.message : String(error);
  }
  return metrics;
}

function ruleBasedBaseline(): TaskMetrics {
  const task = newTask('2. Field mapping', false);
  for (const sample of FIELDS) {
    const input = field({ label: sample.label, type: sample.type, placeholder: sample.placeholder ?? '' });
    const started = performance.now();
    const top = rankMatches(input)[0];
    task.latencies.push(performance.now() - started);
    task.total += 1;
    const key = top && top.confidence >= THRESHOLDS.review ? top.key : null;
    task.success += Number(key === sample.expected);
  }
  return task;
}

function pct(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)]!;
}

function percentile(values: number[], p: number): string {
  const value = pct(values, p);
  if (value === null) return '—';
  return value < 10 ? `${value.toFixed(1)} ms` : `${Math.round(value)} ms`;
}

function costUsd(config: ModelConfig | undefined, usage: Usage): number | null {
  if (!config || config.local) return 0;
  if (config.inputPrice === undefined || config.outputPrice === undefined) return null;
  return (usage.inputTokens * config.inputPrice + usage.outputTokens * config.outputPrice) / 1_000_000;
}

const TASK_DESCRIPTIONS = [
  { id: '1', name: 'Resume extraction', description: `${RESUMES.length} resumes to structured profile JSON; exact name, email, skill and employer must match.` },
  { id: '2', name: 'Field mapping', description: `${FIELDS.length} form-field labels to a canonical profile key, or "none" for open-ended questions.` },
  { id: '3', name: 'Option picking', description: `${OPTIONS.length} dropdown/radio choices matched to a profile value.` },
  { id: '4', name: 'Cover-letter draft', description: 'One streamed draft; passes at 80+ characters.' },
];

function toTaskResult(task: TaskMetrics, config?: ModelConfig): BenchTaskResult {
  const kind = task.json ? 'json' : config ? 'stream' : 'rules';
  return {
    id: task.task.charAt(0),
    name: task.task.replace(/^\d\.\s*/, '').replace(/ \(stream\)$/, ''),
    kind,
    success: task.success,
    total: task.total,
    firstPassValid: task.json ? task.firstValid : null,
    finalValid: task.json ? task.finalValid : null,
    p50Ms: pct(task.latencies, 0.5),
    p95Ms: pct(task.latencies, 0.95),
    ttftMs: pct(task.firstTokens, 0.5),
    inputTokens: task.usage.inputTokens,
    outputTokens: task.usage.outputTokens,
    costUsd: costUsd(config, task.usage),
    note: [...new Set(task.failures)].join('; '),
  };
}

function toReport(results: ModelMetrics[]): BenchReport {
  const models: BenchModelResult[] = results.map((model) => ({
    label: model.config.label,
    provider: model.config.local ? 'ollama' : 'azure',
    status: model.config.notRun ? 'not-run' : model.error ? 'error' : 'ok',
    note: model.config.notRun ?? model.error ?? '',
    local: !!model.config.local,
    tasks: model.tasks.map((task) => toTaskResult(task, model.config)),
  }));
  models.push({
    label: 'Rule-based mapper (no LLM)',
    provider: 'rules',
    status: 'ok',
    note: 'Current autofill behaviour, shown as the Field mapping baseline.',
    local: true,
    tasks: [toTaskResult(ruleBasedBaseline())],
  });
  return {
    runDate: new Date().toISOString(),
    repeats: REPEATS,
    temperature: 0,
    taskDescriptions: TASK_DESCRIPTIONS,
    models,
  };
}

function cost(config: ModelConfig | undefined, usage: Usage): string {
  if (!config || config.local) return '$0 (local)';
  if (config.inputPrice === undefined || config.outputPrice === undefined) return 'unpriced';
  const usd = (usage.inputTokens * config.inputPrice + usage.outputTokens * config.outputPrice) / 1_000_000;
  return `$${usd.toFixed(5)}`;
}

function row(label: string, task: TaskMetrics, config?: ModelConfig): string {
  const json = task.json ? `${task.firstValid}/${task.total} first-pass; ${task.finalValid}/${task.total} final` : '—';
  const notes = task.failures.length > 0 ? [...new Set(task.failures)].join('; ') : '—';
  return `| ${label} | ${task.task} | ${task.success}/${task.total} | ${json} | ${percentile(task.latencies, 0.5)} | ${percentile(task.latencies, 0.95)} | ${percentile(task.firstTokens, 0.5)} | ${cost(config, task.usage)} | ${notes} |`;
}

function table(results: ModelMetrics[]): string {
  const rows: string[] = [];
  for (const model of results) {
    if (model.config.notRun) {
      rows.push(`| ${model.config.label} | all | not run | — | — | — | — | — | ${model.config.notRun} |`);
      continue;
    }
    for (const task of model.tasks) {
      const rowText = row(model.config.label, task, model.config);
      rows.push(model.error ? rowText.replace(/ \|$/, ` ${model.error} |`) : rowText);
    }
  }
  rows.push(row('Rule-based mapper (no LLM)', ruleBasedBaseline()));
  return [
    '| Model | Task | Successful | Valid JSON | p50 latency | p95 latency | p50 TTFT | Cost | Notes |',
    '|---|---|---:|---|---:|---:|---:|---:|---|',
    ...rows,
  ].join('\n');
}

describe('LLM baseline benchmark', () => {
  it('runs all four tasks on both configured models', async () => {
    const results: ModelMetrics[] = [];
    for (const config of modelConfigs()) results.push(await benchmarkModel(config));
    const report = [
      '# LLM baseline results',
      '',
      `Run date: ${new Date().toISOString()}; repeats per case: ${REPEATS}; temperature 0.`,
      '',
      `Tasks: (1) ${RESUMES.length} synthetic resume extractions (exact name/email/skill/employer); (2) ${FIELDS.length} form-field labels mapped to a canonical profile key or none; (3) ${OPTIONS.length} dropdown/radio option picks from a profile value; (4) one streamed cover-letter draft (80+ characters).`,
      'Tasks 2 and 3 are benchmark-only helpers (`src/llm/field-tasks.ts`); the autofill flow still uses the rule-based mapper.',
      '',
      table(results),
      '',
      'Azure cost is priced only when `AZURE_INPUT_USD_PER_1M` and `AZURE_OUTPUT_USD_PER_1M` are set; otherwise it is marked unpriced. Ollama API usage has no provider charge. The rule-based row shows mapping accuracy at the review threshold.',
      '',
    ].join('\n');
    await mkdir('bench', { recursive: true });
    await writeFile('bench/results.md', report, 'utf8');
    await writeFile('bench/results.json', `${JSON.stringify(toReport(results), null, 2)}\n`, 'utf8');

    expect(results.some((result) => !result.config.notRun)).toBe(true);
    for (const result of results) {
      if (result.error) throw new Error(`${result.config.label} benchmark failed: ${result.error}`);
    }
  }, 1_800_000);
});
