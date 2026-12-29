'use strict';
const {test,expect}=require('@playwright/test');

test('V2 keeps unrelated panels mounted across full snapshots and a price change',async({page})=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(()=>{
    window.WebSocket=class {close(){}};
  });
  const now=Date.now(),iso=ms=>new Date(now+ms).toISOString();
  let sequence=0,mark=102;
  const asset={symbol:'BTCUSDT',instrument_id:'BTCUSDT',exchange:'bybit',instrument_type:'linear_perpetual',
    exchange_status:'Trading',asset_class:'CRYPTO'};
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.hostname==='127.0.0.1')return route.continue();
    if(url.pathname==='/v4/asset-catalogue')return route.fulfill({json:{version:'asset-catalogue-read-v1',
      mode:'bybit_live',read_only:true,source:'BYBIT_ACTIVE_USDT_LINEAR_PERPETUAL_INVENTORY',
      status:'AVAILABLE',source_at:iso(-2000),observed_at:iso(-1000),served_at:iso(0),valid_until:iso(600000),
      universe_count:1,assets:[asset]}});
    if(url.pathname==='/v4/live'){
      const served_at=iso(++sequence);
      return route.fulfill({json:{version:'live-read-api-v1',mode:'bybit_live',served_at,
        open_positions:{availability:'AVAILABLE',inventory_availability:'AVAILABLE',verified_inventory:true,
          as_of:iso(-1000),expires_at:iso(600000),items:[{...asset,id:'btc',identity:asset,position_type:'BYBIT_LIVE',
            entry_authority:'MANUAL',side:'LONG',entered_at:iso(-3600000),entry_price:100,quantity:2,
            availability:'AVAILABLE',current_mark:mark,mark_observed_at:iso(mark===102?-1000:-500),
            mark_expires_at:iso(600000),unrealized_pnl:(mark-100)*2,financials:{estimated_net_pnl_usdt:(mark-100)*2-.3},
            protection:{status:'PROTECTED',active_stop:95}}]},
        completed_trades:{availability:'AVAILABLE',as_of:iso(-1000),expires_at:iso(600000),items:[]}}});
    }
    return route.fulfill({json:{}});
  });
  await page.goto('/index-v2.html');
  const card=page.locator('.home-position');
  await expect(card.locator('.home-position-pnl-value')).toHaveText('+3.70');
  await expect(page.locator('#performance-open')).toContainText('+3.70');
  await card.locator('summary').click();
  await page.evaluate(()=>{
    window.changes=[];
    window.saved=document.querySelector('.home-position');
    for(const id of ['home-position-list','home-market-cards','home-pulse-frames','home-closed-trades-body','performance-net']){
      new MutationObserver(records=>changes.push(...records.map(r=>[id,r.type,r.attributeName])))
        .observe(document.getElementById(id),{childList:true,subtree:id!=='home-position-list',attributes:true,characterData:true});
    }
  });
  await page.evaluate(()=>window.refreshV4Overview());
  mark=105;
  await page.evaluate(()=>window.refreshV4Overview());
  await expect(card.locator('.home-position-pnl-value')).toHaveText('+9.70');
  await expect(page.locator('#performance-open')).toContainText('+9.70');
  await expect(card.locator('details')).toHaveAttribute('open','');
  expect(await page.evaluate(()=>saved===document.querySelector('.home-position'))).toBe(true);
  expect(await page.evaluate(()=>changes)).toEqual([]);
  await page.getByRole('tab',{name:'AI Trading'}).click();
  await expect(page.locator('#performance-positions')).toContainText('0 Active');
  await page.getByRole('tab',{name:'Manual Trading'}).click();
  await expect(page.locator('#performance-open')).toContainText('+9.70');
  for(const width of [1440,390]){
    await page.setViewportSize({width,height:950});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
  expect(errors).toEqual([]);
});
