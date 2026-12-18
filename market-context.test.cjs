'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const markets = require('./market-context.js');
const snapshot = require('./public-financial-snapshot.js');
const script = fs.readFileSync(__dirname + '/market-dashboard.js', 'utf8');

test('primary routes, defaults and exact catalogue classes', () => {
  assert.deepEqual(markets.markets.map(m => m.id), ['crypto','stocks','commodities','fx']);
  assert.deepEqual(markets.markets.map(m => m.label), ['CRYPTO','STOCKS','COMMODITIES','FX']);
  assert.equal(markets.fromURL('/').id, 'crypto');
  assert.equal(markets.href('crypto'), '/');
  for (const [id, section] of [['stocks','stocks'],['commodities','precious-metals'],['fx','majors']]) {
    assert.equal(markets.fromURL(markets.href(id)).section, section);
    for (const sub of markets.get(id).sections)
      assert.equal(markets.fromURL(markets.href(id,sub.id)).section, sub.id);
  }
  assert.equal(markets.href('stocks'), '/markets/?market=stocks');
  assert.equal(markets.fromURL('/markets/?market=stocks').id, 'stocks');
  assert.equal(markets.fromURL('/markets/?market=equities'), null);
  assert.equal(markets.fromURL('/markets/?market=stocks').section, 'stocks');
  assert.equal(markets.fromURL('/markets/?market=unknown'), null);
  assert.equal(markets.fromURL('/markets/?market=fx&section=stocks'), null);
  assert(markets.matches({ exchange: 'bybit', instrument_type: 'linear_perpetual', asset_class: 'EQUITIES' }, 'stocks','stocks'));
  assert(!markets.matches({ exchange: 'bybit', instrument_type: 'linear_perpetual', asset_class: 'CRYPTO' }, 'stocks','stocks'));
  assert(!markets.matches({ exchange: 'other', instrument_type: 'linear_perpetual', asset_class: 'EQUITIES' }, 'stocks','stocks'));
  assert.deepEqual(markets.classesFor('fx','majors'), []);
});

class Element {
  constructor(tag) { this.tag = tag; this.children = []; this.dataset = {}; this.events = {}; this.textContent = ''; this.value = ''; }
  setAttribute(key,value) { this[key]=value; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  add(child) { this.children.push(child); }
  addEventListener(name, fn) { this.events[name] = fn; }
}
const now = Date.now();
const iso = offset => new Date(now + offset).toISOString();
const asset = (id, cls, change) => ({ instrument_id: id, symbol: id, name: id, exchange: 'bybit',
  instrument_type: 'linear_perpetual', asset_class: cls, exchange_status: 'Trading',
  price: 10, change_24h_pct: change, turnover_24h_usdt: 100 });
const assets = [asset('BTCUSDT', 'CRYPTO', 3), asset('AAPLUSDT', 'EQUITIES', -2)];
const catalogue = () => ({ version: 'asset-catalogue-read-v1', mode: 'bybit_live', read_only: true,
  source: 'BYBIT_ACTIVE_USDT_LINEAR_PERPETUAL_INVENTORY', status: 'AVAILABLE', source_at: iso(-2000),
  observed_at: iso(-1000), served_at: iso(0), valid_until: iso(120000), universe_count: 2, assets });
const identity = symbol => ({ exchange: 'bybit', instrument_type: 'linear_perpetual', instrument_id: symbol });
const live = () => ({ version: 'live-read-api-v1', mode: 'bybit_live', served_at: iso(0),
  open_positions: { verified_inventory: true, inventory_availability: 'AVAILABLE', availability: 'AVAILABLE',
    as_of: iso(-1000), expires_at: iso(120000), items: assets.map(a => ({ symbol: a.symbol, side: 'LONG', entry_price: 10,
      entered_at: null, quantity: 1, position_type: 'BYBIT_LIVE', exchange: 'bybit',
      instrument_type: 'linear_perpetual', identity: identity(a.symbol) })) },
  completed_trades: { availability: 'AVAILABLE', as_of: iso(0), expires_at: iso(120000), items: [] } });
async function run(id, cat = catalogue(), account = live()) {
  const elements = new Map(), requests = [], news = [], ticks = [], stockCalls = [], positionViews = [];
  const get = key => { if (!elements.has(key)) elements.set(key, new Element(key)); return elements.get(key); };
  get('stock-breadth-host').hidden = true;
  const document = { body: { dataset: {} }, hidden: false, getElementById: get,
    createElement: tag => new Element(tag), addEventListener() {} };
  const window = { MarketContext: markets, PublicFinancialSnapshot: snapshot,
    HomeDemoPositions: { setCatalogue(value) { this.catalogue=value; }, render(data,loading,diagnostics,retained) {
      positionViews.push({data,catalogue:this.catalogue,diagnostics,retained}); } }, StockBreadthPanel: {render: (...args) => stockCalls.push(args)}, EvolvingIntelligence: { mount: (host, args) => news.push({ host, ...args }) } };
  const sandbox = { window, document, location: { href: 'https://rrr.trading/markets/?market=' + id },
    Option: function (text, value) { this.textContent = text; this.value = value; },
    Date, Intl, AbortSignal, setInterval: fn => ticks.push(fn),
    fetch: async url => { requests.push(url); return { ok: true, json: async () => url.endsWith('asset-catalogue') ? cat : account }; } };
  vm.runInNewContext(script, sandbox);
  await new Promise(resolve => setImmediate(resolve));
  return { get: key => get('market-' + key), requests, news, ticks, document, elements, stockCalls, positionViews };
}
test('market dashboards isolate catalogue, positions and contextual news', async () => {
  for (const [id, included, excluded] of [['crypto', 'BTCUSDT', 'AAPLUSDT'], ['stocks', 'AAPLUSDT', 'BTCUSDT']]) {
    const app = await run(id);
    assert.equal(app.document.body.dataset.market, id === 'stocks' ? 'stocks' : id);
    assert.equal(app.requests.length, 2);
    const view=app.positionViews.at(-1);
    assert.equal(view.data.open_positions.items.filter(row=>view.catalogue.assets.some(a=>a.instrument_id===row.symbol&&markets.matches(a,id,id==='stocks'?'stocks':undefined))).length,1);
    assert.match(app.get('snapshot').children[0].children[1].textContent, new RegExp(included));
    assert(!JSON.stringify(app.get('snapshot')).includes(excluded));
    assert(!JSON.stringify(app.get('positions')).includes(excluded));
    app.get('news-asset').value = included;
    app.get('news-asset').events.change();
    assert.equal(app.news[0].asset, included);
    app.get('news-asset').value = excluded;
    app.get('news-asset').events.change();
    assert.equal(app.news.length, 1);
    assert.equal(app.get('analysis').href, '/asset-analysis/');
  }
});
test('disabled markets, invalid sources and expired observations fail closed', async () => {
  const disabled = await run('fx');
  assert.equal(disabled.requests.length, 0);
  assert.equal(disabled.get('unavailable').hidden, false);
  const invalid = await run('stocks', { ...catalogue(), version: 'unknown' });
  assert.match(invalid.get('status').textContent, /unavailable/i);
  assert.equal(invalid.positionViews.at(-1).catalogue,undefined);
  const stale = await run('stocks', { ...catalogue(), valid_until: iso(-100) });
  assert.match(stale.get('status').textContent, /STALE/);
  assert.equal(stale.get('news-asset').disabled, true);
  assert.match(stale.get('performance').textContent, /unavailable/i);
});
test('unknown inventory identities cannot produce a false zero', async () => {
  const account = live();
  account.open_positions.items.push({ ...account.open_positions.items[0], symbol: 'OTHERUSDT', identity: identity('OTHERUSDT') });
  account.completed_trades.items = [{ symbol: 'OTHERUSDT', entered_at: iso(-3000), closed_at: iso(-1000),
    side: 'LONG', entry_price: 1, exit_price: 2, net_pnl: 1 }];
  const app = await run('stocks', catalogue(), account);
  const view=app.positionViews.at(-1);
  assert.equal(view.data.open_positions.items.filter(row=>!view.catalogue.assets.some(a=>a.instrument_id===row.symbol)).length,1);
  assert.match(app.get('performance').textContent, /unavailable/i);
});

test('persistent shell preserves query routes and restores market context on history changes', () => {
  const events = {}, frameEvents = {}, activations = [], entries = [];
  let current = new URL('https://rrr.trading/radio-shell.html?route=%2Fmarkets%2F%3Fmarket%3Dcrypto');
  const location = { get href() { return current.href; }, get search() { return current.search; },
    get pathname() { return current.pathname; }, get hash() { return current.hash; }, get origin() { return current.origin; },
    replace: value => { current = new URL(value, current); } };
  const history = { state: null, replaceState: (state, _, url) => { history.state = state; current = new URL(url, current); },
    pushState: (state, _, url) => { entries.push(current.href); history.state = state; current = new URL(url, current); } };
  let frameURL = new URL('https://rrr.trading/');
  const frame = { clientWidth: 1000, addEventListener: (type, fn) => { frameEvents[type] = fn; },
    contentWindow: { scrollY: 0, scrollTo() {}, location: { get href() { return frameURL.href; },
      replace: url => { frameURL = new URL(url); } } },
    contentDocument: { documentElement: { clientWidth: 1000 }, querySelector: () => ({}),
      addEventListener() {}, getElementById() {} } };
  const error = { hidden: true, querySelector: () => ({ addEventListener() {} }) };
  const document = { querySelector: selector => selector === '#page-content' ? frame
    : selector === '#navigation-error' ? error : { style: {} }, addEventListener: (type, fn) => { events[type] = fn; } };
  const window = { addEventListener: (type, fn) => { events[type] = fn; },
    SiteMarketNavigation: { activate: url => activations.push(url) } };
  vm.runInNewContext(fs.readFileSync(__dirname + '/radio-shell.js', 'utf8'), {
    window, document, location, history, URL, URLSearchParams, matchMedia: () => ({ matches: false }),
    setTimeout: () => 1, clearTimeout() {}, ResizeObserver: class { observe() {} disconnect() {} },
  });
  assert.equal(current.search, '?market=crypto');
  assert.equal(frameURL.search, '?market=crypto');
  frameEvents.load();
  const anchor = { href: 'https://rrr.trading/markets/?market=stocks', target: '', matches:()=>false };
  let prevented = false;
  events.click({ target: { closest: () => anchor }, button: 0, preventDefault() { prevented = true; } });
  assert(prevented);
  assert.equal(current.search, '?market=stocks');
  assert.equal(frameURL.search, '?market=stocks');
  assert.equal(new URL(activations.at(-1)).search, '?market=stocks');
  current = new URL(entries.pop());
  events.popstate();
  assert.equal(frameURL.search, '?market=crypto');
  assert.equal(new URL(activations.at(-1)).search, '?market=crypto');
});

test('both Stocks routes mount the graphical panel using the live stock feed', async () => {
  for (const route of ['stocks', 'stocks&section=stocks']) {
    const account = live();
    const stock = { version: 'bybit-stock-breadth-v1', frames: { '24h': { covered: 8 } } };
    account.overview = { stock_breadth: stock };
    const app = await run(route, catalogue(), account);
    assert.equal(app.get('title').textContent, 'STOCKS');
    assert.equal(app.get('tabs').hidden, true);
    assert.equal(app.get('tabs').children.length, 0);
    assert.equal(app.elements.get('stock-breadth-host').hidden, false);
    assert.equal(app.elements.get('generic-breadth').hidden, true);
    assert.deepEqual(app.stockCalls.at(-1)[0], stock);
    assert.equal(app.requests.length, 2);
    assert.equal(app.positionViews.at(-1).data.open_positions.items.length,2);
  }
});
test('ETF and index routes keep their existing breadth presentation', async () => {
  for (const section of ['etfs','indices']) {
    const app = await run('stocks&section=' + section);
    assert.equal(app.elements.get('stock-breadth-host').hidden, true);
    assert.equal(app.stockCalls.length, 0);
  }
});
