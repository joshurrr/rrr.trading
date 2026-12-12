const { chromium } = require('playwright');
const assert = require('node:assert/strict'), fs = require('node:fs'), http = require('node:http'), path = require('node:path');
(async () => {
  const server = http.createServer((req, res) => {
    let name = new URL(req.url, 'http://local').pathname;
    if (name.endsWith('/')) name += 'index.html';
    fs.readFile(path.join(__dirname, name), (error, data) => {
      if (error) return res.writeHead(404).end();
      res.setHeader('Content-Type', name.endsWith('.js') ? 'application/javascript' : name.endsWith('.css') ? 'text/css' : 'text/html; charset=utf-8');
      res.end(data);
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage(), calls = [], now = new Date().toISOString();
    let mode = 'data';
    const assets = [
      { exchange:'bybit',instrument_id:'BTCUSDT',symbol:'BTCUSDT',instrument_type:'linear_perpetual',base_asset:'BTC',name:'Bitcoin',asset_class:'CRYPTO',exchange_status:'Trading',account_eligibility:'NOT_ASSESSED',price:68000,change_24h_pct:2.5,volume_24h:12,turnover_24h_usdt:816000,market_availability:'AVAILABLE' },
      { exchange:'bybit',instrument_id:'ETHUSDT',symbol:'ETHUSDT',instrument_type:'linear_perpetual',base_asset:'ETH',name:'Ethereum',asset_class:'CRYPTO',exchange_status:'Trading',account_eligibility:'NOT_ASSESSED',price:3500,change_24h_pct:-1,volume_24h:100,turnover_24h_usdt:3500000,market_availability:'AVAILABLE' },
      { exchange:'bybit',instrument_id:'XAUUSDT',symbol:'XAUUSDT',instrument_type:'linear_perpetual',base_asset:'XAU',name:'Gold',asset_class:'PRECIOUS_METALS',exchange_status:'Trading',account_eligibility:'NOT_ASSESSED',price:2300,change_24h_pct:null,volume_24h:null,turnover_24h_usdt:null,market_availability:'UNAVAILABLE' },
      { exchange:'bybit',instrument_id:'ZECUSDT',symbol:'ZECUSDT',instrument_type:'linear_perpetual',base_asset:'ZEC',name:'ZECUSDT',asset_class:'CRYPTO',exchange_status:'Trading',account_eligibility:'NOT_ASSESSED',price:null,change_24h_pct:null,volume_24h:null,turnover_24h_usdt:null,market_availability:'UNAVAILABLE' }
    ];
    const response = list => ({ version:'asset-catalogue-read-v1',mode:'bybit_live',read_only:true,status:'AVAILABLE',
      source:'BYBIT_ACTIVE_USDT_LINEAR_PERPETUAL_INVENTORY',source_at:now,observed_at:now,served_at:now,
      valid_until:new Date(Date.now()+60000).toISOString(),universe_count:list.length,
      account_eligibility_scope:'NOT_ASSESSED_PER_ACCOUNT',assets:list });
    await page.route('**/*', async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.protocol !== 'https:') return route.continue();
      calls.push({ path:url.pathname, method:req.method(), search:url.search });
      if (url.hostname === 'v4.rrr.trading' && url.pathname === '/v4/asset-catalogue') {
        if (mode === 'unavailable') return route.fulfill({ status:503,body:'{}' });
        return route.fulfill({ json:response(mode==='empty'?[]:assets) });
      }
      if (url.hostname === 'v4.rrr.trading' && url.pathname === '/v4/asset-analysis')
        return route.fulfill({json:{version:'asset-analysis-read-v1',mode:'bybit_live',read_only:true,availability:'UNAVAILABLE',served_at:now,assets:[],trading_universe:{state:'UNAVAILABLE',assets:[]},market_prices:{},history:{items:[]}}});
      if (url.hostname === 'v4.rrr.trading' && url.pathname.startsWith('/v4/asset-quotes/'))
        return route.fulfill({status:503,json:{error:'quote unavailable'}});
      return route.abort();
    });
    const base = `http://127.0.0.1:${server.address().port}`;
    await page.goto(base + '/asset-explorer/');
    const f = page.frameLocator('#page-content');
    await f.locator('#explorer-count').filter({hasText:'4 supported instruments'}).waitFor();
    assert.match(await f.locator('#explorer-status').innerText(),/4 supported Bybit/);
    assert.equal(await f.locator('.explorer-asset-row').count(),4);
    assert.equal(await f.locator('.explorer-asset-row').first().getAttribute('data-instrument'),'ETHUSDT');
    assert.deepEqual(calls.filter(c=>c.path==='/v4/asset-catalogue').map(c=>c.method),['GET']);
    await f.locator('#explorer-class').selectOption('PRECIOUS_METALS');
    assert.equal(await f.locator('.explorer-asset-row').count(),1);
    assert.match(await f.locator('.explorer-asset-row').innerText(),/Gold/);
    await f.locator('#explorer-clear').click();
    await f.locator('#explorer-sort').selectOption('price');
    assert.equal(await f.locator('.explorer-asset-row').first().getAttribute('data-instrument'),'BTCUSDT');
    await f.locator('#explorer-search').fill('Zcash');
    assert.equal(await f.locator('.explorer-asset-row').count(),1);
    assert.match(await f.locator('.explorer-open-asset').innerText(),/^Zcash$/);
    assert.match(await f.locator('.explorer-asset-row').innerText(),/ZECUSDT/);
    await f.locator('.explorer-open-asset').click();
    await page.locator('#homepage-analysis-modal').waitFor({state:'visible'});
    assert.match(await page.locator('#homepage-analysis-modal').innerText(),/Zcash/);
    await page.locator('.homepage-analysis-close').click();
    await page.waitForFunction(()=>document.querySelector('#homepage-analysis-modal')?.hidden===true);
    mode='unavailable'; await f.locator('#explorer-refresh').click();
    await f.locator('#explorer-snapshot').filter({hasText:'STALE'}).waitFor();
    assert.equal(await f.locator('.explorer-asset-row').count(),1);
    await f.locator('#explorer-search').fill('');
    mode='empty'; await f.locator('#explorer-refresh').click();
    await f.locator('#explorer-count').filter({hasText:'0 supported instruments'}).waitFor();
    assert.equal(await f.locator('#explorer-assets .explorer-asset-row').count(),0);
    assert(calls.every(c=>c.path!=='/v4/paper'));
    console.log('PASS Asset Explorer: V4.2 catalogue, cross-class coverage, sorting/search/filtering, missing data, retained stale results, valid empty state, shared modal identity, aggregate-only directory requests.');
  } finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
