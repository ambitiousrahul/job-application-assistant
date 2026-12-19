import { z } from 'zod';

export const ANSWER_CATEGORIES = [
  'experience',
  'architecture',
  'motivation',
  'leadership',
  'compensation',
  'availability',
  'other',
] as const;

export const AnswerSchema = z.object({
  id: z.string().min(1),
  question: z.string().trim().min(3, 'Question is required'),
  answer: z.string().trim().min(1, 'Answer is required'),
  category: z.enum(ANSWER_CATEGORIES).default('other'),
  tags: z.array(z.string().trim().min(1)).default([]),
  // Only approved answers are ever reused for autofill.
  approved: z.boolean().default(false),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type Answer = z.infer<typeof AnswerSchema>;

export function emptyAnswer(id: string, now: string): Answer {
  return { id, question: '', answer: '', category: 'other', tags: [], approved: false, createdAt: now, updatedAt: now };
}
