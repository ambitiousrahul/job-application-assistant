import { handleTabRequest } from '../src/background/tab-controller';
import type { TabRequest } from '../src/messaging/protocol';

export default defineBackground(() => {
  chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
    if (!message || (message as { scope?: string }).scope !== 'tab') return false;
    void handleTabRequest(message as TabRequest).then(sendResponse);
    return true;
  });
});
