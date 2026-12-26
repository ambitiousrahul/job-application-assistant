import { defineConfig } from 'wxt';

const ATS_HOST_PATTERNS = [
  'https://careers.teamviewer.com/*',
  'https://*.teamtailor.com/*',
  'https://app.atomshr.com/*',
  'https://jobs.ericsson.com/*',
  'https://www.jobs.global.fujitsu.com/*',
  'https://*.myworkdayjobs.com/*',
  'https://*.myworkdaysite.com/*',
];

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifest: ({ mode }) => ({
    name: 'Personal AI Job Application Assistant',
    description:
      'Local-first assistant that scans job application forms, maps them to your verified profile and fills them with your review.',
    minimum_chrome_version: '116',
    permissions: ['activeTab', 'scripting', 'storage', 'sidePanel', 'declarativeNetRequestWithHostAccess'],
    // Nothing is granted up front: pages are readable on demand through activeTab, and the
    // side panel can request broader access (all HTTPS sites or an ATS origin) at runtime.
    optional_host_permissions: [...ATS_HOST_PATTERNS, 'https://*/*'],
    // Fixture pages served by the Playwright suite. Never present in production builds.
    host_permissions: [
      'https://api.openai.com/*',
      'https://*.openai.azure.com/*',
      'https://generativelanguage.googleapis.com/*',
      'http://localhost:11434/*',
      'http://127.0.0.1:11434/*',
      ...(mode === 'e2e' ? ['http://localhost/*', 'http://127.0.0.1/*'] : []),
    ],
    action: { default_title: 'Job Application Assistant' },
  }),
});
