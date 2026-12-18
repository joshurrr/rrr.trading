'use strict';
const { test, expect } = require('@playwright/test');

const now = Date.parse('2026-12-18T13:30:00Z');
const hour = 3600000;
const iso = ms => new Date(ms).toISOString();
const event = (title, at, extra = {}) => ({
  title, scheduled_at: iso(at), country: 'US', impact: 'HIGH',
  impact_verified: true, time_status: 'VERIFIED', ...extra,
});

async function openHeader(page, events) {
  await page.clock.install({ time: new Date(now) });
  await page.clock.pauseAt(new Date(now));
  await page.route('**/radio-navigation.js*', route => route.fulfill({ body: '', contentType: 'application/javascript' }));
  await page.route('https://api.rrr.trading/**', route => {
    if (new URL(route.request().url()).pathname === '/api/schedule/economic') {
      return route.fulfill({ json: {
        schema_version: 1, status: 'ok', generated_at: iso(now - 1000),
        expires_at: iso(now + 48 * hour), events,
      } });
    }
    return route.fulfill({ status: 503, json: {} });
  });
  await page.route('https://stream.radiorrr.com/**', route => route.abort());
  await page.goto('/');
  await expect.poll(() => page.locator('#header-announcement').count()).toBe(1);
}

test('only verified upcoming events within 24 hours are shown and counted', async ({ page }) => {
  await openHeader(page, [
    event('Five days', now + 120 * hour), event('48 hours', now + 48 * hour),
    event('25 hours', now + 25 * hour), event('Just outside', now + 24 * hour + 1),
    event('24 hours', now + 24 * hour), event('12 hours', now + 12 * hour),
    event('One hour', now + hour),
    event('Nearest', now + 15 * 60000, { scheduled_at: '2026-12-18T23:45:00+10:00' }),
    event('Released', now), event('Past', now - 1),
    event('Medium', now + 1000, { impact: 'MEDIUM' }),
    event('Unverified', now + 1000, { impact_verified: false }),
    event('Cancelled', now + 1000, { event_status: 'CANCELLED' }),
    event('No zone', now + 1000, { scheduled_at: '2026-12-18T13:30:01' }),
  ]);
  const banner = page.locator('#header-announcement');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText('Nearest');
  await expect(banner).toContainText('+3 more');
  await expect(banner.locator('time')).toHaveAttribute('datetime', iso(now + 15 * 60000));
  await expect(banner).toContainText('11:45pm AEST');
  await page.clock.runFor(1);
  await expect(banner).toContainText('+4 more');
  await page.clock.runFor(15 * 60000 - 1);
  await expect(banner).toContainText('One hour');
  await expect(banner).toContainText('+3 more');
});

test('empty header reappears and disappears at exact boundaries', async ({ page }) => {
  await openHeader(page, [event('Entering', now + 24 * hour + 1000)]);
  const banner = page.locator('#header-announcement');
  await expect(banner).toBeHidden();
  expect(await banner.evaluate(el => getComputedStyle(el).display)).toBe('none');
  await page.clock.runFor(999);
  await expect(banner).toBeHidden();
  await page.clock.runFor(1);
  await expect(banner).toBeVisible();
  await expect(banner).toContainText('Entering');
});

test('release removes the final line on desktop and mobile', async ({ page }) => {
  await openHeader(page, [event('Release', now + 1000)]);
  const banner = page.locator('#header-announcement');
  await expect(banner).toBeVisible();
  await page.clock.runFor(1000);
  await expect(banner).toBeHidden();
  for (const width of [320, 375, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBeTruthy();
    await expect(page.locator('#header-market-status')).toBeVisible();
  }
});
