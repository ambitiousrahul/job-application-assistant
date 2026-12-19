import type { FieldType } from './types';

/** Stable keys for everything the profile can supply. */
export const CF = {
  firstName: 'candidate.firstName',
  lastName: 'candidate.lastName',
  fullName: 'candidate.fullName',
  email: 'candidate.email',
  phone: 'candidate.phone',
  phoneCountryCode: 'candidate.phoneCountryCode',
  addressLine1: 'candidate.addressLine1',
  addressLine2: 'candidate.addressLine2',
  city: 'candidate.city',
  state: 'candidate.state',
  postalCode: 'candidate.postalCode',
  country: 'candidate.country',
  currentLocation: 'candidate.currentLocation',
  totalExperience: 'professional.totalExperience',
  currentDesignation: 'professional.currentDesignation',
  currentEmployer: 'professional.currentEmployer',
  summary: 'professional.summary',
  highestDegree: 'education.highestDegree',
  fieldOfStudy: 'education.fieldOfStudy',
  institution: 'education.institution',
  graduationYear: 'education.graduationYear',
  expectedCtc: 'preferences.expectedCtc',
  currentCtc: 'preferences.currentCtc',
  noticePeriod: 'preferences.noticePeriod',
  preferredLocation: 'preferences.preferredLocation',
  willingToRelocate: 'preferences.willingToRelocate',
  authorizedToWork: 'eligibility.authorizedToWork',
  requiresSponsorship: 'eligibility.requiresSponsorship',
  linkedin: 'social.linkedin',
  github: 'social.github',
  portfolio: 'social.portfolio',
  website: 'social.website',
  resume: 'documents.resume',
  coverLetter: 'documents.coverLetter',
  consent: 'consent.agreement',
  legalDeclaration: 'legal.declaration',
  gender: 'demographic.gender',
  ethnicity: 'demographic.ethnicity',
  veteran: 'demographic.veteran',
  disability: 'demographic.disability',
  demographicOther: 'demographic.other',
} as const;

export type CanonicalKey = (typeof CF)[keyof typeof CF];

/**
 * normal  - autofill when confident
 * review  - always filled with a visual review indicator (units/format risk)
 * confirm - proposed, but only filled after the user explicitly approves (legal weight)
 * manual  - never filled; left to the user
 */
export type Sensitivity = 'normal' | 'review' | 'confirm' | 'manual';

export interface CanonicalFieldDef {
  key: CanonicalKey;
  label: string;
  aliases: string[];
  accepts: FieldType[];
  sensitivity: Sensitivity;
  /** HTML autocomplete tokens that identify this field with near certainty. */
  autocomplete?: string[];
  /** Confidence granted purely by the input type (e.g. type=email). */
  typeConfidence?: Partial<Record<FieldType, number>>;
  manualReason?: string;
}

const TEXT: FieldType[] = ['text', 'textarea', 'unknown'];
const TEXT_OR_COMBO: FieldType[] = ['text', 'combobox', 'unknown'];
const CHOICE: FieldType[] = ['text', 'select', 'combobox', 'radio', 'unknown'];
const NUMERIC: FieldType[] = ['number', 'text', 'select', 'combobox', 'radio'];
const YES_NO: FieldType[] = ['radio', 'select', 'checkbox', 'combobox'];
const URLS: FieldType[] = ['url', 'text', 'unknown'];

export const CANONICAL_FIELDS: CanonicalFieldDef[] = [
  { key: CF.firstName, label: 'First name', aliases: ['first name', 'given name', 'forename'], accepts: TEXT_OR_COMBO, sensitivity: 'normal', autocomplete: ['given-name'] },
  { key: CF.lastName, label: 'Last name', aliases: ['last name', 'surname', 'family name', 'second name'], accepts: TEXT_OR_COMBO, sensitivity: 'normal', autocomplete: ['family-name'] },
  { key: CF.fullName, label: 'Full name', aliases: ['full name', 'name', 'candidate name', 'applicant name', 'legal name', 'your name', 'complete name'], accepts: TEXT_OR_COMBO, sensitivity: 'normal', autocomplete: ['name'] },
  { key: CF.email, label: 'Email', aliases: ['email', 'email address', 'email id', 'mail id', 'confirm email', 'primary email', 'contact email'], accepts: ['email', 'text', 'unknown'], sensitivity: 'normal', autocomplete: ['email'], typeConfidence: { email: 0.97 } },
  { key: CF.phoneCountryCode, label: 'Phone country code', aliases: ['country code', 'phone code', 'dial code', 'isd code', 'calling code', 'phone country code', 'mobile country code'], accepts: ['select', 'combobox', 'text', 'tel'], sensitivity: 'normal', autocomplete: ['tel-country-code'] },
  { key: CF.phone, label: 'Phone', aliases: ['phone', 'phone number', 'mobile', 'mobile number', 'mobile no', 'contact number', 'contact no', 'telephone', 'cell', 'cell phone', 'primary phone'], accepts: ['tel', 'text', 'number', 'unknown'], sensitivity: 'normal', autocomplete: ['tel', 'tel-national'], typeConfidence: { tel: 0.9 } },
  { key: CF.addressLine1, label: 'Address line 1', aliases: ['address', 'address line 1', 'address 1', 'street address', 'street', 'current address'], accepts: TEXT, sensitivity: 'normal', autocomplete: ['address-line1', 'street-address'] },
  { key: CF.addressLine2, label: 'Address line 2', aliases: ['address line 2', 'address 2', 'apartment', 'suite', 'apt'], accepts: TEXT, sensitivity: 'normal', autocomplete: ['address-line2'] },
  { key: CF.city, label: 'City', aliases: ['city', 'town', 'city of residence', 'current city'], accepts: [...TEXT_OR_COMBO, 'select'], sensitivity: 'normal', autocomplete: ['address-level2'] },
  { key: CF.state, label: 'State / Province', aliases: ['state', 'province', 'region', 'state province', 'county', 'state of residence'], accepts: [...TEXT_OR_COMBO, 'select'], sensitivity: 'normal', autocomplete: ['address-level1'] },
  { key: CF.postalCode, label: 'Postal code', aliases: ['postal code', 'zipcode', 'pincode', 'postcode', 'zip', 'zip postal code'], accepts: ['text', 'number', 'unknown'], sensitivity: 'normal', autocomplete: ['postal-code'] },
  { key: CF.country, label: 'Country', aliases: ['country', 'country of residence', 'country region', 'nation'], accepts: CHOICE, sensitivity: 'normal', autocomplete: ['country', 'country-name'] },
  { key: CF.currentLocation, label: 'Current location', aliases: ['location', 'current location', 'present location', 'where are you based', 'where are you located', 'city country'], accepts: TEXT_OR_COMBO, sensitivity: 'normal' },
  { key: CF.totalExperience, label: 'Total experience (years)', aliases: ['total experience', 'overall experience', 'overall work experience', 'total work experience', 'total years of experience', 'years of experience', 'experience in years', 'experience years', 'total it experience', 'relevant experience'], accepts: NUMERIC, sensitivity: 'normal' },
  { key: CF.currentDesignation, label: 'Current designation', aliases: ['current designation', 'current job title', 'current title', 'job title', 'designation', 'current role', 'present designation', 'current position'], accepts: TEXT_OR_COMBO, sensitivity: 'normal', autocomplete: ['organization-title'] },
  { key: CF.currentEmployer, label: 'Current employer', aliases: ['current employer', 'current company', 'current organization', 'current organisation', 'present employer', 'present company', 'employer', 'company', 'company name', 'organization', 'organisation'], accepts: TEXT_OR_COMBO, sensitivity: 'normal', autocomplete: ['organization'] },
  { key: CF.summary, label: 'Professional summary', aliases: ['professional summary', 'summary', 'about you', 'about yourself', 'tell us about yourself', 'bio', 'headline', 'profile summary'], accepts: ['textarea', 'text', 'unknown'], sensitivity: 'review' },
  { key: CF.highestDegree, label: 'Highest degree', aliases: ['highest qualification', 'highest degree', 'highest education', 'highest education level', 'education level', 'degree', 'qualification', 'education'], accepts: CHOICE, sensitivity: 'normal' },
  { key: CF.fieldOfStudy, label: 'Field of study', aliases: ['field of study', 'major', 'specialization', 'specialisation', 'branch', 'stream', 'discipline', 'area of study'], accepts: CHOICE, sensitivity: 'normal' },
  { key: CF.institution, label: 'University / college', aliases: ['university', 'college', 'institution', 'school', 'institute', 'university name', 'college name', 'school name', 'institution name'], accepts: TEXT_OR_COMBO, sensitivity: 'normal' },
  { key: CF.graduationYear, label: 'Graduation year', aliases: ['graduation year', 'year of graduation', 'passing year', 'year of passing', 'year of completion', 'completion year', 'graduation'], accepts: ['text', 'number', 'select', 'combobox'], sensitivity: 'normal' },
  { key: CF.expectedCtc, label: 'Expected CTC', aliases: ['expected ctc', 'expected salary', 'salary expectation', 'expected compensation', 'desired salary', 'expected package', 'ectc', 'expected annual salary', 'expected pay', 'salary expectations'], accepts: NUMERIC, sensitivity: 'review' },
  { key: CF.currentCtc, label: 'Current CTC', aliases: ['current ctc', 'current salary', 'current compensation', 'present salary', 'current package', 'cctc', 'current annual salary', 'fixed ctc', 'current pay'], accepts: NUMERIC, sensitivity: 'review' },
  { key: CF.noticePeriod, label: 'Notice period', aliases: ['notice period', 'notice', 'notice period days', 'how soon can you join', 'joining time', 'availability to join', 'days to join', 'lwd', 'serving notice'], accepts: NUMERIC, sensitivity: 'normal' },
  { key: CF.preferredLocation, label: 'Preferred location', aliases: ['preferred location', 'preferred work location', 'location preference', 'preferred city', 'desired location', 'preferred job location'], accepts: TEXT_OR_COMBO.concat(['select', 'radio']), sensitivity: 'normal' },
  { key: CF.willingToRelocate, label: 'Willing to relocate', aliases: ['willing to relocate', 'open to relocation', 'relocate', 'relocation', 'ready to relocate'], accepts: YES_NO, sensitivity: 'normal' },
  { key: CF.authorizedToWork, label: 'Authorized to work', aliases: ['authorized to work', 'authorised to work', 'legally authorized', 'legally authorised', 'work authorization', 'work authorisation', 'eligible to work', 'right to work', 'legally eligible to work', 'work permit'], accepts: YES_NO, sensitivity: 'confirm' },
  { key: CF.requiresSponsorship, label: 'Requires visa sponsorship', aliases: ['require sponsorship', 'requires sponsorship', 'visa sponsorship', 'need sponsorship', 'sponsorship', 'require visa', 'work visa sponsorship', 'immigration sponsorship'], accepts: YES_NO, sensitivity: 'confirm' },
  { key: CF.linkedin, label: 'LinkedIn', aliases: ['linkedin', 'linkedin profile', 'linkedin url', 'linkedin profile url', 'linkedin link'], accepts: URLS, sensitivity: 'normal', typeConfidence: {} },
  { key: CF.github, label: 'GitHub', aliases: ['github', 'github profile', 'github url', 'github link'], accepts: URLS, sensitivity: 'normal' },
  { key: CF.portfolio, label: 'Portfolio', aliases: ['portfolio', 'portfolio url', 'portfolio link', 'portfolio website', 'work samples'], accepts: URLS, sensitivity: 'normal' },
  { key: CF.website, label: 'Website', aliases: ['website', 'personal website', 'web site', 'personal site', 'homepage', 'blog', 'website url'], accepts: URLS, sensitivity: 'normal', autocomplete: ['url'] },
  { key: CF.resume, label: 'Resume', aliases: ['resume', 'cv', 'curriculum vitae', 'resume cv', 'resume file', 'cv resume', 'upload resume', 'attach resume', 'upload cv'], accepts: ['file'], sensitivity: 'normal' },
  { key: CF.coverLetter, label: 'Cover letter', aliases: ['cover letter', 'covering letter', 'letter of motivation', 'motivation letter'], accepts: ['file'], sensitivity: 'normal' },
  {
    key: CF.consent, label: 'Consent / agreement',
    aliases: ['i agree', 'i accept', 'i consent', 'i authorize', 'i authorise', 'i acknowledge', 'i certify', 'i declare', 'terms and conditions', 'terms of service', 'terms of use', 'privacy policy', 'privacy notice', 'data processing', 'data protection', 'gdpr', 'consent', 'agree to', 'accept the terms', 'talent community', 'receive emails', 'future opportunities'],
    accepts: ['checkbox', 'radio'], sensitivity: 'manual', manualReason: 'Consent must be given by you personally.',
  },
  {
    key: CF.legalDeclaration, label: 'Legal declaration',
    aliases: ['convicted', 'criminal record', 'criminal offence', 'background check', 'non compete', 'conflict of interest', 'previously employed', 'worked for us before', 'relatives employed', 'government official', 'declaration', 'sanctions'],
    accepts: ['checkbox', 'radio', 'select', 'combobox', 'text', 'textarea'], sensitivity: 'manual', manualReason: 'Legal declarations must be answered by you.',
  },
  { key: CF.gender, label: 'Gender', aliases: ['gender', 'gender identity', 'sex', 'pronouns'], accepts: [...CHOICE, 'checkbox'], sensitivity: 'manual', manualReason: 'Voluntary demographic disclosure, left to you.' },
  { key: CF.ethnicity, label: 'Race / ethnicity', aliases: ['race', 'ethnicity', 'ethnic origin', 'hispanic', 'latino', 'racial'], accepts: [...CHOICE, 'checkbox'], sensitivity: 'manual', manualReason: 'Voluntary demographic disclosure, left to you.' },
  { key: CF.veteran, label: 'Veteran status', aliases: ['veteran', 'veteran status', 'military service', 'protected veteran'], accepts: [...CHOICE, 'checkbox'], sensitivity: 'manual', manualReason: 'Voluntary demographic disclosure, left to you.' },
  { key: CF.disability, label: 'Disability status', aliases: ['disability', 'disabled', 'disability status', 'handicap', 'special needs'], accepts: [...CHOICE, 'checkbox'], sensitivity: 'manual', manualReason: 'Voluntary demographic disclosure, left to you.' },
  { key: CF.demographicOther, label: 'Other demographic', aliases: ['sexual orientation', 'religion', 'caste', 'marital status', 'date of birth', 'dob', 'nationality', 'citizenship', 'age'], accepts: [...CHOICE, 'checkbox', 'date'], sensitivity: 'manual', manualReason: 'Personal disclosure, left to you.' },
];

export const CANONICAL_BY_KEY: ReadonlyMap<string, CanonicalFieldDef> = new Map(
  CANONICAL_FIELDS.map((def) => [def.key, def]),
);
