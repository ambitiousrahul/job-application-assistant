import type { PageGateway } from '../core/autofill-runner';
import type { FieldMark, FillInstruction } from '../core/types';
import type { ErrorCode, FormChangedEvent, Result, TabRequest, TabResponseMap } from './protocol';

export class PageError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'PageError';
  }
}

async function call<T extends TabRequest['type']>(request: Extract<TabRequest, { type: T }>): Promise<TabResponseMap[T]> {
  const response = (await chrome.runtime.sendMessage(request)) as Result<TabResponseMap[T]> | undefined;
  if (!response) throw new PageError('UNKNOWN', 'The extension did not respond. Try again.');
  if (!response.ok) throw new PageError(response.error.code, response.error.message);
  return response.data;
}

export function createPageGateway(tabId: number): PageGateway & {
  mark(marks: FieldMark[]): Promise<void>;
  clearMarks(): Promise<void>;
  observe(enabled: boolean): Promise<void>;
} {
  return {
    scan: () => call({ scope: 'tab', type: 'SCAN', tabId }),
    fill: (instructions: FillInstruction[]) => call({ scope: 'tab', type: 'FILL', tabId, instructions }),
    validate: () => call({ scope: 'tab', type: 'VALIDATE', tabId }),
    mark: async (marks) => void (await call({ scope: 'tab', type: 'MARK', tabId, marks })),
    clearMarks: async () => void (await call({ scope: 'tab', type: 'CLEAR_MARKS', tabId })),
    observe: async (enabled) => void (await call({ scope: 'tab', type: 'OBSERVE', tabId, enabled })),
  };
}

export type TabGateway = ReturnType<typeof createPageGateway>;

/** Fires when the page behind `tabId` adds, removes or reveals form controls. */
export function onFormChanged(tabId: number, handler: () => void): () => void {
  const listener = (message: unknown, sender: chrome.runtime.MessageSender) => {
    const event = message as Partial<FormChangedEvent> | undefined;
    if (event?.scope === 'event' && event.type === 'FORM_CHANGED' && sender.tab?.id === tabId) handler();
  };
  chrome.runtime.onMessage.addListener(listener);
  return () => chrome.runtime.onMessage.removeListener(listener);
}

/** `?tabId=` pins the panel to one tab (used by automated tests); otherwise the focused tab is used. */
export async function resolveTargetTab(): Promise<{ id: number; url?: string; title?: string } | null> {
  const pinned = Number(new URLSearchParams(location.search).get('tabId'));
  if (Number.isInteger(pinned) && pinned > 0) return { id: pinned };
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab?.id !== undefined ? { id: tab.id, url: tab.url, title: tab.title } : null;
}
