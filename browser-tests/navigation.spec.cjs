'use strict';
const { test, expect } = require('@playwright/test');

for (const width of [320, 375, 768, 1440]) {
  test(`market navigation, history and deep links at ${width}px`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width, height: 900 });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === new URL(baseURL).origin) return route.continue();
      return route.fulfill({ json: {} });
    });
    await page.goto('/');
    const nav = page.locator('.operating-modes:visible');
    await expect(nav.locator('a')).toHaveText(['OVERVIEW', 'CRYPTO', 'STOCKS']);
    await expect(nav.locator('[aria-current="page"]')).toHaveText('OVERVIEW');
    await expect(page.locator('[data-admin-link]:visible')).toHaveCount(0);
    const content = width > 700 ? page.frameLocator('#page-content') : page;
    await nav.getByText('CRYPTO', { exact: true }).click();
    await expect(page).toHaveURL(/\/markets\/\?market=crypto$/);
    await expect(content.locator('#market-title')).toHaveText('CRYPTO');
    await nav.getByText('STOCKS', { exact: true }).click();
    await expect(content.locator('#market-title')).toHaveText('STOCKS');
    await expect(nav.locator('[aria-current="page"]')).toHaveText('STOCKS');
    await page.reload();
    await expect(content.locator('#market-title')).toHaveText('STOCKS');
    await page.goBack();
    await expect(content.locator('#market-title')).toHaveText('CRYPTO');
    await page.goForward();
    await expect(content.locator('#market-title')).toHaveText('STOCKS');
    await page.goto('/markets/?market=etfs');
    await expect(content.locator('#market-title')).toHaveText('Market unavailable');
    await expect(nav.locator('[aria-current]')).toHaveCount(0);
    await page.goto('/asset-explorer/?class=EQUITIES');
    await expect(content.locator('#explorer-class')).toHaveValue('EQUITIES');
    await page.goto('/news/');
    await expect(content.locator('main')).toBeVisible();
    expect(await nav.evaluate(element => element.scrollWidth <= innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  });
}

test('administrator footer link requires a verified administrator session', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await page.addInitScript(() => {
    window.RRRAdminSession = { getVerifiedSession: async () => ({ authenticated: true, isAdministrator: true }) };
  });
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1'
    ? route.continue() : route.fulfill({ json: {} }));
  await page.goto('/');
  await expect(page.locator('footer [data-admin-link]')).toHaveAttribute('href', 'https://admin.rrr.trading/');
  await page.evaluate(() => {
    window.RRRAdminSession.getVerifiedSession = async () => ({ authenticated: true, isAdministrator: false });
    window.dispatchEvent(new Event('rrr-admin-session-changed'));
  });
  await expect(page.locator('[data-admin-link]')).toHaveCount(0);
});
