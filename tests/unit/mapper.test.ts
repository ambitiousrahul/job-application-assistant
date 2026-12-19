import { describe, expect, it } from 'vitest';
import { CF } from '../../src/core/canonical-fields';
import { mapFields, remapField, type FieldMapping, type MapContext } from '../../src/core/field-mapper';
import { field, makeAnswer, makeProfile, makeResume, options } from './helpers';

const ctx = (patch: Partial<MapContext> = {}): MapContext => ({
  profile: makeProfile(),
  documents: [makeResume()],
  answers: [],
  ...patch,
});

const mapOne = (f = field(), c = ctx(), extra: Parameters<typeof field>[0][] = []): FieldMapping => {
  const all = [f, ...extra.map((e) => field(e))];
  return mapFields(all, c)[0]!;
};

describe('field mapper', () => {
  it('autofills an exact label match', () => {
    const m = mapOne(field({ label: 'First Name', name: 'fname', required: true }));
    expect(m.canonicalField).toBe(CF.firstName);
    expect(m.confidence).toBeGreaterThanOrEqual(0.95);
    expect(m.action).toBe('autofill');
    expect(m.value).toEqual({ kind: 'text', value: 'Asha' });
  });

  it('maps by input type when there is no label', () => {
    const m = mapOne(field({ type: 'email' }));
    expect(m.canonicalField).toBe(CF.email);
    expect(m.action).toBe('autofill');
  });

  it('trusts autocomplete tokens', () => {
    const m = mapOne(field({ label: 'Surname-ish', autocomplete: 'family-name' }));
    expect(m.canonicalField).toBe(CF.lastName);
    expect(m.method).toBe('autocomplete');
  });

  it('does not use the current employer for a previous-employer field', () => {
    const m = mapOne(field({ label: 'Previous Employer' }));
    expect(m.canonicalField).not.toBe(CF.currentEmployer);
    expect(m.action).not.toBe('autofill');
  });

  it('gives the national number when a country-code control exists, otherwise the full number', () => {
    const phone = field({ type: 'tel', label: 'Mobile Number' });
    const code = field({ type: 'select', label: 'Country Code', options: options('+91', '+1', '+44') });
    const withCode = mapFields([phone, code], ctx());
    expect(withCode[0]!.value).toEqual({ kind: 'text', value: '9876543210' });
    expect(withCode[1]!.canonicalField).toBe(CF.phoneCountryCode);

    const alone = mapFields([field({ type: 'tel', label: 'Mobile Number' })], ctx());
    expect(alone[0]!.value).toEqual({ kind: 'text', value: '+919876543210' });
  });

  it('flags salary fields for review even when the match is exact', () => {
    const m = mapOne(field({ label: 'Expected CTC' }));
    expect(m.canonicalField).toBe(CF.expectedCtc);
    expect(m.action).toBe('review');
  });

  it('rounds fractional experience for whole-number inputs and asks for confirmation', () => {
    const whole = mapOne(field({ type: 'number', label: 'Total years of experience' }));
    expect(whole.value).toEqual({ kind: 'text', value: '8' });
    expect(whole.action).toBe('confirm');
    expect(whole.display).toContain('Rounded from 7.5');

    const halves = mapOne(field({ type: 'number', label: 'Total years of experience', step: '0.5' }));
    expect(halves.value).toEqual({ kind: 'text', value: '7.5' });
    expect(halves.action).toBe('autofill');

    expect(mapOne(field({ type: 'number', label: 'Total years of experience', step: 'any' })).value).toEqual({ kind: 'text', value: '7.5' });
  });

  it('picks the notice period option matching the profile', () => {
    const m = mapOne(
      field({ type: 'select', label: 'Notice Period', options: options('Immediate', '15 days', '30 days', '60 days', '90 days') }),
    );
    expect(m.value).toMatchObject({ kind: 'choice', label: '30 days' });
  });

  it('requires confirmation for work authorization and never fills it unconfirmed', () => {
    const radio = field({ type: 'radio', label: 'Are you legally authorized to work in India?', options: options('Yes', 'No') });
    const confirmed = mapFields([radio], ctx())[0]!;
    expect(confirmed.action).toBe('confirm');
    expect(confirmed.value).toMatchObject({ kind: 'choice', label: 'Yes' });

    const unconfirmed = mapFields([radio], ctx({ profile: makeProfile({ eligibility: { ...makeProfile().eligibility, confirmed: false } }) }))[0]!;
    expect(unconfirmed.action).toBe('missing');
    expect(unconfirmed.value).toBeUndefined();
  });

  it('leaves consent, legal declarations and demographics to the user', () => {
    for (const label of ['I agree to the terms and conditions', 'Gender', 'Are you a veteran?']) {
      const m = mapOne(field({ type: label === 'Gender' ? 'select' : 'checkbox', label, options: options('Male', 'Female') }));
      expect(m.action, label).toBe('manual');
      expect(m.value).toBeUndefined();
    }
  });

  it('attaches the selected resume, falling back to the active one', () => {
    const docs = [makeResume({ id: 'a', isActive: true }), makeResume({ id: 'b', isActive: false, label: 'Cloud' })];
    const f = field({ type: 'file', label: 'Resume / CV', required: true });
    expect(mapFields([f], ctx({ documents: docs }))[0]!.value).toMatchObject({ kind: 'file', documentId: 'a' });
    expect(mapFields([f], ctx({ documents: docs, selectedResumeId: 'b' }))[0]!.value).toMatchObject({ kind: 'file', documentId: 'b' });
    expect(mapFields([f], ctx({ documents: [] }))[0]!.action).toBe('missing');
  });

  it('reports a missing profile value instead of guessing', () => {
    const profile = makeProfile();
    profile.social.linkedin = '';
    const m = mapOne(field({ label: 'LinkedIn Profile' }), ctx({ profile }));
    expect(m.canonicalField).toBe(CF.linkedin);
    expect(m.action).toBe('missing');
  });

  it('leaves unknown questions unmapped', () => {
    const m = mapOne(field({ label: "What's your favourite colour?" }));
    expect(m.canonicalField).toBeNull();
    expect(m.action).toBe('manual');
  });

  it('never fills disabled or read-only fields', () => {
    expect(mapOne(field({ label: 'First Name', disabled: true })).action).toBe('manual');
    expect(mapOne(field({ label: 'First Name', readOnly: true })).action).toBe('manual');
  });

  it('reuses only approved answers for free-text questions, always for review', () => {
    const question = field({ type: 'textarea', label: 'Why do you want to join our company?' });
    const approved = mapFields([question], ctx({ answers: [makeAnswer()] }))[0]!;
    expect(approved.method).toBe('answer-library');
    expect(approved.action).toBe('review');
    expect(approved.value).toEqual({ kind: 'text', value: 'I like building reliable systems.' });

    const draft = mapFields([question], ctx({ answers: [makeAnswer({ approved: false })] }))[0]!;
    expect(draft.canonicalField).toBeNull();
  });

  it('lets the user remap a field; sensitive ones still need confirmation', () => {
    const f = field({ label: 'Something odd' });
    const remapped = remapField(f, CF.city, [f], ctx());
    expect(remapped.confidence).toBe(1);
    expect(remapped.value).toEqual({ kind: 'text', value: 'Pune' });
    expect(remapped.action).toBe('review');

    const auth = field({ type: 'radio', label: 'Question', options: options('Yes', 'No') });
    expect(remapField(auth, CF.authorizedToWork, [auth], ctx()).action).toBe('confirm');
    expect(remapField(f, null, [f], ctx()).action).toBe('manual');
  });
});
