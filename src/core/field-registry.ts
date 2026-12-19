import type { FieldOption } from './types';

export type ControlKind = 'input' | 'textarea' | 'select' | 'combobox' | 'radio-group' | 'checkbox' | 'file';

export interface ControlRef {
  id: string;
  kind: ControlKind;
  element: HTMLElement;
  /** All radio inputs of a radio group; `element` is the first one. */
  group?: HTMLInputElement[];
  /** Options known at scan time, used to validate selections. */
  options: FieldOption[];
}

/**
 * Maps page elements to stable ids and back. Ids survive re-scans for the same element, so a
 * scan result stays valid when the page re-renders around it.
 */
export class FieldRegistry {
  private readonly ids = new WeakMap<object, string>();
  private refs = new Map<string, ControlRef>();
  private counter = 0;

  idFor(target: object, prefix = 'f'): string {
    let id = this.ids.get(target);
    if (!id) {
      id = `${prefix}${++this.counter}`;
      this.ids.set(target, id);
    }
    return id;
  }

  beginScan(): void {
    this.refs = new Map();
  }

  register(ref: ControlRef): void {
    this.refs.set(ref.id, ref);
  }

  get(id: string): ControlRef | undefined {
    const ref = this.refs.get(id);
    return ref && ref.element.isConnected ? ref : undefined;
  }

  all(): ControlRef[] {
    return [...this.refs.values()].filter((r) => r.element.isConnected);
  }
}
