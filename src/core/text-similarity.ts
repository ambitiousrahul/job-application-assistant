const STOPWORDS = new Set([
  'the', 'a', 'an', 'of', 'in', 'on', 'at', 'to', 'for', 'and', 'or', 'your', 'you', 'please', 'enter', 'select',
  'choose', 'provide', 'what', 'is', 'are', 'do', 'does', 'have', 'has', 'with', 'my', 'mandatory', 'required',
  'optional', 'this', 'that', 'if', 'any', 'be', 'will', 'can', 'would', 'which', 'how', 'kindly', 'type', 'fill',
  'add', 'upload', 'attach', 'here', 'we', 'our', 'us', 'i', 'am', 'as',
]);

/** Lowercase, accent-free, punctuation-free text with common spelling variants collapsed. */
export function normalizeForMatch(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/\be[\s-]?mail\b/g, 'email')
    .replace(/\bpin[\s-]?code\b/g, 'pincode')
    .replace(/\bzip[\s-]?code\b/g, 'zipcode')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9+]+/g, ' ')
    .trim();
}

function stem(token: string): string {
  return token.length > 3 && token.endsWith('s') && !token.endsWith('ss') ? token.slice(0, -1) : token;
}

export function tokenize(text: string): string[] {
  return normalizeForMatch(text)
    .split(' ')
    .filter((t) => t && !STOPWORDS.has(t))
    .map(stem);
}

export function containsPhrase(tokens: string[], phrase: string[]): boolean {
  if (phrase.length === 0 || phrase.length > tokens.length) return false;
  for (let i = 0; i <= tokens.length - phrase.length; i++) {
    if (phrase.every((p, j) => tokens[i + j] === p)) return true;
  }
  return false;
}

export function sameTokens(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((t, i) => t === b[i]);
}

export function tokenDice(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const setB = new Set(b);
  const overlap = new Set(a.filter((t) => setB.has(t))).size;
  return (2 * overlap) / (new Set(a).size + setB.size);
}

function trigrams(text: string): Set<string> {
  const padded = `  ${text} `;
  const out = new Set<string>();
  for (let i = 0; i < padded.length - 2; i++) out.add(padded.slice(i, i + 3));
  return out;
}

export function trigramDice(a: string, b: string): number {
  const ta = trigrams(a);
  const tb = trigrams(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let overlap = 0;
  for (const t of ta) if (tb.has(t)) overlap++;
  return (2 * overlap) / (ta.size + tb.size);
}

/** 0..1 blend of token overlap and character-trigram overlap; tolerant of word order and small typos. */
export function similarity(a: string, b: string): number {
  const ta = tokenize(a);
  const tb = tokenize(b);
  if (ta.length === 0 || tb.length === 0) return 0;
  return 0.6 * tokenDice(ta, tb) + 0.4 * trigramDice(ta.join(' '), tb.join(' '));
}
