import { expect, Page, test } from '@playwright/test';

/*
 * Phase 4 browser path (14_BUILD_PLAN "Done when"), with the Phase 3 stock reports and Daily Inspection that had no
 * browser test yet. Playwright runs one worker, so the files run in name order on the same fresh database:
 * phase1.spec.ts runs first and this file builds on what it leaves behind (branch WK, year 2627): the PO of 4 Sample
 * Impellers at 850 (18% GST) from Sample Castings Supplier, its GRN, the GAM that accepted 3 and rejected 1, the issue
 * of 2 impellers to the WK/PROD production order, 5 pumps in the Sample Main Store, the invoices of Sample Textiles and
 * the receipt of 1000 into BANK. Sample data only.
 */

/** The sample vendor's invoice number on the bill entered below (the database is fresh per run). */
const BILL_NO = 'SMP-BILL-0001';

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

/** Picks the option of a select whose text matches `re` (when a plain text would also match another option). */
async function pickMatch(page: Page, selector: string, re: RegExp) {
  const option = page.locator(`${selector} option`).filter({ hasText: re }).first();
  await expect(option).toBeAttached();
  await page.locator(selector).selectOption((await option.getAttribute('value'))!);
}

/**
 * Phase 4b step: the vendor bill. Accounts (here the admin) enters the sample supplier's invoice and pulls the GRN line
 * QC accepted in 3e (3 impellers at the PO rate of 850); the three-way match (QC accepted quantity, PO rate) passes, so
 * the draft is submitted; the second user approves it, which numbers it from the PB series and posts it: basic 2550,
 * CGST and SGST 229.50 each, a payable of 3009 owed in full.
 */
test('Phase 4b: vendor bill from the QC-accepted GRN line, three-way match, posted', async ({ page }) => {
  let billUrl = '';
  await test.step('the admin enters the bill, pulls the accepted GRN line and submits it', async () => {
    await signIn(page, 'admin', process.env.UI_ADMIN_PASSWORD!);
    await page.goto('/accounts/vendor-bills/new');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('New vendor bill');
    await pick(page, '#vendorId', 'Sample Castings Supplier');
    await page.locator('#billNo').fill(BILL_NO);
    await page.getByRole('button', { name: 'Pull lines' }).click();
    await expect(page.getByLabel('Quantity, line 1')).toHaveValue('3'); // QC accepted 3 of the 4 received
    await expect(page.getByLabel('Rate, line 1')).toHaveValue('850'); // the PO rate
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page).toHaveURL(/\/accounts\/vendor-bills\/[0-9a-f-]{36}$/);
    billUrl = new URL(page.url()).pathname;
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Vendor bill (not posted yet)');
    await expect(page.getByRole('region', { name: 'Three-way match', exact: true }).getByText('Matched', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(page.getByText('Submitted', { exact: true }).first()).toBeVisible();
  });

  await test.step('the second user approves it: numbered from the PB series, posted, the payable open', async () => {
    await signIn(page, 'checker', process.env.UI_CHECKER_PASSWORD!);
    await page.goto(billUrl);
    await page.getByRole('button', { name: 'Approve and post' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Vendor bill .+\/WK\/PB\/\d{5}\/2627$/);
    await expect(page.getByText('Posted', { exact: true }).first()).toBeVisible();
    for (const ledger of ['CGST-IN', 'SGST-IN']) { // input CGST and SGST at 9% of 2550 each
      await expect(page.getByRole('row').filter({ hasText: ledger })).toContainText('₹229.50');
    }
    const payable = page.getByRole('region', { name: 'Payable', exact: true });
    await expect(payable).toContainText('Outstanding₹3,009.00'); // 3 x 850 + 18% GST, nothing paid yet
  });
});

/**
 * Phase 4b step: the vendor payment. The admin pays the sample supplier 1000 from BANK; the open bill fills oldest
 * first, so all of it is allocated to the bill and nothing stays as an advance. The second user approves it (PMT
 * series); the bill then shows 1000 settled and 2009 still outstanding.
 */
test('Phase 4b: vendor payment allocated to the bill, the balance outstanding', async ({ page }) => {
  let paymentUrl = '';
  await test.step('the admin enters a part payment from the bank, allocated to the bill, and submits it', async () => {
    await signIn(page, 'admin', process.env.UI_ADMIN_PASSWORD!);
    await page.goto('/accounts/vendor-payments/new');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('New vendor payment');
    await pick(page, '#partyId', 'Sample Castings Supplier');
    await pick(page, '#ledgerId', 'BANK · Bank account');
    await expect(page.getByRole('row').filter({ hasText: BILL_NO })).toHaveCount(1); // the open bill of the vendor
    await page.getByLabel('Amount (₹)').fill('1000');
    await page.getByLabel('Instrument number').fill('UTR-SAMPLE-0002');
    await expect(page.getByLabel(/^Allocate to .+\/PB\//)).toHaveValue('1000');
    await expect(page.getByLabel('Allocation')).toContainText('Remaining as advance ₹0.00');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page).toHaveURL(/\/accounts\/vendor-payments\/[0-9a-f-]{36}$/);
    paymentUrl = new URL(page.url()).pathname;
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Payment (not posted yet)');
    await page.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(page.getByText('Submitted', { exact: true }).first()).toBeVisible();
  });

  await test.step('the second user approves it: numbered from the PMT series and posted', async () => {
    await signIn(page, 'checker', process.env.UI_CHECKER_PASSWORD!);
    await page.goto(paymentUrl);
    await page.getByRole('button', { name: 'Approve and post' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Payment .+\/WK\/PMT\/\d{5}\/2627$/);
    await expect(page.getByText('Posted', { exact: true }).first()).toBeVisible();
  });

  await test.step('the bill shows the payment settled against it and the balance outstanding', async () => {
    await page.getByRole('link', { name: /\/WK\/PB\// }).first().click();
    await expect(page).toHaveURL(/\/accounts\/vendor-bills\/[0-9a-f-]{36}$/);
    const payable = page.getByRole('region', { name: 'Payable', exact: true });
    await expect(payable).toContainText('Settled₹1,000.00');
    await expect(payable).toContainText('Outstanding₹2,009.00');
    await expect(payable.getByRole('row').filter({ hasText: /\/WK\/PMT\// })).toHaveCount(1);
  });
});

/**
 * Phase 4b step: a debit note. The admin raises a debit note against the posted bill for 1 impeller short supplied (at
 * the bill's rate, with its GST: 850 + 153), and submits it; the second user approves it (DN series), which adjusts the
 * bill: 1006 still outstanding.
 */
test('Phase 4b: debit note against the vendor bill, posted, adjusts the bill', async ({ page }) => {
  let noteUrl = '';
  await test.step('the admin enters a debit note for one impeller against the bill and submits it', async () => {
    await signIn(page, 'admin', process.env.UI_ADMIN_PASSWORD!);
    await page.goto('/accounts/notes/new');
    await expect(page.locator('#kind')).toHaveValue('DEBIT');
    await page.locator('#noteReason').selectOption('SHORT_SUPPLY');
    await pick(page, '#partyId', 'Sample Castings Supplier');
    await pickMatch(page, '#sourceId', new RegExp(`/WK/PB/.*\\(vendor bill ${BILL_NO}\\)`));
    await page.getByLabel('Note quantity, line 1').fill('1');
    await expect(page.getByLabel('Note value')).toContainText('₹850.00');
    await page.getByRole('button', { name: 'Save debit note as draft' }).click();
    await expect(page).toHaveURL(/\/accounts\/notes\/[0-9a-f-]{36}$/);
    noteUrl = new URL(page.url()).pathname;
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Debit note (not posted yet)');
    await page.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(page.getByText('Submitted', { exact: true }).first()).toBeVisible();
  });

  await test.step('the second user approves it: numbered from the DN series, posted, adjusted on the bill', async () => {
    await signIn(page, 'checker', process.env.UI_CHECKER_PASSWORD!);
    await page.goto(noteUrl);
    await page.getByRole('button', { name: 'Approve and post' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Debit note .+\/WK\/DN\/\d{5}\/2627$/);
    await expect(page.getByText('Posted', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('₹1,003.00', { exact: true }).first()).toBeVisible(); // 850 + 18% GST
    await page.getByRole('link', { name: /\/WK\/PB\// }).first().click();
    await expect(page).toHaveURL(/\/accounts\/vendor-bills\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('region', { name: 'Payable', exact: true })).toContainText('Outstanding₹1,006.00'); // 3009 - 1000 - 1003
  });
});

/**
 * Phase 4c-2 step: the books. After the postings of Phases 2d, 4a and 4b the Trial Balance shows debits equal to
 * credits with its totals line, and the Books Check finds the Trial Balance, the Balance Sheet and the party ledgers
 * against their open items all agreeing.
 */
test('Phase 4c: Trial Balance balances and the Books Check agrees', async ({ page }) => {
  await test.step('the Trial Balance balances, with the purchase and the bank ledgers in it', async () => {
    await signIn(page, 'admin', process.env.UI_ADMIN_PASSWORD!);
    await page.goto('/accounts/trial-balance');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Trial Balance');
    await expect(page.getByLabel('Trial Balance: debits equal credits')).toContainText('Agrees');
    await expect(page.getByRole('link', { name: 'PURCHASE · Purchases' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'BANK · Bank account' })).toBeVisible();
    await expect(page.getByRole('row', { name: 'Totals' })).toContainText('₹');
  });

  await test.step('the Books Check: every check agrees', async () => {
    await page.goto('/accounts/books-check');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Books Check');
    for (const check of [
      'Trial Balance: debits equal credits',
      'Balance Sheet: assets equal liabilities, capital and profit and loss',
      'Party ledgers equal their open items and money on account',
    ]) {
      await expect(page.getByLabel(check)).toContainText('Agrees');
    }
    await expect(page.getByText('Does not agree')).toHaveCount(0);
  });
});

/**
 * Phase 3 stock reports (no browser test before): the Stock Valuation lists the 5 pumps of the Sample Main Store and
 * the impellers, with the method and totals; Item Consumption shows the 2 impellers issued to production in 3f-1; the
 * Min and Max Report lists the impeller's level set in 3b for MAIN.
 */
test('Phase 3 stock reports: valuation, item consumption, min and max', async ({ page }) => {
  await test.step('Stock Valuation: the pump and the impeller rows, the method and totals', async () => {
    await signIn(page, 'admin', process.env.UI_ADMIN_PASSWORD!);
    await page.goto('/stores/stock/valuation');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Stock Valuation');
    const pump = page.getByRole('row').filter({ hasText: 'SMP-PUMP' });
    await expect(pump).toHaveCount(1);
    await expect(pump.getByRole('cell', { name: '5', exact: true }).first()).toBeVisible();
    await expect(page.getByRole('row').filter({ has: page.getByRole('cell', { name: /· Sample Impeller$/ }) })).toHaveCount(1);
    const totals = page.getByLabel('Totals');
    await expect(totals).toContainText('Method');
    await expect(totals).toContainText('Usable');
    await expect(totals).toContainText('Value');
  });

  await test.step('Item Consumption: the 2 impellers issued to production', async () => {
    await page.goto('/stores/stock/consumption');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Item Consumption');
    const row = page.getByRole('row').filter({ has: page.getByRole('cell', { name: /· Sample Impeller$/ }) });
    await expect(row).toHaveCount(1);
    await expect(row.getByRole('cell', { name: '2', exact: true }).first()).toBeVisible();
    await expect(page.getByLabel('Totals')).toContainText('Consumed 2');
  });

  await test.step('Min and Max Report: the impeller level in MAIN', async () => {
    await page.goto('/stores/stock/min-max');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Min and Max Report');
    const row = page.getByRole('row').filter({ has: page.getByRole('cell', { name: /· Sample Impeller$/ }) });
    await expect(row).toHaveCount(1);
    // Without a godown filter the levels are summed per item (Godown "All"); with MAIN chosen, MAIN's own row.
    await expect(row.getByRole('cell', { name: 'All', exact: true })).toBeVisible();
    await pick(page, '#godownId', 'MAIN');
    await expect(row).toHaveCount(1);
    await expect(row.getByRole('cell', { name: 'MAIN', exact: true })).toBeVisible();
    await expect(page.getByLabel('Totals')).toContainText('Below minimum');
  });
});

/**
 * Phase 3f-2 step: Daily Inspection. The admin inspects the pump for the WK production order, with one parameter that
 * passes and one that fails (a failed parameter needs the value measured), saves it (numbered from the branch's DI
 * series) and submits it; the second user, not the inspector, approves it. The list shows it as failed.
 */
test('Phase 3f-2: daily inspection numbered, submitted and approved by another user', async ({ page }) => {
  let inspectionUrl = '';
  let inspectionNo = '';
  await test.step('the admin enters the inspection with its parameters, saves and submits it', async () => {
    await signIn(page, 'admin', process.env.UI_ADMIN_PASSWORD!);
    await page.goto('/quality/daily-inspection/new');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('New daily inspection');
    await expect(page.locator('#subject')).toHaveValue('ITEM');
    await pick(page, '#itemId', 'SMP-PUMP');
    await pick(page, '#prodOrderId', '/WK/PROD/');
    await page.locator('#qty').fill('2');
    await page.locator('#param-0').fill('Delivery head');
    await page.locator('#spec-0').fill('30 m, plus or minus 1 m');
    await page.locator('#value-0').fill('30.4 m');
    await page.getByRole('button', { name: 'Add parameter' }).click();
    await page.locator('#param-1').fill('Seal leakage');
    await page.locator('#result-1').selectOption('FAIL');
    await page.locator('#value-1').fill('Slight drip at the seal');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page).toHaveURL(/\/quality\/daily-inspection\/[0-9a-f-]{36}$/);
    inspectionUrl = new URL(page.url()).pathname;
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Daily inspection .+\/WK\/DI\/\d{5}\/2627$/);
    inspectionNo = (await page.getByRole('heading', { level: 1 }).innerText()).replace(/^Daily inspection /, '').trim();
    await page.getByRole('button', { name: 'Submit', exact: true }).click();
    await expect(page.getByText('Pending authorisation', { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Approve', exact: true })).toHaveCount(0); // the inspector cannot approve it
  });

  await test.step('the second user approves it; the list shows it failed on one parameter', async () => {
    await signIn(page, 'checker', process.env.UI_CHECKER_PASSWORD!);
    await page.goto(inspectionUrl);
    await page.getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(page.getByText('Authorised', { exact: true }).first()).toBeVisible();
    await page.goto('/quality/daily-inspection');
    const row = page.getByRole('row').filter({ hasText: inspectionNo });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('SMP-PUMP');
    await expect(row).toContainText('Fail (1)');
    await expect(row).toContainText('Authorised');
  });
});
