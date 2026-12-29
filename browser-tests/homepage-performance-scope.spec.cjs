const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const path=require('node:path');

test('homepage performance scopes render account evidence and fit desktop/mobile',async({page},testInfo)=>{
 const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
 const section=html.match(/<section id="home-trading-performance"[\s\S]*?<\/section>/)?.[0];
 expect(section).toBeTruthy();
 await page.setContent(`<body id="home"><div id="v4-overview">${section}</div></body>`);
 for(const stylesheet of ['style.css','homepage-dashboard.css','homepage-seamless-1200.css','v4-overview.css','homepage-performance.css'])
  await page.addStyleTag({content:fs.readFileSync(path.join(__dirname,'..',stylesheet),'utf8')});
 await page.addScriptTag({path:path.join(__dirname,'..','homepage-performance.js')});
 await page.evaluate(()=>{
  const now=Date.now(),at=new Date(now).toISOString(),end=new Date(now+60000).toISOString();
  const money=(net,realized,funding,fees,closed,wins)=>({net,realized,funding,fees,closed,wins});
  const data={version:'live-read-api-v1',mode:'bybit_live',served_at:at,completed_trades:{availability:'AVAILABLE',as_of:at,expires_at:end,items:[],
   account_performance:{version:'bybit-account-performance-v1',availability:'AVAILABLE',as_of:at,
    scopes:{ACCOUNT_WIDE:money('8.5','9.5','-1','1.5',3,2),AI_ORIGIN:money('-2','-1.5','-.5','.5',1,0),
     MANUAL_ORIGIN:money('12','12.25','-.25','1',2,2),MIXED_UNATTRIBUTED:money('-1.5','-1.25','-.25','0',0,0)},
    attribution_remainder:{net:'-1.5'}}},
   open_positions:{availability:'AVAILABLE',inventory_availability:'AVAILABLE',verified_inventory:true,as_of:at,expires_at:end,items:[
    {entry_authority:'SOL',side:'LONG',financials:{estimated_net_pnl_usdt:'-1.25'}},
    {entry_authority:'MANUAL',side:'SHORT',financials:{estimated_net_pnl_usdt:'3.5'}}]}};
  window.dispatchEvent(new CustomEvent('rrr-v4-home-position-snapshot',{detail:{data}}));
 });
 await expect(page.locator('#home-performance-title')).toHaveText('Trading Performance');
 await expect(page.locator('#performance-net')).toHaveText('+8.50 USDT');
 await expect(page.locator('#performance-win-rate')).toHaveText('66.7%');
 await expect(page.locator('#performance-positions')).toHaveText('2 Active');
 await expect(page.locator('#performance-closed')).toHaveText('3');
 await expect(page.locator('#performance-fees')).toHaveText('1.50 USDT');
 await expect(page.locator('#performance-open')).toHaveText('+2.25 USDT');
 await expect(page.locator('#performance-attribution-note')).toContainText('Mixed / unattributed');
 await page.screenshot({path:testInfo.outputPath('performance-desktop.png'),fullPage:false});
 await page.getByRole('tab',{name:'AI Trading'}).click();
 await expect(page.locator('#performance-net')).toHaveText('-2.00 USDT');
 await expect(page.locator('#performance-open')).toHaveText('-1.25 USDT');
 await expect(page.locator('#performance-win-rate')).toHaveText('0.0%');
 await expect(page.locator('#performance-positions')).toHaveText('1 Active');
 await expect(page.locator('#performance-closed')).toHaveText('1');
 await expect(page.locator('#performance-fees')).toHaveText('0.50 USDT');
 await page.keyboard.press('ArrowRight');
 await expect(page.getByRole('tab',{name:'Manual Trading'})).toHaveAttribute('aria-selected','true');
 await page.getByRole('tab',{name:'Manual Trading'}).click();
 await expect(page.locator('#performance-net')).toHaveText('+12.00 USDT');
 await expect(page.locator('#performance-open')).toHaveText('+3.50 USDT');
 await expect(page.locator('#performance-win-rate')).toHaveText('100.0%');
 await expect(page.locator('#performance-positions')).toHaveText('1 Active');
 await expect(page.locator('#performance-closed')).toHaveText('2');
 await expect(page.locator('#performance-fees')).toHaveText('1.00 USDT');
 await page.setViewportSize({width:375,height:812});
 await expect(page.locator('#performance-closed')).toBeVisible();
 const columns=await page.locator('.home-performance-strip').evaluate(node=>getComputedStyle(node).gridTemplateColumns.split(' ').length);
 expect(columns).toBe(2);
 await page.screenshot({path:testInfo.outputPath('performance-mobile.png'),fullPage:false});
});
