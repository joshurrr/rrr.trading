// Focused Asset Analysis browser checks; all API evidence is disposable fixture data.
const {chromium}=require('playwright');
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path');
(async()=>{
 const server=http.createServer((req,res)=>{let file=path.resolve(__dirname,'.'+new URL(req.url,'http://localhost').pathname);if(!file.startsWith(__dirname+path.sep))return res.writeHead(403).end();if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');fs.readFile(file,(err,data)=>{if(err)return res.writeHead(404).end();res.setHeader('Content-Type',file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(data);});});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 let browser;
 try{
  browser=await chromium.launch({headless:true,channel:'msedge'});
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],requests=[];page.on('pageerror',e=>errors.push(e.message));
  const fixtureTime=Date.now()-1000;
  const now=new Date(fixtureTime).toISOString(),expiry=new Date(fixtureTime+3600000).toISOString();
  const identity=symbol=>({exchange:'bybit',instrument_id:symbol,instrument_type:'linear_perpetual'});
  const rows=['BTC','ETH','SOL','XRP'].map((symbol,i)=>({
    symbol:symbol+'USDT',decision:i<2?'LONG':'SHORT'
  }));
  const trade=(r,i)=>({id:r.symbol+'-trade-'+i,...identity(r.symbol),symbol:r.symbol,side:r.decision,
    entered_at:new Date(fixtureTime-(60+i)*60000).toISOString(),
    closed_at:new Date(fixtureTime-i*60000).toISOString(),
    quantity:1,entry_price:100,exit_price:100,realized_pnl:0,net_pnl:0,exit_reason:'fixture_exit'});
  const trades=Array.from({length:14},(_,i)=>trade(rows[i%rows.length],i)).sort((a,b)=>b.closed_at.localeCompare(a.closed_at));
  const asset=r=>({
    identity:identity(r.symbol),selection:{...identity(r.symbol),symbol:r.symbol,side:'UNSELECTED',
      rank:null,observed_at:now,provenance:{},source:'BYBIT_MARKET_CONTEXT'},
    trading_universe_member:true,historical_only:false,
    market:{source:'bybit',price:100,ticker_health:'AVAILABLE',ticker_observed_at:now,ticker_expires_at:expiry,frames:{}},
    market_frames:{},technical_status:'CURRENT',
    technical:Object.fromEntries(['15m','1h','4h'].map(tf=>[tf,{status:'ASSESSED',state:'CURRENT',timeframe:tf,
      direction:r.decision==='LONG'?'UP':'DOWN',evaluated_at:now,timestamp:now,observed_at:now,expires_at:expiry,
      indicators:{rsi:r.symbol==='BTCUSDT'?61:39}}])),
    luna:{status:'NOT_ASSESSED'},
    sol:{status:'AVAILABLE',current:null,current_selection:{status:'NOT_APPLICABLE'},records:[{
      status:'AVAILABLE',decision:r.decision,timestamp:now,
      reasoning:r.symbol+' retained reasoning <img src=x onerror=alert(1)>',
      source:'RETAINED_SOL_ENTRY_ASSESSMENT',evidence_refs:['technical.1h'],request_key:r.symbol+'-request'
    }]},
    positions_status:'AVAILABLE',trades_status:'AVAILABLE',positions:[],trades:trades.filter(t=>t.symbol===r.symbol),
    position_reviews:[]
  });
  const payload={version:'asset-analysis-read-v1',read_only:true,mode:'bybit_live',availability:'AVAILABLE',served_at:now,
    trading_universe:{state:'CURRENT',observed_at:now,expires_at:expiry,pool_asset_count:rows.length,
      provenance:{source:'BYBIT_MARKET_CONTEXT'},
      assets:rows.map(r=>({exchange:'bybit',symbol:r.symbol,pair:r.symbol+'/USDT:USDT',price:100}))},
    assets:rows.map(asset),history:{status:'AVAILABLE',limit:30,scope:'BYBIT_LIVE_CLOSED_TRADES',
      explanation:'Bounded Bybit Live closed trades.',
      items:trades.map(t=>({timestamp:t.closed_at,symbol:t.symbol,side:t.side,rank:null,
        event:'BYBIT_LIVE_TRADE_CLOSED',identity:identity(t.symbol)}))}};
  const currentAssets=payload.assets;
  const unavailableUniverse={state:'UNAVAILABLE',assets:[],pool_asset_count:0};
  const live=()=>({version:'live-read-api-v1',mode:'bybit_live',served_at:new Date().toISOString(),
    open_positions:{availability:'AVAILABLE',inventory_availability:'AVAILABLE',source:'BYBIT_EXCHANGE_OBSERVATION',verified_inventory:true,as_of:now,expires_at:expiry,items:[]},
    market_prices:Object.fromEntries(rows.map(r=>[r.symbol,{symbol:r.symbol,source:'bybit',availability:'AVAILABLE',price:100,source_at:now,observed_at:now,expires_at:expiry}]))});
  fs.mkdirSync(path.join(__dirname,'.runtime'),{recursive:true});
  let endpoint='ok';
  await page.route('**/*',route=>{const u=route.request().url();requests.push(u);if(new URL(u).pathname==='/radio-navigation.js')return route.fulfill({body:'// Keep this suite on the standalone document.'});if(u.startsWith('http://127.0.0.1:'))return route.continue();if(u==='https://v4.rrr.trading/v4/asset-analysis')return endpoint==='ok'?route.fulfill({json:{...payload,served_at:new Date().toISOString()}}):route.fulfill({status:503,body:'unavailable'});if(new URL(u).pathname==='/v4/intelligence'){const asset=new URL(u).searchParams.get('asset');return route.fulfill({json:{version:'theme-intelligence-read-v1',mode:'paper',read_only:true,scope:'ASSET:'+asset.replace(/USDT$/,''),availability:'AVAILABLE',themes:['BTCUSDT','ETHUSDT'].includes(asset)?[{id:'btc-theme',name:'BTC-only catalyst',scope:'ASSET',affected_assets:['BTC'],significance:'HIGH',freshness:'CURRENT',verified_until:expiry,sources:[{source:'fixture',reference:'https://example.test/btc'}]}]:[]}});}if(u==='https://v4.rrr.trading/v4/live')return endpoint==='fail'?route.fulfill({status:503,body:'unavailable'}):route.fulfill({json:live()});return route.abort();});
  await page.addInitScript(()=>{const native=window.setInterval.bind(window);window.setInterval=(fn,delay,...args)=>{if(delay===30000&&fn.name==='refreshSelectedEvidence'){window.__assetEvidenceRefresh=fn;return 2147483647;}return native(fn,delay,...args);};});
  await page.goto('http://127.0.0.1:'+server.address().port+'/asset-analysis/');await page.waitForSelector('.aa-card',{timeout:5000}).catch(async e=>{console.error('Page errors:',errors,'Status:',await page.locator('#asset-analysis-status').allTextContents(),'API requests:',requests.filter(u=>u.includes('/v4/')));throw e;});
  await page.waitForFunction(()=>document.getElementById('asset-analysis-cards').getAttribute('aria-busy')==='false');
  const cards=page.locator('#asset-analysis-cards .aa-card');
  const inlinePanel=page.locator('main #asset-analysis-panel');
  const detail=inlinePanel.locator('#asset-analysis-detail');
  const status=page.locator('#asset-analysis-status');
  const refresh=async()=>{
    await Promise.all([
      page.waitForResponse(response=>response.url()==='https://v4.rrr.trading/v4/asset-analysis'),
      page.locator('#asset-analysis-refresh').click()
    ]);
    await page.waitForFunction(()=>document.getElementById('asset-analysis-cards').getAttribute('aria-busy')==='false');
  };
  const refreshOpenPanel=()=>page.evaluate(()=>window.__assetEvidenceRefresh());
  const frameHeadings=['15m \u2014 Short-Term','1h \u2014 Medium-Term','4h \u2014 Higher-Timeframe'];
  const frameAt=index=>detail.locator('.aa-technical-frame').filter({
    has:page.getByRole('heading',{name:frameHeadings[index],exact:true})
  });
  const field=(frame,label)=>frame.locator('.aa-indicators > div').filter({
    has:page.locator('dt').filter({hasText:label})
  }).locator('dd');
  const rsiValues=()=>Promise.all(frameHeadings.map((_,i)=>field(frameAt(i),/^RSI$/).allTextContents()))
    .then(values=>values.map((matches,i)=>{
      assert.equal(matches.length,1,frameHeadings[i]+' has one saved RSI field');
      return matches[0];
    }));

  async function assertInlineSelection(card){
    assert.equal(await inlinePanel.count(),1);
    assert.equal(await inlinePanel.isVisible(),true);
    assert.equal(await page.locator('#homepage-analysis-modal').isHidden(),true);
    assert.equal(await cards.and(page.locator('[aria-expanded="true"]')).count(),1);
    assert.equal(await card.getAttribute('aria-expanded'),'true');
    assert.equal(await card.getAttribute('aria-controls'),await inlinePanel.getAttribute('id'));
  }
  assert.equal(await cards.count(),4);
  assert.equal(await cards.nth(0).locator('.aa-direction').innerText(),'TRADING ASSET');assert.equal(await cards.nth(0).locator('.aa-rank').innerText(),'MARKET CARD');
  for(let i=0;i<4;i++){await cards.nth(i).click();assert.match(await page.locator('#asset-analysis-panel-title').innerText(),new RegExp(rows[i].symbol.replace('USDT','')));await assertInlineSelection(cards.nth(i));}
  await cards.nth(0).click();const overview=await detail.innerText();assert.match(overview,/No saved market frames are available for this asset/i);assert.equal((overview.match(/no saved market frame/gi)||[]).length,1);assert.match(overview,/No valid retained Asset Research Memory record is available/i);
  await detail.getByText('NO OPEN POSITION',{exact:true}).waitFor();
  await detail.getByText('CANDLE DATA UNAVAILABLE',{exact:true}).waitFor();
  const universe=payload.trading_universe;
  payload.trading_universe=unavailableUniverse;payload.availability='PARTIAL';
  payload.assets=currentAssets.map(a=>({...a,trading_universe_member:false,historical_only:true,
    market:{source:'bybit',price:null,ticker_health:'UNAVAILABLE',frames:{}},
    selection:{...a.selection,side:'HISTORICAL',source:'BYBIT_LIVE_TRADE'}}));
  await refresh();
  assert.equal(await cards.count(),4);
  assert.deepEqual(await cards.locator('.aa-direction').allTextContents(),Array(4).fill('HISTORICAL'));
  assert.match(await status.innerText(),/^Bybit Live activity loaded.*market membership UNAVAILABLE/);
  await cards.nth(1).click();assert.match(await page.locator('#asset-analysis-panel-title').innerText(),/ETH/);await assertInlineSelection(cards.nth(1));
  payload.trading_universe=universe;payload.availability='AVAILABLE';payload.assets=currentAssets;
  await refresh();
  await cards.nth(0).click();await page.getByRole('tab',{name:'Technical Analysis',exact:true}).click();assert.deepEqual(await rsiValues(),['61','61','61']);
  assert.equal(await field(frameAt(0),/^15m volatility compression$/).innerText(),'UNAVAILABLE');
  assert.equal(await field(frameAt(1),/^1h RSI divergence$/).innerText(),'UNAVAILABLE');
  const savedTechnical=structuredClone(payload.assets[0].technical);payload.assets[0].technical=Object.fromEntries(['15m','1h','4h'].map(tf=>[tf,{status:'UNAVAILABLE',state:'UNAVAILABLE'}]));await refreshOpenPanel();const unavailableTechnical=await detail.innerText();assert.match(unavailableTechnical,/No retained 15m, 1h or 4h technical assessment is available/i);assert.equal((unavailableTechnical.match(/no retained 15m/gi)||[]).length,1);payload.assets[0].technical=savedTechnical;await refreshOpenPanel();
  payload.assets[0].technical['15m'].indicators.rsi=88;await refreshOpenPanel();assert.deepEqual(await rsiValues(),['88','61','61']);
  assert.equal(await page.getByRole('tab',{name:'Technical Analysis',exact:true}).getAttribute('aria-selected'),'true');payload.assets[0].technical['15m'].indicators.rsi=61;
  // Complete unchanged SOL records, all horizons, both sides, zero/precision and stale visibility.
  const oldTechnical=structuredClone(payload.assets[0].technical);
  const recordedAt=new Date(fixtureTime-86400000).toISOString();
  const expiredAt=new Date(fixtureTime-85500000).toISOString();
  const brisbaneTime=await page.evaluate(at=>new Date(at).toLocaleString('en-AU',{timeZone:'Australia/Brisbane',dateStyle:'medium',timeStyle:'short'})+' Brisbane',recordedAt);
  for(const [i,tf] of ['15m','1h','4h'].entries()){
    const f=payload.assets[0].technical[tf];
    Object.assign(f,{state:'STALE',attribution:i===1?'HISTORICAL':'SOL_DECISION',request_key:'original-request',
      evaluated_at:recordedAt,timestamp:recordedAt,expires_at:expiredAt,
      parameters:{ema_fast:20,ema_slow:50,rsi_period:14,atr_period:14},
      indicators:{close:123.456789012345,ema_fast:123.1,ema_slow:122.2,rsi:61+i,atr:0,atr_pct:0,distance_from_fast_ema_pct:0},
      sides:{LONG:{condition:'SUPPORTS',warnings:['ENTRY_TIMING_CAUTION']},SHORT:{condition:'OPPOSES',warnings:['REVERSAL_WARNING']}}});
    f.recorded_payload={state:'AVAILABLE',timestamps:{timestamp:recordedAt,expires_at:expiredAt},
      evidence:[{source:'fixture',reference:'fixture:candles',observed_at:recordedAt}],
      data:{indicators:f.indicators,LONG:f.sides.LONG,SHORT:f.sides.SHORT,additional_measurement:'<img src=x onerror=alert(1)>'}};
  }
  await refresh();
  await cards.nth(0).click();await page.getByRole('tab',{name:'Technical Analysis',exact:true}).click();
  const technical=inlinePanel.locator('.aa-technical-frame');assert.equal(await technical.count(),3);
  for(const [i,heading] of frameHeadings.entries()){
    const frame=technical.nth(i),text=await frame.innerText();assert.match(text,new RegExp(heading));
    assert.match(text,/123.456789012345/);assert.match(text,/EMA20/);assert.match(text,/EMA50/);assert.match(text,/RSI14/);assert.match(text,/ATR14/);
    assert.match(text,/STALE/);assert(text.includes(brisbaneTime));assert.match(text,/ENTRY_TIMING_CAUTION/);assert.match(text,/REVERSAL_WARNING/);
    assert.match(text,/saved technical assessment; values are historical/i);
    await frame.locator('summary').click();assert.equal(JSON.parse(await frame.locator('pre').innerText()).data.indicators.rsi,61+i);
    assert.match(await frame.locator('pre').innerText(),/fixture:candles/);assert.equal(await frame.locator('img').count(),0);
  }
  for(const width of [1440,390,320]){await page.setViewportSize({width,height:1000});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));}
  await page.screenshot({path:path.join(__dirname,'.runtime/asset-technical-mobile.png'),fullPage:true});
  await page.setViewportSize({width:1440,height:1000});await page.screenshot({path:path.join(__dirname,'.runtime/asset-technical-desktop.png'),fullPage:true});
  payload.assets[0].technical=oldTechnical;
  await refresh();
  await cards.nth(1).click();await page.getByRole('tab',{name:'Technical Analysis',exact:true}).click();assert.deepEqual(await rsiValues(),['39','39','39']);
  await page.getByRole('tab',{name:'New Themes',exact:true}).click();await page.getByText('No current validated ETH news themes.').waitFor();assert.doesNotMatch(await detail.innerText(),/BTC-only catalyst/);
  await cards.nth(0).click();await page.getByRole('tab',{name:'New Themes',exact:true}).click();
  await page.locator('#asset-analysis-detail').getByText('BTC-only catalyst',{exact:true}).waitFor();
  await page.getByRole('tab',{name:'AI Decisions',exact:true}).click();assert.match(await detail.textContent(),/BTCUSDT retained reasoning/);assert.equal(await page.locator('#asset-analysis-detail img').count(),0);
  await page.getByRole('tab',{name:'Trade History',exact:true}).click();assert.match(await detail.innerText(),/realised P\/L 0 USDT/);const tradeEvents=inlinePanel.locator('.aa-trade-event');
  const btcTradeCount=trades.filter(t=>t.symbol==='BTCUSDT').length;
  assert.equal(await tradeEvents.count(),1+2*btcTradeCount);
  assert.equal(await tradeEvents.filter({hasText:'Bybit trade exit'}).count(),btcTradeCount);
  const historyRows=page.locator('main .aa-history-table tbody tr');
  assert.equal(await historyRows.count(),10);
  await page.getByRole('button',{name:'Show more retained records'}).click();
  assert.equal(await historyRows.count(),14);
  assert.equal(await historyRows.last().locator('td').nth(4).innerText(),'BYBIT_LIVE_TRADE_CLOSED');
  await page.getByRole('tab',{name:'Overview',exact:true}).focus();await page.keyboard.press('ArrowRight');assert.equal(await page.getByRole('tab',{name:'Technical Analysis',exact:true}).getAttribute('aria-selected'),'true');
  for(const width of [1440,1024,768,390,320]){await page.setViewportSize({width,height:1000});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+width);const dims=await page.evaluate(()=>({cols:getComputedStyle(document.querySelector('#asset-analysis-cards')).gridTemplateColumns.split(' ').length,logos:Array.from(document.querySelectorAll('.aa-card .aa-logo')).map(e=>e.getBoundingClientRect().width),main:document.querySelector('main').getBoundingClientRect().width,header:document.querySelector('[data-site-header] .site-header').getBoundingClientRect().width}));assert(dims.main<=1200);assert(Math.abs(dims.main-dims.header)<1,'header alignment');assert(dims.logos.every(v=>v===44));assert.equal(dims.cols,width<=520?1:width<=1000?2:4);}
  await page.screenshot({path:path.join(__dirname,'.runtime/asset-analysis-mobile-test.png'),fullPage:true});
  await page.setViewportSize({width:1440,height:1000});await cards.nth(0).click();await page.screenshot({path:path.join(__dirname,'.runtime/asset-analysis-desktop-test.png'),fullPage:false});
  await page.keyboard.press('Escape');assert(await inlinePanel.isHidden());
  endpoint='fallback';await refresh();
  assert.equal(await cards.count(),4,'warm failure retains detailed evidence');
  await cards.first().click();await page.getByRole('tab',{name:'AI Decisions',exact:true}).click();
  assert.match(await detail.textContent(),/BTCUSDT retained reasoning/);
  await page.reload();await cards.first().waitFor();
  assert.equal(await cards.count(),4);
  assert.match(await cards.first().innerText(),/100 USDT/);
  assert.match(await status.innerText(),/market context CURRENT/);
  await cards.first().click();await page.getByRole('tab',{name:'Technical Analysis',exact:true}).click();
  assert.match(await detail.innerText(),/No retained 15m, 1h or 4h technical assessment/);
  await page.getByRole('tab',{name:'AI Decisions',exact:true}).click();
  assert.doesNotMatch(await detail.textContent(),/BTCUSDT retained reasoning/);
  assert.match(await detail.innerText(),/No AI decision or position review has been recorded/);
  endpoint='fail';await page.reload();await page.waitForFunction(()=>document.getElementById('asset-analysis-status').textContent.startsWith('UNAVAILABLE'));
  assert.match(await status.innerText(),/^UNAVAILABLE.*Bybit Live evidence could not be verified/);
  assert.equal(await cards.count(),0);assert(await inlinePanel.isHidden());
  endpoint='ok';await refresh();assert.equal(await cards.count(),4);
  assert.deepEqual(await cards.locator('.aa-direction').allTextContents(),Array(4).fill('TRADING ASSET'));
  assert(!requests.some(u=>new URL(u).pathname==='/v4/paper'),'Paper endpoint requested');
  assert(!requests.some(u=>u.includes('/api/v2/intelligence/assets/')),'Legacy intelligence requested');assert.deepEqual(errors,[]);
  console.log('PASS: four-column cards, 44px logos, inline asset-specific panels, technical/news/SOL attribution, retained timeline, zero values, bounded history, XSS safety, keyboard controls, fallback/error states and five responsive widths.');
 }finally{await browser?.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
