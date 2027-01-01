const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const path = require('node:path');

(async () => {
  const browser = await chromium.launch({channel:'msedge',headless:true});
  try {
    const page = await browser.newPage();
    await page.setContent('<article id="home-research-terminal"><span class="home-terminal-status"></span><h3 id="home-terminal-title"></h3><div class="home-terminal-credit-banner" hidden><strong>API CREDITS EXHAUSTED</strong><span>AI assessments unavailable. Top up API credits.</span><span>Automatic recovery will be attempted.</span></div><div class="home-terminal-viewport"><ol class="home-terminal-events"></ol></div><p class="home-terminal-empty"></p></article>');
    await page.evaluate(() => {
      window.matchMedia = () => ({matches:true});
      window.fetch = async () => new Response(JSON.stringify(window.telemetry));
    });
    const now = Date.now();
    const at = offset => new Date(now + offset).toISOString();
    const telemetry = {version:'live-research-activity-v1',mode:'bybit_live',read_only:true,availability:'CURRENT',
      served_at:at(0),expires_at:at(60000),poll_interval_seconds:15,phase:'RESEARCHING',
      assessment_windows:{worker_available:true,positions_expires_at:at(60000),open_positions:3,
        entry:{state:'RUNNING',observed_at:at(-1000),active_until:at(30000),eligible:1},
        position_review:{state:'WAITING',observed_at:at(-1000),active_until:at(30000),eligible:0}},
      events:[
        {at:at(-2000),category:'FILTER',message:'Entry window · Entry deferred because position capacity was reached.'},
        {at:at(-1000),category:'STATUS',message:'Entry deferred because position capacity was reached.'},
        {at:at(0),category:'FILTER',message:'Entry window · Entry deferred because position capacity was reached.'},
      ]};
    await page.evaluate(value => {window.telemetry=value;}, telemetry);
    await page.addScriptTag({path:path.join(__dirname,'homepage-research-terminal.js')});
    const snapshot = {version:'live-read-api-v1',mode:'bybit_live',served_at:at(0),
      open_positions:{availability:'AVAILABLE',verified_inventory:true,as_of:at(-1000),expires_at:at(60000),items:[{}, {}]},
      entry_capacity:{version:'live-entry-capacity-v1',availability:'CURRENT',position_limit:3,
        occupied_slots:2,reserved_slots:0,available_slots:1,as_of:at(-1000),expires_at:at(60000)}};
    const publish = () => page.evaluate(data => window.dispatchEvent(new CustomEvent('rrr-v4-home-position-snapshot',{detail:{data}})), snapshot);
    await publish();
    await page.waitForFunction(()=>document.querySelector('#home-terminal-title').textContent === 'AI researching next trade – 1 slot available');
    assert.equal(await page.locator('.home-terminal-status').textContent(),'LIVE');

    snapshot.entry_capacity={...snapshot.entry_capacity,occupied_slots:1,available_slots:2};
    snapshot.open_positions.items=[{}];
    await publish();
    await page.waitForFunction(()=>document.querySelector('#home-terminal-title').textContent === 'AI researching next trade – 2 slots available');

    snapshot.entry_capacity={...snapshot.entry_capacity,occupied_slots:3,available_slots:0};
    snapshot.open_positions.items=[{}, {}, {}];
    await page.evaluate(() => {
      window.telemetry.assessment_windows.entry_paused=true;
      window.telemetry.assessment_windows.entry_restriction_code='MAX_POSITIONS_REACHED';
    });
    await publish();
    await page.waitForFunction(()=>document.querySelector('#home-terminal-title').textContent === 'AI monitoring – 3 of 3 positions filled');
    assert.equal(await page.locator('.home-terminal-status').textContent(),'LIVE');
    assert.deepEqual(await page.locator('.home-terminal-message').allTextContents(),['Position capacity is full or reserved. Monitoring open trades.']);

    snapshot.entry_capacity={...snapshot.entry_capacity,occupied_slots:2,reserved_slots:1};
    snapshot.open_positions.items=[{}, {}];
    await publish();
    await page.waitForFunction(()=>document.querySelector('#home-terminal-title').textContent === 'AI monitoring – 2 of 3 positions filled');

    snapshot.entry_capacity={...snapshot.entry_capacity,availability:'STALE',expires_at:at(-1)};
    await publish();
    await page.waitForFunction(()=>document.querySelector('#home-terminal-title').textContent === 'Position limit reported – checking current positions');
    assert.equal(await page.locator('.home-terminal-status').textContent(),'DEGRADED');

    snapshot.entry_capacity={version:'live-entry-capacity-v1',availability:'STALE',reason:'capacity_evidence_expired',
      position_limit:3,occupied_slots:3,inventory_as_of:at(-1000),inventory_expires_at:at(60000)};
    snapshot.open_positions.items=[{}, {}, {}];
    snapshot.open_positions.as_of=at(-1000);
    snapshot.open_positions.expires_at=at(60000);
    await publish();
    await page.waitForFunction(()=>document.querySelector('#home-terminal-title').textContent === 'AI monitoring – 3 of 3 positions filled');
    assert.equal(await page.locator('.home-terminal-status').textContent(),'LIVE');

    snapshot.open_positions.expires_at=at(-1);
    snapshot.entry_capacity.inventory_expires_at=at(-1);
    await publish();
    await page.waitForFunction(()=>document.querySelector('#home-terminal-title').textContent === 'Position limit reported – checking current positions');
    assert.equal(await page.locator('.home-terminal-status').textContent(),'DEGRADED');

    await page.evaluate(() => {window.telemetry.phase='DEGRADED';});
    await page.locator('#home-research-terminal').evaluate(node=>{node.hidden=true;node.hidden=false;});
    await page.waitForFunction(()=>document.querySelector('#home-terminal-title').textContent === 'AI monitoring delayed – entry status unknown');
    await page.evaluate(() => {window.telemetry.assessment_windows.entry_restriction_code='PROTECTION_UNAVAILABLE';});
    await page.locator('#home-research-terminal').evaluate(node=>{node.hidden=true;node.hidden=false;});
    await page.waitForFunction(()=>document.querySelector('#home-terminal-title').textContent === 'AI entries temporarily blocked');
    await page.evaluate(() => {window.telemetry.phase='DISABLED';});
    await page.locator('#home-research-terminal').evaluate(node=>{node.hidden=true;node.hidden=false;});
    await page.waitForFunction(()=>document.querySelector('#home-terminal-title').textContent === 'AI trading paused');
    await page.evaluate(() => {window.telemetry.sol_credit_balance_exhausted=true;});
    await page.locator('#home-research-terminal').evaluate(node=>{node.hidden=true;node.hidden=false;});
    await page.waitForFunction(()=>document.querySelector('.home-terminal-status').textContent === 'BLOCKED');
    assert.equal(await page.locator('.home-terminal-credit-banner').isVisible(),true);
    assert.equal(await page.locator('.home-terminal-viewport').isVisible(),true);
    assert.equal(await page.locator('#home-terminal-title').textContent(),'AI assessments blocked – automatic recovery pending');
    await page.evaluate(() => {window.telemetry.sol_credit_balance_exhausted=false;});
    await page.locator('#home-research-terminal').evaluate(node=>{node.hidden=true;node.hidden=false;});
    await page.waitForFunction(()=>document.querySelector('.home-terminal-status').textContent === 'DISABLED');
    assert.equal(await page.locator('.home-terminal-credit-banner').isVisible(),false);

    const feedPage = await browser.newPage();
    await feedPage.setContent('<article id="home-research-terminal"><span class="home-terminal-status"></span><div class="home-terminal-viewport"><ol class="home-terminal-events"></ol></div><p class="home-terminal-empty"></p><h3 id="home-terminal-title"></h3></article>');
    await feedPage.evaluate(() => {
      window.matchMedia = () => ({matches:true});
      window.fetch = async () => new Response(JSON.stringify(window.telemetry));
    });
    const activityEvents = [
      {at:at(-8000),category:'TECHNICAL',message:'DOGEUSDT: Potential bullish breakout reference detected; awaiting confirmation.'},
      {at:at(-7000),category:'TECHNICAL',message:'DOGEUSDT: Uptrend observed. Bullish momentum observed. Potential breakout reference detected; awaiting confirmation.'},
      {at:at(-6000),category:'ANALYSIS',message:'Calculated EMA, RSI and ATR across 4 instruments.'},
      {at:at(-5000),category:'NEWS',message:'SOLUSDT: No material new developments detected.'},
      {at:at(-4000),category:'MONITOR',message:'SOLUSDT: Open long position. Price below entry.'},
      {at:at(-3000),category:'AI',message:'BTCUSDT: AI assessment found no suitable entry.'},
      {at:at(-2000),category:'STATUS',message:'RRR Guardian reported partial coverage.'},
    ];
    await feedPage.evaluate(({events,served,expires}) => {
      window.telemetry={version:'live-research-activity-v1',mode:'bybit_live',read_only:true,availability:'CURRENT',
        served_at:served,expires_at:expires,poll_interval_seconds:15,phase:'RESEARCHING',events,
        assessment_windows:{worker_available:true,entry:{state:'WAITING',observed_at:served,active_until:expires,eligible:0},
          position_review:{state:'WAITING',observed_at:served,active_until:expires,eligible:0}}};
    }, {events:activityEvents,served:at(0),expires:at(60000)});
    await feedPage.addScriptTag({path:path.join(__dirname,'homepage-research-terminal.js')});
    await feedPage.waitForFunction(()=>document.querySelectorAll('.home-terminal-message').length===5);
    assert.equal(await feedPage.locator('.home-terminal-status').textContent(),'LIVE');
    assert.deepEqual(await feedPage.locator('.home-terminal-category').allTextContents(),
      ['STATUS','AI','MONITOR','NEWS','TECHNICAL']);
    assert.deepEqual(await feedPage.locator('.home-terminal-message').allTextContents(), [
      'RRR Guardian reported partial coverage.',
      'BTC: AI assessment found no suitable entry.',
      'SOLANA: Open long position. Price below entry.',
      'SOLANA: No material new developments detected.',
      'DOGE: Uptrend observed. Bullish momentum observed. Potential breakout reference detected; awaiting confirmation.',
    ]);
    assert.equal((await feedPage.locator('.home-terminal-content').allTextContents()).some(value=>/SOL AI|LUNA|GPT/i.test(value)),false);
    console.log('PASS: dynamic capacity and status handling; meaningful asset-specific technical, news, monitoring and AI wording; deduplication; legacy noise filtering; operational warning retention.');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
