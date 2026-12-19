import { describe, expect, it } from 'vitest';
import {
  applyParsedResume,
  defaultImportSelection,
  parseResumeText,
} from '../../src/documents/resume-parser';
import { makeProfile } from './helpers';

const RESUME = `# John Doe
Email: john.doe@example.com | Phone: +1 5551234567
LinkedIn: https://linkedin.com/in/johndoe | GitHub: https://github.com/johndoe

## Summary
Experienced software engineer with 5 years building scalable web applications.

## Experience

### Senior Software Engineer — Acme Corp
Jan 2022 – Present · Bangalore, India
- Led migration to microservices
- Mentored junior engineers

### Software Engineer at Beta Inc
Jun 2019 - Dec 2021
- Built REST APIs
- Improved test coverage to 90%

## Education

### Bachelor of Technology in Computer Science, XYZ University (2015 - 2019)
CGPA: 8.5

## Skills
Languages: JavaScript, TypeScript, Python
Frameworks: React, Node.js
`;

describe('parseResumeText', () => {
  const parsed = parseResumeText(RESUME);

  it('extracts the candidate name and contact details', () => {
    expect(parsed.firstName).toBe('John');
    expect(parsed.lastName).toBe('Doe');
    expect(parsed.email).toBe('john.doe@example.com');
    expect(parsed.linkedin).toBe('https://linkedin.com/in/johndoe');
    expect(parsed.github).toBe('https://github.com/johndoe');
    expect(parsed.phoneCountryCode).toBe('+1');
    expect(parsed.phone).toBe('5551234567');
  });

  it('extracts the professional summary', () => {
    expect(parsed.summary).toContain('Experienced software engineer');
  });

  it('extracts employment entries with dates and responsibilities', () => {
    expect(parsed.employment).toHaveLength(2);
    const [first, second] = parsed.employment;
    expect(first).toMatchObject({
      designation: 'Senior Software Engineer',
      employer: 'Acme Corp',
      startDate: '2022-01',
      endDate: '',
      current: true,
      location: 'Bangalore, India',
    });
    expect(first!.responsibilities).toContain('Led migration to microservices');
    expect(second).toMatchObject({
      designation: 'Software Engineer',
      employer: 'Beta Inc',
      startDate: '2019-06',
      endDate: '2021-12',
      current: false,
    });
    expect(parsed.currentDesignation).toBe('Senior Software Engineer');
    expect(parsed.currentEmployer).toBe('Acme Corp');
  });

  it('extracts education with degree, field of study, institution and grade', () => {
    expect(parsed.education).toHaveLength(1);
    expect(parsed.education[0]).toMatchObject({
      degree: 'Bachelor of Technology',
      fieldOfStudy: 'Computer Science',
      institution: 'XYZ University',
      graduationYear: 2019,
      grade: '8.5',
    });
  });

  it('extracts skills from multiple labeled lines without duplicates', () => {
    expect(parsed.skills).toEqual(['JavaScript', 'TypeScript', 'Python', 'React', 'Node.js']);
  });
});

describe('applyParsedResume', () => {
  it('only copies fields the caller approved, and never auto-applies', () => {
    const profile = makeProfile({ candidate: { ...makeProfile().candidate, firstName: '', lastName: '' } });
    const parsed = parseResumeText(RESUME);
    const selection = defaultImportSelection(parsed);
    selection.email = false; // caller unchecked the email field

    const next = applyParsedResume(profile, parsed, selection);

    expect(next.candidate.firstName).toBe('John');
    expect(next.candidate.lastName).toBe('Doe');
    expect(next.candidate.email).toBe(profile.candidate.email); // left untouched
    expect(next.employment).toHaveLength(2);
    expect(next.education).toHaveLength(2); // existing + imported
    expect(next.skills.map((s) => s.name)).toEqual(expect.arrayContaining(['JavaScript', 'React']));
  });

  it('skips unselected list entries and avoids duplicate skills', () => {
    const profile = makeProfile();
    profile.skills.push({ id: 's1', name: 'JavaScript', category: '', proficiency: 'expert', yearsOfExperience: 5 });
    const parsed = parseResumeText(RESUME);
    const selection = defaultImportSelection(parsed);
    selection.employment[1] = false;

    const next = applyParsedResume(profile, parsed, selection);

    expect(next.employment).toHaveLength(1);
    expect(next.skills.filter((s) => s.name === 'JavaScript')).toHaveLength(1);
  });
});

// Mirrors a real-world layout that previously tripped up the parser: leading blank lines before
// the name heading, label:value contact fields with bare (protocol-less) social links, employer
// named only on the date line ("Company — Start - End"), and education split across two lines.
const LABELED_RESUME = `

# Jane Smith
---

Location:Noida Phone:+91 8882035769

Email:jane.smith@example.com LinkedIn:linkedin.com/in/janesmith

GitHub:github.com/janesmith StackOverflow:stackoverflow.com/users/1
---

## Summary

Full-stack developer with 13+ years of experience.

## Professional Experience

### Project Lead (Data Engineering)

Bold LLC — Dec 2023 - Present

- Architected a centralized AI gateway

### Lead Software Engineer

PodTech IO — March 2022 - Dec 2023

- Led an 8-member engineering team

## Education

B.Tech in Computer Science

ICFAI University, Dehradun — June 2006 - Aug 2010

PG.D in Artificial Intelligence and Machine Learning
IIIT, Bangalore - June 2020 - June 2021

## Skills

- Languages: C#, Python, .NET Core, .NET 6+,
    ASP.NET, Camunda-Bpm
- Frontend: React, Next.js
`;

describe('parseResumeText with label:value contact fields and date-line employers', () => {
  const parsed = parseResumeText(LABELED_RESUME);

  it('finds contact details even with leading blank lines before the name heading', () => {
    expect(parsed.firstName).toBe('Jane');
    expect(parsed.lastName).toBe('Smith');
    expect(parsed.email).toBe('jane.smith@example.com');
    expect(parsed.phoneCountryCode).toBe('+91');
    expect(parsed.phone).toBe('8882035769');
  });

  it('recognizes bare (protocol-less) linkedin/github links without mistaking the email domain for one', () => {
    expect(parsed.linkedin).toBe('linkedin.com/in/janesmith');
    expect(parsed.github).toBe('github.com/janesmith');
    expect(parsed.website).not.toBe('example.com');
  });

  it('treats the company named on the date line as the employer, not the location', () => {
    expect(parsed.employment).toHaveLength(2);
    expect(parsed.employment[0]).toMatchObject({
      designation: 'Project Lead (Data Engineering)',
      employer: 'Bold LLC',
      location: '',
      startDate: '2023-12',
      current: true,
    });
    expect(parsed.employment[1]).toMatchObject({
      designation: 'Lead Software Engineer',
      employer: 'PodTech IO',
      location: '',
      startDate: '2022-03',
      endDate: '2023-12',
    });
  });

  it('pairs a degree line with its institution/date line even without sub-headings', () => {
    expect(parsed.education).toHaveLength(2);
    expect(parsed.education[0]).toMatchObject({
      degree: 'B.Tech',
      fieldOfStudy: 'Computer Science',
      graduationYear: 2010,
    });
    expect(parsed.education[0]!.institution).toContain('ICFAI University');
    expect(parsed.education[1]).toMatchObject({
      degree: 'PG.D',
      fieldOfStudy: 'Artificial Intelligence and Machine Learning',
      graduationYear: 2021,
    });
    expect(parsed.education[1]!.institution).toContain('IIIT, Bangalore');
  });

  it('merges wrapped skill lines before splitting, without duplicating the category label', () => {
    expect(parsed.skills).toEqual(['C#', 'Python', '.NET Core', '.NET 6+', 'ASP.NET', 'Camunda-Bpm', 'React', 'Next.js']);
  });
});
