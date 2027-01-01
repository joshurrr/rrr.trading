'use strict';
// V2 uses the same public projections, with independent writes for each visible field.
(() => {
  const $=id=>document.getElementById(id);
  const root=$('v4-overview');
  const text=(node,value)=>{
    if(node.textContent!==value)node.textContent=value;
  };
  const attr=(node,key,value)=>{
    if(node.getAttribute(key)!==String(value))node.setAttribute(key,value);
  };
  const hidden=(node,value)=>{if(node.hidden!==value)node.hidden=value;};
  const date=value=>Number.isFinite(Date.parse(value))
    ?new Date(value).toLocaleString('en-AU',{timeZone:'Australia/Brisbane'})+' AEST':'unavailable';
  const frameKeys=[];
  let lastFear,historyKey;
  function market({rows,cardNodes,daily,intraday,retained,updated,fearFace,fearValue,
    breadthCondition,renderTimeframe,renderSparkline,date,fmt}){
    for(const [index,card] of cardNodes.entries()){
      if(index===2){if(card.style.display!=='none')card.style.display='none';continue;}
      const row=rows[index], [heading,value,note]=card.children;
      attr(card,'data-state',row.state);
      attr(card,'title',row.state+' \u00b7 Source: '+date(row.source));
      text(value,row.value);text(note,row.note);
      if(index>1){text(heading,row.label);continue;}
      attr(card,'data-tone',row.tone);
      if(row.identity){
        attr(card,'data-exchange',row.identity.exchange);
        attr(card,'data-instrument-id',row.identity.instrument_id);
        attr(card,'data-instrument-type',row.identity.instrument_type);
      }
      const id=window.AssetDisplayName?.bybit(row.label+'USDT');
      const label=(id&&window.AssetDisplayName.resolve(id)||row.label).toUpperCase();
      if(!heading.firstChild)heading.append(document.createTextNode(''));
      if(heading.firstChild.data!==label)heading.firstChild.data=label;
      if(id&&!heading.querySelector('small')){
        const symbol=document.createElement('small');
        symbol.style.display='block';symbol.textContent=id.instrument_id;heading.append(symbol);
      }
      attr(card,'aria-label',label+' price and asset analysis');
      if(value.style.getPropertyValue('--price-length')!==String(row.value.length))
        value.style.setProperty('--price-length',row.value.length);
      const chart=card.children[4],key=JSON.stringify(row.history);
      if(chart.historyKey!==key){
        chart.historyKey=key;
        if(!row.history)hidden(chart,true);
        else if(!chart.firstElementChild)renderSparkline(chart,row);
        else{
          const prices=row.history.map(point=>point[1]),lo=Math.min(...prices),hi=Math.max(...prices);
          const line=prices.map((price,i)=>(i?'L':'M')+(2+116*i/(prices.length-1)).toFixed(2)+' '+
            (hi===lo?24:44-40*(price-lo)/(hi-lo)).toFixed(2)).join(' ');
          const [area,path]=chart.querySelectorAll('path');
          attr(area,'d',line+' L118 48 H2 Z');attr(path,'d',line);hidden(chart,false);
        }
      }
    }
    if(lastFear!==fearValue){fearFace.update(fearValue);lastFear=fearValue;}
    const time=$('home-market-updated');
    hidden(time,!retained);
    if(retained)text(time,updated+' \u00b7 Refresh failed \u00b7 Showing last received data');
    const total=$('home-pulse-daily'),coverage=$('home-pulse-coverage');
    attr($('home-market-pulse'),'data-view','crypto');
    if($('home-pulse-daily-title'))text($('home-pulse-daily-title'),'24h Crypto Breadth');
    hidden(coverage,!daily||daily.state==='CURRENT'&&!daily.partial);
    if(daily){
      if(!total.firstElementChild){
        const up=document.createElement('span'),down=document.createElement('span');
        up.className='home-breadth-up';down.className='home-breadth-down';
        total.replaceChildren(up,' / ',down);
      }
      text(total.firstElementChild,fmt(daily.up)+'% Bullish');
      text(total.lastElementChild,fmt(daily.down)+'% Bearish');
      attr(total,'title','Source \u00b7 '+date(daily.source));
      text(coverage,[daily.state==='STALE'?'Stale':'',daily.partial?'Partial coverage':''].filter(Boolean).join(' \u00b7 '));
    }else{
      text(total,'Unavailable');total.removeAttribute('title');
    }
    const [tone,title,note]=breadthCondition(daily,intraday,rows.slice(0,2));
    attr($('home-pulse-condition'),'data-tone',tone);
    text($('home-pulse-condition-title'),title);text($('home-pulse-condition-note'),note);
    const first=intraday[0],source=$('home-pulse-source');
    if(source)text(source,first.state==='UNAVAILABLE'?'Intraday source unavailable':
      (first.sampled?'Bybit ticker sample':'Bybit close')+' \u00b7 '+date(first.source)+' \u00b7 '+first.state);
    const frames=$('home-pulse-frames');
    intraday.forEach((frame,i)=>{
      const key=JSON.stringify(frame);
      if(frameKeys[i]===key)return;
      const next=renderTimeframe(frame),current=frames.children[i];
      if(!current)frames.append(next);
      else if(!current.isEqualNode(next))current.replaceWith(next);
      frameKeys[i]=key;
    });
  }

  function paintPerformance(r,diagnostics,account){
    const {money,tone}=window.HomePerformance;
    const metric=(id,value,colour,note)=>{
      const node=$('performance-'+id);
      text(node,value);attr(node,'data-tone',colour);text($('performance-'+id+'-note'),note);
    };
    const stale=state=>state==='STALE'?'STALE \u00b7 ':'';
    metric('net',money(r.net),tone(r.net),stale(r.statsAvailability)+(r.net===null?'Account performance unavailable':'Net after fees and funding'));
    metric('fees',money(r.fees).replace(/^\+/,''),'neutral',stale(r.feesAvailability)+(r.fees===null?'Fee evidence unavailable':'Recorded exchange fees'));
    metric('open',money(r.open),tone(r.open),r.open===null?'Valuation unavailable':
      (r.openStale?'STALE \u00b7 ':'')+(r.openGross?'Gross before fees':'Estimated net incl. closing fees')+
      (r.openStale&&Number.isFinite(r.openAsOf)?' \u00b7 '+date(new Date(r.openAsOf).toISOString()):''));
    const rate=r.count>0?100*r.wins/r.count:null;
    metric('win-rate',rate===null?'\u2014':rate.toFixed(1)+'%',rate===null?'neutral':rate>=50?'up':'down',
      stale(r.statsAvailability)+(r.statisticsComplete?r.wins+' wins / '+r.count+' closed trades':'Win evidence unavailable'));
    metric('closed',r.count===null?'Unavailable':String(r.count),tone(r.count),
      stale(r.statsAvailability)+(r.statisticsComplete?'Completed trades in the last 24h':'Trade count evidence unavailable'));
    const full=r.capacityAvailable===false||(r.positionLimit!=null&&r.positions>=r.positionLimit);
    metric('positions',r.positions===null?'Unavailable':r.positions+(r.positionLimit==null?'':' / '+r.positionLimit)+(r.stale?' Last Seen':' Active'),
      tone(r.positions),r.positions===null?'Inventory unavailable':r.stale?'Last verified inventory':full?'Position limit reached':
      r.availableSlots!=null?r.availableSlots+' available':r.positionLimit!=null?'Free slots unverified':r.capacityAvailable?'Below position limit':'Capacity unknown');
    attr($('performance-positions-note'),'data-tone',!r.stale&&full?'limit':'neutral');
    const attribution=$('performance-attribution-note');
    hidden(attribution,!r.attributionRemainder);
    if(r.attributionRemainder)text(attribution,'Mixed / unattributed (included in Account-wide): '+money(r.attributionRemainder));
    text($('home-performance-time'),'Snapshot \u00b7 '+date(r.served_at)+
      (diagnostics?.display==='RETAINED'?' \u00b7 Refresh failed':'')+(r.stale?' \u00b7 Last inventory '+date(r.inventoryAsOf):''));
    // History remains account-wide when the performance scope changes.
    const key=JSON.stringify([account.trades,account.availability,account.complete,account.availability==='STALE'?account.asOf:null]);
    if(key!==historyKey){
      historyKey=key;
      window.dispatchEvent(new CustomEvent('rrr-v4-completed-trade-activity',{detail:account}));
    }
    text($('home-closed-summary'),'Trades Closed: '+(account?.count??'Unavailable')+' | Net P/L: '+money(account?.net??null));
  }

  const cards=new Map();
  function explorer(results,rows,catalogue,name,format){
    const visible=rows.slice(0,30),keys=new Set(visible.map(a=>a.instrument_id));
    for(const [key,card] of cards)if(!keys.has(key)){card.remove();cards.delete(key);}
    let message=results.querySelector('p');
    if(!visible.length){
      if(!message){message=document.createElement('p');results.append(message);}
      text(message,catalogue?'No matching instruments.':'Verified catalogue unavailable.');return;
    }
    message?.remove();
    visible.forEach((asset,i)=>{
      const key=asset.instrument_id;
      let card=cards.get(key);
      if(!card){
        card=document.createElement('article');
        const button=document.createElement('button');button.type='button';
        button.onclick=()=>window.HomepageAnalysisModal?.open(key,button,undefined,{catalogueAsset:card.asset});
        card.append(button,document.createElement('small'));cards.set(key,card);
      }
      card.asset={...asset,catalogue_source_at:catalogue.source_at,catalogue_observed_at:catalogue.observed_at,catalogue_valid_until:catalogue.valid_until};
      text(card.firstChild,name(asset));text(card.lastChild,key+' \u00b7 '+format(asset.price)+' USDT');
      if(results.children[i]!==card)results.insertBefore(card,results.children[i]||null);
    });
  }
  function options(select,assets){
    const key=JSON.stringify(assets.map(a=>[a.instrument_id,a.name]));
    if(select.assetKey===key)return;
    select.assetKey=key;
    select.replaceChildren(new Option('Select a crypto asset',''),...assets.map(a=>new Option(a.name||a.instrument_id,a.instrument_id)));
  }
  window.HomeV2=Object.freeze({market,performance:paintPerformance,explorer,options});

  const cache=new PublicFinancialSnapshot.Cache();
  const pollMs=15000;
  let pending=false,deadlineTimer,pollTimer,lastSuccess=null,failures=0;
  // The position component combines the validated inventory with its paced
  // public ticker before publishing. Always use that effective mark deadline.
  window.addEventListener('rrr-v4-home-position-snapshot',({detail})=>{
    clearTimeout(deadlineTimer);
    if(document.hidden)return;
    const {data,diagnostics,retainedPositions}=detail;
    const now=diagnostics.estimated_server_time_ms;
    let next=Infinity;
    const consider=at=>{if(at>now&&at<next)next=at;};
    const expiry=item=>consider(Date.parse(item?.expires_at));
    const inventory=retainedPositions??data?.open_positions;
    expiry(inventory);expiry(data?.entry_capacity);
    for(const row of inventory?.items||[]){
      consider(Date.parse(row.mark_expires_at));
      consider(Date.parse(row.sol_review?.fresh_until));
      expiry(row.protection);
    }
    for(const group of [data?.market_prices,data?.market_price_history,data?.overview,data?.completed_trades?.account_performance?.scopes]){
      for(const item of Object.values(group||{}))expiry(item);
    }
    expiry(data?.completed_trades);expiry(data?.completed_trades?.performance);
    consider(Date.parse(data?.wallet?.valuation_expires_at));
    consider(Date.parse(data?.served_at)+PublicFinancialSnapshot.MAX_AGE_MS);
    if(lastSuccess!==null){
      consider(lastSuccess+PublicFinancialSnapshot.MAX_AGE_MS);
      consider(lastSuccess+PublicFinancialSnapshot.MAX_RETENTION_MS);
    }
    if(Number.isFinite(next))deadlineTimer=setTimeout(present,Math.ceil(next-now));
  });
  function present(){
    const view=cache.display();
    window.v4FinancialDiagnostics=Object.freeze({...view.diagnostics,poll_interval_ms:pollMs,consecutive_failures:failures});
    HomeDemoPositions.render(view.data,false,view.diagnostics,view.retainedPositions);
  }
  async function refresh(){
    if(pending||document.hidden)return;
    pending=true;
    const started=performance.now(),controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),10000);
    let nextPoll=pollMs,accepted=false,http_status=null,correlation_id=null;
    try{
      const response=await fetch('https://v4.rrr.trading/v4/live',{
        credentials:'omit',redirect:'error',cache:'no-store',signal:controller.signal
      });
      http_status=response.status;correlation_id=response.headers.get('X-Request-ID');
      if(!response.ok)throw Error('API_UNAVAILABLE');
      const data=await response.json();
      if(data?.version!=='live-read-api-v1'||data.mode!=='bybit_live')throw Error('VALIDATION_FAILED');
      accepted=cache.accept(data,{http_status,correlation_id});
      if(accepted){
        lastSuccess=Date.parse(data.served_at);
        // Leave time for a replacement observation and its round trip.
        // Never move the server's expiry or overlap requests.
        const remaining=Date.parse(data.open_positions?.expires_at)-lastSuccess;
        if(data.open_positions?.items?.length&&Number.isFinite(remaining))
          nextPoll=Math.min(pollMs,Math.max(5000,remaining-7000));
      }
    }catch(error){
      const invalid=error instanceof SyntaxError||error.message==='VALIDATION_FAILED';
      cache.fail({state:controller.signal.aborted?'API_TIMEOUT':invalid?'VALIDATION_FAILED':'API_UNAVAILABLE',
        reason:invalid?'invalid_live_snapshot':'request_failed',http_status,correlation_id});
    }finally{
      clearTimeout(timeout);pending=false;
      failures=accepted?0:failures+1;
      clearTimeout(pollTimer);
      if(!document.hidden)pollTimer=setTimeout(refresh,Math.max(1000,nextPoll-(performance.now()-started)));
    }
    present();
    attr(root,'aria-busy','false');
  }
  window.refreshV4Overview=refresh;
  document.addEventListener('visibilitychange',()=>{
    clearTimeout(pollTimer);clearTimeout(deadlineTimer);
    if(!document.hidden){present();refresh();}
  });
  // Defer the initial event until the dashboard, performance and ledger
  // subscribers have all registered, including with a cached local response.
  document.addEventListener('DOMContentLoaded',()=>{
    if(cache.display().data)present();
    refresh();
  },{once:true});
})();
