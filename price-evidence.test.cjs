"use strict";
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('@playwright/test');
(async()=>{
 const server=http.createServer((req,res)=>{const file=path.resolve(__dirname,'.'+new URL(req.url,'http://localhost').pathname);if(!file.startsWith(__dirname+path.sep))return res.writeHead(403).end();const target=fs.existsSync(file)&&fs.statSync(file).isDirectory()?path.join(file,'index.html'):file;fs.readFile(target,(err,body)=>{if(err)return res.writeHead(404).end();res.setHeader('Content-Type',target.endsWith('.js')?'application/javascript':target.endsWith('.css')?'text/css':'text/html');res.end(body);});});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try{
  browser=await chromium.launch({headless:true,channel:'msedge'});const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],external=[];
  page.on('pageerror',e=>errors.push(e.message));
  const now=new Date().toISOString(),end=new Date(Date.now()+120000).toISOString();
  const identity={exchange:'bybit',instrument_id:'BTCUSDT',instrument_type:'linear_perpetual',quote_currency:'USDT',settle_currency:'USDT'};
  const quote={...identity,symbol:'BTCUSDT',source:'bybit',availability:'STALE',price:103.25,change_24h_pct:0,
    source_at:new Date(Date.now()-60000).toISOString(),observed_at:new Date(Date.now()-60000).toISOString(),expires_at:new Date(Date.now()-1).toISOString(),
    evidence:{ticker:{source:'bybit',reference:'https://api.bybit.com/v5/market/tickers?category=linear',observed_at:now}}};
  const input={as_of:now,snapshot:{identity,evidence:{'market.ticker':{state:'AVAILABLE',data:{price:103.25},timestamps:{timestamp:now,observed_at:now,expires_at:end},evidence:[quote.evidence.ticker]},'technical.5m':{state:'AVAILABLE',data:{return_pct:0}},'news.themes':{state:'MISSING',data:null}}},effective_freshness:{'market.ticker':'AVAILABLE'},entry_context:{equity:0},order_constraints:{max_leverage:2}};
  const row={...identity,symbol:'BTCUSDT',side:'LONG',rank:1,state:'CURRENT',observed_at:now,expires_at:end,provenance:{}};
  const shortlists=Object.fromEntries(['LONG','SHORT'].map(side=>[side,{state:'CURRENT',observed_at:now,expires_at:end,items:side==='LONG'?[row]:[]} ]));
  const universe={state:'CURRENT',observed_at:now,expires_at:end,pool_asset_count:1,assets:[{exchange:'bybit',symbol:'BTCUSDT',pair:'BTCUSDT/USDT:USDT'}]};
  const assessment={status:'OBSERVED',decision:'NO_TRADE',timestamp:now,source:'RETAINED_SOL_ENTRY_ASSESSMENT',request_key:'fixture-original',reasoning:'Verified BTC assessment',decision_input:input};
  const asset={identity,selection:row,market:{...quote,ticker_health:'STALE',ticker_observed_at:quote.source_at,ticker_expires_at:quote.expires_at,frames:{}},technical:{},luna:{status:'NOT_ASSESSED',scope:'ASSET_SPECIFIC'},sol:{status:'AVAILABLE',records:[assessment]},positions:[],trades:[]};
  const payload={version:'asset-analysis-read-v1',mode:'bybit_live',read_only:true,availability:'AVAILABLE',served_at:now,shortlists,trading_universe:universe,assets:[asset],market_prices:{BTCUSDT:quote},canonical_observations:{market_context:{market:{assets:{BTCUSDT:quote}}}},history:{items:[]}};
  const live={version:'live-read-api-v1',mode:'bybit_live',served_at:now,market_prices:{BTCUSDT:quote},open_positions:{availability:'AVAILABLE',items:[]},completed_trades:{availability:'AVAILABLE',items:[]},overview:{trading_universe:universe,interpretation:{market:{assets:{BTCUSDT:quote}}}}};
  let signalQuoteStarted,releaseQuote,analysisReply=payload;const quoteStarted=new Promise(resolve=>signalQuoteStarted=resolve);
  await page.exposeFunction('__releaseQuote',()=>releaseQuote?.());
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());if(url.pathname==='/radio-navigation.js')return route.fulfill({body:'// Isolated Analysis fixture; shell is covered separately.'});if(url.hostname==='127.0.0.1')return route.continue();if(url.hostname==='v4.rrr.trading'){
    if(url.pathname==='/v4/asset-analysis')return analysisReply?route.fulfill({json:analysisReply}):route.fulfill({status:503,json:{}});
    if(url.pathname==='/v4/live')return route.fulfill({json:live});
    if(url.pathname.startsWith('/v4/asset-candles/')||url.pathname.startsWith('/v4/open-positions'))return route.fulfill({status:503,json:{}});
    if(url.pathname==='/v4/asset-quotes/BTCUSDT'){signalQuoteStarted();await new Promise(resolve=>releaseQuote=resolve);return route.fulfill({json:{...quote,availability:'AVAILABLE',price:104.5,source_at:new Date(Date.now()+1).toISOString(),observed_at:new Date(Date.now()+1).toISOString(),expires_at:new Date(Date.now()+120000).toISOString(),mark_price:104.4}});}
    if(url.pathname==='/v4/intelligence'){await new Promise(r=>setTimeout(r,200));return route.fulfill({json:{version:'theme-intelligence-read-v1',mode:'paper',read_only:true,scope:'ASSET:BTC',availability:'AVAILABLE',themes:[]}});}
   }external.push(url.toString());return route.abort();
  });
  await page.addInitScript(()=>{const native=window.setInterval.bind(window);window.setInterval=(fn,delay,...args)=>{if(delay===30000&&fn.name==='refreshSelectedEvidence'){window.__assetEvidenceRefresh=fn;return 2147483647;}return native(fn,delay,...args);};});
  await page.goto(`http://127.0.0.1:${server.address().port}/asset-analysis/`);await page.locator('.aa-card').first().click({timeout:5000}).catch(async e=>{console.error('Fixture location:',page.url(),await page.title(),(await page.locator('body').innerText()).slice(0,200));console.error('Fixture state:',await page.locator('#asset-analysis-status').allTextContents(),errors,external);throw e;});
  const panel=page.locator('#aa-detail-panel');await page.locator('.aa-header-quote .aa-quote-price').getByText('103.25 USDT',{exact:true}).waitFor();
  await quoteStarted;assert.equal(await page.locator('.aa-header-quote .aa-quote-price').innerText(),'103.25 USDT','last verified price remains visible while refreshing');assert.match(await page.locator('.aa-header-quote').innerText(),/STALE/);
  await page.evaluate(async()=>await window.__assetEvidenceRefresh());
  assert.equal(await page.locator('.aa-header-quote .aa-quote-price').innerText(),'103.25 USDT','same-asset evidence refresh retains the verified quote');
  await page.evaluate(()=>window.__releaseQuote());
  await page.waitForFunction(()=>document.querySelector('.aa-header-quote .aa-quote-price')?.textContent.includes('104.5'));
  await page.getByRole('tab',{name:'Overview',exact:true}).click().catch(()=>{});
  await page.locator('.aa-header-quote .aa-quote-label').getByText('Last traded',{exact:true}).waitFor();
  const market=page.locator('.aa-market');await market.locator('summary').click();await page.getByText('Mark price',{exact:true}).waitFor();
  assert((await market.innerText()).includes('bybit · BTCUSDT · linear_perpetual'),'full instrument identity is retained');
  assert(!external.some(u=>u.includes('/tickers')),'Overview must not fetch separate exchange tickers');
  const canonical=panel.locator('details').filter({has:page.locator('summary').filter({hasText:'Canonical backend observations'})});
  await canonical.locator('summary').click();assert.deepEqual(JSON.parse(await canonical.locator('pre').textContent()),payload.canonical_observations);
  fs.mkdirSync(path.join(__dirname,'.runtime'),{recursive:true});await page.screenshot({path:path.join(__dirname,'.runtime/price-evidence-desktop.png')});
  await page.getByRole('tab',{name:'AI Decisions',exact:true}).click();
  const receipt=panel.locator('details').filter({has:page.locator('summary').filter({hasText:'Actual decision-time evidence'})});await receipt.locator('summary').click();assert.deepEqual(JSON.parse(await receipt.locator('pre').textContent()),input);
  await page.getByRole('tab',{name:'New Themes',exact:true}).click();
  await page.getByText('No current validated BTC news themes.',{exact:true}).waitFor();
  assert.equal(await panel.locator('.evolving-theme').count(),0,'empty current-theme response renders the current empty state');
  assert.equal(await page.locator('.aa-header-quote .aa-quote-label').innerText(),'Last traded');
  assert.equal(await page.locator('.aa-header-quote [data-quote-state]').count(),0,'same-asset refresh completes instead of leaving a REFRESHING marker');
  assert(!external.some(u=>u.includes('/paper')),'price evidence does not depend on the legacy paper endpoint');
  assert(!external.some(u=>u.includes('/tickers')),'Overview must not fetch separate exchange tickers');
  await page.getByRole('tab',{name:'AI Decisions',exact:true}).click();
  const card=panel.locator('.aa-decision-card');
  const refresh=async reply=>{analysisReply=reply;await page.evaluate(()=>window.__assetEvidenceRefresh());};
  const at=offset=>new Date(Date.parse(now)+offset).toISOString();
  const thin={...asset,selection:{...row,side:'OPEN'},market:null,positions_status:'UNAVAILABLE',sol:undefined};
  const ethIdentity={...identity,instrument_id:'ETHUSDT'};
  const eth={...thin,identity:ethIdentity,selection:{...ethIdentity,symbol:'ETHUSDT',side:'UNSELECTED'},
    sol:{status:'AVAILABLE',records:[{...assessment,request_key:'eth',reasoning:'Verified ETH assessment'}]}};
  const reply=(offset,assets)=>({...payload,served_at:at(offset),assets,market_prices:{},trading_universe:{state:'UNAVAILABLE'}});
  for(const response of [reply(1,[thin,eth]),reply(2,[{...thin,sol:{status:'PARTIAL',records:[]}},eth]),
    reply(3,[{...thin,sol:{status:'STALE',records:[{...assessment,timestamp:at(3),reasoning:'Stale replacement'}]}},eth]),
    reply(4,[eth]),null]){
    await refresh(response);
    assert.match(await card.innerText(),/Verified BTC assessment/);
    assert.match(await card.innerText(),/Retained .* assessment/);
  }
  const recovered={...thin,sol:{status:'AVAILABLE',records:[{...assessment,timestamp:at(5),request_key:'recovery',reasoning:'Recovered BTC assessment'},
    {...assessment,timestamp:at(6),source:'RESEARCH_TERMINAL',reasoning:'Terminal summary'}]}};
  await refresh(reply(6,[recovered,eth]));
  assert.match(await card.innerText(),/Recovered BTC assessment/);
  await refresh(reply(2,[asset,eth]));
  assert.match(await card.innerText(),/Recovered BTC assessment/);
  analysisReply=reply(7,[recovered,eth]);
  await page.locator('#asset-analysis-refresh').click();
  await page.locator('[data-asset="bybit:ETHUSDT:linear_perpetual"]').click();
  await page.getByRole('tab',{name:'AI Decisions',exact:true}).click();
  assert.match(await card.innerText(),/Verified ETH assessment/);
  assert.doesNotMatch(await panel.innerText(),/Recovered BTC assessment/);
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:path.join(__dirname,'.runtime/price-evidence-mobile.png')});
  assert.deepEqual(errors,[]);console.log('PASS: verified last-traded quote refresh, full Bybit identity, separate mark-price label, same-asset refresh completion, and price independence from candles/positions.');
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
