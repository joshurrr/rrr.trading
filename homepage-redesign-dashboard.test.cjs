'use strict';
// Focused DOM/feed contract regression; no browser or network required.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{performance}=require('node:perf_hooks');
class Element {
 constructor(){this.children=[];this.dataset={};this.textContent='';this.attrs={};this.style={flexBasis:'',display:'',setProperty(){}};}
 append(...children){for(const child of children){const node=typeof child==='string'?{textContent:child}:child;node.parent=this;this.children.push(node);}}
 prepend(child){child.parent=this;this.children.unshift(child);}
 remove(){this.parent.children=this.parent.children.filter(child=>child!==this);}
 replaceChildren(...children){this.children=children;}
 setAttribute(k,v){this.attrs[k]=v;}
 addEventListener(k,fn){this['on'+k]=fn;}
 click(){this.onclick?.();}
 removeAttribute(k){delete this.attrs[k];}
 querySelector(selector){return this.children.find(child=>'.'+child.className===selector)||null;}
}
async function scenario({failure=false,tickerMissing=false,tickerExpired=false,count=0,missing=false,retained=false,stale=false,fearStale=false,sampled=false,staleSampled=false,sampledNull=false}={}){
 const nodes=new Map(),listeners={},requests=[],renders=[];
 for(const id of ['v4-overview','home-market-cards','home-market-updated','home-market-pulse','home-breadth-crypto','home-breadth-stock','home-pulse-daily-title',
   ...['daily','coverage','source','condition','condition-title','condition-note','frames','summary'].map(key=>'home-pulse-'+key)])nodes.set(id,new Element());
 const document={hidden:false,referrer:'',documentElement:{classList:{contains:()=>false}},body:{dataset:{},id:'home'},getElementById:id=>nodes.get(id)||null,querySelector:()=>null,createElement:()=>new Element(),createElementNS:()=>new Element(),createTextNode:text=>({textContent:text}),addEventListener:()=>{}};
 const at=new Date(Date.now()-1000).toISOString(),expires=new Date(Date.now()+60000).toISOString();
 const observed={state:'CURRENT',source_at:at,observed_at:at,expires_at:expires};
 const data={version:'live-read-api-v1',mode:'bybit_live',served_at:at,open_positions:{availability:'AVAILABLE',items:Array.from({length:count},()=>({side:'LONG',symbol:'BTCUSDT',mark_expires_at:expires,financials:{estimated_net_pnl_usdt:2}}))},overview:{breadth:{...observed,health:'AVAILABLE',values:{rising_24h_pct:60,falling_24h_pct:40,assets_included:2}},fear_greed:{...observed,values:{value:0,classification:'Extreme Fear'}},nasdaq:{source:'BYBIT',instrument:'QQQUSDT',quote_currency:'USDT',...observed,value:100,frames:{}},research:{catalogue:{state:'CURRENT',observed_at:at,pool_asset_count:2,assessed_count:2,eligible_count:2,assets:['BTC','ETH'].map(symbol=>({symbol:symbol+'USDT',pair:symbol+'USDT/USDT:USDT',technically_assessed:true,price:100,change_24h_pct:2.5}))}}}};
 data.market_prices=Object.fromEntries(['BTCUSDT','ETHUSDT'].map((symbol,i)=>[symbol,{identity:{exchange:'bybit',instrument_id:symbol,instrument_type:'linear_perpetual'},symbol,source:'bybit',availability:'AVAILABLE',price:i?3500:68000,change_24h_pct:i?-1.25:2.5,source_at:at,observed_at:at,expires_at:expires}]));
 data.overview.research={state:'UNAVAILABLE',reasons:['saved_research_unavailable']};
 if(tickerMissing||missing)delete data.market_prices;
 if(tickerExpired)for(const item of Object.values(data.market_prices))item.expires_at=new Date(Date.now()-1).toISOString();
 if(missing)data.overview={};
 if(stale){data.overview.breadth.expires_at=new Date(Date.now()-1).toISOString();}
 if(sampledNull){data.overview.sampled_breadth=null;data.overview.crypto_breadth={...observed,tracked:4,frames:Object.fromEntries(['5m','15m','1h','4h'].map(tf=>[tf,{up_pct:50,down_pct:25,covered:3}]))};}
 if(sampled)data.overview.sampled_breadth={...observed,expires_at:staleSampled?new Date(Date.now()-1).toISOString():expires,version:'bybit-market-breadth-v2',frames:{
   '24h':{tracked:4,valid:4,bullish:3,bearish:1,neutral:0,status:'AVAILABLE'},
   '5m':{tracked:4,valid:2,bullish:1,bearish:0,neutral:1,baseline_at:at,status:'PARTIAL'},
   '15m':{tracked:4,valid:0,bullish:0,bearish:0,neutral:0,status:'WARMING_UP',...(staleSampled?{last_valid:{tracked:4,valid:3,bullish:2,bearish:1,neutral:0,status:'PARTIAL',source_at:at,observed_at:at,expires_at:new Date(Date.now()-1).toISOString(),baseline_at:at}}:{})},
   '1h':{tracked:4,valid:2,bullish:1,bearish:1,neutral:0,baseline_at:at,status:'PARTIAL'},
   '4h':{tracked:4,valid:4,bullish:2,bearish:1,neutral:1,baseline_at:at,status:'AVAILABLE'}}};
 if(fearStale)data.overview.fear_greed.state='STALE';
 if(!missing)data.overview.nasdaq.frames={'15m':{state:'AVAILABLE',return_pct:-0.7,direction:'FALLING'}};
 const window={addEventListener:(type,fn)=>(listeners[type]??=[]).push(fn),dispatchEvent:e=>(listeners[e.type]||[]).forEach(fn=>fn(e)),HomeDemoPositions:{render:(value,loading)=>{renders.push({value,loading});window.dispatchEvent({type:'rrr-v4-home-position-snapshot',detail:{data:value,diagnostics:{display:retained?'RETAINED':'CURRENT'}}});}}};window.parent=window;window.PublicFinancialSnapshot={Cache:class{accept(value){this.value=value;return true;}fail(){this.value=null;}display(){return {data:this.value||null,diagnostics:{state:this.value?'CURRENT':'API_UNAVAILABLE'}};}}};
 const context=vm.createContext({window,document,location:{origin:'https://rrr.trading'},Intl,Date,URL,AbortController,AbortSignal,performance,console,CustomEvent:class{constructor(type,options){this.type=type;this.detail=options?.detail;}},setInterval:()=>0,setTimeout,clearTimeout,fetch:async url=>{requests.push(url);if(url.endsWith('/v4/live')){if(failure)throw Error('unavailable');return {ok:true,status:200,headers:{get:()=>null},json:async()=>data};}return {ok:false,status:404};}});
 vm.runInContext(fs.readFileSync('homepage-redesign-dashboard.js','utf8'),context);
 vm.runInContext(fs.readFileSync('v4-overview.js','utf8'),context);
 await new Promise(resolve=>setImmediate(resolve));
 assert(requests.includes('https://v4.rrr.trading/v4/live'),'homepage reads the Bybit Live snapshot');
 assert(!requests.some(url=>url.endsWith('/v4/paper')),'homepage price availability does not depend on the legacy paper endpoint');
 assert(renders.some(r=>r.loading===false),'position renderer independently receives completion');
 const cards=nodes.get('home-market-cards').children;
 assert.deepEqual(cards.map(card=>card.children[0].textContent),['BTC','ETH','QQQUSDT · ETF perp','Fear & Greed']);
 const [btcCard,ethCard,nasdaq,fear]=cards;
 if(sampled){
   const [short,warming,hour,fourHour]=nodes.get('home-pulse-frames').children;
   assert.equal(nodes.get('home-pulse-frames').children.length,4,'all four timeframe cards render');
   assert.equal(short.children[1].children.find(item=>item.dataset.kind==='neutral').style.flexBasis,'25%');
   assert.equal(short.children[1].children.find(item=>item.dataset.kind==='missing').style.flexBasis,'50%');
   if(staleSampled){assert.equal(warming.children[0].children[1].textContent,'50% / 25%');assert.equal(warming.children[2].textContent,'Stale · 3/4 covered');}
   else assert.equal(warming.children[1].textContent,'Building ticker history');
   assert.match(hour.children[0].children[1].textContent,/25%/);
   assert.match(fourHour.children[0].children[1].textContent,/50%/);
   if(staleSampled)assert.equal(short.children[2].textContent,'Stale · 2/4 covered','stale sample is retained and labeled');
   assert.match(nodes.get('home-pulse-source').textContent,/Bybit ticker sample/);
   assert.equal(nodes.get('home-pulse-summary').children.length,0,'crypto summary is no longer rendered');
 }
 if(sampledNull)assert.match(nodes.get('home-pulse-frames').children[0].children[0].children[1].textContent,/%/,'null new-field response retains compatible legacy breadth');
 const daily=nodes.get('home-pulse-daily'),coverage=nodes.get('home-pulse-coverage');
 if(failure||missing){assert(cards.every(card=>card.children[1].textContent==='Unavailable'));}
 else{
 if(tickerMissing){assert.equal(btcCard.children[1].textContent,'Unavailable');assert.equal(ethCard.children[1].textContent,'Unavailable');}
  else{assert.equal(cards[0].children[1].textContent,'68,000 USDT');assert(cards[0].children[2].textContent.includes('+2.5%'));assert(cards[1].children[2].textContent.includes('-1.25%'));assert(cards[0].children[2].textContent.includes('Last traded'));assert.equal(cards[0].dataset.instrumentType,'linear_perpetual');assert(cards[0].title.includes('Source:'));}
 assert.equal(daily.children.map(node=>node.textContent).join(''),'60% Bullish / 40% Bearish');
 assert.equal(coverage.hidden,!stale);
 if(stale)assert.equal(coverage.textContent,'Stale');
 assert.equal(nasdaq.children[1].textContent,'100.00 USDT');
 assert.equal(nasdaq.children[2].children[0].textContent,'↘ -0.70% 15m');
 assert.equal(nasdaq.querySelector('.home-nasdaq-footer').children[1].textContent,'Bybit · Completed 5m close');
 assert.equal(fear.children[1].textContent,'0 / 100');
 assert.equal(fear.children[2].textContent,'Extreme Fear');
 assert.match(fear.title,/Source: .*AEST/);
 assert.equal(fear.dataset.state,fearStale?'STALE':'CURRENT');
 if(!tickerMissing)for(const card of [btcCard,ethCard])assert.equal(card.dataset.state,tickerExpired?'STALE':'CURRENT');
 assert.equal(nodes.get('home-market-updated').textContent.includes('Refresh failed'),retained);
 }
 assert.equal(renders.at(-1).value,failure?null:data,'market availability never discards position data');
  assert.equal(requests.length,1,'only the existing live snapshot request');
 if(sampled&&!staleSampled&&!failure){
   const emit=()=>window.dispatchEvent({type:'rrr-v4-home-position-snapshot',detail:{data}});
   const title=()=>nodes.get('home-pulse-condition-title').textContent;
   const tone=()=>nodes.get('home-pulse-condition').dataset.tone;
   assert.equal(title(),'BULLISH MARKET - INTRADAY EVIDENCE INCOMPLETE');assert.equal(tone(),'mixed');
   Object.assign(data.overview.breadth.values,{rising_24h_pct:20,falling_24h_pct:80});emit();
   assert.equal(title(),'BEARISH MARKET - INTRADAY EVIDENCE INCOMPLETE');assert.equal(tone(),'mixed');
   const sample=data.overview.sampled_breadth;
   sample.display_momentum={};
   for(const tf of ['5m','15m','1h','4h']){
     Object.assign(sample.frames[tf],{valid:4,bullish:1,bearish:3,neutral:0});
     sample.display_momentum[tf]={paired:4,median_pct:-2,delta_pp:-1,improving_pct:0,deteriorating_pct:75};
   }
   data.market_prices.BTCUSDT.change_24h_pct=-2;
   data.market_prices.BTCUSDT.source_at=new Date().toISOString();
   data.market_prices.BTCUSDT.observed_at=data.market_prices.BTCUSDT.source_at;
   emit();assert.equal(title(),'STRONG BEARISH MOMENTUM');assert.equal(tone(),'negative');
   for(const tf of ['5m','15m'])Object.assign(sample.frames[tf],{bullish:3,bearish:1});
   for(const tf of ['5m','15m'])Object.assign(sample.display_momentum[tf],{median_pct:2,delta_pp:1,improving_pct:75,deteriorating_pct:0});
   emit();assert.equal(title(),'BEARISH MARKET - MIXED MOMENTUM');assert.equal(tone(),'mixed');
   for(const tf of ['5m','15m','1h','4h']){
     Object.assign(sample.frames[tf],{bullish:1,bearish:3});
     Object.assign(sample.display_momentum[tf],{median_pct:-2,delta_pp:0,improving_pct:25,deteriorating_pct:25});
   }
   emit();assert.equal(title(),'BEARISH MARKET - MIXED MOMENTUM','opposing returns alone do not establish weakening momentum');
   for(const tf of ['5m','15m']){
     Object.assign(sample.display_momentum[tf],{delta_pp:1,improving_pct:75,deteriorating_pct:0});
   }
   emit();assert.equal(title(),'BEARISH MARKET - MOMENTUM WEAKENING','paired historical changes support weakening momentum');
   for(const tf of ['5m','15m']){
     Object.assign(sample.frames[tf],{bullish:3,bearish:1});
     Object.assign(sample.display_momentum[tf],{median_pct:2,delta_pp:1,improving_pct:75,deteriorating_pct:0});
   }
   Object.assign(sample.frames['1h'],{bullish:3,bearish:1});
   Object.assign(sample.display_momentum['1h'],{median_pct:2,delta_pp:1,improving_pct:75,deteriorating_pct:0});
   emit();assert.equal(title(),'POTENTIAL BULLISH REVERSAL');assert.equal(tone(),'mixed');
   Object.assign(data.overview.breadth.values,{rising_24h_pct:50,falling_24h_pct:50});emit();
   assert.equal(title(),'MIXED MARKET - NO CLEAR DIRECTION');assert.equal(tone(),'mixed');
   data.overview.stock_breadth={...observed,version:'bybit-stock-breadth-v1',universe:'bybit_listed_equity_perpetual_subset',status:'PARTIAL',frames:{'24h':{eligible:10,covered:8,advancing:1,declining:7,unchanged:0}}};
   emit();assert.equal(title(),'MIXED MARKET - NO CLEAR DIRECTION','stock evidence cannot override crypto');
   const stockNodes=new Map([...nodes.keys()].map(id=>[id,new Element()]));
   const stockWindow={};
   vm.runInNewContext(fs.readFileSync('stock-breadth-panel.js','utf8'),{
     window:stockWindow,document:{getElementById:id=>stockNodes.get(id),createElement:()=>new Element(),createTextNode:text=>({textContent:text})},Intl,Date
   });
   stockWindow.StockBreadthPanel.render(data.overview.stock_breadth,Date.now());
   assert.equal(stockNodes.get('home-pulse-condition-title').textContent,'Bearish stock perpetuals');
   data.overview.stock_breadth.status='STALE';
   stockWindow.StockBreadthPanel.render(data.overview.stock_breadth,Date.now());
   assert.equal(stockNodes.get('home-pulse-condition-title').textContent,'Stock breadth stale');
   delete data.overview.sampled_breadth;delete data.overview.breadth;emit();
   assert.equal(title(),'MIXED MARKET - NO CLEAR DIRECTION','failed refresh retains original snapshot');
 }
  if(data.market_prices&&!failure){
    const emit=()=>window.dispatchEvent({type:'rrr-v4-home-position-snapshot',detail:{data}}),btc=data.market_prices.BTCUSDT,eth=data.market_prices.ETHUSDT;
    btc.availability='PARTIAL';btc.source_at=new Date(Date.now()+1000).toISOString();btc.observed_at=btc.source_at;btc.expires_at=new Date(Date.now()+61000).toISOString();btc.price=69000;delete btc.change_24h_pct;
    eth.availability='UNAVAILABLE';emit();assert.equal(cards[0].children[1].textContent,'69,000 USDT','valid BTC quote remains available without change or ETH quote');assert.equal(cards[0].dataset.state,'PARTIAL','incomplete ancillary data does not hide a valid price');assert.equal(cards[1].dataset.state,'STALE','failed ETH refresh retains its last verified quote as stale');
    btc.source_at=new Date(Date.now()-60000).toISOString();btc.observed_at=btc.source_at;btc.price=1;emit();assert.equal(cards[0].children[1].textContent,'69,000 USDT','out-of-order BTC observation is rejected');
    assert.equal(ethCard.children[1].textContent,'3,500 USDT');
    Object.assign(eth,{availability:'AVAILABLE',price:3600,source_at:new Date().toISOString(),observed_at:new Date().toISOString(),expires_at:expires});
    emit();
    assert.equal(ethCard.children[1].textContent,'3,600 USDT');
    assert.equal(ethCard.dataset.state,'CURRENT');
    assert.equal(btcCard.children[1].textContent,'69,000 USDT','ETH recovery is independent of the rejected BTC observation');
  }
}
(async()=>{
 await scenario();
 await scenario({sampled:true});await scenario({sampled:true,staleSampled:true});await scenario({sampledNull:true});await scenario({tickerMissing:true});await scenario({tickerExpired:true});
 await scenario({count:1});await scenario({failure:true});await scenario({missing:true,count:1});await scenario({retained:true});await scenario({stale:true});await scenario({fearStale:true});
 const html=fs.readFileSync('index.html','utf8');
 for(const name of ['script.js','candidate-progress.js','trading-universe.js','v3-generation.js'])assert(!html.includes('src="'+name)&&!html.includes('src="/'+name),name+' removed from homepage');
 assert(!/home-theme-list|home-event-list|home-current-title|home-recent-list|home-position-metrics|home-performance-panel|main hidden/.test(html));
 const market=html.indexOf('class="home-market-strip"'),positions=html.indexOf('id="home-demo-positions"');
 assert(market>=0&&positions>market);
  console.log('PASS: independent Bybit BTC/ETH quote freshness, stale retention, out-of-order rejection, missing 24h change, last-traded identity, zero values, and one live snapshot request.');
})().catch(error=>{console.error(error);process.exitCode=1;});
