import { z } from 'zod';
import { EducationSchema } from './education';
import { EmploymentSchema } from './employment';
import { EligibilitySchema, PreferencesSchema } from './preferences';
import { optionalEmail, optionalUrl } from './schema-utils';

export const AddressSchema = z.object({
  line1: z.string().trim().default(''),
  line2: z.string().trim().default(''),
  city: z.string().trim().default(''),
  state: z.string().trim().default(''),
  postalCode: z.string().trim().default(''),
  country: z.string().trim().default(''),
});

export const CandidateSchema = z.object({
  firstName: z.string().trim().default(''),
  lastName: z.string().trim().default(''),
  email: optionalEmail.default(''),
  // Country code and national number are stored separately so forms with either layout can be filled.
  phoneCountryCode: z.union([z.literal(''), z.string().regex(/^\+\d{1,4}$/, 'Use format +91')]).default(''),
  phone: z.union([z.literal(''), z.string().regex(/^\d{6,14}$/, 'Digits only, 6-14 digits')]).default(''),
  address: AddressSchema.prefault({}),
});

export const ProfessionalSchema = z.object({
  totalExperienceYears: z.number().min(0).max(60).nullable().default(null),
  currentDesignation: z.string().trim().default(''),
  currentEmployer: z.string().trim().default(''),
  summary: z.string().trim().default(''),
});

export const SocialProfilesSchema = z.object({
  linkedin: optionalUrl.default(''),
  github: optionalUrl.default(''),
  portfolio: optionalUrl.default(''),
  website: optionalUrl.default(''),
});

export const PROFICIENCY_LEVELS = ['beginner', 'intermediate', 'advanced', 'expert'] as const;

export const SkillSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1, 'Skill name is required'),
  category: z.string().trim().default(''),
  proficiency: z.enum(PROFICIENCY_LEVELS).default('intermediate'),
  yearsOfExperience: z.number().min(0).max(60).nullable().default(null),
});

export const MasterProfileSchema = z.object({
  schemaVersion: z.literal(1).default(1),
  candidate: CandidateSchema.prefault({}),
  professional: ProfessionalSchema.prefault({}),
  social: SocialProfilesSchema.prefault({}),
  employment: z.array(EmploymentSchema).default([]),
  education: z.array(EducationSchema).default([]),
  skills: z.array(SkillSchema).default([]),
  preferences: PreferencesSchema.prefault({}),
  eligibility: EligibilitySchema.prefault({}),
});

export type Address = z.infer<typeof AddressSchema>;
export type Candidate = z.infer<typeof CandidateSchema>;
export type Professional = z.infer<typeof ProfessionalSchema>;
export type SocialProfiles = z.infer<typeof SocialProfilesSchema>;
export type Skill = z.infer<typeof SkillSchema>;
export type MasterProfile = z.infer<typeof MasterProfileSchema>;

export function emptyProfile(): MasterProfile {
  return MasterProfileSchema.parse({});
}

function normalizeUrl(value: string): string {
  const v = value.trim();
  if (!v) return '';
  return /^https?:\/\//i.test(v) ? v : `https://${v}`;
}

/** Cleans user input before validation/saving: trims, strips phone formatting, prefixes bare URLs. */
export function normalizeProfile(profile: MasterProfile): MasterProfile {
  const p = structuredClone(profile);
  p.candidate.phone = p.candidate.phone.replace(/[\s\-().]/g, '');
  p.candidate.phoneCountryCode = p.candidate.phoneCountryCode.replace(/\s/g, '');
  p.candidate.email = p.candidate.email.trim();
  for (const key of ['linkedin', 'github', 'portfolio', 'website'] as const) {
    p.social[key] = normalizeUrl(p.social[key]);
  }
  p.preferences.preferredLocations = p.preferences.preferredLocations.map((l) => l.trim()).filter(Boolean);
  return p;
}

export type ProfileIssues = Record<string, string>;

/** Returns a map of dotted field path -> message. Empty map means the profile is valid. */
export function validateProfile(profile: MasterProfile): ProfileIssues {
  const result = MasterProfileSchema.safeParse(profile);
  if (result.success) return {};
  const issues: ProfileIssues = {};
  for (const issue of result.error.issues) {
    const path = issue.path.join('.');
    if (!(path in issues)) issues[path] = issue.message;
  }
  return issues;
}
