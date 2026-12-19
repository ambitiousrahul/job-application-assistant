import { afterEach, describe, expect, it, vi } from 'vitest';
import { createOpenAIProvider, createOllamaProvider, generateStructured } from '../../src/llm/provider';
import { z } from 'zod';

afterEach(() => vi.unstubAllGlobals());

describe('structured LLM responses', () => {
  it('retries once with the validation error and returns validated JSON', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: '{}' } }] })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: '{"name":"Asha"}' } }] })));
    vi.stubGlobal('fetch', fetchMock);
    const provider = createOpenAIProvider('test-key');

    const result = await generateStructured(provider, z.object({ name: z.string() }).strict(), 'extract');

    expect(result.data).toEqual({ name: 'Asha' });
    expect(result.attempts).toBe(2);
    expect(result.firstAttemptValid).toBe(false);
    const firstBody = JSON.parse(fetchMock.mock.calls[0]![1]!.body as string);
    expect(firstBody.response_format).toMatchObject({ type: 'json_schema', json_schema: { strict: true } });
    const retryBody = JSON.parse(fetchMock.mock.calls[1]![1]!.body as string);
    expect(retryBody.messages[0].content).toContain('name: Invalid input');
  });

  it('fails after the single retry if returned JSON remains invalid', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn()
        .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: 'not json' } }] })))
        .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: 'not json' } }] }))),
    );
    await expect(
      generateStructured(createOpenAIProvider('test-key'), z.object({ name: z.string() }), 'extract'),
    ).rejects.toThrow(/after retry/);
  });
});

describe('streaming providers', () => {
  it('parses Ollama NDJSON chunks and captures final usage', async () => {
    const chunks = [
      '{"message":{"content":"Hello "},"done":false}\n',
      '{"message":{"content":"world"},"done":false}\n',
      '{"done":true,"prompt_eval_count":12,"eval_count":4}\n',
    ];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(chunks.join(''))));
    const tokens: string[] = [];

    const stats = await createOllamaProvider({ baseUrl: 'http://localhost:11434', model: 'llama3.2:latest' })
      .streamText('draft', (token) => tokens.push(token));

    expect(tokens).toEqual(['Hello ', 'world']);
    expect(stats.usage).toEqual({ inputTokens: 12, outputTokens: 4 });
    expect(stats.timeToFirstTokenMs).not.toBeNull();
  });

  it('uses Ollama schema-constrained, non-streaming mode for JSON generation', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ message: { content: '{"name":"Asha"}' } })),
    );
    vi.stubGlobal('fetch', fetchMock);
    await createOllamaProvider({ baseUrl: 'http://localhost:11434', model: 'llama3.2:latest' })
      .generateJson('extract', { type: 'object' });

    const body = JSON.parse(fetchMock.mock.calls[0]![1]!.body as string);
    expect(body).toMatchObject({ stream: false, format: { type: 'object' } });
  });

  it('parses OpenAI server-sent event chunks', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('data: {"choices":[{"delta":{"content":"Hello"}}]}\n\ndata: [DONE]\n'),
      ),
    );
    const tokens: string[] = [];

    await createOpenAIProvider('test-key').streamText('draft', (token) => tokens.push(token));

    expect(tokens).toEqual(['Hello']);
  });
});
