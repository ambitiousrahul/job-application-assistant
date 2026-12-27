import { z } from 'zod';
import { generateStructured, type LlmProvider } from '../llm/provider';
import { TOOLS, type Tool, type ToolDeps } from './tools';

export const MAX_STEPS = 6;

export type Step =
  | { kind: 'tool'; round: number; thought: string; tool: string; args: unknown; result: string; isError: boolean }
  | { kind: 'final'; round: number; thought: string; answer: string };

export interface AgentDecision {
  thought: string;
  action: string;
  args: unknown;
  answer: string;
}

export type AgentEvent =
  | { type: 'thinking'; round: number }
  | { type: 'llm_request'; round: number; attempt: number; prompt: string }
  | { type: 'llm_response'; round: number; attempt: number; response: string }
  | { type: 'running_tool'; round: number; tool: string }
  | { type: 'step'; step: Step };

const toolDecisions = TOOLS.map((tool) => z.object({
  thought: z.string(),
  action: z.literal(tool.name),
  args: tool.schema,
  answer: z.string(),
}));

const DecisionSchema = z.union([
  z.object({ thought: z.string(), action: z.literal('final'), args: z.object({}), answer: z.string() }),
  ...toolDecisions,
] as [z.ZodType, ...z.ZodType[]]);

const SYSTEM_PROMPT = `You are a job-posting verification agent inside a browser extension.
Decide if the job in the user's active tab looks legitimate, whether the user fits it, and whether they already applied.
Never guess facts you can look up: call a tool first. Base every claim on tool results.
If a tool returns an error, read it and fix your next call or explain the limitation.
Each turn, reply with JSON: {"thought": short reasoning, "action": a tool name or "final", "args": a JSON object matching that tool's schema, "answer": ""}.
When you have enough evidence, set action to "final" and put the verdict in "answer": legitimacy (legit/suspicious/unknown), fit, already applied, and a next step, each with the evidence used. Use "unknown" if evidence is missing.`;

function describeTools(): string {
  return TOOLS.map((t) => `- ${t.name}: ${t.description} args: ${t.argsHelp}`).join('\n');
}

/** The whole transcript is resent every round so the LLM sees every earlier call and result. */
function buildPrompt(query: string, history: Step[]): string {
  const lines = [SYSTEM_PROMPT, `Tools:\n${describeTools()}`, `User: ${query}`];
  for (const step of history) {
    if (step.kind === 'tool') {
      lines.push(
        `Assistant thought: ${step.thought}`,
        `Assistant tool call: ${step.tool}(${JSON.stringify(step.args)})`,
        `Tool result${step.isError ? ' (ERROR)' : ''}: ${step.result}`,
      );
    }
  }
  lines.push(`Step ${history.length + 1} of ${MAX_STEPS}. What next?`);
  return lines.join('\n\n');
}

async function runTool(tool: Tool | undefined, args: unknown, deps: ToolDeps): Promise<{ args: unknown; result: string; isError: boolean }> {
  if (!tool) return { args, result: `Unknown tool. Available: ${TOOLS.map((t) => t.name).join(', ')}.`, isError: true };
  const checked = tool.schema.safeParse(args);
  if (!checked.success) {
    return { args, result: `Bad args for ${tool.name}. Expected ${tool.argsHelp}. ${checked.error.issues[0]?.message ?? ''}`, isError: true };
  }
  try {
    const out = await tool.run(checked.data as never, deps);
    return { args: checked.data, result: JSON.stringify(out).slice(0, 4500), isError: false };
  } catch (e) {
    return { args: checked.data, result: e instanceof Error ? e.message : String(e), isError: true };
  }
}

export async function runAgent(opts: {
  provider: LlmProvider;
  deps: ToolDeps;
  query: string;
  onEvent: (event: AgentEvent) => void;
  signal?: AbortSignal;
}): Promise<Step[]> {
  const { provider, deps, query, onEvent, signal } = opts;
  const history: Step[] = [];

  for (let round = 1; round <= MAX_STEPS; round++) {
    onEvent({ type: 'thinking', round });
    const prompt = buildPrompt(query, history);
    const { data: generated } = await generateStructured(provider, DecisionSchema, prompt, signal, (event) => {
      if (event.phase === 'request') {
        onEvent({ type: 'llm_request', round, attempt: event.attempt, prompt: event.prompt });
      } else {
        onEvent({ type: 'llm_response', round, attempt: event.attempt, response: event.response ?? '' });
      }
    });
    const data = generated as AgentDecision;

    if (data.action === 'final') {
      const step: Step = { kind: 'final', round, thought: data.thought, answer: data.answer || 'No verdict produced.' };
      history.push(step);
      onEvent({ type: 'step', step });
      return history;
    }

    onEvent({ type: 'running_tool', round, tool: data.action });
    const outcome = await runTool(TOOLS.find((t) => t.name === data.action), data.args, deps);
    const step: Step = { kind: 'tool', round, thought: data.thought, tool: data.action, ...outcome };
    history.push(step);
    onEvent({ type: 'step', step });
  }

  const step: Step = {
    kind: 'final',
    round: MAX_STEPS,
    thought: 'Step limit reached.',
    answer: `Stopped after ${MAX_STEPS} steps without a verdict. Review the tool results above.`,
  };
  history.push(step);
  onEvent({ type: 'step', step });
  return history;
}
