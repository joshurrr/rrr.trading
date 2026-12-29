const {test,expect}=require('@playwright/test');

for(const external of [true,false])test('persistent cards through five minutes of refreshes: '+(external?'market':'homepage'),async({page})=>{
  const start=Date.UTC(2026,11,29,1,0,0);
  await page.clock.install({time:start-10000});
  await page.clock.pauseAt(start);
  await page.setContent('<div id="v4-overview"><section id="home-demo-positions" data-external="'+external+'" data-market="crypto"><div class="home-positions-heading"></div><span id="home-positions-state"></span><small id="home-position-time"></small><div id="home-position-list">'+
    (external?'':'<article id="home-research-terminal"></article>')+'</div></section></div>');
  await page.evaluate(()=>{
    window.MarketContext={fromURL:()=>({id:'crypto',label:'Crypto',section:'crypto',sections:[{id:'crypto',label:'Crypto'}]}),matches:()=>true};
    window.WebSocket=class{constructor(){window.priceSocket=this;this.readyState=0;}send(){}close(){this.readyState=3;}};
    window.WebSocket.OPEN=1;
    window.fetch=async url=>({ok:true,json:async()=>url.endsWith('/asset-catalogue')?window.catalogue:({version:'live-position-charts-v1',mode:'bybit_live',items:[
      {id:'btc-1',symbol:'BTCUSDT',health:'AVAILABLE',interval_seconds:900,source_at:new Date(Date.now()-1000).toISOString(),expires_at:new Date(Date.now()+300000).toISOString(),
        points:[{at:new Date(Date.now()-1800000).toISOString(),price:98},{at:new Date(Date.now()-900000).toISOString(),price:101}]}
    ]})});
    window.catalogue={version:'asset-catalogue-read-v1',mode:'bybit_live',read_only:true,source:'BYBIT_ACTIVE_USDT_LINEAR_PERPETUAL_INVENTORY',status:'AVAILABLE',
      source_at:new Date(Date.now()-2000).toISOString(),observed_at:new Date(Date.now()-1000).toISOString(),served_at:new Date().toISOString(),valid_until:new Date(Date.now()+3600000).toISOString(),universe_count:2,
      assets:[{exchange:'bybit',instrument_type:'linear_perpetual',instrument_id:'BTCUSDT',symbol:'BTCUSDT',asset_class:'CRYPTO',exchange_status:'Trading'},
        {exchange:'bybit',instrument_type:'linear_perpetual',instrument_id:'ETHUSDT',symbol:'ETHUSDT',asset_class:'CRYPTO',exchange_status:'Trading'}]};
    window.addEventListener('rrr-v4-home-position-snapshot',event=>{window.displayed=event.detail;});
    window.aggregate=()=>HomePerformance.model(displayed.data,displayed.diagnostics,Date.now(),displayed.retainedPositions);
    window.openedAt=new Date(Date.now()-3600000).toISOString();
    window.makePosition=(symbol,id,side='LONG',mark=102,stop=95)=>({id,symbol,exchange:'bybit',instrument_type:'linear_perpetual',identity:{exchange:'bybit',instrument_id:symbol,instrument_type:'linear_perpetual'},
      position_type:'BYBIT_LIVE',entry_authority:'MANUAL',side,entered_at:window.openedAt,quantity:'2',entry_price:'100',leverage:'3',availability:'AVAILABLE',
      current_mark:String(mark),unrealized_pnl:String((mark-100)*2),mark_observed_at:new Date(Date.now()-1000).toISOString(),mark_expires_at:new Date(Date.now()+300000).toISOString(),
      financials:{estimated_net_pnl_usdt:String((mark-100)*2-.2-mark*2*.00055),estimated_net_return_pct:'11',margin_used_usdt:'34',position_notional_usdt:String(mark*2),entry_fee_usdt:'.2',exit_fee_rate:'.00055',estimated_net_pnl_basis:'RECORDED_ENTRY_FEE_AND_CURRENT_EXIT_FEE'},
      protection:{status:'PROTECTED',active_stop:stop,original_stop:95,latest_decision:'HOLD'},
      sol_review:{source:'BYBIT_LIVE',decision:'HOLD',reviewed_at:new Date(Date.now()-60000).toISOString(),freshness:'CURRENT',execution:'NOT_REQUESTED'}});
    window.makeSnapshot=(items,offset=0)=>({version:'live-read-api-v1',mode:'bybit_live',served_at:new Date(Date.now()+offset).toISOString(),
      open_positions:{availability:'AVAILABLE',inventory_availability:'AVAILABLE',verified_inventory:true,as_of:new Date(Date.now()+offset-1000).toISOString(),expires_at:new Date(Date.now()+offset+600000).toISOString(),items}});
  });
  await page.addScriptTag({path:require('node:path').join(__dirname,'..','homepage-positions.js')});
  await page.evaluate(()=>{
    window.HomeDemoPositions.setCatalogue(window.catalogue);
    window.sendSnapshot=data=>window.HomeDemoPositions.render(data,false,{display:'CURRENT',state:'CURRENT',estimated_server_time_ms:Date.now()});
    window.deliver=items=>sendSnapshot(makeSnapshot(items));
    window.btc=(mark=102,stop=95)=>makePosition('BTCUSDT','btc-1','LONG',mark,stop);
    window.eth=mark=>makePosition('ETHUSDT','eth-1','LONG',mark);
    window.tick=(price,ts=Date.now())=>priceSocket.onmessage({data:JSON.stringify({topic:'tickers.BTCUSDT',type:'delta',ts,data:{symbol:'BTCUSDT',markPrice:String(price)}})});
    window.original=makeSnapshot([btc()]);
    sendSnapshot(original);
  });
  const card=page.locator('.home-position').filter({hasText:'BTCUSDT'}).first(),chart=card.locator('.home-mini-chart svg'),details=card.locator('.home-protection-details');
  await expect(card).toHaveCount(1);
  await expect(chart).toHaveCount(1);
  await card.locator('summary').click();
  await page.evaluate(()=>{window.savedCard=document.querySelector('.home-position');window.savedChart=document.querySelector('.home-mini-chart svg');});
  await page.addScriptTag({path:require('node:path').join(__dirname,'..','homepage-performance.js')});
  await page.evaluate(()=>{
    window.savedPath=savedChart.querySelector('.chart-price');
    window.savedDetails=savedCard.querySelector('details');
    savedDetails.querySelector('summary').focus();
    window.writes=[];window.listWrites=[];
    const describe=node=>node.nodeName+'.'+(node.getAttribute?.('class')||'');
    new MutationObserver(records=>{
      for(const [i,r] of records.entries()){
        const next=records.slice(i+1).find(n=>n.target===r.target&&n.attributeName===r.attributeName);
        writes.push({target:describe(r.target),attribute:r.attributeName||r.type,
          before:r.oldValue??[...r.removedNodes].map(n=>n.textContent),
          after:next?.oldValue??(r.attributeName?r.target.getAttribute(r.attributeName):r.target.textContent)});
      }
    }).observe(savedCard,{subtree:true,childList:true,characterData:true,attributes:true,attributeOldValue:true,characterDataOldValue:true});
    new MutationObserver(records=>{
      for(const r of records)for(const action of ['removedNodes','addedNodes'])
        for(const node of r[action])listWrites.push([action,node.dataset?.positionKey||describe(node)]);
    }).observe(savedCard.parentNode,{childList:true});
    sendSnapshot(original);
  });
  const unchanged=async()=>expect(await page.evaluate(()=>writes)).toEqual([]);
  const attached=async()=>{
    expect(await page.evaluate(()=>listWrites)).toEqual([]);
    expect(await page.evaluate(()=>savedCard===document.querySelector('.home-position')&&
      savedChart===savedCard.querySelector('svg')&&savedPath===savedChart.querySelector('.chart-price')&&
      savedDetails===savedCard.querySelector('details')&&savedDetails.open&&
      document.activeElement===savedDetails.querySelector('summary'))).toBe(true);
  };
  const current=card.locator('[data-kind="current"] dd');
  await page.clock.fastForward(1);
  await unchanged();
  await page.evaluate(()=>{priceSocket.onopen();tick(104);});
  await page.clock.fastForward(4999);
  await page.evaluate(()=>{tick(105);sendSnapshot(original);});
  await expect(current).toHaveText('102');
  await unchanged();
  await page.clock.fastForward(1);
  await expect(current).toHaveText('105');
  await expect(chart.locator('.chart-current')).toHaveAttribute('data-price','105');
  await page.evaluate(()=>{
    tick(99,Date.now()-1000);
    const older=btc(99);older.mark_observed_at=original.open_positions.items[0].mark_observed_at;
    deliver([older]);
  });
  await page.clock.fastForward(5000);
  await expect(current).toHaveText('105');
  await expect(card.locator('.home-position-profit')).toContainText('9.68');
  if(!external)expect(await page.evaluate(()=>aggregate().open)).toBeCloseTo(9.6845,4);
  await attached();
  await page.clock.fastForward(4999);
  await page.evaluate(()=>sendSnapshot(original));
  await expect(current).toHaveText('105');
  await expect(card.locator('[data-kind=current] dt')).toContainText('STALE');
  await expect(card.locator('.home-protection-status')).toHaveText('STOP ACTIVE');
  if(!external)expect(await page.evaluate(()=>aggregate().openStale)).toBe(true);

  for(let cycle=0;cycle<20;cycle++){
    await page.clock.fastForward(15000);
    await page.evaluate(cycle=>{
      const first=btc(105,cycle>=8?96:95);
      first.sol_review.reviewed_at=new Date(Date.now()-1000).toISOString();
      window.latest=makeSnapshot([first]);sendSnapshot(latest);
    },cycle);
    await expect(page.locator('.home-position')).toHaveCount(1);
    await expect(details).toHaveAttribute('open','');
    await expect(page.locator('.home-mini-chart svg')).toHaveCount(1);
    await expect(chart.locator('.chart-reference.stop')).toHaveAttribute('data-price',cycle>=8?'96':'95');
    await expect(chart.locator('.chart-reference.entry')).toHaveAttribute('data-price','100');
    await page.evaluate(()=>{writes.length=0;sendSnapshot(latest);});
    await unchanged();
    await attached();
  }
  await expect(card.locator('.home-position-stopline')).toContainText('96');
  await page.evaluate(()=>{
    const stale=makeSnapshot([]);
    Object.assign(stale.open_positions,{availability:'STALE',inventory_availability:'STALE',expires_at:new Date(Date.now()-1).toISOString()});
    sendSnapshot(stale);
  });
  await expect(page.locator('#home-positions-state')).toHaveText('STALE');
  await expect(page.locator('.home-position')).toHaveCount(1);
  await expect(current).toHaveText('105');
  await expect(card.locator('.home-protection-status')).toHaveText('STOP UNVERIFIED');
  await page.evaluate(()=>{
    const failed=btc(106,96);failed.protection={status:'UNPROTECTED'};deliver([failed]);
  });
  await expect(current).toHaveText('106');
  await expect(card.locator('.home-protection-status')).toHaveText('STOP UNVERIFIED');
  await expect(chart.locator('.chart-reference.stop')).toHaveCount(0);
  await page.evaluate(()=>deliver([btc(106,96)]));
  await expect(page.locator('#home-positions-state')).toHaveText('AVAILABLE');
  await expect(card.locator('.home-protection-status')).toHaveText('STOP ACTIVE');
  await attached();
  await page.evaluate(()=>deliver([btc(106,96),eth(110)]));
  await expect(page.locator('.home-position')).toHaveCount(2);
  expect(await page.evaluate(()=>listWrites.splice(0))).toEqual([['addedNodes','eth-1']]);
  const ethCard=page.locator('.home-position').filter({hasText:'ETHUSDT'});
  await page.evaluate(()=>{window.savedEth=document.querySelectorAll('.home-position')[1];writes.length=0;});
  const btcValue=await card.locator('.home-position-pnl-value').textContent();
  const ethValue=await ethCard.locator('.home-position-pnl-value').textContent();
  await page.evaluate(()=>deliver([eth(111),btc(106,96)]));
  await expect(ethCard.locator('.home-position-pnl-value')).not.toHaveText(ethValue);
  await expect(ethCard.locator('[data-kind=current] dd')).toHaveText('111');
  expect(await ethCard.evaluate(node=>node===window.savedEth)).toBe(true);
  await expect(card.locator('.home-position-pnl-value')).toHaveText(btcValue);
  await unchanged();await attached();
  if(!external)expect(await page.evaluate(()=>aggregate().open)).toBeCloseTo(12+22-.4-(106+111)*2*.00055,5);
  await page.evaluate(()=>deliver([btc(106,96)]));
  expect(await page.evaluate(()=>listWrites.splice(0))).toEqual([['removedNodes','eth-1']]);
  await attached();
  await page.evaluate(()=>deliver([]));
  await expect(page.locator('.home-position')).toHaveCount(0);
  await expect(page.locator('.home-position-empty')).toContainText('No Open');
  expect(await page.evaluate(()=>listWrites.filter(([,id])=>id==='btc-1'))).toEqual([['removedNodes','btc-1']]);
  await page.evaluate(()=>sendSnapshot(original));
  await expect(page.locator('.home-position')).toHaveCount(0);
});
