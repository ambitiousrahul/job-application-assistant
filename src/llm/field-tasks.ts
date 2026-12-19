import { z } from 'zod';
import { CANONICAL_FIELDS } from '../core/canonical-fields';
import type { FieldOption, FormField } from '../core/types';
import { generateStructured, type LlmProvider, type StructuredResult } from './provider';

// Benchmark-only helpers. Not wired into the mapper or autofill runner.

const NONE = 'none';
const KEYS = CANONICAL_FIELDS.map((def) => def.key as string);

const FieldChoiceSchema = z.object({ field: z.enum([NONE, ...KEYS]) });

function describeField(field: FormField): string {
  const lines = [
    `label: ${field.label || '(none)'}`,
    `type: ${field.type}`,
    field.name && `name: ${field.name}`,
    field.placeholder && `placeholder: ${field.placeholder}`,
    field.description && `description: ${field.description}`,
    field.sectionHeading && `section: ${field.sectionHeading}`,
    field.options.length > 0 && `options: ${field.options.map((o) => o.label).join(' | ')}`,
  ];
  return lines.filter(Boolean).join('\n');
}

export async function mapFieldWithLlm(
  provider: LlmProvider,
  field: FormField,
  signal?: AbortSignal,
): Promise<StructuredResult<string | null>> {
  const catalog = CANONICAL_FIELDS.map((def) => `- ${def.key}: ${def.label}`).join('\n');
  const prompt = [
    'Pick the profile field that a job-application form field asks for.',
    `Answer "${NONE}" when no listed profile field fits (for example open-ended questions). Do not guess.`,
    `Profile fields:\n${catalog}`,
    `Form field:\n${describeField(field)}`,
  ].join('\n\n');
  const result = await generateStructured(provider, FieldChoiceSchema, prompt, signal);
  return { ...result, data: result.data.field === NONE ? null : result.data.field };
}

export interface PickOptionInput {
  label: string;
  profileValue: string;
  options: FieldOption[];
}

export async function pickOptionWithLlm(
  provider: LlmProvider,
  input: PickOptionInput,
  signal?: AbortSignal,
): Promise<StructuredResult<FieldOption>> {
  const labels = input.options.map((o) => o.label);
  const schema = z.object({ choice: z.enum(labels as [string, ...string[]]) });
  const prompt = [
    'Choose the dropdown or radio option that best matches the candidate\'s profile value.',
    `Question: ${input.label}`,
    `Candidate profile value: ${input.profileValue}`,
    `Options:\n${labels.map((label) => `- ${label}`).join('\n')}`,
    'Return the option text exactly as listed.',
  ].join('\n\n');
  const result = await generateStructured(provider, schema, prompt, signal);
  const picked = input.options.find((o) => o.label === result.data.choice)!;
  return { ...result, data: picked };
}
