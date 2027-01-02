const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium}=require('playwright');
const server=http.createServer((req,res)=>{let file=path.join(__dirname,new URL(req.url,'http://local').pathname);if(file.endsWith(path.sep))file+='index.html';fs.readFile(file,(e,b)=>{if(e)return res.writeHead(404).end();res.setHeader('Content-Type',file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(b);});});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({headless:true,channel:'msedge'});
 try{
  const page=await browser.newPage(),errors=[],methods=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/radio-navigation.js*',r=>r.fulfill({contentType:'application/javascript',body:''}));
  await page.route('https://stream.radiorrr.com/**',r=>r.abort());
  await page.route('https://v4.rrr.trading/**',r=>{methods.push(r.request().method());return r.fulfill({status:503,json:{}});});
  await page.route('https://api.rrr.trading/**',r=>{methods.push(r.request().method());return r.fulfill({status:503,json:{}});});
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const panel=page.locator('#home-closed-trades'),body=panel.locator('#home-closed-trades-body');
  await panel.waitFor({state:'attached'});await page.waitForLoadState('networkidle');
  await page.evaluate(()=>{document.documentElement.classList.remove('v3-required');document.querySelector('main').hidden=false;});
  const now=Date.now(),iso=ms=>new Date(ms).toISOString();
  const trade=(id,net,closed)=>({id,symbol:'BTCUSDT',exchange:'bybit',instrument_type:'linear_perpetual',
    identity:{exchange:'bybit',instrument_id:'BTCUSDT',instrument_type:'linear_perpetual'},side:'LONG',
    entered_at:iso(now-3600000),closed_at:iso(closed),entry_price:100,exit_price:101,
    realized_pnl:net+1,net_pnl:net,entry_fee:.2,exit_fee:.3,exit_reason:id===1?'TAKE_PROFIT':'MANUAL_EXIT'});
  const snapshot=(served,asOf,mode='complete')=>{
    const partial=mode==='partial',empty=mode==='empty';
    const rows=mode==='complete'?[trade(1,-1,now-1000),trade(2,2,now-2000)]:[];
    return {version:'live-read-api-v1',mode:'bybit_live',served_at:iso(served),wallet:{availability:'UNAVAILABLE'},
      open_positions:{availability:'AVAILABLE',inventory_availability:'AVAILABLE',verified_inventory:true,
        as_of:iso(asOf),expires_at:iso(asOf+60000),items:[]},
      completed_trades:{availability:partial?'PARTIAL':'AVAILABLE',as_of:iso(asOf),expires_at:iso(asOf+60000),
        truncated:partial,items:rows,performance:{as_of:iso(asOf),expires_at:iso(asOf+60000),
          statistics:{availability:partial?'UNAVAILABLE':'AVAILABLE',as_of:iso(asOf),expires_at:iso(asOf+60000),
            count_24h:empty?0:2,wins_24h:empty?0:1,net_pnl_24h:empty?'0':'1'},
          fees:{availability:partial?'UNAVAILABLE':'AVAILABLE',as_of:iso(asOf),expires_at:iso(asOf+60000),execution_fees_24h:empty?'0':'.5'}},
        account_performance:{version:'bybit-account-performance-v1',availability:partial?'UNAVAILABLE':'AVAILABLE',
          as_of:iso(asOf),source_as_of:iso(asOf),scopes:{ACCOUNT_WIDE:{net:empty?'0':'1',realized:empty?'0':'1',
            funding:'0',fees:empty?'0':'.5',closed:empty?0:2,wins:empty?0:1}}}}};
  };
  const send=data=>page.evaluate(data=>window.dispatchEvent(new CustomEvent('rrr-v4-home-position-snapshot',
    {detail:{data,diagnostics:{estimated_server_time_ms:Date.now()}}})),data);
  await send(snapshot(now,now));
  assert.equal(await body.locator('tr').count(),2);
  assert.match(await page.locator('#home-closed-summary').innerText(),/Trades Closed: 2 \| Net P\/L: \+1\.00 USDT/);
  const firstRow=body.locator('tr').nth(0);
  assert.match(await firstRow.locator('td').nth(0).innerText(),/^BTC\s+BTCUSDT$/);
  assert.equal(await firstRow.locator('td').nth(3).innerText(),'100');
  assert.match(await firstRow.locator('td').nth(6).innerText(),/^59m$/);
  assert.equal(await firstRow.locator('td').nth(8).innerText(),'-1.00 USDT');
  assert.equal(await firstRow.locator('td').nth(9).innerText(),'Take Profit');
  assert.equal(await body.locator('tr').nth(1).locator('td').nth(9).innerText(),'Manual Exit');

  const unknownEntry=snapshot(now+500,now+500);unknownEntry.completed_trades.items[0].entered_at=null;
  await send(unknownEntry);
  assert.equal(await body.locator('tr').nth(0).locator('td').nth(5).innerText(),'—');
  assert.equal(await body.locator('tr').nth(0).locator('td').nth(6).innerText(),'—');

  const amounts=['2.14060925','2.39698031','2.30336768','1.5','3.03758956'];
  const five=snapshot(now+1000,now+1000);
  five.completed_trades.items=amounts.map((amount,index)=>({id:'close-'+index,
    symbol:['UNIUSDT','SUIUSDT','HBARUSDT','BTCUSDT','ETHUSDT'][index],exchange:'bybit',instrument_type:'linear_perpetual',
    identity:{exchange:'bybit',instrument_id:['UNIUSDT','SUIUSDT','HBARUSDT','BTCUSDT','ETHUSDT'][index],instrument_type:'linear_perpetual'},
    side:'LONG',entered_at:index<2?iso(now-3600000):null,closed_at:iso(now+900-index),
    entry_price:index<2?'9':null,exit_price:index<2?'10':null,realized_pnl:(Number(amount)+.2).toFixed(8),net_pnl:amount,
    entry_authority:index===2?'SOL':'MANUAL',entry_fee:'0.10',exit_fee:'0.10',exit_reason:null}));
  const total='11.37854680',financial=five.completed_trades;
  financial.performance.statistics={availability:'AVAILABLE',as_of:iso(now+1000),expires_at:iso(now+61000),
    count_24h:5,wins_24h:5,net_pnl_24h:total};
  financial.performance.fees={availability:'AVAILABLE',as_of:iso(now+1000),expires_at:iso(now+61000),execution_fees_24h:'1'};
  financial.account_performance.scopes.ACCOUNT_WIDE={net:total,realized:total,funding:'0',fees:'1',closed:5,wins:5};
  await send(five);
  assert.equal(await body.locator('tr').count(),5,'all five verified closes reach the homepage table');
  assert.match(await page.locator('#home-closed-summary').innerText(),/Trades Closed: 5 \| Net P\/L: \+11\.38 USDT/);
  const hbar=body.locator('tr').nth(2);
  assert.match(await hbar.locator('td').nth(0).innerText(),/HBARUSDT/);
  assert.equal(await hbar.locator('td').nth(2).innerText(),'SOL','verified entry authority is preserved');
  assert.equal(await hbar.locator('td').nth(3).innerText(),'—');
  assert.equal(await hbar.locator('td').nth(4).innerText(),'—');
  assert.equal(await hbar.locator('td').nth(5).innerText(),'—');
  assert.equal(await hbar.locator('td').nth(6).innerText(),'—');
  assert.equal(await hbar.locator('td').nth(8).innerText(),'+2.30 USDT');
  assert.equal(await hbar.locator('td').nth(10).innerText(),'0.10');
  assert.equal(await hbar.locator('td').nth(11).innerText(),'0.10');

  await send(snapshot(now+2000,now+2000,'partial'));
  assert.equal(await body.locator('tr').count(),5,'partial response retains last verified history rows');
  assert.match(await page.locator('#home-closed-trades-state').innerText(),/History STALE · Last known Bybit history/);

  await send(snapshot(now+3000,now+3000,'empty'));
  assert.equal(await body.locator('tr').count(),1,'verified empty history renders the explicit empty state row');
  assert.match(await body.innerText(),/No trades closed in the last 24 hours/);
  assert.match(await page.locator('#home-closed-summary').innerText(),/Trades Closed: 0 \| Net P\/L: 0\.00 USDT/);
  assert.deepEqual(errors,[]);assert(methods.every(method=>method==='GET'));
  console.log('PASS Bybit closed-trade table, partial-history retention, verified empty history and GET-only page requests');
 }finally{await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
