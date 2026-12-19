import { afterEach, describe, expect, it, vi } from 'vitest';
import { CF } from '../../src/core/canonical-fields';
import { mapFieldWithLlm, pickOptionWithLlm } from '../../src/llm/field-tasks';
import { createOpenAIProvider } from '../../src/llm/provider';
import { field, options } from './helpers';

afterEach(() => vi.unstubAllGlobals());

const reply = (content: unknown) =>
  new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }] }));

describe('benchmark-only LLM field helpers', () => {
  it('maps a field to a canonical key and constrains the schema to known keys', async () => {
    const fetchMock = vi.fn().mockResolvedValue(reply({ field: CF.expectedCtc }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await mapFieldWithLlm(createOpenAIProvider('k'), field({ label: 'Tell us your CTC expectations' }));

    expect(result.data).toBe(CF.expectedCtc);
    const body = JSON.parse(fetchMock.mock.calls[0]![1]!.body as string);
    const allowed = body.response_format.json_schema.schema.properties.field.enum as string[];
    expect(allowed).toContain(CF.noticePeriod);
    expect(allowed).toContain('none');
  });

  it('returns null for "none" and retries when the model invents a key', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(reply({ field: 'candidate.shoeSize' })).mockResolvedValueOnce(reply({ field: 'none' })),
    );

    const result = await mapFieldWithLlm(createOpenAIProvider('k'), field({ label: 'Favourite colour' }));

    expect(result.data).toBeNull();
    expect(result.attempts).toBe(2);
    expect(result.firstAttemptValid).toBe(false);
  });

  it('picks the option object whose label the model returned', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply({ choice: '30 days' })));

    const result = await pickOptionWithLlm(createOpenAIProvider('k'), {
      label: 'Notice period',
      profileValue: '30 days',
      options: options('Immediate', '30 days', '60 days'),
    });

    expect(result.data).toEqual({ value: '30-days', label: '30 days' });
  });
});
