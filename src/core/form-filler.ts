import { byIdInSameRoot, collectRoots, isElementVisible, nextFrame, normalizeSpace, wait } from './dom-utils';
import type { ControlRef, FieldRegistry } from './field-registry';
import { normalizeForMatch } from './text-similarity';
import type { FieldOption, FileAttachment, FillInstruction, FillResult } from './types';
import { matchOption } from './option-matcher';

const OPTION_WAIT_MS = 1200;
const OPTION_POLL_MS = 50;

type TextControl = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

function protoOf(el: TextControl): object {
  const win = el.ownerDocument.defaultView ?? window;
  if (el instanceof win.HTMLTextAreaElement) return win.HTMLTextAreaElement.prototype;
  if (el instanceof win.HTMLSelectElement) return win.HTMLSelectElement.prototype;
  return win.HTMLInputElement.prototype;
}

/**
 * Frameworks such as React track the value through an instance-level property; assigning via the
 * native prototype setter bypasses that tracker so the following input event is seen as a change.
 */
function setNativeValue(el: TextControl, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(protoOf(el), 'value')?.set;
  if (setter) setter.call(el, value);
  else el.value = value;
}

function fire(el: Element, type: string, init: EventInit = {}): void {
  const win = el.ownerDocument.defaultView ?? window;
  const EventCtor = type === 'input' && 'InputEvent' in win ? win.InputEvent : win.Event;
  el.dispatchEvent(new EventCtor(type, { bubbles: true, cancelable: true, composed: true, ...init }));
}

function focusEl(el: HTMLElement): void {
  try {
    el.focus({ preventScroll: true });
  } catch {
    el.focus();
  }
  el.dispatchEvent(new FocusEvent('focus', { composed: true }));
  el.dispatchEvent(new FocusEvent('focusin', { bubbles: true, composed: true }));
}

function blurEl(el: HTMLElement): void {
  el.dispatchEvent(new FocusEvent('focusout', { bubbles: true, composed: true }));
  el.blur();
  el.dispatchEvent(new FocusEvent('blur', { composed: true }));
}

/** Full pointer sequence; custom dropdowns listen to mousedown/pointerdown, not only click. */
function pressLike(el: HTMLElement): void {
  const win = el.ownerDocument.defaultView ?? window;
  const init = { bubbles: true, cancelable: true, composed: true, button: 0 };
  if ('PointerEvent' in win) el.dispatchEvent(new win.PointerEvent('pointerdown', init));
  el.dispatchEvent(new win.MouseEvent('mousedown', init));
  if ('PointerEvent' in win) el.dispatchEvent(new win.PointerEvent('pointerup', init));
  el.dispatchEvent(new win.MouseEvent('mouseup', init));
  el.click();
}

const canon = (s: string) => normalizeForMatch(s).replace(/\s+/g, '');

function sameValue(actual: string, wanted: string): boolean {
  const a = canon(actual);
  const w = canon(wanted);
  return a === w || (w.length > 0 && a.replace(/\D/g, '') === w.replace(/\D/g, '') && /\d/.test(w) && /^[\d\s()+\-.]+$/.test(wanted));
}

const ok = (fieldId: string, finalValue: string, verified: boolean, reason?: string): FillResult => ({
  fieldId,
  status: 'filled',
  verified,
  finalValue,
  ...(reason ? { reason } : {}),
});
const fail = (fieldId: string, reason: string): FillResult => ({ fieldId, status: 'failed', verified: false, reason });

async function fillText(ref: ControlRef, instruction: FillInstruction): Promise<FillResult> {
  const el = ref.element as HTMLInputElement | HTMLTextAreaElement;
  const wanted = String(instruction.value);
  focusEl(el);
  setNativeValue(el, wanted);
  fire(el, 'input', { data: wanted, inputType: 'insertText' } as InputEventInit);
  fire(el, 'change');
  blurEl(el);
  await nextFrame();
  const actual = el.value;
  if (sameValue(actual, wanted)) return ok(ref.id, actual, true);
  if (actual === '') return fail(ref.id, 'The page cleared the value');
  return ok(ref.id, actual, false, 'The page changed the value after filling');
}

function findSelectOption(select: HTMLSelectElement, instruction: FillInstruction): HTMLOptionElement | null {
  const options = Array.from(select.options);
  const wanted = String(instruction.value);
  const byValue = options.find((o) => o.value === wanted);
  if (byValue) return byValue;
  const asOptions: FieldOption[] = options.map((o) => ({ value: o.value, label: normalizeSpace(o.text) }));
  const hit = matchOption(asOptions, instruction.label ?? wanted);
  return hit ? options.find((o) => o.value === hit.option.value) ?? null : null;
}

async function fillSelect(ref: ControlRef, instruction: FillInstruction): Promise<FillResult> {
  const select = ref.element as HTMLSelectElement;
  const option = findSelectOption(select, instruction);
  if (!option) return fail(ref.id, 'Option not available in the dropdown');
  focusEl(select);
  setNativeValue(select, option.value);
  option.selected = true;
  fire(select, 'input');
  fire(select, 'change');
  blurEl(select);
  await nextFrame();
  const selected = select.selectedOptions[0];
  return selected && selected.value === option.value
    ? ok(ref.id, normalizeSpace(selected.text), true)
    : fail(ref.id, 'The page reset the selection');
}

async function fillRadio(ref: ControlRef, instruction: FillInstruction): Promise<FillResult> {
  const group = ref.group ?? [ref.element as HTMLInputElement];
  const wanted = String(instruction.value);
  let target = group.find((r) => r.value === wanted);
  if (!target) {
    const hit = matchOption(ref.options, instruction.label ?? wanted);
    target = hit ? group.find((r) => r.value === hit.option.value) : undefined;
  }
  if (!target) return fail(ref.id, 'Option not available');
  if (!target.checked) pressLike(target);
  await nextFrame();
  const checked = group.find((r) => r.checked);
  return checked === target ? ok(ref.id, target.value, true) : fail(ref.id, 'The page did not accept the selection');
}

async function fillCheckbox(ref: ControlRef, instruction: FillInstruction): Promise<FillResult> {
  const box = ref.element as HTMLInputElement;
  const wanted = instruction.value === true || instruction.value === 'true';
  if (box.checked !== wanted) pressLike(box);
  await nextFrame();
  return box.checked === wanted ? ok(ref.id, String(box.checked), true) : fail(ref.id, 'The page did not accept the change');
}

function base64ToFile(file: FileAttachment, win: Window & typeof globalThis): File {
  const binary = win.atob(file.dataBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new win.File([bytes], file.name, { type: file.mimeType });
}

async function fillFile(ref: ControlRef, instruction: FillInstruction): Promise<FillResult> {
  const input = ref.element as HTMLInputElement;
  const attachment = instruction.file;
  if (!attachment) return fail(ref.id, 'No file supplied');
  const win = (input.ownerDocument.defaultView ?? window) as Window & typeof globalThis;
  if (typeof win.DataTransfer !== 'function') return fail(ref.id, 'This browser cannot attach files programmatically');
  const transfer = new win.DataTransfer();
  transfer.items.add(base64ToFile(attachment, win));
  input.files = transfer.files;
  fire(input, 'input');
  fire(input, 'change');
  await nextFrame();
  return input.files?.length ? ok(ref.id, attachment.name, true) : fail(ref.id, 'The page rejected the file');
}

function listboxFor(el: HTMLElement): Element | null {
  for (const attr of ['aria-controls', 'aria-owns']) {
    const id = el.getAttribute(attr)?.split(/\s+/)[0];
    const hit = id ? byIdInSameRoot(el, id) : null;
    if (hit) return hit;
  }
  return null;
}

function visibleOptions(el: HTMLElement): HTMLElement[] {
  const scope = listboxFor(el);
  const found: HTMLElement[] = [];
  const collect = (root: ParentNode) =>
    root.querySelectorAll<HTMLElement>('[role="option"], [role="menuitem"]').forEach((o) => found.push(o));
  if (scope) collect(scope);
  if (found.length === 0) for (const root of collectRoots(el.ownerDocument)) collect(root);
  return found.filter((o) => isElementVisible(o) && !o.hasAttribute('aria-disabled'));
}

async function waitForOptions(el: HTMLElement): Promise<HTMLElement[]> {
  const deadline = Date.now() + OPTION_WAIT_MS;
  for (;;) {
    const options = visibleOptions(el);
    if (options.length > 0 || Date.now() >= deadline) return options;
    await wait(OPTION_POLL_MS);
  }
}

async function fillCombobox(ref: ControlRef, instruction: FillInstruction): Promise<FillResult> {
  const el = ref.element;
  const label = instruction.label ?? String(instruction.value);
  const input = el instanceof HTMLInputElement ? el : el.querySelector<HTMLInputElement>('input');

  focusEl(input ?? el);
  if (el.getAttribute('aria-expanded') !== 'true') pressLike(el);
  if (input) {
    setNativeValue(input, label);
    fire(input, 'input', { data: label, inputType: 'insertText' } as InputEventInit);
  }

  const options = await waitForOptions(el);
  const candidates: FieldOption[] = options.map((o, index) => ({ value: String(index), label: normalizeSpace(o.textContent) }));
  const hit = matchOption(candidates, label);
  if (!hit) {
    if (input) {
      setNativeValue(input, '');
      fire(input, 'input');
    }
    blurEl(input ?? el);
    return fail(ref.id, options.length ? 'No matching option in the list' : 'The list did not open');
  }

  const option = options[Number(hit.option.value)]!;
  pressLike(option);
  await nextFrame();
  blurEl(input ?? el);
  await nextFrame();

  const shown = normalizeSpace(input?.value || el.textContent);
  const verified = normalizeForMatch(shown).includes(normalizeForMatch(hit.option.label)) || normalizeForMatch(hit.option.label).includes(normalizeForMatch(shown));
  return ok(ref.id, shown || hit.option.label, verified && shown !== '');
}

export async function fillField(ref: ControlRef, instruction: FillInstruction): Promise<FillResult> {
  if ((ref.element as HTMLInputElement).disabled || (ref.element as HTMLInputElement).readOnly) {
    return { fieldId: ref.id, status: 'skipped', verified: false, reason: 'Field is disabled or read-only' };
  }
  try {
    switch (ref.kind) {
      case 'select':
        return await fillSelect(ref, instruction);
      case 'radio-group':
        return await fillRadio(ref, instruction);
      case 'checkbox':
        return await fillCheckbox(ref, instruction);
      case 'file':
        return await fillFile(ref, instruction);
      case 'combobox':
        return await fillCombobox(ref, instruction);
      default:
        return await fillText(ref, instruction);
    }
  } catch (error) {
    return fail(ref.id, error instanceof Error ? error.message : 'Unexpected error while filling');
  }
}

/** Fills one at a time: later fields may only appear or become enabled after earlier ones change. */
export async function fillFields(registry: FieldRegistry, instructions: FillInstruction[]): Promise<FillResult[]> {
  const results: FillResult[] = [];
  for (const instruction of instructions) {
    const ref = registry.get(instruction.fieldId);
    results.push(
      ref ? await fillField(ref, instruction) : fail(instruction.fieldId, 'Field is no longer on the page'),
    );
  }
  return results;
}
