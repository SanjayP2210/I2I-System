import { expect, Page, test } from '@playwright/test';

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

/**
 * Phase 1 path (14_BUILD_PLAN "Done when", owner's close-out list): sign in, pick branch and year, create a party and
 * an item, set up a number series and an approval rule. Sample data only; the database is made fresh per run.
 */
test('Phase 1: sign in, choose branch and year, masters, number series, approval rule', async ({ page }) => {
  const stamp = Date.now().toString(36).toUpperCase();

  await test.step('sign in', async () => {
    await page.goto('/login');
    await page.getByLabel('Company code').fill(process.env.UI_TENANT!);
    await page.getByLabel('Username').fill('admin');
    await page.getByLabel('Password').fill(process.env.UI_ADMIN_PASSWORD!);
    await page.getByRole('button', { name: 'Sign in' }).click();
  });

  await test.step('choose branch and year', async () => {
    await expect(page).toHaveURL(/\/context/);
    await page.getByLabel('Branch').selectOption('WK');
    await page.getByLabel('Financial year').selectOption('2627');
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
    await expect(page.getByText('Sample Works', { exact: false }).first()).toBeVisible();
  });

  await test.step('sidebar is grouped by cluster', async () => {
    const nav = page.getByRole('navigation', { name: 'Main' });
    for (const group of ['Accounts', 'Masters', 'System']) await expect(nav.getByRole('button', { name: group })).toBeVisible();
  });

  await test.step('create a party', async () => {
    await page.goto('/masters/parties/new');
    await page.getByLabel('Code', { exact: true }).fill(`PW-P-${stamp}`);
    await page.getByLabel('Name', { exact: true }).fill('Sample Pumps Pvt Ltd');
    await page.getByLabel('Type').selectOption('VENDOR');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page).toHaveURL(/\/masters\/parties(\?|$)/);
    await page.getByLabel('Search').fill(`PW-P-${stamp}`);
    await expect(page.getByRole('cell', { name: 'Sample Pumps Pvt Ltd' })).toBeVisible();
  });

  await test.step('create an item', async () => {
    await page.goto('/masters/items/new');
    await page.getByLabel('Code', { exact: true }).fill(`PW-I-${stamp}`);
    await page.getByLabel('Name', { exact: true }).fill('Sample Impeller 120 mm');
    const nos = page.locator('#uomId option').filter({ hasText: 'NOS' }).first();
    await expect(nos).toBeAttached();
    await page.locator('#uomId').selectOption((await nos.getAttribute('value'))!);
    await page.getByLabel('Sales rate (₹)').fill('1450');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page).toHaveURL(/\/masters\/items(\?|$)/);
    await page.getByLabel('Search').fill(`PW-I-${stamp}`);
    await expect(page.getByRole('cell', { name: 'Sample Impeller 120 mm' })).toBeVisible();
  });

  await test.step('set up a number series', async () => {
    await page.goto('/admin/numbering');
    await page.getByRole('row').filter({ hasText: '/QT/' }).filter({ hasText: 'WK' }).first().click();
    await page.getByLabel('Pattern').fill('{T}/{B}/QT/{FY}/{N}');
    await page.getByLabel('Padding').fill('4');
    await expect(page.locator('#preview')).toHaveText(new RegExp(`${process.env.UI_TENANT}/WK/QT/2627/0001`));
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page).toHaveURL(/\/admin\/numbering(\?|$)/);
    await expect(page.getByRole('row').filter({ hasText: `${process.env.UI_TENANT}/WK/QT/2627/0001` }).filter({ hasText: '{T}/{B}/QT/{FY}/{N:4}' })).toBeVisible();
  });

  await test.step('set up an approval rule', async () => {
    await page.goto('/admin/approvals/new');
    await page.getByLabel('Document').selectOption('mst.party');
    await page.getByLabel('Step').fill('1');
    await page.getByLabel('From amount').fill('0');
    await page.locator('#roleId').selectOption({ label: 'Admin' });
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page).toHaveURL(/\/admin\/approvals(\?|$)/);
    await expect(page.getByRole('cell', { name: 'Admin' }).first()).toBeVisible();
  });
});

/**
 * Phase 2a step: a quotation from entry to proforma, with maker-checker. Admin enters and submits it; a second user
 * approves it from My work; admin records the customer's acceptance and raises the proforma.
 */
test('Phase 2a: quotation submitted, approved from My work, accepted, proforma raised', async ({ page }) => {
  let number = '';
  await test.step('admin enters and submits a quotation', async () => {
    await signIn(page, 'admin', process.env.UI_ADMIN_PASSWORD!);
    await page.goto('/sales/quotations/new');
    await pick(page, '#partyId', 'Sample Textiles');
    await pick(page, '#item-0', 'SMP-PUMP');
    await page.locator('#qty-0').fill('2');
    await page.locator('#disc-0').fill('5');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page).toHaveURL(/\/sales\/quotations\/[0-9a-f-]{36}$/);
    const heading = await page.getByRole('heading', { level: 1 }).innerText();
    number = heading.replace(/^Quotation /, '').trim();
    expect(number).toMatch(new RegExp(`^${process.env.UI_TENANT}/.*QT.*2627`)); // pattern from the Number Series step
    await page.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(page.getByText('Submitted', { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Approve' })).toHaveCount(1); // shown, but the server refuses the maker
  });

  await test.step('a second user approves it from My work', async () => {
    await signIn(page, 'checker', process.env.UI_CHECKER_PASSWORD!);
    await page.goto('/my-work');
    await page.getByRole('link', { name: number }).click();
    await page.getByRole('button', { name: 'Approve' }).click();
    await expect(page.getByText('Authorised', { exact: true }).first()).toBeVisible();
  });

  await test.step('admin records the acceptance and raises the proforma', async () => {
    await signIn(page, 'admin', process.env.UI_ADMIN_PASSWORD!);
    await page.goto('/sales/quotations');
    await page.getByRole('cell', { name: number }).click();
    await page.getByRole('button', { name: 'Customer accepted' }).click();
    await page.getByRole('button', { name: 'Create proforma' }).click();
    await expect(page).toHaveURL(/\/sales\/proformas\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(new RegExp(`Proforma ${process.env.UI_TENANT}/WK/PRO/\\d{4}/2627`));
    await expect(page.getByLabel('Party (approved customers)').first()).toBeDisabled();
  });
});

/**
 * Phase 2b step: the quotation accepted above became a draft order (quotation.accepted hand-off). Admin enters the
 * customer PO and delivery date and books it; a second user approves it from My work and, as order control, clears
 * it (gate 1); only then does it move to planning.
 */
test('Phase 2b: draft order from the quotation booked, approved, cleared, moved to planning', async ({ page }) => {
  let number = '';
  await test.step('admin completes and books the draft order', async () => {
    await signIn(page, 'admin', process.env.UI_ADMIN_PASSWORD!);
    await page.goto('/orders?draft=true');
    await page.getByRole('cell', { name: 'Sample Textiles Pvt Ltd' }).first().click();
    await expect(page).toHaveURL(/\/orders\/[0-9a-f-]{36}$/);
    number = (await page.getByRole('heading', { level: 1 }).innerText()).replace(/^Order /, '').trim();
    expect(number).toMatch(new RegExp(`^${process.env.UI_TENANT}/WK/OP/\\d{5}/2627$`));
    await page.locator('#poNo').fill('PO-UI-001');
    await page.locator('#poDate').fill('2026-07-01');
    await page.locator('#deliveryDate').fill('2027-01-31');
    await Promise.all([page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().includes('/orders/') && r.ok()), page.getByRole('button', { name: 'Save changes' }).click()]);
    await page.waitForLoadState('networkidle'); // the page holds the saved version before booking
    const [booked] = await Promise.all([page.waitForResponse((r) => r.url().endsWith('/book')), page.getByRole('button', { name: 'Book order' }).click()]);
    expect(booked.status(), await booked.text()).toBe(200);
    await expect(page.getByText('Booked', { exact: true }).first()).toBeVisible();
  });

  await test.step('a second user approves it from My work and clears it', async () => {
    await signIn(page, 'checker', process.env.UI_CHECKER_PASSWORD!);
    await page.goto('/my-work');
    await page.getByRole('link', { name: number }).click();
    await page.getByRole('button', { name: 'Approve' }).click();
    await expect(page.getByText('Authorised', { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Move to planning' })).toHaveCount(0); // gate 1: not cleared yet
    await page.goto('/orders/clearance');
    await page.getByRole('cell', { name: number }).click();
    await page.getByLabel(/Payment terms confirmed/).check();
    await page.getByRole('button', { name: 'Clear order' }).click();
    await expect(page.getByText('Cleared by')).toBeVisible();
    await page.getByRole('button', { name: 'Move to planning' }).click();
    await expect(page.getByText(/^Moved /)).toBeVisible();
  });
});

/**
 * Phase 2c step: Design (here the admin) creates a part code from the company rule and the pump's master BOM; a second
 * user approves it from My work. The order from Phase 2b was authorised before the BOM existed, so it shows red; the
 * order BOM is copied from the master, a production order is raised (PROD with the branch code), approved by the
 * second user, and its progress completes it while the order moves to Part Execute.
 */
test('Phase 2c: part code, master BOM approved, order BOM copied, production order approved and completed', async ({ page }) => {
  let order = '';
  let prod = '';
  await test.step('admin creates a part code and the master BOM', async () => {
    await signIn(page, 'admin', process.env.UI_ADMIN_PASSWORD!);
    await page.goto('/masters/items/new');
    await page.locator('#itemGroup').fill('03');
    await page.locator('#itemType').fill('TP');
    await page.locator('#name').fill('Sample Impeller');
    await page.locator('#source').selectOption('MFG_INHOUSE');
    await pick(page, '#uomId', 'NOS');
    await Promise.all([page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/masters/items') && r.status() === 201), page.getByRole('button', { name: 'Save' }).click()]);
    await page.goto('/production/boms/new');
    await pick(page, '#itemId', 'SMP-PUMP');
    await pick(page, '#line-item-0', 'Sample Impeller');
    await page.getByLabel('Quantity, line 1').fill('1');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page).toHaveURL(/\/production\/boms\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('BOM SMP-PUMP R0');
    await page.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(page.getByText('Submitted', { exact: true }).first()).toBeVisible();
  });

  await test.step('a second user approves the BOM from My work', async () => {
    await signIn(page, 'checker', process.env.UI_CHECKER_PASSWORD!);
    await page.goto('/my-work');
    await page.getByRole('link', { name: 'SMP-PUMP R0' }).click();
    await page.getByRole('button', { name: 'Approve' }).click();
    await expect(page.getByText('Authorised', { exact: true }).first()).toBeVisible();
  });

  await test.step('admin copies the order BOM and raises the production order', async () => {
    await signIn(page, 'admin', process.env.UI_ADMIN_PASSWORD!);
    await page.goto('/production/order-boms?missing=true');
    const row = page.getByRole('row').filter({ hasText: 'Sample Textiles' }).first();
    await expect(row.getByText('No BOM')).toBeVisible(); // red: authorised before the BOM existed
    order = (await row.getByRole('cell').first().innerText()).trim();
    await row.click();
    await page.getByRole('button', { name: 'Copy from master BOMs' }).click();
    await expect(page.getByText('BOM ready').first()).toBeVisible();
    await page.goto('/production/orders/new');
    await pick(page, '#orderId', order);
    await pick(page, '#itemId', 'SMP-PUMP');
    await page.locator('#qty').fill('2');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page).toHaveURL(/\/production\/orders\/[0-9a-f-]{36}$/);
    prod = (await page.getByRole('heading', { level: 1 }).innerText()).replace(/^Production order /, '').trim();
    expect(prod).toMatch(new RegExp(`^${process.env.UI_TENANT}/WK/PROD/\\d{5}/2627$`));
    await page.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(page.getByText('Submitted', { exact: true }).first()).toBeVisible();
  });

  await test.step('a second user approves it; progress moves the order to Part Execute and completes it', async () => {
    await signIn(page, 'checker', process.env.UI_CHECKER_PASSWORD!);
    await page.goto('/my-work');
    await page.getByRole('link', { name: prod }).click();
    await page.getByRole('button', { name: 'Approve' }).click();
    await expect(page.getByText('Authorised', { exact: true }).first()).toBeVisible();
    await page.locator('#pqty').fill('2');
    await page.getByRole('button', { name: 'Record progress' }).click();
    await expect(page.getByText('Completed', { exact: true }).first()).toBeVisible();
    await page.getByRole('link', { name: order }).click();
    await expect(page.getByText('Part Execute', { exact: true }).first()).toBeVisible();
  });
});

/**
 * Phase 3a step: dispatch now takes goods from the stock ledger, so the pumps need stock first. The admin enters the
 * opening stock of the Sample Main Store (5 pumps, rate left blank: the purchase rate), saves and submits it; the
 * second user approves it, which numbers it from the OS series and posts it. The Stock Statement shows the 5 pumps
 * as usable fresh stock with their value, and filters to usable stock.
 */
test('Phase 3a: opening stock posted, shown in the stock statement', async ({ page }) => {
  let entryUrl = '';
  await test.step('the admin enters and submits the opening stock', async () => {
    await signIn(page, 'admin', process.env.UI_ADMIN_PASSWORD!);
    await page.goto('/stores/opening-stock');
    await page.getByRole('button', { name: 'New' }).click();
    await expect(page).toHaveURL(/\/stores\/opening-stock\/new$/);
    await page.getByLabel('Date', { exact: true }).fill('2026-04-01');
    await pick(page, '#item-0', 'SMP-PUMP');
    await pick(page, '#godown-0', 'MAIN');
    await page.locator('#qty-0').fill('5');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page).toHaveURL(/\/stores\/opening-stock\/[0-9a-f-]{36}$/);
    entryUrl = new URL(page.url()).pathname;
    await page.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(page.getByText('Submitted', { exact: true })).toBeVisible();
  });

  await test.step('the second user approves it: numbered and posted', async () => {
    await signIn(page, 'checker', process.env.UI_CHECKER_PASSWORD!);
    await page.goto(entryUrl);
    await page.getByRole('button', { name: 'Approve and post' }).click();
    await expect(page.getByText('Posted', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Opening stock .+\/WK\/OS\/00001\/2627$/);
  });

  await test.step('the Stock Statement shows the pumps as usable stock with their value', async () => {
    await page.goto('/stores/stock-statement');
    const row = page.getByRole('row').filter({ hasText: 'SMP-PUMP' });
    await expect(row).toHaveCount(1);
    await expect(row.getByText('Fresh')).toBeVisible();
    await expect(row.getByRole('cell', { name: /^5/ })).toBeVisible();
    await expect(page.getByLabel('Totals')).toContainText('Usable 5');
    await page.getByLabel('Usable').selectOption('true');
    await expect(page).toHaveURL(/usableOnly=true/);
    await expect(page.getByRole('row').filter({ hasText: 'SMP-PUMP' })).toHaveCount(1);
  });
});

/**
 * Phase 2d-1 step: the order from Phase 2c waits at Invoice Clearance (gate 2) because the advance is not marked as
 * received. A second administrator overrides the stop with a reason, which shows in the Audit page's override list;
 * accounts (here the admin) marks the payment received. The admin raises the invoice from the released order and
 * submits it for one of the two pumps; the second user approves it, which numbers it from the GSTIN's INV series and
 * moves the order to Part Execute (slice 2d-2 dispatches the other pump on a challan).
 */
test('Phase 2d-1: invoice clearance override, payment marker, invoice issued', async ({ page }) => {
  let order = '';
  let invoiceUrl = '';
  await test.step('the order is stopped at Invoice Clearance', async () => {
    await signIn(page, 'admin', process.env.UI_ADMIN_PASSWORD!);
    await page.goto('/orders/invoice-clearance');
    const row = page.getByRole('row').filter({ hasText: 'Sample Textiles' }).first();
    await expect(row.getByText('the payment is not received', { exact: false })).toBeVisible();
    order = (await row.getByRole('cell').first().innerText()).trim();
  });

  await test.step('a second user overrides the stop with a reason; the Audit page lists it', async () => {
    await signIn(page, 'checker', process.env.UI_CHECKER_PASSWORD!);
    await page.goto('/orders/invoice-clearance');
    await page.getByRole('row').filter({ hasText: order }).first().click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Invoice clearance ${order}`);
    await page.getByRole('button', { name: 'Override', exact: true }).click();
    await page.getByLabel('Reason to override (kept in the override log)').fill('Sample: owner approved despatch against a cheque');
    await page.getByRole('button', { name: 'Override and release' }).click();
    await expect(page.getByText('Released by override').first()).toBeVisible();
    await page.goto('/admin/audit?view=overrides');
    const logged = page.getByRole('row').filter({ hasText: order });
    await expect(logged.getByText('Sample: owner approved despatch against a cheque')).toBeVisible();
  });

  await test.step('the payment is marked as received', async () => {
    await signIn(page, 'admin', process.env.UI_ADMIN_PASSWORD!);
    await page.goto('/orders/invoice-clearance?status=RELEASED');
    await page.getByRole('row').filter({ hasText: order }).first().click();
    await page.getByLabel('Mark payment').selectOption('RECEIVED');
    await page.getByLabel('Remarks (receipt or cheque reference)').fill('Sample cheque 000123');
    await Promise.all([page.waitForResponse((r) => r.url().endsWith('/payment-status') && r.ok()), page.getByRole('button', { name: 'Save payment status' }).click()]);
    await expect(page.getByText('Sample cheque 000123').first()).toBeVisible();
  });

  await test.step('admin raises the invoice from the released order and submits it', async () => {
    await page.goto('/dispatch/invoices/new');
    await pick(page, '#orderId', order);
    await expect(page.getByLabel('Quantity for line 1')).not.toHaveValue('');
    await expect(page.locator('#invoiceType')).toHaveValue('GST_TAX');
    await page.getByLabel('Quantity for line 1').fill('1');
    await page.locator('#transporterName').fill('Sample Roadways');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page).toHaveURL(/\/dispatch\/invoices\/[0-9a-f-]{36}$/);
    invoiceUrl = new URL(page.url()).pathname;
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Invoice (not issued yet)');
    await page.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(page.getByText('Submitted', { exact: true }).first()).toBeVisible();
  });

  await test.step('a second user approves it: numbered from the INV series, the order part executed', async () => {
    await signIn(page, 'checker', process.env.UI_CHECKER_PASSWORD!);
    await page.goto(invoiceUrl);
    await page.getByRole('button', { name: 'Approve and issue' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Invoice INV\/2627\/\d{4}$/);
    await expect(page.getByText('Issued', { exact: true }).first()).toBeVisible();
    await page.getByRole('link', { name: order }).first().click();
    await expect(page.getByText('Part Execute', { exact: true }).first()).toBeVisible();
  });
});

/**
 * Phase 2d-2 step: the company turns on the test GSP and "challan before invoice", and saves its GSP password (shown
 * only as saved). The admin makes the challan for the rest of the order in one click and records the pump's serial
 * number; the second user approves it (DC number) and makes its invoice in one click; the admin approves the invoice,
 * whose IRN and e-way bill come back from the background job. The serial register shows the serial on both documents.
 * Close-out: the order, now fully invoiced, is Executed; Ctrl+K jumps to the invoice by number and the Search page
 * finds every document of the order's party, from the quotation to the invoice (14 Phase 2 "done when").
 */
test('Phase 2d-2: challan, serial number and e-invoice', async ({ page }) => {
  let challanUrl = '';
  let invoiceUrl = '';
  let invoiceNo = '';
  await test.step('Settings: challan before invoice, the test GSP on, credentials saved encrypted', async () => {
    await signIn(page, 'admin', process.env.UI_ADMIN_PASSWORD!);
    await page.goto('/admin/settings');
    await page.getByLabel('Delivery challan required before invoice').check();
    await page.getByLabel('GSP provider').selectOption('FAKE');
    await page.getByLabel('GSP username').fill('sample-gsp-user');
    await page.getByLabel('Generate e-invoices through the GSP').check();
    await page.getByRole('button', { name: 'Save settings' }).click();
    await expect(page.getByText('Settings saved.')).toBeVisible();
    await page.getByLabel('GSP password').fill('Sample-Gsp-Pass-1');
    await page.getByRole('button', { name: 'Save credentials' }).click();
    await expect(page.getByText('GSP credentials saved.')).toBeVisible();
    await expect(page.getByLabel('GSP password')).toHaveValue('');
    await expect(page.getByText('Saved (hidden)').first()).toBeVisible();
  });

  await test.step('one click from the released order to a challan; the serial number is recorded; submitted', async () => {
    await page.goto('/dispatch/challans');
    await page.getByRole('button', { name: /^Make challan for / }).first().click();
    await expect(page).toHaveURL(/\/dispatch\/challans\/[0-9a-f-]{36}$/);
    challanUrl = new URL(page.url()).pathname;
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Challan (not issued yet)');
    await page.getByLabel('Serial numbers for line 1').fill('smp-sn-0001');
    await Promise.all([page.waitForResponse((r) => r.url().endsWith('/serials') && r.ok()), page.getByRole('button', { name: 'Save serial numbers' }).click()]);
    await expect(page.getByRole('cell', { name: 'SMP-SN-0001', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(page.getByText('Submitted', { exact: true }).first()).toBeVisible();
  });

  await test.step('the second user approves the challan (DC number) and makes its invoice in one click', async () => {
    await signIn(page, 'checker', process.env.UI_CHECKER_PASSWORD!);
    await page.goto(challanUrl);
    await page.getByRole('button', { name: 'Approve and issue' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Challan ${process.env.UI_TENANT}/DC/00001/2627`);
    await page.getByRole('button', { name: 'Make invoice' }).click();
    await expect(page).toHaveURL(/\/dispatch\/invoices\/[0-9a-f-]{36}$/);
    invoiceUrl = new URL(page.url()).pathname;
    await expect(page.getByLabel('Serial numbers for line 1')).toHaveValue('SMP-SN-0001');
    await page.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(page.getByText('Submitted', { exact: true }).first()).toBeVisible();
  });

  await test.step('the admin approves the invoice; the IRN and e-way bill come back in the background', async () => {
    await signIn(page, 'admin', process.env.UI_ADMIN_PASSWORD!);
    await page.goto(invoiceUrl);
    await page.getByRole('button', { name: 'Approve and issue' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Invoice INV\/2627\/\d{4}$/);
    await expect(page.getByText('IRN generated').first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('irn')).toHaveText(/^[0-9a-f]{64}$/);
    invoiceNo = (await page.getByRole('heading', { level: 1 }).innerText()).replace('Invoice ', '');
    await page.goto('/dispatch/serials?q=SMP-SN');
    const row = page.getByRole('row').filter({ hasText: 'SMP-SN-0001' });
    await expect(row.getByText(invoiceNo)).toBeVisible();
    await expect(row.getByText(`${process.env.UI_TENANT}/DC/00001/2627`)).toBeVisible();
  });

  await test.step('the whole order is invoiced (Executed); Ctrl+K and the Search page find its documents', async () => {
    await page.goto('/');
    // The shortcut listens once the app has rendered: wait for the home page before pressing it.
    await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('textbox', { name: 'Go to page or record' })).toBeVisible();
    await page.getByRole('textbox', { name: 'Go to page or record' }).fill(invoiceNo);
    await page.getByRole('option').filter({ hasText: 'Invoices' }).filter({ hasText: invoiceNo }).click();
    await expect(page).toHaveURL(new RegExp(`${invoiceUrl}$`));
    await expect(page.getByText('IRN generated').first()).toBeVisible();
    await page.goto('/search?q=Sample%20Textiles');
    for (const label of ['Quotations', 'Proforma invoices', 'Orders', 'Production orders', 'Dispatch challans', 'Invoices', 'Parties']) {
      await expect(page.getByRole('heading', { level: 2, name: new RegExp(`^${label} \\(`) })).toBeVisible();
    }
    const order = page.getByRole('row').filter({ hasText: `${process.env.UI_TENANT}/WK/OP/` }).first();
    await expect(order.getByText('Executed', { exact: true })).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: invoiceNo }).getByText('Authorised', { exact: true })).toBeVisible();
  });
});

/**
 * Phase 3a-2 step, after the dispatches above took two pumps out of the Sample Main Store (each line from the
 * branch's main godown, MAIN). The admin raises a stock journal adding 2 pumps found in a count, with the reason, and
 * submits it; the second user approves it, which numbers it from the AD series and posts it. From the Stock
 * Statement the pump row opens its Item Ledger: opening stock, the invoice and challan going out of MAIN, the journal
 * coming in, and the closing balance of 5.
 */
test('Phase 3a-2: stock journal posted, item ledger from the stock statement', async ({ page }) => {
  let journalUrl = '';
  await test.step('the admin enters and submits a stock journal with a reason', async () => {
    await signIn(page, 'admin', process.env.UI_ADMIN_PASSWORD!);
    await page.goto('/stores/stock-journal');
    await page.getByRole('button', { name: 'New' }).click();
    await expect(page).toHaveURL(/\/stores\/stock-journal\/new$/);
    await page.locator('#adjustReason').fill('Physical count difference');
    await pick(page, '#item-0', 'SMP-PUMP');
    await pick(page, '#godown-0', 'MAIN');
    await page.locator('#dir-0').selectOption('1');
    await page.locator('#qty-0').fill('2');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page).toHaveURL(/\/stores\/stock-journal\/[0-9a-f-]{36}$/);
    journalUrl = new URL(page.url()).pathname;
    await page.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(page.getByText('Submitted', { exact: true })).toBeVisible();
  });

  await test.step('the second user approves it: numbered from the AD series and posted', async () => {
    await signIn(page, 'checker', process.env.UI_CHECKER_PASSWORD!);
    await page.goto(journalUrl);
    await page.getByRole('button', { name: 'Approve and post' }).click();
    await expect(page.getByText('Posted', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Stock journal .+\/WK\/AD\/00001\/2627$/);
    await expect(page.getByText('Increase', { exact: true })).toBeVisible();
  });

  await test.step('the Stock Statement opens the pump\'s Item Ledger with every movement and the balance', async () => {
    await page.goto('/stores/stock-statement');
    await page.getByRole('row').filter({ hasText: 'SMP-PUMP' }).click();
    await expect(page).toHaveURL(/\/stores\/item-ledger\?itemId=[0-9a-f-]{36}/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Item Ledger: SMP-PUMP');
    for (const code of ['OS', 'DC', 'AD']) {
      await expect(page.getByRole('row').filter({ has: page.getByRole('cell', { name: code, exact: true }) }).first()).toBeVisible();
    }
    const outRows = page.getByRole('row').filter({ has: page.getByRole('cell', { name: 'DC', exact: true }) });
    await expect(outRows.first().getByRole('cell', { name: 'MAIN', exact: true })).toBeVisible();
    await expect(page.getByLabel('Totals')).toContainText('Closing 5');
  });
});

/**
 * Phase 3b step: Purchase (here the admin) keeps a minimum stock level for the impeller made in 2c, of which there is
 * none in stock, so it joins the Material Shortage List as a minimum-stock line. Ticking it and pressing Raise indent
 * makes a draft indent numbered from the IND series of the branch; the admin submits it and the second user approves
 * it (maker-checker). The line then leaves the shortage list: the quantity is on an open indent.
 */
test('Phase 3b: minimum stock level, shortage list to indent, approved', async ({ page }) => {
  let indentUrl = '';
  await test.step('the admin sets a minimum stock level for the impeller', async () => {
    await signIn(page, 'admin', process.env.UI_ADMIN_PASSWORD!);
    await page.goto('/purchase/stock-levels');
    await pick(page, '#itemId', 'Sample Impeller');
    await pick(page, '#godownId', 'MAIN');
    await page.locator('#minQty').fill('4');
    await page.locator('#maxQty').fill('10');
    await Promise.all([
      page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/purchase/stock-levels') && r.status() === 201),
      page.getByRole('button', { name: 'Add level' }).click(),
    ]);
    await expect(page.getByRole('row').filter({ hasText: 'Sample Impeller' })).toHaveCount(1);
  });

  await test.step('the shortage list shows it below its minimum; Raise indent makes a numbered draft indent', async () => {
    await page.goto('/purchase/shortage');
    await page.getByLabel('Need').selectOption('MIN_STOCK');
    await expect(page).toHaveURL(/source=MIN_STOCK/);
    const row = page.getByRole('row').filter({ hasText: 'Sample Impeller' });
    await expect(row).toHaveCount(1);
    await expect(row.getByText('Short', { exact: true })).toBeVisible();
    await expect(row.getByText('Minimum stock')).toBeVisible();
    await row.getByRole('checkbox').check();
    await page.getByRole('button', { name: /^Raise indent/ }).click();
    const link = page.getByRole('link', { name: new RegExp(`^${process.env.UI_TENANT}/WK/IND/\\d{5}/2627$`) });
    await expect(link).toBeVisible();
    await link.click();
    await expect(page).toHaveURL(/\/purchase\/indents\/[0-9a-f-]{36}$/);
    indentUrl = new URL(page.url()).pathname;
    await expect(page.getByText('Minimum stock', { exact: true }).first()).toBeVisible();
    await page.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(page.getByText('Submitted', { exact: true }).first()).toBeVisible();
  });

  await test.step('the second user approves it; the line leaves the shortage list', async () => {
    await signIn(page, 'checker', process.env.UI_CHECKER_PASSWORD!);
    await page.goto(indentUrl);
    await page.getByRole('button', { name: 'Approve' }).click();
    await expect(page.getByText('Authorised', { exact: true }).first()).toBeVisible();
    await page.goto('/purchase/shortage?source=MIN_STOCK');
    await expect(page.getByText('Nothing is short for these filters.')).toBeVisible();
  });
});

/** Picks the option of a select whose text matches `re` (when a plain text would also match another option). */
async function pickMatch(page: Page, selector: string, re: RegExp) {
  const option = page.locator(`${selector} option`).filter({ hasText: re }).first();
  await expect(option).toBeAttached();
  await page.locator(selector).selectOption((await option.getAttribute('value'))!);
}

/**
 * Phase 3c step: indent to purchase order. The admin gives the impeller its HSN code (GST on the PO comes from it) and
 * a vendor price for the sample supplier; the second user approves the price (maker-checker). Pending indents then
 * suggests that supplier for the impeller indented in 3b; the admin orders part of it (4 of 10) as a draft PO numbered
 * from the branch's PO series, and submits it; the second user approves it. The rest stays pending, and the Purchase
 * Lines View shows the 4 as still to receive.
 */
test('Phase 3c: vendor price, pending indents to purchase order, approved', async ({ page }) => {
  let priceUrl = '';
  let poUrl = '';
  await test.step('the admin gives the impeller its HSN code and a vendor price', async () => {
    await signIn(page, 'admin', process.env.UI_ADMIN_PASSWORD!);
    await page.goto('/masters/items');
    await page.getByRole('cell', { name: /Sample Impeller$/ }).first().click();
    await pick(page, '#hsnId', '84137010');
    await Promise.all([
      page.waitForResponse((r) => r.request().method() === 'PUT' && /\/masters\/items\/[0-9a-f-]{36}$/.test(r.url()) && r.status() === 200),
      page.getByRole('button', { name: 'Save' }).click(),
    ]);
    await page.goto('/masters/vendor-prices/new');
    await pick(page, '#vendorId', 'Sample Castings Supplier');
    await pickMatch(page, '#itemId', /· Sample Impeller$/);
    await page.locator('#rate').fill('850');
    await page.getByRole('button', { name: 'Save and submit for approval' }).click();
    await expect(page).toHaveURL(/\/masters\/vendor-prices\/[0-9a-f-]{36}$/);
    priceUrl = new URL(page.url()).pathname;
    await expect(page.getByText('Waiting for approval', { exact: true }).first()).toBeVisible();
  });

  await test.step('the second user approves the price', async () => {
    await signIn(page, 'checker', process.env.UI_CHECKER_PASSWORD!);
    await page.goto(priceUrl);
    await page.getByRole('button', { name: 'Approve' }).click();
    await expect(page).toHaveURL(/\/masters\/vendor-prices$/);
    await expect(page.getByRole('row').filter({ hasText: 'Sample Castings Supplier' }).getByText('Approved', { exact: true })).toBeVisible();
  });

  await test.step('Pending indents suggests the supplier; part of the line becomes a numbered draft PO, submitted', async () => {
    await signIn(page, 'admin', process.env.UI_ADMIN_PASSWORD!);
    await page.goto('/purchase/orders/from-indents');
    const row = page.getByRole('row').filter({ hasText: /Sample Impeller/ });
    await expect(row).toHaveCount(1);
    await expect(row.getByText('Sample Castings Supplier')).toBeVisible();
    await row.getByRole('checkbox').check();
    await row.getByRole('spinbutton').fill('4');
    await page.getByRole('button', { name: /^Make draft POs/ }).click();
    const link = page.getByRole('link', { name: new RegExp(`^${process.env.UI_TENANT}/WK/G/POI/2627/\\d{4}$`) });
    await expect(link).toBeVisible();
    await link.click();
    await expect(page).toHaveURL(/\/purchase\/orders\/[0-9a-f-]{36}$/);
    poUrl = new URL(page.url()).pathname;
    await expect(page.getByText('Draft', { exact: true }).first()).toBeVisible();
    await page.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(page.getByText('Pending authorisation', { exact: true }).first()).toBeVisible();
    await expect(page.getByLabel('PO totals')).toContainText('4,012'); // 4 x 850 + 18 % GST
  });

  await test.step('the second user approves the PO; the rest of the indent stays pending; the line waits to be received', async () => {
    await signIn(page, 'checker', process.env.UI_CHECKER_PASSWORD!);
    await page.goto('/purchase/orders/pending');
    await expect(page).toHaveURL(/status=SB/);
    await page.goto(poUrl);
    await page.getByRole('button', { name: 'Approve' }).click();
    await expect(page.getByText('Authorised', { exact: true }).first()).toBeVisible();
    await page.goto('/purchase/orders/from-indents');
    await expect(page.getByRole('row').filter({ hasText: /Sample Impeller/ })).toContainText('6 NOS');
    await page.goto('/purchase/po-lines?pendingOnly=true');
    const line = page.getByRole('row').filter({ hasText: /Sample Impeller/ });
    await expect(line).toHaveCount(1);
    await expect(line.getByText('Authorised', { exact: true })).toBeVisible();
  });
});

/**
 * Phase 3d step: PO to GRN. The admin raises a goods receipt note for the sample supplier, pulls the impeller line of
 * the PO approved in 3c in through Pending PO items (4 still to receive), receives it into MAIN and submits it; the
 * second user approves it. The goods are on QC hold, the PO is fully received and closed, and the GRN waits for QC in
 * the GRN and Pending Views.
 */
test('Phase 3d: PO to GRN, received on QC hold, PO closed', async ({ page }) => {
  let grnUrl = '';
  await test.step('the admin raises a GRN from Pending PO items and submits it', async () => {
    await signIn(page, 'admin', process.env.UI_ADMIN_PASSWORD!);
    await page.goto('/stores/grn/new');
    await pick(page, '#vendorId', 'Sample Castings Supplier');
    await pick(page, '#godownId', 'MAIN');
    await page.locator('#refNo').fill('SAMPLE-INV-1');
    await page.getByRole('button', { name: 'Pending PO items' }).click();
    const row = page.getByRole('row').filter({ hasText: /Sample Impeller/ });
    await expect(row).toContainText('4');
    await row.getByRole('button', { name: 'Add' }).click();
    await expect(page.locator('#recv-0')).toHaveValue('4');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page).toHaveURL(/\/stores\/grn\/[0-9a-f-]{36}$/);
    grnUrl = new URL(page.url()).pathname;
    await expect(page.getByRole('heading', { name: new RegExp(`GRN ${process.env.UI_TENANT}/WK/GR/2627/\\d{5}`) })).toBeVisible();
    await page.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(page.getByText('Pending authorisation', { exact: true }).first()).toBeVisible();
  });

  await test.step('the second user approves it: on QC hold, the PO closes, the GRN waits for QC', async () => {
    await signIn(page, 'checker', process.env.UI_CHECKER_PASSWORD!);
    await page.goto(grnUrl);
    await page.getByRole('button', { name: 'Approve' }).click();
    await expect(page.getByText('Received (QC hold)', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('QC hold', { exact: true }).first()).toBeVisible();
    await page.goto('/purchase/po-lines?pendingOnly=true');
    await expect(page.getByRole('row').filter({ hasText: /Sample Impeller/ })).toHaveCount(0);
    await page.goto('/stores/grn-pending?view=qc');
    await expect(page.getByRole('row').filter({ hasText: /Sample Impeller/ })).toContainText('4');
  });
});

/**
 * Phase 3e step: GRN to QC. The admin opens QC Pending, starts a goods acceptance memo from the GRN of 3d, accepts 3
 * impellers and rejects 1 for a reason into the rejected-stock bay, and submits it (QC By); the second user approves it
 * (Auth By). The accepted goods are fresh stock, the rejected one rejected stock with a draft rejection memo, and
 * nothing waits for QC any more.
 */
test('Phase 3e: GRN to QC, accepted to stock, rejected to a memo', async ({ page }) => {
  let gamUrl = '';
  await test.step('the admin inspects the GRN from QC Pending and submits the GAM', async () => {
    await signIn(page, 'admin', process.env.UI_ADMIN_PASSWORD!);
    await page.goto('/quality/pending');
    const row = page.getByRole('row').filter({ hasText: /Sample Impeller/ });
    await expect(row).toContainText('4');
    await row.getByRole('link', { name: 'Inspect (new GAM)' }).click();
    await expect(page.locator('#acc-0')).toHaveValue('4');
    await page.locator('#acc-0').fill('3');
    await page.locator('#rej-0').fill('1');
    await page.locator('#reason-0').selectOption({ label: 'DIM · Dimension out of tolerance' });
    await expect(page.locator('#rejectedLocationId')).toHaveValue(/[0-9a-f-]{36}/);
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page).toHaveURL(/\/quality\/inward\/[0-9a-f-]{36}$/);
    gamUrl = new URL(page.url()).pathname;
    await expect(page.getByRole('heading', { name: new RegExp(`GAM ${process.env.UI_TENANT}/WK/QC/\\d{5}/2627`) })).toBeVisible();
    await page.getByRole('button', { name: 'Submit for approval (QC By)' }).click();
    await expect(page.getByText('Pending authorisation', { exact: true }).first()).toBeVisible();
  });

  await test.step('the second user approves it: accepted to stock, the rejection on a memo, nothing waits for QC', async () => {
    await signIn(page, 'checker', process.env.UI_CHECKER_PASSWORD!);
    await page.goto(gamUrl);
    await page.getByRole('button', { name: 'Approve (Auth By)' }).click();
    await expect(page.getByText('Authorised', { exact: true }).first()).toBeVisible();
    await page.getByRole('link', { name: new RegExp(`${process.env.UI_TENANT}/WK/RJM/\\d{5}/2627`) }).click();
    await expect(page.getByRole('heading', { name: /Rejection memo/ })).toBeVisible();
    // The memo shows its reason, and the reason picker on the page lists it too: check the shown value.
    await expect(page.locator('div').filter({ hasText: /^DIM · Dimension out of tolerance$/ }).first()).toBeVisible();
    await page.goto('/quality/pending');
    await expect(page.getByRole('row').filter({ hasText: /Sample Impeller/ })).toHaveCount(0);
  });
});

/**
 * Phase 3f-1 step: requisition to issue. The admin asks Stores for 2 of the impellers QC accepted in 3e, against the
 * production order of 2c, and sends the requisition to Stores; its Issue button makes a draft issue numbered from the
 * ISP series, from the main godown, that links back. The admin submits it and the second user approves it, which posts
 * the impellers out of usable stock and closes the requisition.
 */
test('Phase 3f-1: requisition to issue, posted out of stock', async ({ page }) => {
  let issueUrl = '';
  await test.step('the admin raises a requisition, sends it to Stores and issues from it', async () => {
    await signIn(page, 'admin', process.env.UI_ADMIN_PASSWORD!);
    await page.goto('/stores/requisitions/new');
    await pick(page, '#godownId', 'MAIN');
    await pick(page, '#prodOrderId', '/WK/PROD/');
    await pick(page, '#item-0', 'Sample Impeller');
    await page.locator('#qty-0').fill('2');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page).toHaveURL(/\/stores\/requisitions\/[0-9a-f-]{36}$/);
    await page.getByRole('button', { name: 'Send to Stores' }).click();
    await expect(page.getByText('Open', { exact: true }).first()).toBeVisible();
    await page.getByRole('button', { name: 'Issue', exact: true }).click();
    const issueLink = page.getByRole('link', { name: new RegExp(`${process.env.UI_TENANT}/WK/ISP/\\d{5}/2627`) });
    await expect(issueLink).toBeVisible();
    await issueLink.click();
    await expect(page).toHaveURL(/\/stores\/issues\/[0-9a-f-]{36}$/);
    issueUrl = new URL(page.url()).pathname;
    await expect(page.locator('#qty-0')).toHaveValue('2');
    await page.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(page.getByText('Submitted', { exact: true }).first()).toBeVisible();
  });

  await test.step('the second user approves it: posted out of stock, the requisition closes', async () => {
    await signIn(page, 'checker', process.env.UI_CHECKER_PASSWORD!);
    await page.goto(issueUrl);
    await page.getByRole('button', { name: 'Approve' }).click();
    await expect(page.getByText('Posted', { exact: true }).first()).toBeVisible();
    await page.getByRole('link', { name: new RegExp(`${process.env.UI_TENANT}/WK/REQ/`) }).click();
    await expect(page.getByText('Closed', { exact: true }).first()).toBeVisible();
    await page.goto('/stores/stock-statement?usableOnly=true');
    await expect(page.getByRole('row').filter({ hasText: /Sample Impeller/ }).first()).toContainText('1');
  });
});

/**
 * Phase 4a step: the invoices issued in 2d-1 and 2d-2 were posted on issue and left open bills of the customer, so
 * Receivables lists it. Accounts (here the admin) enters a receipt from it into the BANK ledger (the Ledger Mapping's
 * bank ledger), allocated oldest first, and submits it; the second user approves it, which numbers it from the RCT
 * series and posts it (Dr bank, Cr the party). The bank's Ledger View then shows the receipt.
 */
test('Phase 4a: receipt and receivables', async ({ page }) => {
  let receiptUrl = '';
  let receiptNo = '';
  await test.step('Receivables lists the invoiced customer with its open bills', async () => {
    await signIn(page, 'admin', process.env.UI_ADMIN_PASSWORD!);
    await page.goto('/accounts/receivables');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Receivables');
    await expect(page.getByLabel('Totals')).toContainText('Outstanding');
    const row = page.getByRole('row').filter({ hasText: 'Sample Textiles' });
    await expect(row).toHaveCount(1);
    await row.click();
    await expect(page.getByRole('region', { name: 'Bills of Sample Textiles Pvt Ltd' }).getByText(/INV\/2627\//).first()).toBeVisible();
  });

  await test.step('the admin enters a receipt into the bank, allocated oldest first, and submits it', async () => {
    await page.goto('/accounts/receipts/new');
    await pick(page, '#partyId', 'Sample Textiles');
    await pick(page, '#ledgerId', 'BANK · Bank account');
    await page.getByLabel('Amount (₹)').fill('1000');
    await page.getByLabel('Instrument number').fill('UTR-SAMPLE-0001');
    await expect(page.getByLabel('Allocation')).toContainText('Remaining as advance ₹0.00');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page).toHaveURL(/\/accounts\/receipts\/[0-9a-f-]{36}$/);
    receiptUrl = new URL(page.url()).pathname;
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Receipt (not posted yet)');
    await page.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(page.getByText('Submitted', { exact: true }).first()).toBeVisible();
  });

  await test.step('the second user approves it: numbered from the RCT series and posted', async () => {
    await signIn(page, 'checker', process.env.UI_CHECKER_PASSWORD!);
    await page.goto(receiptUrl);
    await page.getByRole('button', { name: 'Approve and post' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Receipt .+\/RCT\/\d{5}\/2627$/);
    await expect(page.getByText('Posted', { exact: true }).first()).toBeVisible();
    receiptNo = (await page.getByRole('heading', { level: 1 }).innerText()).replace(/^Receipt /, '').trim();
  });

  await test.step('the bank\'s Ledger View shows the receipt', async () => {
    await page.goto('/accounts/ledger');
    await page.getByLabel('Search the list').fill('BANK');
    await pick(page, '#ledgerId', 'BANK · Bank account');
    await expect(page).toHaveURL(/\/accounts\/ledger\?ledgerId=[0-9a-f-]{36}/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ledger: BANK');
    const row = page.getByRole('row').filter({ hasText: receiptNo });
    await expect(row).toHaveCount(1);
    await expect(row.getByRole('cell', { name: 'RCT', exact: true })).toBeVisible();
    await expect(page.getByLabel('Totals')).toContainText('Closing 1000.00 Dr'); // the bank's only posting
  });
});

/**
 * Phase 5a step: the pump dispatched in 2d-2 (serial SMP-SN-0001) took its warranty from the invoice date when the
 * invoice was issued (the company default of 12 months: the item names none). The Warranty Register shows it in
 * warranty; the admin finds the machine by its serial on a new service request, saves and submits it; the second user
 * approves it (Assigned) and closes it with closing remarks.
 */
test('Phase 5a: warranty from the serial, service request assigned and closed', async ({ page }) => {
  let requestUrl = '';
  await test.step('the Warranty Register shows the dispatched pump in warranty', async () => {
    await signIn(page, 'admin', process.env.UI_ADMIN_PASSWORD!);
    await page.goto('/service/warranty');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Warranty Register');
    const row = page.getByRole('row').filter({ hasText: 'SMP-SN-0001' });
    await expect(row).toHaveCount(1);
    await expect(row.getByText('In warranty', { exact: true })).toBeVisible();
    await expect(row.getByText('Sample Textiles Pvt Ltd')).toBeVisible();
  });

  await test.step('the admin finds the machine by its serial, saves the request and submits it', async () => {
    await page.goto('/service/requests/new');
    await page.getByLabel('Serial no').fill('smp-sn-0001');
    await page.getByRole('button', { name: 'Find machine' }).click();
    await page.getByRole('button', { name: 'Use this machine' }).click();
    await expect(page.getByText('In warranty', { exact: true }).first()).toBeVisible();
    await pick(page, '#serviceById', 'Sample Checker');
    await page.getByLabel('Complaint', { exact: true }).fill('Sample pump trips after ten minutes');
    await page.getByLabel('Complaint by').fill('Sample Plant Head');
    await page.getByLabel('Per day charges (₹)').fill('1500');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page).toHaveURL(/\/service\/requests\/[0-9a-f-]{36}$/);
    requestUrl = new URL(page.url()).pathname;
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Service request .+\/SR\/\d{5}\/2627$/);
    await page.getByRole('button', { name: 'Submit', exact: true }).click();
    await expect(page.getByText('Pending authorisation', { exact: true }).first()).toBeVisible();
  });

  await test.step('the second user approves it (Assigned) and closes it with closing remarks', async () => {
    await signIn(page, 'checker', process.env.UI_CHECKER_PASSWORD!);
    await page.goto(requestUrl);
    await page.getByRole('button', { name: 'Approve and assign' }).click();
    await expect(page.getByText('Assigned', { exact: true }).first()).toBeVisible();
    await page.getByLabel('Closing remarks').fill('Overload relay reset; pump runs normally');
    await page.getByRole('button', { name: 'Close request' }).click();
    await expect(page.getByText('Closed', { exact: true }).first()).toBeVisible();
    await page.goto('/service/requests?q=trips');
    await expect(page.getByRole('row').filter({ hasText: 'Sample Textiles Pvt Ltd' }).getByText('Closed', { exact: true })).toBeVisible();
  });
});
