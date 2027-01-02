const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium}=require('playwright');
const server=http.createServer((req,res)=>{let file=path.join(__dirname,new URL(req.url,'http://local').pathname);if(file.endsWith(path.sep))file+='index.html';fs.readFile(file,(e,b)=>{if(e)return res.writeHead(404).end();res.setHeader('Content-Type',file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(b);});});
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch({headless:true,channel:'msedge'});
  try{
    const page=await browser.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/v4/live',route=>{
      const now=Date.now(),iso=offset=>new Date(now+offset).toISOString();
      const amounts=['2.14060925','2.39698031','2.30336768','1.5','3.03758956'];
      const symbols=['UNIUSDT','SUIUSDT','HBARUSDT','BTCUSDT','ETHUSDT'];
      const rows=amounts.map((amount,index)=>({id:'close-'+index,symbol:symbols[index],exchange:'bybit',side:'LONG',
        entered_at:index<2?iso(-3600000):null,closed_at:iso(-1000-index),entry_price:index<2?'9':null,exit_price:index<2?'10':null,
        entry_authority:index===2?'SOL':'MANUAL',entry_fee:'0.10',exit_fee:'0.10',
        realized_pnl:(Number(amount)+.2).toFixed(8),net_pnl:amount,exit_reason:null}));
      return route.fulfill({json:{version:'live-read-api-v1',mode:'bybit_live',served_at:iso(0),
        wallet:{availability:'UNAVAILABLE'},open_positions:{availability:'AVAILABLE',items:[]},
        completed_trades:{availability:'AVAILABLE',items:rows},latest_cycle:{availability:'AVAILABLE',status:'OK',started_at:iso(-1000),
          monitoring:{status:'OK',requested_positions:0,monitored_count:0,unmonitored:[]}},
        sentiment:{availability:'UNAVAILABLE'}}});
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/v4/`);
    const rows=page.locator('#trades-list tbody tr');
    await page.waitForFunction(()=>document.querySelectorAll('#trades-list tbody tr').length===5);
    const hbar=rows.nth(2);
    assert.match(await hbar.innerText(),/HBARUSDT/);
    assert.match(await hbar.innerText(),/SOL/);
    assert.match(await hbar.innerText(),/— → —/);
    assert.match(await hbar.innerText(),/0\.10 \/ 0\.10/);
    assert.match(await hbar.innerText(),/2\.30 USDT/);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
