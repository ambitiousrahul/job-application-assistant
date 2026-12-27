import { describe, expect, it } from 'vitest';
import { runAgent, MAX_STEPS, type AgentEvent } from '../../src/agent/loop';
import type { ToolDeps } from '../../src/agent/tools';
import type { LlmProvider } from '../../src/llm/provider';

function scripted(replies: object[]): { provider: LlmProvider; prompts: string[] } {
  const prompts: string[] = [];
  let i = 0;
  const provider: LlmProvider = {
    id: 'ollama',
    model: 'fake',
    generateJson: async (prompt) => {
      prompts.push(prompt);
      return { text: JSON.stringify(replies[Math.min(i++, replies.length - 1)]), usage: { inputTokens: 0, outputTokens: 0 } };
    },
    streamText: async () => {
      throw new Error('unused');
    },
  };
  return { provider, prompts };
}

const deps: ToolDeps = {
  readPage: async () => ({ title: 'Dev', url: 'https://jobs.lever.co/acme/1', text: 'x'.repeat(200) }),
  profile: async () => ({ skills: [{ name: 'React' }] }) as never,
  applications: async () => [],
};

const call = (action: string, args: object = {}) => ({ thought: 't', action, args, answer: '' });

describe('agent loop', () => {
  it('resends the full history each round and ends on final', async () => {
    const { provider, prompts } = scripted([
      call('read_job_page'),
      call('check_apply_domain', { url: 'https://jobs.lever.co/acme/1', company: 'Acme' }),
      { thought: 'done', action: 'final', args: {}, answer: 'legit' },
    ]);
    const events: AgentEvent[] = [];
    const steps = await runAgent({ provider, deps, query: 'q', onEvent: (e) => events.push(e) });
    expect(steps).toHaveLength(3);
    expect(prompts).toHaveLength(3);
    expect(prompts[2]).toContain('read_job_page');
    expect(prompts[2]).toContain('known_ats');
    expect(events.filter((e) => e.type === 'thinking')).toHaveLength(3);
    expect(events.filter((e) => e.type === 'llm_request').map((e) => e.prompt)).toEqual(prompts);
    expect(events.filter((e) => e.type === 'llm_response')).toHaveLength(prompts.length);
    expect(JSON.parse(events.find((e) => e.type === 'llm_response')?.response ?? '{}').action).toBe('read_job_page');
  });

  it('retries an invalid tool argument shape before executing the tool', async () => {
    const { provider, prompts } = scripted([
      call('match_my_skills'),
      call('match_my_skills', { requirements: ['React'] }),
      { thought: '', action: 'final', args: {}, answer: 'unknown' },
    ]);
    const events: AgentEvent[] = [];
    const steps = await runAgent({ provider, deps, query: 'q', onEvent: (e) => events.push(e) });
    expect(prompts[1]).toContain('requirements');
    expect(steps[0]).toMatchObject({ kind: 'tool', isError: false });
    expect(events.filter((e) => e.type === 'llm_request').map((e) => e.prompt)).toEqual(prompts);
    expect(events.filter((e) => e.type === 'llm_request')).toHaveLength(3);
  });

  it('feeds tool execution errors back instead of throwing', async () => {
    const { provider, prompts } = scripted([
      call('match_my_skills', { requirements: ['React'] }),
      { thought: '', action: 'final', args: {}, answer: 'unknown' },
    ]);
    const noSkills = { ...deps, profile: async () => ({ skills: [] }) as never };
    const steps = await runAgent({ provider, deps: noSkills, query: 'q', onEvent: () => {} });
    expect(steps[0]).toMatchObject({ kind: 'tool', isError: true });
    expect(prompts[1]).toContain('The profile has no skills saved');
  });

  it('stops at the step cap', async () => {
    const { provider } = scripted([call('read_job_page')]);
    const steps = await runAgent({ provider, deps, query: 'q', onEvent: () => {} });
    expect(steps).toHaveLength(MAX_STEPS + 1);
    expect(steps.at(-1)?.kind).toBe('final');
  });
});
