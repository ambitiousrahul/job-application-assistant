import { collectRoots } from './dom-utils';
import type { FieldRegistry } from './field-registry';
import type { FieldMark } from './types';

export const MARK_ATTRIBUTE = 'data-jaa-status';
const STYLE_ID = 'jaa-mark-style';

const CSS = `
[${MARK_ATTRIBUTE}="filled"]{outline:2px solid #16a34a!important;outline-offset:1px!important}
[${MARK_ATTRIBUTE}="review"]{outline:2px solid #d97706!important;outline-offset:1px!important}
[${MARK_ATTRIBUTE}="missing"]{outline:2px dashed #2563eb!important;outline-offset:1px!important}
[${MARK_ATTRIBUTE}="error"]{outline:2px solid #dc2626!important;outline-offset:1px!important}
`;

function ensureStyle(root: Document | ShadowRoot): void {
  if (root.querySelector(`#${STYLE_ID}`)) return;
  const style = (root instanceof Document ? root : root.ownerDocument).createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  (root instanceof Document ? root.head ?? root.documentElement : root).appendChild(style);
}

export function clearMarks(doc: Document): void {
  for (const root of collectRoots(doc)) {
    root.querySelectorAll(`[${MARK_ATTRIBUTE}]`).forEach((el) => el.removeAttribute(MARK_ATTRIBUTE));
  }
}

/** Visual cue on the page; replaces any previous marks. */
export function applyMarks(doc: Document, registry: FieldRegistry, marks: FieldMark[]): void {
  clearMarks(doc);
  for (const root of collectRoots(doc)) ensureStyle(root);
  for (const mark of marks) {
    const ref = registry.get(mark.fieldId);
    if (!ref) continue;
    (ref.group ?? [ref.element]).forEach((el) => el.setAttribute(MARK_ATTRIBUTE, mark.status));
  }
}
