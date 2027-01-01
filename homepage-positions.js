'use strict';
// Reuse the V4 snapshot and read chart history near each completed candle.
(() => {
  const root=document.getElementById('home-demo-positions');
  if(!root)return;
  const $=id=>document.getElementById(id);
  const writeText=(node,value)=>{if(node&&node.textContent!==value)node.textContent=value;};
  const writeData=(node,key,value)=>{if(node&&node.dataset[key]!==value)node.dataset[key]=value;};
  const writeHidden=(node,value)=>{if(node&&node.hidden!==value)node.hidden=value;};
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
  const tone=(node,value)=>{const n=number(value);writeData(node,'pnl',n===null?'unknown':n>0?'profit':n<0?'loss':'flat');};
  const signedMoney=value=>number(value)===null?'Unavailable':(number(value)>0?'+':'')+money(value);
  const age=value=>{
    const at=stamp(value);if(at===null || at>sourceNow())return 'Unavailable';
    const minutes=Math.floor((sourceNow()-at)/60000);
    return minutes<1?'Under 1m':minutes<60?minutes+'m':Math.floor(minutes/60)+'h '+minutes%60+'m';
  };
  const candleInterval=900000, chartRetryInterval=30000;
  const chartStats={poll_interval_ms:candleInterval, retry_interval_ms:chartRetryInterval,
    last_attempted_refresh:null,last_successful_refresh:null,actual_interval_ms:null,request_duration_ms:null,consecutive_failures:0};
  let latestData=null, latestDiagnostics={}, chartPending=false, sortBy='pnl';
  let latestRetainedPositions=null;
  let sortRequested=false;
  let verifiedInventory=null, entryNoticeTimer=null;
  let chartKey='', lastChartAttempt=null, chartDueAt=0;
  let chartGradientSequence=0;
  let catalogue=null, cataloguePending=false, catalogueReceived=0, diagnosticReceived=0, positionNotice='';
  const external=root.dataset.external==='true';
  // Standalone account views have no market selector or catalogue.
  const scoped=external||Boolean(root.dataset.market||window.MarketContext||$('home-research-terminal'));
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
        if(latestData)renderView(latestData,false,latestDiagnostics);
      }
    }catch{/* Keep the last validated classification until its grace period ends. */}
    finally{cataloguePending=false;}
  }
  const chartRows=new Map();
  let positions=new Map(); // Insertion order is the displayed order between explicit sorts.
  let emptyNode=null;
  const tickerQuotes=new Map(), tickerFreshMs=10000;
  let tickerSocket=null, tickerSymbols=new Set(), tickerPingTimer=null, tickerApplyTimer=null, tickerReconnectTimer=null;
  const bybitTickerUrl='wss://stream.bybit.com/v5/public/linear';
  const positionKey=p=>JSON.stringify([p.position_id??p.id??null,p.exchange||p.identity?.exchange||null,
    p.instrument_type||p.identity?.instrument_type||null,p.symbol,p.side,p.entered_at||null]);
  const chartKeyFor=p=>JSON.stringify([p.position_id??p.id,p.symbol]);
  window.v4PositionChartDiagnostics=()=>({...chartStats,next_refresh_at:chartDueAt?new Date(chartDueAt).toISOString():null,
    source_age_ms:[...chartRows.values()].map(row=>({symbol:row.symbol,age_ms:stamp(row.source_at)===null?null:sourceNow()-stamp(row.source_at)}))});
  const sorting=el('select',undefined,'home-position-sort');sorting.id='home-position-sort';sorting.setAttribute('aria-label','Sort open positions');
  for(const [value,label] of [['pnl','Unrealised P/L'],['size','Largest position size'],['loss','Largest unrealised loss'],['newest','Newest position'],['oldest','Oldest position']]){const option=el('option',label);option.value=value;sorting.append(option);}
  root.querySelector('.home-positions-heading').append(sorting);
  sorting.addEventListener('change',()=>{sortBy=sorting.value;sortRequested=true;renderView(latestData,false,latestDiagnostics);});
  const percent=value=>value===null?'Unavailable':(value>0?'+':'')+value.toFixed(2)+'%';
  const financial=p=>{
    const live=p.position_type==='BYBIT_LIVE';
    const observed=stamp(p.mark_observed_at), expires=stamp(p.mark_expires_at);
    const validTime=observed!==null&&observed<=sourceNow()&&expires!==null&&expires>observed;
    const current=validTime&&p.availability==='AVAILABLE'&&number(p.current_mark)>0&&(live||number(p.unrealized_pnl)!==null);
    const retained=validTime&&p.availability==='STALE'&&number(p.last_known_mark)>0&&(live||number(p.last_known_unrealized_pnl)!==null);
    const mark=current?number(p.current_mark):retained?number(p.last_known_mark):null;
    const inventory=latestRetainedPositions??latestData?.open_positions;
    const fresh=current&&availability(inventory)!=='UNAVAILABLE'&&!expired(p.mark_expires_at)&&!expired(inventory?.expires_at)
      &&(!live||inventoryCurrent(inventory))&&latestDiagnostics.display!=='RETAINED'&&!latestRetainedPositions;
    const f=p.financials||{}, net=current?number(f.estimated_net_pnl_usdt):
      retained&&live?number(f.last_known_estimated_net_pnl_usdt):null;
    const gross=current?number(p.unrealized_pnl):retained?number(p.last_known_unrealized_pnl):null;
    const margin=number(f.margin_used_usdt), qty=number(p.quantity);
    return {fresh,mark,qty,pnl:net??gross,isNet:net!==null,margin,
      size:mark===null?null:(current?number(f.position_notional_usdt):null)??(qty>0?qty*mark:null),
      pct:net!==null?number(f.estimated_net_return_pct):margin>0&&gross!==null?gross/margin*100:null};
  };
  // Keep a newer displayed valuation only for the same exposure. Inventory,
  // protection and stop estimates always come from the incoming snapshot.
  function displayedRow(row){
    const prior=positions.get(positionKey(row))?.p;
    if(!prior||prior===row||number(prior.quantity)!==number(row.quantity)||
       number(prior.entry_price)!==number(row.entry_price))return row;
    const at=stamp(prior.mark_observed_at),incoming=stamp(row.mark_observed_at);
    if(at===null||incoming!==null&&incoming>at)return row;
    if(incoming===at&&financial(row).mark!==null)return row;
    const old=financial(prior);
    if(old.mark===null)return row;
    const stale=row.availability!=='AVAILABLE'||prior.availability==='STALE';
    const f={...row.financials};
    for(const name of ['position_notional_usdt','valuation_as_of','estimated_net_pnl_usdt','estimated_net_pnl_as_of',
      'estimated_net_pnl_availability','estimated_net_return_pct','last_known_estimated_net_pnl_usdt','last_known_estimated_net_pnl_as_of'])
      f[name]=prior.financials?.[name];
    const result={...row,availability:prior.availability,current_mark:prior.current_mark,unrealized_pnl:prior.unrealized_pnl,
      mark_observed_at:prior.mark_observed_at,mark_expires_at:prior.mark_expires_at,valuation_as_of:prior.valuation_as_of,financials:f};
    if(stale){
      Object.assign(result,{availability:'STALE',current_mark:null,unrealized_pnl:null,last_known_mark:old.mark,
        last_known_unrealized_pnl:prior.unrealized_pnl??prior.last_known_unrealized_pnl});
      f.last_known_estimated_net_pnl_usdt=old.isNet?old.pnl:null;
      f.last_known_estimated_net_pnl_as_of=prior.mark_observed_at;
      f.estimated_net_pnl_usdt=null;f.estimated_net_pnl_availability='STALE';
    }
    return result;
  }
  function applyTickerQuotes(){
    const inventory=latestData?.open_positions;
    if(!latestData||latestData.mode!=='bybit_live'||inventory?.verified_inventory!==true||
       inventory.inventory_availability!=='AVAILABLE'||!inventoryCurrent(inventory)||
       latestDiagnostics.display==='RETAINED'||latestRetainedPositions)return;
    let changed=false;
    if(!Array.isArray(inventory.items))return;
    const items=inventory.items.slice();
    for(const [index,original] of items.entries()){
      const row={...original};
      const quote=tickerQuotes.get(row.symbol), at=quote?.at, mark=quote?.mark;
      const existing=stamp(row.mark_observed_at), age=sourceNow()-at;
      const qty=number(row.quantity), entry=number(row.entry_price);
      if(!quote||!Number.isFinite(at)||age<0||age>=tickerFreshMs||existing!==null&&at<=existing||
         number(mark)===null||number(mark)<=0||qty===null||qty<=0||entry===null||entry<=0||!['LONG','SHORT'].includes(row.side))continue;
      const price=number(mark), sign=row.side==='LONG'?1:-1;
      const gross=(price-entry)*qty*sign, observed=new Date(at).toISOString(), expiry=new Date(at+tickerFreshMs).toISOString();
      row.current_mark=mark;row.unrealized_pnl=String(gross);row.mark_observed_at=observed;
      row.mark_expires_at=expiry;row.valuation_as_of=observed;row.availability='AVAILABLE';
      const f={...row.financials}, fee=number(f.entry_fee_usdt), rate=number(f.exit_fee_rate);
      f.position_notional_usdt=String(price*qty);
      f.valuation_as_of=observed;
      if(fee!==null&&fee>=0&&rate!==null&&rate>=0&&rate<1&&f.estimated_net_pnl_basis==='RECORDED_ENTRY_FEE_AND_CURRENT_EXIT_FEE'){
        const net=gross-fee-price*qty*rate;
        f.estimated_net_pnl_usdt=String(net);f.estimated_net_pnl_as_of=observed;
        f.estimated_net_pnl_availability='AVAILABLE';
        const margin=number(f.margin_used_usdt);
        f.estimated_net_return_pct=margin>0?String(100*net/margin):null;
      }else{f.estimated_net_pnl_usdt=null;f.estimated_net_pnl_availability='UNAVAILABLE';f.estimated_net_return_pct=null;}
      f.last_known_estimated_net_pnl_usdt=null;f.last_known_estimated_net_pnl_as_of=null;
      row.financials=f;items[index]=row;changed=true;
    }
    if(changed)renderView({...latestData,open_positions:{...inventory,items}},false,latestDiagnostics);
  }
  function receiveTicker(event){
    try{
      const message=JSON.parse(event.data), match=/^tickers\.([A-Z0-9]{1,30}USDT)$/.exec(message?.topic||'');
      const ts=message?.ts, row=Array.isArray(message?.data)?message.data[0]:message?.data;
      if(!match||!tickerSymbols.has(match[1])||!row||row.symbol!==match[1]||
         !Number.isSafeInteger(ts)||ts<=0||!['snapshot','delta'].includes(message.type))return;
      const mark=number(row.markPrice), prior=tickerQuotes.get(match[1]);
      if(mark===null||mark<=0||ts>sourceNow()+5000||prior&&ts<=prior.at)return;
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
        tickerApplyTimer=setInterval(applyTickerQuotes,1000);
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
    const keys=items.filter(p=>p.exchange==='bybit').map(chartKeyFor).sort();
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
        const rowKey=chartKeyFor(row);
        if(!activeKeys.has(rowKey))continue;
        const saved=chartRows.get(rowKey);
        if(!saved || (row.points.length>=2&&stamp(row.source_at)>=stamp(saved.source_at)
            && (stamp(row.points.at(-1)?.at)??0)>=(stamp(saved.points.at(-1)?.at)??0)))chartRows.set(rowKey,row);
        const entered=stamp(items.find(p=>chartKeyFor(p)===rowKey)?.entered_at);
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
      clearTimeout(timeout);chartPending=false;renderView(latestData,false,latestDiagnostics);
    }
  }
  function createChart(){
    const wrap=el('div',undefined,'home-chart-section'),block=el('div',undefined,'home-mini-chart');
    const plot=el('div',undefined,'home-mini-plot'),legend=el('dl',undefined,'home-chart-legend');
    for(const kind of ['entry','current','stop']){
      const item=el('div',undefined,'home-chart-label '+kind);item.dataset.kind=kind;
      item.append(el('dt'),el('dd'));legend.append(item);
    }
    block.append(plot,legend);wrap.append(block,el('small',undefined,'home-chart-note'));
    return wrap;
  }
  const attr=(node,name,value)=>{if(node.getAttribute(name)!==String(value))node.setAttribute(name,value);};
  const svgElement=tag=>document.createElementNS('http://www.w3.org/2000/svg',tag);
  function updateChart(wrap,p,{fresh,mark},activeStop,lastVerifiedStop){
    const row=chartRows.get(chartKeyFor(p)),entry=number(p.entry_price),stop=activeStop??lastVerifiedStop;
    const plot=wrap.firstChild.firstChild,legend=plot.nextSibling;
    const levels=[['entry','Entry',entry],['current',mark!==null&&!fresh?'Mark · STALE':'Current',mark],
      ['stop',lastVerifiedStop>0&&activeStop===null?'Last verified stop':'Stop',stop]];
    for(const [i,[,label,value]] of levels.entries()){
      const item=legend.children[i];
      writeText(item.firstChild,label);writeText(item.lastChild,value>0?price(value):'\u2014');
    }
    let svg=plot.querySelector('svg');
    const interval=number(row?.interval_seconds)*1000;
    if(row&&(plot.historyRow!==row||plot.entry!==entry||plot.stop!==stop)){
      const points=row.points.filter(v=>stamp(v.at)!==null&&stamp(v.at)<=sourceNow()&&number(v.price)>0)
        .map(v=>({t:stamp(v.at),v:number(v.price)})).sort((a,b)=>a.t-b.t);
      if(points.length>=2&&interval===candleInterval){
        plot.historyRow=row;plot.entry=entry;plot.stop=stop;
        const values=points.map(v=>v.v).concat([entry,stop].filter(v=>v>0));
        let low=Math.min(...values),high=Math.max(...values);
        const pad=Math.max((high-low)*.1,high*.0001);low-=pad;high+=pad;
        const start=points[0].t,end=Math.max(points.at(-1).t,start+1);
        const x=t=>((t-start)/(end-start)*300).toFixed(2),y=v=>(72-(v-low)/(high-low)*68).toFixed(2);
        if(!svg){
          svg=svgElement('svg');attr(svg,'viewBox','0 0 300 78');attr(svg,'preserveAspectRatio','none');
          attr(svg,'role','img');attr(svg,'aria-label',p.symbol+' saved 15-minute closing prices; gaps are not interpolated');
          const defs=svgElement('defs'),gradient=svgElement('linearGradient');
          gradient.id='home-position-price-gradient-'+(++chartGradientSequence);
          for(const [key,value] of Object.entries({x1:0,y1:0,x2:0,y2:1}))attr(gradient,key,value);
          for(const [offset,opacity] of [['0','0.4'],['0.5','0.15'],['1','0']]){
            const node=svgElement('stop');attr(node,'offset',offset);attr(node,'stop-color','#22D3EE');attr(node,'stop-opacity',opacity);gradient.append(node);
          }
          defs.append(gradient);svg.append(defs);
          const path=svgElement('path');attr(path,'class','chart-price');svg.append(path);
          plot.replaceChildren(svg);legend.classList.add('is-positioned');
        }
        for(const [key,value] of Object.entries({low,high,start,end}))writeData(svg,key,String(value));
        const areas=[...svg.querySelectorAll('.chart-price-area')];
        let areaCount=0;
        const segments=[];let last=null;
        for(const point of points){if(last===null||point.t-last>interval*1.5)segments.push([]);segments.at(-1).push(point);last=point.t;}
        for(const segment of segments){if(segment.length<2)continue;const first=segment[0],endPoint=segment.at(-1);
          const d=segment.map((point,index)=>(index?' L':'M')+x(point.t)+' '+y(point.v)).join('');
          let area=areas[areaCount++];
          if(!area){
            area=svgElement('path');attr(area,'class','chart-price-area');
            attr(area,'fill','url(#'+svg.querySelector('linearGradient').id+')');
            svg.insertBefore(area,svg.querySelector('defs').nextSibling);
          }
          attr(area,'d',d+' L'+x(endPoint.t)+' 78 L'+x(first.t)+' 78 Z');
        }
        for(const area of areas.slice(areaCount))area.remove();
        const d=segments.map(segment=>segment.map((point,index)=>(index?' L':' M')+x(point.t)+' '+y(point.v)).join('')).join('');
        attr(svg.querySelector('.chart-price'),'d',d);
      }
    }
    if(!svg){
      if(!plot.firstChild)plot.append(el('span',undefined,'home-chart-empty'));
      writeText(plot.firstChild,chartPending?'Loading price history.':'Price history unavailable');
    }else{
      const {low,high}=svg.dataset,labels=[];
      for(const [i,[kind,,value]] of levels.entries()){
        const item=legend.children[i];
        let line=svg.querySelector('.chart-reference.'+kind);
        if(!(value>0)){
          line?.remove();
          if(item.hasAttribute('style'))item.removeAttribute('style');
          delete item.dataset.anchorY;delete item.dataset.labelY;
          continue;
        }
        const y=Math.max(4,Math.min(72,72-(value-low)/(high-low)*68)).toFixed(2);
        if(!line){
          line=svgElement('line');attr(line,'class','chart-reference '+kind);attr(line,'x1',0);attr(line,'x2',300);
          svg.insertBefore(line,svg.querySelector('.chart-price'));
        }
        attr(line,'y1',y);attr(line,'y2',y);writeData(line,'price',String(value));
        writeData(item,'anchorY',y);labels.push({item,target:Number(y)});
        if(kind==='current'){
          let dot=svg.querySelector('.chart-current');
          if(!dot){dot=svgElement('circle');attr(dot,'class','chart-current');attr(dot,'r',3.5);svg.append(dot);}
          const at=stamp(p.mark_observed_at),{start,end}=svg.dataset;
          attr(dot,'cx',Math.max(0,Math.min(300,(at-start)/(end-start)*300)).toFixed(2));
          attr(dot,'cy',y);writeData(dot,'price',String(value));writeData(dot,'at',String(at));
        }
      }
      if(mark===null)svg.querySelector('.chart-current')?.remove();
      labels.sort((a,b)=>a.target-b.target);
      let previous=-Infinity;
      for(const label of labels){label.position=Math.max(label.target,previous+14);previous=label.position;}
      const shift=Math.max(0,previous-73);
      for(const {item,position} of labels){
        const top=(position-shift).toFixed(2);
        if(item.dataset.labelY!==top){item.style.top=top+'px';writeData(item,'labelY',top);}
      }
    }
    const historyNote=row?'15m closes · '+(row.partial?'Partial history · ':'')+(expired(row.expires_at)||row.health!=='AVAILABLE'?'STALE · ':'')+'Source: '+date(row.source_at):'Historical prices are unavailable; no path inferred.';
    const currentNote=fresh?'Current price · '+date(p.mark_observed_at,'medium'):mark!==null?'Last mark · STALE · '+date(p.mark_observed_at,'medium'):'Current price unavailable';
    writeText(wrap.lastChild,historyNote+' · '+currentNote+(chartStats.consecutive_failures?' · Latest history refresh incomplete':''));
  }
  function render(data,loading=false,diagnostics={}) {
    let source=latestRetainedPositions??data?.open_positions;
    const wallet=data?.wallet,live=data?.version==='live-read-api-v1'&&data.mode==='bybit_live';
    let inventory=Array.isArray(source?.items)?source.items:null;
    const invalid=!(live||data?.version==='paper-read-api-v1'&&data.mode==='paper') ||
      (source?.mode && source.mode!==data.mode) || (wallet?.mode && wallet.mode!==data.mode) ||
      inventory?.some(p=>!p || typeof p!=='object' || Array.isArray(p) || (p.mode && p.mode!==data.mode));
    if(live&&!invalid&&inventory){
      // An incomplete response cannot restore a position absent from a
      // newer verified inventory, even when its valuation is still valid.
      if(verifiedInventory&&!inventoryCurrent(source)&&(stamp(source.as_of)??0)<=verifiedInventory.at)
        inventory=inventory.filter(p=>verifiedInventory.keys.has(positionKey(p)));
      inventory=inventory.map(displayedRow);
      source={...source,items:inventory};
      if(latestRetainedPositions)latestRetainedPositions=source;
      else data={...data,open_positions:source};
    }
    latestData=data;
    const classified=scoped&&!invalid&&inventory?inventory.map(position=>({position,
      asset:catalogueUsable()&&window.MarketContext?catalogue.assets.find(asset=>matchingAsset(position,asset)):null})):null;
    const items=!scoped&&!invalid&&inventory?inventory:classified?.filter(({position,asset})=>asset?window.MarketContext.matches(asset,marketId,section):
      positions.has(positionKey(position))).map(({position})=>position)??[];
    syncTickerSymbols(live&&!invalid&&!latestRetainedPositions&&diagnostics.display!=='RETAINED'&&
      source?.verified_inventory===true&&source.inventory_availability==='AVAILABLE'&&inventoryCurrent(source)?items:[]);
    if(!external)window.dispatchEvent(new CustomEvent('rrr-v4-home-position-snapshot',{detail:{data,diagnostics:{...diagnostics,estimated_server_time_ms:sourceNow()},retainedPositions:latestRetainedPositions}}));
    const unknown=classified?.filter(({asset})=>!asset).length??0;
    const valuations=invalid?[]:items?.map(financial)||[];
    if(!invalid && items?.length && !latestRetainedPositions)requestCharts(items);
    const unverifiedZero=live&&inventory?.length===0&&source?.verified_inventory!==true;
    const state=invalid || !inventory || scoped&&inventory.length&&!catalogueUsable() || availability(source)==='UNAVAILABLE' || unverifiedZero?'UNAVAILABLE':
      latestRetainedPositions||diagnostics.display==='RETAINED'||(live&&expired(source.expires_at))?'STALE':
      source.inventory_availability==='PARTIAL'||(live&&source.verified_inventory!==true)?'PARTIAL':
      live&&source.inventory_availability==='AVAILABLE'&&!inventoryCurrent(source)?'STALE':source.inventory_availability==='AVAILABLE'?'AVAILABLE':availability(source);
    positionNotice=state==='UNAVAILABLE'?(scoped&&inventory?.length&&!catalogueUsable()?'Position classification unavailable.':'Position inventory unavailable.'):
      state==='STALE'?'Position inventory is stale. Showing last verified positions.':
      state==='PARTIAL'?'Position inventory is partial.':unknown?unknown+' position(s) could not be classified.':
      scoped&&inventory?.length&&!catalogueCurrent()?'Instrument classification is stale.':'';
    const badgeState=state==='AVAILABLE'&&(valuations.some(f=>!f.fresh)||expired(wallet?.valuation_expires_at)||availability(wallet)==='STALE')?'STALE VALUATION':state;
    const stateNode=$('home-positions-state');
    const list=$('home-position-list'), terminal=$('home-research-terminal'), notice=$('home-terminal-executed');
    const authoritative=!loading&&!invalid&&inventory!==null&&!latestRetainedPositions&&diagnostics.display!=='RETAINED';
    const availableInventory=live&&authoritative&&inventoryCurrent(source)&&availability(source)!=='UNAVAILABLE'&&availability(source)!=='PARTIAL';
    const canClose=live?availableInventory:authoritative&&availability(source)==='AVAILABLE';
    const observed=availableInventory?stamp(source.as_of):null;
    if(observed!==null&&(!verifiedInventory||observed>=verifiedInventory.at)){
      const previous=verifiedInventory;
      verifiedInventory={at:observed,keys:new Set(inventory.map(positionKey))};
      if(previous&&previous.at<observed&&terminal&&!terminal.hidden&&notice&&entryNoticeTimer===null){
        const entries=items.filter(position=>{
          const entered=stamp(position.entered_at);
          return position.position_type==='BYBIT_LIVE'&&['SOL','MANUAL'].includes(position.entry_authority)&&
            entered!==null&&previous.at<entered&&entered<=observed&&!previous.keys.has(positionKey(position));
        });
        if(entries.length){
          notice.hidden=false;
          entryNoticeTimer=setTimeout(()=>{
            notice.hidden=true;
            entryNoticeTimer=null;
            renderView(latestData,false,latestDiagnostics);
          },1400);
        }
      }
    }
    const shownState=loading?'LOADING':badgeState;writeText(stateNode,shownState);
    const countNode=$('home-market-position-count');
    const displayedCount=canClose?items.length:new Set([...positions.keys(),...items.map(positionKey)]).size;
    const countText=state==='UNAVAILABLE'&&!displayedCount?'Open '+marketLabel+' Positions: Unavailable':
      'Open '+marketLabel+' Positions: '+displayedCount+(state==='STALE'||state==='UNAVAILABLE'?' · Last seen':state==='PARTIAL'?' · Partial':'')+(unknown?' · '+unknown+' unclassified':'')+
        (scoped&&inventory?.length&&!catalogueCurrent()?' · Classification stale':'');
    writeText(countNode,countText);
    writeData(stateNode,'state',loading?'LOADING':badgeState==='STALE VALUATION'?'STALE':badgeState);
    const showTerminal=Boolean(terminal&&!external&&(live||data==null));
    function placeCards(cards){
      const count=cards.length;
      writeData(list,'layout',showTerminal&&count?'with-research':'positions');
      if(terminal){
        writeHidden(terminal,!showTerminal);
        terminal.classList.toggle('home-grid-centred',showTerminal&&count%2===0);
      }
      if(count&&emptyNode?.parentNode===list)emptyNode.remove();
      for(const [i,card] of cards.entries()){
        card.classList.toggle('home-grid-centred',!showTerminal&&count%2===1&&i===count-1);
        const current=list.children[i]||null;
        if(current!==card)list.insertBefore(card,current);
      }
    }
    emptyNode??=list.querySelector('.home-position-empty');
    if(!items.length&&(!positions.size||canClose)){
      const empty=loading?'Loading positions…':scoped&&!catalogueUsable()&&inventory?.length?marketLabel+' position classification unavailable.':
        state==='UNAVAILABLE'?'Positions Unavailable':state==='STALE'?'STALE · No classified '+marketLabel+' positions in the last snapshot. Current positions unknown.':
        state==='PARTIAL'?'PARTIAL · Current '+marketLabel+' positions unknown.':
        unknown?'No classified '+marketLabel+' positions found. Some instruments could not be classified.':'No Open '+marketLabel+' Positions';
      if(canClose){for(const {card} of positions.values())card.remove();positions.clear();}
      if(!emptyNode)emptyNode=el('p',empty,'home-position-empty');
      else if(emptyNode.textContent!==present(empty))emptyNode.textContent=present(empty);
      if(emptyNode.parentNode!==list)list.insertBefore(emptyNode,terminal?.parentNode===list?terminal:null);
      placeCards([]);return;
    }
    const initial=positions.size===0;
    const incoming=new Map(items.map((p,i)=>[positionKey(p),{p,f:valuations[i]}]));
    for(const [key,{card,p}] of positions){
      if(incoming.has(key))continue;
      if(canClose){card.remove();positions.delete(key);}
      else positions.set(key,{card,p,f:{...financial(p),fresh:false}});
    }
    for(const [key,row] of incoming)positions.set(key,{...row,card:positions.get(key)?.card});
    const compare=(a,b)=>{
      const value=({p,f})=>sortBy==='size'?f.size:sortBy==='newest'||sortBy==='oldest'?stamp(p.entered_at):f.pnl;
      const va=value(a),vb=value(b),ascending=sortBy==='loss'||sortBy==='oldest';
      if(va===null||vb===null){if(va!==vb)return va===null?1:-1;}
      else if(va!==vb)return ascending?va-vb:vb-va;
      const aKey=positionKey(a.p),bKey=positionKey(b.p);
      return aKey<bKey?-1:aKey>bKey?1:0;
    };
    if(initial||sortRequested){
      positions=new Map([...positions].sort((a,b)=>compare(a[1],b[1])));
      sortRequested=false;
    }
    for(const [key,row] of positions){
      const {p,f}=row,{fresh}=f;
      let {card}=row;
      const symbol=text(p.symbol), base=/^[A-Z0-9]{1,40}$/.test(symbol)?symbol.replace(/USDT$/,''):null;
      const catalogueAsset=catalogue?.assets.find(a=>matchingAsset(p,a));
      const exchange=p.identity?.exchange||p.exchange||(live?'bybit':null);
      const assetName=window.AssetDisplayName?.resolve({exchange,instrument_type:p.identity?.instrument_type||'linear_perpetual',instrument_id:symbol,base_asset:base,
        asset_class:catalogueAsset?.asset_class||p.identity?.asset_class,name:p.asset_name||p.identity?.name||p.identity?.asset_name||catalogueAsset?.name})||base||symbol;
      if(!card){
        card=el('article',undefined,'home-position');card.dataset.positionKey=p.position_id??p.id??key;card.setAttribute('role','group');
        const head=el('div',undefined,'home-position-identity'),logo=el('span',undefined,'home-position-logo');
        const logoSlug=window.AssetDisplayName?.logoSlug?.({exchange:p.exchange,instrument_type:p.instrument_type,instrument_id:symbol,asset_class:catalogueAsset?.asset_class})
          ||(catalogueAsset?.asset_class&&catalogueAsset.asset_class!=='CRYPTO'?false:null);
        if(base && window.AssetLogo){const asset=window.AssetLogo.create(base,'home-position-image','home-position-monogram',36,logoSlug);logo.append(asset.image,asset.fallback);}
        else logo.append(el('span','?','home-position-monogram'));
        const identity=el('div',undefined,'home-position-name');
        const heading=el('h3',assetName.toUpperCase());heading.dataset.assetAnalysisSymbol=symbol;
        const typeLabels={BYBIT_LIVE:'BYBIT LIVE',STANDALONE_PAPER:'STANDALONE PAPER',PAIRED_PAPER:'PAIRED PAPER · BYBIT LINK',MANUAL_BYBIT_MIRROR:'BYBIT LIVE · PAPER MIRROR'};
        identity.append(heading);
        if(p.position_type==='BYBIT_LIVE'){
          const instrument=el('small',undefined,'home-position-instrument');instrument.textContent=p.symbol+' · ';
          const liveLabel=el('small','BYBIT LIVE','home-position-type');
          const labelRow=el('div',undefined,'home-position-label-row');labelRow.append(instrument,liveLabel);identity.append(labelRow);
        }else identity.append(el('small',typeLabels[p.position_type]||'POSITION SOURCE UNKNOWN','home-position-type'));
        const side=el('span',['LONG','SHORT'].includes(p.side)?p.side:'UNKNOWN','home-position-side');side.dataset.side=side.textContent;
        const timing=el('div',undefined,'home-position-timing');
        const elapsed=el('strong',age(p.entered_at));elapsed.title='Entered: '+date(p.entered_at);
        timing.append(elapsed,el('small','since entry'));
        head.append(logo,identity,side,timing);
        const details=el('div',undefined,'home-position-financial');
        const profit=el('div',undefined,'home-position-profit');
        profit.append(el('span'),el('strong'),el('small',undefined,'home-position-pnl-percent'));
        const fields=el('dl',undefined,'home-position-allocation');
        for(const label of ['Position Size','Quantity','Margin Used','Leverage']){
          const item=el('div');item.append(el('dt',label),el('dd'));fields.append(item);
        }
        details.append(profit,fields);
        const summary=el('div',undefined,'home-position-protection');
        summary.append(el('span',undefined,'home-protection-status'),el('span',undefined,'home-ai-decision'));
        const extra=el('details',undefined,'home-protection-details');
        const values=el('dl',undefined,'home-protection-fields');
        for(const label of ['Estimated Stop P/L','Original Stop']){
          const item=el('div');item.append(el('dt',label),el('dd'));values.append(item);
        }
        extra.append(el('summary','Protection details'),el('p',undefined,'home-position-review-outcome'),
          el('p',undefined,'home-position-stopline'),values,
          el('p','Detailed stop estimate above is gross, before fees and slippage. The net estimate uses recorded fees and assumes execution at the stop; slippage can cause losses.','home-protection-note'),
          el('p',undefined,'home-position-reviewed'));
        card.append(head,details,createChart(),summary,extra,el('p',undefined,'home-position-observed'));
        row.card=card;
      }
      const find=selector=>card.querySelector(selector);
      writeText(find('h3'),present(assetName.toUpperCase()));
      const identity=find('.home-position-name'),authority=identity.querySelector(':scope > .home-position-instrument');
      if(p.position_type==='BYBIT_LIVE'&&p.sol_review?.decision){
        const label=p.entry_authority==='MANUAL'?'Manual entry':p.entry_authority==='SOL'?'AI entry':'Entry source unavailable';
        if(authority)writeText(authority,label);else identity.append(el('small',label,'home-position-instrument'));
      }else authority?.remove();
      writeText(find('.home-position-timing strong'),age(p.entered_at));
      const profit=find('.home-position-profit'),pnl=profit.querySelector('strong');
      if(f.pnl!==null){
        if(!pnl.querySelector('.home-position-pnl-value'))pnl.replaceChildren(el('span',undefined,'home-position-pnl-value'),el('span','USDT','home-position-pnl-currency'));
        writeText(pnl.firstChild,signedMoney(f.pnl).replace(/ USDT$/,''));
      }else writeText(pnl,'\u2014');
      const stale=f.mark!==null&&!fresh?' \u00b7 STALE':'';
      writeText(profit.firstChild,(f.isNet||live&&f.pnl===null?'Net Unrealised P/L (est.)':'Gross Unrealised P/L')+stale);
      writeText(profit.lastChild,f.pct!==null?percent(f.pct)+(f.isNet?' return (est. net)':' gross return'):'\u2014');
      tone(profit,f.pnl);
      const allocation=[money(f.size)+stale,f.qty>0?price(f.qty):'Unavailable',money(f.margin),number(p.leverage)>0?price(p.leverage)+'x':'Unavailable'];
      card.querySelectorAll('.home-position-allocation dd').forEach((node,i)=>writeText(node,allocation[i]));
      writeText(find('.home-position-observed'),f.mark===null?'Mark unavailable':(fresh?'Mark observed: ':'STALE \u00b7 Last mark observed: ')+date(p.mark_observed_at,'medium'));
      const protection=p.protection || {};
      const knownStatus=['PROTECTED','ORIGINAL STOP'].includes(protection.status)?protection.status:'UNKNOWN';
      const active=number(protection.active_stop), mark=fresh?number(p.current_mark):null;
      const protectionCurrent=p.position_type!=='BYBIT_LIVE'||availableInventory&&
        (!protection.expires_at||stamp(protection.expires_at)>sourceNow());
      const lastStop=p.position_type==='BYBIT_LIVE'&&!protectionCurrent
        ?number(protection.last_verified_stop)??(knownStatus!=='UNKNOWN'?active:null):null;
      const validStop=protectionCurrent&&['PROTECTED','ORIGINAL STOP'].includes(knownStatus)&&active>0&&['LONG','SHORT'].includes(p.side)&&number(p.quantity)>0&&number(p.entry_price)>0;
      const stopNet=validStop?number(p.financials?.estimated_net_stop_pnl_usdt):null;
      const statusName=validStop?(stopNet>0?'PROFIT LOCKED':'STOP ACTIVE'):
        p.position_type==='BYBIT_LIVE'?'STOP UNVERIFIED':'UNPROTECTED';
      const status=find('.home-protection-status');writeText(status,statusName);writeData(status,'status',statusName);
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
      const ai=find('.home-ai-decision');
      writeText(ai,present(p.position_type==='BYBIT_LIVE'&&!recordedReview?
        p.entry_authority==='SOL'?'AI-INITIATED TRADE':p.entry_authority==='MANUAL'?'MANUAL BYBIT ENTRY':'ENTRY SOURCE UNAVAILABLE':
        'AI: '+label));
      attr(ai,'title',recordedReview?'Last successful AI review: '+date(reviewedAt,'medium')+' · '+age(reviewedAt)+' ago · '+outcome:
        bybitOwned?(failedAttempt?'Latest Bybit AI review failed':'Waiting for a completed Bybit AI review'):
        attempt?'Latest review attempt: '+attempt.toLowerCase():'No completed AI review recorded');
      writeText(find('.home-position-review-outcome'),present((recordedReview?(freshness==='STALE'?'Last AI review · ':'AI '+freshness.toLowerCase()+' decision · '):'No completed AI review recorded. ')+
        (attempt&&attempt!=='COMPLETED'?'Latest attempt: '+attempt.toLowerCase()+' · ':'')+
        (executionResult==='BLOCKED'?'Execution blocked · decision retained':outcome)));
      const distance=validStop&&mark>0?(p.side==='LONG'?mark-active:active-mark)/mark*100:null;
      writeText(find('.home-position-stopline'),'Stop: '+(validStop?price(active):lastStop>0?price(lastStop)+' (last verified) · '+date(protection.observed_at??source?.as_of,'medium'):'Unavailable')+' | Distance: '+(distance===null?'Unavailable':distance.toFixed(2)+'%')+' | Est. net P/L if stopped: '+signedMoney(stopNet));
      const values=card.querySelectorAll('.home-protection-fields dd');
      writeText(values[0],number(protection.estimated_stop_pnl_usdt)===null?'\u2014':signedMoney(protection.estimated_stop_pnl_usdt));
      writeText(values[1],stop(protection.original_stop));
      writeText(find('.home-position-reviewed'),'Last reviewed: '+(recordedReview?date(reviewedAt)+' · '+age(reviewedAt)+' ago':'\u2014'));
      updateChart(find('.home-chart-section'),p,f,validStop?active:null,lastStop);
    }
    placeCards([...positions.values()].map(row=>row.card));
  }
  function renderView(data,loading=false,diagnostics={},retainedPositions=latestRetainedPositions) {
    const incoming=stamp(retainedPositions?.as_of??data?.open_positions?.as_of);
    if(data?.mode==='bybit_live'&&verifiedInventory&&incoming!==null&&incoming<verifiedInventory.at){
      retainedPositions=latestRetainedPositions;
      data={...data,open_positions:latestData?.open_positions};
    }
    latestRetainedPositions=retainedPositions;
    if(diagnostics!==latestDiagnostics)diagnosticReceived=performance.now();
    latestDiagnostics=diagnostics;
    render(data,loading,diagnostics);
    const retained=diagnostics.display==='RETAINED'||Boolean(latestRetainedPositions);
    if(retained&&positions.size)positionNotice='STALE \u00b7 Showing last verified positions.';
    writeData(root,'display',retained?'RETAINED':diagnostics.display||'UNAVAILABLE');
    writeData(root,'refreshState',diagnostics.state||'LOADING');
    const note=$('home-position-time');
    if(note){writeHidden(note,loading||!positionNotice);writeText(note,loading?'':positionNotice);}
  }
  window.addEventListener('rrr-asset-display-names-updated',()=>{
    if(latestData)renderView(latestData,false,latestDiagnostics);
  });
  window.HomeDemoPositions=Object.freeze({render:(data,loading,diagnostics,retained=null)=>renderView(data,loading,diagnostics,retained),setCatalogue(value){
    if(!external || !validCatalogue(value))return;
    if(catalogue && stamp(value.observed_at)<stamp(catalogue.observed_at))return;
    catalogue=value;catalogueReceived=performance.now();if(latestData)renderView(latestData,false,latestDiagnostics);
  }});
  if(scoped&&!external){refreshCatalogue();
    setInterval(refreshCatalogue,60000);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshCatalogue();});
  }
})();
