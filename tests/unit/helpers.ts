import type { DocumentMeta } from '../../src/documents/resume-manager';
import type { Answer } from '../../src/profile/answer-library';
import { MasterProfileSchema, type MasterProfile } from '../../src/profile/candidate-profile';
import type { FormField } from '../../src/core/types';

let counter = 0;

export function field(partial: Partial<FormField> = {}): FormField {
  counter += 1;
  return {
    id: `f${counter}`,
    type: 'text',
    label: '',
    name: '',
    placeholder: '',
    description: '',
    sectionHeading: '',
    formId: 'c1',
    required: false,
    options: [],
    value: '',
    autocomplete: '',
    maxLength: null,
    min: null,
    max: null,
    step: null,
    pattern: null,
    disabled: false,
    readOnly: false,
    ...partial,
  };
}

export const options = (...labels: string[]) => labels.map((label) => ({ value: label.toLowerCase().replace(/\s+/g, '-'), label }));

export function makeProfile(overrides: Partial<MasterProfile> = {}): MasterProfile {
  return MasterProfileSchema.parse({
    candidate: {
      firstName: 'Asha',
      lastName: 'Verma',
      email: 'asha@example.com',
      phoneCountryCode: '+91',
      phone: '9876543210',
      address: { line1: '12 MG Road', city: 'Pune', state: 'Maharashtra', postalCode: '411001', country: 'India' },
    },
    professional: {
      totalExperienceYears: 7.5,
      currentDesignation: 'Senior Engineer',
      currentEmployer: 'Acme Corp',
      summary: 'Backend engineer.',
    },
    social: { linkedin: 'https://linkedin.com/in/asha', github: 'https://github.com/asha' },
    employment: [],
    education: [
      { id: 'e1', degree: 'B.Tech', fieldOfStudy: 'Computer Science', institution: 'COEP', graduationYear: 2015, grade: '8.5' },
    ],
    preferences: { currentCtc: 20, expectedCtc: 28, currency: 'INR', noticePeriodDays: 30, preferredLocations: ['Pune'], willingToRelocate: 'yes' },
    eligibility: { authorizedCountry: 'India', authorizedToWork: 'yes', requiresSponsorship: 'no', confirmed: true },
    ...overrides,
  });
}

export function makeResume(overrides: Partial<DocumentMeta> = {}): DocumentMeta {
  return {
    id: 'doc1',
    kind: 'resume',
    label: 'Backend',
    description: '',
    keywords: [],
    fileName: 'asha-backend.pdf',
    mimeType: 'application/pdf',
    size: 1000,
    isActive: true,
    createdAt: '2024-01-01T00:00:00.000Z',
    updatedAt: '2024-01-01T00:00:00.000Z',
    ...overrides,
  };
}

export function makeAnswer(overrides: Partial<Answer> = {}): Answer {
  return {
    id: 'a1',
    question: 'Why do you want to join our company?',
    answer: 'I like building reliable systems.',
    category: 'motivation',
    tags: [],
    approved: true,
    createdAt: '2024-01-01T00:00:00.000Z',
    updatedAt: '2024-01-01T00:00:00.000Z',
    ...overrides,
  };
}
