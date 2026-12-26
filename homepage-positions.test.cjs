// Public homepage position cards using disposable Bybit Live evidence.
const {chromium}=require('playwright');
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {expect}=require('@playwright/test');
const fixture=()=>{
  const at=new Date().toISOString(),end=new Date(Date.now()+600000).toISOString();
  const position=(symbol,side,pnl,index)=>({id:symbol+'-opening',symbol,side,exchange:'bybit',instrument_type:'linear_perpetual',
    identity:{exchange:'bybit',instrument_id:symbol,instrument_type:'linear_perpetual'},position_type:'BYBIT_LIVE',
    availability:'AVAILABLE',quantity:index+1,entry_price:100,current_mark:102,leverage:2,
    entered_at:new Date(Date.now()-(index+1)*3600000).toISOString(),mark_observed_at:at,mark_expires_at:end,
    unrealized_pnl:pnl,financials:{estimated_net_pnl_usdt:pnl,estimated_net_return_pct:pnl*2},
    protection:{status:'PROTECTED',active_stop:side==='SHORT'?110:95,original_stop:side==='SHORT'?115:90}});
  return {version:'live-read-api-v1',mode:'bybit_live',served_at:at,
    open_positions:{availability:'AVAILABLE',inventory_availability:'AVAILABLE',valuation_availability:'AVAILABLE',
      verified_inventory:true,source:'BYBIT_EXCHANGE',as_of:at,expires_at:end,
      items:[position('BTCUSDT','SHORT',-2.45,0),position('DOTUSDT','LONG',3.25,1),position('HYPEUSDT','LONG',null,2)]}};
};
(async()=>{
  const server=http.createServer((req,res)=>{const f=path.resolve(__dirname,'.'+new URL(req.url,'http://localhost').pathname.replace(/\/$/,'/index.html'));if(!f.startsWith(__dirname+path.sep))return res.writeHead(403).end();fs.readFile(f,(e,b)=>{if(e)return res.writeHead(404).end();res.setHeader('Content-Type',f.endsWith('.js')?'application/javascript':f.endsWith('.css')?'text/css':'text/html');res.end(b);});});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[],requests=[];
    await page.addInitScript(()=>{
      class FakeWebSocket{
        constructor(url){this.url=url;this.readyState=0;this.sent=[];window.__tickerSockets.push(this);}
        send(value){this.sent.push(JSON.parse(value));}
        close(){this.readyState=3;this.onclose?.();}
      }
      FakeWebSocket.OPEN=1;window.__tickerSockets=[];window.WebSocket=FakeWebSocket;
    });
    let data=fixture(),fail=false,lastServed=0;
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',r=>{
      const url=new URL(r.request().url());
      if(url.pathname==='/radio-navigation.js')return r.fulfill({body:''});
      if(url.hostname==='127.0.0.1')return r.continue();
      if(url.hostname==='v4.rrr.trading')requests.push([r.request().method(),url.pathname]);
      if(url.pathname==='/v4/asset-catalogue'){
        const now=Date.now(),iso=n=>new Date(now+n).toISOString();
        return r.fulfill({json:{version:'asset-catalogue-read-v1',mode:'bybit_live',read_only:true,
          source:'BYBIT_ACTIVE_USDT_LINEAR_PERPETUAL_INVENTORY',status:'AVAILABLE',
          source_at:iso(-2000),observed_at:iso(-1000),served_at:iso(0),valid_until:iso(600000),
          universe_count:4,assets:['BTCUSDT','DOTUSDT','HYPEUSDT','SOLUSDT'].map(symbol=>({symbol,instrument_id:symbol,
            exchange:'bybit',instrument_type:'linear_perpetual',asset_class:'CRYPTO',exchange_status:'Trading'}))}});
      }
      if(url.hostname!=='v4.rrr.trading'||url.pathname!=='/v4/live')return r.fulfill({status:503});
      if(fail)return r.fulfill({status:503});
      lastServed=Math.max(Date.now(),lastServed+1);
      return r.fulfill({json:{...data,served_at:new Date(lastServed).toISOString()}});
    });
    await page.goto('http://127.0.0.1:'+server.address().port+'/index.html');
    const cards=page.locator('.home-position'),list=page.locator('#home-position-list');
    const btc=cards.filter({hasText:'BTC'});
    const refresh=async()=>{await page.waitForFunction(()=>document.querySelector('#v4-overview').getAttribute('aria-busy')==='false');await page.evaluate(()=>refreshV4Overview());};
    await expect(cards).toHaveCount(3);
    await expect(btc.locator('.home-position-pnl-value')).toHaveText('-2.45');
    await expect(btc.locator('.home-position-pnl-currency')).toHaveText('USDT');
    await expect(btc.locator('.home-position-profit small')).toHaveText('-4.90% return (est. net)');
    await expect(btc.locator('.home-protection-status')).toHaveText('STOP ACTIVE');
    const tickerRequestedAt=Date.now();
    await page.evaluate(()=>{
      const socket=window.__tickerSockets[0];socket.readyState=window.WebSocket.OPEN;socket.onopen();
      socket.onmessage({data:JSON.stringify({topic:'tickers.BTCUSDT',type:'snapshot',ts:Date.now(),
        data:{symbol:'BTCUSDT',markPrice:'101'}})});
    });
    await expect(btc.locator('.home-position-pnl-value')).toHaveText('-1.00',{timeout:6500});
    const tickerUpdateMs=Date.now()-tickerRequestedAt;
    assert(tickerUpdateMs<6500,'ticker position update exceeded the 5-second cadence');
    console.log('Mock ticker to position card: '+tickerUpdateMs+' ms');
    await expect(btc.locator('.home-position-profit > span').first()).toHaveText('Gross Unrealised P/L');
    const subscriptions=await page.evaluate(()=>window.__tickerSockets[0].sent);
    assert.deepEqual(subscriptions[0],{op:'subscribe',args:['tickers.BTCUSDT','tickers.DOTUSDT','tickers.HYPEUSDT']});
    const symbols=()=>cards.evaluateAll(nodes=>nodes.map(node=>node.dataset.positionKey));
    assert.deepEqual(await symbols(),['DOTUSDT-opening','BTCUSDT-opening','HYPEUSDT-opening'],'initial P/L sort puts unavailable values last');
    const sort=async value=>page.locator('#home-position-sort').selectOption(value);
    await sort('pnl');assert.deepEqual(await symbols(),['DOTUSDT-opening','BTCUSDT-opening','HYPEUSDT-opening']);
    await sort('size');assert.deepEqual(await symbols(),['HYPEUSDT-opening','DOTUSDT-opening','BTCUSDT-opening']);
    await sort('loss');assert.deepEqual(await symbols(),['BTCUSDT-opening','DOTUSDT-opening','HYPEUSDT-opening']);
    await sort('newest');assert.deepEqual(await symbols(),['BTCUSDT-opening','DOTUSDT-opening','HYPEUSDT-opening']);
    await sort('oldest');assert.deepEqual(await symbols(),['HYPEUSDT-opening','DOTUSDT-opening','BTCUSDT-opening']);
    await sort('pnl');
    data.open_positions.items=[data.open_positions.items[2],data.open_positions.items[0],data.open_positions.items[1]];
    await refresh();assert.deepEqual(await symbols(),['DOTUSDT-opening','BTCUSDT-opening','HYPEUSDT-opening'],'shuffled refresh preserves card order');
    data.open_positions.items.find(p=>p.symbol==='DOTUSDT').financials.estimated_net_pnl_usdt=-20;
    await refresh();assert.deepEqual(await symbols(),['DOTUSDT-opening','BTCUSDT-opening','HYPEUSDT-opening'],'valuation changes preserve card order');
    await page.evaluate(()=>window.__tickerSockets[0].onmessage({data:JSON.stringify({topic:'tickers.BTCUSDT',
      type:'snapshot',ts:Date.now()-30000,data:{symbol:'BTCUSDT',markPrice:'120'}})}));
    await expect(btc.locator('.home-position-pnl-value')).toHaveText('-1.00');
    for(const width of [1440,768,390,320]){
      await page.setViewportSize({width,height:900});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'page overflow at '+width);
    }
    data.open_positions.items.push({...data.open_positions.items[0],id:'SOL-new',symbol:'SOLUSDT',
      identity:{exchange:'bybit',instrument_id:'SOLUSDT',instrument_type:'linear_perpetual'}});
    await refresh();assert.deepEqual((await symbols()).slice(0,3),['DOTUSDT-opening','BTCUSDT-opening','HYPEUSDT-opening'],'new position appends');
    data=fixture();data.open_positions={availability:'UNAVAILABLE',items:[]};await refresh();
    await expect(cards).toHaveCount(4);
    await expect(page.locator('#performance-positions')).toHaveText('4 Last Seen');
    await expect(page.locator('#performance-open')).toHaveText('Unavailable');
    await expect(btc.locator('.home-protection-status')).toHaveText('STOP UNVERIFIED');
    data=fixture();data.open_positions.items.pop();await refresh();
    await expect(page.locator('#performance-positions')).toHaveText('2 Active');
    await expect(cards).toHaveCount(2);
    assert.deepEqual(await symbols(),['DOTUSDT-opening','BTCUSDT-opening'],'closing a position preserves remaining relative order');
    data=fixture();data.open_positions.items=[];await refresh();
    await expect(cards).toHaveCount(0);
    await expect(list).toContainText('No Open Crypto Positions');
    data=fixture();data.open_positions.items=[];data.open_positions.verified_inventory=false;await refresh();
    await expect(list).not.toContainText('No Open Crypto Positions');
    await expect(cards).toHaveCount(0);
    data=fixture();await refresh();await expect(cards).toHaveCount(3);
    fail=true;await refresh();await expect(cards).toHaveCount(3);
    await expect(page.locator('#home-position-time')).toContainText(/Refresh failed|STALE/i);
    assert(requests.some(([,route])=>route==='/v4/live'));
    assert(requests.every(([method,route])=>method==='GET'&&route!=='/v4/paper'));
    assert.deepEqual(errors,[]);
  }finally{await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
