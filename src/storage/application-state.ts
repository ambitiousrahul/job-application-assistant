import { z } from 'zod';

export const APPLICATION_STATUSES = ['detected', 'in_progress', 'needs_review', 'submitted', 'failed'] as const;

export const JobApplicationSchema = z.object({
  id: z.string().min(1),
  company: z.string().default(''),
  jobTitle: z.string().default(''),
  jobUrl: z.string().default(''),
  requisitionId: z.string().optional(),
  atsType: z.string().default('generic'),
  selectedResumeId: z.string().optional(),
  status: z.enum(APPLICATION_STATUSES),
  completedSteps: z.array(z.string()).default([]),
  pendingFields: z.array(z.string()).default([]),
  // Last known step and field-level snapshot let multi-step portals resume after a restart.
  lastStep: z.string().optional(),
  fieldSnapshot: z.record(z.string(), z.enum(['filled', 'pending', 'manual'])).default({}),
  createdAt: z.string(),
  updatedAt: z.string(),
  submittedAt: z.string().optional(),
});

export type JobApplication = z.infer<typeof JobApplicationSchema>;
