import { expect, Page, test } from '@playwright/test';

/*
 * Phase 5 browser path (14_BUILD_PLAN "Done when": after-sales and support modules work). Playwright runs one worker,
 * so the files run in name order on the same fresh database: this file builds on what phase1.spec.ts leaves behind in
 * branch WK, year 2627 (the pump with serial SMP-SN-0001 sold to Sample Textiles Pvt Ltd, in warranty), the vendor
 * Sample Castings Supplier and the expense ledger SMP-TRAVEL that e2e/start-api.cjs adds. Sample data only.
 */

/** Signs in (and out of any earlier session) and opens the Sample Works branch in 2026-27. */
async function signIn(page: Page, username: string, password: string) {
  await page.goto('/login');
  await page.evaluate(() => sessionStorage.clear());
  await page.goto('/login');
  await page.getByLabel('Company code').fill(process.env.UI_TENANT!);
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/context/);
  await page.getByLabel('Branch').selectOption('WK');
  await page.getByLabel('Financial year').selectOption('2627');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
}

/** Picks the option of a select whose text contains `text` (options load from the API). */
async function pick(page: Page, selector: string, text: string) {
  const option = page.locator(`${selector} option`).filter({ hasText: text }).first();
  await expect(option).toBeAttached();
  await page.locator(selector).selectOption((await option.getAttribute('value'))!);
}

/** Opens an invoice picker on an after-sales form and selects the first invoice whose goods list the serial number. */
async function pickInvoiceWith(page: Page, serial: string) {
  await expect(page.locator('#invoiceId option').filter({ hasText: 'Sample Textiles' }).first()).toBeAttached();
  const values = await page.locator('#invoiceId option').evaluateAll((os) => (os as HTMLOptionElement[]).map((o) => o.value).filter(Boolean));
  for (const v of values) {
    await page.locator('#invoiceId').selectOption(v);
    const listed = await page.getByRole('button', { name: new RegExp(serial) }).first().waitFor({ state: 'visible', timeout: 4000 }).then(() => true, () => false);
    if (listed) return;
  }
  throw new Error(`No invoice lists serial ${serial}`);
}

const today = () => new Date().toISOString().slice(0, 10);
const heading = (page: Page) => page.getByRole('heading', { level: 1 });

/**
 * Phase 5b step: the admin asks for a free replacement of the pump SMP-SN-0001 (in warranty): picks the invoice, adds the
 * serial number and submits; the second user approves, which makes the free-replacement order, linked from the request.
 */
test('Phase 5b: free replacement of a machine in warranty, approved into a free order', async ({ page }) => {
  let requestUrl = '';
  await test.step('the admin picks the invoice and the serial number, saves and submits', async () => {
    await signIn(page, 'admin', process.env.UI_ADMIN_PASSWORD!);
    await page.goto('/service/free-replacements/new');
    await expect(heading(page)).toHaveText('New free replacement request');
    await pickInvoiceWith(page, 'SMP-SN-0001');
    await page.getByRole('button', { name: /SMP-SN-0001/ }).first().click();
    await expect(page.getByText('In warranty', { exact: true }).first()).toBeVisible();
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page).toHaveURL(/\/service\/free-replacements\/[0-9a-f-]{36}$/);
    requestUrl = new URL(page.url()).pathname;
    await expect(heading(page)).toHaveText(/^Free replacement .+\/FR\/\d{5}\/2627$/);
    await page.getByRole('button', { name: 'Submit', exact: true }).click();
    await expect(page.getByText('Pending authorisation', { exact: true }).first()).toBeVisible();
  });

  await test.step('the second user approves it: authorised, with its free-replacement order', async () => {
    await signIn(page, 'checker', process.env.UI_CHECKER_PASSWORD!);
    await page.goto(requestUrl);
    await page.getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(page.getByText('Authorised', { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: /\/OP\/\d{5}\/2627$/ })).toBeVisible();
    await page.goto('/service/free-replacements');
    await expect(page.getByRole('row').filter({ hasText: 'Sample Textiles Pvt Ltd' }).getByText('Authorised', { exact: true })).toBeVisible();
  });
});

/** Phase 5c to 5e: the repair, sales return and challan return screens open, and the return form finds the machine on its invoice. */
test('Phase 5c to 5e: repair job cards, sales returns and challan returns', async ({ page }) => {
  await signIn(page, 'admin', process.env.UI_ADMIN_PASSWORD!);
  await test.step('Repair Job Cards and Challan Returns open', async () => {
    await page.goto('/service/repairs');
    await expect(heading(page)).toHaveText('Repair Job Cards');
    await expect(page.getByText('No repair job cards in this branch and year.')).toBeVisible();
    await page.goto('/dispatch/challan-returns');
    await expect(heading(page)).toHaveText('Challan Returns');
  });
  await test.step('a new sales return lists the invoice goods with their serial numbers and warranty', async () => {
    await page.goto('/service/returns');
    await expect(heading(page)).toHaveText('Sales Returns');
    await page.goto('/service/returns/new');
    await expect(heading(page)).toHaveText('New sales return');
    await pickInvoiceWith(page, 'SMP-SN-0001');
    await page.getByRole('button', { name: /SMP-SN-0001/ }).first().click();
    await expect(page.getByText('Goods coming back')).toBeVisible();
    await expect(page.getByText(/SMP-PUMP .*\(SMP-SN-0001\)/)).toBeVisible();
  });
});

/**
 * Phase 5f step: Sales records an inquiry of a prospect that is not in Party Master yet, with its next action. It is
 * saved as active with its INQ number, and offers to report a visit.
 */
test('Phase 5f: inquiry of a prospect with a next action', async ({ page }) => {
  await signIn(page, 'admin', process.env.UI_ADMIN_PASSWORD!);
  await page.goto('/sales/inquiries/new');
  await expect(heading(page)).toHaveText('New inquiry');
  await page.getByLabel('Not in Party Master yet').check();
  await page.locator('#prospectName').fill('Sample Prospect Mills');
  await page.locator('#contactPerson').fill('Sample Buyer Head');
  await page.locator('#nextAction').fill('Call back about the pump');
  await page.locator('#nextActionOn').fill(today());
  await page.getByRole('button', { name: 'Save inquiry' }).click();
  await expect(page).toHaveURL(/\/sales\/inquiries\/[0-9a-f-]{36}$/);
  await expect(heading(page)).toHaveText(/^Inquiry .+\/INQ\/\d{4}\/2627$/);
  await expect(page.getByText('Active', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Report a visit' })).toBeVisible();
  await page.goto('/sales/inquiries');
  await expect(page.getByRole('row').filter({ hasText: 'Sample Prospect Mills (prospect)' })).toHaveCount(1);
});

/** Phase 5g step: a message template is made and listed; the message log and bulk messages open. */
test('Phase 5g: message template, message log and bulk messages', async ({ page }) => {
  await signIn(page, 'admin', process.env.UI_ADMIN_PASSWORD!);
  await test.step('the admin makes an email template', async () => {
    await page.goto('/admin/communication/templates/new');
    await expect(heading(page)).toHaveText('New template');
    await page.locator('#code').fill('GREET');
    await page.locator('#name').fill('Sample greeting');
    await page.locator('#subject').fill('Hello {{party_name}}');
    await page.locator('#body').fill('Dear {{party_name}}, thank you for your business. {{company}}');
    await page.getByRole('button', { name: 'Save template' }).click();
    await expect(page).toHaveURL(/\/admin\/communication\/templates$/);
    await expect(page.getByRole('row').filter({ hasText: 'Sample greeting' })).toHaveCount(1);
  });
  await test.step('the message log and the bulk messages list open', async () => {
    await page.goto('/admin/communication');
    await expect(heading(page)).toHaveText('Communication');
    await expect(page.getByRole('button', { name: 'Send message' })).toBeVisible();
    await page.goto('/admin/communication/bulk');
    await expect(heading(page)).toHaveText('Bulk Messages');
    await expect(page.getByText('No bulk messages in this branch and year.')).toBeVisible();
  });
});

/**
 * Phase 5h step: the admin claims 750 of travel on a cash voucher (the vendor account Sample Castings Supplier stands
 * for the employee) and submits it; the second user, who may approve any claim of a claimant with no reporting head,
 * approves it. It is booked to SMP-TRAVEL and owed to the employee, for Accounts to pay.
 */
test('Phase 5h: staff expense claim approved and booked, owed to the employee', async ({ page }) => {
  let claimUrl = '';
  await test.step('the admin enters a cash voucher and submits it', async () => {
    await signIn(page, 'admin', process.env.UI_ADMIN_PASSWORD!);
    await page.goto('/expenses');
    await expect(heading(page)).toHaveText('Staff Expenses');
    await expect(page.getByRole('link', { name: /New cash voucher/ })).toBeVisible();
    await page.goto('/expenses/cash-vouchers/new');
    await expect(heading(page)).toHaveText('New cash voucher');
    await pick(page, '#payee', 'Sample Castings Supplier');
    await page.locator('#purpose').fill('Sample customer visit');
    await page.getByRole('button', { name: 'Add line' }).click();
    await page.locator('#desc-0').fill('Taxi to the customer');
    await pick(page, '#led-0', 'SMP-TRAVEL');
    await page.locator('#amt-0').fill('750');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page).toHaveURL(/\/expenses\/cash-vouchers\/[0-9a-f-]{36}$/);
    claimUrl = new URL(page.url()).pathname;
    await expect(heading(page)).toHaveText(/^Cash voucher .+\/EXP\/\d{5}\/2627$/);
    await page.getByRole('button', { name: 'Submit', exact: true }).click();
    await expect(page.getByText('With the reporting head', { exact: true }).first()).toBeVisible();
  });

  await test.step('the second user approves it: booked to the expense head and owed to the employee', async () => {
    await signIn(page, 'checker', process.env.UI_CHECKER_PASSWORD!);
    await page.goto(claimUrl);
    await page.getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(page.getByText('Approved', { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: 'SMP-TRAVEL' }).last()).toContainText('₹750.00');
    await expect(page.getByText(/Not paid.*₹750\.00/)).toBeVisible();
    await page.goto('/expenses');
    await expect(page.getByRole('row').filter({ hasText: 'Sample customer visit' }).getByText('Approved', { exact: true })).toBeVisible();
  });
});
