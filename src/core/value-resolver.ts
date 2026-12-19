import { pickDocument } from '../documents/document-selector';
import type { DocumentMeta } from '../documents/resume-manager';
import type { Answer } from '../profile/answer-library';
import type { MasterProfile } from '../profile/candidate-profile';
import { degreeLevel, highestEducation } from '../profile/education';
import { currentEmployment } from '../profile/employment';
import { CF } from './canonical-fields';
import { matchOption, type OptionMatch } from './option-matcher';
import { normalizeForMatch, tokenDice, tokenize } from './text-similarity';
import type { FieldOption, FormField } from './types';

export interface ResolveContext {
  profile: MasterProfile;
  documents: DocumentMeta[];
  selectedResumeId?: string;
  selectedCoverLetterId?: string;
  /** True when the form has a separate country-code control, so the phone field gets the national number only. */
  hasPhoneCountryCodeField: boolean;
}

export type ResolvedValue =
  | { kind: 'text'; value: string }
  | { kind: 'choice'; value: string; label: string }
  | { kind: 'boolean'; value: boolean }
  | { kind: 'file'; documentId: string; fileName: string };

export type Resolution =
  | { ok: true; value: ResolvedValue; display: string; approximate?: boolean; note?: string }
  | { ok: false; reason: string };

const missing = (reason: string): Resolution => ({ ok: false, reason });
const textOk = (value: string): Resolution => ({ ok: true, value: { kind: 'text', value }, display: value });

const COUNTRY_SYNONYMS: Record<string, string[]> = {
  india: ['in', 'ind', 'republic of india'],
  'united states': ['us', 'usa', 'u s', 'u s a', 'united states of america', 'america'],
  'united kingdom': ['uk', 'u k', 'gb', 'great britain', 'england'],
  'united arab emirates': ['uae', 'u a e'],
  germany: ['de', 'deutschland'],
  singapore: ['sg'],
  canada: ['ca'],
  australia: ['au'],
};

function synonymsFor(text: string): string[] {
  const norm = normalizeForMatch(text);
  for (const [key, alts] of Object.entries(COUNTRY_SYNONYMS)) {
    if (key === norm || alts.includes(norm)) return [key, ...alts];
  }
  return [];
}

export { matchOption, type OptionMatch };

function matchYesNo(options: FieldOption[], yes: boolean): FieldOption | null {
  const re = yes ? /^(yes|y|true)\b/ : /^(no|n|false)\b/;
  return (
    options.find((o) => re.test(normalizeForMatch(o.label))) ??
    options.find((o) => re.test(normalizeForMatch(o.value))) ??
    null
  );
}

/** Parses "5-8", "10+", "less than 2", "30 days", "Immediate" into an inclusive numeric range. */
export function parseRange(label: string): [number, number] | null {
  const t = label.toLowerCase().replace(/,/g, '');
  let m = t.match(/(\d+(?:\.\d+)?)\s*(?:-|–|to)\s*(\d+(?:\.\d+)?)/);
  if (m) return [Number(m[1]), Number(m[2])];
  m = t.match(/(?:less than|under|upto|up to|below|<)\s*(\d+(?:\.\d+)?)/);
  if (m) return [0, Number(m[1])];
  m = t.match(/(\d+(?:\.\d+)?)\s*\+|(?:more than|over|above|>)\s*(\d+(?:\.\d+)?)/);
  if (m) return [Number(m[1] ?? m[2]), Number.POSITIVE_INFINITY];
  m = t.match(/(\d+(?:\.\d+)?)/);
  if (m) return [Number(m[1]), Number(m[1])];
  if (/immediate|none|zero|no notice/.test(t)) return [0, 0];
  return null;
}

function chooseByNumber(
  options: FieldOption[],
  target: number,
  factor: (label: string) => number,
): OptionMatch | null {
  let best: { option: FieldOption; distance: number } | null = null;
  for (const option of options) {
    const range = parseRange(option.label);
    if (!range) continue;
    const f = factor(option.label);
    const lo = range[0] * f;
    const hi = range[1] * f;
    if (target >= lo && target <= hi) return { option, approximate: false };
    const distance = target < lo ? lo - target : target - hi;
    if (!best || distance < best.distance) best = { option, distance };
  }
  return best ? { option: best.option, approximate: true } : null;
}

const hasOptions = (field: FormField) =>
  field.options.length > 0 && ['select', 'radio', 'combobox'].includes(field.type);

function numberText(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

function choiceOk(match: OptionMatch): Resolution {
  return {
    ok: true,
    value: { kind: 'choice', value: match.option.value, label: match.option.label },
    display: match.option.label,
    approximate: match.approximate || undefined,
  };
}

function fromText(field: FormField, value: string, synonyms: string[] = []): Resolution {
  if (!value) return missing('Not set in your profile');
  if (field.type === 'checkbox') return missing('A text value cannot fill a checkbox');
  if (field.type === 'date' || field.type === 'file') return missing(`Cannot fill a ${field.type} field with text`);
  if (hasOptions(field)) {
    const match = matchOption(field.options, value, synonyms);
    return match ? choiceOk(match) : missing(`No option matches "${value}"`);
  }
  return textOk(value);
}

function fromYesNo(field: FormField, answer: 'yes' | 'no' | ''): Resolution {
  if (!answer) return missing('Not set in your profile');
  const yes = answer === 'yes';
  if (field.type === 'checkbox') return { ok: true, value: { kind: 'boolean', value: yes }, display: yes ? 'Checked' : 'Unchecked' };
  if (hasOptions(field)) {
    const option = matchYesNo(field.options, yes);
    return option ? choiceOk({ option, approximate: false }) : missing(`No Yes/No option for "${answer}"`);
  }
  return textOk(yes ? 'Yes' : 'No');
}

/** Number inputs only accept multiples of `step` (default 1) from `min`; snap to the nearest valid value. */
function fitNumberStep(field: FormField, n: number): { n: number; snapped: boolean } {
  if (field.type !== 'number' || field.step?.toLowerCase() === 'any') return { n, snapped: false };
  const step = Number(field.step) > 0 ? Number(field.step) : 1;
  const base = Number.isFinite(Number(field.min)) && field.min !== null && field.min !== '' ? Number(field.min) : 0;
  const steps = (n - base) / step;
  if (Math.abs(steps - Math.round(steps)) < 1e-9) return { n, snapped: false };
  return { n: base + Math.round(steps) * step, snapped: true };
}

function fromNumber(
  field: FormField,
  n: number | null,
  factor: (label: string) => number = () => 1,
  format: (n: number) => string = numberText,
): Resolution {
  if (n === null) return missing('Not set in your profile');
  if (hasOptions(field)) {
    const match = chooseByNumber(field.options, n, factor);
    return match ? choiceOk(match) : missing(`No option covers ${numberText(n)}`);
  }
  if (field.type === 'checkbox' || field.type === 'date' || field.type === 'file') return missing('Incompatible field');
  const fitted = fitNumberStep(field, n);
  if (!fitted.snapped) return textOk(format(n));
  const text = format(fitted.n);
  return { ok: true, value: { kind: 'text', value: text }, display: text, approximate: true, note: `Rounded from ${numberText(n)}; this field only accepts whole steps.` };
}

function noticeFactor(label: string): number {
  const t = label.toLowerCase();
  if (t.includes('month')) return 30;
  if (t.includes('week')) return 7;
  return 1;
}

function resolveNotice(field: FormField, days: number | null): Resolution {
  if (days === null) return missing('Not set in your profile');
  if (hasOptions(field)) return fromNumber(field, days, noticeFactor);
  const context = `${field.label} ${field.placeholder} ${field.description}`.toLowerCase();
  const factor = noticeFactor(context);
  if (field.type === 'number') return textOk(numberText(days / factor));
  if (factor !== 1) return textOk(numberText(days / factor));
  return textOk(days === 0 ? 'Immediate' : `${days} days`);
}

function resolvePhone(field: FormField, ctx: ResolveContext): Resolution {
  const { phone, phoneCountryCode: cc } = ctx.profile.candidate;
  if (!phone) return missing('Phone number not set in your profile');
  const full = `${cc}${phone}`;
  const nationalOnly =
    !cc || ctx.hasPhoneCountryCodeField || field.type === 'number' || (field.maxLength !== null && field.maxLength < full.length);
  return textOk(nationalOnly ? phone : full);
}

function resolveCountryCode(field: FormField, cc: string): Resolution {
  if (!cc) return missing('Phone country code not set in your profile');
  if (hasOptions(field)) {
    const digits = cc.replace(/\D/g, '');
    const option = field.options.find((o) => new RegExp(`\\+\\s*${digits}(?!\\d)`).test(`${o.label} ${o.value}`));
    return option ? choiceOk({ option, approximate: false }) : missing(`No option for ${cc}`);
  }
  return textOk(cc);
}

function resolveDegree(field: FormField, profile: MasterProfile): Resolution {
  const top = highestEducation(profile.education);
  if (!top) return missing('No education added to your profile');
  if (!hasOptions(field)) return textOk(top.degree);

  const direct = matchOption(field.options, top.degree);
  if (direct && !direct.approximate) return choiceOk(direct);
  const level = degreeLevel(top.degree);
  if (level !== 'unknown') {
    const byLevel = field.options.find((o) => degreeLevel(o.label) === level);
    if (byLevel) return choiceOk({ option: byLevel, approximate: false });
  }
  return direct ? choiceOk(direct) : missing(`No option matches "${top.degree}"`);
}

function resolveFile(kind: 'resume' | 'cover_letter', ctx: ResolveContext): Resolution {
  const preferred = kind === 'resume' ? ctx.selectedResumeId : ctx.selectedCoverLetterId;
  const doc = pickDocument(ctx.documents, kind, preferred);
  if (!doc) return missing(kind === 'resume' ? 'No resume uploaded' : 'No cover letter uploaded');
  return { ok: true, value: { kind: 'file', documentId: doc.id, fileName: doc.fileName }, display: `${doc.label} (${doc.fileName})` };
}

function requireConfirmed(profile: MasterProfile): Resolution | null {
  return profile.eligibility.confirmed ? null : missing('Work authorization answers are not confirmed in your profile');
}

export function resolveValue(key: string, field: FormField, ctx: ResolveContext): Resolution {
  const { profile } = ctx;
  const c = profile.candidate;
  const p = profile.professional;
  const latestJob = currentEmployment(profile.employment);
  const topEdu = highestEducation(profile.education);

  switch (key) {
    case CF.firstName:
      return fromText(field, c.firstName);
    case CF.lastName:
      return fromText(field, c.lastName);
    case CF.fullName:
      return fromText(field, [c.firstName, c.lastName].filter(Boolean).join(' '));
    case CF.email:
      return fromText(field, c.email);
    case CF.phone:
      return resolvePhone(field, ctx);
    case CF.phoneCountryCode:
      return resolveCountryCode(field, c.phoneCountryCode);
    case CF.addressLine1:
      return fromText(field, c.address.line1);
    case CF.addressLine2:
      return fromText(field, c.address.line2);
    case CF.city:
      return fromText(field, c.address.city);
    case CF.state:
      return fromText(field, c.address.state);
    case CF.postalCode:
      return fromText(field, c.address.postalCode);
    case CF.country:
      return fromText(field, c.address.country, synonymsFor(c.address.country));
    case CF.currentLocation:
      return fromText(field, [c.address.city, c.address.country].filter(Boolean).join(', '));
    case CF.totalExperience:
      return fromNumber(field, p.totalExperienceYears);
    case CF.currentDesignation:
      return fromText(field, p.currentDesignation || latestJob?.designation || '');
    case CF.currentEmployer:
      return fromText(field, p.currentEmployer || latestJob?.employer || '');
    case CF.summary:
      return fromText(field, p.summary);
    case CF.highestDegree:
      return resolveDegree(field, profile);
    case CF.fieldOfStudy:
      return fromText(field, topEdu?.fieldOfStudy ?? '');
    case CF.institution:
      return fromText(field, topEdu?.institution ?? '');
    case CF.graduationYear:
      return topEdu?.graduationYear ? fromText(field, String(topEdu.graduationYear)) : missing('Graduation year not set');
    case CF.expectedCtc:
      return fromNumber(field, profile.preferences.expectedCtc);
    case CF.currentCtc:
      return fromNumber(field, profile.preferences.currentCtc);
    case CF.noticePeriod:
      return resolveNotice(field, profile.preferences.noticePeriodDays);
    case CF.preferredLocation: {
      const locations = profile.preferences.preferredLocations;
      if (locations.length === 0) return missing('No preferred locations set');
      if (hasOptions(field)) {
        for (const location of locations) {
          const match = matchOption(field.options, location);
          if (match) return choiceOk(match);
        }
        return missing('No option matches your preferred locations');
      }
      return textOk(locations.join(', '));
    }
    case CF.willingToRelocate:
      return fromYesNo(field, profile.preferences.willingToRelocate);
    case CF.authorizedToWork:
      return requireConfirmed(profile) ?? fromYesNo(field, profile.eligibility.authorizedToWork);
    case CF.requiresSponsorship:
      return requireConfirmed(profile) ?? fromYesNo(field, profile.eligibility.requiresSponsorship);
    case CF.linkedin:
      return fromText(field, profile.social.linkedin);
    case CF.github:
      return fromText(field, profile.social.github);
    case CF.portfolio:
      return fromText(field, profile.social.portfolio || profile.social.website);
    case CF.website:
      return fromText(field, profile.social.website || profile.social.portfolio);
    case CF.resume:
      return resolveFile('resume', ctx);
    case CF.coverLetter:
      return resolveFile('cover_letter', ctx);
    default:
      return missing('No profile data for this field');
  }
}

/** Reuses an approved library answer verbatim; never rewrites or truncates it. */
export function resolveAnswer(answer: Answer, field: FormField): Resolution {
  if (!['text', 'textarea', 'unknown', 'combobox'].includes(field.type) || hasOptions(field)) {
    return missing('Approved answers can only fill free-text fields');
  }
  if (field.maxLength !== null && answer.answer.length > field.maxLength) {
    return missing(`Approved answer is longer than the ${field.maxLength}-character limit`);
  }
  return textOk(answer.answer);
}
