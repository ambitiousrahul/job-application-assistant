import {
  byIdInSameRoot,
  cleanLabel,
  getRootNode,
  normalizeSpace,
  ownText,
  textFromIdRefs,
} from './dom-utils';
import type { FieldOption, FieldType } from './types';

const CONTROL_SELECTOR = 'input, select, textarea, button, [role="combobox"]';
const AUTOCOMPLETE_NOISE = new Set(['shipping', 'billing', 'home', 'work', 'mobile', 'fax', 'pager']);

function hasControls(el: Element): boolean {
  return el.matches(CONTROL_SELECTOR) || el.querySelector(CONTROL_SELECTOR) !== null;
}

function labelsOf(el: HTMLElement): HTMLLabelElement[] {
  const native = (el as HTMLInputElement).labels;
  if (native && native.length > 0) return Array.from(native);
  const id = el.getAttribute('id');
  const result: HTMLLabelElement[] = [];
  if (id) {
    getRootNode(el)
      .querySelectorAll<HTMLLabelElement>('label[for]')
      .forEach((l) => {
        if (l.getAttribute('for') === id) result.push(l);
      });
  }
  const wrapping = el.closest('label');
  if (wrapping && !result.includes(wrapping)) result.push(wrapping);
  return result;
}

/** Text of a short, control-free element near `start`, used when no <label> is associated. */
function nearbyCaption(start: Element): string {
  let current: Element | null = start;
  for (let depth = 0; depth < 3 && current; depth++) {
    let sibling = current.previousElementSibling;
    for (let steps = 0; sibling && steps < 2; steps++, sibling = sibling.previousElementSibling) {
      if (hasControls(sibling)) continue;
      const text = ownText(sibling);
      if (text && text.length <= 150) return text;
    }
    const parent: Element | null = current.parentElement;
    if (!parent || parent.matches('form, fieldset, body, dialog, [role="dialog"]')) break;
    current = parent;
  }
  return '';
}

export function resolveLabel(el: HTMLElement): string {
  const fromIds = textFromIdRefs(el, 'aria-labelledby');
  if (fromIds) return fromIds;

  const fromLabels = normalizeSpace(
    labelsOf(el)
      .map((l) => ownText(l))
      .join(' '),
  );
  if (fromLabels) return fromLabels;

  const aria = normalizeSpace(el.getAttribute('aria-label'));
  if (aria) return aria;

  const caption = nearbyCaption(el);
  if (caption) return caption;

  return normalizeSpace(el.getAttribute('title')) || normalizeSpace(el.getAttribute('placeholder'));
}

/** Label of one radio/checkbox option (not the question it belongs to). */
export function resolveOptionLabel(input: HTMLInputElement): string {
  const fromIds = textFromIdRefs(input, 'aria-labelledby');
  if (fromIds) return fromIds;

  const fromLabels = normalizeSpace(
    labelsOf(input)
      .map((l) => ownText(l))
      .join(' '),
  );
  if (fromLabels) return fromLabels;

  const aria = normalizeSpace(input.getAttribute('aria-label'));
  if (aria) return aria;

  let sibling: Node | null = input.nextSibling;
  while (sibling) {
    const text = sibling.nodeType === 3 ? normalizeSpace(sibling.textContent) : ownText(sibling);
    if (text) return text;
    if (sibling.nodeType === 1 && hasControls(sibling as Element)) break;
    sibling = sibling.nextSibling;
  }
  return input.value;
}

export function resolveGroupLabel(radios: HTMLInputElement[]): string {
  const first = radios[0];
  if (!first) return '';

  const legend = first.closest('fieldset')?.querySelector('legend');
  if (legend && radios.every((r) => first.closest('fieldset')?.contains(r))) return ownText(legend);

  const aria = first.closest('[role="radiogroup"], [role="group"]');
  if (aria) {
    const text = textFromIdRefs(aria, 'aria-labelledby') || normalizeSpace(aria.getAttribute('aria-label'));
    if (text) return text;
  }

  let container: Element | null = first.parentElement;
  while (container && !radios.every((r) => container!.contains(r))) container = container.parentElement;
  if (!container) return '';

  let caption = '';
  for (const child of Array.from(container.children)) {
    if (child.contains(first)) break;
    if (!hasControls(child)) caption = ownText(child) || caption;
  }
  if (caption) return caption;

  let sibling = container.previousElementSibling;
  for (let steps = 0; sibling && steps < 2; steps++, sibling = sibling.previousElementSibling) {
    if (!hasControls(sibling)) {
      const text = ownText(sibling);
      if (text) return text;
    }
  }
  return nearbyCaption(container);
}

export function resolveDescription(el: HTMLElement): string {
  return textFromIdRefs(el, 'aria-describedby');
}

/** Nearest heading (or legend) that precedes the element in document order. */
export function resolveSectionHeading(el: Element, headings: Element[]): string {
  const legend = el.closest('fieldset')?.querySelector('legend');
  if (legend) return ownText(legend);
  for (let i = headings.length - 1; i >= 0; i--) {
    const h = headings[i]!;
    if (h.contains(el)) continue;
    if (h.compareDocumentPosition(el) & 4 /* DOCUMENT_POSITION_FOLLOWING */) return ownText(h);
  }
  return '';
}

export function collectHeadings(root: Document | ShadowRoot): Element[] {
  return Array.from(root.querySelectorAll('h1, h2, h3, h4, h5, h6, [role="heading"]'));
}

export function normalizeAutocomplete(raw: string | null): string {
  const tokens = (raw ?? '')
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t && !t.startsWith('section-') && !AUTOCOMPLETE_NOISE.has(t));
  const last = tokens[tokens.length - 1] ?? '';
  return last === 'on' || last === 'off' ? '' : last;
}

export function isRequired(el: HTMLElement, rawLabel: string): boolean {
  if ((el as HTMLInputElement).required) return true;
  if (el.getAttribute('aria-required') === 'true') return true;
  return /\*\s*$|\*\s|\(\s*required\s*\)/i.test(rawLabel);
}

export function fieldTypeOf(el: HTMLElement): FieldType {
  const tag = el.tagName.toLowerCase();
  if (tag === 'select') return 'select';
  if (tag === 'textarea') return 'textarea';
  if (el.getAttribute('role') === 'combobox' && tag !== 'select') return 'combobox';
  if (tag !== 'input') return 'unknown';

  switch ((el as HTMLInputElement).type) {
    case 'email':
      return 'email';
    case 'tel':
      return 'tel';
    case 'number':
      return 'number';
    case 'url':
      return 'url';
    case 'date':
    case 'month':
    case 'week':
    case 'time':
    case 'datetime-local':
      return 'date';
    case 'checkbox':
      return 'checkbox';
    case 'radio':
      return 'radio';
    case 'file':
      return 'file';
    default:
      return 'text';
  }
}

export function selectOptions(select: HTMLSelectElement): FieldOption[] {
  return Array.from(select.options)
    .filter((o) => o.value !== '' && !o.disabled)
    .map((o) => ({ value: o.value, label: normalizeSpace(o.textContent) }));
}

/** Options of an ARIA combobox, when its listbox already exists in the DOM (never opens the popup). */
export function comboboxOptions(el: HTMLElement): FieldOption[] {
  const listId = el.getAttribute('aria-controls') ?? el.getAttribute('aria-owns');
  const list = listId ? byIdInSameRoot(el, listId) : null;
  const nodes = list ? Array.from(list.querySelectorAll('[role="option"]')) : [];
  if (nodes.length > 0) {
    return nodes.map((n) => {
      const label = ownText(n);
      return { value: n.getAttribute('data-value') ?? label, label };
    });
  }
  const datalistId = el.getAttribute('list');
  const datalist = datalistId ? byIdInSameRoot(el, datalistId) : null;
  if (datalist) {
    return Array.from(datalist.querySelectorAll('option')).map((o) => ({
      value: o.value,
      label: normalizeSpace(o.label || o.textContent || o.value),
    }));
  }
  return [];
}

export function currentValueOf(el: HTMLElement, type: FieldType): string {
  if (type === 'checkbox') return String((el as HTMLInputElement).checked);
  if (type === 'file') return Array.from((el as HTMLInputElement).files ?? []).map((f) => f.name).join(', ');
  if (type === 'select') {
    const select = el as HTMLSelectElement;
    return select.selectedIndex >= 0 ? (select.options[select.selectedIndex]?.value ?? '') : '';
  }
  if (type === 'combobox' && !('value' in el)) return normalizeSpace(el.textContent);
  return (el as HTMLInputElement).value ?? '';
}

export function toInt(value: string | null): number | null {
  if (value === null || value === '') return null;
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n >= 0 ? n : null;
}
