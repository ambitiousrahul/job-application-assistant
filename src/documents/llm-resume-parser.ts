import { parseResumeText, type ParsedResume } from './resume-parser';
import { z } from 'zod';
import {
  configuredProviders,
  createAzureProvider,
  createOpenAIProvider,
  generateStructured,
  type LlmSettings,
  type ProviderId,
} from '../llm/provider';

const YEAR_MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export const ParsedResumeSchema = z.object({
  firstName: z.string(),
  lastName: z.string(),
  email: z.string(),
  phoneCountryCode: z.string(),
  phone: z.string(),
  linkedin: z.string(),
  github: z.string(),
  portfolio: z.string(),
  website: z.string(),
  currentDesignation: z.string(),
  currentEmployer: z.string(),
  summary: z.string(),
  employment: z.array(z.object({
    employer: z.string(),
    designation: z.string(),
    location: z.string(),
    startYear: z.number().int().min(1950).max(2100),
    startMonth: z.number().int().min(1).max(12),
    endYear: z.number().int().min(1950).max(2100).nullable(),
    endMonth: z.number().int().min(1).max(12).nullable(),
    current: z.boolean(),
    responsibilities: z.string(),
  }).strict()),
  education: z.array(z.object({
    degree: z.string(),
    fieldOfStudy: z.string(),
    institution: z.string(),
    graduationYear: z.number().int().min(1950).max(2100).nullable(),
    grade: z.string(),
  }).strict()),
  skills: z.array(z.string()),
}).strict();

export const SYSTEM_PROMPT = `Extract the resume data from the supplied text. Never invent information. Use "" (never "None" or "N/A") for unknown text, [] for unknown lists and null for unknown numbers. Dates are integers: startYear, startMonth (1-12; use 1 if the month is missing). For a current job set current=true and endYear/endMonth=null. Phone country code looks like "+91". Order employment most recent first.`;

const PLACEHOLDER_RE = /^(none|n\/a|na|null|unknown|not provided)$/i;
const str = (v: unknown): string => {
  const s = typeof v === 'string' ? v.trim() : '';
  return PLACEHOLDER_RE.test(s) ? '' : s;
};
const yearMonth = (year: number | null, month: number | null): string =>
  year === null ? '' : `${year}-${String(month ?? 1).padStart(2, '0')}`;

function normalize(raw: z.infer<typeof ParsedResumeSchema>): ParsedResume {
  const employment = raw.employment
    .map((e) => {
      const current = e.current;
      const endDate = yearMonth(e.endYear, e.endMonth);
      return {
        employer: str(e.employer),
        designation: str(e.designation),
        location: str(e.location),
        startDate: yearMonth(e.startYear, e.startMonth),
        endDate: current || !YEAR_MONTH_RE.test(endDate) ? '' : endDate,
        current,
        responsibilities: str(e.responsibilities),
      };
    })
    .filter((e) => e.employer && e.designation && YEAR_MONTH_RE.test(e.startDate));

  const education = raw.education
    .map((e) => {
      return {
        degree: str(e.degree),
        fieldOfStudy: str(e.fieldOfStudy),
        institution: str(e.institution),
        graduationYear: e.graduationYear,
        grade: str(e.grade),
      };
    })
    .filter((e) => e.degree || e.institution);

  const skills = Array.isArray(raw.skills) ? raw.skills.map(str).filter(Boolean) : [];
  const countryCode = str(raw.phoneCountryCode);

  return {
    firstName: str(raw.firstName),
    lastName: str(raw.lastName),
    email: /^\S+@\S+\.\S+$/.test(str(raw.email)) ? str(raw.email) : '',
    phoneCountryCode: /^\+\d{1,4}$/.test(countryCode) ? countryCode : '',
    phone: str(raw.phone).replace(/\D/g, ''),
    linkedin: str(raw.linkedin),
    github: str(raw.github),
    portfolio: str(raw.portfolio),
    website: str(raw.website),
    currentDesignation: str(raw.currentDesignation) || employment[0]?.designation || '',
    currentEmployer: str(raw.currentEmployer) || employment[0]?.employer || '',
    summary: str(raw.summary),
    employment,
    education,
    skills: [...new Map(skills.map((s) => [s.toLowerCase(), s])).values()],
  };
}

export interface LlmCredentials {
  openAiKey?: string;
  azure?: LlmSettings['azure'];
  gemini?: LlmSettings['gemini'];
  ollama?: LlmSettings['ollama'];
  provider?: LlmSettings['provider'];
}

export function parseResumeWithOpenAI(text: string, apiKey: string): Promise<ParsedResume> {
  return generateStructured(createOpenAIProvider(apiKey), ParsedResumeSchema, `${SYSTEM_PROMPT}\n\nResume:\n${text}`)
    .then(({ data }) => normalize(data));
}

/** Assumes the Azure deployment is named after the model ("gpt-4o-mini"). */
export function parseResumeWithAzure(text: string, cfg: LlmSettings['azure']): Promise<ParsedResume> {
  return generateStructured(createAzureProvider(cfg), ParsedResumeSchema, `${SYSTEM_PROMPT}\n\nResume:\n${text}`)
    .then(({ data }) => normalize(data));
}

export interface ResumeParseOutcome {
  parsed: ParsedResume;
  source: ProviderId | 'regex';
  /** Why a configured LLM provider failed, if any. */
  llmError?: string;
}

/** Configured providers are tried in order, then the local regex parser. */
export async function parseResume(text: string, creds: LlmCredentials): Promise<ResumeParseOutcome> {
  const settings: LlmSettings = {
    provider: creds.provider ?? 'auto',
    openAiKey: creds.openAiKey ?? '',
    azure: creds.azure ?? { apiKey: '', region: '' },
    gemini: creds.gemini ?? { apiKey: '', model: 'gemini-2.5-flash' },
    ollama: creds.ollama ?? { baseUrl: 'http://localhost:11434', model: '' },
  };
  const attempts = configuredProviders(settings);
  const errors: string[] = [];
  for (const provider of attempts) {
    try {
      const { data } = await generateStructured(
        provider,
        ParsedResumeSchema,
        `${SYSTEM_PROMPT}\n\nResume:\n${text}`,
      );
      return { parsed: normalize(data), source: provider.id };
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }
  return { parsed: parseResumeText(text), source: 'regex', llmError: errors.join('; ') || undefined };
}
