import { normalizeForMatch, tokenDice, tokenize } from './text-similarity';
import type { FieldOption } from './types';

export interface OptionMatch {
  option: FieldOption;
  approximate: boolean;
}

/** Finds the option that best represents `desired`: exact, then whole-word containment, then fuzzy. */
export function matchOption(options: FieldOption[], desired: string, synonyms: string[] = []): OptionMatch | null {
  const wanted = [desired, ...synonyms].map(normalizeForMatch).filter(Boolean);
  if (wanted.length === 0 || options.length === 0) return null;
  const normalized = options.map((option) => ({
    option,
    label: normalizeForMatch(option.label),
    value: normalizeForMatch(option.value),
  }));

  for (const w of wanted) {
    const hit = normalized.find((o) => o.label === w || o.value === w);
    if (hit) return { option: hit.option, approximate: false };
  }
  for (const w of wanted) {
    if (w.length < 3) continue;
    const hit = normalized.find(
      (o) => o.label.length >= 3 && (` ${o.label} `.includes(` ${w} `) || ` ${w} `.includes(` ${o.label} `)),
    );
    if (hit) return { option: hit.option, approximate: false };
  }
  let best: { option: FieldOption; score: number } | null = null;
  for (const o of normalized) {
    const score = Math.max(...wanted.map((w) => tokenDice(tokenize(w), tokenize(o.label))));
    if (score >= 0.6 && (!best || score > best.score)) best = { option: o.option, score };
  }
  return best ? { option: best.option, approximate: true } : null;
}
