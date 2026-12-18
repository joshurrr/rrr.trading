const { test, expect } = require('@playwright/test');

for (const width of [375, 1440]) {
  test('Admin opens at the top level at ' + width + 'px', async ({ page, baseURL }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === new URL(baseURL).origin) return route.continue();
      if (url.hostname === 'admin.rrr.trading') {
        return route.fulfill({ contentType: 'text/html', body: '<title>Admin sign in</title>' });
      }
      return route.fulfill({ json: {} });
    });
    await page.goto('/markets/?market=stocks');
    const content = width > 700 ? page.frameLocator('#page-content') : page;
    const admin = content.locator('footer [data-admin-link]');
    await expect(admin).toHaveAttribute('href', 'https://admin.rrr.trading/');
    await admin.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('https://admin.rrr.trading/');
    await expect(page).toHaveTitle('Admin sign in');
  });
}
