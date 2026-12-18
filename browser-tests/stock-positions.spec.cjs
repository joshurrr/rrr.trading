const {test,expect}=require('@playwright/test');

test('stock and crypto position cards follow verified inventory at desktop and mobile widths',async({page})=>{
  const iso=t=>new Date(t).toISOString();
  const asset=(symbol,asset_class,name)=>({symbol,instrument_id:symbol,asset_class,name,exchange:'bybit',
    instrument_type:'linear_perpetual',exchange_status:'Trading',price:102,change_24h_pct:1});
  const assets=[asset('NVDAUSDT','EQUITIES','NVIDIA'),asset('SOLUSDT','CRYPTO','Solana'),
    asset('BTCUSDT','CRYPTO','Bitcoin'),asset('AAPLUSDT','EQUITIES','Apple'),
    asset('SPYUSDT','EQUITY_ETFS','SPDR S&P 500')];
  let now=Date.now(),served=now,mode='fresh',catalogueCalls=0,liveCalls=0,chartAvailable=false;
  const position=(symbol,side='LONG')=>({id:symbol,symbol,exchange:'bybit',instrument_type:'linear_perpetual',
    identity:{exchange:'bybit',instrument_type:'linear_perpetual',instrument_id:symbol},
    position_type:'BYBIT_LIVE',entry_authority:'MANUAL',side,availability:'AVAILABLE',
    entered_at:iso(now-3600000),mark_observed_at:iso(now-1000),mark_expires_at:iso(now+120000),
    quantity:1,entry_price:100,current_mark:102,leverage:3,
    financials:{estimated_net_pnl_usdt:2,estimated_net_return_pct:6,margin_used_usdt:33},
    protection:{status:'PROTECTED',active_stop:95,original_stop:95}});
  let items=['NVDAUSDT','SOLUSDT','BTCUSDT'].map(s=>position(s));
  await page.route('https://**/*',async route=>{
    const url=route.request().url();
    if(url.includes('/v4/asset-catalogue')){
      catalogueCalls++;
      return route.fulfill({json:{version:'asset-catalogue-read-v1',mode:'bybit_live',read_only:true,
        source:'BYBIT_ACTIVE_USDT_LINEAR_PERPETUAL_INVENTORY',status:'AVAILABLE',source_at:iso(now-2000),
        observed_at:iso(now-1000),served_at:iso(now),valid_until:iso(now+300000),universe_count:assets.length,assets}});
    }
    if(url.endsWith('/v4/live')){
      liveCalls++;
      if(mode==='failure')return route.fulfill({status:503,body:'Unavailable'});
      served=Math.max(Date.now(),served+1);
      const stale=mode==='stale';
      return route.fulfill({json:{version:'live-read-api-v1',mode:'bybit_live',served_at:iso(served),
        open_positions:{availability:stale?'STALE':'AVAILABLE',inventory_availability:stale?'STALE':'AVAILABLE',
          verified_inventory:true,as_of:iso(served-100),expires_at:iso(stale?served-50:served+30000),items},
        completed_trades:{availability:'UNAVAILABLE',items:[]}}});
    }
    if(url.includes('/v4/live/charts'))return route.fulfill({json:{version:'live-position-charts-v1',mode:'bybit_live',
      items:chartAvailable?items.map(p=>({id:p.id,symbol:p.symbol,health:'AVAILABLE',interval_seconds:900,
        source_at:iso(now-1000),expires_at:iso(now+300000),points:[{at:iso(now-900000),price:101},{at:iso(now-1000),price:102}]})):[]}});
    if(/simpleicons|coincap/.test(url))return route.fulfill({contentType:'image/svg+xml',
      body:'<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36"><circle cx="18" cy="18" r="12"/></svg>'});
    return route.fulfill({json:{}});
  });
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',msg=>{if(msg.type()==='error'&&!msg.text().includes('503'))errors.push(msg.text());});
  await page.goto('/markets/?market=stocks');
  let surface=page.frameLocator('#page-content');
  let cards=surface.locator('#home-position-list .home-position');
  await expect(surface.getByRole('heading',{name:'Open Stock Positions'})).toBeVisible();
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText('NVIDIA');
  await expect(cards.first()).toContainText('MANUAL BYBIT ENTRY');
  await expect(cards.first()).toContainText('Price history unavailable');
  await expect(surface.locator('#market-account')).toContainText('3 Active');
  await cards.first().locator('summary').click();
  await expect(cards.first().locator('details')).toHaveAttribute('open','');
  for(const width of [1440,375]){
    await page.setViewportSize({width,height:900});
    if(width===375){
      await page.goto('/markets/?market=stocks');
      surface=page;
      cards=surface.locator('#home-position-list .home-position');
      await expect(cards).toHaveCount(1);
      await cards.first().locator('summary').click();
    }
    await expect(cards.first()).toBeVisible();
    expect(await surface.locator('#home-position-list').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    await page.screenshot({path:'.runtime/stock-positions-'+width+'.png',fullPage:true});
  }
  await surface.locator('#home-position-sort').selectOption('oldest');
  const refresh=()=>surface.locator('#market-refresh').click();
  mode='failure';await refresh();
  await expect(surface.locator('#home-market-position-count')).toContainText('Last seen');
  await expect(cards.first()).toContainText('STOP UNVERIFIED');
  mode='stale';await refresh();
  await expect(surface.locator('#home-market-position-count')).toContainText('Last seen');
  mode='fresh';items=[...items,{...position('AAPLUSDT','SHORT'),entry_authority:'SOL'},position('UNKNOWNUSDT'),position('SPYUSDT')];
  await refresh();
  await expect(cards).toHaveCount(2);
  await expect(surface.locator('#home-market-position-count')).toContainText('1 unclassified');
  await expect(cards.filter({hasText:'SHORT'})).toHaveCount(1);
  await refresh();await expect(cards).toHaveCount(2);
  items=items.filter(p=>p.symbol!=='NVDAUSDT');await refresh();
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText('APPLE');
  await expect(cards.first()).toContainText('AI-INITIATED TRADE');
  items=[];await refresh();
  await expect(cards).toHaveCount(0);
  await expect(surface.getByRole('heading',{name:'Open Stock Positions'})).toBeVisible();
  await expect(surface.locator('#home-position-list')).toContainText('No Open Stock Positions');
  expect(catalogueCalls).toBe(2); // One request per page load.
  expect(liveCalls).toBeGreaterThanOrEqual(6);
  items=['NVDAUSDT','SOLUSDT','BTCUSDT'].map(s=>position(s));
  chartAvailable=true;
  await page.goto('/markets/?market=crypto');
  await expect(surface.getByRole('heading',{name:'Open Crypto Positions'})).toBeVisible();
  await expect(cards).toHaveCount(2);
  await expect(surface.locator('.home-position .chart-price')).toHaveCount(2);
  await expect(surface.locator('#market-account')).toContainText('3 Active');
  expect(errors).toEqual([]);
});
