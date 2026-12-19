import { z } from 'zod';

export const EmploymentSchema = z
  .object({
    id: z.string().min(1),
    employer: z.string().trim().min(1, 'Employer is required'),
    designation: z.string().trim().min(1, 'Designation is required'),
    location: z.string().trim().default(''),
    startDate: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM'),
    endDate: z.union([z.literal(''), z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM')]).default(''),
    current: z.boolean().default(false),
    responsibilities: z.string().trim().default(''),
  })
  .refine((e) => e.current || e.endDate !== '', { path: ['endDate'], message: 'End date required for past roles' })
  .refine((e) => e.current || e.endDate === '' || e.endDate >= e.startDate, {
    path: ['endDate'],
    message: 'End date is before start date',
  });

export type Employment = z.infer<typeof EmploymentSchema>;

export function emptyEmployment(id: string): Employment {
  return {
    id,
    employer: '',
    designation: '',
    location: '',
    startDate: '',
    endDate: '',
    current: false,
    responsibilities: '',
  };
}

function monthIndex(ym: string): number {
  const [y, m] = ym.split('-').map(Number);
  return (y ?? 0) * 12 + ((m ?? 1) - 1);
}

/** Total experience in years across all roles; overlapping periods are counted once. */
export function computeExperienceYears(entries: Employment[], now: Date = new Date()): number {
  const nowIdx = now.getFullYear() * 12 + now.getMonth();
  const ranges = entries
    .filter((e) => /^\d{4}-\d{2}$/.test(e.startDate))
    .map((e) => {
      const start = monthIndex(e.startDate);
      const end = e.current || !e.endDate ? nowIdx : monthIndex(e.endDate);
      return [start, Math.max(start, end)] as [number, number];
    })
    .sort((a, b) => a[0] - b[0]);

  let months = 0;
  let curStart = -1;
  let curEnd = -1;
  for (const [s, e] of ranges) {
    if (curEnd < 0 || s > curEnd) {
      if (curEnd >= 0) months += curEnd - curStart;
      curStart = s;
      curEnd = e;
    } else {
      curEnd = Math.max(curEnd, e);
    }
  }
  if (curEnd >= 0) months += curEnd - curStart;
  return Math.round((months / 12) * 10) / 10;
}

export function currentEmployment(entries: Employment[]): Employment | undefined {
  return entries.find((e) => e.current) ?? [...entries].sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
}
