import { expect, test } from '@playwright/test';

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
