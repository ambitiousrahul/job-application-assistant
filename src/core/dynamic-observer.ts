import { collectRoots } from './dom-utils';

const CONTROL = 'input, select, textarea, [role="combobox"], form';
const FORM_LIKE = 'dialog, [role="dialog"], [aria-modal="true"], form';
const WATCHED_ATTRIBUTES = ['hidden', 'disabled', 'open', 'aria-hidden', 'aria-expanded', 'class', 'style'];

function touchesForm(node: Node): boolean {
  if (node.nodeType !== Node.ELEMENT_NODE) return false;
  const el = node as Element;
  return el.matches(`${CONTROL}, ${FORM_LIKE}`) || el.querySelector(`${CONTROL}, ${FORM_LIKE}`) !== null;
}

function isRelevant(mutation: MutationRecord): boolean {
  if (mutation.type === 'childList') {
    return [...mutation.addedNodes, ...mutation.removedNodes].some(touchesForm);
  }
  return mutation.target instanceof Element && touchesForm(mutation.target);
}

export interface FormObserver {
  /** Ignore changes while the extension itself is editing the page. */
  pause(): void;
  resume(): void;
  disconnect(): void;
}

/**
 * Reports (debounced) when controls or dialogs appear, disappear or change visibility.
 * Open shadow roots are discovered on every change batch and observed as well.
 */
export function observeForm(doc: Document, onChange: () => void, debounceMs = 400): FormObserver {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let paused = false;
  const observed = new WeakSet<object>();

  const handle = (mutations: MutationRecord[]) => {
    attachNewRoots();
    if (paused || !mutations.some(isRelevant)) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!paused) onChange();
    }, debounceMs);
  };

  const observer = new MutationObserver(handle);
  const attachNewRoots = () => {
    for (const root of collectRoots(doc)) {
      if (observed.has(root)) continue;
      observed.add(root);
      observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: WATCHED_ATTRIBUTES });
    }
  };
  attachNewRoots();

  return {
    pause: () => {
      paused = true;
      clearTimeout(timer);
    },
    resume: () => {
      paused = false;
    },
    disconnect: () => {
      clearTimeout(timer);
      observer.disconnect();
    },
  };
}
