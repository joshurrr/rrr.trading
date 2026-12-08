const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {model}=require('./homepage-performance.js');
const now=Date.now(),iso=n=>new Date(n).toISOString();
const trade=(id,age,gross,net)=>({id,symbol:'BTCUSDT',side:'LONG',entered_at:iso(now-age-3600000),closed_at:iso(now-age),entry_price:100,exit_price:101,realized_pnl:gross,net_pnl:net,entry_fee:1,exit_fee:1,exit_reason:'TAKE_PROFIT'});
const fixture=()=>({version:'paper-read-api-v1',mode:'paper',served_at:iso(now),wallet:{realized_pnl:25},completed_trades:{availability:'AVAILABLE',as_of:iso(now),items:[trade('old',86400001,20,18),trade('recent',1000,5,3)]},open_positions:{availability:'AVAILABLE',inventory_availability:'AVAILABLE',items:[{side:'SHORT',position_type:'STANDALONE_PAPER',availability:'AVAILABLE',mark_expires_at:iso(now+60000),financials:{estimated_net_pnl_usdt:-2}}]}});
let d=fixture(),r=model(d,{},now);assert.equal(r.net,3);assert.equal(r.count,1);assert.equal(r.open,-2);assert.equal(r.shorts,1);assert.equal(r.fees,null);
d=fixture();d.open_positions.items.push({...d.open_positions.items[0],position_type:'PAIRED_PAPER'}, {...d.open_positions.items[0],position_type:'MANUAL_BYBIT_MIRROR'});r=model(d,{},now);assert.deepEqual(r.sources,{STANDALONE_PAPER:1,PAIRED_PAPER:1,MANUAL_BYBIT_MIRROR:1});
d=fixture();d.completed_trades.items.push(trade('newest',100,-4,-6));d.wallet.realized_pnl=21;r=model(d,{},now);assert.equal(r.net,-3);assert.equal(r.count,2);assert.equal(r.trades[0].id,'newest');
d=fixture();d.completed_trades.items[1].entered_at=iso(now-3*86400000);assert.equal(model(d,{},now).fees,null,'fees on recent closes are not fees paid in the window');
// Settled ledger age is not valuation age: a freshly read unchanged ledger stays valid.
d.wallet.as_of=iso(now-864000000);assert.equal(model(d,{},now).net,3);
d=fixture();d.completed_trades.items[1].closed_at=iso(now-86400000);d.completed_trades.items[1].entered_at=iso(now-90000000);assert.equal(model(d,{},now).count,0);
d=fixture();d.open_positions.items=[];assert.equal(model(d,{},now).open,0);assert.equal(model(d,{},now).positions,0);
d=fixture();d.completed_trades.items=[];d.wallet.realized_pnl=0;r=model(d,{},now);assert.equal(r.net,0);assert.equal(r.count,0);
for(const mutate of [d=>d.completed_trades.availability='PARTIAL',d=>d.completed_trades.truncated=true,d=>d.wallet.realized_pnl=100,d=>d.completed_trades.items[1].net_pnl=null,d=>d.completed_trades.items.push(d.completed_trades.items[0])]){d=fixture();mutate(d);r=model(d,{},now);assert.equal(r.net,null);assert.equal(r.count,null);assert.equal(r.open,-2);}
for(const diagnostics of [{display:'RETAINED'}]){r=model(fixture(),diagnostics,now);assert.equal(r.net,3);assert.equal(r.open,-2);assert.equal(r.availability,'AVAILABLE');}
d=fixture();d.served_at=iso(now-120001);assert.equal(model(d,{},now).net,null);
d=fixture();d.open_positions.items[0].mark_expires_at=iso(now-1);r=model(d,{},now);assert.equal(r.open,null);assert.equal(r.net,3);assert.equal(r.positions,1);
d=fixture();delete d.open_positions.items[0].financials;assert.equal(model(d,{},now).open,null,'no gross fallback for net estimate');
// Actual V4.2 shape: inventory survives a stale SOL valuation. Entry and exit
// fees belong to separate execution timestamps, not the trade-close cohort.
d=fixture();d.completed_trades.items=[{...trade('closed',3600000,5,-2),entered_at:iso(now-25*3600000),entry_fee:'3',exit_fee:'4'}];
d.wallet={realized_pnl:'5',entry_fees_paid:'5',exit_fees_paid:'4'};
d.open_positions={availability:'STALE',inventory_availability:'AVAILABLE',items:[{id:'sol',symbol:'SOLUSDT',side:'SHORT',quantity:'4.7',entry_price:'95.660',entered_at:iso(now-2*3600000),entry_fee:'2',availability:'STALE',current_mark:null,unrealized_pnl:null,mark_observed_at:iso(now-600000),mark_expires_at:iso(now-480000),financials:{position_notional_usdt:null,margin_used_usdt:'449.6020',estimated_net_pnl_usdt:null}}]};
r=model(d,{},now);assert.equal(r.fees,6);assert.equal(r.open,null);assert.equal(r.positions,1);assert.equal(r.net,-2);
const staleLive={version:'live-read-api-v1',mode:'bybit_live',served_at:iso(now),wallet:{availability:'UNAVAILABLE'},
  completed_trades:{availability:'UNAVAILABLE',items:[]},open_positions:{availability:'AVAILABLE',inventory_availability:'STALE',
    verified_inventory:true,expires_at:iso(now-1000),as_of:iso(now-300000),items:[{id:'live-1',position_type:'BYBIT_LIVE',
      exchange:'bybit',instrument_type:'linear_perpetual',identity:{exchange:'bybit',instrument_id:'SOLUSDT',instrument_type:'linear_perpetual'},
      symbol:'SOLUSDT',side:'SHORT',quantity:'4.7',entry_price:'95.66',entered_at:null,availability:'STALE',
      financials:{estimated_net_pnl_usdt:null,last_known_estimated_net_pnl_usdt:'3.25',last_known_estimated_net_pnl_as_of:iso(now-300000)}}]}};
r=model(staleLive,{},now);assert.equal(r.open,3.25);assert.equal(r.openStale,true);assert.equal(r.positions,1);assert.equal(r.stale,true);
const staleHistory={...staleLive,completed_trades:{availability:'STALE',as_of:iso(now-5*60000),count_24h:1,wins_24h:1,
  net_pnl_24h:'7.5',execution_fees_24h:'0.2',performance:{as_of:iso(now-5*60000),expires_at:iso(now+60000),
    statistics:{availability:'STALE',count_24h:1,wins_24h:1,net_pnl_24h:'7.5'},
    fees:{availability:'STALE',execution_fees_24h:'0.2'}},items:[trade('retained-live',6*60000,8,7.5)]},
  open_positions:{availability:'STALE',inventory_availability:'AVAILABLE',verified_inventory:true,expires_at:iso(now+10000),items:[
    {...staleLive.open_positions.items[0],availability:'AVAILABLE',financials:{estimated_net_pnl_usdt:'2',estimated_net_pnl_as_of:iso(now-1000)}},
    {...staleLive.open_positions.items[0],id:'live-2',symbol:'ETHUSDT',availability:'STALE',financials:{estimated_net_pnl_usdt:null,
      last_known_estimated_net_pnl_usdt:'3',last_known_estimated_net_pnl_as_of:iso(now-2000)}}]}};
r=model(staleHistory,{},now);assert.equal(r.net,7.5,'verified historical totals remain available during inventory valuation degradation');
assert.equal(r.availability,'STALE');assert.equal(r.open,5);assert.equal(r.openStale,true);
assert.equal(r.asOf,staleHistory.completed_trades.as_of,'history display preserves its independent source timestamp');
assert.equal(r.openAsOf,now-2000,'partial position totals use the oldest contributing valuation timestamp');
const compactedLive=structuredClone(staleHistory);
compactedLive.completed_trades.availability='PARTIAL';
compactedLive.completed_trades.items=[];
compactedLive.completed_trades.performance.statistics={availability:'AVAILABLE',count_24h:7,wins_24h:4,net_pnl_24h:'12.5'};
compactedLive.completed_trades.performance.fees={availability:'AVAILABLE',execution_fees_24h:'0.8'};
r=model(compactedLive,{},now);
assert.equal(r.availability,'PARTIAL','display history remains independently marked partial');
assert.equal(r.complete,false,'aggregate completeness does not claim the truncated display list is complete');
assert.equal(r.statisticsComplete,true);
assert.equal(r.count,7);assert.equal(r.wins,4);assert.equal(r.net,12.5);assert.equal(r.fees,.8);
compactedLive.completed_trades.performance.fees={availability:'UNAVAILABLE',execution_fees_24h:null};
r=model(compactedLive,{},now);
assert.equal(r.net,12.5);assert.equal(r.count,7);assert.equal(r.fees,null,'fee failure does not invalidate aggregate trade statistics');
compactedLive.completed_trades.performance.statistics={availability:'UNAVAILABLE',count_24h:null,wins_24h:null,net_pnl_24h:null};
compactedLive.completed_trades.performance.fees={availability:'AVAILABLE',execution_fees_24h:'0.8'};
r=model(compactedLive,{},now);
assert.equal(r.net,null);assert.equal(r.count,null);assert.equal(r.fees,.8,'statistics failure does not invalidate verified fees');
const unavailableAggregateLive=structuredClone(compactedLive);
unavailableAggregateLive.completed_trades.performance.statistics={availability:'UNAVAILABLE',count_24h:7,wins_24h:4,net_pnl_24h:'12.5'};
r=model(unavailableAggregateLive,{},now);
assert.equal(r.net,null);assert.equal(r.count,null);assert.equal(r.wins,null,'retained numbers do not override explicit UNAVAILABLE status');
compactedLive.completed_trades.performance.statistics={availability:'AVAILABLE',count_24h:7,wins_24h:4,net_pnl_24h:'12.5'};
compactedLive.completed_trades.performance.expires_at=iso(now-1000);
r=model(compactedLive,{},now);
assert.equal(r.net,12.5);assert.equal(r.statsAvailability,'STALE','expired aggregate remains explicitly stale');
const retainedHistory=structuredClone(staleHistory);retainedHistory.completed_trades.availability='AVAILABLE';
r=model(retainedHistory,{display:'RETAINED'},now);assert.equal(r.net,7.5,'a failed refresh retains the last verified history totals');
assert.equal(r.availability,'STALE','retained history is never presented as current');
delete d.open_positions.items[0].entry_fee;assert.equal(model(d,{},now).fees,null,'old API cannot supply complete fee evidence');
d.open_positions.items[0].entry_fee='2';d.completed_trades.items[0].closed_at=iso(now-86400000);assert.equal(model(d,{},now).fees,2,'exclude exact rolling boundary exit and old entry');
d.wallet.entry_fees_paid='6';assert.equal(model(d,{},now).fees,null,'fee ledger reconciliation is required');
d.wallet.entry_fees_paid='5';d.completed_trades.items[0].closed_at=iso(now-3600000);const feeFixture=structuredClone(d);
class Element{constructor(){this.children=[];this.dataset={};this.textContent='';}append(...x){this.children.push(...x);}replaceChildren(...x){this.children=x;}}
const nodes=new Map(),listeners={};for(const id of ['home-trading-performance','home-performance-time','home-closed-summary','home-closed-trades-body','home-closed-trades-state',...['net','open','positions','closed','fees','win-rate'].flatMap(x=>['performance-'+x,'performance-'+x+'-note'])])nodes.set(id,new Element());
const window={addEventListener:(type,fn)=>(listeners[type]??=[]).push(fn),dispatchEvent:e=>(listeners[e.type]||[]).forEach(f=>f(e))};
const context=vm.createContext({window,document:{getElementById:id=>nodes.get(id)||null,createElement:()=>new Element()},Date,Intl,CustomEvent:class{constructor(type,options){this.type=type;this.detail=options.detail;}}});
for(const file of ['homepage-performance.js','homepage-trade-history.js'])vm.runInContext(fs.readFileSync(file,'utf8'),context);
window.dispatchEvent({type:'rrr-v4-home-position-snapshot',detail:{data:fixture()}});
assert.equal(nodes.get('performance-net').textContent,'+3.00 USDT');assert(nodes.get('home-closed-summary').textContent.includes('+3.00 USDT'));assert.equal(nodes.get('home-closed-trades-body').children.length,1);assert.equal(nodes.get('home-closed-trades-body').children[0].children[7].textContent,'+3.00 USDT');
assert.equal(nodes.get('performance-fees').textContent,'Unavailable');
assert.equal(nodes.get('performance-win-rate').textContent,'100.0%');
assert.equal(nodes.get('performance-win-rate-note').textContent,'1 wins / 1 closed trades');
window.dispatchEvent({type:'rrr-v4-home-position-snapshot',detail:{data:staleHistory}});
assert.equal(nodes.get('performance-net').textContent,'+7.50 USDT');
assert.match(nodes.get('home-closed-trades-state').textContent,/History STALE · Last verified ledger statistics as of/);
window.dispatchEvent({type:'rrr-v4-home-position-snapshot',detail:{data:unavailableAggregateLive}});
assert.equal(nodes.get('performance-net').textContent,'Unavailable','unavailable aggregate remains unavailable');
compactedLive.completed_trades.performance.statistics={availability:'AVAILABLE',count_24h:7,wins_24h:4,net_pnl_24h:'12.5'};
compactedLive.completed_trades.performance.fees={availability:'AVAILABLE',execution_fees_24h:'0.8'};
window.dispatchEvent({type:'rrr-v4-home-position-snapshot',detail:{data:compactedLive}});
assert.equal(nodes.get('performance-net').textContent,'+12.50 USDT');
assert.equal(nodes.get('performance-closed').textContent,'7');
assert.equal(nodes.get('performance-win-rate').textContent,'57.1%');
assert.equal(nodes.get('performance-fees').textContent,'0.80 USDT');
assert.match(nodes.get('home-closed-trades-state').textContent,/History PARTIAL · Display rows incomplete/);
// Production /v4/live shape: history display is PARTIAL while its independently
// published aggregate statistics and execution fees are complete.
const productionLive=structuredClone(compactedLive);
productionLive.completed_trades.performance.statistics={availability:'AVAILABLE',count_24h:25,wins_24h:7,net_pnl_24h:-1.22902458};
productionLive.completed_trades.performance.fees={availability:'AVAILABLE',execution_fees_24h:0.69887525};
r=model(productionLive,{},now);
assert.equal(r.availability,'PARTIAL');assert.equal(r.net,-1.22902458);assert.equal(r.count,25);assert.equal(r.wins,7);assert.equal(r.fees,0.69887525);
window.dispatchEvent({type:'rrr-v4-home-position-snapshot',detail:{data:productionLive}});
assert.equal(nodes.get('performance-net').textContent,'-1.23 USDT');
assert.equal(nodes.get('performance-closed').textContent,'25');
assert.equal(nodes.get('performance-win-rate').textContent,'28.0%');
assert.equal(nodes.get('performance-fees').textContent,'0.70 USDT');
assert.match(nodes.get('performance-win-rate-note').textContent,/7 wins \/ 25 closed trades/);
const splitFreshness=structuredClone(productionLive);
splitFreshness.completed_trades.as_of=iso(now-3600000);
splitFreshness.completed_trades.expires_at=iso(now-3000000);
splitFreshness.completed_trades.performance.statistics.as_of=iso(now-1000);
splitFreshness.completed_trades.performance.statistics.expires_at=iso(now+60000);
splitFreshness.completed_trades.performance.fees.as_of=iso(now-600000);
splitFreshness.completed_trades.performance.fees.expires_at=iso(now-300000);
window.dispatchEvent({type:'rrr-v4-home-position-snapshot',detail:{data:splitFreshness}});
assert.equal(nodes.get('performance-net-note').textContent,'Net after recorded fees');
assert.match(nodes.get('performance-fees-note').textContent,/STALE · Last verified execution fees as of/);
assert.match(nodes.get('home-closed-trades-state').textContent,/History STALE/);
const mixed=fixture();
mixed.completed_trades.items.push(trade('flat',500,2,0),{...trade('fee-loss',100,1,-1),side:'SHORT'});
mixed.wallet.realized_pnl=28;
mixed.open_positions.items[0].financials.estimated_net_pnl_usdt=100;
const refresh=data=>window.dispatchEvent({type:'rrr-v4-home-position-snapshot',detail:{data}});
refresh(mixed);
assert.equal(nodes.get('performance-win-rate').textContent,'33.3%');
assert.equal(nodes.get('performance-win-rate').dataset.tone,'down');
assert.equal(nodes.get('performance-win-rate-note').textContent,'1 wins / 3 closed trades');
mixed.completed_trades.items.pop();mixed.wallet.realized_pnl=27;refresh(mixed);
assert.equal(nodes.get('performance-win-rate').textContent,'50.0%');
assert.equal(nodes.get('performance-win-rate').dataset.tone,'up');
mixed.completed_trades.items.splice(1);mixed.wallet.realized_pnl=20;refresh(mixed);
assert.equal(nodes.get('performance-win-rate').textContent,'—');
assert.equal(nodes.get('performance-win-rate-note').textContent,'0 wins / 0 closed trades');
window.dispatchEvent({type:'rrr-v4-home-position-snapshot',detail:{data:feeFixture}});assert.equal(nodes.get('performance-fees').textContent,'6.00 USDT');assert.equal(nodes.get('performance-fees').dataset.tone,'neutral');
window.dispatchEvent({type:'rrr-v4-home-position-snapshot',detail:{data:null}});assert.equal(nodes.get('performance-net').textContent,'Unavailable');
const html=fs.readFileSync('index.html','utf8');const order=['home-market-strip','id="home-trading-performance"','id="home-demo-positions"','id="home-closed-trades"','<footer'];assert(order.every((x,i)=>i===0||html.indexOf(x)>html.indexOf(order[i-1])));
assert(!/fetch\(|setInterval\(/.test(fs.readFileSync('homepage-performance.js','utf8')));
assert.match(fs.readFileSync('v4-overview.js','utf8'),/const pollInterval = 15000;/,
  'homepage API refresh runs inside the 30-second Bybit inventory observation window');
console.log('PASS: shared net accounting, rolling boundaries, full-history reconciliation, incomplete/stale/duplicate handling, zero states, independent metrics, history/strip DOM agreement and no polling.');
