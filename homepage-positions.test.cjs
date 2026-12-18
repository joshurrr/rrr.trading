// Public homepage position cards using disposable Bybit Live evidence.
const {chromium}=require('playwright');
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {expect}=require('@playwright/test');
const fixture=()=>{
  const at=new Date().toISOString(),end=new Date(Date.now()+600000).toISOString();
  const position=(symbol,side,pnl)=>({id:symbol+'-opening',symbol,side,exchange:'bybit',instrument_type:'linear_perpetual',
    identity:{exchange:'bybit',instrument_id:symbol,instrument_type:'linear_perpetual'},position_type:'BYBIT_LIVE',
    availability:'AVAILABLE',quantity:1,entry_price:100,current_mark:102,leverage:2,
    entered_at:new Date(Date.now()-3600000).toISOString(),mark_observed_at:at,mark_expires_at:end,
    financials:{estimated_net_pnl_usdt:pnl,estimated_net_return_pct:pnl*2},
    protection:{status:'PROTECTED',active_stop:side==='SHORT'?110:95,original_stop:side==='SHORT'?115:90}});
  return {version:'live-read-api-v1',mode:'bybit_live',served_at:at,
    open_positions:{availability:'AVAILABLE',inventory_availability:'AVAILABLE',valuation_availability:'AVAILABLE',
      verified_inventory:true,source:'BYBIT_EXCHANGE',as_of:at,expires_at:end,
      items:[position('BTCUSDT','SHORT',-2.45),position('ETHUSDT','LONG',-1.25)]}};
};
(async()=>{
  const server=http.createServer((req,res)=>{const f=path.resolve(__dirname,'.'+new URL(req.url,'http://localhost').pathname.replace(/\/$/,'/index.html'));if(!f.startsWith(__dirname+path.sep))return res.writeHead(403).end();fs.readFile(f,(e,b)=>{if(e)return res.writeHead(404).end();res.setHeader('Content-Type',f.endsWith('.js')?'application/javascript':f.endsWith('.css')?'text/css':'text/html');res.end(b);});});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[],requests=[];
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
          universe_count:2,assets:['BTCUSDT','ETHUSDT'].map(symbol=>({symbol,instrument_id:symbol,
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
    await expect(cards).toHaveCount(2);
    await expect(btc.locator('.home-position-pnl-value')).toHaveText('-2.45');
    await expect(btc.locator('.home-position-pnl-currency')).toHaveText('USDT');
    await expect(btc.locator('.home-position-profit small')).toHaveText('-4.90% return (est. net)');
    await expect(btc.locator('.home-protection-status')).toHaveText('STOP ACTIVE');
    for(const width of [1440,768,390,320]){
      await page.setViewportSize({width,height:900});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'page overflow at '+width);
    }
    data=fixture();data.open_positions={availability:'UNAVAILABLE',items:[]};await refresh();
    await expect(cards).toHaveCount(2);
    await expect(page.locator('#performance-positions')).toHaveText('2 Last Seen');
    await expect(page.locator('#performance-open')).toContainText('-3.70');
    await expect(btc.locator('.home-protection-status')).toHaveText('STOP UNVERIFIED');
    data=fixture();data.open_positions.items.pop();await refresh();
    await expect(page.locator('#performance-positions')).toHaveText('1 Active');
    await expect(cards).toHaveCount(1);
    data=fixture();data.open_positions.items=[];await refresh();
    await expect(cards).toHaveCount(0);
    await expect(list).toContainText('No Open Crypto Positions');
    data=fixture();data.open_positions.items=[];data.open_positions.verified_inventory=false;await refresh();
    await expect(list).not.toContainText('No Open Crypto Positions');
    await expect(cards).toHaveCount(0);
    data=fixture();await refresh();await expect(cards).toHaveCount(2);
    fail=true;await refresh();await expect(cards).toHaveCount(2);
    await expect(page.locator('#home-position-time')).toContainText(/Refresh failed|STALE/i);
    assert(requests.some(([,route])=>route==='/v4/live'));
    assert(requests.every(([method,route])=>method==='GET'&&route!=='/v4/paper'));
    assert.deepEqual(errors,[]);
  }finally{await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
