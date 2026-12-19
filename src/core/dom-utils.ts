/** Small DOM helpers shared by the detector, extractor and filler. Pure DOM, no extension APIs. */

export type QueryRoot = Document | ShadowRoot | Element;

export function normalizeSpace(text: string | null | undefined): string {
  return (text ?? '').replace(/\s+/g, ' ').trim();
}

/** Strips required markers and trailing punctuation from label text. */
export function cleanLabel(text: string): string {
  return normalizeSpace(text)
    .replace(/\(\s*(required|mandatory)\s*\)/gi, '')
    .replace(/\*+/g, '')
    .replace(/\s*[:：]\s*$/, '')
    .trim();
}

const SKIPPED_TEXT_TAGS = new Set(['SELECT', 'TEXTAREA', 'OPTION', 'SCRIPT', 'STYLE', 'INPUT', 'BUTTON', 'SVG']);

/** Visible text of a node, excluding nested form controls (so a wrapping <label> yields only its caption). */
export function ownText(node: Node, stopAt?: Element): string {
  let out = '';
  const walk = (n: Node) => {
    if (n === stopAt) return;
    if (n.nodeType === Node.TEXT_NODE) {
      out += n.textContent ?? '';
      return;
    }
    if (n.nodeType !== Node.ELEMENT_NODE) return;
    const el = n as Element;
    if (SKIPPED_TEXT_TAGS.has(el.tagName.toUpperCase())) return;
    out += ' ';
    el.childNodes.forEach(walk);
    out += ' ';
  };
  walk(node);
  return normalizeSpace(out);
}

export function getRootNode(el: Element): Document | ShadowRoot {
  const root = el.getRootNode();
  return root as Document | ShadowRoot;
}

export function byIdInSameRoot(el: Element, id: string): Element | null {
  return getRootNode(el).getElementById(id);
}

/** Text of elements referenced by an id list attribute such as aria-labelledby. */
export function textFromIdRefs(el: Element, attribute: string): string {
  const ids = (el.getAttribute(attribute) ?? '').split(/\s+/).filter(Boolean);
  return normalizeSpace(
    ids
      .map((id) => byIdInSameRoot(el, id))
      .filter((n): n is Element => !!n)
      .map((n) => ownText(n))
      .join(' '),
  );
}

type VisibilityCapable = Element & {
  checkVisibility?: (options?: { visibilityProperty?: boolean; checkVisibilityCSS?: boolean }) => boolean;
};

function styleHidden(el: Element): boolean {
  const view = el.ownerDocument.defaultView;
  if (!view) return false;
  const style = view.getComputedStyle(el);
  return style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse';
}

/** True unless the element (or an ancestor, crossing shadow boundaries) is not rendered. */
export function isElementVisible(el: Element): boolean {
  const capable = el as VisibilityCapable;
  if (typeof capable.checkVisibility === 'function') {
    return capable.checkVisibility({ visibilityProperty: true });
  }
  let node: Element | null = el;
  while (node) {
    if ((node as HTMLElement).hidden || styleHidden(node)) return false;
    const parent: Element | null = node.parentElement;
    node = parent ?? ((node.getRootNode() as ShadowRoot).host ?? null);
  }
  return true;
}

/** Every root to search: the document plus all open shadow roots, recursively. */
export function collectRoots(doc: Document): Array<Document | ShadowRoot> {
  const roots: Array<Document | ShadowRoot> = [doc];
  const visit = (root: Document | ShadowRoot) => {
    root.querySelectorAll('*').forEach((el) => {
      const shadow = el.shadowRoot;
      if (shadow) {
        roots.push(shadow);
        visit(shadow);
      }
    });
  };
  visit(doc);
  return roots;
}

export function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Resolves after the next paint opportunity, giving frameworks time to flush state updates. */
export function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    // Hidden tabs never paint, so the timer guarantees the fill cannot stall there.
    const timer = setTimeout(resolve, 50);
    const raf = globalThis.requestAnimationFrame;
    if (typeof raf === 'function') {
      raf(() => {
        clearTimeout(timer);
        resolve();
      });
    }
  });
}
