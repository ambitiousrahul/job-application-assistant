import type { PageContextInfo } from './types';

export type AtsId = 'generic' | 'teamtailor' | 'atomshr' | 'workday' | 'ericsson-pcs' | 'sap';

const HOST_RULES: Array<[AtsId, RegExp]> = [
  ['workday', /(^|\.)(myworkdayjobs|myworkdaysite|workday)\.com$/],
  ['teamtailor', /(^|\.)teamtailor\.com$/],
  ['atomshr', /(^|\.)atoms-?hr\.[a-z.]+$|(^|\.)atomshr\./],
  ['sap', /(^|\.)(successfactors\.(com|eu)|sapsf\.(com|eu)|jobs\.sap\.com)$/],
  ['ericsson-pcs', /(^|\.)jobs\.ericsson\.com$/],
];

const GENERATOR_RULES: Array<[AtsId, RegExp]> = [
  ['teamtailor', /teamtailor/i],
  ['workday', /workday/i],
];

/** Best guess of the hiring platform from the hostname, then page metadata and markup. Unknown pages are `generic`. */
export function detectAts(context: Pick<PageContextInfo, 'hostname'>, doc?: Document): AtsId {
  const host = context.hostname.toLowerCase();
  for (const [id, pattern] of HOST_RULES) if (pattern.test(host)) return id;
  if (!doc) return 'generic';

  const generator = doc.querySelector('meta[name="generator"]')?.getAttribute('content') ?? '';
  for (const [id, pattern] of GENERATOR_RULES) if (pattern.test(generator)) return id;

  if (doc.querySelector('[data-automation-id^="jobPosting"], [data-automation-id="jobPostingPage"]')) return 'workday';
  if (doc.querySelector('script[src*="teamtailor"], link[href*="teamtailor"]')) return 'teamtailor';
  return 'generic';
}
