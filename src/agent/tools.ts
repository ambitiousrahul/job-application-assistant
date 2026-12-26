import { z } from 'zod';
import type { MasterProfile } from '../profile/candidate-profile';
import type { JobApplication } from '../storage/application-state';

export interface PageSnapshot {
  title: string;
  url: string;
  text: string;
}

export interface ToolDeps {
  readPage: () => Promise<PageSnapshot>;
  profile: () => Promise<MasterProfile>;
  applications: () => Promise<JobApplication[]>;
}

export interface Tool {
  name: string;
  description: string;
  /** Shown to the LLM so it knows which args to send. */
  argsHelp: string;
  schema: z.ZodType;
  run: (args: never, deps: ToolDeps) => Promise<unknown>;
}

const KNOWN_ATS = ['greenhouse.io', 'lever.co', 'myworkdayjobs.com', 'myworkdaysite.com', 'teamtailor.com', 'ashbyhq.com', 'smartrecruiters.com', 'icims.com'];

const NoArgs = z.object({});
const DomainArgs = z.object({ url: z.string().min(1), company: z.string().min(1) });
const SkillArgs = z.object({ requirements: z.array(z.string()).min(1) });
const HistoryArgs = z.object({ company: z.string().min(1) });

function tool<S extends z.ZodType>(
  def: Omit<Tool, 'schema' | 'run'> & { schema: S; run: (args: z.infer<S>, deps: ToolDeps) => Promise<unknown> },
): Tool {
  return def as unknown as Tool;
}

export const TOOLS: Tool[] = [
  tool({
    name: 'read_job_page',
    description: 'Reads the job posting open in the active browser tab (title, URL, visible text).',
    argsHelp: '{}',
    schema: NoArgs,
    run: async (_args, deps) => {
      const page = await deps.readPage();
      if (page.text.trim().length < 80) {
        throw new Error('The page has almost no readable text. Open a job posting tab and try again.');
      }
      return page;
    },
  }),
  tool({
    name: 'check_apply_domain',
    description: 'Checks whether a URL belongs to the company or to a known applicant tracking system (ATS).',
    argsHelp: '{"url": "<page url>", "company": "<company name>"}',
    schema: DomainArgs,
    run: async ({ url, company }) => {
      let host: string;
      try {
        host = new URL(url).hostname.toLowerCase();
      } catch {
        throw new Error(`"${url}" is not a valid URL. Pass the full URL returned by read_job_page.`);
      }
      const slug = company.toLowerCase().replace(/[^a-z0-9]/g, '');
      const ats = KNOWN_ATS.find((d) => host === d || host.endsWith(`.${d}`));
      if (slug && host.replace(/[^a-z0-9]/g, '').includes(slug)) return { host, result: 'matches_company' };
      if (ats) return { host, result: 'known_ats', ats };
      return { host, result: 'unrecognized' };
    },
  }),
  tool({
    name: 'match_my_skills',
    description: "Compares job requirements against the user's saved profile skills.",
    argsHelp: '{"requirements": ["React", "5+ years TypeScript", ...]}',
    schema: SkillArgs,
    run: async ({ requirements }, deps) => {
      const profile = await deps.profile();
      if (profile.skills.length === 0) {
        throw new Error('The profile has no skills saved. Ask the user to add skills in the Profile tab.');
      }
      const names = profile.skills.map((s) => s.name.toLowerCase());
      const matched: string[] = [];
      const missing: string[] = [];
      for (const req of requirements) {
        const lower = req.toLowerCase();
        (names.some((n) => lower.includes(n)) ? matched : missing).push(req);
      }
      return { matched, missing, matchPercent: Math.round((matched.length / requirements.length) * 100) };
    },
  }),
  tool({
    name: 'check_application_history',
    description: 'Looks up whether the user already applied to or started an application with a company.',
    argsHelp: '{"company": "<company name>"}',
    schema: HistoryArgs,
    run: async ({ company }, deps) => {
      const needle = company.toLowerCase();
      const hits = (await deps.applications())
        .filter((a) => a.company.toLowerCase().includes(needle))
        .map((a) => ({ jobTitle: a.jobTitle, status: a.status, updatedAt: a.updatedAt }));
      return hits.length ? { found: true, applications: hits } : { found: false };
    },
  }),
];
