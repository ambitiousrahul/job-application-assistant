import { test as base, chromium, expect, type BrowserContext, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const EXTENSION_PATH = fileURLToPath(new URL('../../.output/chrome-mv3-e2e', import.meta.url));
export const PASSPHRASE = 'correct horse battery staple';
export const BASE = 'http://localhost:4173';
// Same server, but not covered by the e2e host permissions: exercises the "no access" path.
export const UNGRANTED_BASE = 'http://[::1]:4173';

interface Fixtures {
  context: BrowserContext;
  extensionId: string;
  /** Opens a page and a side panel pinned to it. */
  openApp: (url: string) => Promise<{ page: Page; panel: Page }>;
}

export const test = base.extend<Fixtures>({
  // eslint-disable-next-line no-empty-pattern
  context: async ({}, use) => {
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      headless: !process.env.HEADED,
      args: [`--disable-extensions-except=${EXTENSION_PATH}`, `--load-extension=${EXTENSION_PATH}`],
    });
    await use(context);
    await context.close();
  },

  extensionId: async ({ context }, use) => {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    await use(new URL(worker.url()).host);
  },

  openApp: async ({ context, extensionId }, use) => {
    await seedVault(context, extensionId);
    await use(async (url) => {
      const page = await context.newPage();
      await page.goto(url);
      await page.bringToFront();
      const worker = context.serviceWorkers()[0]!;
      const tabId = await worker.evaluate(async () => {
        const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        return tab?.id ?? -1;
      });
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${extensionId}/sidepanel.html?tabId=${tabId}`);
      await expect(panel.getByRole('button', { name: 'Scan page' })).toBeEnabled();
      return { page, panel };
    });
  },
});

export { expect };

/** Creates an unlocked vault holding a complete profile, an approved answer and one resume. */
async function seedVault(context: BrowserContext, extensionId: string): Promise<void> {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/sidepanel.html`);
  await page.waitForFunction(() => '__jaaTest' in window);
  await page.evaluate(async (passphrase) => {
    const storage = await (window as any).__jaaTest.storage();
    await storage.vault.create(passphrase);

    const profile = await storage.profile.load();
    Object.assign(profile.candidate, {
      firstName: 'Asha',
      lastName: 'Verma',
      email: 'asha@example.com',
      phoneCountryCode: '+91',
      phone: '9876543210',
      address: { line1: '12 MG Road', city: 'Pune', state: 'Maharashtra', postalCode: '411001', country: 'India' },
    });
    Object.assign(profile.professional, { totalExperienceYears: 7.5, currentDesignation: 'Senior Engineer', currentEmployer: 'Acme Corp' });
    Object.assign(profile.social, { linkedin: 'https://linkedin.com/in/asha' });
    Object.assign(profile.preferences, { expectedCtc: 28, currency: 'INR', willingToRelocate: 'yes' });
    Object.assign(profile.eligibility, { authorizedCountry: 'India', authorizedToWork: 'yes', confirmed: true });
    await storage.profile.save(profile);

    const now = new Date().toISOString();
    await storage.answers.save({
      id: 'a1',
      question: 'Why do you want to join us?',
      answer: 'I like building reliable systems.',
      category: 'motivation',
      tags: [],
      approved: true,
      createdAt: now,
      updatedAt: now,
    });
    await storage.documents.add({
      kind: 'resume',
      label: 'Backend',
      fileName: 'asha-backend.pdf',
      bytes: new TextEncoder().encode('%PDF-1.4 fake resume'),
    });
  }, PASSPHRASE);
  await page.close();
}

export const scanButton = (panel: Page) => panel.getByRole('button', { name: /^(Scan page|Rescan)$/ });
export const autofillButton = (panel: Page) => panel.getByRole('button', { name: /^Autofill/ });
export const validateButton = (panel: Page) => panel.getByRole('button', { name: 'Validate' });
