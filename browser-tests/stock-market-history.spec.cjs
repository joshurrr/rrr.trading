const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const path=require('node:path');
const source=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');

test('stock charts and momentum use verified history at desktop and mobile widths',async({page})=>{
 const html=source('markets/index.html');
 const start=html.indexOf('<div id="stock-breadth-host"');
 const end=html.indexOf('<section class="market-panel" id="generic-breadth"',start);
 await page.setContent(html.slice(start,end).replace(' hidden>','>'));
 await page.addStyleTag({content:source('homepage-redesign-dashboard.css')});
 await page.addStyleTag({content:source('market-dashboard.css')});
 await page.addScriptTag({content:source('homepage-redesign-dashboard.js')});
 await page.addScriptTag({content:source('stock-breadth-panel.js')});
 await page.evaluate(()=>{
   const now=Date.now(), end=Math.floor(now/900000)*900000, iso=t=>new Date(t).toISOString();
   const ids=['QQQUSDT','SPYUSDT'];
   const catalogue={assets:ids.map(instrument_id=>({instrument_id,asset_class:'EQUITY_ETFS',price:100,change_24h_pct:1}))};
   const history=Object.fromEntries(ids.map(symbol=>[symbol,{symbol,source:'bybit',state:'CURRENT',
     interval_seconds:900,source_at:iso(end),expires_at:iso(end+1020000),
     points:Array.from({length:96},(_,i)=>[end/1000-(95-i)*900,100+i/10])}]));
   const frame={eligible:5,covered:4,advancing:2,declining:1,unchanged:1,status:'PARTIAL',
     source_at:iso(now-1000),baseline_at:iso(now-301000)};
   const stock={version:'bybit-stock-breadth-v1',universe:'bybit_listed_equity_perpetual_subset',
     status:'PARTIAL',source_at:iso(now-1000),observed_at:iso(now-500),expires_at:iso(now+60000),
     frames:{'24h':frame,'5m':frame,'15m':{...frame,baseline_at:iso(now-901000)},
       '1h':{...frame,baseline_at:iso(now-3601000)},'4h':{...frame,baseline_at:iso(now-14401000)}}};
   window.draw=(mode)=>{
     const h=structuredClone(history), s=structuredClone(stock);
     if(mode==='partial'){h.QQQUSDT.state='PARTIAL';s.frames['5m'].status='WARMING_UP';}
     if(mode==='stale'){h.SPYUSDT.state='STALE';s.status='STALE';}
     window.StockBreadthPanel.render(s,now,catalogue,true,h);
   };
   window.draw('current');
 });
 await expect(page.locator('#stock-tickers .home-coin-sparkline svg')).toHaveCount(2);
 await expect(page.locator('#home-pulse-frames .home-pulse-frame')).toHaveCount(4);
 await expect(page.locator('#home-pulse-frames')).toContainText('4/5 covered');
 for(const width of [1440,320]){
   await page.setViewportSize({width,height:900});
   expect(await page.locator('#home-pulse-frames').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
 }
 await page.evaluate(()=>window.draw('partial'));
 await expect(page.locator('#stock-tickers .home-coin-sparkline svg')).toHaveCount(1);
 await expect(page.locator('#home-pulse-frames')).toContainText('Building ticker history');
 await page.evaluate(()=>window.draw('stale'));
 await expect(page.locator('#home-pulse-condition-title')).toHaveText('Stock breadth stale');
 await expect(page.locator('#stock-tickers .home-coin-sparkline svg')).toHaveCount(1);
});
