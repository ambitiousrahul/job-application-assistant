import { z } from 'zod';

export type ProviderId = 'openai' | 'azure' | 'gemini' | 'ollama';
export type ProviderSelection = ProviderId | 'auto';

export interface LlmSettings {
  provider: ProviderSelection;
  openAiKey: string;
  azure: { apiKey: string; region: string };
  gemini: { apiKey: string; model: string };
  ollama: { baseUrl: string; model: string };
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
}

export interface StreamStats {
  usage: Usage;
  latencyMs: number;
  timeToFirstTokenMs: number | null;
}

export interface StructuredResult<T> {
  data: T;
  attempts: number;
  firstAttemptValid: boolean;
  usage: Usage;
  latencyMs: number;
}

export interface StructuredAttemptEvent {
  phase: 'request' | 'response';
  attempt: number;
  prompt: string;
  response?: string;
}

export class StructuredGenerationError extends Error {
  constructor(
    message: string,
    readonly attempts: number,
    readonly firstAttemptValid: boolean,
    readonly usage: Usage,
    readonly latencyMs: number,
  ) {
    super(message);
    this.name = 'StructuredGenerationError';
  }
}

export interface LlmProvider {
  id: ProviderId;
  model: string;
  generateJson(prompt: string, schema: Record<string, unknown>, signal?: AbortSignal): Promise<{ text: string; usage: Usage }>;
  streamText(prompt: string, onToken: (token: string) => void, signal?: AbortSignal): Promise<StreamStats>;
}

const EMPTY_USAGE: Usage = { inputTokens: 0, outputTokens: 0 };
function asNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function usageFromOpenAI(value: unknown): Usage {
  if (!value || typeof value !== 'object') return EMPTY_USAGE;
  const usage = value as Record<string, unknown>;
  return { inputTokens: asNumber(usage.prompt_tokens), outputTokens: asNumber(usage.completion_tokens) };
}

function usageFromGemini(value: unknown): Usage {
  if (!value || typeof value !== 'object') return EMPTY_USAGE;
  const usage = value as Record<string, unknown>;
  return { inputTokens: asNumber(usage.promptTokenCount), outputTokens: asNumber(usage.candidatesTokenCount) };
}

function usageFromOllama(value: unknown): Usage {
  if (!value || typeof value !== 'object') return EMPTY_USAGE;
  const usage = value as Record<string, unknown>;
  return { inputTokens: asNumber(usage.prompt_eval_count), outputTokens: asNumber(usage.eval_count) };
}

function errorText(response: Response, provider: string): Promise<never> {
  return response.text().then((text) => {
    const hint = response.status === 403 && provider === 'Ollama'
      ? ' Check Ollama OLLAMA_ORIGINS includes chrome-extension://*.'
      : '';
    throw new Error(`${provider} request failed (${response.status}): ${text.slice(0, 500)}${hint}`);
  });
}

function jsonSchema(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _schemaVersion, ...result } = z.toJSONSchema(schema, { target: 'draft-7' }) as Record<string, unknown>;
  return result;
}

function geminiSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const union = schema.anyOf;
  if (Array.isArray(union)) {
    const concrete = union.find((entry) => entry && typeof entry === 'object' && (entry as Record<string, unknown>).type !== 'null');
    const nullable = union.some((entry) => entry && typeof entry === 'object' && (entry as Record<string, unknown>).type === 'null');
    if (concrete && nullable) return { ...geminiSchema(concrete as Record<string, unknown>), nullable: true };
  }
  const { $schema: _schemaVersion, additionalProperties: _additionalProperties, anyOf: _union, ...rest } = schema;
  return Object.fromEntries(
    Object.entries(rest).map(([key, value]) => [
      key,
      Array.isArray(value)
        ? value.map((item) => item && typeof item === 'object' ? geminiSchema(item as Record<string, unknown>) : item)
        : value && typeof value === 'object'
          ? geminiSchema(value as Record<string, unknown>)
          : value,
    ]),
  );
}

async function postJson(
  url: string,
  headers: Record<string, string>,
  body: object,
  signal?: AbortSignal,
): Promise<Response> {
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: signal ?? AbortSignal.timeout(90_000),
  });
}

async function readLines(
  body: ReadableStream<Uint8Array>,
  consume: (line: string) => void,
  signal?: AbortSignal,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  const abort = () => void reader.cancel(signal?.reason);
  signal?.addEventListener('abort', abort, { once: true });
  try {
    while (true) {
      const { value, done } = await reader.read();
      pending += decoder.decode(value, { stream: !done });
      const lines = pending.split(/\r?\n/);
      pending = lines.pop() ?? '';
      for (const line of lines) consume(line);
      if (done) break;
    }
    if (pending) consume(pending);
  } finally {
    signal?.removeEventListener('abort', abort);
    reader.releaseLock();
  }
}

function extractText(provider: ProviderId, chunk: Record<string, unknown>): string {
  if (provider === 'ollama') {
    const message = chunk.message as Record<string, unknown> | undefined;
    return typeof message?.content === 'string' ? message.content : '';
  }
  if (provider === 'gemini') {
    const candidates = chunk.candidates as Array<{ content?: { parts?: Array<{ text?: string }> } }> | undefined;
    return candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('') ?? '';
  }
  const choices = chunk.choices as Array<{ delta?: { content?: string } }> | undefined;
  return choices?.[0]?.delta?.content ?? '';
}

function createProvider(
  id: ProviderId,
  model: string,
  send: (prompt: string, schema?: Record<string, unknown>, signal?: AbortSignal) => Promise<Response>,
): LlmProvider {
  return {
    id,
    model,
    async generateJson(prompt, schema, signal) {
      const response = await send(prompt, schema, signal);
      if (!response.ok) return errorText(response, id === 'ollama' ? 'Ollama' : id);
      const payload = (await response.json()) as Record<string, unknown>;
      if (id === 'ollama') {
        const message = payload.message as Record<string, unknown> | undefined;
        if (typeof message?.content !== 'string' || !message.content) throw new Error('Empty Ollama response');
        return { text: message.content, usage: usageFromOllama(payload) };
      }
      if (id === 'gemini') {
        const candidates = payload.candidates as Array<{ content?: { parts?: Array<{ text?: string }> } }> | undefined;
        const text = candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('') ?? '';
        if (!text) throw new Error('Empty Gemini response');
        return { text, usage: usageFromGemini(payload.usageMetadata) };
      }
      const choices = payload.choices as Array<{ message?: { content?: string | Array<{ text?: string }> } }> | undefined;
      const content = choices?.[0]?.message?.content;
      const text = typeof content === 'string' ? content : content?.map((part) => part.text ?? '').join('');
      if (!text) throw new Error(`Empty ${id} response`);
      return { text, usage: usageFromOpenAI(payload.usage) };
    },
    async streamText(prompt, onToken, signal) {
      const started = performance.now();
      let firstTokenAt: number | null = null;
      let usage = EMPTY_USAGE;
      const response = await send(prompt, undefined, signal);
      if (!response.ok) return errorText(response, id === 'ollama' ? 'Ollama' : id);
      if (!response.body) throw new Error(`${id} returned no response stream`);
      await readLines(response.body, (line) => {
        const data = id === 'ollama' ? line : line.startsWith('data:') ? line.slice(5).trim() : '';
        if (!data || data === '[DONE]') return;
        let chunk: Record<string, unknown>;
        try {
          chunk = JSON.parse(data) as Record<string, unknown>;
        } catch {
          return;
        }
        if (id === 'ollama') usage = usageFromOllama(chunk);
        else if (id === 'gemini') usage = usageFromGemini(chunk.usageMetadata);
        else if (chunk.usage) usage = usageFromOpenAI(chunk.usage);
        const token = extractText(id, chunk);
        if (token) {
          firstTokenAt ??= performance.now();
          onToken(token);
        }
      }, signal);
      return {
        usage,
        latencyMs: performance.now() - started,
        timeToFirstTokenMs: firstTokenAt === null ? null : firstTokenAt - started,
      };
    },
  };
}

export function createOpenAIProvider(apiKey: string): LlmProvider {
  const model = 'gpt-4o-mini';
  return createProvider('openai', model, (prompt, schema, signal) =>
    postJson(
      'https://api.openai.com/v1/chat/completions',
      { Authorization: `Bearer ${apiKey}` },
      schema
        ? {
            model,
            temperature: 0,
            response_format: { type: 'json_schema', json_schema: { name: 'response', strict: true, schema } },
            messages: [{ role: 'user', content: prompt }],
          }
        : {
            model,
            temperature: 0,
            stream: true,
            stream_options: { include_usage: true },
            messages: [{ role: 'user', content: prompt }],
          },
      signal,
    ),
  );
}

export function createAzureProvider(config: LlmSettings['azure']): LlmProvider {
  const model = 'gpt-4o-mini';
  const resource = encodeURIComponent(config.region.trim().toLowerCase());
  const url = `https://${resource}.openai.azure.com/openai/deployments/${model}/chat/completions?api-version=2024-10-21`;
  return createProvider('azure', model, (prompt, schema, signal) =>
    postJson(
      url,
      { 'api-key': config.apiKey },
      schema
        ? {
            temperature: 0,
            response_format: { type: 'json_schema', json_schema: { name: 'response', strict: true, schema } },
            messages: [{ role: 'user', content: prompt }],
          }
        : { temperature: 0, stream: true, stream_options: { include_usage: true }, messages: [{ role: 'user', content: prompt }] },
      signal,
    ),
  );
}

export function createGeminiProvider(config: LlmSettings['gemini']): LlmProvider {
  const model = config.model.trim() || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:`;
  return createProvider('gemini', model, (prompt, schema, signal) =>
    postJson(
      `${url}${schema ? 'generateContent' : 'streamGenerateContent?alt=sse'}`,
      { 'x-goog-api-key': config.apiKey },
      {
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        ...(schema
          ? {
              generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: geminiSchema(schema) },
            }
          : { generationConfig: { temperature: 0 } }),
      },
      signal,
    ),
  );
}

export function createOllamaProvider(config: LlmSettings['ollama']): LlmProvider {
  const model = config.model.trim() || 'llama3.2:latest';
  const baseUrl = config.baseUrl.trim().replace(/\/+$/, '') || 'http://localhost:11434';
  return createProvider('ollama', model, (prompt, schema, signal) =>
    postJson(
      `${baseUrl}/api/chat`,
      {},
      {
        model,
        messages: [{ role: 'user', content: prompt }],
        options: { temperature: 0 },
        stream: !schema,
        ...(schema ? { format: schema } : {}),
      },
      signal,
    ),
  );
}

export function configuredProviders(settings: LlmSettings): LlmProvider[] {
  const providers: LlmProvider[] = [];
  const add = (id: ProviderSelection, factory: () => LlmProvider, ready: boolean) => {
    if (ready && (settings.provider === id || (settings.provider === 'auto' && id !== 'ollama'))) providers.push(factory());
  };
  add('openai', () => createOpenAIProvider(settings.openAiKey), !!settings.openAiKey);
  add('azure', () => createAzureProvider(settings.azure), !!settings.azure.apiKey && !!settings.azure.region);
  add('gemini', () => createGeminiProvider(settings.gemini), !!settings.gemini.apiKey);
  add('ollama', () => createOllamaProvider(settings.ollama), !!settings.ollama.model);
  return providers;
}

export async function generateStructured<T>(
  provider: LlmProvider,
  schema: z.ZodType<T>,
  prompt: string,
  signal?: AbortSignal,
  onAttempt?: (event: StructuredAttemptEvent) => void,
): Promise<StructuredResult<T>> {
  const apiSchema = jsonSchema(schema);
  const started = performance.now();
  let firstAttemptValid = false;
  let usage: Usage = EMPTY_USAGE;
  let validationError = '';
  for (let attempt = 1; attempt <= 2; attempt++) {
    const attemptPrompt = attempt === 1
      ? prompt
      : `${prompt}\n\nYour previous response failed validation: ${validationError}\nReturn corrected JSON only.`;
    onAttempt?.({ phase: 'request', attempt, prompt: attemptPrompt });
    const result = await provider.generateJson(attemptPrompt, apiSchema, signal);
    onAttempt?.({ phase: 'response', attempt, prompt: attemptPrompt, response: result.text });
    usage = {
      inputTokens: usage.inputTokens + result.usage.inputTokens,
      outputTokens: usage.outputTokens + result.usage.outputTokens,
    };
    try {
      const parsed = JSON.parse(result.text) as unknown;
      const validated = schema.safeParse(parsed);
      if (!validated.success) throw new Error(validated.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; '));
      firstAttemptValid = attempt === 1;
      return {
        data: validated.data,
        attempts: attempt,
        firstAttemptValid,
        usage,
        latencyMs: performance.now() - started,
      };
    } catch (error) {
      validationError = error instanceof Error ? error.message : String(error);
      if (attempt === 2) {
        throw new StructuredGenerationError(
          `${provider.id} returned invalid JSON after retry: ${validationError}`,
          attempt,
          firstAttemptValid,
          usage,
          performance.now() - started,
        );
      }
    }
  }
  throw new Error('Structured generation did not complete');
}

export const EMPTY_LLM_SETTINGS: LlmSettings = {
  provider: 'auto',
  openAiKey: '',
  azure: { apiKey: '', region: '' },
  gemini: { apiKey: '', model: 'gemini-2.5-flash' },
  ollama: { baseUrl: 'http://localhost:11434', model: 'llama3.2:latest' },
};
