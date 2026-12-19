import { cleanLabel, collectRoots, isElementVisible, normalizeSpace, ownText, textFromIdRefs } from './dom-utils';
import {
  collectHeadings,
  comboboxOptions,
  currentValueOf,
  fieldTypeOf,
  isRequired,
  normalizeAutocomplete,
  resolveDescription,
  resolveGroupLabel,
  resolveLabel,
  resolveOptionLabel,
  resolveSectionHeading,
  selectOptions,
  toInt,
} from './field-extractor';
import type { ControlKind, FieldRegistry } from './field-registry';
import type { DetectedForm, FieldOption, FormField, FormKind } from './types';

const CANDIDATE_SELECTOR = 'input, select, textarea, [role="combobox"]';
const FORM_CONTAINER_SELECTOR = 'form, dialog, [role="dialog"], [aria-modal="true"]';
const IGNORED_INPUT_TYPES = new Set(['hidden', 'submit', 'button', 'reset', 'image', 'search', 'range', 'color']);
const NEVER_TOUCH_PATTERN = /captcha|recaptcha|otp|one-time|verification[-_ ]?code|honeypot/i;
const LOGIN_CONTROL_LIMIT = 4;

export interface DetectionResult {
  forms: DetectedForm[];
  fields: FormField[];
  roots: Array<Document | ShadowRoot>;
}

type RootLike = Document | ShadowRoot;

/** Radios/checkboxes/files are often visually replaced by custom UI, so their wrapper may be the visible part. */
function controlVisible(el: HTMLElement): boolean {
  if (isElementVisible(el)) return true;
  const type = (el as HTMLInputElement).type;
  if (type === 'file' || type === 'checkbox' || type === 'radio') {
    return !!el.parentElement && isElementVisible(el.parentElement);
  }
  return false;
}

function isNeverTouched(el: HTMLElement): boolean {
  const input = el as HTMLInputElement;
  if (input.type === 'password') return true;
  const autocomplete = (el.getAttribute('autocomplete') ?? '').toLowerCase();
  if (autocomplete.includes('one-time-code') || autocomplete.startsWith('cc-')) return true;
  return NEVER_TOUCH_PATTERN.test(`${el.id} ${input.name ?? ''} ${el.className?.toString?.() ?? ''}`);
}

function countControls(scope: Element): number {
  return Array.from(scope.querySelectorAll<HTMLInputElement>('input, select, textarea')).filter(
    (c) => !IGNORED_INPUT_TYPES.has(c.type),
  ).length;
}

/** Smallest element around a password input that looks like a stand-alone sign-in widget. */
function loginScopeOf(password: HTMLElement): Element {
  const formLike = password.closest(FORM_CONTAINER_SELECTOR);
  if (formLike) return formLike;
  let scope: Element = password;
  let parent = password.parentElement;
  while (parent && parent.tagName !== 'BODY' && countControls(parent) <= LOGIN_CONTROL_LIMIT) {
    scope = parent;
    parent = parent.parentElement;
  }
  return scope;
}

function containerTitle(container: Element | RootLike): string {
  if (!('getAttribute' in container)) return '';
  const el = container as Element;
  const aria = normalizeSpace(el.getAttribute('aria-label')) || textFromIdRefs(el, 'aria-labelledby');
  if (aria) return aria;
  const heading = el.querySelector('h1, h2, h3, h4, [role="heading"]');
  if (heading) return ownText(heading);
  const before = precedingHeading(el);
  if (before) return before;
  const legend = el.querySelector('legend');
  if (legend) return ownText(legend);
  return normalizeSpace(el.getAttribute('name'));
}

/** The closest heading above the form, for forms whose title sits outside the <form> element. */
function precedingHeading(el: Element): string {
  let found = '';
  for (const h of el.ownerDocument.querySelectorAll('h1, h2, h3, h4, [role="heading"]')) {
    if (el.contains(h) || !(h.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
    found = ownText(h) || found;
  }
  return found;
}

interface Collected {
  field: FormField;
  containerKey: object;
  containerEl: Element | RootLike;
}

export function detectForms(doc: Document, registry: FieldRegistry): DetectionResult {
  registry.beginScan();
  const roots = collectRoots(doc);
  const collected: Collected[] = [];
  const loginScopes: Element[] = [];

  for (const root of roots) {
    const headings = collectHeadings(root);
    const handledRadios = new Set<Element>();

    for (const node of Array.from(root.querySelectorAll<HTMLElement>(CANDIDATE_SELECTOR))) {
      const tag = node.tagName.toLowerCase();
      const isNativeControl = tag === 'input' || tag === 'select' || tag === 'textarea';
      const inputType = (node as HTMLInputElement).type;

      // A role=combobox wrapper around a real input: the inner input is the control.
      if (!isNativeControl && node.querySelector('input:not([type="hidden"]), textarea, select')) continue;

      if (tag === 'input' && inputType === 'password') {
        loginScopes.push(loginScopeOf(node));
        continue;
      }
      if (tag === 'input' && IGNORED_INPUT_TYPES.has(inputType)) continue;
      if (isNeverTouched(node)) continue;
      if (!controlVisible(node)) continue;
      if (handledRadios.has(node)) continue;

      const containerEl: Element | RootLike = node.closest(FORM_CONTAINER_SELECTOR) ?? root;
      const containerKey: object = containerEl;
      const formId = registry.idFor(containerKey, 'c');
      const heading = resolveSectionHeading(node, headings);

      const type = fieldTypeOf(node);
      let kind: ControlKind = 'input';
      let group: HTMLInputElement[] | undefined;
      let options: FieldOption[] = [];
      let rawLabel: string;
      let required: boolean;
      let disabled = (node as HTMLInputElement).disabled === true || node.getAttribute('aria-disabled') === 'true';
      let readOnly = (node as HTMLInputElement).readOnly === true;
      let id: string;

      if (type === 'radio') {
        const radio = node as HTMLInputElement;
        group = radio.name
          ? Array.from(root.querySelectorAll<HTMLInputElement>('input[type="radio"]')).filter(
              (r) => r.name === radio.name && r.form === radio.form && controlVisible(r),
            )
          : [radio];
        group.forEach((r) => handledRadios.add(r));
        kind = 'radio-group';
        options = group.map((r) => ({ value: r.value, label: resolveOptionLabel(r) }));
        rawLabel = resolveGroupLabel(group);
        required = group.some((r) => r.required || r.getAttribute('aria-required') === 'true') || isRequired(radio, rawLabel);
        disabled = group.every((r) => r.disabled);
        id = registry.idFor(group[0]!);
      } else {
        id = registry.idFor(node);
        rawLabel = resolveLabel(node);
        required = isRequired(node, rawLabel);
        if (type === 'select') {
          kind = 'select';
          options = selectOptions(node as HTMLSelectElement);
        } else if (type === 'combobox') {
          kind = 'combobox';
          options = comboboxOptions(node);
          readOnly = readOnly || node.getAttribute('aria-readonly') === 'true';
        } else if (type === 'textarea') kind = 'textarea';
        else if (type === 'checkbox') kind = 'checkbox';
        else if (type === 'file') kind = 'file';
        else if (type === 'text' && (node as HTMLInputElement).list) options = comboboxOptions(node);
      }

      const label = cleanLabel(rawLabel);
      const inputEl = node as HTMLInputElement;
      const name = (group?.[0]?.name || inputEl.name || node.id || '').trim();

      const field: FormField = {
        id,
        type,
        label: label || cleanLabel(normalizeSpace(node.getAttribute('placeholder'))) || name,
        name,
        placeholder: normalizeSpace(node.getAttribute('placeholder')),
        description: resolveDescription(node),
        sectionHeading: heading,
        formId,
        required,
        options,
        value: type === 'radio' ? (group!.find((r) => r.checked)?.value ?? '') : currentValueOf(node, type),
        autocomplete: normalizeAutocomplete(node.getAttribute('autocomplete')),
        maxLength: toInt(node.getAttribute('maxlength')),
        min: node.getAttribute('min'),
        max: node.getAttribute('max'),
        step: node.getAttribute('step'),
        pattern: node.getAttribute('pattern'),
        disabled,
        readOnly,
      };

      registry.register({ id, kind, element: node, group, options });
      collected.push({ field, containerKey, containerEl });
    }
  }

  const excluded = (el: Element) => loginScopes.some((scope) => scope.contains(el));
  const kept = collected.filter((c) => !excluded(registry.get(c.field.id)?.element ?? doc.body));

  const forms = new Map<object, DetectedForm>();
  for (const { field, containerKey, containerEl } of kept) {
    let form = forms.get(containerKey);
    if (!form) {
      form = { id: field.formId, title: containerTitle(containerEl), kind: 'other', fieldIds: [] };
      forms.set(containerKey, form);
    }
    form.fieldIds.push(field.id);
  }

  const byId = new Map(kept.map((c) => [c.field.id, c.field]));
  for (const form of forms.values()) {
    const hasFile = form.fieldIds.some((id) => byId.get(id)?.type === 'file');
    form.kind = (form.fieldIds.length >= 3 || hasFile ? 'application' : 'other') satisfies FormKind;
  }
  if (loginScopes.length > 0) {
    forms.set(loginScopes[0]!, { id: registry.idFor(loginScopes[0]!, 'c'), title: 'Sign-in', kind: 'login', fieldIds: [] });
  }

  return { forms: [...forms.values()], fields: kept.map((c) => c.field), roots };
}
