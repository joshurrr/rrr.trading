const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

(async () => {
  const browser = await chromium.launch({channel:'msedge',headless:true});
  try {
    const page = await browser.newPage();
    await page.setContent('<article id="home-research-terminal"><span class="home-terminal-status"></span><div class="home-terminal-viewport"><ol class="home-terminal-events"></ol></div><p class="home-terminal-empty"></p><h3 id="home-terminal-title"></h3></article>');
    let telemetry;
    await page.evaluate(() => {
      window.matchMedia = () => ({matches:true});
      window.fetch = async () => new Response(JSON.stringify(window.telemetry));
    });
    const now = Date.now();
    const at = offset => new Date(now + offset).toISOString();
    telemetry = {version:'live-research-activity-v1',mode:'bybit_live',read_only:true,availability:'CURRENT',
      served_at:at(0),expires_at:at(60000),poll_interval_seconds:15,phase:'RESEARCHING',
      assessment_windows:{worker_available:true,positions_expires_at:at(60000),open_positions:3,
        entry:{state:'RUNNING',observed_at:at(-1000),active_until:at(30000),eligible:1},
        position_review:{state:'WAITING',observed_at:at(-1000),active_until:at(30000),eligible:0}},
      events:[0,1].map(i=>({at:at(-2000+i),category:'STATUS',message:'Entry window – Entry deferred because position capacity was reached.'}))};
    await page.evaluate(value => {window.telemetry=value;}, telemetry);
    await page.addScriptTag({path:path.join(__dirname,'homepage-research-terminal.js')});
    const snapshot = {version:'live-read-api-v1',mode:'bybit_live',served_at:at(0),position_limit:4,entry_capacity_available:true,
      open_positions:{verified_inventory:true,expires_at:at(60000),items:[{},{},{}]}};
    await page.evaluate(data => window.dispatchEvent(new CustomEvent('rrr-v4-home-position-snapshot',{detail:{data}})), snapshot);
    await page.waitForFunction(()=>document.querySelector('#home-terminal-title').textContent === 'AI researching next trade – 1 slot available');
    snapshot.position_limit=5;
    await page.evaluate(data => window.dispatchEvent(new CustomEvent('rrr-v4-home-position-snapshot',{detail:{data}})), snapshot);
    await page.waitForFunction(()=>document.querySelector('#home-terminal-title').textContent === 'AI researching next trade – 2 slots available');
    snapshot.position_limit=3;
    snapshot.entry_capacity_available=false;
    await page.evaluate(data => window.dispatchEvent(new CustomEvent('rrr-v4-home-position-snapshot',{detail:{data}})), snapshot);
    await page.waitForFunction(()=>document.querySelector('#home-terminal-title').textContent === 'AI monitoring market – all slots filled');
    assert.deepEqual(await page.locator('.home-terminal-message').allTextContents(),['All position slots filled. Awaiting next available slot.']);
    await page.evaluate(() => {window.telemetry.phase='DISABLED'; window.telemetry.assessment_windows.entry_paused=true;});
    await page.locator('#home-research-terminal').evaluate(node=>{node.hidden=true;node.hidden=false;});
    await page.waitForFunction(()=>document.querySelector('#home-terminal-title').textContent === 'AI trading paused');
    await page.locator('#home-research-terminal').evaluate(node=>{node.hidden=true;});
    console.log('PASS: capacity wording, consecutive activity deduplication, and manual pause precedence.');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
