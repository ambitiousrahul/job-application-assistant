import { z } from 'zod';

export const YesNoUnsetSchema = z.enum(['', 'yes', 'no']);
export type YesNoUnset = z.infer<typeof YesNoUnsetSchema>;

export const PreferencesSchema = z.object({
  currentCtc: z.number().min(0).nullable().default(null),
  expectedCtc: z.number().min(0).nullable().default(null),
  currency: z.string().trim().default('INR'),
  noticePeriodDays: z.number().int().min(0).max(365).nullable().default(null),
  preferredLocations: z.array(z.string().trim().min(1)).default([]),
  willingToRelocate: YesNoUnsetSchema.default(''),
});

export type Preferences = z.infer<typeof PreferencesSchema>;

/**
 * Answers that carry legal weight. They are only used for autofill after the user
 * explicitly confirms them, and every use is still flagged for per-field review.
 */
export const EligibilitySchema = z.object({
  authorizedCountry: z.string().trim().default(''),
  authorizedToWork: YesNoUnsetSchema.default(''),
  requiresSponsorship: YesNoUnsetSchema.default(''),
  workAuthorizationStatus: z.string().trim().default(''),
  confirmed: z.boolean().default(false),
});

export type Eligibility = z.infer<typeof EligibilitySchema>;
