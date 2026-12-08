'use strict';
// Shared presentation model for the strip and history. Uses the existing validated snapshot only.
((scope)=>{
  const number=v=>(typeof v==='number'||typeof v==='string'&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(v.trim()))&&Number.isFinite(Number(v))?Number(v):null;
  const stamp=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))?Date.parse(v):null;
  const money=v=>v===null?'Unavailable':(v>0?'+':'')+v.toLocaleString('en-AU',{minimumFractionDigits:2,maximumFractionDigits:2})+' USDT';
  const tone=v=>v>0?'up':v<0?'down':'neutral';
  function model(data,diagnostics={},now=Date.now()){
    if(data?.version==='live-read-api-v1'&&data.mode==='bybit_live'){
      const served=stamp(data.served_at),history=data.completed_trades,source=data.open_positions;
      const fresh=served!==null&&served<=now+30000&&now-served<120000&&diagnostics.display!=='RETAINED';
      const items=Array.isArray(source?.items)?source.items:null;
      const available=fresh&&source?.verified_inventory===true&&source?.inventory_availability==='AVAILABLE'&&items!==null&&stamp(source.expires_at)>now;
      const known=source?.verified_inventory===true&&['AVAILABLE','STALE'].includes(source?.inventory_availability)&&items!==null;
      const aggregate=history?.performance?.statistics,feeMetric=history?.performance?.fees;
      const count=aggregate?.count_24h,wins=aggregate?.wins_24h;
      const statsKnown=['AVAILABLE','STALE'].includes(aggregate?.availability)&&Number.isInteger(count)&&count>=0&&
        Number.isInteger(wins)&&wins>=0&&wins<=count&&number(aggregate?.net_pnl_24h)!==null;
      const feesKnown=['AVAILABLE','STALE'].includes(feeMetric?.availability)&&number(feeMetric?.execution_fees_24h)!==null&&number(feeMetric.execution_fees_24h)>=0;
      const metricStale=metric=>{
        const expires=stamp(metric?.expires_at??history?.performance?.expires_at);
        return !fresh||metric?.availability==='STALE'||(expires!==null&&expires<=now);
      };
      const statsAvailability=statsKnown?(metricStale(aggregate)?'STALE':'AVAILABLE'):'UNAVAILABLE';
      const feesAvailability=feesKnown?(metricStale(feeMetric)?'STALE':'AVAILABLE'):'UNAVAILABLE';
      const statisticsComplete=statsKnown;
      const complete=['AVAILABLE','STALE'].includes(history?.availability)&&history?.truncated!==true;
      const historyExpiry=stamp(history?.expires_at);
      const historyAvailability=history?.availability&&history.availability!=='UNAVAILABLE'&&
        (!fresh||(historyExpiry!==null&&historyExpiry<=now))?'STALE':history?.availability||'UNAVAILABLE';
      const asOf=stamp(history?.as_of)??now;
      const trades=(history?.items||[]).filter(row=>stamp(row.closed_at)>asOf-86400000&&
        stamp(row.closed_at)<=asOf&&stamp(row.entered_at)!==null&&number(row.entry_price)>0&&number(row.exit_price)>0);
      const freshNet=available&&items.every(p=>number(p.financials?.estimated_net_pnl_usdt)!==null);
      const staleNet=known&&!freshNet&&items.every(p=>number(p.financials?.last_known_estimated_net_pnl_usdt??p.financials?.estimated_net_pnl_usdt)!==null);
      const open=freshNet?items.reduce((sum,p)=>sum+number(p.financials.estimated_net_pnl_usdt),0):
        staleNet?items.reduce((sum,p)=>sum+number(p.financials?.last_known_estimated_net_pnl_usdt??p.financials.estimated_net_pnl_usdt),0):null;
      const openAsOf=staleNet?items.map(p=>stamp(p.financials?.last_known_estimated_net_pnl_as_of||p.financials?.estimated_net_pnl_as_of||p.mark_observed_at)).filter(v=>v!==null).reduce((a,b)=>Math.min(a,b),Infinity):null;
return {live:true,trades,complete,availability:historyAvailability,stale:!available,
        served_at:data.served_at,asOf:history?.as_of||source?.as_of,count:statisticsComplete?count:null,wins:statisticsComplete?wins:null,
        net:statisticsComplete?number(aggregate.net_pnl_24h):null,open,fees:feesKnown?number(feeMetric.execution_fees_24h):null,
        statsAvailability,feesAvailability,statsAsOf:aggregate?.as_of??history?.performance?.as_of??history?.as_of,
        feesAsOf:feeMetric?.as_of??history?.performance?.as_of??history?.as_of,
        statisticsComplete,
        openStale:staleNet,openAsOf:Number.isFinite(openAsOf)?openAsOf:null,
        positions:known?items.length:null,shorts:known?items.filter(p=>p.side==='SHORT').length:null,
        longs:known?items.filter(p=>p.side==='LONG').length:null,sources:null};
    }
    const served=stamp(data?.served_at),valid=data?.version==='paper-read-api-v1'&&data.mode==='paper';
    const fresh=valid&&served!==null&&served<=now+30000&&now-served<120000;
    const history=data?.completed_trades,asOf=stamp(history?.as_of),all=history?.items;
    const validRow=t=>t&&stamp(t.entered_at)!==null&&stamp(t.closed_at)!==null&&stamp(t.entered_at)<=stamp(t.closed_at)&&stamp(t.closed_at)<=asOf&&number(t.net_pnl)!==null&&number(t.realized_pnl)!==null&&number(t.entry_price)>0&&number(t.exit_price)>0&&typeof t.symbol==='string'&&['LONG','SHORT'].includes(t.side);
    const ledger=number(data?.wallet?.realized_pnl);
    // AVAILABLE is the existing cache's full-list validation/reconciliation contract.
    const complete=fresh&&history?.availability==='AVAILABLE'&&history.truncated!==true&&asOf!==null&&asOf<=served&&Array.isArray(all)&&all.every(validRow)&&ledger!==null&&Math.abs(all.reduce((s,t)=>s+number(t.realized_pnl),0)-ledger)<=.0100001&&new Set(all.map(t=>t.id||[t.symbol,t.entered_at,t.closed_at].join('|'))).size===all.length;
    const historyAvailable=['AVAILABLE','PARTIAL','STALE'].includes(history?.availability)&&Array.isArray(all);
    const trades=valid&&historyAvailable?all.filter(validRow).filter(t=>stamp(t.closed_at)>now-86400000&&stamp(t.closed_at)<=now).sort((a,b)=>stamp(b.closed_at)-stamp(a.closed_at)):[];
    const source=data?.open_positions,items=source?.items,inventory=fresh&&(source?.inventory_availability==='AVAILABLE'||source?.availability==='AVAILABLE')&&Array.isArray(items)&&items.every(p=>p&&['LONG','SHORT'].includes(p.side));
    const positionTypes=['STANDALONE_PAPER','PAIRED_PAPER','MANUAL_BYBIT_MIRROR'];
    const sources=inventory&&items.every(p=>positionTypes.includes(p.position_type))?Object.fromEntries(positionTypes.map(type=>[type,items.filter(p=>p.position_type===type).length])):null;
    const netOpen=inventory&&source.availability==='AVAILABLE'&&items.every(p=>p.availability==='AVAILABLE'&&stamp(p.mark_expires_at)!==null&&stamp(p.mark_expires_at)>now&&number(p.financials?.estimated_net_pnl_usdt)!==null)?items.reduce((s,p)=>s+number(p.financials.estimated_net_pnl_usdt),0):null;
    // The paper ledger debits entry_fee at entered_at and exit_fee at closed_at,
    // in the same account commits. Keep the two fee windows independent.
    let fees=null;
    const feeRows=complete&&inventory?[...all,...items]:null;
    if(feeRows&&feeRows.every(p=>stamp(p.entered_at)!==null&&stamp(p.entered_at)<=served&&number(p.entry_fee)!==null&&number(p.entry_fee)>=0)
        &&all.every(p=>number(p.exit_fee)!==null&&number(p.exit_fee)>=0)
        &&new Set(feeRows.map(p=>p.id||[p.symbol,p.entered_at].join('|'))).size===feeRows.length){
      const entryTotal=feeRows.reduce((sum,p)=>sum+number(p.entry_fee),0),exitTotal=all.reduce((sum,p)=>sum+number(p.exit_fee),0);
      const recordedEntry=number(data.wallet.entry_fees_paid),recordedExit=number(data.wallet.exit_fees_paid);
      if(recordedEntry!==null&&recordedExit!==null&&Math.abs(entryTotal-recordedEntry)<=.0000001&&Math.abs(exitTotal-recordedExit)<=.0000001){
        const inside=at=>stamp(at)>now-86400000&&stamp(at)<=now;
        fees=feeRows.reduce((sum,p)=>sum+(inside(p.entered_at)?number(p.entry_fee):0),0)
          +all.reduce((sum,p)=>sum+(inside(p.closed_at)?number(p.exit_fee):0),0);
      }
    }
    const availability=complete?'AVAILABLE':!valid||!historyAvailable?'UNAVAILABLE':!fresh||history.availability==='STALE'?'STALE':'PARTIAL';
    return {trades,complete,availability,asOf:history?.as_of,served_at:data?.served_at,
      count:complete?trades.length:null,wins:complete?trades.filter(t=>number(t.net_pnl)>0).length:null,net:complete?trades.reduce((s,t)=>s+number(t.net_pnl),0):null,
      open:netOpen,positions:inventory?items.length:null,sources,shorts:inventory?items.filter(p=>p.side==='SHORT').length:null,longs:inventory?items.filter(p=>p.side==='LONG').length:null,fees};
  }
  scope.HomePerformance={model,number,money,tone};
  if(typeof module!=='undefined')module.exports=scope.HomePerformance;
  if(typeof document==='undefined')return;
  const $=id=>document.getElementById(id);if(!$('home-trading-performance'))return;
  let signature='';
  window.addEventListener('rrr-v4-home-position-snapshot',event=>{
    const diagnostics=event.detail?.diagnostics;
    const result=model(event.detail?.data,diagnostics,diagnostics?.estimated_server_time_ms??Date.now());
    const retained=diagnostics?.display==='RETAINED', key=JSON.stringify([result,retained]);
    if(key===signature)return;signature=key;
    for(const [id,value] of [['net',result.net],['open',result.open],['positions',result.positions],['closed',result.count],['fees',result.fees]]){
      const target=$('performance-'+id);target.textContent=['net','open','fees'].includes(id)?(id==='fees'?money(value).replace(/^\+/,''):money(value)):value===null?'Unavailable':String(value)+(id==='positions'?(result.stale?' Last Seen':' Active'):'');target.dataset.tone=id==='fees'?'neutral':tone(value);
    }
    $('performance-positions-note').textContent=result.positions===null?'Inventory unavailable':result.live?'Verified Bybit positions':result.sources===null?'Position source unavailable':
      'Standalone paper '+result.sources.STANDALONE_PAPER+' · Paired paper '+result.sources.PAIRED_PAPER+' · Bybit live mirrors '+result.sources.MANUAL_BYBIT_MIRROR;
const historyNote=result.availability==='STALE'?'STALE · Last verified history as of '+(stamp(result.asOf)===null?'unavailable':new Date(result.asOf).toLocaleString('en-AU',{timeZone:'Australia/Brisbane'})+' AEST'):
      result.availability+' · History not complete/current';
    const asOfNote=value=>stamp(value)===null?'time unavailable':new Date(value).toLocaleString('en-AU',{timeZone:'Australia/Brisbane'})+' AEST';
    const staleAggregate='STALE · Last verified aggregate as of '+asOfNote(result.statsAsOf);
    $('performance-net-note').textContent=result.net===null?historyNote:
      result.live&&result.statsAvailability==='STALE'?staleAggregate:'Net after recorded fees';
    $('performance-closed-note').textContent=result.live&&result.statisticsComplete?
      (result.statsAvailability==='STALE'?staleAggregate:'Completed trades in the last 24h'):historyNote;
    $('performance-open-note').textContent=result.open===null?'Net valuation unavailable':result.openStale?'Last verified net valuation'+(result.openAsOf===null?' · timestamp unavailable':' · '+new Date(result.openAsOf).toLocaleString('en-AU',{timeZone:'Australia/Brisbane'})+' AEST'):'Estimated net · incl. closing fees';
    $('performance-fees-note').textContent=result.fees===null?'Complete recorded fee evidence unavailable':result.live&&result.feesAvailability==='STALE'?'STALE · Last verified execution fees as of '+asOfNote(result.feesAsOf):'Recorded entry / exit execution fees';
    const rate=result.count>0?100*result.wins/result.count:null;
    const winRate=$('performance-win-rate');
    winRate.textContent=rate===null?'—':rate.toFixed(1)+'%';
    winRate.dataset.tone=rate===null?'neutral':rate>=50?'up':'down';
    const winRateAvailable=result.live?result.statisticsComplete:result.complete;
    $('performance-win-rate-note').textContent=winRateAvailable?(result.live&&result.statsAvailability==='STALE'?'STALE · Last verified aggregate · ':'')+result.wins+' wins / '+result.count+' closed trades':result.availability+' · History not complete/current';
    $('home-performance-time').textContent='Snapshot · '+(stamp(result.served_at)===null?'unavailable':new Date(result.served_at).toLocaleString('en-AU',{timeZone:'Australia/Brisbane'})+' AEST');
    if(retained)$('home-performance-time').textContent+=' · Refresh failed · Showing last received data';
    if(result.live&&result.stale&&stamp(result.asOf)!==null)$('home-performance-time').textContent+=' · Stale Bybit data as of '+new Date(result.asOf).toLocaleTimeString('en-AU',{timeZone:'Australia/Brisbane'})+' AEST';
    window.dispatchEvent(new CustomEvent('rrr-v4-completed-trade-activity',{detail:result}));
  });
})(typeof window==='undefined'?globalThis:window);
