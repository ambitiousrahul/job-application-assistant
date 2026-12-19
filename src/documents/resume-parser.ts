import type { Education } from '../profile/education';
import type { Employment } from '../profile/employment';
import type { MasterProfile, Skill } from '../profile/candidate-profile';
import { newId } from '../profile/schema-utils';

/**
 * Best-effort extraction from a plain-text / Markdown resume. Resumes vary a lot, so this
 * is heuristic, not a guarantee - results are always shown to the user for review before
 * anything is written to the profile (see applyParsedResume).
 */
export interface ParsedResume {
  firstName: string;
  lastName: string;
  email: string;
  phoneCountryCode: string;
  phone: string;
  linkedin: string;
  github: string;
  portfolio: string;
  website: string;
  currentDesignation: string;
  currentEmployer: string;
  summary: string;
  employment: Array<Omit<Employment, 'id'>>;
  education: Array<Omit<Education, 'id'>>;
  skills: string[];
}

const MONTHS: Record<string, string> = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
  january: '01', february: '02', march: '03', april: '04', june: '06', july: '07',
  august: '08', september: '09', october: '10', november: '11', december: '12',
};

function toYearMonth(month: string | undefined, year: string): string {
  const mm = month ? MONTHS[month.trim().toLowerCase()] : undefined;
  return `${year}-${mm ?? '01'}`;
}

const DATE_RANGE_RE =
  /([A-Za-z]{3,9}\s+)?(\d{4})\s*(?:-|–|—|to)\s*(present|current|(?:[A-Za-z]{3,9}\s+)?\d{4})/i;

interface DateRange {
  startDate: string;
  endDate: string;
  current: boolean;
  /** The matched substring, so callers can strip it out of the surrounding text. */
  match: string;
}

function parseDateRange(text: string): DateRange | null {
  const m = DATE_RANGE_RE.exec(text);
  if (!m) return null;
  const startDate = toYearMonth(m[1], m[2]!);
  const endToken = m[3]!;
  if (/^(present|current)$/i.test(endToken)) {
    return { startDate, endDate: '', current: true, match: m[0] };
  }
  const endMatch = /([A-Za-z]{3,9}\s+)?(\d{4})/.exec(endToken);
  const endDate = endMatch ? toYearMonth(endMatch[1], endMatch[2]!) : '';
  return { startDate, endDate, current: false, match: m[0] };
}

const EMAIL_RE = /[\w.+-]+@[\w-]+\.[\w.-]+/;
const PHONE_RE = /(\+\d{1,3}[\s.-]?)?\(?\d{2,4}\)?[\s.-]?\d{3,4}[\s.-]?\d{3,4}(?:[\s.-]?\d{2,4})?/;
// Bare "linkedin.com/..." / "github.com/..." are unambiguous even without a protocol or "www.",
// so they're matched directly instead of relying on a generic (protocol-only) URL pattern.
const LINKEDIN_RE = /(?:https?:\/\/)?(?:www\.)?linkedin\.com\/\S+/i;
const GITHUB_RE = /(?:https?:\/\/)?(?:www\.)?github\.com\/\S+/i;
const STACKOVERFLOW_RE = /(?:https?:\/\/)?(?:www\.)?stackoverflow\.com\/\S+/i;
const URL_RE = /https?:\/\/\S+|(?:www\.)\S+\.[a-z]{2,}\S*/i;

function cleanUrl(raw: string): string {
  return raw.replace(/[),.;|]+$/, '');
}

function extractContact(lines: string[]) {
  let email = '';
  let linkedin = '';
  let github = '';
  let portfolio = '';
  let website = '';
  let phoneCountryCode = '';
  let phone = '';

  for (const line of lines) {
    if (!email) {
      const m = EMAIL_RE.exec(line);
      if (m) email = m[0];
    }
    if (!linkedin) {
      const m = LINKEDIN_RE.exec(line);
      if (m) linkedin = cleanUrl(m[0]);
    }
    if (!github) {
      const m = GITHUB_RE.exec(line);
      if (m) github = cleanUrl(m[0]);
    }
    if (!website) {
      const m = STACKOVERFLOW_RE.exec(line);
      if (m) website = cleanUrl(m[0]);
    }
    // Generic links only count when they carry a protocol/www, so they can't be confused
    // with the domain portion of an email address (e.g. "...@outlook.com").
    const urlRe = new RegExp(URL_RE, 'gi');
    let urlMatch: RegExpExecArray | null;
    while ((urlMatch = urlRe.exec(line))) {
      const url = cleanUrl(urlMatch[0]);
      if (/linkedin\.com/i.test(url) || /github\.com/i.test(url) || /stackoverflow\.com/i.test(url)) continue;
      if (/portfolio/i.test(line)) portfolio ||= url;
      else website ||= url;
    }
    if (!phone) {
      const m = PHONE_RE.exec(line);
      if (m && m[0].replace(/\D/g, '').length >= 7) {
        const countryToken = m[1];
        const rest = countryToken ? m[0].slice(countryToken.length) : m[0];
        if (countryToken) phoneCountryCode = countryToken.replace(/[^\d+]/g, '');
        phone = rest.replace(/\D/g, '');
      }
    }
  }
  return { email, linkedin, github, portfolio, website, phoneCountryCode, phone };
}

function extractName(lines: string[]): { firstName: string; lastName: string } {
  const first = lines.find((l) => l.trim().length > 0);
  if (!first) return { firstName: '', lastName: '' };
  const heading = first.replace(/^#+\s*/, '').split(/[|,–—]/)[0]!.trim();
  const words = heading.split(/\s+/).filter(Boolean);
  if (words.length === 0) return { firstName: '', lastName: '' };
  return { firstName: words[0]!, lastName: words.slice(1).join(' ') };
}

type SectionKind = 'summary' | 'experience' | 'education' | 'skills' | 'other';

function classifySection(heading: string): SectionKind {
  const h = heading.toLowerCase();
  if (/(summary|profile|objective|about)/.test(h)) return 'summary';
  if (/(experience|employment|work history)/.test(h)) return 'experience';
  if (/education|academic/.test(h)) return 'education';
  if (/skills|technologies|competenc/.test(h)) return 'skills';
  return 'other';
}

interface Section {
  kind: SectionKind;
  lines: string[];
}

const HEADING_RE = /^(#{1,6})\s+(.*)$/;

/** Splits the body (everything after the first heading) into labeled sections. */
function splitSections(lines: string[]): Section[] {
  const sections: Section[] = [];
  let current: Section | null = null;
  for (const line of lines) {
    const m = HEADING_RE.exec(line);
    if (m && m[1]!.length <= 2) {
      current = { kind: classifySection(m[2]!.trim()), lines: [] };
      sections.push(current);
    } else if (current) {
      current.lines.push(line);
    }
  }
  return sections;
}

/**
 * Groups a section's lines into entries. Sub-headings (### ...) are the most reliable boundary
 * when present. Otherwise, fall back to whichever line carries the entry's date (or a bare year) -
 * resumes reliably put exactly one such line per entry, while blank-line spacing between the
 * title/institution lines is inconsistent and can't be trusted as a boundary.
 */
function splitEntries(lines: string[]): string[][] {
  const hasSubheadings = lines.some((l) => HEADING_RE.test(l));
  const entries: string[][] = [];
  let current: string[] = [];

  if (hasSubheadings) {
    const flush = () => {
      if (current.some((l) => l.trim())) entries.push(current);
      current = [];
    };
    for (const line of lines) {
      if (HEADING_RE.test(line)) {
        flush();
        current.push(line.replace(HEADING_RE, '$2'));
      } else {
        current.push(line);
      }
    }
    flush();
    return entries;
  }

  for (const line of lines) {
    if (line.trim() === '') continue;
    current.push(line);
    if (parseDateRange(line) || /\b(19|20)\d{2}\b/.test(line)) {
      entries.push(current);
      current = [];
    }
  }
  if (current.length > 0) entries.push(current);
  return entries;
}

function splitTitleAndOrg(text: string): [string, string] {
  const atMatch = /^(.*?)\s+at\s+(.*)$/i.exec(text);
  if (atMatch) return [atMatch[1]!.trim(), atMatch[2]!.trim()];
  for (const sep of [/\s+[—–]\s+/, /\s*\|\s*/, /\s+-\s+/, /,\s*/]) {
    const parts = text.split(sep);
    if (parts.length >= 2) return [parts[0]!.trim(), parts.slice(1).join(', ').trim()];
  }
  return [text.trim(), ''];
}

function parseExperienceEntry(entryLines: string[]): Omit<Employment, 'id'> | null {
  const lines = entryLines.map((l) => l.trim());
  const headerIndex = lines.findIndex((l) => l.length > 0);
  if (headerIndex < 0) return null;
  let header = lines[headerIndex]!;
  let dateLineIndex = -1;
  let range = parseDateRange(header);
  if (range) header = header.replace(range.match, '').replace(/[()]/g, '').trim();
  else {
    for (let i = headerIndex + 1; i < lines.length; i++) {
      const found = parseDateRange(lines[i]!);
      if (found) {
        range = found;
        dateLineIndex = i;
        break;
      }
    }
  }
  const [designation, employer0] = splitTitleAndOrg(header.replace(/[|,–—-]+$/, '').trim());
  let employer = employer0;

  let location = '';
  if (dateLineIndex >= 0) {
    const rest = lines[dateLineIndex]!
      .replace(range!.match, '')
      .replace(/^[\s·|,-]+/, '')
      .replace(/[\s·|,\-–—]+$/, '')
      .trim();
    // When the header alone didn't carry an employer (e.g. "### Project Lead" with the company
    // only named on the date line, as in "Acme Corp — Jan 2022 - Present"), treat the leftover
    // text as the employer rather than a location.
    if (rest && !employer) employer = rest;
    else if (rest) location = rest;
  }

  const bulletLines = lines
    .map((l, i) => (i === headerIndex || i === dateLineIndex ? null : l))
    .filter((l): l is string => l !== null && l.length > 0)
    .map((l) => l.replace(/^[-*•]\s*/, ''));

  return {
    employer,
    designation,
    location,
    startDate: range?.startDate ?? '',
    endDate: range?.current ? '' : (range?.endDate ?? ''),
    current: range?.current ?? false,
    responsibilities: bulletLines.join('\n'),
  };
}

const GRADE_RE = /\b(?:gpa|cgpa|grade|percentage)\b\s*[:\-]?\s*([\w./%]+)/i;

function parseEducationEntry(entryLines: string[]): Omit<Education, 'id'> | null {
  const lines = entryLines.map((l) => l.trim());
  const headerIndex = lines.findIndex((l) => l.length > 0);
  if (headerIndex < 0) return null;
  let header = lines[headerIndex]!;

  // The degree and institution are sometimes on one line ("Degree, Institution (Year)"), and
  // sometimes split across two ("Degree" then "Institution — Year"). Find whichever line
  // actually carries the date, since that's the more reliable split point.
  let range = parseDateRange(header);
  let dateLineIndex = -1;
  if (range) {
    header = header.replace(range.match, '').replace(/[()]/g, '').trim();
  } else {
    for (let i = headerIndex + 1; i < lines.length; i++) {
      const found = parseDateRange(lines[i]!);
      if (found) {
        range = found;
        dateLineIndex = i;
        break;
      }
    }
  }

  let graduationYear: number | null = null;
  if (range) {
    graduationYear = Number((range.endDate || range.startDate).slice(0, 4));
  } else {
    const yearMatch = /\b(19|20)\d{2}\b/.exec(header);
    if (yearMatch) {
      graduationYear = Number(yearMatch[0]);
      header = header.replace(yearMatch[0], '').replace(/[()]/g, '').trim();
    }
  }

  const fieldMatch = /^(.*?)\s+in\s+(.*)$/i.exec(header);
  let degree = header;
  let fieldOfStudy = '';
  let institution = '';
  if (fieldMatch) {
    degree = fieldMatch[1]!.trim();
    const [field, inst] = splitTitleAndOrg(fieldMatch[2]!.trim());
    fieldOfStudy = field;
    institution = inst;
  } else {
    const [deg, inst] = splitTitleAndOrg(header);
    degree = deg;
    institution = inst;
  }

  if (!institution && dateLineIndex >= 0) {
    institution = lines[dateLineIndex]!
      .replace(range!.match, '')
      .replace(/[,\s|·\-–—]+$/, '')
      .trim();
  }

  let grade = '';
  for (const line of lines) {
    const m = GRADE_RE.exec(line);
    if (m) {
      grade = m[1]!;
      break;
    }
  }

  return {
    degree: degree.replace(/[,.\s]+$/, ''),
    fieldOfStudy,
    institution: institution.replace(/[,.\s]+$/, ''),
    graduationYear,
    grade,
  };
}


function parseSkills(lines: string[]): string[] {
  // A new item starts at a bullet marker or a "Category: ..." label; a plain continuation line
  // (no marker, no label) is wrapped text from the previous bullet and gets merged back before
  // splitting on commas, so a wrapped phrase like "Custom Load\nBalancing" isn't cut in half.
  const items: string[] = [];
  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const startsNewItem = /^[-*•]\s*/.test(trimmed) || trimmed.includes(':') || items.length === 0;
    if (startsNewItem) {
      items.push(trimmed.replace(/^[-*•]\s*/, ''));
    } else {
      items[items.length - 1] += ` ${trimmed}`;
    }
  }

  const tokens: string[] = [];
  for (const item of items) {
    const afterColon = item.includes(':') ? item.slice(item.indexOf(':') + 1) : item;
    for (const part of afterColon.split(/[,;|]/)) {
      const skill = part.trim();
      if (skill) tokens.push(skill);
    }
  }
  const seen = new Map<string, string>();
  for (const t of tokens) {
    const key = t.toLowerCase();
    if (!seen.has(key)) seen.set(key, t);
  }
  return [...seen.values()];
}

export function parseResumeText(text: string): ParsedResume {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const { firstName, lastName } = extractName(lines);
  // The name heading itself sits before the contact block, so the header block search must
  // start strictly after it - comparing against lines[0] breaks when the text starts with
  // blank lines, since lines[0] would never equal the (later) name heading.
  const nameIndex = lines.findIndex((l) => l.trim().length > 0);
  let headerBlockEnd = -1;
  for (let i = nameIndex + 1; i < lines.length; i++) {
    const m = HEADING_RE.exec(lines[i]!);
    if (m && m[1]!.length <= 2) {
      headerBlockEnd = i;
      break;
    }
  }
  const headerLines = lines.slice(0, headerBlockEnd < 0 ? lines.length : headerBlockEnd);
  const contact = extractContact(headerLines);

  const sections = splitSections(lines);
  const summary = sections
    .filter((s) => s.kind === 'summary')
    .flatMap((s) => s.lines.map((l) => l.trim()).filter(Boolean))
    .join(' ');

  const employment = sections
    .filter((s) => s.kind === 'experience')
    .flatMap((s) => splitEntries(s.lines))
    .map(parseExperienceEntry)
    .filter((e): e is Omit<Employment, 'id'> => e !== null);

  const education = sections
    .filter((s) => s.kind === 'education')
    .flatMap((s) => splitEntries(s.lines))
    .map(parseEducationEntry)
    .filter((e): e is Omit<Education, 'id'> => e !== null);

  const skills = sections.filter((s) => s.kind === 'skills').flatMap((s) => parseSkills(s.lines));

  return {
    firstName,
    lastName,
    email: contact.email,
    phoneCountryCode: contact.phoneCountryCode,
    phone: contact.phone,
    linkedin: contact.linkedin,
    github: contact.github,
    portfolio: contact.portfolio,
    website: contact.website,
    currentDesignation: employment[0]?.designation ?? '',
    currentEmployer: employment[0]?.employer ?? '',
    summary,
    employment,
    education,
    skills,
  };
}

/** Which parsed values the user approved to copy into the profile. */
export interface ImportSelection {
  firstName: boolean;
  lastName: boolean;
  email: boolean;
  phoneCountryCode: boolean;
  phone: boolean;
  linkedin: boolean;
  github: boolean;
  portfolio: boolean;
  website: boolean;
  currentDesignation: boolean;
  currentEmployer: boolean;
  summary: boolean;
  employment: boolean[];
  education: boolean[];
  skills: boolean[];
}

export function defaultImportSelection(parsed: ParsedResume): ImportSelection {
  return {
    firstName: !!parsed.firstName,
    lastName: !!parsed.lastName,
    email: !!parsed.email,
    phoneCountryCode: !!parsed.phoneCountryCode,
    phone: !!parsed.phone,
    linkedin: !!parsed.linkedin,
    github: !!parsed.github,
    portfolio: !!parsed.portfolio,
    website: !!parsed.website,
    currentDesignation: !!parsed.currentDesignation,
    currentEmployer: !!parsed.currentEmployer,
    summary: !!parsed.summary,
    employment: parsed.employment.map(() => true),
    education: parsed.education.map(() => true),
    skills: parsed.skills.map(() => true),
  };
}

/** Applies only the approved fields on top of the current profile. Never called implicitly on parse. */
export function applyParsedResume(profile: MasterProfile, parsed: ParsedResume, selection: ImportSelection): MasterProfile {
  const next = structuredClone(profile);
  const scalar = (
    key: keyof typeof selection & keyof ParsedResume,
    set: (value: string) => void,
  ) => {
    if (selection[key] && typeof parsed[key] === 'string' && parsed[key]) set(parsed[key] as string);
  };
  scalar('firstName', (v) => void (next.candidate.firstName = v));
  scalar('lastName', (v) => void (next.candidate.lastName = v));
  scalar('email', (v) => void (next.candidate.email = v));
  scalar('phoneCountryCode', (v) => void (next.candidate.phoneCountryCode = v));
  scalar('phone', (v) => void (next.candidate.phone = v));
  scalar('linkedin', (v) => void (next.social.linkedin = v));
  scalar('github', (v) => void (next.social.github = v));
  scalar('portfolio', (v) => void (next.social.portfolio = v));
  scalar('website', (v) => void (next.social.website = v));
  scalar('currentDesignation', (v) => void (next.professional.currentDesignation = v));
  scalar('currentEmployer', (v) => void (next.professional.currentEmployer = v));
  scalar('summary', (v) => void (next.professional.summary = v));

  parsed.employment.forEach((job, i) => {
    if (selection.employment[i]) next.employment.push({ ...job, id: newId() });
  });
  parsed.education.forEach((edu, i) => {
    if (selection.education[i]) next.education.push({ ...edu, id: newId() });
  });
  const existingSkills = new Set(next.skills.map((s) => s.name.toLowerCase()));
  parsed.skills.forEach((name, i) => {
    if (selection.skills[i] && !existingSkills.has(name.toLowerCase())) {
      existingSkills.add(name.toLowerCase());
      const skill: Skill = { id: newId(), name, category: '', proficiency: 'intermediate', yearsOfExperience: null };
      next.skills.push(skill);
    }
  });

  return next;
}
