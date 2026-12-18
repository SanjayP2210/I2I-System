import { expect, Page, test } from '@playwright/test';

/*
 * Phase 6 browser path (6f hardening): the accounts reports of Phase 4, the Order and Invoice Reports with their
 * Excel and PDF downloads, an invoice print, the manufacturing job cards and the year-end pre-close checks. It runs
 * after phase1, phase4 and phase5 on the same database (one worker, name order), so the books hold the sale to
 * Sample Textiles Pvt Ltd, the purchase and the payments those files made. Sample data only. Nothing here closes a
 * year: the close itself runs on its own database in apps/api/test/year-end.e2e-spec.ts (the "copy").
 */

async function signIn(page: Page, username: string, password: string, branch = 'WK') {
  await page.goto('/login');
  await page.evaluate(() => sessionStorage.clear());
  await page.goto('/login');
  await page.getByLabel('Company code').fill(process.env.UI_TENANT!);
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/context/);
  await page.getByLabel('Branch').selectOption(branch);
  await page.getByLabel('Financial year').selectOption('2627');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
}

const heading = (page: Page) => page.getByRole('heading', { level: 1 });

/** Picks the option of a select whose text contains `text` (options load from the API). */
async function pick(page: Page, selector: string, text: string) {
  const option = page.locator(`${selector} option`).filter({ hasText: text }).first();
  await expect(option).toBeAttached();
  await page.locator(selector).selectOption((await option.getAttribute('value'))!);
}

/** Clicks a button that downloads a file; returns the file name. */
async function download(page: Page, button: string) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: button, exact: true }).first().click()]);
  return file.suggestedFilename();
}

test('Phase 4 accounts reports: Profit and Loss, Balance Sheet and Day Book show the postings', async ({ page }) => {
  await signIn(page, 'admin', process.env.UI_ADMIN_PASSWORD!);
  await test.step('Profit and Loss', async () => {
    await page.goto('/accounts/profit-loss');
    await expect(heading(page)).toHaveText('Profit and Loss');
    await expect(page.getByText('₹').first()).toBeVisible();
  });
  await test.step('Balance Sheet', async () => {
    await page.goto('/accounts/balance-sheet');
    await expect(heading(page)).toHaveText('Balance Sheet');
    await expect(page.getByText('₹').first()).toBeVisible();
  });
  await test.step('Day Book lists the vouchers of the period', async () => {
    await page.goto('/accounts/day-book');
    await expect(heading(page)).toHaveText('Day Book');
    await expect(page.locator('tbody tr').first()).toBeVisible();
  });
});

test('Order Report and Invoice Report: the sale is in them; Excel and PDF download', async ({ page }) => {
  await signIn(page, 'admin', process.env.UI_ADMIN_PASSWORD!);
  await test.step('Order Report, exported to Excel', async () => {
    await page.goto('/reports/orders');
    await expect(heading(page)).toHaveText('Order Report');
    await expect(page.locator('tbody').getByText('Sample Textiles').first()).toBeVisible();
    expect(await download(page, 'Export')).toMatch(/\.xlsx$/);
  });
  await test.step('Invoice Report, as a PDF', async () => {
    await page.goto('/reports/invoices');
    await expect(heading(page)).toHaveText('Invoice Report');
    await expect(page.locator('tbody').getByText('Sample Textiles').first()).toBeVisible();
    expect(await download(page, 'PDF')).toMatch(/\.pdf$/);
  });
});

test('Print: an invoice downloads as a PDF', async ({ page }) => {
  await signIn(page, 'admin', process.env.UI_ADMIN_PASSWORD!);
  await page.goto('/dispatch/invoices');
  await page.locator('tbody tr').first().click();
  await expect(page).toHaveURL(/\/dispatch\/invoices\/[0-9a-f-]{36}$/);
  expect(await download(page, 'Print')).toMatch(/\.pdf$/);
});

test('Job cards and year-end: the job card list and form open; the year-end page runs its pre-close checks', async ({ page }) => {
  await signIn(page, 'admin', process.env.UI_ADMIN_PASSWORD!);
  await test.step('Manufacturing Job Cards', async () => {
    await page.goto('/production/job-cards');
    await expect(heading(page)).toHaveText('Manufacturing Job Cards');
    await page.goto('/production/job-cards/new');
    await expect(page.locator('#prodOrderId')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save draft' })).toBeVisible();
  });
  await test.step('Year-end Closing lists the years and their checks (nothing is closed here)', async () => {
    await page.goto('/accounts/year-end');
    await expect(heading(page)).toHaveText('Year-end Closing');
    await expect(page.getByRole('heading', { name: 'Financial years', exact: true })).toBeVisible();
    await expect(page.locator('tbody tr').first()).toBeVisible();
  });
});

/**
 * Pre-go-live step: issue to job card, in the Head Office branch. e2e/start-api.cjs seeds an authorised production
 * order for 3 Sample Pump Assemblies (nothing on a job card yet), its order BOM of 2 Sample Pump Shafts each and 10
 * shafts on opening stock in HO-STORE. The admin makes the job card for all 3 (6 shafts required) and the second user
 * authorises it; the admin issues the shafts from the job card's Issue button and the second user approves the issue,
 * which posts it: the job card shows 6 issued and nothing still to issue, and Stock in WIP lists the shafts.
 */
test('Issue to job card: job card from the seeded production order, issue from it, posted to WIP', async ({ page }) => {
  let cardUrl = '';
  let issueUrl = '';
  const shaftRow = () => page.getByRole('row').filter({ hasText: 'SMP-SHAFT' });

  await test.step('the admin makes the job card for the seeded production order and submits it', async () => {
    await signIn(page, 'admin', process.env.UI_ADMIN_PASSWORD!, 'HO');
    await page.goto('/production/job-cards/new');
    await pick(page, '#prodOrderId', '/HO/PROD/SAMPLE-1/');
    await expect(page.locator('#qty')).toHaveValue('3');
    await pick(page, '#godownId', 'HO-STORE');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page).toHaveURL(/\/production\/job-cards\/[0-9a-f-]{36}$/);
    cardUrl = new URL(page.url()).pathname;
    await expect(shaftRow()).toContainText('6');
    await page.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(page.getByText('Submitted', { exact: true }).first()).toBeVisible();
  });

  await test.step('the second user authorises the job card', async () => {
    await signIn(page, 'checker', process.env.UI_CHECKER_PASSWORD!, 'HO');
    await page.goto(cardUrl);
    await page.getByRole('button', { name: 'Approve' }).click();
    await expect(page.getByText('Authorised', { exact: true }).first()).toBeVisible();
  });

  await test.step('the admin issues the shafts from the job card and submits the issue', async () => {
    await signIn(page, 'admin', process.env.UI_ADMIN_PASSWORD!, 'HO');
    await page.goto(cardUrl);
    await page.getByRole('button', { name: 'Issue', exact: true }).click();
    await expect(page).toHaveURL(/\/stores\/issues\/new\?jobCardId=/);
    await expect(page.locator('#qty-0')).toHaveValue('6');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page).toHaveURL(/\/stores\/issues\/[0-9a-f-]{36}$/);
    issueUrl = new URL(page.url()).pathname;
    await page.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(page.getByText('Submitted', { exact: true }).first()).toBeVisible();
  });

  await test.step('the second user approves the issue: posted, the job card shows it issued, Stock in WIP lists it', async () => {
    await signIn(page, 'checker', process.env.UI_CHECKER_PASSWORD!, 'HO');
    await page.goto(issueUrl);
    await page.getByRole('button', { name: 'Approve' }).click();
    await expect(page.getByText('Posted', { exact: true }).first()).toBeVisible();
    await page.goto(cardUrl);
    // Material row: per unit 2, required 6, issued 6, returned 0, still to issue 0.
    await expect(shaftRow().getByRole('cell').nth(4)).toHaveText(/^6/);
    await expect(shaftRow().getByRole('cell').nth(6)).toHaveText(/^0/);
    await page.goto('/stores/wip');
    await expect(page.getByRole('row').filter({ hasText: 'SMP-SHAFT' }).first()).toBeVisible();
  });
});
