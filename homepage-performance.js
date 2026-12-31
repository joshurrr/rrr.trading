'use strict';
// Shared presentation model for the strip and history. Uses the existing validated snapshot only.
((scope)=>{
  const number=v=>(typeof v==='number'||typeof v==='string'&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(v.trim()))&&Number.isFinite(Number(v))?Number(v):null;
  const stamp=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))?Date.parse(v):null;
  const money=v=>v===null?'Unavailable':(v>0?'+':'')+v.toLocaleString('en-AU',{minimumFractionDigits:2,maximumFractionDigits:2})+' USDT';
  const tone=v=>v>0?'up':v<0?'down':'neutral';
  const RETENTION_MS=600000;
  const validTrade=row=>row&&(row.entered_at===null||stamp(row.entered_at)!==null&&stamp(row.entered_at)<=stamp(row.closed_at))&&stamp(row.closed_at)!==null&&number(row.net_pnl)!==null&&number(row.realized_pnl)!==null&&number(row.entry_price)>0&&number(row.exit_price)>0&&typeof row.symbol==='string'&&['LONG','SHORT'].includes(row.side);
  function createRetention(){
    const saved={statistics:null,fees:null,history:null,accountPerformance:null};
    const responseTime=(data,now)=>{const served=stamp(data?.served_at);return data?.version==='live-read-api-v1'&&data.mode==='bybit_live'&&served!==null&&served<=now+30000&&now-served<120000?served:null;};
    function lane(key,candidate,asOf,expiry,served,valid,now){
      let prior=saved[key];if(prior&&now-prior.acceptedAt>=RETENTION_MS){saved[key]=prior=null;}
      if(valid&&served!==null&&asOf!==null&&asOf<=served&&expiry!==null&&expiry>now&&candidate?.availability==='AVAILABLE'&&
        (!prior||served>prior.served&&asOf>=prior.asOf))prior=saved[key]={value:structuredClone(candidate),asOf,expiry,served,acceptedAt:now};
      if(!prior)return candidate?structuredClone(candidate):null;
      return {...structuredClone(prior.value),as_of:new Date(prior.asOf).toISOString(),expires_at:new Date(prior.expiry).toISOString(),
        availability:valid&&served===prior.served&&candidate?.availability==='AVAILABLE'&&prior.expiry>now?'AVAILABLE':'STALE'};
    }
    return {apply(data,now=Date.now()){
      if(data?.version!=='live-read-api-v1'||data.mode!=='bybit_live')return data;
      const result=structuredClone(data),served=responseTime(data,now),history=result.completed_trades||{},performance=history.performance||{};
      const stats=performance.statistics,statsAsOf=stamp(stats?.as_of??performance.as_of??history.as_of),statsExpiry=stamp(stats?.expires_at??performance.expires_at);
      const statsValid=Number.isInteger(stats?.count_24h)&&stats.count_24h>=0&&Number.isInteger(stats?.wins_24h)&&stats.wins_24h>=0&&stats.wins_24h<=stats.count_24h&&number(stats?.net_pnl_24h)!==null;
      const fees=performance.fees,feesAsOf=stamp(fees?.as_of??performance.as_of??history.as_of),feesExpiry=stamp(fees?.expires_at??performance.expires_at);
      const feesValid=number(fees?.execution_fees_24h)!==null&&number(fees.execution_fees_24h)>=0;
      const rows=history.items,historyAsOf=stamp(history.as_of),historyExpiry=stamp(history.expires_at);
      const historyValid=Array.isArray(rows)&&rows.every(row=>validTrade(row)&&stamp(row.closed_at)<=historyAsOf)&&history.truncated!==true;
      const retainedStats=lane('statistics',stats,statsAsOf,statsExpiry,served,statsValid,now);
      const retainedFees=lane('fees',fees,feesAsOf,feesExpiry,served,feesValid,now);
      const retainedHistory=lane('history',history,historyAsOf,historyExpiry,served,historyValid,now);
      const account=history.account_performance;
      const accountAsOf=stamp(account?.as_of??account?.source_as_of);
      const financialAsOf=stamp(account?.source_as_of??account?.as_of);
      const retainedAccount=lane('accountPerformance',account,accountAsOf,historyExpiry,served,
        !!account&&account.version==='bybit-account-performance-v1'&&account.availability==='AVAILABLE'&&
        account.scopes&&typeof account.scopes==='object',now);
      result.completed_trades={...history,performance:{...performance,statistics:retainedStats,fees:retainedFees}};
      if(saved.history&&retainedHistory?.availability==='STALE')result.completed_trades={...retainedHistory,
        availability:'STALE',truncated:false,performance:result.completed_trades.performance};
      if(retainedAccount)result.completed_trades.account_performance=retainedAccount;
      return result;
    }};
  }
  function model(data,diagnostics={},now=Date.now(),retainedPositions=null,selectedScope='ACCOUNT_WIDE'){
    if(data?.version==='live-read-api-v1'&&data.mode==='bybit_live'){
      const served=stamp(data.served_at),history=data.completed_trades;
      const retained=data.open_positions?.availability==='UNAVAILABLE'&&retainedPositions?.verified_inventory===true;
      const source=retained?retainedPositions:data.open_positions;
      const fresh=served!==null&&served<=now+30000&&now-served<120000&&diagnostics.display!=='RETAINED';
      const items=Array.isArray(source?.items)?source.items:null;
      const available=!retained&&fresh&&source?.verified_inventory===true&&source?.inventory_availability==='AVAILABLE'&&items!==null&&stamp(source.expires_at)>now;
      const known=source?.verified_inventory===true&&['AVAILABLE','STALE'].includes(source?.inventory_availability)&&items!==null;
      const cap=data.entry_capacity;
      const matched=available&&cap?.occupied_slots===items.length&&Number.isInteger(cap.position_limit)&&cap.position_limit>0;
      const current=matched&&cap.availability==='CURRENT'&&stamp(cap.as_of)<=now&&stamp(cap.expires_at)>now&&
        Number.isInteger(cap.available_slots)&&cap.available_slots>=0&&Number.isInteger(cap.reserved_slots)&&
        cap.reserved_slots>=0&&cap.occupied_slots+cap.reserved_slots+cap.available_slots===cap.position_limit;
      const inventoryOnly=matched&&cap.availability==='STALE'&&stamp(cap.inventory_as_of)===stamp(source.as_of)&&
        stamp(cap.inventory_expires_at)===stamp(source.expires_at);
      const account=history?.account_performance;
      const financialAsOf=stamp(account?.source_as_of??account?.as_of);
      const scopeName=({ACCOUNT_WIDE:'ACCOUNT_WIDE',AI_TRADING:'AI_ORIGIN',MANUAL_TRADING:'MANUAL_ORIGIN'})[selectedScope]||'ACCOUNT_WIDE';
      const scoped=account?.scopes?.[scopeName];
      const accountKnown=account?.version==='bybit-account-performance-v1'&&
        ['AVAILABLE','STALE'].includes(account.availability)&&scoped&&typeof scoped==='object';
      const aggregate=accountKnown?scoped:null;
      const feeMetric=aggregate;
      const statsKnown=accountKnown&&number(aggregate.closed)!==null&&
        number(aggregate.wins)!==null&&number(aggregate.closed)>=0&&number(aggregate.wins)>=0&&number(aggregate.wins)<=number(aggregate.closed);
      const netKnown=accountKnown&&number(aggregate.net)!==null;
      const feesKnown=accountKnown&&number(feeMetric.fees)!==null&&number(feeMetric.fees)>=0;
      const metricStale=metric=>{
        const expires=stamp(metric?.expires_at??history?.performance?.expires_at);
        return !fresh||metric?.availability==='STALE'||account?.availability==='STALE'||(expires!==null&&expires<=now);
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
        stamp(row.closed_at)<=asOf&&(row.entered_at===null||stamp(row.entered_at)!==null)&&number(row.entry_price)>0&&number(row.exit_price)>0);
      const scopedItems=selectedScope==='ACCOUNT_WIDE'?items:known&&items.every(p=>p.entry_authority==='SOL'||p.entry_authority==='MANUAL')?
        items.filter(p=>p.entry_authority===(selectedScope==='AI_TRADING'?'SOL':'MANUAL')):null;
      const openItems=scopedItems;
      const openAvailable=available&&openItems!==null;
      const openKnown=known&&openItems!==null;
      const freshNet=openAvailable&&openItems.every(p=>number(p.financials?.estimated_net_pnl_usdt)!==null&&
        (!p.availability||p.availability==='AVAILABLE')&&(!p.mark_expires_at||stamp(p.mark_expires_at)>now)&&
        (!p.mark_observed_at||stamp(p.mark_observed_at)!==null&&stamp(p.mark_observed_at)<=now));
      const knownNet=p=>p.availability==='STALE'?p.financials?.last_known_estimated_net_pnl_usdt??p.financials?.estimated_net_pnl_usdt:
        p.financials?.estimated_net_pnl_usdt??p.financials?.last_known_estimated_net_pnl_usdt;
      const staleNet=openKnown&&!freshNet&&openItems.every(p=>number(knownNet(p))!==null);
      // Use one basis across the entire inventory, even if only one net estimate is missing.
      const gross=openKnown&&!freshNet&&!staleNet?openItems.map(p=>{
        const observed=stamp(p.mark_observed_at),expires=stamp(p.mark_expires_at);
        if(observed===null||observed>now||expires===null||expires<=observed)return null;
        if(p.availability==='AVAILABLE'&&number(p.current_mark)>0)return number(p.unrealized_pnl);
        if(p.availability==='STALE'&&number(p.last_known_mark)>0)return number(p.last_known_unrealized_pnl);
        return null;
      }):null;
      const openGross=gross!==null&&gross.every(value=>value!==null);
      const staleGross=openGross&&(!openAvailable||openItems.some(p=>p.availability==='STALE'||stamp(p.mark_expires_at)<=now));
      const open=freshNet?openItems.reduce((sum,p)=>sum+number(p.financials.estimated_net_pnl_usdt),0):
        staleNet?openItems.reduce((sum,p)=>sum+number(knownNet(p)),0):openGross?gross.reduce((sum,value)=>sum+value,0):null;
      const openAsOf=staleGross?openItems.reduce((time,p)=>Math.min(time,stamp(p.mark_observed_at)),Infinity):staleNet?openItems.map(p=>stamp(p.financials?.last_known_estimated_net_pnl_as_of||p.financials?.estimated_net_pnl_as_of||p.mark_observed_at)).filter(v=>v!==null).reduce((a,b)=>Math.min(a,b),Infinity):null;
return {live:true,trades,complete,availability:historyAvailability,stale:!openAvailable,scope:selectedScope,scopeName,
        served_at:data.served_at,financialAsOf:financialAsOf===null?null:new Date(financialAsOf).toISOString(),asOf:history?.as_of||source?.as_of,inventoryAsOf:source?.as_of,
        net:netKnown?number(aggregate.net):null,open,fees:feesKnown?number(feeMetric.fees):null,
        count:statisticsComplete?number(aggregate.closed):null,wins:statisticsComplete?number(aggregate.wins):null,
        attributionRemainder:number(account?.attribution_remainder?.net),accountAvailability:account?.availability||'UNAVAILABLE',
        funding:accountKnown?number(aggregate.funding):null,realized:accountKnown?number(aggregate.realized):null,
        statsAvailability,feesAvailability,statsAsOf:aggregate?.as_of??history?.performance?.as_of??history?.as_of,
        feesAsOf:feeMetric?.as_of??history?.performance?.as_of??history?.as_of,
        statisticsComplete,
        openGross,openStale:staleNet||staleGross,openAsOf:Number.isFinite(openAsOf)?openAsOf:null,
        positionLimit:selectedScope==='ACCOUNT_WIDE'&&(current||inventoryOnly)?cap.position_limit:null,
        availableSlots:selectedScope==='ACCOUNT_WIDE'&&current?cap.available_slots:null,
        capacityAvailable:selectedScope==='ACCOUNT_WIDE'&&available?(cap?(current?cap.available_slots>0:null):typeof data.entry_capacity_available==='boolean'?data.entry_capacity_available:null):null,
        positions:openKnown?openItems.length:null,shorts:openKnown?openItems.filter(p=>p.side==='SHORT').length:null,
        longs:openKnown?openItems.filter(p=>p.side==='LONG').length:null,sources:null};
    }
    return {live:false,trades:[],complete:false,availability:'UNAVAILABLE',served_at:data?.served_at,
      count:null,wins:null,net:null,open:null,positions:null,sources:null,shorts:null,longs:null,fees:null};
  }
  scope.HomePerformance={model,number,money,tone,createRetention};
  if(typeof module!=='undefined')module.exports=scope.HomePerformance;
  if(typeof document==='undefined')return;
  const $=id=>document.getElementById(id);if(!$('home-trading-performance'))return;
  let signature='',selectedScope='ACCOUNT_WIDE',lastDetail=null;const retention=createRetention();
  const tabs=Array.from(document.querySelectorAll?.('[data-performance-scope]')||[]);
  const renderLatest=()=>{
    if(!lastDetail)return;
    const diagnostics=lastDetail.diagnostics||{},now=diagnostics.estimated_server_time_ms??Date.now();
    const data=retention.apply(lastDetail.data,now);
    const result=model(data,diagnostics,now,lastDetail.retainedPositions,selectedScope);
    if(scope.HomeV2)scope.HomeV2.performance(result,diagnostics,selectedScope==='ACCOUNT_WIDE'?result:
      model(data,diagnostics,now,lastDetail.retainedPositions,'ACCOUNT_WIDE'));
    else paint(result,diagnostics);
  };
  tabs.forEach(tab=>tab.addEventListener('click',()=>{
    selectedScope=tab.dataset.performanceScope;
    tabs.forEach(item=>{const active=item.dataset.performanceScope===selectedScope;item.setAttribute('aria-selected',String(active));item.tabIndex=active?0:-1;});
    signature='';renderLatest();
  }));
  tabs.forEach(tab=>tab.addEventListener('keydown',event=>{
    const current=tabs.indexOf(tab);
    const next=event.key==='ArrowRight'?(current+1)%tabs.length:event.key==='ArrowLeft'?(current+tabs.length-1)%tabs.length:
      event.key==='Home'?0:event.key==='End'?tabs.length-1:null;
    if(next===null)return;
    event.preventDefault();tabs[next].focus();tabs[next].click();
  }));
  function paint(result,diagnostics){
    const retained=diagnostics?.display==='RETAINED',key=JSON.stringify([result,retained]);
    if(key===signature)return;signature=key;
    for(const [id,value] of [['net',result.net],['open',result.open],['positions',result.positions],['closed',result.count],['fees',result.fees]]){
      const target=$('performance-'+id);
      target.textContent=['net','open','fees'].includes(id)?(id==='fees'?money(value).replace(/^\+/,''):money(value)):
        value===null?'Unavailable':id==='positions'?(String(value)+(result.positionLimit===null?'':' / '+result.positionLimit)+(result.stale?' Last Seen':' Active')):String(value);
      target.dataset.tone=id==='fees'?'neutral':tone(value);
    }
    const positionsNote=$('performance-positions-note');
    if(result.positions===null){positionsNote.textContent='Inventory unavailable';positionsNote.dataset.tone='neutral';}
    else if(result.stale){positionsNote.textContent='Last verified inventory';positionsNote.dataset.tone='neutral';}
    else if(result.capacityAvailable===false){positionsNote.textContent='Position limit reached';positionsNote.dataset.tone='limit';}
    else if(result.positionLimit===null){positionsNote.textContent=result.capacityAvailable===true?'Below position limit':'Capacity unknown';positionsNote.dataset.tone='neutral';}
    else if(result.positions>=result.positionLimit){positionsNote.textContent='Position limit reached';positionsNote.dataset.tone='limit';}
    else{positionsNote.textContent=result.availableSlots==null?'Free slots unverified':result.availableSlots+' available';positionsNote.dataset.tone='neutral';}
const historyNote=result.availability==='STALE'?'STALE · Last verified history as of '+(stamp(result.inventoryAsOf)===null?'unavailable':new Date(result.asOf).toLocaleString('en-AU',{timeZone:'Australia/Brisbane'})+' AEST'):
      result.availability+' · History not complete/current';
    const asOfNote=value=>stamp(value)===null?'time unavailable':new Date(value).toLocaleString('en-AU',{timeZone:'Australia/Brisbane'})+' AEST';
    const staleAggregate='STALE · Last verified aggregate as of '+asOfNote(result.statsAsOf);
    $('performance-net-note').textContent=result.net===null?(result.statsAvailability==='STALE'?'STALE · Bybit account records':'Verified Bybit account performance unavailable'):
      result.statsAvailability==='STALE'?'STALE · Last verified Bybit account performance':'Net after fees and funding';
    $('performance-closed-note').textContent=result.statisticsComplete?
      (result.statsAvailability==='STALE'?'STALE · Last verified exchange records':'Completed trades in the last 24h'):
      result.statsAvailability==='STALE'?'STALE · Trade count evidence incomplete':'Trade count evidence unavailable';
    $('performance-open-note').textContent=result.open===null?'Valuation unavailable':
      result.openGross?(result.openStale?'STALE · Gross before fees · '+asOfNote(new Date(result.openAsOf).toISOString()):'Gross · before fees'):
      result.openStale?'Last verified net valuation'+(result.openAsOf===null?' · timestamp unavailable':' · '+new Date(result.openAsOf).toLocaleString('en-AU',{timeZone:'Australia/Brisbane'})+' AEST'):'Estimated net · incl. closing fees';
    $('performance-fees-note').textContent=result.fees===null?(result.feesAvailability==='STALE'?'STALE · Fee evidence unavailable':'Fee evidence unavailable'):
      result.feesAvailability==='STALE'?'STALE · Last verified Bybit fees':'Recorded exchange fees';
    const rate=result.count>0?100*result.wins/result.count:null;
    const winRate=$('performance-win-rate');
    winRate.textContent=rate===null?'—':rate.toFixed(1)+'%';
    winRate.dataset.tone=rate===null?'neutral':rate>=50?'up':'down';
    const winRateAvailable=result.live?result.statisticsComplete:result.complete;
    $('performance-win-rate-note').textContent=winRateAvailable?(result.statsAvailability==='STALE'?'STALE · ':'')+result.wins+' wins / '+result.count+' closed trades':result.statsAvailability==='STALE'?'STALE · Win evidence unavailable':'Win evidence unavailable';
    const financialTime=$('home-performance-time');
    const sourceStamp=stamp(result.financialAsOf);
    if(result.live){
      const age=sourceStamp===null?null:Math.max(0,Date.now()-sourceStamp);
      const ageText=age===null?'age unavailable':age<3600000?Math.floor(age/60000)+'m old':Math.floor(age/3600000)+'h '+Math.floor(age%3600000/60000)+'m old';
      const stale=result.accountAvailability!=='AVAILABLE'||result.statsAvailability==='STALE'||result.feesAvailability==='STALE';
      financialTime.textContent='Bybit financial source · '+(sourceStamp===null?'update time unavailable':new Date(sourceStamp).toLocaleString('en-AU',{timeZone:'Australia/Brisbane'})+' AEST')+
        (stale?' · STALE · Last known values · '+ageText:' · Current');
      financialTime.dataset.tone=stale?'warning':'neutral';
    }else financialTime.textContent='Snapshot · '+(stamp(result.served_at)===null?'unavailable':new Date(result.served_at).toLocaleString('en-AU',{timeZone:'Australia/Brisbane'})+' AEST');
    if(retained)financialTime.textContent+=' · Refresh failed · Showing last received data';
    if(result.live&&result.stale&&stamp(result.asOf)!==null)$('home-performance-time').textContent+=' · Stale Bybit positions as of '+new Date(result.inventoryAsOf).toLocaleTimeString('en-AU',{timeZone:'Australia/Brisbane'})+' AEST';
    const attribution=$('performance-attribution-note');
    if(attribution){attribution.textContent=result.attributionRemainder!==null&&result.attributionRemainder!==0?
      'Mixed / unattributed (included in Account-wide): '+money(result.attributionRemainder):'';
      attribution.hidden=!(result.attributionRemainder!==null&&result.attributionRemainder!==0);}
    tabs.forEach(tab=>{const active=tab.dataset.performanceScope===selectedScope;tab.setAttribute('aria-selected',String(active));tab.tabIndex=active?0:-1;});
    window.dispatchEvent(new CustomEvent('rrr-v4-completed-trade-activity',{detail:result}));
  }
  window.addEventListener('rrr-v4-home-position-snapshot',event=>{lastDetail=event.detail||{};renderLatest();});
})(typeof window==='undefined'?globalThis:window);
