import { z } from 'zod';

export const EducationSchema = z.object({
  id: z.string().min(1),
  degree: z.string().trim().min(1, 'Degree is required'),
  fieldOfStudy: z.string().trim().default(''),
  institution: z.string().trim().min(1, 'Institution is required'),
  graduationYear: z.number().int().min(1950).max(2100).nullable().default(null),
  grade: z.string().trim().default(''),
});

export type Education = z.infer<typeof EducationSchema>;

export function emptyEducation(id: string): Education {
  return { id, degree: '', fieldOfStudy: '', institution: '', graduationYear: null, grade: '' };
}

export type DegreeLevel = 'doctorate' | 'master' | 'bachelor' | 'diploma' | 'secondary' | 'unknown';

const LEVEL_RANK: Record<DegreeLevel, number> = {
  doctorate: 5,
  master: 4,
  bachelor: 3,
  diploma: 2,
  secondary: 1,
  unknown: 0,
};

export function degreeLevel(text: string): DegreeLevel {
  const t = ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;
  if (/ (ph ?d|doctorate|doctoral|dphil) /.test(t)) return 'doctorate';
  if (/ (master|masters|mtech|m tech|msc|m sc|mba|mca|m e|ms|m s|mphil|pgdm|post graduate|postgraduate) /.test(t))
    return 'master';
  if (/ (bachelor|bachelors|btech|b tech|be|b e|bsc|b sc|bca|bcom|b com|ba|b a|bba|undergraduate|graduate) /.test(t))
    return 'bachelor';
  if (/ (diploma|associate|polytechnic) /.test(t)) return 'diploma';
  if (/ (high school|secondary|12th|10th|hsc|ssc|intermediate|ged) /.test(t)) return 'secondary';
  return 'unknown';
}

/** Highest degree first; ties broken by most recent graduation year. */
export function highestEducation(entries: Education[]): Education | undefined {
  return [...entries].sort((a, b) => {
    const rank = LEVEL_RANK[degreeLevel(b.degree)] - LEVEL_RANK[degreeLevel(a.degree)];
    if (rank !== 0) return rank;
    return (b.graduationYear ?? 0) - (a.graduationYear ?? 0);
  })[0];
}
