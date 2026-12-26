'use strict';
// Reuse the V4 snapshot and read chart history near each completed candle.
(() => {
  const root=document.getElementById('home-demo-positions');
  if(!root)return;
  const $=id=>document.getElementById(id);
  const present=text=>window.AITerminology?.present(text)??text;
  const el=(tag,text,className)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=present(text);if(className)n.className=className;return n;};
  // Match the public V4 dashboard's numeric formatting and source deadlines.
  const number=value=>{
    if((typeof value!=='number' && typeof value!=='string') || (typeof value==='string' && !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim())))return null;
    const n=Number(value);return Number.isFinite(n)?n:null;
  };
  const money=value=>number(value)===null?'Unavailable':new Intl.NumberFormat('en-AU',{minimumFractionDigits:2,maximumFractionDigits:2}).format(number(value))+' USDT';
  const price=value=>number(value)===null?'Unavailable':new Intl.NumberFormat('en-AU',{maximumSignificantDigits:8}).format(number(value));
  const stamp=value=>typeof value==='string' && Number.isFinite(Date.parse(value))?Date.parse(value):null;
  const sourceNow=()=>Number.isFinite(latestDiagnostics.estimated_server_time_ms)
    ?latestDiagnostics.estimated_server_time_ms+Math.max(0,performance.now()-diagnosticReceived):Date.now();
  const expired=value=>stamp(value)!==null && sourceNow()>=stamp(value);
  const date=(value,timeStyle='short')=>stamp(value)===null?'unavailable':new Intl.DateTimeFormat('en-AU',{timeZone:'Australia/Brisbane',dateStyle:'medium',timeStyle}).format(new Date(value))+' AEST';
  const inventoryCurrent=source=>source?.verified_inventory===true&&source.inventory_availability==='AVAILABLE'
    &&stamp(source.as_of)!==null&&stamp(source.as_of)<=sourceNow()&&stamp(source.expires_at)!==null
    &&stamp(source.expires_at)>sourceNow();
  const availability=source=>['AVAILABLE','STALE','PARTIAL','UNAVAILABLE'].includes(source?.availability)?source.availability:'UNAVAILABLE';
  const text=value=>typeof value==='string' && value.trim()?value.slice(0,80):'Unknown';
  const tone=(node,value)=>{const n=number(value);node.dataset.pnl=n===null?'unknown':n>0?'profit':n<0?'loss':'flat';};
  const signedMoney=value=>number(value)===null?'Unavailable':(number(value)>0?'+':'')+money(value);
  const age=value=>{
    const at=stamp(value);if(at===null || at>sourceNow())return 'Unavailable';
    const minutes=Math.floor((sourceNow()-at)/60000);
    return minutes<1?'Under 1m':minutes<60?minutes+'m':Math.floor(minutes/60)+'h '+minutes%60+'m';
  };
  const candleInterval=900000, chartRetryInterval=30000;
  const chartStats={poll_interval_ms:candleInterval, retry_interval_ms:chartRetryInterval,
    last_attempted_refresh:null,last_successful_refresh:null,actual_interval_ms:null,request_duration_ms:null,consecutive_failures:0};
  let signature='', latestData=null, latestDiagnostics={}, chartPending=false, sortBy='pnl';
  let latestRetainedPositions=null, layoutEstablished=false;
  let positionOrder=null, sortRequested=false;
  let verifiedInventory=null, entryNoticeTimer=null;
  let newEntryKeys=new Set();
  let chartKey='', lastChartAttempt=null, chartDueAt=0;
  let chartGradientSequence=0;
  let catalogue=null, cataloguePending=false, catalogueReceived=0, diagnosticReceived=0, positionNotice='';
  const external=root.dataset.external==='true';
  const selected=external?window.MarketContext?.fromURL(location.href):null;
  const marketId=selected?.id||root.dataset.market||'crypto', section=selected?.section||(marketId==='stocks'?'stocks':undefined);
  const marketLabel=external?(marketId==='stocks'&&section==='stocks'?'Stock':
    (selected?.sections.find(s=>s.id===section)?.label||selected?.label||'Market').toLowerCase().replace(/^./,c=>c.toUpperCase())):'Crypto';
  // Retain instrument classifications only, never extend exchange evidence deadlines.
  const classificationGraceMs=600000;
  const catalogueNow=()=>catalogue?stamp(catalogue.served_at)+Math.max(0,performance.now()-catalogueReceived):sourceNow();
  const catalogueCacheKey='rrr-home-asset-catalogue-v1';
  let cataloguePersisted=false;
  const catalogueUsable=()=>catalogue && (cataloguePersisted||catalogueNow()<stamp(catalogue.valid_until)+classificationGraceMs);
  const catalogueCurrent=()=>catalogue && catalogue.status!=='STALE' &&
    stamp(catalogue.source_at)<=stamp(catalogue.observed_at) &&
    stamp(catalogue.observed_at)<=stamp(catalogue.served_at) && stamp(catalogue.valid_until)>catalogueNow();
  const validCatalogue=c=>c?.version==='asset-catalogue-read-v1' && c.mode==='bybit_live' && c.read_only===true &&
    c.source==='BYBIT_ACTIVE_USDT_LINEAR_PERPETUAL_INVENTORY' &&
    ['AVAILABLE','PARTIAL','STALE'].includes(c.status) && stamp(c.source_at)!==null &&
    stamp(c.source_at)<=stamp(c.observed_at) && stamp(c.observed_at)<=stamp(c.served_at) &&
    Array.isArray(c.assets) && c.assets.length<=4000 && c.universe_count===c.assets.length &&
    c.assets.every(a=>a?.exchange==='bybit' && a.instrument_type==='linear_perpetual' &&
      /^[A-Z0-9]{1,30}USDT$/.test(a.instrument_id||'') && a.symbol===a.instrument_id &&
      typeof a.asset_class==='string' && a.exchange_status==='Trading') &&
    new Set(c.assets.map(a=>a.instrument_id)).size===c.assets.length;
  try{
    const saved=JSON.parse(localStorage.getItem(catalogueCacheKey));
    if(saved?.saved_at<=Date.now()&&Date.now()-saved.saved_at<7*24*60*60*1000&&validCatalogue(saved.catalogue)){
      catalogue=saved.catalogue;catalogueReceived=performance.now();cataloguePersisted=true;
    }
  }catch{/* Browser storage is optional; current API evidence still renders normally. */}
  const matchingAsset=(position,asset)=>{
    const identity=position?.identity||position;
    return identity?.exchange===asset.exchange && identity?.instrument_type===asset.instrument_type &&
      position?.symbol===asset.instrument_id && (identity.instrument_id||position.symbol)===asset.instrument_id;
  };
  async function refreshCatalogue(){
    if(cataloguePending || document.hidden)return;
    cataloguePending=true;
    try{
      const response=await fetch('https://v4.rrr.trading/v4/asset-catalogue',{credentials:'omit',cache:'no-store',headers:{Accept:'application/json'},signal:AbortSignal.timeout(20000)});
      const data=response.ok?await response.json():null;
      if(validCatalogue(data) && stamp(data.served_at)!==null &&
        (!Number.isFinite(latestDiagnostics.estimated_server_time_ms)||stamp(data.served_at)<=sourceNow()+30000) &&
        stamp(data.valid_until)>stamp(data.observed_at) &&
        (!catalogue || stamp(data.observed_at)>=stamp(catalogue.observed_at))) {
        catalogue=data;catalogueReceived=performance.now();cataloguePersisted=false;
        try{localStorage.setItem(catalogueCacheKey,JSON.stringify({saved_at:Date.now(),catalogue:data}));cataloguePersisted=true;}catch{/* Keep the in-memory classification. */}
      }
    }catch{/* Keep the last validated classification until its grace period ends. */}
    finally{
      cataloguePending=false;
      if(latestData){signature='';renderView(latestData,false,latestDiagnostics);}
    }
  }
  const chartRows=new Map();
  const tickerQuotes=new Map(), tickerFreshMs=10000;
  let tickerSocket=null, tickerSymbols=new Set(), tickerPingTimer=null, tickerApplyTimer=null, tickerReconnectTimer=null;
  const bybitTickerUrl='wss://stream.bybit.com/v5/public/linear';
  const positionKey=p=>JSON.stringify([p.position_id??p.id,p.symbol]);
  window.v4PositionChartDiagnostics=()=>({...chartStats,next_refresh_at:chartDueAt?new Date(chartDueAt).toISOString():null,
    source_age_ms:[...chartRows.values()].map(row=>({symbol:row.symbol,age_ms:stamp(row.source_at)===null?null:sourceNow()-stamp(row.source_at)}))});
  const sorting=el('select',undefined,'home-position-sort');sorting.id='home-position-sort';sorting.setAttribute('aria-label','Sort open positions');
  for(const [value,label] of [['pnl','Unrealised P/L'],['size','Largest position size'],['loss','Largest unrealised loss'],['newest','Newest position'],['oldest','Oldest position']]){const option=el('option',label);option.value=value;sorting.append(option);}
  root.querySelector('.home-positions-heading').append(sorting);
  sorting.addEventListener('change',()=>{sortBy=sorting.value;sortRequested=true;signature='';renderView(latestData,false,latestDiagnostics);});
  const percent=value=>value===null?'Unavailable':(value>0?'+':'')+value.toFixed(2)+'%';
  const financial=p=>{
    const live=p.position_type==='BYBIT_LIVE';
    const observed=stamp(p.mark_observed_at), expires=stamp(p.mark_expires_at);
    const validTime=observed!==null&&observed<=sourceNow()&&expires!==null&&expires>observed;
    const current=validTime&&p.availability==='AVAILABLE'&&number(p.current_mark)>0&&(live||number(p.unrealized_pnl)!==null);
    const retained=validTime&&p.availability==='STALE'&&number(p.last_known_mark)>0&&(live||number(p.last_known_unrealized_pnl)!==null);
    const mark=current?number(p.current_mark):retained?number(p.last_known_mark):null;
    const inventory=latestRetainedPositions??latestData?.open_positions;
    const fresh=current&&!expired(p.mark_expires_at)&&!expired(inventory?.expires_at)
      &&(!live||inventoryCurrent(inventory))&&latestDiagnostics.display!=='RETAINED'&&!latestRetainedPositions;
    const f=p.financials||{}, net=current?number(f.estimated_net_pnl_usdt):
      retained&&live?number(f.last_known_estimated_net_pnl_usdt):null;
    const gross=current?number(p.unrealized_pnl):retained?number(p.last_known_unrealized_pnl):null;
    const margin=number(f.margin_used_usdt), qty=number(p.quantity);
    return {fresh,mark,qty,pnl:net??gross,isNet:net!==null,margin,
      size:mark===null?null:(current?number(f.position_notional_usdt):null)??(qty>0?qty*mark:null),
      pct:net!==null?number(f.estimated_net_return_pct):margin>0&&gross!==null?gross/margin*100:null};
  };
  function applyTickerQuotes(){
    const inventory=latestData?.open_positions;
    if(!latestData||latestData.mode!=='bybit_live'||inventory?.verified_inventory!==true||
       inventory.inventory_availability!=='AVAILABLE'||!inventoryCurrent(inventory)||
       latestDiagnostics.display==='RETAINED'||latestRetainedPositions)return;
    let changed=false;
    for(const row of inventory.items||[]){
      const quote=tickerQuotes.get(row.symbol), at=quote?.at, mark=quote?.mark;
      const existing=stamp(row.mark_observed_at), age=Date.now()-at;
      const qty=number(row.quantity), entry=number(row.entry_price);
      if(!quote||!Number.isFinite(at)||age< -5000||age>tickerFreshMs||existing!==null&&at<=existing||
         number(mark)===null||number(mark)<=0||qty===null||qty<=0||entry===null||entry<=0||!['LONG','SHORT'].includes(row.side))continue;
      const price=number(mark), sign=row.side==='LONG'?1:-1;
      const gross=(price-entry)*qty*sign, observed=new Date(at).toISOString(), expiry=new Date(at+tickerFreshMs).toISOString();
      row.current_mark=mark;row.unrealized_pnl=String(gross);row.mark_observed_at=observed;
      row.mark_expires_at=expiry;row.valuation_as_of=observed;row.availability='AVAILABLE';
      const f=row.financials||{}, fee=number(f.entry_fee_usdt), rate=number(f.exit_fee_rate);
      f.position_notional_usdt=String(price*qty);
      f.valuation_as_of=observed;
      if(fee!==null&&fee>=0&&rate!==null&&rate>=0&&rate<1&&f.estimated_net_pnl_basis==='RECORDED_ENTRY_FEE_AND_CURRENT_EXIT_FEE'){
        const net=gross-fee-price*qty*rate;
        f.estimated_net_pnl_usdt=String(net);f.estimated_net_pnl_as_of=observed;
        f.estimated_net_pnl_availability='AVAILABLE';
        const margin=number(f.margin_used_usdt);
        if(margin>0)f.estimated_net_return_pct=String(100*net/margin);
      }else{f.estimated_net_pnl_usdt=null;f.estimated_net_pnl_availability='UNAVAILABLE';f.estimated_net_return_pct=null;}
      row.financials=f;changed=true;
    }
    if(changed){signature='';renderView(latestData,false,latestDiagnostics);}
  }
  function receiveTicker(event){
    try{
      const message=JSON.parse(event.data), match=/^tickers\.([A-Z0-9]{1,30}USDT)$/.exec(message?.topic||'');
      const ts=message?.ts, row=Array.isArray(message?.data)?message.data[0]:message?.data;
      if(!match||!tickerSymbols.has(match[1])||!row||row.symbol!==match[1]||
         !Number.isSafeInteger(ts)||ts<=0||!['snapshot','delta'].includes(message.type))return;
      const mark=number(row.markPrice), prior=tickerQuotes.get(match[1]);
      if(mark===null||mark<=0||prior&&ts<=prior.at)return;
      tickerQuotes.set(match[1],{mark:String(mark),at:ts});
    }catch{/* Ignore malformed or unrelated public ticker messages. */}
  }
  function stopTickerSocket(){
    clearInterval(tickerPingTimer);tickerPingTimer=null;clearInterval(tickerApplyTimer);tickerApplyTimer=null;
    clearTimeout(tickerReconnectTimer);tickerReconnectTimer=null;
    if(tickerSocket){const socket=tickerSocket;tickerSocket=null;socket.onclose=null;try{socket.close();}catch{/* The public feed is optional. */}}
  }
  function startTickerSocket(){
    if(document.hidden||!tickerSymbols.size||tickerSocket||typeof WebSocket!=='function')return;
    try{
      const socket=new WebSocket(bybitTickerUrl);tickerSocket=socket;
      socket.onopen=()=>{
        if(socket!==tickerSocket)return;
        socket.send(JSON.stringify({op:'subscribe',args:[...tickerSymbols].sort().map(symbol=>'tickers.'+symbol)}));
        tickerPingTimer=setInterval(()=>{if(socket===tickerSocket&&socket.readyState===WebSocket.OPEN)socket.send(JSON.stringify({op:'ping'}));},20000);
        tickerApplyTimer=setInterval(applyTickerQuotes,5000);applyTickerQuotes();
      };
      socket.onmessage=receiveTicker;
      socket.onerror=()=>{};
      socket.onclose=()=>{
        if(socket!==tickerSocket)return;
        stopTickerSocket();
        if(!document.hidden&&tickerSymbols.size)tickerReconnectTimer=setTimeout(startTickerSocket,5000);
      };
    }catch{tickerSocket=null;}
  }
  function syncTickerSymbols(items){
    const next=new Set((items||[]).filter(row=>row?.position_type==='BYBIT_LIVE'&&
      /^[A-Z0-9]{1,30}USDT$/.test(row.symbol||'')).map(row=>row.symbol));
    for(const symbol of tickerQuotes.keys())if(!next.has(symbol))tickerQuotes.delete(symbol);
    if(next.size!==tickerSymbols.size||[...next].some(symbol=>!tickerSymbols.has(symbol))){
      tickerSymbols=next;stopTickerSocket();startTickerSocket();
    }else if(!tickerSocket)startTickerSocket();
  }
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)stopTickerSocket();else startTickerSocket();
  });
  async function requestCharts(items){
    if(document.hidden || chartPending || items.length>6)return;
    const keys=items.filter(p=>p.exchange==='bybit').map(positionKey).sort();
    const key=keys.join(',');
    if(!key)return;
    const now=sourceNow(),started=performance.now();
    if((key===chartKey && now<chartDueAt) || (lastChartAttempt!==null && started-lastChartAttempt<chartRetryInterval))return;
    chartPending=true;chartKey=key;
    const activeKeys=new Set(keys);
    for(const savedKey of chartRows.keys())if(!activeKeys.has(savedKey))chartRows.delete(savedKey);
    chartStats.actual_interval_ms=lastChartAttempt===null?null:Math.round(started-lastChartAttempt);
    chartStats.last_attempted_refresh=new Date().toISOString();
    lastChartAttempt=started;
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),20000);
    try{
      const response=await fetch('https://v4.rrr.trading/v4/live/charts',{signal:controller.signal,credentials:'omit',cache:'no-store',headers:{Accept:'application/json'}});
      if(!response.ok)throw Error('chart_request_failed');
      const value=await response.json();
      if(value?.version!=='live-position-charts-v1'||value.mode!=='bybit_live'||!Array.isArray(value.items))throw Error('invalid_chart_response');
      const received=new Set();
      const completedAt=Math.floor(now/candleInterval)*candleInterval;
      for(const row of value.items){
        if(!row || !['AVAILABLE','STALE'].includes(row.health) || row.interval_seconds!==900 || !Array.isArray(row.points) || stamp(row.source_at)===null || stamp(row.expires_at)===null)continue;
        const rowKey=positionKey(row);
        if(!activeKeys.has(rowKey))continue;
        const saved=chartRows.get(rowKey);
        if(!saved || (stamp(row.source_at)>=stamp(saved.source_at)
            && (stamp(row.points.at(-1)?.at)??0)>=(stamp(saved.points.at(-1)?.at)??0)))chartRows.set(rowKey,row);
        const entered=stamp(items.find(p=>positionKey(p)===rowKey)?.entered_at);
        const latestClose=stamp(row.points.at(-1)?.at);
        if(row.health==='AVAILABLE'&&!expired(row.expires_at)&&entered!==null
            &&(entered>completedAt || (latestClose!==null && latestClose>=completedAt)))received.add(rowKey);
      }
      if(received.size!==activeKeys.size)throw Error('chart_history_incomplete');
      chartStats.last_successful_refresh=new Date().toISOString();
      chartStats.consecutive_failures=0;
      const nextClose=(Math.floor(now/candleInterval)+1)*candleInterval;
      const expires=Math.min(...[...activeKeys].map(rowKey=>stamp(chartRows.get(rowKey).expires_at)));
      chartDueAt=Math.min(nextClose+5000,expires);
    }catch{
      chartStats.consecutive_failures++;
      chartDueAt=sourceNow()+chartRetryInterval;
    }finally{
      chartStats.request_duration_ms=Math.round(performance.now()-started);
      clearTimeout(timeout);chartPending=false;signature='';renderView(latestData,false,latestDiagnostics);
    }
  }
  function miniChart(p,{fresh,mark},activeStop,lastVerifiedStop){
    const chartStop=activeStop??lastVerifiedStop;
    const block=el('div',undefined,'home-mini-chart'),plot=el('div',undefined,'home-mini-plot');
    const row=chartRows.get(positionKey(p));
    const entered=stamp(p.entered_at), observed=stamp(p.mark_observed_at);
    const markValid=mark!==null;
    const markFresh=markValid&&fresh;
    const interval=number(row?.interval_seconds)*1000;
    const points=(Array.isArray(row?.points)?row.points:[]).filter(v=>stamp(v.at)!==null&&stamp(v.at)<=sourceNow()&&number(v.price)>0).map(v=>({t:stamp(v.at),v:number(v.price)})).sort((a,b)=>a.t-b.t);
    const legend=el('dl',undefined,'home-chart-legend');
    for(const [kind,label,value] of [['entry','Entry',p.entry_price],['current',markValid&&!markFresh?'Mark · STALE':'Current',mark],['stop',lastVerifiedStop>0&&activeStop===null?'Last verified stop':'Stop',chartStop]]){const item=el('div',undefined,'home-chart-label '+kind);item.dataset.kind=kind;item.append(el('dt',label),el('dd',number(value)>0?price(value):'—'));legend.append(item);}
    if(points.length<2 || interval!==900000){plot.append(el('span',chartPending?'Loading price history…':'Price history unavailable','home-chart-empty'));}
    else {
      legend.classList.add('is-positioned');
      const entry=number(p.entry_price),stop=number(chartStop),values=points.map(v=>v.v).concat([entry,stop,markValid?mark:null].filter(v=>v!==null&&v>0));
      let low=Math.min(...values),high=Math.max(...values);const pad=Math.max((high-low)*.1,high*.0001);low-=pad;high+=pad;
      const start=points[0].t,end=Math.max(points.at(-1).t,observed||0,start+1);
      const x=t=>((t-start)/(end-start)*300).toFixed(2),y=v=>(72-(v-low)/(high-low)*68).toFixed(2);
      const labels=[['entry',entry],['current',markValid?mark:null],['stop',stop]].filter(([,value])=>value!==null&&value>0).map(([kind,value])=>({kind,target:Number(y(value))})).sort((a,b)=>a.target-b.target);
      let previous=-Infinity;for(const label of labels){label.position=Math.max(label.target,previous+14);previous=label.position;}
      if(labels.length&&labels.at(-1).position>73){const shift=labels.at(-1).position-73;for(const label of labels)label.position-=shift;}
      for(const label of labels){const item=legend.querySelector('[data-kind="'+label.kind+'"]');if(item){item.style.top=label.position+'px';item.dataset.anchorY=label.target.toFixed(2);item.dataset.labelY=label.position.toFixed(2);}}
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 300 78');svg.setAttribute('preserveAspectRatio','none');svg.setAttribute('role','img');svg.setAttribute('aria-label',p.symbol+' saved 15-minute closing prices; gaps are not interpolated');
      const shape=(tag,attrs)=>{const n=document.createElementNS(svg.namespaceURI,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);svg.append(n);return n;};
      const gradientId='home-position-price-gradient-'+(++chartGradientSequence);
      const defs=shape('defs',{}),gradient=document.createElementNS(svg.namespaceURI,'linearGradient');
      gradient.setAttribute('id',gradientId);gradient.setAttribute('x1','0');gradient.setAttribute('y1','0');gradient.setAttribute('x2','0');gradient.setAttribute('y2','1');
      for(const [offset,opacity] of [['0','0.4'],['0.5','0.15'],['1','0']]){const stopNode=document.createElementNS(svg.namespaceURI,'stop');stopNode.setAttribute('offset',offset);stopNode.setAttribute('stop-color','#22D3EE');stopNode.setAttribute('stop-opacity',opacity);gradient.append(stopNode);}
      defs.append(gradient);
      const segments=[];let last=null;
      for(const point of points){if(last===null||point.t-last>interval*1.5)segments.push([]);segments.at(-1).push(point);last=point.t;}
      if(markFresh&&observed>=last&&observed-last<=interval*1.5&&row.health==='AVAILABLE'&&!expired(row.expires_at))
        segments.at(-1).push({t:observed,v:mark});
      for(const segment of segments){if(segment.length<2)continue;const first=segment[0],endPoint=segment.at(-1);
        const d=segment.map((point,index)=>(index?' L':'M')+x(point.t)+' '+y(point.v)).join('');
        shape('path',{d:d+' L'+x(endPoint.t)+' 78 L'+x(first.t)+' 78 Z',class:'chart-price-area',fill:'url(#'+gradientId+')'});
      }
      for(const [value,kind] of [[entry,'entry'],[stop,'stop'],[markValid?mark:null,'current']])if(value!==null&&value>0)shape('line',{x1:0,x2:300,y1:y(value),y2:y(value),class:'chart-reference '+kind,'data-price':value});
      const d=segments.map(segment=>segment.map((point,index)=>(index?' L':' M')+x(point.t)+' '+y(point.v)).join('')).join('');
      shape('path',{d,class:'chart-price'});
      if(markValid)shape('circle',{cx:x(observed),cy:y(mark),r:3.5,class:'chart-current','data-price':mark});
      plot.append(svg);
    }
    block.append(plot,legend);
    const historyNote=row?'15m closes · '+(row.partial?'Partial history · ':'')+(expired(row.expires_at)||row.health!=='AVAILABLE'?'STALE · ':'')+'Source: '+date(row.source_at):'Historical prices are unavailable; no path inferred.';
    const currentNote=markFresh?'Current price · '+date(p.mark_observed_at,'medium'):markValid?'Last mark · STALE · '+date(p.mark_observed_at,'medium'):'Current price unavailable';
    const refreshNote=chartStats.consecutive_failures?' · Latest history refresh incomplete':'';
    const note=el('small',historyNote+' · '+currentNote+refreshNote,'home-chart-note');
    const wrap=el('div',undefined,'home-chart-section');wrap.append(block,note);return wrap;
  }
  function animateFromSlot(node, previousSlot, entering) {
    const next=node.getBoundingClientRect();
    const x=previousSlot.left-next.left, y=previousSlot.top-next.top;
    if(!entering&&Math.abs(x)<1&&Math.abs(y)<1)return;
    node.animate(
      [{transform:`translate(${x}px,${y}px)`,opacity:entering ? 0.35 : 0.85},{transform:'none',opacity:1}],
      {duration:260,easing:'ease-out'}
    );
  }
  function render(data,loading=false,diagnostics={}) {
    latestData=data;
    const source=latestRetainedPositions??data?.open_positions, wallet=data?.wallet;
    if(!external)window.dispatchEvent(new CustomEvent('rrr-v4-home-position-snapshot',{detail:{data,diagnostics,retainedPositions:latestRetainedPositions}}));
    const inventory=Array.isArray(source?.items)?source.items:null;
    const live=data?.version==='live-read-api-v1'&&data.mode==='bybit_live';
    const invalid=!(live||data?.version==='paper-read-api-v1'&&data.mode==='paper') ||
      (source?.mode && source.mode!==data.mode) || (wallet?.mode && wallet.mode!==data.mode) ||
      inventory?.some(p=>!p || typeof p!=='object' || Array.isArray(p) || (p.mode && p.mode!==data.mode));
    const classified=catalogueUsable() && window.MarketContext
      ? inventory?.map(position=>({position,asset:catalogue.assets.find(asset=>matchingAsset(position,asset))})) : null;
    const items=inventory?.length===0?[]:classified?.filter(({asset})=>asset && window.MarketContext.matches(asset,marketId,section)).map(({position})=>position)??null;
    syncTickerSymbols(live&&!latestRetainedPositions&&diagnostics.display!=='RETAINED'&&
      source?.verified_inventory===true&&source.inventory_availability==='AVAILABLE'&&inventoryCurrent(source)?items:[]);
    applyTickerQuotes();
    const unknown=classified?.filter(({asset})=>!asset).length??0;
    const valuations=invalid?[]:items?.map(financial)||[];
    if(!invalid && items?.length && !latestRetainedPositions)requestCharts(items);
    const key=JSON.stringify([data?.version,data?.mode,data?.entry_capacity_available,data?.position_limit,source,wallet?.as_of,wallet?.availability,
      items?.map(positionKey),unknown,Boolean(catalogueCurrent()),loading,diagnostics.display,diagnostics.state,valuations.map(f=>f.fresh),expired(wallet?.valuation_expires_at),expired(source?.expires_at),
      [...chartRows.values()].map(row=>expired(row.expires_at)),Math.floor(sourceNow()/60000)]);
    if(signature===key||entryNoticeTimer!==null)return;
    const unverifiedZero=live&&inventory?.length===0&&source?.verified_inventory!==true;
    const state=invalid || !items || availability(source)==='UNAVAILABLE' || unverifiedZero?'UNAVAILABLE':
      latestRetainedPositions||diagnostics.display==='RETAINED'||(live&&expired(source.expires_at))?'STALE':
      source.inventory_availability==='PARTIAL'||(live&&source.verified_inventory!==true)?'PARTIAL':
      live&&source.inventory_availability==='AVAILABLE'&&!inventoryCurrent(source)?'STALE':source.inventory_availability==='AVAILABLE'?'AVAILABLE':availability(source);
    positionNotice=state==='UNAVAILABLE'?(inventory?.length&&!catalogueUsable()?'Position classification unavailable.':'Position inventory unavailable.'):
      state==='STALE'?'Position inventory is stale. Showing last verified positions.':
      state==='PARTIAL'?'Position inventory is partial.':unknown?unknown+' position(s) could not be classified.':
      inventory?.length&&!catalogueCurrent()?'Instrument classification is stale.':'';
    const badgeState=state==='AVAILABLE'&&(valuations.some(f=>!f.fresh)||expired(wallet?.valuation_expires_at)||availability(wallet)==='STALE')?'STALE VALUATION':state;
    const stateNode=$('home-positions-state');
    const list=$('home-position-list'), terminal=$('home-research-terminal'), notice=$('home-terminal-executed');
    const availableInventory=live&&!loading&&!invalid&&items&&source.verified_inventory===true&&
      state==='AVAILABLE'&&diagnostics.display!=='RETAINED';
    const observed=availableInventory?stamp(source.as_of):null;
    if(observed!==null&&observed<=sourceNow()&&(!verifiedInventory||observed>verifiedInventory.at)){
      const previous=verifiedInventory;
      verifiedInventory={at:observed,keys:new Set(items.map(positionKey))};
      if(previous&&terminal&&!terminal.hidden&&notice){
        const entries=items.filter(position=>{
          const entered=stamp(position.entered_at);
          return position.position_type==='BYBIT_LIVE'&&['SOL','MANUAL'].includes(position.entry_authority)&&
            entered!==null&&previous.at<entered&&entered<=observed&&!previous.keys.has(positionKey(position));
        });
        if(entries.length){
          newEntryKeys=new Set(entries.map(positionKey));
          notice.hidden=false;
          entryNoticeTimer=setTimeout(()=>{
            notice.hidden=true;
            entryNoticeTimer=null;
            signature='';
            renderView(latestData,false,latestDiagnostics);
          },1400);
          return;
        }
      }
    }
    signature=key;
    stateNode.textContent=loading?'LOADING':badgeState;
    const countNode=$('home-market-position-count');
    if(countNode)countNode.textContent=state==='UNAVAILABLE'||!items?'Open '+marketLabel+' Positions: Unavailable':
      'Open '+marketLabel+' Positions: '+(state==='PARTIAL'&&!items.length?'Unavailable':items.length)+(state==='STALE'?' · Last seen':state==='PARTIAL'?' · Partial':'')+(unknown?' · '+unknown+' unclassified':'')+
        (inventory?.length&&!catalogueCurrent()?' · Classification stale':'');
    stateNode.dataset.state=loading?'LOADING':badgeState==='STALE VALUATION'?'STALE':badgeState;
    const animate=layoutEstablished&&terminal&&!terminal.hidden&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const previousSlot=animate?terminal.getBoundingClientRect():null;
    const expanded=new Set([...list.querySelectorAll('.home-position:has(details[open])')].map(n=>n.dataset.positionKey));
    const showTerminal=!external&&(live||data==null);
    if(live&&items)layoutEstablished=true;
    list.dataset.layout=showTerminal&&items?.length?'with-research':'positions';
    if(terminal) {
      if(terminal.hidden===showTerminal)terminal.hidden=!showTerminal;
      terminal.classList.toggle('home-grid-centred',showTerminal&&(items?.length??0)%2===0);
    }
    // Keep the terminal mounted when financial snapshots refresh the position cards.
    for(const child of [...list.children])if(child!==terminal)child.remove();
    const cards=document.createDocumentFragment();
    const newCards=[];
    function placeCards(){
      if(!showTerminal&&items?.length%2===1&&cards.lastElementChild?.classList.contains('home-position')){
        cards.lastElementChild.classList.add('home-grid-centred');
      }
      list.insertBefore(cards,terminal);
      if(previousSlot){
        for(const node of newCards)animateFromSlot(node,previousSlot,true);
        if(showTerminal)animateFromSlot(terminal,previousSlot,false);
      }
      newEntryKeys.clear();
    }
    if(state==='UNAVAILABLE' || !items.length){
      const empty=loading?'Loading positions…':!catalogueUsable()&&inventory?.length?marketLabel+' position classification unavailable.':
        state==='UNAVAILABLE'?'Positions Unavailable':state==='STALE'?'STALE · No classified '+marketLabel+' positions in the last snapshot. Current positions unknown.':
        state==='PARTIAL'?'PARTIAL · Current '+marketLabel+' positions unknown.':
        unknown?'No classified '+marketLabel+' positions found. Some instruments could not be classified.':'No Open '+marketLabel+' Positions';
      cards.append(el('p',empty,'home-position-empty'));placeCards();return;
    }
    const byKey=new Map(items.map((p,i)=>[positionKey(p),{p,f:valuations[i]}]));
    const compare=(a,b)=>{
      const value=({p,f})=>sortBy==='size'?f.size:sortBy==='newest'||sortBy==='oldest'?stamp(p.entered_at):f.pnl;
      const va=value(a),vb=value(b),ascending=sortBy==='loss'||sortBy==='oldest';
      if(va===null||vb===null){if(va!==vb)return va===null?1:-1;}
      else if(va!==vb)return ascending?va-vb:vb-va;
      const aKey=positionKey(a.p),bKey=positionKey(b.p);
      return aKey<bKey?-1:aKey>bKey?1:0;
    };
    if(positionOrder===null||sortRequested){
      positionOrder=[...byKey.values()].sort(compare).map(({p})=>positionKey(p));
      sortRequested=false;
    }else{
      positionOrder=positionOrder.filter(key=>byKey.has(key));
      const ordered=new Set(positionOrder);
      for(const key of byKey.keys())if(!ordered.has(key)){positionOrder.push(key);ordered.add(key);}
    }
    const sorted=positionOrder.map(key=>byKey.get(key)).filter(Boolean);
    for(const {p,f} of sorted){
      const {fresh}=f;
      const card=el('article',undefined,'home-position');card.dataset.positionKey=p.id||p.symbol;
      if(newEntryKeys.has(positionKey(p)))newCards.push(card);
      const head=el('div',undefined,'home-position-identity');
      const symbol=text(p.symbol), base=/^[A-Z0-9]{1,40}$/.test(symbol)?symbol.replace(/USDT$/,''):null;
      card.setAttribute('role','group');
      const logo=el('span',undefined,'home-position-logo');
      const catalogueAsset=catalogue?.assets.find(a=>matchingAsset(p,a));
      const logoSlug=window.AssetDisplayName?.logoSlug?.({exchange:p.exchange,instrument_type:p.instrument_type,instrument_id:symbol,asset_class:catalogueAsset?.asset_class})
        ||(catalogueAsset?.asset_class&&catalogueAsset.asset_class!=='CRYPTO'?false:null);
      if(base && window.AssetLogo){const asset=window.AssetLogo.create(base,'home-position-image','home-position-monogram',36,logoSlug);logo.append(asset.image,asset.fallback);}
      else logo.append(el('span','?','home-position-monogram'));
      const identity=el('div',undefined,'home-position-name');
      const exchange=p.identity?.exchange||p.exchange||(live?'bybit':null);
      const assetName=window.AssetDisplayName?.resolve({exchange,instrument_type:p.identity?.instrument_type||'linear_perpetual',instrument_id:symbol,base_asset:base,
        asset_class:catalogueAsset?.asset_class||p.identity?.asset_class,name:p.asset_name||p.identity?.name||p.identity?.asset_name||catalogueAsset?.name})||base||symbol;
      const heading=el('h3',assetName.toUpperCase());heading.dataset.assetAnalysisSymbol=symbol;
      const typeLabels={BYBIT_LIVE:'BYBIT LIVE',STANDALONE_PAPER:'STANDALONE PAPER',PAIRED_PAPER:'PAIRED PAPER · BYBIT LINK',MANUAL_BYBIT_MIRROR:'BYBIT LIVE · PAPER MIRROR'};
      identity.append(heading);
      if(p.position_type==='BYBIT_LIVE'){
        const instrument=el('small',undefined,'home-position-instrument');instrument.textContent=p.symbol+' · ';
        const liveLabel=el('small','BYBIT LIVE','home-position-type');
        const labelRow=el('div',undefined,'home-position-label-row');labelRow.append(instrument,liveLabel);identity.append(labelRow);
      }else identity.append(el('small',typeLabels[p.position_type]||'POSITION SOURCE UNKNOWN','home-position-type'));
      if(p.position_type==='BYBIT_LIVE'&&p.sol_review?.decision)identity.append(el('small',p.entry_authority==='MANUAL'?'Manual entry':p.entry_authority==='SOL'?'AI entry':'Entry source unavailable','home-position-instrument'));
      const side=el('span',['LONG','SHORT'].includes(p.side)?p.side:'UNKNOWN','home-position-side');side.dataset.side=side.textContent;
      const timing=el('div',undefined,'home-position-timing');
      const elapsed=el('strong',age(p.entered_at));elapsed.title='Entered: '+date(p.entered_at);
      timing.append(elapsed,el('small','since entry'));
      head.append(logo,identity,side,timing);
      const details=el('div',undefined,'home-position-financial');
      const profit=el('div',undefined,'home-position-profit');
      const pnl=el('strong');
      if(f.pnl!==null){const formatted=signedMoney(f.pnl),amount=formatted.replace(/ USDT$/,'');pnl.append(el('span',amount,'home-position-pnl-value'),el('span','USDT','home-position-pnl-currency'));}
      else pnl.textContent='—';
      const stale=f.mark!==null&&!fresh?' · STALE':'';
      profit.append(el('span',(f.isNet||live&&f.pnl===null?'Net Unrealised P/L (est.)':'Gross Unrealised P/L')+stale),pnl,el('small',f.pct!==null?percent(f.pct)+(f.isNet?' return (est. net)':' gross return'):'—','home-position-pnl-percent'));tone(profit,f.pnl);
      const fields=el('dl',undefined,'home-position-allocation');
      for(const [label,value] of [['Position Size',money(f.size)+stale],['Quantity',f.qty>0?price(f.qty):'Unavailable'],['Margin Used',money(f.margin)],['Leverage',number(p.leverage)>0?price(p.leverage)+'×':'Unavailable']]){const item=el('div');item.append(el('dt',label),el('dd',value));fields.append(item);}
      details.append(profit,fields);
      const updated=el('p',f.mark===null?'Mark unavailable':(fresh?'Mark observed: ':'STALE · Last mark observed: ')+date(p.mark_observed_at,'medium'),'home-position-observed');
      const protection=p.protection || {};
      const knownStatus=['PROTECTED','ORIGINAL STOP'].includes(protection.status)?protection.status:'UNKNOWN';
      const summary=el('div',undefined,'home-position-protection');
      const active=number(protection.active_stop), mark=fresh?number(p.current_mark):null;
      const lastStop=live&&(!fresh||state==='STALE')?number(protection.last_verified_stop):null;
      const validStop=(!live||fresh)&&['PROTECTED','ORIGINAL STOP'].includes(knownStatus)&&active>0&&['LONG','SHORT'].includes(p.side)&&number(p.quantity)>0&&number(p.entry_price)>0;
      const stopNet=validStop?number(p.financials?.estimated_net_stop_pnl_usdt):null;
      const statusName=validStop?(stopNet>0?'PROFIT LOCKED':'STOP ACTIVE'):
        p.position_type==='BYBIT_LIVE'?'STOP UNVERIFIED':'UNPROTECTED';
      const status=el('span',statusName,'home-protection-status');status.dataset.status=statusName;
      const review=p.sol_review;
      const successfulDecision=value=>['HOLD','PROTECT','REDUCE','EXIT'].includes(value)?value:null;
      // sol_review is the full, position-ID-scoped API projection. Older or
      // partial snapshots can omit its success fields while protection still
      // carries the validated receipt for this same position.
      const reviewDecision=successfulDecision(review?.decision);
      const receiptDecision=successfulDecision(protection.latest_decision);
      const reviewAt=stamp(review?.reviewed_at)!==null?review.reviewed_at:
        stamp(review?.evaluated_at)!==null?review.evaluated_at:null;
      const receiptAt=stamp(protection.last_successful_review_at)!==null?protection.last_successful_review_at:null;
      const bybitOwned=review?.source==='BYBIT_LIVE'||review?.latest_attempt?.review_owner==='BYBIT_LIVE';
      const useReceipt=!live&&!bybitOwned&&(reviewDecision===null||reviewAt===null)&&receiptDecision!==null&&receiptAt!==null&&
        (reviewDecision===null||reviewDecision===receiptDecision);
      const decision=reviewDecision??(useReceipt?receiptDecision:null);
      const reviewedAt=reviewAt??(useReceipt?receiptAt:null);
      const executionResult=review?.execution??(useReceipt?protection.review_result:null);
      const outcome={STOP_ADJUSTED:'applied',RECOMMENDATION_ONLY:'recommendation only',BLOCKED:'proposal rejected',
        NOT_REQUESTED:'no adjustment requested',EXECUTED:'executed',SUPERSEDED_BY_PROTECTION:'superseded by protection'}[executionResult] || 'execution not recorded';
      const stop=value=>number(value)===null?'UNKNOWN':price(value);
      const reviewedMs=stamp(reviewedAt),enteredMs=stamp(p.entered_at);
      const recordedReview=decision!==null&&reviewedMs!==null&&reviewedMs<=sourceNow()&&
        (enteredMs!==null?reviewedMs>=enteredMs:live&&review?.source==='BYBIT_LIVE');
      const freshness=review?.retained||review?.freshness==='STALE'||expired(review?.fresh_until)||diagnostics.display==='RETAINED'
        ?'STALE':review?.freshness==='CURRENT'?'CURRENT':'RECORDED';
      const attempt=review?.latest_attempt?.status;
      const failedAttempt=['FAILED','BLOCKED','UNAVAILABLE'].includes(attempt);
      const missing=failedAttempt?'REVIEW FAILED':'AWAITING REVIEW';
      const bybitDecision=decision==='EXIT'?'EXIT ADVISED':
        decision==='PROTECT'&&executionResult==='STOP_ADJUSTED'?'STOP UPDATED':decision;
      const label=bybitOwned?(recordedReview?
        bybitDecision+(freshness!=='CURRENT'?' · LAST REVIEW':''):failedAttempt?'REVIEW FAILED':'BYBIT REVIEW PENDING'):
        failedAttempt?'REVIEW FAILED':recordedReview&&freshness==='STALE'?'LAST REVIEW · '+decision:
        recordedReview?decision:attempt?missing:'NOT REVIEWED';
      const ai=el('span',p.position_type==='BYBIT_LIVE'&&!recordedReview?
        p.entry_authority==='SOL'?'AI-INITIATED TRADE':p.entry_authority==='MANUAL'?'MANUAL BYBIT ENTRY':'ENTRY SOURCE UNAVAILABLE':
        'AI: '+label,'home-ai-decision');
      ai.title=recordedReview?'Last successful AI review: '+date(reviewedAt,'medium')+' · '+age(reviewedAt)+' ago · '+outcome:
        bybitOwned?(failedAttempt?'Latest Bybit AI review failed':'Waiting for a completed Bybit AI review'):
        attempt?'Latest review attempt: '+attempt.toLowerCase():'No completed AI review recorded';
      summary.append(status,ai);
      const reviewNote=el('p',(recordedReview?(freshness==='STALE'?'Last AI review · ':'AI '+freshness.toLowerCase()+' decision · '):'No completed AI review recorded. ')+
        (attempt&&attempt!=='COMPLETED'?'Latest attempt: '+attempt.toLowerCase()+' · ':'')+
        (executionResult==='BLOCKED'?'Execution blocked · decision retained':outcome),'home-position-review-outcome');
      const distance=validStop&&mark>0?(p.side==='LONG'?mark-active:active-mark)/mark*100:null;
      const stopLine=el('p','Stop: '+(validStop?price(active):lastStop>0?price(lastStop)+' (last verified)':'Unavailable')+' | Distance: '+(distance===null?'Unavailable':distance.toFixed(2)+'%')+' | Est. net P/L if stopped: '+signedMoney(stopNet),'home-position-stopline');
      const extra=el('details',undefined,'home-protection-details');extra.open=expanded.has(p.id||p.symbol);extra.append(el('summary','Protection details'));
      const values=el('dl',undefined,'home-protection-fields');
      const field=(label,value)=>{const block=el('div');block.append(el('dt',label),el('dd',value));values.append(block);};
      field('Estimated Stop P/L',number(protection.estimated_stop_pnl_usdt)===null?'—':signedMoney(protection.estimated_stop_pnl_usdt));
      field('Original Stop',stop(protection.original_stop));
      const reviewed=el('p','Last reviewed: '+(recordedReview?date(reviewedAt)+' · '+age(reviewedAt)+' ago':'—'),'home-position-reviewed');
      extra.append(reviewNote,stopLine,values,el('p','Detailed stop estimate above is gross, before fees and slippage. The net estimate uses recorded fees and assumes execution at the stop; slippage can cause losses.','home-protection-note'),reviewed);
      // Estimates are supplied by the read-only projection; the account ledger is unchanged.
      card.append(head,details,miniChart(p,f,validStop?active:null,lastStop),summary,extra,updated);cards.append(card);
    }
    placeCards();
  }
  function renderView(data,loading=false,diagnostics={},retainedPositions=latestRetainedPositions) {
    latestRetainedPositions=retainedPositions;
    if(diagnostics!==latestDiagnostics)diagnosticReceived=performance.now();
    latestDiagnostics=diagnostics;
    render(data,loading,diagnostics);
    const retained=diagnostics.display==='RETAINED'||Boolean(latestRetainedPositions);
    root.dataset.display=retained?'RETAINED':diagnostics.display||'UNAVAILABLE';
    root.dataset.refreshState=diagnostics.state||'LOADING';
    const note=$('home-position-time');
    if(note){note.hidden=loading||!positionNotice;note.textContent=loading?'':positionNotice;}
  }
  window.addEventListener('rrr-asset-display-names-updated',()=>{
    if(latestData){signature='';renderView(latestData,false,latestDiagnostics);}
  });
  window.HomeDemoPositions=Object.freeze({render:renderView,setCatalogue(value){
    if(!external || !validCatalogue(value))return;
    if(catalogue && stamp(value.observed_at)<stamp(catalogue.observed_at))return;
    catalogue=value;catalogueReceived=performance.now();signature='';
  }});
  if(!external){refreshCatalogue();
    setInterval(refreshCatalogue,60000);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshCatalogue();});
  }
})();
