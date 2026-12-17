const { chromium } = require('playwright');
const assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({headless:true,channel:'msedge'});
  try {
    const page = await browser.newPage();
    await page.route('https://api.rrr.trading/**', r=>r.fulfill({status:503,body:'Unavailable'}));
    await page.route('https://stream.radiorrr.com/**', r=>r.abort());
    for (const [url,key] of [['/','crypto'],['/markets/?market=equities','equities'],['/markets/?market=commodities','commodities'],['/markets/?market=fx','fx']]) {
      await page.goto('http://localhost:8765'+url);
      const nav=page.locator('.operating-modes');
      await nav.waitFor();
      assert.deepEqual((await nav.locator('.mode-button > span').allTextContents()).map(t=>t.trim()),['CRYPTO','STOCKS','COMMODITIES','FX']);
      assert.equal(await nav.locator('[aria-current="page"]').getAttribute('data-page'),key);
      for(const width of [1440,1024,901,768,390,320]) {
        await page.setViewportSize({width,height:900});
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),url+' overflow '+width);
      }
    }
    console.log('PASS: shared market navigation and responsive widths.');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
