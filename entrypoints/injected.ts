import { ContentController } from '../src/content/content-controller';
import type { ContentRequest } from '../src/messaging/protocol';

const GUARD = '__jaaContentController';

// An unlisted script keeps the manifest free of host permissions; the background injects it on demand.
export default defineUnlistedScript(() => {
  const scope = globalThis as unknown as Record<string, unknown>;
  // Injection is repeated on every scan; only the first run wires up the listener.
  if (scope[GUARD]) return;

  const controller = new ContentController(window, (event) => {
    chrome.runtime.sendMessage(event).catch(() => undefined);
  });
  scope[GUARD] = controller;

  chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
    if (!message || (message as { scope?: string }).scope !== 'content') return false;
    controller
      .handle(message as ContentRequest)
      .then(sendResponse)
      .catch((error: unknown) =>
        sendResponse({ ok: false, error: { code: 'UNKNOWN', message: error instanceof Error ? error.message : String(error) } }),
      );
    return true;
  });
});
