const assert=require('node:assert/strict'),fs=require('node:fs');
const {model,createRetention}=require('./homepage-performance.js');
const now=Date.now(),iso=n=>new Date(n).toISOString();
const trade=(id,closedAt,net=2,funding='-0.25')=>({id,symbol:'BTCUSDT',side:'LONG',entered_at:iso(closedAt-3600000),closed_at:iso(closedAt),entry_price:100,exit_price:101,realized_pnl:net+1,net_pnl:net,funding,entry_fee:.4,exit_fee:.6,exit_reason:'TAKE_PROFIT'});
const live=(served,asOf,values={})=>({version:'live-read-api-v1',mode:'bybit_live',served_at:iso(served),wallet:{availability:'UNAVAILABLE'},
  completed_trades:{availability:values.historyAvailability||'AVAILABLE',as_of:iso(asOf),expires_at:iso(asOf+60000),truncated:values.truncated===true,
    items:values.items===undefined?[trade('t-'+asOf,asOf-1000)]:values.items,
    performance:{as_of:iso(asOf),expires_at:iso(asOf+60000),
      statistics:{availability:values.statsAvailability||'AVAILABLE',as_of:iso(asOf),expires_at:iso(asOf+60000),count_24h:values.count??1,wins_24h:values.wins??1,net_pnl_24h:values.net??2},
      fees:{availability:values.feesAvailability||'AVAILABLE',as_of:iso(asOf),expires_at:iso(asOf+60000),execution_fees_24h:values.fees??.4}},
    account_performance:values.accountPerformance===false?undefined:{version:'bybit-account-performance-v1',availability:values.accountAvailability||'AVAILABLE',as_of:iso(asOf),
      scopes:values.scopes||{
        ACCOUNT_WIDE:{net:values.net??2,realized:values.net??2,funding:0,fees:values.fees??.4,closed:values.count??1,wins:values.wins??1},
        AI_ORIGIN:{net:'1.25',realized:'1.5',funding:'-.05',fees:'.25',closed:1,wins:1},
        MANUAL_ORIGIN:{net:'3.5',realized:'4',funding:'-.1',fees:'.5',closed:2,wins:1},
        MIXED_UNATTRIBUTED:{net:'4.25',realized:'4.5',funding:'-.1',fees:'.75',closed:1,wins:1}},
      attribution_remainder:values.remainder||{net:'4.25'}}},
  open_positions:{availability:'AVAILABLE',inventory_availability:'AVAILABLE',verified_inventory:true,as_of:iso(asOf),expires_at:iso(asOf+60000),items:[]}});

let cache=createRetention(),complete=live(now-1000,now-1000);
for(const flag of [true,false,null,undefined,'false']){
  const snapshot={...live(now,now),entry_capacity_available:flag};
  assert.equal(model(snapshot,now).capacityAvailable,typeof flag==='boolean'?flag:null);
}
{
  const d=live(now,now);
  d.entry_capacity={position_limit:3,occupied_slots:0,availability:'STALE',
    inventory_as_of:d.open_positions.as_of,inventory_expires_at:d.open_positions.expires_at};
  assert.equal(model(d,{},now).positionLimit,3);
  assert.equal(model(d,{},now).availableSlots,null);
  Object.assign(d.entry_capacity,{availability:'CURRENT',reserved_slots:1,available_slots:2,
    as_of:iso(now),expires_at:iso(now+30000)});
  assert.equal(model(d,{},now).availableSlots,2);
}
let merged=cache.apply(complete,now),result=model(merged,{},now);
assert.equal(result.net,2);assert.equal(result.fees,.4);assert.equal(result.trades.length,1);
assert.equal(result.trades[0].funding,'-0.25','verified history retains its funding field');
{
  const exchange=live(now,now);
  Object.assign(exchange.completed_trades.account_performance.scopes.ACCOUNT_WIDE,
    {closed_pnl:'10',embedded_funding:'0.2',funding:'-0.1',net:'9.7',closed_fees:'0.5'});
  const projection=model(exchange,{},now);
  assert.equal((projection.closedPnl-projection.embeddedFunding+projection.funding).toFixed(8),projection.net.toFixed(8));
  assert.equal(projection.closedFees,.5);
  const latest=createRetention();
  latest.apply(exchange,now);
  const newer=live(now+1000,now+1000,{net:50,historyAvailability:'PARTIAL',truncated:true});
  assert.equal(model(latest.apply(newer,now),{},now).net,9.7);
}
assert.equal(result.positions,0);assert.equal(result.open,0,'verified Bybit flat inventory is a valid zero');
assert.equal(model(complete,{},now,null,'AI_TRADING').positions,0);
assert.equal(model(complete,{},now,null,'AI_TRADING').open,0);
assert.equal(model(complete,{},now,null,'MANUAL_TRADING').positions,0);
assert.equal(model(complete,{},now,null,'MANUAL_TRADING').open,0);
assert.equal(model(complete,{},now,null,'AI_TRADING').net,1.25);
assert.equal(model(complete,{},now,null,'AI_TRADING').fees,.25);
assert.equal(model(complete,{},now,null,'MANUAL_TRADING').count,2);
assert.equal(model(complete,{},now,null,'MANUAL_TRADING').net,3.5);
assert.equal(result.attributionRemainder,4.25,'mixed and unattributed activity remains disclosed');
const scopeSnapshot=live(now,now);scopeSnapshot.open_positions.items=[
  {entry_authority:'SOL',side:'LONG',financials:{estimated_net_pnl_usdt:'1.1'}},
  {entry_authority:'MANUAL',side:'SHORT',financials:{estimated_net_pnl_usdt:'-2.2'}}];
assert.equal(model(scopeSnapshot,{},now,null,'AI_TRADING').open,1.1);
assert.equal(model(scopeSnapshot,{},now,null,'AI_TRADING').positions,1);
assert.equal(model(scopeSnapshot,{},now,null,'MANUAL_TRADING').open,-2.2);
assert.equal(model(scopeSnapshot,{},now,null,'MANUAL_TRADING').positions,1);
scopeSnapshot.open_positions.items.push({side:'LONG',financials:{estimated_net_pnl_usdt:7}});
assert.equal(model(scopeSnapshot,{},now,null,'AI_TRADING').open,null,'missing entry provenance makes scoped open P/L unavailable');
assert.equal(model(scopeSnapshot,{},now,null,'AI_TRADING').positions,null,'missing entry provenance makes scoped open count unavailable');
const missingAccount=live(now,now,{accountPerformance:false,net:999,fees:999});
assert.equal(model(missingAccount,{},now).net,null,'legacy managed-ledger P/L is never shown as account-wide');
assert.equal(model(missingAccount,{},now).fees,null,'legacy managed-ledger fees are not substituted');
const staleAccount=live(now,now,{accountAvailability:'STALE',net:-5.75,fees:1.25});
result=model(staleAccount,{},now);assert.equal(result.net,-5.75);assert.equal(result.fees,1.25);assert.equal(result.accountAvailability,'STALE');
const exchangeHistory=live(now,now,{items:[{...trade('exchange-row',now-1000),entered_at:null}]});
assert.equal(model(exchangeHistory,{},now).trades.length,1,'verified exchange close remains visible without invented entry time');
{
  const amounts=['2.14060925','2.39698031','2.30336768','1.5','3.03758956'];
  const rows=amounts.map((amount,index)=>({id:'close-'+index,symbol:'ASSET'+index+'USDT',side:'LONG',closed_at:iso(now-index),
    entered_at:index<2?iso(now-60000-index):null,entry_price:index<2?'9':null,exit_price:index<2?'10':null,
    net_pnl:amount,realized_pnl:amount,entry_fee:null,exit_fee:null,entry_authority:index===2?'SOL':'MANUAL'}));
  const five=live(now,now,{items:rows,count:5,wins:5,net:'11.37854680',fees:0});
  const accepted=createRetention().apply(five,now),fiveResult=model(accepted,{},now);
  assert.equal(fiveResult.trades.length,5,'retention and summary projection keep all five closes with optional metadata missing');
  assert.equal(fiveResult.count,5);
  assert.equal(fiveResult.net,11.3785468);
  assert.equal(fiveResult.trades[2].entry_authority,'SOL');
}
const mixed=live(now,now);
const row={availability:'AVAILABLE',mark_observed_at:iso(now),mark_expires_at:iso(now+10000),current_mark:'100'};
mixed.open_positions.items=[{...row,unrealized_pnl:'2',financials:{estimated_net_pnl_usdt:'1.5'}},
  {...row,unrealized_pnl:'0',financials:{estimated_net_pnl_usdt:null}}];
result=model(mixed,{},now);
assert.equal(result.open,2,'all gross when fees are missing on one position');
assert.equal(result.openGross,true);
assert.equal(model(mixed,{},now+11000).openStale,true);
mixed.open_positions.items[1].unrealized_pnl=null;
assert.equal(model(mixed,{},now).open,null,'do not report a partial sum');
mixed.open_positions.items[1].financials.estimated_net_pnl_usdt=0;
assert.equal(model(mixed,{},now).open,1.5,'prefer complete net including zero');
const stalePosition=live(now,now);
stalePosition.open_positions={availability:'STALE',inventory_availability:'AVAILABLE',verified_inventory:true,as_of:iso(now-300000),expires_at:iso(now-1000),items:[
  {id:'bybit-sol',position_type:'BYBIT_LIVE',exchange:'bybit',instrument_type:'linear_perpetual',
    identity:{exchange:'bybit',instrument_id:'SOLUSDT',instrument_type:'linear_perpetual'},symbol:'SOLUSDT',side:'SHORT',
    quantity:'2',entry_price:'95',entered_at:null,availability:'STALE',financials:{estimated_net_pnl_usdt:null,
      last_known_estimated_net_pnl_usdt:'3.25',last_known_estimated_net_pnl_as_of:iso(now-300000)}}]};
result=model(stalePosition,{},now);assert.equal(result.open,3.25);assert.equal(result.openStale,true);assert.equal(result.positions,1);

const gap=live(now,now);
gap.open_positions={availability:'UNAVAILABLE',items:[]};
const prior={...mixed.open_positions,as_of:iso(now-15000)};
result=model(gap,{},now,prior);
assert.equal(result.positions,2);
assert.equal(result.open,1.5);
assert.equal(result.inventoryAsOf,prior.as_of);
assert.ok(result.openStale&&result.stale);
assert.equal(result.capacityAvailable,null);
assert.equal(result.statsAvailability,'AVAILABLE');
assert.equal(model(gap,{},now).positions,null);
assert.equal(model(complete,{},now,prior).positions,0);

// Aggregate and fee freshness are evaluated independently.
const split=live(now,now,{items:[],truncated:true});
split.completed_trades.availability='PARTIAL';
split.completed_trades.performance.statistics={availability:'AVAILABLE',as_of:iso(now),expires_at:iso(now+60000),count_24h:7,wins_24h:4,net_pnl_24h:'12.5'};
split.completed_trades.performance.fees={availability:'UNAVAILABLE',as_of:iso(now),expires_at:iso(now+60000),execution_fees_24h:null};
result=model(split,{},now);assert.equal(result.net,2);assert.equal(result.count,1);assert.equal(result.fees,.4);
split.completed_trades.performance.statistics={availability:'UNAVAILABLE',as_of:iso(now),expires_at:iso(now+60000),count_24h:7,wins_24h:4,net_pnl_24h:'12.5'};
split.completed_trades.performance.fees={availability:'AVAILABLE',as_of:iso(now),expires_at:iso(now+60000),execution_fees_24h:'.8'};
result=model(split,{},now);assert.equal(result.net,2);assert.equal(result.fees,.4);
split.completed_trades.performance.statistics.availability='AVAILABLE';
split.completed_trades.performance.statistics.expires_at=iso(now-1000);
result=model(split,{},now);assert.equal(result.net,2);assert.equal(result.statsAvailability,'AVAILABLE');
assert.equal(result.feesAvailability,'AVAILABLE','legacy statistics freshness does not override the account contract');
result=model(split,{display:'RETAINED'},now);assert.equal(result.statsAvailability,'STALE');assert.equal(result.feesAvailability,'STALE');

// A newer partial response must not erase any independently verified lane.
let partial=live(now,now,{statsAvailability:'UNAVAILABLE',feesAvailability:'UNAVAILABLE',accountAvailability:'UNAVAILABLE',historyAvailability:'PARTIAL',items:[],truncated:true});
merged=cache.apply(partial,now);
assert.equal(merged.completed_trades.performance.statistics.net_pnl_24h,2);
assert.equal(merged.completed_trades.performance.statistics.availability,'STALE');
assert.equal(merged.completed_trades.performance.fees.execution_fees_24h,.4);
assert.equal(merged.completed_trades.performance.fees.availability,'STALE');
assert.equal(merged.completed_trades.availability,'STALE');assert.equal(merged.completed_trades.items.length,1);
result=model(merged,{},now);assert.equal(result.net,2);assert.equal(result.fees,.4);assert.equal(result.trades.length,1);
assert.equal(result.statsAvailability,'STALE');assert.equal(result.feesAvailability,'STALE');assert.equal(result.availability,'STALE');

// A delayed complete response cannot roll back any lane after the newer receipt.
merged=cache.apply(live(now-2000,now-2000,{net:-9,fees:4}),now);
assert.equal(merged.completed_trades.performance.statistics.net_pnl_24h,2);
assert.equal(merged.completed_trades.performance.fees.execution_fees_24h,.4);
assert.equal(merged.completed_trades.items[0].funding,'-0.25');

// Verified zero aggregates and verified empty history are valid newer values.
const verifiedEmpty=live(now+1000,now+1000,{count:0,wins:0,net:0,fees:0,items:[]});
merged=cache.apply(verifiedEmpty,now);
assert.equal(merged.completed_trades.performance.statistics.net_pnl_24h,0);
assert.equal(merged.completed_trades.performance.statistics.count_24h,0);
assert.equal(merged.completed_trades.performance.fees.execution_fees_24h,0);
assert.deepEqual(merged.completed_trades.items,[]);assert.equal(merged.completed_trades.availability,'AVAILABLE');
result=model(merged,{},now);assert.equal(result.net,0);assert.equal(result.fees,0);assert.equal(result.count,0);assert.equal(result.trades.length,0);

// Partial, stale and unavailable cycles retain those zero/empty verified lanes;
// a later complete response advances each independently.
for(const mode of [
  {statsAvailability:'UNAVAILABLE',feesAvailability:'UNAVAILABLE',accountAvailability:'UNAVAILABLE',historyAvailability:'PARTIAL',items:[],truncated:true},
  {statsAvailability:'STALE',feesAvailability:'STALE',accountAvailability:'STALE',historyAvailability:'STALE',items:[]},
  {statsAvailability:'UNAVAILABLE',feesAvailability:'UNAVAILABLE',accountAvailability:'UNAVAILABLE',historyAvailability:'UNAVAILABLE',items:[]}
]){
  merged=cache.apply(live(now+2000,now+2000,mode),now);
  assert.equal(merged.completed_trades.performance.statistics.net_pnl_24h,0);
  assert.equal(merged.completed_trades.performance.statistics.availability,'STALE');
  assert.equal(merged.completed_trades.performance.fees.execution_fees_24h,0);
  assert.equal(merged.completed_trades.performance.fees.availability,'STALE');
  assert.deepEqual(merged.completed_trades.items,[]);assert.equal(merged.completed_trades.availability,'STALE');
  result=model(merged,{},now);assert.equal(result.net,0);assert.equal(result.fees,0);assert.equal(result.trades.length,0);
  assert.equal(result.statsAvailability,'STALE');assert.equal(result.feesAvailability,'STALE');
}
merged=cache.apply(live(now+3000,now+3000,{count:3,wins:1,net:-1.25,fees:.75}),now);
result=model(merged,{},now);assert.equal(result.net,-1.25);assert.equal(result.fees,.75);assert.equal(result.count,3);
assert.equal(result.availability,'AVAILABLE');assert.equal(result.trades.length,1);

class Element{constructor(scope){this.children=[];this.dataset={};this.textContent='';this.handlers={};this.attributes={};if(scope)this.dataset.performanceScope=scope;}append(...items){this.children.push(...items);}replaceChildren(...items){this.children=items;}addEventListener(type,fn){this.handlers[type]=fn;}setAttribute(name,value){this.attributes[name]=value;}click(){this.handlers.click?.();}}
const ids=['home-trading-performance','home-performance-time','performance-attribution-note',...['net','open','positions','closed','fees','win-rate'].flatMap(key=>['performance-'+key,'performance-'+key+'-note'])];
const nodes=new Map(ids.map(id=>[id,new Element()])),tabs=['ACCOUNT_WIDE','AI_TRADING','MANUAL_TRADING'].map(scope=>new Element(scope)),listeners={};
const window={addEventListener:(type,fn)=>(listeners[type]??=[]).push(fn),dispatchEvent:event=>(listeners[event.type]||[]).forEach(fn=>fn(event))};
const context=require('node:vm').createContext({window,document:{getElementById:id=>nodes.get(id)||null,querySelectorAll:()=>tabs},Date,Intl,structuredClone,
  CustomEvent:class{constructor(type,options){this.type=type;this.detail=options.detail;}}});
require('node:vm').runInContext(fs.readFileSync('homepage-performance.js','utf8'),context);
const render=data=>window.dispatchEvent({type:'rrr-v4-home-position-snapshot',detail:{data}});
render(live(now-1000,now-1000));
assert.match(nodes.get('performance-attribution-note').textContent,/Mixed \/ unattributed.*4\.25 USDT/);
tabs[1].click();assert.equal(nodes.get('performance-net').textContent,'+1.25 USDT');
assert.equal(tabs[1].attributes['aria-selected'],'true');
render(live(now,now));assert.equal(nodes.get('performance-net').textContent,'+1.25 USDT','automatic refresh preserves selected scope');
tabs[2].click();assert.equal(nodes.get('performance-net').textContent,'+3.50 USDT');
render(live(now,now,{statsAvailability:'UNAVAILABLE',feesAvailability:'UNAVAILABLE',accountAvailability:'UNAVAILABLE',historyAvailability:'PARTIAL',items:[],truncated:true}));
assert.match(nodes.get('performance-net-note').textContent,/STALE · Last verified Bybit account performance/);
assert.match(nodes.get('performance-fees-note').textContent,/STALE · Last verified Bybit fees/);
assert.match(nodes.get('performance-win-rate-note').textContent,/STALE/);
assert.match(nodes.get('home-performance-time').textContent,/Bybit financial source.*STALE.*Last known values/);
assert.equal(nodes.get('home-performance-time').dataset.tone,'warning');
render(live(now+1000,now+1000,{net:6.5,fees:.2}));
assert.match(nodes.get('home-performance-time').textContent,/Bybit financial source.*Current/);
assert.notEqual(nodes.get('home-performance-time').dataset.tone,'warning');
assert(!/STANDALONE_PAPER|PAIRED_PAPER|MANUAL_BYBIT_MIRROR|paper-read-api-v1/.test(fs.readFileSync('homepage-performance.js','utf8')),
  'Trading Performance has no legacy paper source path');
assert(!/fetch\(|setInterval\(/.test(fs.readFileSync('homepage-performance.js','utf8')),'display code does not add polling');
const pageSource=fs.readFileSync('index.html','utf8'),section=pageSource.match(/<section id="home-trading-performance"[\s\S]*?<\/section>/)?.[0]||'';
assert.match(section,/>Trading Performance</);assert.equal((section.match(/data-performance-scope=/g)||[]).length,3);
assert.equal((section.match(/<article>/g)||[]).length,6,'the existing six metric boxes remain in place');
console.log('PASS: independently retained Bybit statistics, fees and closed history survive repeated partial/stale/unavailable cycles, newer zero/empty snapshots and out-of-order responses.');
