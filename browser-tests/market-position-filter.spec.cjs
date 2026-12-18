const { test, expect } = require('@playwright/test');
const fs = require('node:fs');

test('crypto cards use the catalogue and keep account snapshots intact', async ({ page }) => {
  const now = Date.now();
  const iso = offset => new Date(now + offset).toISOString();
  const asset = (symbol, asset_class) => ({
    symbol, instrument_id: symbol, asset_class, exchange: 'bybit',
    instrument_type: 'linear_perpetual', exchange_status: 'Trading'
  });
  const catalogue = {
    version: 'asset-catalogue-read-v1', mode: 'bybit_live', read_only: true,
    source: 'BYBIT_ACTIVE_USDT_LINEAR_PERPETUAL_INVENTORY', status: 'AVAILABLE',
    source_at: iso(-2000), observed_at: iso(-1000), served_at: iso(0),
    valid_until: iso(120000), universe_count: 2,
    assets: [asset('BTCUSDT', 'CRYPTO'), asset('AAPLUSDT', 'EQUITIES')]
  };
  const position = symbol => ({
    id: symbol, symbol, exchange: 'bybit', instrument_type: 'linear_perpetual',
    identity: { exchange: 'bybit', instrument_type: 'linear_perpetual', instrument_id: symbol },
    position_type: 'BYBIT_LIVE', side: 'LONG', availability: 'AVAILABLE',
    entered_at: iso(-3600000), mark_observed_at: iso(-1000), mark_expires_at: iso(120000),
    quantity: 1, entry_price: 100, current_mark: 102, leverage: 2,
    financials: { estimated_net_pnl_usdt: 2 }, protection: { status: 'PROTECTED', active_stop: 95 }
  });
  const data = {
    version: 'live-read-api-v1', mode: 'bybit_live', served_at: iso(0),
    open_positions: { as_of: iso(-1000), availability: 'AVAILABLE', inventory_availability: 'AVAILABLE',
      verified_inventory: true, expires_at: iso(120000),
      items: ['BTCUSDT', 'AAPLUSDT', 'UNKNOWNUSDT'].map(position) }
  };
  await page.setContent('<section id="home-demo-positions"><div class="home-positions-heading"></div><p id="home-market-position-count"></p><span id="home-positions-state"></span><p id="home-position-time"></p><div id="home-position-list"></div></section>');
  await page.evaluate(cat => {
    window.fetch = async url => url.endsWith('/asset-catalogue')
      ? { ok: true, json: async () => cat } : { ok: false };
    window.setInterval = fn => { window.refreshCatalogueForTest = fn; return 1; };
  }, catalogue);
  await page.addScriptTag({ content: fs.readFileSync(require('node:path').join(__dirname, '..', 'market-context.js'), 'utf8') });
  await page.addScriptTag({ content: fs.readFileSync(require('node:path').join(__dirname, '..', 'homepage-positions.js'), 'utf8') });
  await page.evaluate(d => {
    window.snapshots = [];
    window.addEventListener('rrr-v4-home-position-snapshot', e => window.snapshots.push(e.detail.data));
    window.HomeDemoPositions.render(d);
  }, data);
  await expect(page.locator('.home-position')).toHaveCount(1);
  await expect(page.locator('.home-position')).toContainText('BTC');
  await expect(page.locator('#home-market-position-count')).toHaveText(/1.*1 unclassified/);
  expect(await page.evaluate(() => window.snapshots.at(-1).open_positions.items.length)).toBe(3);
  await page.selectOption('#home-position-sort', 'oldest');
  await expect(page.locator('.home-position')).toHaveCount(1);
  await page.evaluate(() => {
    window.fetch = async () => ({ ok: false });
    return window.refreshCatalogueForTest();
  });
  await expect(page.locator('.home-position')).toHaveCount(1);
  await expect(page.locator('.home-position')).toContainText('BTC');
  const stocksOnly = structuredClone(data);
  stocksOnly.open_positions.items = [position('AAPLUSDT')];
  await page.evaluate(d => window.HomeDemoPositions.render(d), stocksOnly);
  await expect(page.locator('.home-position')).toHaveCount(0);
  await expect(page.locator('.home-position-empty')).toHaveText('No Open Crypto Positions');
  await expect(page.locator('#home-market-position-count')).toHaveText(/0$/);
  await page.evaluate(() => {
    window.fetch = async () => ({ ok: false });
    return window.refreshCatalogueForTest();
  });
  await expect(page.locator('.home-position-empty')).toHaveText('No Open Crypto Positions');
  await page.evaluate(() => {
    const later = Date.now() + 3600000;
    Date.now = () => later;
    return window.refreshCatalogueForTest();
  });
  await expect(page.locator('.home-position-empty')).toHaveText(/classification unavailable/);
  await expect(page.locator('#home-market-position-count')).toHaveText(/Unavailable/);
});