import { wait } from './dom-utils';
import { mapFields, remapField, type FieldMapping, type MapContext } from './field-mapper';
import type {
  FieldMark,
  FileAttachment,
  FillInstruction,
  FillResult,
  FormField,
  ValidationReport,
} from './types';
import type { TabScan } from '../messaging/protocol';

/** What the runner needs from the page; implemented by the side panel over extension messaging. */
export interface PageGateway {
  scan(): Promise<TabScan>;
  fill(instructions: FillInstruction[]): Promise<FillResult[]>;
  validate(): Promise<ValidationReport>;
}

export type FileLoader = (documentId: string) => Promise<FileAttachment | null>;

export interface RunOptions {
  /** Field ids the user explicitly approved although the mapping needed confirmation. */
  approved?: ReadonlySet<string>;
  /** User remaps: canonical key, or null for "leave to me". */
  overrides?: Readonly<Record<string, string | null>>;
  /** Re-scan rounds, so fields revealed by earlier answers get filled too. */
  maxRounds?: number;
  settleMs?: number;
}

export interface RunOutcome {
  scan: TabScan;
  mappings: FieldMapping[];
  results: FillResult[];
  report: ValidationReport | null;
}

const CHOICE_TYPES = new Set(['select', 'radio', 'combobox', 'checkbox']);

export function mapWithOverrides(
  fields: FormField[],
  ctx: MapContext,
  overrides: RunOptions['overrides'] = {},
  pageFields: FormField[] = fields,
): FieldMapping[] {
  const base = mapFields(fields, ctx, pageFields);
  return base.map((mapping, index) => {
    const field = fields[index]!;
    return field.id in overrides ? remapField(field, overrides[field.id] ?? null, pageFields, ctx) : mapping;
  });
}

export function shouldFill(mapping: FieldMapping, approved: ReadonlySet<string>): boolean {
  if (!mapping.value) return false;
  if (mapping.action === 'autofill' || mapping.action === 'review') return true;
  return mapping.action === 'confirm' && approved.has(mapping.fieldId);
}

/** Converts mappings into page instructions. Choice fields are always applied; typed text is never overwritten. */
export async function buildInstructions(
  mappings: FieldMapping[],
  fields: FormField[],
  loadFile: FileLoader,
  approved: ReadonlySet<string>,
): Promise<{ instructions: FillInstruction[]; skipped: FillResult[] }> {
  const byId = new Map(fields.map((f) => [f.id, f]));
  const instructions: FillInstruction[] = [];
  const skipped: FillResult[] = [];

  for (const mapping of mappings) {
    const field = byId.get(mapping.fieldId);
    const resolved = mapping.value;
    if (!field || !resolved || !shouldFill(mapping, approved)) continue;

    if (!CHOICE_TYPES.has(field.type) && field.type !== 'file' && field.value.trim() !== '') {
      skipped.push({ fieldId: field.id, status: 'skipped', verified: false, reason: 'Already has a value' });
      continue;
    }

    switch (resolved.kind) {
      case 'text':
        instructions.push({ fieldId: field.id, kind: 'text', value: resolved.value });
        break;
      case 'choice':
        instructions.push({ fieldId: field.id, kind: 'choice', value: resolved.value, label: resolved.label });
        break;
      case 'boolean':
        instructions.push({ fieldId: field.id, kind: 'boolean', value: resolved.value });
        break;
      case 'file': {
        const file = await loadFile(resolved.documentId);
        if (file) instructions.push({ fieldId: field.id, kind: 'file', value: file.name, file });
        else skipped.push({ fieldId: field.id, status: 'failed', verified: false, reason: 'The document could not be read' });
        break;
      }
    }
  }
  return { instructions, skipped };
}

export async function runAutofill(
  gateway: PageGateway,
  ctx: MapContext,
  loadFile: FileLoader,
  options: RunOptions = {},
  initialScan?: TabScan,
): Promise<RunOutcome> {
  const { approved = new Set<string>(), overrides = {}, maxRounds = 3, settleMs = 350 } = options;
  let scan = initialScan ?? (await gateway.scan());
  const seen = new Set<string>();
  const mappings = new Map<string, FieldMapping>();
  const results = new Map<string, FillResult>();

  for (let round = 0; round < maxRounds; round++) {
    const fresh = scan.fields.filter((f) => !seen.has(f.id));
    if (fresh.length === 0) break;
    fresh.forEach((f) => seen.add(f.id));

    const mapped = mapWithOverrides(fresh, ctx, overrides, scan.fields);
    mapped.forEach((m) => mappings.set(m.fieldId, m));

    const { instructions, skipped } = await buildInstructions(mapped, fresh, loadFile, approved);
    skipped.forEach((r) => results.set(r.fieldId, r));
    if (instructions.length === 0) break;

    (await gateway.fill(instructions)).forEach((r) => results.set(r.fieldId, r));
    await wait(settleMs);
    scan = await gateway.scan();
  }

  const report = await gateway.validate();
  return { scan, mappings: [...mappings.values()], results: [...results.values()], report };
}

/** Visual states for the page: what was filled, what needs a look, what is still open. */
export function marksFor(
  mappings: FieldMapping[],
  results: FillResult[],
  fields: FormField[],
  report: ValidationReport | null,
): FieldMark[] {
  const resultById = new Map(results.map((r) => [r.fieldId, r]));
  const fieldById = new Map(fields.map((f) => [f.id, f]));
  const marks = new Map<string, FieldMark['status']>();

  for (const mapping of mappings) {
    const field = fieldById.get(mapping.fieldId);
    if (!field) continue;
    const result = resultById.get(mapping.fieldId);
    if (result?.status === 'filled') {
      marks.set(mapping.fieldId, mapping.action === 'autofill' && result.verified ? 'filled' : 'review');
    } else if (result?.status === 'failed') {
      marks.set(mapping.fieldId, 'error');
    } else if (mapping.action === 'confirm' || mapping.action === 'missing' || (mapping.action === 'manual' && field.required)) {
      marks.set(mapping.fieldId, 'missing');
    }
  }
  for (const issue of report?.issues ?? []) {
    if (issue.severity === 'error') marks.set(issue.fieldId, 'error');
  }
  return [...marks].map(([fieldId, status]) => ({ fieldId, status }));
}
