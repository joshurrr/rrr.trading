const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const source=name=>fs.readFileSync(require('node:path').join(__dirname,'..',name),'utf8');

test('crypto and stock breadth stay independent at desktop and mobile widths',async({page},testInfo)=>{
 const pulse=source('index.html').match(/<section id="home-market-pulse"[\s\S]*?<\/section>/)[0];
 await page.setContent(`<body id="home"><main id="v4-overview"><div class="home-market-strip"><div id="home-market-cards"></div>${pulse}</div></main></body>`);
 await page.addStyleTag({content:source('style.css')});
 await page.addStyleTag({content:source('homepage-redesign-dashboard.css')});
 await page.addScriptTag({content:source('homepage-redesign-dashboard.js')});
 await page.evaluate(()=>{
   const now=Date.now(),iso=t=>new Date(t).toISOString();
   const clocks={source_at:iso(now-1000),observed_at:iso(now-500),expires_at:iso(now+60000)};
   const stock={version:'bybit-stock-breadth-v1',universe:'bybit_listed_equity_perpetual_subset',
     status:'PARTIAL',...clocks,price_freshness:'UNKNOWN',session:{state:'REGULAR'},
     frames:{'24h':{eligible:5,covered:4,advancing:2,declining:1,unchanged:1}},
     sector_breadth:{status:'UNAVAILABLE'},moving_average:{status:'UNAVAILABLE'}};
   const cryptoFrame={tracked:200,valid:200,bullish:80,bearish:110,neutral:10,status:'AVAILABLE',source_at:clocks.source_at};
   const overview={breadth:{state:'CURRENT',health:'AVAILABLE',...clocks,
     values:{rising_24h_pct:75,falling_24h_pct:25,assets_included:4}},stock_breadth:stock,
     sampled_breadth:{...clocks,frames:Object.fromEntries(['5m','15m','1h','4h'].map(key=>[key,cryptoFrame]))}};
   window.deliver=(value)=>{overview.stock_breadth=value;window.dispatchEvent(new CustomEvent(
     'rrr-v4-home-position-snapshot',{detail:{data:{version:'live-read-api-v1',mode:'bybit_live',served_at:iso(now),overview},
       diagnostics:{estimated_server_time_ms:now}}}));};
   window.deliver(stock);
 });
 const crypto=page.getByRole('button',{name:'Crypto Breadth'}),stock=page.getByRole('button',{name:'Stock Breadth'});
 const panel=page.locator('.home-breadth-panel');
 async function checkHeaderLayout(columns){
   const layout=await page.locator('.home-pulse-header').evaluate(header=>{
     const rect=el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom};};
     return {columns:getComputedStyle(header).gridTemplateColumns.split(' ').length,
       children:[...header.children].map(rect),overflow:header.scrollWidth>header.clientWidth};
   });
   expect(layout.columns).toBe(columns);
   expect(layout.overflow).toBe(false);
   const [brand,daily,condition]=layout.children;
   if(columns===3){
     expect(brand.right).toBeLessThan(daily.left);
     expect(daily.right).toBeLessThan(condition.left);
     expect(Math.max(brand.top,daily.top,condition.top)).toBeLessThan(Math.min(brand.bottom,daily.bottom,condition.bottom));
   }else if(columns===2){
     expect(brand.right).toBeLessThan(daily.left);
     expect(condition.top).toBeGreaterThanOrEqual(Math.max(brand.bottom,daily.bottom));
   }else{
     expect(daily.top).toBeGreaterThan(brand.bottom);
     expect(condition.top).toBeGreaterThan(daily.bottom);
   }
 }
 async function checkBorder(active,inactive,screenshot){
   await expect(active).toHaveAttribute('aria-pressed','true');
   await expect(inactive).toHaveAttribute('aria-pressed','false');
   const panelBox=await panel.boundingBox(),activeBox=await active.boundingBox(),inactiveBox=await inactive.boundingBox();
   expect(Math.abs(activeBox.y+activeBox.height-panelBox.y)).toBeLessThanOrEqual(1);
   expect(inactiveBox.y+inactiveBox.height).toBeLessThanOrEqual(panelBox.y+1);
   await expect(panel).toHaveCSS('border-top-color','rgb(51, 221, 244)');
   await expect(active).toHaveCSS('border-bottom-width','0px');
   expect(await active.evaluate(el=>getComputedStyle(el,'::after').backgroundColor)).toBe('rgb(16, 56, 70)');
   expect(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
   await page.locator('#home-market-pulse').screenshot({path:testInfo.outputPath(screenshot)});
 }
 await expect(crypto).toHaveAttribute('aria-pressed','true');
 await expect(page.locator('#home-pulse-daily')).toContainText('75% Bullish');
 await page.setViewportSize({width:1440,height:1000});
 await checkHeaderLayout(3);
 await checkBorder(crypto,stock,'crypto-desktop.png');
 await stock.click();
 await expect(stock).toHaveAttribute('aria-pressed','true');
 await expect(page.locator('#home-pulse-daily')).toContainText('50% Advancing');
 await expect(page.locator('#home-pulse-coverage')).toContainText('4/5 covered');
 await expect(page.locator('#home-pulse-summary')).toContainText('REGULAR');
 await checkHeaderLayout(2);
 await checkBorder(stock,crypto,'stock-desktop.png');
 await page.setViewportSize({width:320,height:800});
 expect(await page.locator('#home-market-pulse').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
 await checkHeaderLayout(1);
 await checkBorder(stock,crypto,'stock-mobile.png');
 await page.evaluate(()=>window.deliver(null));
 await expect(page.locator('#home-pulse-daily')).toContainText('50% Advancing');
 await expect(page.locator('#home-pulse-source')).toContainText('Bybit stock perpetuals');
 await crypto.click();
 await expect(page.locator('#home-pulse-daily')).toContainText('75% Bullish');
 await checkHeaderLayout(1);
 await checkBorder(crypto,stock,'crypto-mobile.png');
});
