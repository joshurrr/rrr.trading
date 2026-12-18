const assert=require('node:assert/strict'),fs=require('node:fs');
const {model,createRetention}=require('./homepage-performance.js');
const now=Date.now(),iso=n=>new Date(n).toISOString();
const trade=(id,closedAt,net=2,funding='-0.25')=>({id,symbol:'BTCUSDT',side:'LONG',entered_at:iso(closedAt-3600000),closed_at:iso(closedAt),entry_price:100,exit_price:101,realized_pnl:net+1,net_pnl:net,funding,entry_fee:.4,exit_fee:.6,exit_reason:'TAKE_PROFIT'});
const live=(served,asOf,values={})=>({version:'live-read-api-v1',mode:'bybit_live',served_at:iso(served),wallet:{availability:'UNAVAILABLE'},
  completed_trades:{availability:values.historyAvailability||'AVAILABLE',as_of:iso(asOf),expires_at:iso(asOf+60000),truncated:values.truncated===true,
    items:values.items===undefined?[trade('t-'+asOf,asOf-1000)]:values.items,
    performance:{as_of:iso(asOf),expires_at:iso(asOf+60000),
      statistics:{availability:values.statsAvailability||'AVAILABLE',as_of:iso(asOf),expires_at:iso(asOf+60000),count_24h:values.count??1,wins_24h:values.wins??1,net_pnl_24h:values.net??2},
      fees:{availability:values.feesAvailability||'AVAILABLE',as_of:iso(asOf),expires_at:iso(asOf+60000),execution_fees_24h:values.fees??.4}}},
  open_positions:{availability:'AVAILABLE',inventory_availability:'AVAILABLE',verified_inventory:true,as_of:iso(asOf),expires_at:iso(asOf+60000),items:[]}});

let cache=createRetention(),complete=live(now-1000,now-1000);
for(const flag of [true,false,null,undefined,'false']){
  const snapshot={...live(now,now),entry_capacity_available:flag};
  assert.equal(model(snapshot,now).capacityAvailable,typeof flag==='boolean'?flag:null);
}
let merged=cache.apply(complete,now),result=model(merged,{},now);
assert.equal(result.net,2);assert.equal(result.fees,.4);assert.equal(result.trades.length,1);
assert.equal(result.trades[0].funding,'-0.25','verified history retains its funding field');
assert.equal(result.positions,0);assert.equal(result.open,0,'verified Bybit flat inventory is a valid zero');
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
result=model(split,{},now);assert.equal(result.net,12.5);assert.equal(result.count,7);assert.equal(result.fees,null);
split.completed_trades.performance.statistics={availability:'UNAVAILABLE',as_of:iso(now),expires_at:iso(now+60000),count_24h:7,wins_24h:4,net_pnl_24h:'12.5'};
split.completed_trades.performance.fees={availability:'AVAILABLE',as_of:iso(now),expires_at:iso(now+60000),execution_fees_24h:'.8'};
result=model(split,{},now);assert.equal(result.net,null);assert.equal(result.fees,.8);
split.completed_trades.performance.statistics.availability='AVAILABLE';
split.completed_trades.performance.statistics.expires_at=iso(now-1000);
result=model(split,{},now);assert.equal(result.net,12.5);assert.equal(result.statsAvailability,'STALE');
assert.equal(result.feesAvailability,'AVAILABLE','expired statistics do not stale independent current fees');
result=model(split,{display:'RETAINED'},now);assert.equal(result.statsAvailability,'STALE');assert.equal(result.feesAvailability,'STALE');

// A newer partial response must not erase any independently verified lane.
let partial=live(now,now,{statsAvailability:'UNAVAILABLE',feesAvailability:'UNAVAILABLE',historyAvailability:'PARTIAL',items:[],truncated:true});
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
  {statsAvailability:'UNAVAILABLE',feesAvailability:'UNAVAILABLE',historyAvailability:'PARTIAL',items:[],truncated:true},
  {statsAvailability:'STALE',feesAvailability:'STALE',historyAvailability:'STALE',items:[]},
  {statsAvailability:'UNAVAILABLE',feesAvailability:'UNAVAILABLE',historyAvailability:'UNAVAILABLE',items:[]}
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

class Element{constructor(){this.children=[];this.dataset={};this.textContent='';}append(...items){this.children.push(...items);}replaceChildren(...items){this.children=items;}}
const ids=['home-trading-performance','home-performance-time',...['net','open','positions','closed','fees','win-rate'].flatMap(key=>['performance-'+key,'performance-'+key+'-note'])];
const nodes=new Map(ids.map(id=>[id,new Element()])),listeners={};
const window={addEventListener:(type,fn)=>(listeners[type]??=[]).push(fn),dispatchEvent:event=>(listeners[event.type]||[]).forEach(fn=>fn(event))};
const context=require('node:vm').createContext({window,document:{getElementById:id=>nodes.get(id)||null},Date,Intl,structuredClone,
  CustomEvent:class{constructor(type,options){this.type=type;this.detail=options.detail;}}});
require('node:vm').runInContext(fs.readFileSync('homepage-performance.js','utf8'),context);
const render=data=>window.dispatchEvent({type:'rrr-v4-home-position-snapshot',detail:{data}});
render(live(now-1000,now-1000));
render(live(now,now,{statsAvailability:'UNAVAILABLE',feesAvailability:'UNAVAILABLE',historyAvailability:'PARTIAL',items:[],truncated:true}));
assert.match(nodes.get('performance-net-note').textContent,/STALE · Last verified aggregate/);
assert.match(nodes.get('performance-fees-note').textContent,/STALE · Last verified execution fees/);
assert.match(nodes.get('performance-win-rate-note').textContent,/STALE · Last verified aggregate/);
assert(!/STANDALONE_PAPER|PAIRED_PAPER|MANUAL_BYBIT_MIRROR|paper-read-api-v1/.test(fs.readFileSync('homepage-performance.js','utf8')),
  'Trading Performance has no legacy paper source path');
assert(!/fetch\(|setInterval\(/.test(fs.readFileSync('homepage-performance.js','utf8')),'display code does not add polling');
console.log('PASS: independently retained Bybit statistics, fees and closed history survive repeated partial/stale/unavailable cycles, newer zero/empty snapshots and out-of-order responses.');
