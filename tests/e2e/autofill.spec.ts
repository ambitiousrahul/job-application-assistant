import { autofillButton, BASE, expect, scanButton, test, UNGRANTED_BASE, validateButton } from './extension';

test.describe('autofill on a standard form', () => {
  test('scans, fills, attaches the resume, holds back consent and never submits', async ({ openApp }) => {
    const { page, panel } = await openApp(`${BASE}/standard.html`);

    await scanButton(panel).click();
    await expect(panel.getByTestId('row-firstName')).toBeVisible();
    await expect(panel.getByText(/\d+ field\(s\)/)).toBeVisible();

    await autofillButton(panel).click();
    await expect(panel.getByText(/problem\(s\) must be fixed/)).toBeVisible();

    await expect(page.locator('#fn')).toHaveValue('Asha');
    await expect(page.locator('#ln')).toHaveValue('Verma');
    await expect(page.locator('#em')).toHaveValue('asha@example.com');
    await expect(page.locator('#cc')).toHaveValue('+91');
    await expect(page.locator('#ph')).toHaveValue('9876543210');
    await expect(page.locator('#city')).toHaveValue('Pune');
    await expect(page.locator('#country')).toHaveValue('in');
    await expect(page.locator('#li')).toHaveValue('https://linkedin.com/in/asha');
    await expect(page.locator('#ectc')).toHaveValue('28');
    await expect(page.locator('#why')).toHaveValue('I like building reliable systems.');
    await expect(page.locator('input[name="relocate"][value="yes"]')).toBeChecked();
    expect(await page.locator('#resume').evaluate((el: HTMLInputElement) => el.files?.[0]?.name)).toBe('asha-backend.pdf');

    // Needs the user's say-so: a rounded value (7.5 years into a whole-number field) and a legal declaration.
    await expect(page.locator('#exp')).toHaveValue('');
    await expect(page.locator('input[name="authorized"]:checked')).toHaveCount(0);

    // Consent is never ticked for the user.
    await expect(page.locator('#terms')).not.toBeChecked();
    await expect(page.locator('#terms')).toHaveAttribute('data-jaa-status', 'error');
    await expect(page.locator('#fn')).toHaveAttribute('data-jaa-status', 'filled');
    await expect(page.locator('#ectc')).toHaveAttribute('data-jaa-status', 'review');

    // After the user ticks it, validation passes.
    await page.locator('#terms').check();
    await validateButton(panel).click();
    await expect(panel.getByText('No blocking problems found')).toBeVisible();

    expect(await page.evaluate(() => (window as unknown as { __submitted: boolean }).__submitted)).toBe(false);
  });

  test('does not overwrite what the user already typed', async ({ openApp }) => {
    const { page, panel } = await openApp(`${BASE}/standard.html`);
    await page.locator('#fn').fill('Typed');
    await scanButton(panel).click();
    await autofillButton(panel).click();
    await expect(page.locator('#ln')).toHaveValue('Verma');
    await expect(page.locator('#fn')).toHaveValue('Typed');
  });

  test('lets the user remap a field and clear highlights', async ({ openApp }) => {
    const { page, panel } = await openApp(`${BASE}/standard.html`);
    await scanButton(panel).click();
    await panel.getByRole('combobox', { name: 'Map Why do you want to join us?' }).selectOption({ label: 'City' });
    await autofillButton(panel).click();
    await expect(page.locator('#why')).toHaveValue('Pune');

    await panel.getByRole('button', { name: 'Clear highlights' }).click();
    await expect(page.locator('[data-jaa-status]')).toHaveCount(0);
  });

  test('fills confirm-level answers only after approval', async ({ openApp }) => {
    const { page, panel } = await openApp(`${BASE}/standard.html`);
    await scanButton(panel).click();
    await autofillButton(panel).click();
    await expect(panel.getByText(/problem\(s\) must be fixed/)).toBeVisible();
    await expect(page.locator('#exp')).toHaveValue('');
    await expect(page.locator('input[name="authorized"]:checked')).toHaveCount(0);

    await panel.getByTestId('row-authorized').getByLabel('Approve and fill').check();
    const experience = panel.getByTestId('row-experience');
    await expect(experience).toContainText('Rounded from 7.5');
    await experience.getByLabel('Approve and fill').check();
    await autofillButton(panel).click();
    await expect(page.locator('input[name="authorized"][value="yes"]')).toBeChecked();
    await expect(page.locator('#exp')).toHaveValue('8');
  });
});

test.describe('framework and widget compatibility', () => {
  test('fills a React form so its state updates', async ({ openApp }) => {
    const { page, panel } = await openApp(`${BASE}/react.html`);
    await scanButton(panel).click();
    await autofillButton(panel).click();
    await expect(panel.getByText('No blocking problems found')).toBeVisible();

    const state = JSON.parse((await page.locator('#state').textContent()) ?? '{}');
    expect(state).toMatchObject({ firstName: 'Asha', email: 'asha@example.com', country: 'in', relocate: 'yes' });
    expect(state.newsletter).toBe(false);
  });

  test('picks options in custom combobox widgets', async ({ openApp }) => {
    const { page, panel } = await openApp(`${BASE}/combobox.html`);
    await scanButton(panel).click();
    await autofillButton(panel).click();
    await expect(page.locator('#country')).toHaveValue('India');
    await expect(page.locator('#state')).toHaveText('Maharashtra');
  });

  test('fills a form inside an iframe', async ({ openApp }) => {
    const { page, panel } = await openApp(`${BASE}/frame.html`);
    await scanButton(panel).click();
    await expect(panel.getByText(/2 frames/)).toBeVisible();
    await autofillButton(panel).click();
    const form = page.frameLocator('iframe');
    await expect(form.locator('#fn')).toHaveValue('Asha');
    await expect(form.locator('#em')).toHaveValue('asha@example.com');
  });
});

test.describe('dynamic pages', () => {
  test('notices a modal opening, then fills fields revealed by earlier answers', async ({ openApp }) => {
    const { page, panel } = await openApp(`${BASE}/dynamic.html`);
    await scanButton(panel).click();
    await expect(panel.getByText('No fillable fields found')).toBeVisible();

    await page.getByRole('button', { name: 'Start application' }).click();
    await expect(panel.getByText('The page changed.')).toBeVisible();
    await panel.getByRole('button', { name: 'Rescan' }).last().click();
    await expect(panel.getByTestId('row-firstName')).toBeVisible();

    await autofillButton(panel).click();
    await expect(page.locator('#country')).toHaveValue('in');
    await expect(page.locator('#state')).toHaveValue('MH');
  });
});

test.describe('access', () => {
  test('explains when the page has not been granted', async ({ openApp }) => {
    const { panel } = await openApp(`${UNGRANTED_BASE}/standard.html`);
    await scanButton(panel).click();
    await expect(panel.getByRole('alert')).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Allow on all sites' })).toBeVisible();
  });
});
