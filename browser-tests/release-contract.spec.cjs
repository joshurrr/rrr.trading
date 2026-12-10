const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
test('actual Python route responses drive shared theme UI',async({page})=>{
 test.skip(!fs.existsSync('.runtime/stage5-contract.json'),'Generate the synthetic ASGI fixture with test_release_contract first.');
 const payload=JSON.parse(fs.readFileSync('.runtime/stage5-contract.json','utf8'));
 await page.clock.install({time:Date.parse(payload.asset.served_at)});
 // The retained October export predates the significance field. Use the current
 // Python fixture's declared HIGH significance when replaying that export.
 const legacyAsset=structuredClone(payload.asset);
 const needsSignificance=payload.asset.themes.some(theme=>!theme.significance);
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://v4.rrr.trading/v4/intelligence*',r=>{const u=new URL(r.request().url());return r.fulfill({json:payload[u.searchParams.has('theme_id')?'history':u.searchParams.has('asset')?'asset':'shared']});});
 await page.goto('/evolving-intelligence.js');await page.setContent('<main><div id="themes"></div></main>');
 await page.addStyleTag({path:'evolving-intelligence.css'});await page.addScriptTag({path:'evolving-intelligence.js'});
 const mount=()=>page.evaluate(()=>EvolvingIntelligence.mount(document.getElementById('themes'),{asset:'ETHUSDT'}));
 await mount();
 if(needsSignificance){
  await expect(page.locator('#themes')).toContainText('No current validated ETH news themes.');
  expect(legacyAsset.themes.every(theme=>!theme.significance)).toBe(true);
  payload.asset.themes=legacyAsset.themes.map(theme=>({...theme,significance:'HIGH'}));
  await mount();
 }
 const card=page.locator('.evolving-theme');await expect(card).toHaveCount(1);await card.locator('>summary').click();
 await expect(card).toContainText('Deposit-rule fix reported.');await expect(card).toContainText('Hoodi activation postponed.');await expect(card).toContainText('Has Hoodi activation resumed?');
 await card.getByText('Development timeline',{exact:true}).click();await expect(card.locator('ol li')).toHaveCount(2);
 await expect(card.locator('ol li').last()).toContainText('PARTIAL');
 await card.locator('ol li').first().getByText('Sources for this revision',{exact:true}).click();
 await expect(card.locator('ol li').first().getByRole('link').first()).toHaveAttribute('href',[...payload.history.history].sort((a,b)=>Date.parse(a.latest_development_at)-Date.parse(b.latest_development_at))[0].sources[0].reference);
 await page.route('https://stream.radiorrr.com/**',r=>r.abort());
 await page.goto('/news/');
 const news=page.locator('#theme-list .news-theme');
 await expect(news).toHaveCount(1);
 await expect(news).toContainText('Liquidity conditions');
 await expect(news).not.toContainText('Glamsterdam');
 expect(errors).toEqual([]);
});
