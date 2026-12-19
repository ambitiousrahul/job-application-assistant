import type { DocumentMeta } from '../documents/resume-manager';
import type { Answer } from '../profile/answer-library';
import type { MasterProfile } from '../profile/candidate-profile';
import { CANONICAL_BY_KEY, CANONICAL_FIELDS, CF, type CanonicalFieldDef } from './canonical-fields';
import { containsPhrase, normalizeForMatch, sameTokens, similarity, tokenize } from './text-similarity';
import type { FormField } from './types';
import {
  resolveAnswer,
  resolveValue,
  type ResolveContext,
  type ResolvedValue,
  type Resolution,
} from './value-resolver';

export const THRESHOLDS = { autofill: 0.95, review: 0.75, candidate: 0.5 } as const;

export type MatchMethod =
  | 'autocomplete'
  | 'input-type'
  | 'exact'
  | 'phrase'
  | 'semantic'
  | 'answer-library'
  | 'user';

/**
 * autofill - filled, confident
 * review   - filled, flagged for a visual check
 * confirm  - proposed but not filled until the user approves
 * manual   - never filled; left to the user
 * missing  - mapped, but the profile has no usable value
 */
export type MappingAction = 'autofill' | 'review' | 'confirm' | 'manual' | 'missing';

export interface FieldMapping {
  fieldId: string;
  canonicalField: string | null;
  confidence: number;
  method: MatchMethod | 'none';
  reason: string;
  action: MappingAction;
  value?: ResolvedValue;
  display?: string;
  alternatives: Array<{ key: string; confidence: number }>;
}

export interface MapContext {
  profile: MasterProfile;
  documents: DocumentMeta[];
  answers: Answer[];
  selectedResumeId?: string;
  selectedCoverLetterId?: string;
}

interface Match {
  key: string;
  confidence: number;
  method: MatchMethod;
  reason: string;
}

/** Context words that mean the field is about someone/something else than the candidate's own data. */
const NEGATIVE_TOKENS = new Set([
  'previous', 'former', 'prior', 'past', 'last', 'reference', 'referrer', 'referee', 'emergency', 'spouse',
  'manager', 'supervisor', 'guardian', 'father', 'mother', 'parent', 'friend', 'colleague', 'recruiter',
  'sibling', 'nominee', 'alternate', 'alternative', 'secondary', 'additional',
].map((t) => tokenize(t)[0] ?? t));

const aliasTokenCache = new Map<string, string[]>();
function aliasTokens(alias: string): string[] {
  let tokens = aliasTokenCache.get(alias);
  if (!tokens) {
    tokens = tokenize(alias);
    aliasTokenCache.set(alias, tokens);
  }
  return tokens;
}

interface Source {
  kind: 'label' | 'placeholder' | 'name';
  text: string;
  tokens: string[];
}

function sourcesOf(field: FormField): Source[] {
  const raw: Array<[Source['kind'], string]> = [
    ['label', field.label],
    ['placeholder', field.placeholder],
    ['name', field.name],
  ];
  return raw
    .map(([kind, text]) => ({ kind, text, tokens: tokenize(text) }))
    .filter((s) => s.tokens.length > 0);
}

const EXACT_CONFIDENCE = { label: 0.97, name: 0.95, placeholder: 0.93 } as const;
const PHRASE_PENALTY = { label: 0, name: 0.03, placeholder: 0.02 } as const;

function matchDefinition(field: FormField, def: CanonicalFieldDef, sources: Source[]): Match | null {
  if (!def.accepts.includes(field.type)) return null;

  let best = null as Match | null;
  const consider = (candidate: Match) => {
    if (!best || candidate.confidence > best.confidence) best = candidate;
  };

  if (field.autocomplete && def.autocomplete?.includes(field.autocomplete)) {
    consider({ key: def.key, confidence: 0.98, method: 'autocomplete', reason: `autocomplete="${field.autocomplete}"` });
  }

  const allAliasTokens = new Set(def.aliases.flatMap(aliasTokens));
  const vetoed =
    def.sensitivity !== 'manual' &&
    sources.some((s) => s.tokens.some((t) => NEGATIVE_TOKENS.has(t) && !allAliasTokens.has(t)));
  if (vetoed && !best) return null;

  const typeConfidence = def.typeConfidence?.[field.type];
  if (typeConfidence && !vetoed) {
    consider({ key: def.key, confidence: typeConfidence, method: 'input-type', reason: `input type ${field.type}` });
  }
  if (vetoed) return best;

  for (const source of sources) {
    for (const alias of def.aliases) {
      const tokens = aliasTokens(alias);
      if (tokens.length === 0) continue;
      if (sameTokens(source.tokens, tokens)) {
        consider({
          key: def.key,
          confidence: EXACT_CONFIDENCE[source.kind],
          method: 'exact',
          reason: `${source.kind} "${source.text}" = "${alias}"`,
        });
      } else if (containsPhrase(source.tokens, tokens)) {
        const coverage = tokens.length / source.tokens.length;
        consider({
          key: def.key,
          confidence: 0.72 + 0.2 * coverage - PHRASE_PENALTY[source.kind],
          method: 'phrase',
          reason: `${source.kind} "${source.text}" contains "${alias}"`,
        });
      }
    }
  }

  if (!best || best.confidence < THRESHOLDS.review) {
    for (const source of sources) {
      if (source.kind === 'name') continue;
      for (const alias of def.aliases) {
        const s = similarity(source.text, alias);
        if (s < 0.55) continue;
        consider({
          key: def.key,
          confidence: Math.min(0.85, 0.55 + (s - 0.55) * 0.67),
          method: 'semantic',
          reason: `${source.kind} "${source.text}" is similar to "${alias}"`,
        });
      }
    }
  }
  return best;
}

/** All plausible canonical matches for a field, strongest first. */
export function rankMatches(field: FormField): Match[] {
  const sources = sourcesOf(field);
  const matches: Match[] = [];
  for (const def of CANONICAL_FIELDS) {
    const match = matchDefinition(field, def, sources);
    if (match && match.confidence >= THRESHOLDS.candidate) matches.push(match);
  }
  return matches.sort((a, b) => b.confidence - a.confidence);
}

function bestMatch(field: FormField): { match: Match | null; alternatives: FieldMapping['alternatives'] } {
  const ranked = rankMatches(field);
  const alternatives = ranked.slice(0, 4).map((m) => ({ key: m.key, confidence: round(m.confidence) }));
  const top = ranked[0];
  if (!top) return { match: null, alternatives };

  const runnerUp = ranked.find((m) => m.key !== top.key);
  if (runnerUp && top.confidence - runnerUp.confidence < 0.05 && top.confidence >= THRESHOLDS.review) {
    return {
      match: { ...top, confidence: 0.7, reason: `${top.reason}; ambiguous with ${runnerUp.key}` },
      alternatives,
    };
  }
  return { match: top, alternatives };
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

function answerMatch(field: FormField, answers: Answer[]): { answer: Answer; confidence: number } | null {
  const freeText = ['text', 'textarea', 'unknown', 'combobox'].includes(field.type) && field.options.length === 0;
  if (!freeText || normalizeForMatch(field.label).length < 8) return null;

  let best: { answer: Answer; confidence: number } | null = null;
  for (const answer of answers) {
    if (!answer.approved) continue;
    const s = similarity(field.label, answer.question);
    if (s >= 0.6 && (!best || s > best.confidence)) best = { answer, confidence: Math.min(0.9, s) };
  }
  return best;
}

function toMapping(
  field: FormField,
  match: Match,
  resolution: Resolution,
  action: MappingAction,
  alternatives: FieldMapping['alternatives'],
  reason?: string,
): FieldMapping {
  return {
    fieldId: field.id,
    canonicalField: match.key,
    confidence: round(match.confidence),
    method: match.method,
    reason: reason ?? match.reason,
    action,
    value: resolution.ok ? resolution.value : undefined,
    display: resolution.ok ? (resolution.note ? `${resolution.display} (${resolution.note})` : resolution.display) : undefined,
    alternatives,
  };
}

function decideAction(def: CanonicalFieldDef, confidence: number, approximate: boolean): MappingAction {
  if (approximate || confidence < THRESHOLDS.review || def.sensitivity === 'confirm') return 'confirm';
  if (def.sensitivity === 'review' || confidence < THRESHOLDS.autofill) return 'review';
  return 'autofill';
}

function unmapped(field: FormField, reason: string, alternatives: FieldMapping['alternatives'] = []): FieldMapping {
  return { fieldId: field.id, canonicalField: null, confidence: 0, method: 'none', reason, action: 'manual', alternatives };
}

function buildMapping(
  field: FormField,
  match: Match | null,
  alternatives: FieldMapping['alternatives'],
  resolveCtx: ResolveContext,
  ctx: MapContext,
): FieldMapping {
  if (field.disabled || field.readOnly) {
    return { ...unmapped(field, field.disabled ? 'Field is disabled' : 'Field is read-only', alternatives), canonicalField: match?.key ?? null };
  }

  const answer = !match || match.confidence < THRESHOLDS.review ? answerMatch(field, ctx.answers) : null;
  if (answer) {
    const resolution = resolveAnswer(answer.answer, field);
    const libraryMatch: Match = {
      key: `answer.${answer.answer.id}`,
      confidence: answer.confidence,
      method: 'answer-library',
      reason: `Approved answer to "${answer.answer.question}"`,
    };
    return toMapping(field, libraryMatch, resolution, resolution.ok ? 'review' : 'missing', alternatives, resolution.ok ? undefined : (resolution as { reason: string }).reason);
  }

  if (!match) return unmapped(field, 'No matching profile field. Fill manually.', alternatives);

  const def = CANONICAL_BY_KEY.get(match.key);
  if (!def) return unmapped(field, 'Unknown canonical field', alternatives);

  if (def.sensitivity === 'manual') {
    return toMapping(field, match, { ok: false, reason: '' }, 'manual', alternatives, def.manualReason ?? 'Left to you.');
  }

  const resolution = resolveValue(match.key, field, resolveCtx);
  if (!resolution.ok) return toMapping(field, match, resolution, 'missing', alternatives, resolution.reason);
  return toMapping(field, match, resolution, decideAction(def, match.confidence, !!resolution.approximate), alternatives);
}

export function mapFields(fields: FormField[], ctx: MapContext, pageFields: FormField[] = fields): FieldMapping[] {
  const matched = fields.map((field) => ({ field, ...bestMatch(field) }));
  const resolveCtx: ResolveContext = {
    profile: ctx.profile,
    documents: ctx.documents,
    selectedResumeId: ctx.selectedResumeId,
    selectedCoverLetterId: ctx.selectedCoverLetterId,
    hasPhoneCountryCodeField: pageFields.some((f) => {
      const top = bestMatch(f).match;
      return top?.key === CF.phoneCountryCode && top.confidence >= THRESHOLDS.review;
    }),
  };
  return matched.map(({ field, match, alternatives }) => buildMapping(field, match, alternatives, resolveCtx, ctx));
}

/** User picked the canonical field themselves; confidence is certain but legal-weight fields stay behind a confirmation. */
export function remapField(field: FormField, key: string | null, fields: FormField[], ctx: MapContext): FieldMapping {
  if (key === null) return unmapped(field, 'You chose to fill this manually.');
  const def = CANONICAL_BY_KEY.get(key);
  if (!def) return unmapped(field, 'Unknown canonical field');
  const match: Match = { key, confidence: 1, method: 'user', reason: 'Chosen by you' };
  if (def.sensitivity === 'manual') {
    return toMapping(field, match, { ok: false, reason: '' }, 'manual', [], def.manualReason ?? 'Left to you.');
  }
  const resolveCtx: ResolveContext = {
    profile: ctx.profile,
    documents: ctx.documents,
    selectedResumeId: ctx.selectedResumeId,
    selectedCoverLetterId: ctx.selectedCoverLetterId,
    hasPhoneCountryCodeField: fields.some((f) => f.id !== field.id && rankMatches(f)[0]?.key === CF.phoneCountryCode),
  };
  const resolution = resolveValue(key, field, resolveCtx);
  if (!resolution.ok) return toMapping(field, match, resolution, 'missing', [], resolution.reason);
  const action: MappingAction = def.sensitivity === 'confirm' || resolution.approximate ? 'confirm' : 'review';
  return toMapping(field, match, resolution, action, []);
}
