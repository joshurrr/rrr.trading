'use strict';
// Presentation-only, page-memory cache. No persistence, trading inputs or retries.
((scope) => {
  const MAX_AGE_MS=120000;
  const MAX_RETENTION_MS=600000; // Two full five-minute live reconciliation windows.
  const INVENTORY_CACHE_KEY='rrr-public-verified-live-inventory-v1';
  const stamp=v=>typeof v==='string' && /(?:Z|[+-]\d\d:\d\d)$/.test(v) && Number.isFinite(Date.parse(v))?Date.parse(v):null;
  const number=v=>(typeof v==='number'||typeof v==='string'&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(v))&&Number.isFinite(Number(v))?Number(v):null;
  const fields=['wallet_balance','equity','realized_pnl','unrealized_pnl','entry_fees_paid','exit_fees_paid'];
  const state=(availability,reason=null)=>({availability,reason});
  function walletView(source,served) {
    const unavailable=reason=>({data:{availability:'UNAVAILABLE',as_of:source?.as_of||null,field_availability:Object.fromEntries(fields.map(k=>[k,'UNAVAILABLE'])),reasons:[reason]},state:state('UNAVAILABLE',reason)});
    if(!source||!['AVAILABLE','STALE'].includes(source.availability))return unavailable('wallet_unavailable');
    const at=stamp(source.as_of);if(at===null||at>served||source.currency&&source.currency!=='USDT')return unavailable('wallet_timestamp_or_currency_invalid');
    const field_availability={},last_known={},values={},invalid=[];
    for(const key of fields){const freshness=source.field_availability?.[key],value=number(freshness==='STALE'?source.last_known?.[key]:freshness==='AVAILABLE'?source[key]:null);
      if(!['AVAILABLE','STALE'].includes(freshness)||value===null||(['entry_fees_paid','exit_fees_paid'].includes(key)&&value<0)){field_availability[key]='UNAVAILABLE';values[key]=null;last_known[key]=null;invalid.push('wallet.'+key);continue;}
      field_availability[key]=freshness;values[key]=freshness==='AVAILABLE'?source[key]:null;last_known[key]=freshness==='STALE'?source.last_known[key]:source[key];}
    if(['wallet_balance','equity','unrealized_pnl'].every(k=>last_known[k]!==null)&&Math.abs(last_known.equity-last_known.wallet_balance-last_known.unrealized_pnl)>.0100001){field_availability.equity='UNAVAILABLE';values.equity=null;last_known.equity=null;invalid.push('wallet.equity_reconciliation_failed');}
    if(source.valuation_expires_at!==undefined&&source.valuation_expires_at!==null&&stamp(source.valuation_expires_at)===null){for(const key of ['equity','unrealized_pnl']){field_availability[key]='UNAVAILABLE';values[key]=null;last_known[key]=null;}invalid.push('wallet.valuation_expires_at_invalid');}
    const count=fields.filter(k=>field_availability[k]!=='UNAVAILABLE').length,availability=count===fields.length?source.availability:count?'PARTIAL':'UNAVAILABLE';
    return {data:{...source,...values,last_known,field_availability,availability,reasons:[...(Array.isArray(source.reasons)?source.reasons.filter(v=>typeof v==='string'):[]),...invalid]},state:state(availability,invalid[0]||null)};
  }
  function validPosition(row,served) {
    return row&&typeof row==='object'&&!Array.isArray(row)&&typeof row.symbol==='string'&&row.symbol.trim()&&
      ['LONG','SHORT'].includes(row.side)&&number(row.entry_price)>0&&number(row.quantity)>0&&
      stamp(row.entered_at)!==null&&stamp(row.entered_at)<=served;
  }
  function positionValuation(row,served) {
    const observed=stamp(row.mark_observed_at),expires=stamp(row.mark_expires_at);
    if(observed!==null&&observed>=stamp(row.entered_at)&&observed<=served&&expires!==null&&expires>observed){
      if(row.availability==='AVAILABLE'&&number(row.current_mark)>0&&number(row.unrealized_pnl)!==null)return {...row};
      if(['AVAILABLE','STALE'].includes(row.availability)&&number(row.last_known_mark)>0&&number(row.last_known_unrealized_pnl)!==null)
        return {...row,availability:'STALE',current_mark:null,unrealized_pnl:null};
    }
    return {...row,availability:'UNAVAILABLE',current_mark:null,unrealized_pnl:null,
      last_known_mark:null,last_known_unrealized_pnl:null,mark_observed_at:null,mark_expires_at:null};
  }
  function positionsView(source,served) {
    const unavailable=reason=>({data:{availability:'UNAVAILABLE',inventory_availability:'UNAVAILABLE',items:[],reasons:[reason]},state:state('UNAVAILABLE',reason)});
    if(!source||!(source.inventory_availability==='AVAILABLE'||['AVAILABLE','STALE'].includes(source.availability))||!Array.isArray(source.items))return unavailable('open_positions_missing_or_unavailable');
    const items=source.items.filter(row=>validPosition(row,served)).map(row=>positionValuation(row,served)),dropped=items.length!==source.items.length,seen=new Set();
    const unique=items.filter(row=>{const key=row.id||row.symbol;if(seen.has(key))return false;seen.add(key);return true;}),duplicate=unique.length!==items.length;
    const availability=dropped||duplicate?'PARTIAL':source.availability==='AVAILABLE'?'AVAILABLE':'STALE';
    return {data:{...source,availability,inventory_availability:dropped||duplicate?'PARTIAL':source.inventory_availability||'AVAILABLE',items:unique,
      reasons:[...(Array.isArray(source.reasons)?source.reasons.filter(v=>typeof v==='string'):[]),...(dropped?['invalid_position_rows_omitted']:[]),...(duplicate?['duplicate_position_rows_omitted']:[])]},state:state(availability,dropped?'invalid_position_rows_omitted':duplicate?'duplicate_position_rows_omitted':null)};
  }
  function validTrade(row,asOf) {
    const entered=stamp(row?.entered_at),closed=stamp(row?.closed_at);
    return !!row&&typeof row==='object'&&!Array.isArray(row)&&entered!==null&&closed!==null&&entered<=closed&&closed<=asOf&&number(row.realized_pnl)!==null&&number(row.net_pnl)!==null&&number(row.entry_price)>0&&number(row.exit_price)>0&&typeof row.symbol==='string'&&!!row.symbol.trim()&&['LONG','SHORT'].includes(row.side);
  }
  function validClosedBybitTrade(row,served) {
    const closed=stamp(row?.closed_at);
    return !!row&&typeof row==='object'&&!Array.isArray(row)&&closed!==null&&closed<=served&&
      typeof row.symbol==='string'&&!!row.symbol.trim()&&['LONG','SHORT'].includes(row.side)&&
      number(row.net_pnl)!==null&&number(row.realized_pnl)!==null&&
      (!row.exchange||row.exchange==='bybit')&&
      (!row.instrument_type||row.instrument_type==='linear_perpetual')&&
      (!row.identity||(row.identity.exchange==='bybit'&&row.identity.instrument_id===row.symbol&&
        row.identity.instrument_type==='linear_perpetual'));
  }
  function tradesView(source,served,wallet) {
    const unavailable=reason=>({data:{availability:'UNAVAILABLE',as_of:source?.as_of||null,items:[],reasons:[reason]},state:state('UNAVAILABLE',reason)});
    if(!source||!['AVAILABLE','PARTIAL','STALE'].includes(source.availability)||!Array.isArray(source.items))return unavailable('closed_trades_missing_or_unavailable');
    const asOf=stamp(source.as_of);if(asOf===null||asOf>served)return unavailable('closed_trade_timestamp_invalid');
    const items=source.items.filter(row=>validTrade(row,asOf)),invalidRows=items.length!==source.items.length,walletAt=stamp(wallet?.as_of);
    const realized=wallet?.field_availability?.realized_pnl==='STALE'?number(wallet.last_known?.realized_pnl):wallet?.field_availability?.realized_pnl==='AVAILABLE'?number(wallet.realized_pnl):null;
    let reason=invalidRows?'invalid_closed_trade_rows_omitted':null,complete=source.availability==='AVAILABLE'&&!invalidRows;
    if(walletAt!==null&&walletAt!==asOf){complete=false;reason=reason||'financial_timestamps_inconsistent';}
    if(realized===null||complete&&Math.abs(items.reduce((sum,row)=>sum+number(row.realized_pnl),0)-realized)>.0100001){complete=false;reason=reason||'ledger_reconciliation_failed';}
    const availability=complete?'AVAILABLE':reason?'PARTIAL':source.availability;
    return {data:{...source,availability,items,reasons:[...(Array.isArray(source.reasons)?source.reasons.filter(v=>typeof v==='string'):[]),...(reason?[reason]:[])]},state:state(availability,reason)};
  }
  function validate(data) {
    const served=stamp(data?.served_at);
    if(data?.version==='live-read-api-v1'&&data.mode==='bybit_live'){
      if(served===null)return {fatal:'snapshot_time_invalid'};
      const identity=row=>row&&typeof row.symbol==='string'&&['LONG','SHORT'].includes(row.side)&&
        number(row.entry_price)>0&&stamp(row.entered_at)!==null&&stamp(row.entered_at)<=served;
      const verifiedBybitPosition=row=>{
        const source=data.open_positions,identity=row?.identity;
        const instrument=row?.instrument_type==='linear_perpetual'&&row?.exchange==='bybit'&&
          identity?.exchange==='bybit'&&identity?.instrument_id===row.symbol&&
          identity?.instrument_type==='linear_perpetual';
        return !!source?.verified_inventory&&row?.position_type==='BYBIT_LIVE'&&instrument&&
          typeof row.symbol==='string'&&row.symbol.trim()&&['LONG','SHORT'].includes(row.side)&&
          number(row.entry_price)>0&&number(row.quantity)>0&&row.entered_at===null;
      };
      const filter=(source,valid,inventory=false)=>{
        if(!Array.isArray(source?.items))return {availability:'UNAVAILABLE',items:[]};
        const items=source.items.filter(valid);
        return items.length===source.items.length?{...source,items}:
          {...source,items,availability:'PARTIAL',...(inventory?{inventory_availability:'PARTIAL'}:{})};
      };
      let positions=filter(data.open_positions,row=>identity(row)||verifiedBybitPosition(row),true);
      const seen=new Set();
      const unique=positions.items.filter(row=>{
        const key=JSON.stringify([row.exchange||row.identity?.exchange,
          row.instrument_type||row.identity?.instrument_type,row.symbol,row.side]);
        if(seen.has(key))return false;
        seen.add(key);return true;
      });
      if(unique.length!==positions.items.length)positions={...positions,items:unique,verified_inventory:false,
        availability:'PARTIAL',inventory_availability:'PARTIAL',
        reasons:[...(positions.reasons||[]),'duplicate_position_rows_omitted']};
      const trades=Array.isArray(data.completed_trades?.items)
        ?filter(data.completed_trades,row=>validClosedBybitTrade(row,served))
        :{...(data.completed_trades||{}),availability:'UNAVAILABLE',items:[]};
      const wallet={availability:'UNAVAILABLE',as_of:data.wallet?.as_of,revision:data.wallet?.revision};
      return {data:{...data,wallet,open_positions:positions,completed_trades:trades},
        sections:{wallet:state('UNAVAILABLE','private_account_balances'),open_positions:state(positions.availability),
          completed_trades:state(trades.availability)},served,source:null,revision:null};
    }
    if(data?.version!=='paper-read-api-v1'||data?.mode!=='paper')return {fatal:'invalid_paper_contract'};
    if(served===null)return {fatal:'snapshot_time_invalid'};
    const wallet=walletView(data.wallet,served),positions=positionsView(data.open_positions,served),trades=tradesView(data.completed_trades,served,wallet.data);
    return {data:{...data,wallet:wallet.data,open_positions:positions.data,completed_trades:trades.data},sections:{wallet:wallet.state,open_positions:positions.state,completed_trades:trades.state},served,source:stamp(wallet.data.as_of),revision:Number.isInteger(wallet.data.revision)?wallet.data.revision:null};
  }  class Cache {
    constructor(clock=()=>globalThis.performance?.now?.()??Date.now()){this.clock=clock;this.saved=null;this.lastSuccess=null;this.lastSuccessWall=null;this.serverTime=null;this.error=null;this.sections=null;this.highWater=null;this.lastInventory=null;this.liveInventoryAt=null;this.liveReviews=new Map();
      try{const saved=JSON.parse(globalThis.localStorage?.getItem(INVENTORY_CACHE_KEY));const age=Date.now()-saved?.saved_at;
        if(Number.isFinite(age)&&age>=0&&age<MAX_RETENTION_MS&&saved.mode==='bybit_live'&&saved.positions?.verified_inventory===true&&saved.positions.inventory_availability==='AVAILABLE')
          this.lastInventory={at:this.clock()-age,mode:saved.mode,positions:saved.positions};
      }catch{/* Browser storage is optional; live API evidence remains authoritative. */}}
    accept(data,diagnostics={}) {
      const now=this.clock(),result=validate(data),previous=this.highWater;
      if(result.fatal){this.fail({state:'VALIDATION_FAILED',reason:result.fatal,...diagnostics,response_snapshot_timestamp:data?.served_at||null,response_generation:data?.wallet?.revision??null,response_correlation_id:data?.snapshot?.request_id||diagnostics.correlation_id||null});return false;}
      // Live inventory, trade statistics and fees have independent source clocks.
      // The private wallet placeholder's revision must not reject the whole response.
      const older=previous&&(result.served<=previous.served||result.source!==null&&previous.source!==null&&result.source<previous.source||result.revision!==null&&previous.revision!==null&&result.revision<previous.revision);
      if(older){this.fail({state:'VALIDATION_FAILED',reason:'older_snapshot',...diagnostics,response_snapshot_timestamp:data?.served_at||null,response_generation:data?.wallet?.revision??null,response_correlation_id:data?.snapshot?.request_id||diagnostics.correlation_id||null});return false;}
      if(result.data.mode==='bybit_live'){
        const inventory=result.data.open_positions,at=stamp(inventory.as_of);
        if(at!==null&&this.liveInventoryAt!==null&&at<this.liveInventoryAt){
          result.data.open_positions={availability:'UNAVAILABLE',items:[]};
          result.sections.open_positions=state('UNAVAILABLE','older_live_inventory');
        }else if(at!==null&&inventory.verified_inventory===true){
          this.liveInventoryAt=at;
        }
      }
      const live=result.data.mode==='bybit_live';
      const reviewKeys=new Set();
      for(const row of result.data.open_positions.items){
        const prior=this.saved?.mode===result.data.mode&&
          (this.saved?.portfolio_id??this.saved?.mode)===(result.data.portfolio_id??result.data.mode)&&
          this.saved?.open_positions.items.find(p=>p.id&&p.id===row.id&&
          p.symbol===row.symbol&&p.exchange===row.exchange&&p.instrument_type===row.instrument_type&&
          p.entered_at===row.entered_at&&p.side===row.side&&number(p.quantity)===number(row.quantity)&&
          number(p.entry_price)===number(row.entry_price));
        if(row.availability==='UNAVAILABLE'&&prior&&prior.availability!=='UNAVAILABLE'&&
           prior.entered_at===row.entered_at){
          Object.assign(row,{availability:'STALE',last_known_mark:prior.current_mark??prior.last_known_mark,
            last_known_unrealized_pnl:prior.unrealized_pnl??prior.last_known_unrealized_pnl,
            mark_observed_at:prior.mark_observed_at,mark_expires_at:prior.mark_expires_at});
        }
        if(live){
          // A ledger ID and opening timestamp bind a review across valuation changes.
          const bound=row.id&&stamp(row.entered_at)!==null&&row.exchange==='bybit'&&
            row.instrument_type==='linear_perpetual';
          const key=bound?JSON.stringify([result.data.portfolio_id,row.exchange,row.instrument_type,
            row.symbol,row.side,row.id,row.entered_at]):null;
          if(key)reviewKeys.add(key);
          const incoming=row.sol_review, saved=key?this.liveReviews.get(key):null;
          const at=stamp(incoming?.reviewed_at)??stamp(incoming?.evaluated_at);
          const available=incoming?.source==='BYBIT_LIVE'&&['HOLD','PROTECT','REDUCE','EXIT'].includes(incoming.decision)
            &&at!==null&&at<=result.served&&(!bound||at>=stamp(row.entered_at));
          const stale=incoming?.retained===true||incoming?.freshness==='STALE'||
            ['PARTIAL','STALE','UNAVAILABLE'].includes(incoming?.availability);
          if(available&&(!saved||!stale&&at>saved.at)){
            if(key){
              this.liveReviews.set(key,{at,review:structuredClone(incoming)});
              if(this.liveReviews.size>1000)this.liveReviews.delete(this.liveReviews.keys().next().value);
            }
          }else if(saved){
            row.sol_review={...structuredClone(saved.review),retained:!available||at!==saved.at||
              stale,latest_attempt:incoming?.source==='BYBIT_LIVE'&&
                (stamp(incoming.latest_attempt?.at)??-Infinity)>=(stamp(saved.review.latest_attempt?.at)??-Infinity)?
                incoming.latest_attempt??saved.review.latest_attempt:saved.review.latest_attempt};
          }else if(incoming&&!available&&incoming.decision){
            row.sol_review=null;
          }
          continue;
        }
        const bybitReview=review=>review?.source==='BYBIT_LIVE'||review?.latest_attempt?.review_owner==='BYBIT_LIVE';
        const sameReviewOwner=bybitReview(prior?.sol_review)===bybitReview(row.sol_review);
        const oldAt=stamp(prior?.sol_review?.reviewed_at),newAt=stamp(row.sol_review?.reviewed_at);
        if(sameReviewOwner&&oldAt!==null&&(newAt===null||newAt<oldAt)){
          row.sol_review={...structuredClone(prior.sol_review),
            ...(row.sol_review?{latest_attempt:row.sol_review.latest_attempt,history_availability:row.sol_review.history_availability}:{})};
        }
        const oldAttempt=stamp(prior?.sol_review?.latest_attempt?.at),newAttempt=stamp(row.sol_review?.latest_attempt?.at);
        if(sameReviewOwner&&oldAttempt!==null&&(newAttempt===null||newAttempt<oldAttempt)){
          row.sol_review={...row.sol_review,latest_attempt:structuredClone(prior.sol_review.latest_attempt)};
        }
      }
      const inventory=result.data.open_positions;
      if(live&&inventory.verified_inventory===true&&inventory.availability==='AVAILABLE'
          &&(!inventory.inventory_availability||inventory.inventory_availability==='AVAILABLE')){
        for(const key of this.liveReviews.keys())if(!reviewKeys.has(key))this.liveReviews.delete(key);
      }
      this.saved=structuredClone(result.data);this.sections=result.sections;this.lastSuccess=now;this.lastSuccessWall=new Date().toISOString();this.serverTime=result.served;this.error=null;
      if(this.saved.open_positions.availability!=='UNAVAILABLE'&&(!live||
        (inventory.verified_inventory===true&&inventory.inventory_availability==='AVAILABLE'&&inventory.availability==='AVAILABLE'))){
        this.lastInventory={at:now,mode:this.saved.mode,positions:this.saved.open_positions};
        if(live)try{globalThis.localStorage?.setItem(INVENTORY_CACHE_KEY,JSON.stringify({saved_at:Date.now(),mode:this.saved.mode,positions:this.saved.open_positions}));}catch{/* Keep the in-memory verified inventory. */}
      }
      this.highWater={served:result.served,source:result.source,revision:result.revision};return true;
    }
    fail(error){this.error=error;}
    display() {
      const now=this.clock(),elapsed=this.lastSuccess===null?0:Math.max(0,now-this.lastSuccess),serverNow=this.serverTime===null?null:this.serverTime+elapsed;
      const retention=this.saved?.mode==='bybit_live'?MAX_RETENTION_MS:MAX_AGE_MS;
      if(this.saved&&elapsed>=retention)this.saved=null;
      const inventoryRetention=this.lastInventory?.mode==='bybit_live'?MAX_RETENTION_MS:MAX_AGE_MS;
      if(this.lastInventory&&now-this.lastInventory.at>=inventoryRetention)this.lastInventory=null;
      let data=this.saved?structuredClone(this.saved):null;
      if(!data&&this.lastInventory?.mode==='bybit_live')data={version:'live-read-api-v1',mode:'bybit_live',
        served_at:this.lastInventory.positions.as_of,open_positions:{...this.lastInventory.positions,availability:'UNAVAILABLE',inventory_availability:'UNAVAILABLE'},
        wallet:{availability:'UNAVAILABLE'},completed_trades:{availability:'UNAVAILABLE',items:[]}};
      if(data&&elapsed>=MAX_AGE_MS&&data.mode==='bybit_live'){
        const inventory=data.open_positions;
        if(inventory?.verified_inventory===true&&inventory.inventory_availability==='AVAILABLE'){
          inventory.availability='STALE';inventory.inventory_availability='STALE';
          for(const row of inventory.items||[]){
            row.availability='STALE';row.current_mark=null;row.unrealized_pnl=null;
            const f=row.financials||{};
            if(f.estimated_net_pnl_usdt!==null&&f.estimated_net_pnl_usdt!==undefined){
              f.last_known_estimated_net_pnl_usdt=f.estimated_net_pnl_usdt;
              f.last_known_estimated_net_pnl_as_of=f.estimated_net_pnl_as_of||row.mark_observed_at||inventory.as_of;
              f.estimated_net_pnl_usdt=null;f.estimated_net_pnl_availability='STALE';
            }
            row.financials=f;
          }
        }
      }
      const retainedPositions=data?.open_positions.availability==='UNAVAILABLE'?this.lastInventory?.positions??null:null;
      const sourceStale=data&&(elapsed>=MAX_AGE_MS||data.wallet.availability==='STALE'||data.open_positions.availability==='STALE'||
        data.open_positions.items.some(row=>row.availability!=='AVAILABLE'||serverNow>=stamp(row.mark_expires_at))||
        stamp(data.wallet.valuation_expires_at)!==null&&serverNow>=stamp(data.wallet.valuation_expires_at));
      const values=this.sections?Object.values(this.sections).map(v=>v.availability):[],unavailable=!data||values.every(v=>v==='UNAVAILABLE');
      const partial=data&&!unavailable&&values.some(v=>v==='PARTIAL'||v==='UNAVAILABLE');
      const expiredLive=data?.mode==='bybit_live'&&elapsed>=MAX_AGE_MS;
      const state=this.error?.state||(unavailable?'VALIDATION_FAILED':sourceStale?'DATA_STALE':partial?'PARTIAL':'CURRENT');
      return {data,retainedPositions,diagnostics:{endpoint:'https://v4.rrr.trading/v4/live',maximum_age_ms:MAX_AGE_MS,maximum_retention_ms:MAX_RETENTION_MS,...this.error,sections:this.sections,
        state,display:data?(this.error?'RETAINED':unavailable?'UNAVAILABLE':partial?'PARTIAL':expiredLive?'STALE':'CURRENT'):'UNAVAILABLE',
        validation_state:unavailable?'VALIDATION_FAILED':partial?'PARTIAL':'VALID',
        valuation_state:sourceStale?'DATA_STALE':data?'CURRENT':'UNAVAILABLE',writer_lock_present:data?.wallet.writer_lock_present===true,
        snapshot_timestamp:data?.served_at||this.error?.snapshot_timestamp||null,source_timestamp:data?.wallet.as_of||this.error?.source_timestamp||null,
        generation:data?.wallet.revision??null,correlation_id:data?.snapshot?.request_id||this.error?.correlation_id||null,
        estimated_server_time_ms:serverNow,last_successful_refresh:this.lastSuccessWall}};
    }
  }  scope.PublicFinancialSnapshot={Cache,validate,MAX_AGE_MS,MAX_RETENTION_MS};
  if(typeof module!=='undefined')module.exports=scope.PublicFinancialSnapshot;
})(typeof window==='undefined'?globalThis:window);
