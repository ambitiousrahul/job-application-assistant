import type { MasterProfile } from './candidate-profile';

export interface CompletenessItem {
  key: string;
  label: string;
  done: boolean;
}

export interface Completeness {
  percent: number;
  items: CompletenessItem[];
  missing: string[];
}

export function profileCompleteness(
  profile: MasterProfile,
  extras: { resumeCount: number; answerCount: number },
): Completeness {
  const c = profile.candidate;
  const items: CompletenessItem[] = [
    { key: 'name', label: 'First and last name', done: !!c.firstName && !!c.lastName },
    { key: 'email', label: 'Email', done: !!c.email },
    { key: 'phone', label: 'Phone with country code', done: !!c.phone && !!c.phoneCountryCode },
    { key: 'address', label: 'City and country', done: !!c.address.city && !!c.address.country },
    {
      key: 'professional',
      label: 'Experience, designation and employer',
      done:
        profile.professional.totalExperienceYears !== null &&
        !!profile.professional.currentDesignation &&
        !!profile.professional.currentEmployer,
    },
    { key: 'employment', label: 'Employment history', done: profile.employment.length > 0 },
    { key: 'education', label: 'Education', done: profile.education.length > 0 },
    { key: 'skills', label: 'Skills', done: profile.skills.length > 0 },
    {
      key: 'preferences',
      label: 'Expected CTC and notice period',
      done: profile.preferences.expectedCtc !== null && profile.preferences.noticePeriodDays !== null,
    },
    {
      key: 'eligibility',
      label: 'Confirmed work authorization',
      done: profile.eligibility.confirmed && profile.eligibility.authorizedToWork !== '',
    },
    { key: 'social', label: 'LinkedIn profile', done: !!profile.social.linkedin },
    { key: 'resume', label: 'At least one resume', done: extras.resumeCount > 0 },
    { key: 'answers', label: 'Reusable answers', done: extras.answerCount > 0 },
  ];
  const done = items.filter((i) => i.done).length;
  return {
    percent: Math.round((done / items.length) * 100),
    items,
    missing: items.filter((i) => !i.done).map((i) => i.label),
  };
}
