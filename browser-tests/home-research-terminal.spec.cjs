'use strict';
const { test, expect } = require('@playwright/test');

const endpoint = 'https://v4.rrr.trading/v4/live/research-activity';
const iso = offset => new Date(Date.now() + offset).toISOString();
const position = (symbol, index) => ({
  id: 'test-position-' + index, symbol: symbol + 'USDT', position_type: 'BYBIT_LIVE',
  exchange: 'bybit', side: 'LONG', availability: 'AVAILABLE', quantity: '2',
  entry_price: '100', current_mark: '102', unrealized_pnl: '4', leverage: '2',
  entered_at: iso(-3600000), mark_observed_at: iso(-1000), mark_expires_at: iso(600000),
  financials: { position_notional_usdt: '204', margin_used_usdt: '102', estimated_net_pnl_usdt: 4 },
  protection: { status: 'PROTECTED', active_stop: '96' },
});

function activity(overrides = {}) {
  return {
    version: 'live-research-activity-v1', mode: 'bybit_live', read_only: true,
    availability: 'CURRENT', served_at: iso(0), expires_at: iso(300000), next_assessment_at: iso(180000),
    phase: 'WAITING', note: 'Research cycle complete.', events: [], ...overrides,
  };
}

async function setup(page, count, fetchActivity, configuration = {}) {
  const errors = [];
  const terminalRequests = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/radio-navigation.js') return route.fulfill({ body: '' });
    if (url.hostname === '127.0.0.1') return route.continue();
    if (url.href === endpoint) {
      terminalRequests.push(route.request().method());
      const result = fetchActivity();
      return typeof result === 'number' ? route.fulfill({ status: result }) : route.fulfill({ json: result });
    }
    if (url.href === 'https://v4.rrr.trading/v4/live') {
      return route.fulfill({ json: {
        version: 'live-read-api-v1', mode: 'bybit_live', served_at: iso(0),
        position_limit: configuration.limit ?? 7,
        overview: configuration.overview,
        open_positions: { availability: 'AVAILABLE', inventory_availability: 'AVAILABLE', verified_inventory: true,
          expires_at: iso(600000), as_of: iso(-1000),
          items: ['BTC', 'ETH', 'SOL', 'XRP', 'ONDO', 'BNB'].slice(0, count).map(position),
          ...configuration.inventory?.() },
        completed_trades: { availability: 'AVAILABLE', items: [] },
      } });
    }
    if (url.href === 'https://v4.rrr.trading/v4/live/charts') {
      return route.fulfill({ json: { version: 'live-position-charts-v1', mode: 'bybit_live', items: [] } });
    }
    return route.fulfill({ json: {} });
  });
  await page.goto('/');
  return { errors, terminalRequests };
}

const bounds = async node => {
  const box = await node.boundingBox();
  expect(box).not.toBeNull();
  return box;
};
const near = (a, b) => expect(Math.abs(a - b)).toBeLessThan(2);

for (const count of [0, 1, 2, 6]) {
  test(`Open Positions lays out ${count} live positions on desktop and mobile`, async ({ page }) => {
    const { errors, terminalRequests } = await setup(page, count, () => activity({ events: [
      { at: iso(-10000), category: 'DISCOVERY', message: 'Market discovery evaluated a pool of 42 instruments.' },
      { at: iso(-10000), category: 'MOMENTUM', message: 'Measured momentum across 18 instruments.' },
      { at: iso(-10000), category: 'BREAKOUT', message: 'Reviewed closed candles for breakout levels on 15 instruments.' },
      { at: iso(-10000), category: 'RANKING', message: 'Ranked 12 candidates by entry setup quality.' },
      { at: iso(-10000), category: 'SOL', message: 'No SOL entry assessments were recorded in this window.' },
      { at: iso(-10000), category: 'AI', message: 'BTCUSDT was reviewed by AI.', completed: true },
    ] }));
    const grid = page.locator('#home-position-list');
    const positions = grid.locator('.home-position');
    const terminal = grid.locator('#home-research-terminal');
    await expect(positions).toHaveCount(count);
    await expect(terminal).toBeVisible();
    expect(parseFloat(await terminal.locator('#home-terminal-title').evaluate(node => getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(20);
    await expect(terminal.getByRole('status')).toHaveText('LIVE');
    const title = terminal.locator('#home-terminal-title');
    await expect(title).toContainText('Next AI analysis in');
    await expect(terminal).not.toContainText('Table talk');
    await expect(terminal.locator('[data-category="AI"] .home-terminal-category')).toHaveText('AI');
    await expect(terminal).toContainText('BTCUSDT was reviewed by AI.');
    await expect(terminal.locator('[data-category="AI"] .home-terminal-check')).toBeVisible();
    await expect(terminal).not.toContainText('entry assessments were recorded');
    await expect(grid.locator(':scope > article:visible').last()).toHaveAttribute('id', 'home-research-terminal');
    const card = await bounds(terminal);
    if (count === 0) await expect(grid).toContainText('No Open Bybit Positions');
    if (count % 2 === 0) {
      const panel = await bounds(grid);
      near(panel.x + panel.width / 2, card.x + card.width / 2);
    }
    if (count >= 1) {
      const left = await bounds(positions.first());
      near(left.width, card.width);
      near(left.height, card.height);
      if (count === 1) {
        expect(card.x).toBeGreaterThan(left.x);
        near(left.y, card.y);
        await positions.first().locator('summary').click();
        near((await bounds(positions.first())).height, (await bounds(terminal)).height);
        await positions.first().locator('summary').click();
        await page.locator('#home-demo-positions').screenshot({ path: '.runtime/home-research-desktop.png' });
      }
    }
    if (count > 1) {
      const peers = await Promise.all(Array.from({ length: count }, (_, index) => bounds(positions.nth(index))));
      near(peers[0].y, peers[1].y);
      near(peers[0].width, peers[1].width);
      for (let index = 2; index < peers.length; index++) {
        near(peers[index].x, peers[index % 2].x);
        expect(peers[index].y).toBeGreaterThan(peers[index - 2].y);
      }
      expect(card.y).toBeGreaterThan(peers.at(-1).y);
    }
    expect(terminalRequests).toEqual(['GET']);
    await page.setViewportSize({ width: 390, height: 844 });
    const visible = grid.locator('.home-position, .home-research-terminal:visible');
    const cards = await Promise.all((await visible.all()).map(bounds));
    for (let index = 1; index < cards.length; index++) {
      near(cards[index].x, cards[0].x);
      near(cards[index].width, cards[0].width);
      expect(cards[index].y).toBeGreaterThanOrEqual(cards[index - 1].y + cards[index - 1].height);
    }
    expect(await grid.evaluate(node => node.scrollWidth <= node.clientWidth)).toBeTruthy();
    await expect(title).toHaveCount(1);
    await expect.poll(() => terminal.getByRole('region').evaluate(node => node.scrollTop)).toBe(0);
    if (count === 1) {
      near(cards[0].height, cards[1].height);
      await page.locator('#home-demo-positions').screenshot({ path: '.runtime/home-research-mobile.png' });
    }
    expect(errors).toEqual([]);
  });
}

test('terminal shows a full-width red banner for confirmed SOL credit exhaustion', async ({ page }) => {
  await page.clock.install();
  let exhausted = true;
  const { errors } = await setup(page, 0, () => activity({poll_interval_seconds: 5,
    sol_credit_balance_exhausted: exhausted}));
  const terminal = page.locator('#home-research-terminal');
  const banner = terminal.getByRole('alert');
  const header = terminal.locator('.home-terminal-header');
  await expect(banner).toHaveText('Credit Balance Exhausted');
  await expect(terminal.getByRole('status')).toHaveText('DEGRADED');
  await expect(banner).toHaveCSS('color', 'rgb(255, 102, 118)');
  for (const [width, suffix] of [[1440, 'desktop'], [390, 'mobile']]) {
    await page.setViewportSize({width, height: 1000});
    const bannerBox = await bounds(banner);
    const headerBox = await bounds(header);
    expect(bannerBox.y + bannerBox.height).toBeLessThan(headerBox.y);
    near(bannerBox.x, headerBox.x);
    near(bannerBox.width, headerBox.width);
    await terminal.screenshot({path: `.runtime/home-credit-banner-${suffix}.png`});
  }

  exhausted = false;
  await page.clock.fastForward(5100);
  await expect(banner).toBeHidden();
  await expect(terminal.getByRole('status')).toHaveText('LIVE');
  expect(errors).toEqual([]);
});

test('the countdown sits in the heading and the activity viewport fills the remaining panel', async ({ page }) => {
  await setup(page, 0, () => activity());
  const terminal = page.locator('#home-research-terminal');
  const header = terminal.locator('.home-terminal-header');
  const tabs = terminal.getByRole('group', {name:'Activity display mode'});
  const title = terminal.locator('#home-terminal-title');
  const viewport = terminal.getByRole('region');
  await expect(title).toContainText('Next AI analysis in');
  const countdown = title.locator('.home-terminal-countdown');
  await expect(countdown).toHaveText(/^\d{2}:\d{2}$/);
  await expect(countdown).toHaveCSS('color', 'rgb(102, 221, 243)');
  await expect(terminal).not.toContainText('Table talk');
  await expect(title).toHaveCount(1);
  await expect(countdown).toHaveCSS('font-variant-numeric', 'tabular-nums');
  await expect(terminal.locator('.home-terminal-status')).toHaveCSS('font-size', '11px');
  await expect(terminal.locator('.home-terminal-radar-sweep')).toHaveCSS('animation-name', 'home-terminal-radar-sweep');
  const statusDotAnimation = await terminal.locator('.home-terminal-status').evaluate(node =>
    getComputedStyle(node, '::before').animationName);
  expect(statusDotAnimation).toBe('home-terminal-pulse');
  for (const width of [1440, 390]) {
    await page.setViewportSize({width, height:900});
    const headingBox = await bounds(header);
    const titleBox = await bounds(title);
    const tabsBox = await bounds(tabs);
    const viewportBox = await bounds(viewport);
    expect(tabsBox.y).toBeGreaterThanOrEqual(headingBox.y + headingBox.height);
    expect(tabsBox.y + tabsBox.height).toBeLessThanOrEqual(viewportBox.y);
    const indicatorBox = await bounds(terminal.locator('.home-terminal-status'));
    expect(titleBox.x + titleBox.width).toBeLessThanOrEqual(indicatorBox.x);
    expect(viewportBox.height).toBeGreaterThan(100);
    await terminal.screenshot({path:`.runtime/home-research-radar-${width === 390 ? 'mobile' : 'desktop'}.png`});
  }
  await page.emulateMedia({reducedMotion:'reduce'});
  await expect(terminal.locator('.home-terminal-radar-sweep')).toHaveCSS('animation-name', 'none');
  const reducedMotionDotAnimation = await terminal.locator('.home-terminal-status').evaluate(node =>
    getComputedStyle(node, '::before').animationName);
  expect(reducedMotionDotAnimation).toBe('none');
});

test('the heading follows verified research states and advances the countdown', async ({ page }) => {
  await page.clock.install();
  let phase = 'RESEARCHING';
  let note = 'Research window in progress.';
  await setup(page, 0, () => activity({phase, note, poll_interval_seconds:5}));
  const terminal = page.locator('#home-research-terminal');
  const title = terminal.getByRole('heading');
  const countdown = title.locator('.home-terminal-countdown');
  await expect(title).toHaveText('Researching next trade');
  await expect(terminal.locator('.home-terminal-note')).toBeHidden();

  phase = 'WAITING';
  note = 'Research cycle complete.';
  await page.clock.fastForward(5001);
  await expect(title).toHaveText(/^Next AI analysis in \d{2}:\d{2}$/);
  const seconds = text => text.split(':').reduce((total, value) => total * 60 + Number(value), 0);
  const before = seconds(await countdown.textContent());
  await page.clock.runFor(1000);
  expect(seconds(await countdown.textContent())).toBe(before - 1);

  for (const [nextPhase, nextNote, expected] of [
    ['WAITING', 'Research cycle complete. · New entries paused because all position slots are occupied or reserved.', 'Position capacity reached'],
    ['WAITING', 'Research cycle complete. · New entries paused while no verified collateral is available.', 'Awaiting available capital'],
    ['DEGRADED', 'Trading worker unavailable.', 'Trading worker unavailable'],
    ['DISABLED', 'The trading worker reports that trading is disabled.', 'Trading paused'],
  ]) {
    phase = nextPhase;
    note = nextNote;
    await page.clock.fastForward(5001);
    await expect(title).toHaveText(expected);
    await expect(countdown).toHaveCount(0);
  }
});

test('terminal filters routine Bybit price coverage pulses', async ({ page }) => {
  const partial = 'Bybit WebSocket supplied fresh prices for 1/3 open positions.';
  await setup(page, 3, () => activity({ events: [
    { at: iso(-2000), category: 'MARKET', message: partial },
    { at: iso(-3000), category: 'STATUS', message: 'Bybit WebSocket supplied fresh quotes for 0/1 open positions.' },
  ] }));
  const terminal = page.locator('#home-research-terminal');
  await expect(terminal.getByText(/Bybit WebSocket supplied fresh/)).toHaveCount(0);
});

test('terminal status follows research phase and retains protection warnings in history', async ({ page }) => {
  await page.clock.install();
  let phase='RESEARCHING', note='Research window in progress.';
  const warning = {at:iso(-1000),category:'STATUS',message:'Position protection reported partial coverage.'};
  const {errors} = await setup(page, 0, () => activity({phase,note,
    components:{worker:{label:'Trading worker',state:'CURRENT',expires_at:iso(60000)},
      protection:{label:'Position protection',state:'DEGRADED',note:'Position protection degraded.',expires_at:iso(60000)}},
    events:[warning]}));
  const terminal=page.locator('#home-research-terminal');
  await expect(terminal.getByRole('status')).toHaveText('LIVE');
  await expect(terminal.locator('#home-terminal-title')).toHaveText('Researching next trade');
  await expect(terminal.locator('li')).toContainText('Position protection reported partial coverage.');
  await expect(terminal.locator('li')).not.toContainText('Protection worker completed');
  phase='DEGRADED'; note='Trading worker reported failed live checks.';
  await page.clock.fastForward(15001);
  await expect(terminal.getByRole('status')).toHaveText('DEGRADED');
  await expect(terminal.locator('.home-terminal-note')).toHaveText(note);
  expect(errors).toEqual([]);
});

test('terminal shows observed market context when entry research is empty', async ({ page }) => {
  await setup(page, 1, () => activity(), {overview: {crypto_breadth: {
    source_at: iso(-2000), observed_at: iso(-1000), expires_at: iso(60000), tracked: 20,
    frames: {'15m': {up_pct: 10, down_pct: 90, covered: 20}},
  }}});
  const terminal = page.locator('#home-research-terminal');
  await expect(terminal.locator('li')).toHaveText(/Market context.*10% rising, 90% falling.*20\/20 instruments/);
  await page.evaluate(() => window.refreshV4Overview());
  await expect(terminal.locator('li')).toHaveCount(1);
});

test('activity display modes aggregate research, preserve safety events and retain the raw activity', async ({ page }) => {
  await page.clock.install();
  await page.emulateMedia({reducedMotion:'reduce'});
  const researchAt=Math.floor((Date.now()-120000)/900000)*900000+60000;
  const when=offset=>new Date(researchAt+offset).toISOString();
  const batchAt=when(20000), newestAt=when(45000), oldWindow=when(-960000);
  const events=[
    {at:oldWindow,category:'SCAN',message:'Market discovery evaluated a liquidity pool of 12 instruments.'},
    {at:oldWindow,category:'FILTER',message:'Asset screening shortlisted 3 instruments.'},
    {at:when(1000),category:'SCAN',message:'Market discovery evaluated a liquidity pool of 40 instruments.'},
    {at:when(2000),category:'FILTER',message:'Asset screening shortlisted 9 instruments.'},
    ...Array.from({length:6},(_,i)=>({at:when(3000+i),category:'RANK',message:`${['BTC','ETH','XRP','ADA','SOL','LINK'][i]}USDT ranked #${i+1} · ${i%2?'SHORT':'LONG'} research bias · opportunity score ${90-i}.`})),
    {at:batchAt,category:'ANALYSIS',message:'Calculated EMA, RSI and ATR across 6 instruments.'},
    {at:batchAt,category:'ANALYSIS',message:'Measured momentum across 6 instruments.'},
    {at:newestAt,category:'ANALYSIS',message:'Evaluated relative volume across 4 instruments.'},
    {at:batchAt,category:'ANALYSIS',message:'BTCUSDT (15m): nearest confirmed swing high above price; potential bullish breakout reference, not a confirmed breakout.'},
    {at:newestAt,category:'ANALYSIS',message:'ETHUSDT: recorded bullish RSI divergence.'},
    {at:newestAt,category:'ANALYSIS',message:'XRPUSDT: recorded trend continuation signal.'},
    {at:newestAt,category:'REJECTED',message:'ADAUSDT: Fresh Bybit pricing was unavailable.'},
    {at:newestAt,category:'REJECTED',message:'LINKUSDT: Fresh Bybit candle evidence was unavailable.'},
    {at:newestAt,category:'REJECTED',message:'BTCUSDT: AI chose NO TRADE. Confidence: low.'},
    {at:newestAt,category:'REJECTED',message:'ETHUSDT: AI chose NO TRADE. Confidence: moderate.'},
    {at:newestAt,category:'STATUS',message:'Position protection reported partial coverage.'},
    {at:when(46000),category:'STATUS',message:'Position protection reported partial coverage.'},
    {at:when(47000),category:'STATUS',message:'Position protection reported partial coverage.'},
    {at:when(48000),category:'STATUS',message:'Position protection resumed reporting current observations.'},
    {at:when(49000),category:'STATUS',message:'Trading worker unavailable.'},
    {at:when(50000),category:'STATUS',message:'Trading worker started a new slot after an interruption.'},
    {at:when(51000),category:'APPROVED',message:'BTCUSDT: Entry passed live authorisation, risk and capital checks.'},
    {at:when(52000),category:'TRADE',message:'BTCUSDT: A live entry was confirmed.'},
    {at:when(53000),category:'MARKET',message:'15m Bybit breadth shifted from rising to falling.'},
    {at:when(54000),category:'MARKET',message:'15m Bybit breadth shifted from rising to falling.'},
    {at:when(55000),category:'MARKET',message:'15m Bybit breadth shifted from falling to balanced.'},
  ];
  let reply=activity({events:[events[2]]});
  const {errors}=await setup(page,0,()=>reply);
  const terminal=page.locator('#home-research-terminal'), entries=terminal.locator('li');
  const mode=name=>terminal.getByRole('button',{name,exact:true});
  await expect(mode('Summary')).toHaveAttribute('aria-pressed','true');
  await expect(terminal).toContainText('Discovery and liquidity screening evaluated 40 instruments.');
  reply=activity({events});
  await page.clock.fastForward(15001);
  await expect(terminal).toContainText('shortlisted 9.');
  const discoveryRows=terminal.locator('li').filter({hasText:'Discovery and liquidity screening'});
  await expect(discoveryRows).toHaveCount(2);
  await expect(discoveryRows.filter({hasText:'evaluated 12 instruments; shortlisted 3'})).toHaveCount(1);
  await expect(discoveryRows.filter({hasText:'evaluated 40 instruments; shortlisted 9'})).toHaveCount(1);
  await expect(terminal).toContainText('Discovery and liquidity screening evaluated 40 instruments; shortlisted 9.');
  await expect(terminal).toContainText('Top opportunities: #1 BTCUSDT LONG · opportunity score 90 · #2 ETHUSDT SHORT · opportunity score 89 · #3 XRPUSDT LONG · opportunity score 88 · #4 ADAUSDT SHORT · opportunity score 87 · #5 SOLUSDT LONG · opportunity score 86.');
  await expect(terminal).not.toContainText('#6 LINKUSDT');
  await expect(terminal).toContainText('Technical research batch completed: 6 instruments; Calculated EMA, RSI and ATR across 6 instruments, Measured momentum across 6 instruments.');
  await expect(terminal).toContainText('Technical research batch completed: 4 instruments; Evaluated relative volume across 4 instruments.');
  await expect(terminal).toContainText('Potential breakout references are not confirmed signals.');
  await expect(terminal).toContainText('Excluded 2 candidates because required evidence was unavailable: ADAUSDT, LINKUSDT.');
  await expect(terminal).toContainText('2 NO TRADE assessments summarized; confidence: moderate 1, low 1.');
  const protectionRows=entries.filter({hasText:'Position protection reported partial coverage.'});
  await expect(protectionRows).toHaveCount(1);
  await expect(protectionRows).toContainText('(repeated 3 times).');
  await expect(terminal).toContainText('Trading worker unavailable.');
  await expect(terminal).toContainText('Trading worker started a new slot after an interruption.');
  await expect(terminal).toContainText('BTCUSDT: A live entry was confirmed.');
  await expect(terminal).toContainText('rising to falling');
  await expect(terminal).toContainText('falling to balanced');
  const stamps=await entries.evaluateAll(nodes=>nodes.map(node=>Date.parse(node.querySelector('time').dateTime)));
  expect(stamps).toEqual([...stamps].sort((a,b)=>b-a),'activity is displayed in descending chronological order');

  reply=activity({events,note:'Replay received.'});
  await page.clock.fastForward(15001);
  await expect(terminal.locator('.home-terminal-note')).toContainText('Replay received');
  await expect(protectionRows).toHaveCount(1);
  await expect(protectionRows).toContainText('(repeated 3 times).');

  await mode('Detailed').click();
  await expect(terminal).toContainText('BTCUSDT ranked #1');
  await expect(protectionRows).toHaveCount(1);
  await expect(protectionRows).toContainText('(repeated 3 times).');
  await mode('All Activity').click();
  await expect(terminal).toContainText('LINKUSDT ranked #6');
  await expect(protectionRows).toHaveCount(3);
  expect(new Set(await protectionRows.locator('time').evaluateAll(nodes=>nodes.map(node=>node.dateTime))).size).toBe(3);
  await expect(entries).toHaveCount(events.length);
  expect(await page.evaluate(()=>localStorage.getItem('rrr.home.research-activity-mode.v1'))).toBe('all');
  await page.reload();
  await expect(mode('All Activity')).toHaveAttribute('aria-pressed','true');
  await expect(terminal).toContainText('Trading worker unavailable.');
  expect(errors).toEqual([]);
});

test('terminal animates new batches, follows new lines and preserves the reading position', async ({ page }) => {
  await page.clock.install();
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.addInitScript(() => {
    window.researchAnimations = 0;
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      if (this.classList.contains('home-terminal-content')) window.researchAnimations++;
      return animate.apply(this, args);
    };
  });
  const firstAt = iso(-120000);
  const event = (index, at) => ({ at, category: 'TECHNICAL', message: `Saved technical evidence for fixture ${index}.` });
  const initial = Array.from({ length: 18 }, (_, index) => event(index, firstAt));
  const html = '<img src=x onerror=alert(1)>';
  let reply = activity({ poll_interval_seconds: 5, events: [...initial, initial[0], { at: firstAt, category: 'PRIVATE', message: 'private-reason' },
    { at: firstAt, category: 'REJECTED', message: html }] });
  const { errors } = await setup(page, 1, () => reply);
  const terminal = page.locator('#home-research-terminal');
  const status = terminal.getByRole('status');
  const entries = terminal.locator('li');
  const viewport = terminal.getByRole('region');
  const scrollTop = () => viewport.evaluate(node => node.scrollTop);
  const readingPosition = () => viewport.evaluate(node => {
    const row = [...node.querySelectorAll('li')].find(entry => entry.offsetTop + entry.offsetHeight > node.scrollTop);
    return { text: row.textContent, offset: row.offsetTop - node.scrollTop };
  });
  await expect(status).toHaveText('LIVE');
  await expect(terminal).toContainText(/Next AI analysis in 0[23]:\d{2}/);
  await expect(entries).toHaveCount(19);
  await expect(terminal).toContainText(html);
  await expect(terminal.locator('img')).toHaveCount(0);
  await expect(terminal).not.toContainText('private-reason');
  await expect.poll(scrollTop).toBe(0);
  expect(await page.evaluate(() => window.researchAnimations)).toBe(0);
  expect(await viewport.evaluate(node => getComputedStyle(node).scrollbarColor)).toBe('rgba(0, 0, 0, 0) rgba(0, 0, 0, 0)');
  await terminal.getByRole('button',{name:'All Activity'}).click();

  const batch = [{ ...event(20, iso(-60000)), completed: true },
    event(18, iso(-62000)), event(19, iso(-61000))];
  reply = activity({ phase: 'RESEARCHING', note: 'Research window in progress.', next_assessment_at: null,
    events: [...batch, batch[0]] });
  await page.clock.fastForward(5001);
  await expect(terminal.locator('#home-terminal-title')).toHaveText('Researching next trade');
  await expect(entries).toHaveCount(22);
  await expect(entries.nth(0)).toContainText('fixture 20');
  await expect(entries.nth(1)).toContainText('fixture 19');
  await expect(entries.nth(2)).toContainText('fixture 18');
  await expect(entries.first().locator('.home-terminal-check')).toBeVisible();
  await expect.poll(scrollTop).toBe(0);
  expect(await page.evaluate(() => window.researchAnimations)).toBe(3);

  await viewport.evaluate(node => {
    node.dispatchEvent(new WheelEvent('wheel', {deltaY: 100}));
    node.scrollTop = 72;
  });
  await expect(viewport).toHaveClass(/is-scrolling/);
  const previousReadingPosition = await readingPosition();
  const newLine = { at: iso(-30000), category: 'POSITION', message: 'ETHUSDT: AI position review recorded HOLD.' };
  reply = activity({ phase: 'RESEARCHING', note:'Research window in progress.', components: {
    websocket: { label: 'Bybit WebSocket', state: 'DEGRADED', expires_at: iso(60000) },
    positions: { label: 'Position monitoring', state: 'CURRENT', expires_at: iso(60000) },
  }, events: [...batch, newLine] });
  await page.clock.fastForward(15001);
  await expect(status).toHaveText('LIVE');
  await expect(terminal.locator('#home-terminal-title')).toHaveText('Researching next trade');
  await expect(entries.first()).toContainText('ETHUSDT');
  expect(await readingPosition()).toEqual(previousReadingPosition);
  expect(await page.evaluate(() => window.researchAnimations)).toBe(4);

  reply = activity({ expires_at: iso(1500), events: [newLine] });
  await page.clock.fastForward(15001);
  await expect(status).toHaveText('LIVE');
  await page.clock.fastForward(2000);
  await expect(status).toHaveText('STALE');
  await expect(entries).toHaveCount(23);
  expect(errors).toEqual([]);
});

test('summary updates stay in place while new summary entries animate', async ({page}) => {
  await page.clock.install();
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.addInitScript(() => {
    window.researchAnimations=0;
    const animate=Element.prototype.animate;
    Element.prototype.animate=function(...args){
      if(this.classList.contains('home-terminal-content')) window.researchAnimations++;
      return animate.apply(this,args);
    };
  });
  const windowStart=Math.floor((Date.now()-30000)/900000)*900000;
  const when=offset=>new Date(windowStart+offset).toISOString();
  const discovery={at:when(1000),category:'SCAN',message:'Market discovery evaluated a liquidity pool of 10 instruments.'};
  let reply=activity({poll_interval_seconds:5,events:[discovery]});
  await setup(page,0,()=>reply);
  const terminal=page.locator('#home-research-terminal');
  const discoveryRow=terminal.locator('li').filter({hasText:'Discovery and liquidity screening'});
  await expect(discoveryRow).toHaveCount(1);
  await discoveryRow.evaluate(node=>{window.originalDiscoveryRow=node;});
  reply=activity({poll_interval_seconds:5,events:[discovery,
    {at:when(5000),category:'FILTER',message:'Asset screening shortlisted 4 instruments.'}]});
  await page.clock.fastForward(5001);
  await expect(discoveryRow).toContainText('shortlisted 4');
  expect(await discoveryRow.evaluate(node=>node===window.originalDiscoveryRow)).toBeTruthy();
  expect(await page.evaluate(()=>window.researchAnimations)).toBe(0);
  reply=activity({poll_interval_seconds:5,events:[discovery,
    {at:when(5000),category:'FILTER',message:'Asset screening shortlisted 4 instruments.'},
    {at:when(7000),category:'STATUS',message:'Trading worker unavailable.'}]});
  await page.clock.fastForward(5001);
  await expect(terminal).toContainText('Trading worker unavailable.');
  expect(await page.evaluate(()=>window.researchAnimations)).toBe(1);
  expect(await discoveryRow.evaluate(node=>node.isConnected)).toBeTruthy();
});

test('terminal follows verified fills and closures without recreating its history', async ({ page }) => {
  await page.clock.install();
  let observed = Date.now() - 20000;
  let inventory = [position('BTC', 0)];
  const configuration = { limit: 3, inventory: () => ({
    as_of: new Date(observed).toISOString(), items: inventory,
  }) };
  const history = Array.from({ length: 16 }, (_, index) => ({
    at: iso(-60000), category: 'RANKING', message: `Saved candidate ranking from the assessment window, record ${index}.`,
  }));
  const { errors, terminalRequests } = await setup(page, 1, () => activity({ events: history }), configuration);
  const grid = page.locator('#home-position-list');
  const terminal = grid.locator('.home-research-terminal');
  const viewport = terminal.getByRole('region');
  const notice = terminal.getByText('TRADE EXECUTED');
  const cards = grid.locator('.home-position');
  const refresh = () => page.evaluate(() => window.refreshV4Overview());
  await expect(terminal.locator('li')).toHaveCount(16);
  await viewport.evaluate(node => {
    node.scrollTop = 120;
    window.originalTerminal = node.closest('.home-research-terminal');
  });
  const oldScroll = await viewport.evaluate(node => node.scrollTop);
  expect(oldScroll).toBeGreaterThan(0);
  const add = (symbol, authority) => {
    observed += 2000;
    inventory = [...inventory, {
      ...position(symbol, inventory.length),
      entry_authority: authority,
      entered_at: new Date(observed - 1000).toISOString(),
    }];
  };
  add('ETH', 'SOL');
  await refresh();
  await expect(notice).toBeVisible();
  await expect(cards).toHaveCount(1);
  await page.clock.fastForward(1500);
  await expect(cards).toHaveCount(2);
  await expect(notice).toBeHidden();
  await expect(grid.locator(':scope > article:visible').last()).toHaveAttribute('id', 'home-research-terminal');
  await expect.poll(() => terminal.evaluate(node => node.getAnimations().length)).toBe(0);
  const width = await bounds(grid);
  const moved = await bounds(terminal);
  near(moved.x + moved.width / 2, width.x + width.width / 2);
  expect(await viewport.evaluate(node => node.scrollTop)).toBe(oldScroll);
  expect(await page.evaluate(() => document.querySelector('#home-research-terminal') === window.originalTerminal)).toBeTruthy();
  expect(terminalRequests).toEqual(['GET']);

  add('SOL', 'SOL');
  await refresh();
  await expect(notice).toBeVisible();
  await page.clock.fastForward(1500);
  await expect(cards).toHaveCount(3);
  await expect(terminal).toBeVisible();
  await expect(terminal).toHaveCount(1);
  await expect(terminal.locator('li')).toHaveCount(16);
  await expect.poll(() => terminal.evaluate(node => node.getAnimations().length)).toBe(0);
  const last = await bounds(cards.last());
  const nextSlot = await bounds(terminal);
  near(last.y, nextSlot.y);
  expect(nextSlot.x).toBeGreaterThan(last.x);

  observed += 2000;
  inventory = inventory.slice(0, 1);
  await refresh();
  await expect(cards).toHaveCount(1);
  await expect(terminal).toBeVisible();
  await expect(notice).toBeHidden();
  await expect(terminal.locator('li')).toHaveCount(16);
  expect(terminalRequests).toEqual(['GET']);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  add('ONDO', 'MANUAL');
  await refresh();
  await expect(notice).toBeVisible();
  await page.clock.fastForward(1500);
  await expect(cards).toHaveCount(2);
  await expect.poll(() => terminal.evaluate(node => node.getAnimations({ subtree: true }).length)).toBe(0);
  expect(await page.evaluate(() => document.querySelector('#home-research-terminal') === window.originalTerminal)).toBeTruthy();
  expect(terminalRequests).toEqual(['GET']);
  expect(errors).toEqual([]);
});

test('terminal restores the latest 100 rows across an outage and a browser refresh', async ({ page }) => {
  await page.clock.install();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const origin = Date.now() - 120000;
  const event = index => ({ at: new Date(origin + index * 100).toISOString(),
    category: 'ANALYSIS', message: `Recorded indicator fixture ${index}.` });
  let reply = activity({ events: Array.from({ length: 100 }, (_, index) => event(index)) });
  const { errors } = await setup(page, 2, () => reply, { limit: 2 });
  const terminal = page.locator('#home-research-terminal');
  const entries = terminal.locator('li');
  const status = terminal.getByRole('status');
  await expect(terminal).toBeVisible();
  await expect(entries).toHaveCount(100);
  await expect(entries.last()).toContainText('fixture 0.');
  reply = activity({ events: [event(99), event(100), event(101), event(100)] });
  await page.clock.fastForward(15001);
  await expect(entries.first()).toContainText('fixture 101.');
  await expect(entries.last()).toContainText('fixture 2.');
  await expect(entries).toHaveCount(100);
  await expect.poll(() => terminal.evaluate(node => node.getAnimations({ subtree: true }).length)).toBe(0);
  reply = 503;
  await page.clock.fastForward(15001);
  await expect(status).toHaveText('UNAVAILABLE');
  await expect(terminal).toContainText('Showing last recorded events');
  await page.reload();
  await expect(status).toHaveText('UNAVAILABLE');
  await expect(entries).toHaveCount(100);
  await expect(entries.first()).toContainText('fixture 101.');
  reply = activity({ events: [event(101), event(102)] });
  await page.clock.fastForward(30001);
  await expect(status).toHaveText('LIVE');
  await expect(entries.last()).toContainText('fixture 3.');
  await expect(entries.first()).toContainText('fixture 102.');
  expect(errors).toEqual([]);
});
