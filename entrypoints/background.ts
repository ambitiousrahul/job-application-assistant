import { handleTabRequest } from '../src/background/tab-controller';
import type { TabRequest } from '../src/messaging/protocol';

// Ollama rejects chrome-extension:// origins with 403 unless OLLAMA_ORIGINS is set, so strip
// the Origin header from extension requests to the local Ollama server.
async function allowOllamaRequests(): Promise<void> {
  const urlFilters = ['|http://localhost:11434/', '|http://127.0.0.1:11434/'];
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [9001, 9002],
    addRules: urlFilters.map((urlFilter, i) => ({
      id: 9001 + i,
      priority: 1,
      action: {
        type: chrome.declarativeNetRequest.RuleActionType.MODIFY_HEADERS,
        requestHeaders: [{ header: 'Origin', operation: chrome.declarativeNetRequest.HeaderOperation.REMOVE }],
      },
      condition: {
        urlFilter,
        initiatorDomains: [chrome.runtime.id],
        resourceTypes: [chrome.declarativeNetRequest.ResourceType.XMLHTTPREQUEST],
      },
    })),
  });
}

export default defineBackground(() => {
  void allowOllamaRequests().catch((err) => console.warn('Ollama header rule failed', err));

  chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
    if (!message || (message as { scope?: string }).scope !== 'tab') return false;
    void handleTabRequest(message as TabRequest).then(sendResponse);
    return true;
  });
});
