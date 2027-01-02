const assert=require('node:assert/strict');
const {Cache,MAX_AGE_MS,MAX_RETENTION_MS,validate}=require('./public-financial-snapshot.js');
let now=Date.parse('2026-10-25T12:00:00Z');
const iso=n=>new Date(n).toISOString();
function fixture(revision=1){const at=iso(now-1000);return {version:'paper-read-api-v1',mode:'paper',served_at:iso(now),
 wallet:{availability:'AVAILABLE',as_of:at,revision,wallet_balance:'10000',equity:'10000',realized_pnl:'0',unrealized_pnl:'0',entry_fees_paid:'0',exit_fees_paid:'0',field_availability:Object.fromEntries(['wallet_balance','equity','realized_pnl','unrealized_pnl','entry_fees_paid','exit_fees_paid'].map(k=>[k,'AVAILABLE']))},
 open_positions:{availability:'AVAILABLE',items:[]},completed_trades:{availability:'AVAILABLE',as_of:at,items:[]}};}
const livePosition={id:'bybit-1',symbol:'BTCUSDT',side:'LONG',entry_price:'100',quantity:'2',entered_at:null,
  position_type:'BYBIT_LIVE',exchange:'bybit',instrument_type:'linear_perpetual',
  identity:{exchange:'bybit',instrument_id:'BTCUSDT',instrument_type:'linear_perpetual'}};
const live=validate({version:'live-read-api-v1',mode:'bybit_live',served_at:iso(now),wallet:{},
  open_positions:{availability:'AVAILABLE',inventory_availability:'AVAILABLE',verified_inventory:true,items:[livePosition]},
  completed_trades:{availability:'UNAVAILABLE',items:[]}});
assert.equal(live.data.open_positions.items.length,1,'verified Bybit position does not require exchange entry time');
const unverified=validate({version:'live-read-api-v1',mode:'bybit_live',served_at:iso(now),wallet:{},
  open_positions:{availability:'AVAILABLE',inventory_availability:'AVAILABLE',verified_inventory:false,items:[livePosition]},
  completed_trades:{availability:'UNAVAILABLE',items:[]}});
assert.equal(unverified.data.open_positions.items.length,0,'unverified position row is not accepted as inventory');
{
  const amounts=['2.14060925','2.39698031','2.30336768','1.5','3.03758956'];
  const symbols=['UNIUSDT','SUIUSDT','HBARUSDT','BTCUSDT','ETHUSDT'];
  const rows=amounts.map((amount,index)=>({id:'close-'+index,symbol:symbols[index],exchange:'bybit',instrument_type:'linear_perpetual',
    identity:{exchange:'bybit',instrument_id:symbols[index],instrument_type:'linear_perpetual'},side:'LONG',closed_at:iso(now-index),
    net_pnl:amount,realized_pnl:amount,entry_authority:index===2?'SOL':'MANUAL',
    ...(index<2?{entered_at:iso(now-60000-index),entry_price:'9',exit_price:'10'}:{entered_at:null,entry_price:null,exit_price:null})}));
  const snapshot=validate({version:'live-read-api-v1',mode:'bybit_live',served_at:iso(now),wallet:{},
    open_positions:{availability:'AVAILABLE',inventory_availability:'AVAILABLE',verified_inventory:true,items:[]},
    completed_trades:{availability:'AVAILABLE',as_of:iso(now),items:rows}});
  assert.equal(snapshot.data.completed_trades.items.length,5,'optional entry and exit metadata does not drop verified closes');
  assert.equal(snapshot.data.completed_trades.items[2].entry_authority,'SOL','verified entry attribution survives projection');
  assert.equal(snapshot.data.completed_trades.items.reduce((sum,row)=>sum+Number(row.net_pnl),0).toFixed(8),'11.37854680');
}
{
  const prior=globalThis.localStorage,values=new Map();
  globalThis.localStorage={getItem:key=>values.get(key)||null,setItem:(key,value)=>values.set(key,value)};
  try{
    const cache=new Cache(()=>now),opened=iso(now-60000);
    const position={...livePosition,entered_at:null};
    const payload={version:'live-read-api-v1',mode:'bybit_live',served_at:iso(now),
      open_positions:{availability:'AVAILABLE',inventory_availability:'AVAILABLE',verified_inventory:true,
        as_of:iso(now-1000),items:[position]},completed_trades:{availability:'UNAVAILABLE',items:[]}};
    assert.equal(cache.accept(payload),true);
    const reloaded=new Cache(()=>now);reloaded.fail({state:'NETWORK_ERROR'});
    const retained=reloaded.display();
    assert.equal(retained.data.mode,'bybit_live');
    assert.equal(retained.retainedPositions.items[0].symbol,'BTCUSDT');
    assert.equal(retained.diagnostics.display,'RETAINED');
    const closed={...payload,served_at:iso(now+1),open_positions:{availability:'AVAILABLE',inventory_availability:'AVAILABLE',verified_inventory:true,as_of:iso(now),items:[]}};
    assert.equal(cache.accept(closed),true);
    assert.equal(JSON.parse(values.get('rrr-public-verified-live-inventory-v1')).positions.items.length,0);
  }finally{if(prior===undefined)delete globalThis.localStorage;else globalThis.localStorage=prior;}
}
{
  const cache=new Cache(()=>now);
  const opened=iso(now-60000),original={source:'BYBIT_LIVE',decision:'HOLD',evaluated_at:iso(now-30000),
    fresh_until:iso(now+1000),reasoning:'Verified BTC review'};
  const row={...livePosition,entered_at:opened};
  const reply=(offset,items,availability='AVAILABLE')=>({
    version:'live-read-api-v1',mode:'bybit_live',served_at:iso(now+offset),
    open_positions:{availability,verified_inventory:availability==='AVAILABLE',items},completed_trades:{items:[]}
  });
  const current=()=>cache.display().data.open_positions.items[0]?.sol_review;
  assert(cache.accept(reply(0,[{...row,sol_review:original}])));
  for(const [offset,items] of [[2000,[]],[3000,[{...row,sol_review:null}]],[4000,[{...row,sol_review:{
    source:'BYBIT_LIVE',latest_attempt:{status:'FAILED',at:iso(now+4000)}}}]]]){
    assert(cache.accept(reply(offset,items,'PARTIAL')));
    if(items.length){
      assert.equal(current().reasoning,original.reasoning);
      assert.equal(current().fresh_until,original.fresh_until);
      assert.equal(current().retained,true);
    }
  }
  assert.equal(current().latest_attempt.status,'FAILED');
  const recovery={...original,decision:'PROTECT',evaluated_at:iso(now+5000),fresh_until:iso(now+30000)};
  assert(cache.accept(reply(5000,[{...row,quantity:'3',sol_review:recovery}])));
  assert.equal(current().decision,'PROTECT');
  assert.equal(cache.accept(reply(4500,[{...row,sol_review:original}])),false);
  assert.equal(current().decision,'PROTECT');
  const eth={...row,symbol:'ETHUSDT',identity:{...row.identity,instrument_id:'ETHUSDT'}};
  assert(cache.accept(reply(6000,[eth])));
  assert.equal(current(),undefined);
}
let lastServerAt=now-1;
function advance(snapshot,ms=1){lastServerAt=Math.max(lastServerAt,Date.parse(snapshot.served_at))+ms;snapshot.served_at=iso(lastServerAt);return snapshot;}
const cache=new Cache(()=>now),good=fixture();
assert(cache.accept(good));assert.equal(cache.display().diagnostics.display,'CURRENT');
for(const skew of [-10*60_000,10*60_000]){const skewed=new Cache(()=>now+skew);assert(skewed.accept(good),'browser wall-clock skew must not invalidate an API-served snapshot');assert.equal(skewed.display().data.wallet.wallet_balance,'10000');}
for(const overview of [
 {sentiment:{availability:'UNAVAILABLE',reasons:['ai_api_error']}},
 {sentiment:{availability:'UNAVAILABLE',reasons:['ai_request_circuit_open']}},
 {sentiment:{state:'STALE',availability:'STALE'},breadth:{state:'STALE',health:'STALE'}},
 {sentiment:{},breadth:{},fear_greed:{},research:{}}
]){const independent=fixture();independent.overview=overview;const c=new Cache(()=>now);assert(c.accept(independent));assert.equal(c.display().data.wallet.wallet_balance,'10000');}
const noOptionalIntelligence=fixture();delete noOptionalIntelligence.overview;assert(new Cache(()=>now).accept(noOptionalIntelligence),'overview is optional to financial validation');
const writing=structuredClone(good);writing.wallet.writer_lock_present=true;
assert.equal(cache.accept(advance(writing)),true);assert.equal(cache.display().diagnostics.writer_lock_present,true);
assert.equal(cache.display().diagnostics.display,'CURRENT');assert(cache.accept(advance(structuredClone(good))));
const expired=advance(structuredClone(good));expired.wallet.valuation_expires_at=iso(now-1);
assert(cache.accept(expired));assert.equal(cache.display().diagnostics.state,'DATA_STALE');
assert.equal(cache.display().diagnostics.display,'CURRENT','successful ledger refresh is not a retained failed request');assert(cache.accept(advance(structuredClone(good))));
assert.equal(cache.display().data.open_positions.items.length,0,'genuine zero survives');
cache.fail({state:'API_UNAVAILABLE',http_status:503});
assert.equal(cache.display().diagnostics.display,'RETAINED');assert.equal(cache.display().data.wallet.wallet_balance,'10000');
assert(Number.isFinite(Date.parse(cache.display().diagnostics.last_successful_refresh)));
const missingHistory=advance(fixture());delete missingHistory.completed_trades;assert(cache.accept(missingHistory));assert.equal(cache.display().data.wallet.wallet_balance,'10000');assert.equal(cache.display().data.completed_trades.availability,'UNAVAILABLE');assert.equal(cache.display().diagnostics.display,'PARTIAL');
const invalidEquity=advance(fixture());invalidEquity.wallet.equity='not-a-number';assert(cache.accept(invalidEquity));assert.equal(cache.display().data.wallet.equity,null);assert.equal(cache.display().data.wallet.field_availability.equity,'UNAVAILABLE');assert.equal(cache.display().data.wallet.wallet_balance,'10000');assert.equal(cache.display().diagnostics.sections.wallet.availability,'PARTIAL');
const invalidPosition=advance(fixture());invalidPosition.open_positions.items=[{symbol:'BTCUSDT',side:'LONG',availability:'AVAILABLE',quantity:'NaN',entry_price:'100',current_mark:'101',unrealized_pnl:'1',entered_at:iso(now-60000),mark_observed_at:iso(now-1000),mark_expires_at:iso(now+60000)}];assert(cache.accept(invalidPosition));assert.equal(cache.display().data.open_positions.items.length,0);assert.equal(cache.display().data.wallet.wallet_balance,'10000');assert.equal(cache.display().diagnostics.sections.open_positions.reason,'invalid_position_rows_omitted');
const invalidContract=fixture();invalidContract.mode='live';assert.equal(cache.accept(invalidContract),false);assert.equal(cache.display().diagnostics.state,'VALIDATION_FAILED');
now+=1000;const newer=fixture(2);assert(cache.accept(newer));assert.equal(cache.accept(good),false);assert.equal(cache.display().data.wallet.revision,2);
now+=MAX_AGE_MS;assert.equal(cache.display().data,null,'paper cache retains its existing two-minute expiry');
const old=structuredClone(newer);assert.equal(cache.accept(old),false,'a cached HTTP response cannot renew retention');
assert(cache.accept(fixture(3)));assert.equal(cache.display().diagnostics.display,'CURRENT');
assert.equal(cache.accept({...fixture(4),served_at:iso(now+10*60_000)}),true,'API timestamp is authoritative when browser clock differs');
assert.equal(cache.accept({...fixture(5),served_at:'not-a-timestamp'}),false,'malformed server timestamp rejected');
const inventoryCache=new Cache(()=>now);
const position={id:'position-1',symbol:'BTCUSDT',side:'LONG',quantity:'2',entry_price:'100',entered_at:iso(now-60000),
  availability:'AVAILABLE',current_mark:'102',unrealized_pnl:'4',mark_observed_at:iso(now-1000),mark_expires_at:iso(now+60000)};
const open=fixture();open.open_positions.items.push(position);
assert(inventoryCache.accept(open));
now+=1000;
const missingQuote=fixture();missingQuote.open_positions.items.push({...position,availability:'UNAVAILABLE',current_mark:null,unrealized_pnl:null});
assert(inventoryCache.accept(missingQuote));
const retained=inventoryCache.display().data.open_positions.items[0];
assert.equal(retained.availability,'STALE');
assert.equal(retained.last_known_mark,'102');
assert.equal(retained.mark_observed_at,position.mark_observed_at);
assert.equal(retained.quantity,'2');
now+=1000;
const missingInventory=fixture();delete missingInventory.open_positions;
assert(inventoryCache.accept(missingInventory));
assert.equal(inventoryCache.display().retainedPositions.items[0].id,position.id);
now+=MAX_AGE_MS-1000;
assert.equal(inventoryCache.display().retainedPositions,null,'unavailable inventory cannot extend its bounded retention');
assert(inventoryCache.accept(fixture()));
assert.equal(inventoryCache.display().data.open_positions.items.length,0,'confirmed closure replaces retained inventory');
const liveCache=new Cache(()=>now),liveFixture={version:'live-read-api-v1',mode:'bybit_live',served_at:iso(now),
  wallet:{availability:'UNAVAILABLE'},completed_trades:{availability:'UNAVAILABLE',items:[]},
  open_positions:{availability:'AVAILABLE',inventory_availability:'AVAILABLE',verified_inventory:true,
    as_of:iso(now),expires_at:iso(now+30000),items:[{id:'bybit-1',position_type:'BYBIT_LIVE',exchange:'bybit',
      instrument_type:'linear_perpetual',identity:{exchange:'bybit',instrument_id:'BTCUSDT',instrument_type:'linear_perpetual'},
      symbol:'BTCUSDT',side:'LONG',quantity:'2',entry_price:'100',entered_at:null,availability:'AVAILABLE',
      current_mark:'101',unrealized_pnl:'2',mark_observed_at:iso(now),mark_expires_at:iso(now+30000),
      financials:{estimated_net_pnl_usdt:'1.25',estimated_net_pnl_as_of:iso(now)}}]}};
liveFixture.wallet={availability:'UNAVAILABLE',as_of:iso(now),revision:10};
const duplicates=structuredClone(liveFixture);
duplicates.open_positions.items.push({...duplicates.open_positions.items[0],id:'duplicate'});
const duplicateView=require('./public-financial-snapshot.js').validate(duplicates).data.open_positions;
assert.equal(duplicateView.items.length,1);
assert.equal(duplicateView.inventory_availability,'PARTIAL');
assert.equal(duplicateView.verified_inventory,false);
assert(liveCache.accept(liveFixture));
now+=1000;
assert(liveCache.accept({...liveFixture,served_at:iso(now),
  wallet:{availability:'UNAVAILABLE',as_of:iso(now-2000),revision:9},
  completed_trades:{availability:'PARTIAL',items:[],performance:{statistics:{availability:'AVAILABLE',count_24h:25}}}}),
  'a live position revision fallback must not reject newer performance evidence');
assert.equal(liveCache.display().data.completed_trades.performance.statistics.count_24h,25);
now+=1;
const statisticsWithoutRows={...liveFixture,served_at:iso(now),completed_trades:{availability:'PARTIAL',as_of:iso(now),
  performance:{statistics:{availability:'AVAILABLE',as_of:iso(now),expires_at:iso(now+30000),count_24h:0,wins_24h:0,net_pnl_24h:'0'},
    fees:{availability:'AVAILABLE',as_of:iso(now),expires_at:iso(now+30000),execution_fees_24h:'0'}}}};
assert(liveCache.accept(statisticsWithoutRows));
assert.equal(liveCache.display().data.completed_trades.performance.statistics.net_pnl_24h,'0',
  'validated aggregate statistics survive an omitted partial history list');
assert.equal(liveCache.display().data.completed_trades.performance.fees.execution_fees_24h,'0',
  'validated execution fees survive independently when display rows are omitted');
now+=MAX_AGE_MS;
const staleLive=liveCache.display();assert.equal(staleLive.data.open_positions.availability,'STALE');
assert.equal(staleLive.data.open_positions.verified_inventory,true,'staleness does not erase exchange verification provenance');
assert.equal(staleLive.data.open_positions.items[0].financials.estimated_net_pnl_usdt,null);
assert.equal(staleLive.data.open_positions.items[0].financials.last_known_estimated_net_pnl_usdt,'1.25');
assert.equal(staleLive.diagnostics.state,'DATA_STALE');
now+=MAX_RETENTION_MS-MAX_AGE_MS;assert.equal(liveCache.display().data,null,'live snapshot expires after two reconciliation intervals');
console.log('PASS financial snapshot validation, zero, transient failure, malformed/incomplete evidence, reconciliation, ordering, bounded expiry and recovery');
