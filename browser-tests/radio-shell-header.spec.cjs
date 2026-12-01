const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');

test.use({ timezoneId: 'America/Los_Angeles' });

test.beforeEach(async ({ page }) => {
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.hostname !== 'rrr.trading') return route.fulfill({ json: {} });
    let file = path.join(process.cwd(), url.pathname);
    if (fs.statSync(file, { throwIfNoEntry: false })?.isDirectory()) file = path.join(file, 'index.html');
    if (!fs.existsSync(file)) return route.fulfill({ status: 404 });
    await route.fulfill({ path: file, headers: { 'referrer-policy': 'no-referrer' } });
  });
});

for (const width of [701, 1440]) {
  test(`radio shell owns the header at ${width}px without a referrer`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('https://rrr.trading/radio-shell.html?route=/');
    await expect(page.locator('#radio-toggle')).toBeVisible();
    const content = page.frameLocator('#page-content');
    await expect(content.locator('main')).toBeVisible();
    await expect(page.locator('.site-header:visible')).toHaveCount(1);
    await expect(page.locator('.operating-modes:visible')).toHaveCount(1);
    expect(await content.locator('[data-site-header]').evaluate(mount => ({
      referrer: document.referrer,
      height: mount.getBoundingClientRect().height
    }))).toEqual({ referrer: '', height: 0 });
    await expect(content.locator('.site-header')).toBeHidden();
    await expect(content.locator('.operating-modes')).toBeHidden();
    const menu = page.locator('#intelligence-shortcuts');
    const toggle = page.locator('[data-page="intelligence"]');
    await toggle.click();
    await expect(menu).toBeVisible();
    await toggle.click();
    await expect(menu).toBeHidden();
    await toggle.click();
    await menu.getByRole('link', { name: 'News & Themes' }).click();
    await expect(page).toHaveURL('https://rrr.trading/news/');
    await expect(content.locator('main')).toBeVisible();
    await expect(content.locator('.site-header')).toBeHidden();
    await expect(menu).toBeHidden();

    // Exercise the same document at top level without the normal shell redirect.
  await page.route('**/radio-navigation.js?*', route => route.fulfill({ body: '' }));
    await page.goto('https://rrr.trading/');
    await expect(page.locator('.site-header')).toBeVisible();
    await expect(page.locator('.operating-modes')).toBeVisible();
  });
}

test('hero shows the Brisbane clock and regular market sessions on separate lines', async ({ page }) => {
  const closed = 'Regular stock market sessions are closed';
  const cases = [
    ['2026-11-15T07:52:00+10:00', 'SUNDAY - 15 NOV 07:52am', closed],
    ['2026-11-15T10:11:00+10:00', 'SUNDAY - 15 NOV 10:11am', closed],
    ['2026-11-14T06:59:59+10:00', 'SATURDAY - 14 NOV 06:59am', 'US markets are open and trading'],
    ['2026-11-14T07:00:00+10:00', 'SATURDAY - 14 NOV 07:00am', closed],
    ['2026-11-16T07:00:00+10:00', 'MONDAY - 16 NOV 07:00am', closed],
    ['2026-11-16T09:00:00+10:00', 'MONDAY - 16 NOV 09:00am', 'Australian markets are open and trading'],
    ['2026-11-16T10:00:00+10:00', 'MONDAY - 16 NOV 10:00am', 'Australian and Asian markets are open and trading'],
    ['2026-11-16T13:30:00+10:00', 'MONDAY - 16 NOV 01:30pm', 'Australian and Asian markets are open and trading'],
    ['2026-11-16T15:00:00+10:00', 'MONDAY - 16 NOV 03:00pm', 'Asian markets are open and trading'],
    ['2026-11-16T18:00:00+10:00', 'MONDAY - 16 NOV 06:00pm', 'European markets are open and trading'],
    ['2026-11-16T23:30:00+10:00', 'MONDAY - 16 NOV 11:30pm', 'European markets are open and trading'],
    ['2026-11-17T00:30:00+10:00', 'TUESDAY - 17 NOV 12:30am', 'European and US markets are open and trading'],
    ['2026-08-04T17:30:00+10:00', 'TUESDAY - 04 AUG 05:30pm', 'Asian and European markets are open and trading'],
    // Friday close moves one Brisbane hour when US daylight saving starts.
    ['2026-03-07T06:30:00+10:00', 'SATURDAY - 07 MAR 06:30am', 'US markets are open and trading'],
    ['2026-03-14T06:30:00+10:00', 'SATURDAY - 14 MAR 06:30am', closed],
    // The Brisbane opening hour also shifts across the November transition.
    ['2026-10-30T23:30:00+10:00', 'FRIDAY - 30 OCT 11:30pm', 'European and US markets are open and trading'],
    ['2026-11-02T23:30:00+10:00', 'MONDAY - 02 NOV 11:30pm', 'European markets are open and trading'],
    ['2026-11-30T01:46:00+10:00', 'MONDAY - 30 NOV 01:46am', closed],
    ['2026-12-01T13:08:00+10:00', 'TUESDAY - 01 DEC 01:08pm', 'Australian and Asian markets are open and trading'],
  ];

  await page.clock.install({ time: new Date('2026-11-15T07:51:00+10:00') });
  await page.clock.pauseAt(new Date(cases[0][0]));
  await page.goto('https://rrr.trading/radio-shell.html?route=/');
  const heading = page.locator('.header-session-title:visible');
  const marketStatus = page.locator('#header-market-status');
  await expect(page.locator('.header-targets')).toBeHidden();
  await expect(page.frameLocator('#page-content').locator('.home-market-strip #home-market-updated')).toBeVisible();
  for (const [time, clock, markets] of cases) {
    await page.clock.setSystemTime(new Date(time));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(heading, time).toHaveText(`ITS ${clock}`);
    await expect(marketStatus, time).toHaveText(markets);
  }

  await page.clock.setSystemTime(new Date('2026-11-14T06:59:00+10:00'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(marketStatus).toHaveText('US markets are open and trading');
  await page.clock.runFor(60_000);
  await expect(heading).toHaveText('ITS SATURDAY - 14 NOV 07:00am');
  await expect(marketStatus).toHaveText(closed);

  await page.clock.setSystemTime(new Date('2026-11-30T23:59:00+10:00'));
  await page.clock.runFor(60_000);
  await expect(heading).toHaveText('ITS TUESDAY - 01 DEC 12:00am');
  await expect(marketStatus).toHaveText('European markets are open and trading');
  const headingBox = await heading.boundingBox();
  expect((await marketStatus.boundingBox()).y).toBeGreaterThanOrEqual(headingBox.y + headingBox.height);
});

for (const width of [320, 1440]) {
  test(`banner shows the next verified major release on its third line at ${width}px`, async ({ page }) => {
    const now = '2026-12-02T10:29:00+10:00';
    await page.clock.install({ time: new Date('2026-12-02T10:28:00+10:00') });
    await page.clock.pauseAt(new Date(now));
    await page.setViewportSize({ width, height: 900 });
    const release = {
      country: 'AU', title: 'Australian National Accounts: National Income, Expenditure and Product',
      scheduled_at: '2026-12-02T10:30:00+10:00', impact: 'HIGH', impact_verified: true, time_status: 'VERIFIED',
    };
    let reads = 0;
    await page.route('https://api.rrr.trading/api/schedule/economic', route => {
      reads++;
      return route.fulfill({ json: {
        schema_version: 1, status: 'partial', generated_at: now, expires_at: '2026-12-02T10:32:00+10:00',
        events: [
          { ...release, title: 'Outside the banner window', scheduled_at: '2026-12-04T12:00:00+10:00' },
          { ...release, title: 'Next day release', scheduled_at: '2026-12-03T18:30:00+10:00' },
          { ...release, title: 'Unverified release', scheduled_at: '2026-12-02T10:29:20+10:00', time_status: 'UNVERIFIED' },
          { ...release, title: 'Cancelled release', scheduled_at: '2026-12-02T10:29:30+10:00', event_status: 'CANCELLED' },
          { ...release, title: 'Medium impact release', scheduled_at: '2026-12-02T10:29:40+10:00', impact: 'MEDIUM' },
          release, { ...release },
        ],
      } });
    });
    await page.goto(width > 700 ? 'https://rrr.trading/radio-shell.html?route=/' : 'https://rrr.trading/');
    const market = page.locator('#header-market-status');
    const announcement = page.locator('#header-announcement');
    await expect(market).toHaveCSS('font-size', '15px');
    await expect(announcement).toContainText(release.title);
    await expect(announcement).toHaveAttribute('href', '/schedule/');
    await expect(announcement.locator('time')).toHaveText('10:30am AEST · +1 more');
    const marketBox = await market.boundingBox();
    const bannerBox = await announcement.boundingBox();
    expect(bannerBox.y).toBeGreaterThanOrEqual(marketBox.y + marketBox.height);
    expect(bannerBox.x + bannerBox.width).toBeLessThanOrEqual(width);
    const [titleBox, timeBox] = await Promise.all([
      announcement.locator('.header-announcement-title').boundingBox(), announcement.locator('time').boundingBox(),
    ]);
    expect(Math.abs(titleBox.y - timeBox.y)).toBeLessThan(2);
    expect(reads).toBe(1);
    if (width > 700) await expect(page.frameLocator('#page-content').locator('#header-announcement')).toHaveCount(0);

    await page.clock.runFor(60_000);
    await expect(announcement).toContainText('Next day release');
    await expect(announcement.locator('time')).toHaveText('3 Dec 6:30pm AEST');
    await page.clock.runFor(120_000);
    await expect(announcement).toBeHidden();
    expect(reads).toBe(1);
  });
}

test.describe('mobile pages', () => {
  test.use({ isMobile: true, hasTouch: true });

  for (const width of [320, 430, 700]) {
    test(`uses direct navigation without a radio player at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.clock.setFixedTime(new Date('2026-12-01T13:08:00+10:00'));
      await page.goto('https://rrr.trading/');
      await expect(page.locator('main')).toBeVisible();
      await expect(page.locator('#page-content')).toHaveCount(0);
      await expect(page.locator('.site-header:visible')).toHaveCount(1);
      await expect(page.locator('.operating-modes:visible')).toHaveCount(1);
      await expect(page.locator('.header-tools')).toBeHidden();
      const heading = page.locator('.header-session-title');
      const marketStatus = page.locator('#header-market-status');
      await expect(heading).toHaveText('ITS TUESDAY - 01 DEC 01:08pm');
      await expect(marketStatus).toHaveText('Australian and Asian markets are open and trading');
      const headingBox = await heading.boundingBox();
      expect((await marketStatus.boundingBox()).y).toBeGreaterThanOrEqual(headingBox.y + headingBox.height);
      expect(await heading.evaluate(element => element.scrollWidth)).toBeLessThanOrEqual(width);
      const toggle = page.locator('[data-page="intelligence"]');
      const menu = page.locator('#intelligence-shortcuts');
      await toggle.tap();
      await expect(menu).toBeVisible();
      await toggle.tap();
      await expect(menu).toBeHidden();
      await toggle.tap();
      await menu.getByRole('link', { name: 'News & Themes' }).tap();
      await expect(page).toHaveURL('https://rrr.trading/news/');
      await expect(page.locator('main')).toBeVisible();
      await expect(page.locator('#page-content')).toHaveCount(0);
      await expect(page.locator('.header-tools')).toBeHidden();
      await expect(menu).toBeHidden();

      await page.goto('https://rrr.trading/radio-shell.html?route=%2Fasset-explorer%2F%3Fview%3Dall');
      await expect(page).toHaveURL('https://rrr.trading/asset-explorer/?view=all');
      await expect(page.locator('main')).toBeVisible();
      await expect(page.locator('#page-content')).toHaveCount(0);
  });
  }
});
