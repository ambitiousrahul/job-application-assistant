// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { GenericAdapter } from '../../src/adapters/generic/generic-adapter';
import type { PageContext } from '../../src/core/adapter';
import { mapWithOverrides, marksFor, runAutofill, type PageGateway } from '../../src/core/autofill-runner';
import { applyMarks, clearMarks, MARK_ATTRIBUTE } from '../../src/core/field-marker';
import { FieldRegistry } from '../../src/core/field-registry';
import { detectForms } from '../../src/core/form-detector';
import { fillFields } from '../../src/core/form-filler';
import { validateFields } from '../../src/core/validation-engine';
import { field, makeAnswer, makeProfile, makeResume, options } from './helpers';

afterEach(() => {
  document.body.innerHTML = '';
});

const html = (markup: string) => {
  document.body.innerHTML = markup;
};

function scan() {
  const registry = new FieldRegistry();
  return { registry, ...detectForms(document, registry) };
}

const byLabel = (fields: ReturnType<typeof scan>['fields'], label: string) => {
  const hit = fields.find((f) => f.label === label);
  if (!hit) throw new Error(`No field "${label}"; have ${fields.map((f) => f.label).join(', ')}`);
  return hit;
};

describe('form detection', () => {
  it('reads labels from every common pattern and the required marker', () => {
    html(`
      <form id="apply">
        <h2>Apply now</h2>
        <label for="a">First Name *</label><input id="a" name="first" required />
        <label>Last Name <input name="last" /></label>
        <input name="mail" type="email" aria-label="Email Address" />
        <input name="ph" type="tel" placeholder="Mobile Number" />
        <span id="lbl">Current City</span><input name="city" aria-labelledby="lbl" />
        <textarea name="about" aria-label="About you"></textarea>
      </form>`);
    const { fields, forms } = scan();
    expect(fields.map((f) => [f.label, f.type, f.required])).toEqual([
      ['First Name', 'text', true],
      ['Last Name', 'text', false],
      ['Email Address', 'email', false],
      ['Mobile Number', 'tel', false],
      ['Current City', 'text', false],
      ['About you', 'textarea', false],
    ]);
    expect(forms).toHaveLength(1);
    expect(forms[0]).toMatchObject({ kind: 'application', title: 'Apply now' });
  });

  it('describes selects, radio groups and checkboxes with their options', () => {
    html(`
      <form>
        <label for="c">Country</label>
        <select id="c"><option value="">Select…</option><option value="in">India</option><option value="us">United States</option></select>
        <fieldset><legend>Willing to relocate?</legend>
          <label><input type="radio" name="rel" value="y" /> Yes</label>
          <label><input type="radio" name="rel" value="n" /> No</label>
        </fieldset>
        <label><input type="checkbox" name="terms" /> I agree to the terms</label>
      </form>`);
    const { fields } = scan();
    const country = byLabel(fields, 'Country');
    expect(country.type).toBe('select');
    expect(country.options.map((o) => o.label)).toContain('India');
    const relocate = byLabel(fields, 'Willing to relocate?');
    expect(relocate.type).toBe('radio');
    expect(relocate.options.map((o) => o.label)).toEqual(['Yes', 'No']);
    expect(fields.find((f) => f.type === 'checkbox')?.label).toBe('I agree to the terms');
  });

  it('skips hidden, captcha, password and login-only forms but keeps real application fields', () => {
    html(`
      <form id="login"><input name="user" /><input type="password" name="pw" /></form>
      <form id="apply">
        <input type="hidden" name="csrf" />
        <input name="g-recaptcha-response" />
        <div hidden><input name="secret" aria-label="Secret" /></div>
        <input name="x" aria-label="Full Name" /><input name="y" aria-label="Email" type="email" /><input name="z" aria-label="City" />
      </form>`);
    const { fields, forms } = scan();
    expect(fields.map((f) => f.label)).toEqual(['Full Name', 'Email', 'City']);
    expect(forms.some((f) => f.kind === 'login')).toBe(true);
  });

  it('finds fields inside open shadow roots', () => {
    html('<div id="host"></div>');
    const root = document.getElementById('host')!.attachShadow({ mode: 'open' });
    root.innerHTML = '<label>Email<input type="email" name="e" /></label>';
    expect(scan().fields.map((f) => f.type)).toEqual(['email']);
  });

  it('titles a form by the heading above it, not by a radio-group legend inside it', () => {
    html('<h1>Apply for Backend Engineer</h1><form><fieldset><legend>Relocate?</legend><label><input type="radio" name="r" value="y" /> Yes</label></fieldset><input aria-label="Name" /></form>');
    expect(scan().forms[0]?.title).toBe('Apply for Backend Engineer');
  });

  it('keeps ids stable across scans', () => {
    html('<form><input aria-label="A" /><input aria-label="B" /></form>');
    const registry = new FieldRegistry();
    const first = detectForms(document, registry).fields.map((f) => f.id);
    const second = detectForms(document, registry).fields.map((f) => f.id);
    expect(second).toEqual(first);
  });
});

describe('form filler', () => {
  it('fills text, select, radio and checkbox controls, firing the events pages listen for', async () => {
    html(`
      <form>
        <label>Name <input name="n" /></label>
        <label>Country <select name="c"><option value="">Pick</option><option value="in">India</option></select></label>
        <fieldset><legend>Relocate</legend>
          <label><input type="radio" name="r" value="y" /> Yes</label><label><input type="radio" name="r" value="n" /> No</label>
        </fieldset>
        <label><input type="checkbox" name="k" /> Subscribe</label>
      </form>`);
    const events: string[] = [];
    document.querySelector('input[name="n"]')!.addEventListener('input', () => events.push('input'));
    document.querySelector('input[name="n"]')!.addEventListener('change', () => events.push('change'));

    const { registry, fields } = scan();
    const id = (label: string) => byLabel(fields, label).id;
    const results = await fillFields(registry, [
      { fieldId: id('Name'), kind: 'text', value: 'Asha' },
      { fieldId: id('Country'), kind: 'choice', value: 'India', label: 'India' },
      { fieldId: id('Relocate'), kind: 'choice', value: 'y', label: 'Yes' },
      { fieldId: id('Subscribe'), kind: 'boolean', value: true },
    ]);

    expect(results.map((r) => [r.status, r.verified])).toEqual([['filled', true], ['filled', true], ['filled', true], ['filled', true]]);
    expect((document.querySelector('input[name="n"]') as HTMLInputElement).value).toBe('Asha');
    expect((document.querySelector('select') as HTMLSelectElement).value).toBe('in');
    expect((document.querySelector('input[value="y"]') as HTMLInputElement).checked).toBe(true);
    expect((document.querySelector('input[name="k"]') as HTMLInputElement).checked).toBe(true);
    expect(events).toEqual(['input', 'change']);
  });

  it('fails clearly when an option does not exist, a field vanished, or the page rewrites the value', async () => {
    html('<form><label>Country <select><option value="in">India</option></select></label><label>Code <input name="code" /></label></form>');
    const { registry, fields } = scan();
    const code = document.querySelector('input[name="code"]') as HTMLInputElement;
    code.addEventListener('input', () => (code.value = ''));

    const [noOption, rewritten, gone] = await fillFields(registry, [
      { fieldId: byLabel(fields, 'Country').id, kind: 'choice', value: 'Atlantis', label: 'Atlantis' },
      { fieldId: byLabel(fields, 'Code').id, kind: 'text', value: '123' },
      { fieldId: 'nope', kind: 'text', value: 'x' },
    ]);
    expect(noOption).toMatchObject({ status: 'failed', reason: expect.stringContaining('Option') });
    expect(rewritten).toMatchObject({ status: 'failed' });
    expect(gone).toMatchObject({ status: 'failed', reason: expect.stringContaining('no longer') });
  });

  it('selects an option in a custom role=combobox dropdown', async () => {
    html(`
      <div>
        <label id="l">Country</label>
        <div role="combobox" aria-labelledby="l" aria-expanded="false" id="cb" tabindex="0">Select</div>
        <ul id="list" role="listbox" hidden><li role="option">India</li><li role="option">Germany</li></ul>
      </div>`);
    const cb = document.getElementById('cb')!;
    const list = document.getElementById('list')!;
    cb.addEventListener('click', () => {
      list.hidden = false;
      cb.setAttribute('aria-expanded', 'true');
    });
    list.querySelectorAll('[role="option"]').forEach((o) =>
      o.addEventListener('click', () => {
        cb.textContent = o.textContent;
        list.hidden = true;
      }),
    );
    const { registry, fields } = scan();
    const [result] = await fillFields(registry, [{ fieldId: byLabel(fields, 'Country').id, kind: 'choice', value: 'India', label: 'India' }]);
    expect(result).toMatchObject({ status: 'filled', verified: true });
    expect(cb.textContent).toBe('India');
  });
});

describe('validation', () => {
  it('flags empty required fields, bad formats and unticked required consent', () => {
    const issues = validateFields([
      field({ label: 'Name', required: true }),
      field({ type: 'email', label: 'Email', value: 'nope' }),
      field({ type: 'tel', label: 'Phone', value: '12' }),
      field({ type: 'number', label: 'Years', value: '90', max: '60' }),
      field({ type: 'url', label: 'Site', value: 'not a url' }),
      field({ type: 'file', label: 'Resume', required: true }),
      field({ type: 'checkbox', label: 'Terms', required: true, value: 'false' }),
      field({ label: 'Code', value: 'abc', pattern: '\\d+' }),
      field({ label: 'Short', value: 'toolong', maxLength: 3 }),
      field({ type: 'select', label: 'Country', value: 'Mars', options: options('India') }),
    ]);
    expect(issues.map((i) => i.code)).toEqual([
      'required-empty',
      'invalid-email',
      'invalid-phone',
      'out-of-range',
      'invalid-url',
      'file-missing',
      'consent-unhandled',
      'pattern-mismatch',
      'too-long',
      'option-mismatch',
    ]);
  });

  it('accepts valid and optional-empty fields', () => {
    expect(
      validateFields([
        field({ type: 'email', value: 'a@b.co', required: true }),
        field({ type: 'tel', value: '+91 98765 43210' }),
        field({ label: 'Optional' }),
        field({ label: 'Disabled', required: true, disabled: true }),
      ]),
    ).toEqual([]);
  });
});

describe('page marks', () => {
  it('marks and clears fields', () => {
    html('<form><input aria-label="A" /></form>');
    const { registry, fields } = scan();
    applyMarks(document, registry, [{ fieldId: fields[0]!.id, status: 'review' }]);
    expect(document.querySelector('input')!.getAttribute(MARK_ATTRIBUTE)).toBe('review');
    clearMarks(document);
    expect(document.querySelector(`[${MARK_ATTRIBUTE}]`)).toBeNull();
  });
});

describe('autofill runner on a live page', () => {
  const context = (): PageContext => ({
    url: 'http://x.test/apply',
    hostname: 'x.test',
    title: 'Apply',
    isTopFrame: true,
    document,
    ats: 'generic',
  });

  function gatewayFor(adapter: GenericAdapter): PageGateway {
    return {
      async scan() {
        const { forms, fields } = await adapter.scan();
        return { tabId: 1, url: '', title: '', ats: 'generic', pageType: 'application-form', forms, fields, frameCount: 1 };
      },
      fill: (instructions) => adapter.fillAll(instructions),
      validate: () => adapter.validate(),
    };
  }

  const ctx = () => ({ profile: makeProfile(), documents: [makeResume()], answers: [makeAnswer()] });

  it('fills confident fields, flags review fields, holds back confirmations and consent, and fills revealed fields', async () => {
    html(`
      <form>
        <label>First Name <input name="fn" required /></label>
        <label>Email <input type="email" name="em" required /></label>
        <label>Country <select name="country" id="country"><option value="">Select</option><option value="in">India</option><option value="us">USA</option></select></label>
        <div id="slot"></div>
        <label>Expected CTC <input name="ectc" /></label>
        <fieldset><legend>Are you legally authorized to work in India?</legend>
          <label><input type="radio" name="auth" value="yes" /> Yes</label><label><input type="radio" name="auth" value="no" /> No</label>
        </fieldset>
        <label><input type="checkbox" name="terms" required /> I agree to the terms and conditions</label>
        <label>Why do you want to join our company? <textarea name="why"></textarea></label>
      </form>`);
    document.getElementById('country')!.addEventListener('change', () => {
      document.getElementById('slot')!.innerHTML = '<label>Postal Code <input name="zip" /></label>';
    });

    const adapter = new GenericAdapter(context());
    const outcome = await runAutofill(gatewayFor(adapter), ctx(), async () => null, { settleMs: 0 });

    const value = (name: string) => (document.querySelector(`[name="${name}"]`) as HTMLInputElement).value;
    expect(value('fn')).toBe('Asha');
    expect(value('em')).toBe('asha@example.com');
    expect(value('country')).toBe('in');
    expect(value('zip')).toBe('411001');
    expect(value('ectc')).toBe('28');
    expect(value('why')).toBe('I like building reliable systems.');
    expect((document.querySelector('[name="auth"][value="yes"]') as HTMLInputElement).checked).toBe(false);
    expect((document.querySelector('[name="terms"]') as HTMLInputElement).checked).toBe(false);

    expect(outcome.report?.canProceed).toBe(false);
    expect(outcome.report?.issues.map((i) => i.code)).toContain('consent-unhandled');

    const marks = marksFor(outcome.mappings, outcome.results, outcome.scan.fields, outcome.report);
    const status = (name: string) => {
      const f = outcome.scan.fields.find((x) => x.name === name)!;
      return marks.find((m) => m.fieldId === f.id)?.status;
    };
    expect(status('fn')).toBe('filled');
    expect(status('ectc')).toBe('review');
    expect(status('terms')).toBe('error');
    expect(status('auth')).toBe('missing');
  });

  it('fills a confirmation field only after the user approves it', async () => {
    html(`
      <form>
        <label>First Name <input name="fn" /></label><label>Email <input name="em" type="email" /></label><label>City <input name="ct" /></label>
        <fieldset><legend>Are you legally authorized to work in India?</legend>
          <label><input type="radio" name="auth" value="yes" /> Yes</label><label><input type="radio" name="auth" value="no" /> No</label>
        </fieldset>
      </form>`);
    const adapter = new GenericAdapter(context());
    const gateway = gatewayFor(adapter);
    const { fields } = await adapter.scan();
    const authId = fields.find((f) => f.name === 'auth')!.id;

    await runAutofill(gateway, ctx(), async () => null, { settleMs: 0 });
    expect((document.querySelector('[name="auth"][value="yes"]') as HTMLInputElement).checked).toBe(false);

    await runAutofill(gateway, ctx(), async () => null, { settleMs: 0, approved: new Set([authId]) });
    expect((document.querySelector('[name="auth"][value="yes"]') as HTMLInputElement).checked).toBe(true);
  });

  it('does not overwrite text the user already typed, and honours manual remaps', async () => {
    html('<form><label>First Name <input name="fn" value="Typed" /></label><label>Nickname <input name="nick" /></label><label>Email <input type="email" name="em" /></label></form>');
    const adapter = new GenericAdapter(context());
    const { fields } = await adapter.scan();
    const nick = fields.find((f) => f.name === 'nick')!;

    await runAutofill(gatewayFor(adapter), ctx(), async () => null, { settleMs: 0, overrides: { [nick.id]: 'candidate.city' } });
    const value = (name: string) => (document.querySelector(`[name="${name}"]`) as HTMLInputElement).value;
    expect(value('fn')).toBe('Typed');
    expect(value('nick')).toBe('Pune');
    expect(mapWithOverrides([nick], { ...ctx() }, { [nick.id]: null })[0]!.action).toBe('manual');
  });
});
