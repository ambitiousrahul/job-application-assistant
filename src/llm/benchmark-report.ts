export interface BenchTaskResult {
  id: string;
  name: string;
  kind: 'json' | 'stream' | 'rules';
  success: number;
  total: number;
  firstPassValid: number | null;
  finalValid: number | null;
  p50Ms: number | null;
  p95Ms: number | null;
  ttftMs: number | null;
  inputTokens: number;
  outputTokens: number;
  costUsd: number | null;
  note: string;
}

export interface BenchModelResult {
  label: string;
  provider: 'azure' | 'ollama' | 'rules';
  status: 'ok' | 'not-run' | 'error';
  note: string;
  local: boolean;
  tasks: BenchTaskResult[];
}

export interface BenchReport {
  runDate: string;
  repeats: number;
  temperature: number;
  taskDescriptions: Array<{ id: string; name: string; description: string }>;
  models: BenchModelResult[];
}
