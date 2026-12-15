"use strict";
// Read-only saved Bybit Live evidence. No collection or AI requests.
(() => {
  const logoSlugs = {
    AKEUSDT:'akedo', JCTUSDT:'janction', BTCUSDT:'bitcoin',
    ETHUSDT:'ethereum', SOLUSDT:'solana', XRPUSDT:'xrp',
    ADAUSDT:'cardano', DOGEUSDT:'dogecoin',
    LINKUSDT:'chainlink', UAIUSDT:'unifai-network', ZECUSDT:'zcash'
  };
  let cachedEvidence=null, pendingEvidence=null, cachedAt=0, evidenceAt=-Infinity;
  const savedAssessments=new Map();
  const instrumentKey=id=>[id.exchange,id.instrument_id,id.instrument_type].join(':');

  function retainAssessments(asset, servedAt, available) {
    const key=instrumentKey(asset.identity), prior=savedAssessments.get(key);
    function merge(incoming, saved, decisions, sources, limit) {
      const records=new Map();
      const recordKey=row=>JSON.stringify([Date.parse(row.timestamp),row.decision,row.position_id||null]);
      for(const row of saved||[])records.set(recordKey(row),row);
      if(available&&Array.isArray(incoming))for(const row of incoming){
        const at=Date.parse(row?.timestamp);
        if(!Number.isFinite(at)||at>servedAt||!decisions.includes(row.decision)||!sources.includes(row.source)
          ||['PARTIAL','STALE','UNAVAILABLE','FAILED','DEFERRED','INTELLIGENCE_NOT_READY'].includes(row.status))continue;
        const key=recordKey(row);
        if(!records.has(key)||(!records.get(key).reasoning&&row.reasoning))records.set(key,row);
      }
      return [...records.values()].sort((a,b)=>Date.parse(b.timestamp)-Date.parse(a.timestamp)).slice(0,limit);
    }
    const records=merge(asset.sol?.status==='AVAILABLE'?asset.sol.records:[],prior?.sol.records,
      ['LONG','SHORT','NO_TRADE'],['RETAINED_SOL_ENTRY_ASSESSMENT','LATEST_SOL_ENTRY_WINDOW','BYBIT_LIVE_POSITION_LEDGER'],1000);
    const reviews=merge(asset.position_reviews,prior?.position_reviews,['HOLD','PROTECT','REDUCE','EXIT'],['BYBIT_LIVE'],1000);
    const result={...asset,sol:{...asset.sol,status:records.length?'RETAINED':'UNAVAILABLE',records},position_reviews:reviews};
    if(records.length||reviews.length){
      savedAssessments.delete(key);
      savedAssessments.set(key,{identity:asset.identity,selection:{...asset.selection,side:'UNSELECTED'},
        sol:result.sol,position_reviews:reviews,positions:[],trades:[],assessment_only:true});
      if(savedAssessments.size>100)savedAssessments.delete(savedAssessments.keys().next().value);
    }
    return result;
  }
  function create(root, banner = root.querySelector(".aa-identity-banner"), idPrefix = "") {
  const API = 'https://v4.rrr.trading/v4/';
  const $ = id => root.querySelector('#' + idPrefix + 'asset-analysis-' + id);
  const host = $('cards'), panel = $('panel'), detail = $('detail'), tabs = $('tabs');
  const tabPanelId=idPrefix+'aa-detail-panel';
  const names = ['Overview','Technical Analysis','New Themes','AI Decisions','Trade History'];
  const frames = ['15m','1h','4h'];
  let data = null, selected = null, origin = null, planContext = null, activeTab = 0, historyCount = 10, overviewVersion = 0, chartFrame = '15', positionRefreshTimer, evidenceRefreshTimer;
  let chartObserver;
  const node = (tag, text, cls) => { const el=document.createElement(tag); if(text!==undefined) el.textContent=String(window.AITerminology?.present(text)??text); if(cls) el.className=cls; return el; };
  // CoinGecko artwork matched to the underlying Bybit linear contracts.
  const identities = logoSlugs;
  function paintLogo(container,symbol,identity) {
    const asset=identity?.exchange==='bybit' && identity.instrument_type==='linear_perpetual'
      ? identities[identity.instrument_id] : undefined;
    const fallback=node('span',symbol.length>6?symbol.slice(0,4)+'\u2026':symbol,'aa-logo-fallback');
    container.replaceChildren(fallback);
    if(!asset)return '';
    const image=node('img');
    image.alt='';image.width=image.height=48;image.hidden=true;
    image.addEventListener('load',()=>{image.hidden=false;fallback.hidden=true;});
    image.addEventListener('error',()=>{image.hidden=true;fallback.hidden=false;});
    container.append(image);
    image.src='/assets/analysis-logos/'+asset+'.png';

  }
  function paintBanner(symbol,a) {
    if(!banner)return;
    paintLogo(banner.querySelector('.aa-logo'),symbol,a?.identity);
    const id=a?.identity||window.AssetDisplayName?.bybit(symbol.endsWith('USDT')?symbol:symbol+'USDT');
    banner.querySelector('.aa-identity-ticker').textContent=window.AssetDisplayName?.resolve(id).toUpperCase()||symbol;
    banner.querySelector('.aa-identity-name').textContent=id?.instrument_id||symbol;
    const meta=banner.querySelector('.aa-identity-meta');
    meta.replaceChildren();
    banner.querySelector('.aa-header-quote')?.remove();
    if(!a)return;
    const status=a.historical_only?'ASSET LEVEL':freshness(a.trading_universe_member?data.trading_universe:a.selection);
    const context=array(a.positions).length?'Current Bybit Live position':a.historical_only?'Bybit Live trade history':a.trading_universe_member?'Saved trading universe':'Bybit Live asset record';
    const badge=node('span',status,'aa-identity-badge');
    badge.dataset.freshness=status;
    const marketClass=a.identity.asset_class?` \u00b7 ${String(a.identity.asset_class).replaceAll('_',' ')}`:'';
    meta.append(node('span',a.identity.exchange.toUpperCase()+marketClass+' \u00b7 PERPETUAL','aa-identity-badge'),badge,node('span',a.catalogue_only?'Supported instrument \u00b7 account eligibility not assessed':context,'aa-identity-context'));
  }
  const object = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const array = value => Array.isArray(value) ? value : [];
  const decisionEvidence = decision => {
    const detail=node('details',undefined,'aa-evidence');
    detail.append(node('summary','Actual decision-time evidence'));
    const input=object(decision.decision_input);
    detail.append(Object.keys(input).length
      ? node('pre',JSON.stringify(input,null,2),'aa-technical-json')
      : node('p','UNAVAILABLE - The original decision input was not retained. Current observations are not substituted.','aa-note'));
    return detail;
  };
  const value = v => v === null || v === undefined || v === '' ? 'UNAVAILABLE' : typeof v === 'object' ? JSON.stringify(v) : String(v);
  const time = v => v && Number.isFinite(Date.parse(v)) ? new Date(v).toLocaleString('en-AU',{timeZone:'Australia/Brisbane',dateStyle:'medium',timeStyle:'short'})+' Brisbane' : 'NOT_RECORDED';
  const asTime = v => Number.isFinite(Date.parse(v)) ? Date.parse(v) : -Infinity;
  const freshness = row => row?.state === 'CURRENT' && Number.isFinite(Date.parse(row.expires_at)) && Date.now() >= Date.parse(row.expires_at) ? 'STALE' : row?.state || row?.status || 'NOT_RECORDED';
  const tone = v => ['LONG','UP','POSITIVE','BULLISH','APPROVE'].includes(v) ? 'aa-long' : ['SHORT','DOWN','NEGATIVE','BEARISH','EXIT'].includes(v) ? 'aa-short' : v==='PROTECT'?'aa-protect':v==='HOLD'?'aa-hold':['CONFLICT','MIXED','UNKNOWN','NO_TRADE','STALE','OPPOSES','FLAT','ERROR','REJECT','REJECTED'].includes(v) ? 'aa-uncertain' : 'aa-missing';
  const pairs = (entries, cls='aa-fields') => { const dl=node('dl',undefined,cls); entries.forEach(([k,v])=>{const d=node('div');d.append(node('dt',k),node('dd',value(v)));dl.append(d);});return dl; };
  const section = (title, ...content) => {const s=node('section',undefined,'aa-section');s.append(node('h3',title),...content);return s;};
  const list = values => {const ul=node('ul');const items=array(values);(items.length?items:['NOT_RECORDED']).forEach(v=>ul.append(node('li',value(v))));return ul;};
  const key = a => instrumentKey(a.identity);
  const badge = (text, state=text) => node('span',text,tone(state));
  const news = a => a.luna?.status || 'NOT_RECORDED';
  const sol = a => a.sol?.current?.decision || a.sol?.status || 'NOT_RECORDED';
  const frameState = frame => frame?.status !== 'ASSESSED' ? frame?.status || 'UNAVAILABLE' : freshness({state:frame.state,expires_at:frame.expires_at});
  const direction = frame => frame?.status === 'ASSESSED' && !['STALE','UNAVAILABLE','ERROR','INVALID'].includes(frameState(frame)) ? frame.direction || 'UNKNOWN' : frame?.state==='CURRENT'?frame.direction||'UNKNOWN':frame?.state||frameState(frame);
  const explain = a => `${a.selection.timeframe} ranking · momentum ${value(a.selection.momentum_support)} · ${value(a.selection.return_pct)}% recorded return`;
  const fetchJson = async name => {const r=await fetch(API+name,{cache:'no-store',signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error('HTTP '+r.status);const d=await r.json();if(!d || typeof d!=='object')throw Error('Invalid response');return d;};
  const validIdentity = a => a?.identity?.exchange==='bybit' && /^[A-Z0-9]{1,30}USDT$/.test(a.identity.instrument_id||'') && a.identity.instrument_type==='linear_perpetual' && a.selection?.symbol===a.identity.instrument_id && a.selection?.exchange===a.identity.exchange && a.selection?.instrument_type===a.identity.instrument_type && ['OPEN','HISTORICAL','UNSELECTED','LONG','SHORT'].includes(a.selection?.side);
  function fallback(live) {
    if(live?.version!=='live-read-api-v1'||live?.mode!=='bybit_live') throw Error('Saved Bybit Live contract invalid');
    const market=object(live.overview?.interpretation?.market||live.overview?.market_context?.market);
    const marketAssets=object(market.assets),contextCrypto=object(live.overview?.crypto);
    for(const [key,row] of Object.entries(object(live.market_prices))){
      const symbol=row?.symbol||key;
      if(row?.source!=='bybit'||!['AVAILABLE','STALE'].includes(row.availability)||! /^[A-Z0-9]{1,30}USDT$/.test(symbol))continue;
      marketAssets[symbol]={...object(marketAssets[symbol]),...row,exchange:'bybit',instrument_id:symbol,
        instrument_type:'linear_perpetual',ticker_health:row.availability,
        ticker_observed_at:row.source_at||row.observed_at,ticker_expires_at:row.expires_at,
        frames:object(contextCrypto[symbol]).frames||object(marketAssets[symbol]).frames||{}};
    }
    const positions=array(live.open_positions?.items),trades=array(live.completed_trades?.items),byId=new Map();
    const identityOf=row=>{const id=object(row?.identity);const symbol=id.instrument_id||row?.instrument_id||row?.symbol;const exchange=id.exchange||row?.exchange;const type=id.instrument_type||row?.instrument_type||(exchange==='bybit'?'linear_perpetual':null);return exchange==='bybit'&&type==='linear_perpetual'&&/^[A-Z0-9]{1,30}USDT$/.test(symbol||'')?{exchange,instrument_id:symbol,instrument_type:type}:null;};
    Object.values(marketAssets).forEach(row=>{const identity=identityOf(row);if(identity)byId.set([identity.exchange,identity.instrument_id,identity.instrument_type].join(':'),{identity,market:row});});
    [...positions,...trades].forEach(row=>{const identity=identityOf(row);if(!identity)return;const key=[identity.exchange,identity.instrument_id,identity.instrument_type].join(':');const item=byId.get(key)||{identity,market:null};if(positions.includes(row)){item.positions ||= [];item.positions.push(row);}else{item.trades ||= [];item.trades.push(row);}byId.set(key,item);});
    const now=asTime(live.served_at);
    const assets=[...byId.values()].map(({identity,market:raw,positions:open=[],trades:closed=[]})=>{
      const historical=closed.length>0&&!open.length&&!raw,side=open.length?'OPEN':historical?'HISTORICAL':'UNSELECTED';
      return {identity,selection:{...identity,symbol:identity.instrument_id,side,rank:null,observed_at:raw?.ticker_observed_at||live.served_at,
        source:open.length?'BYBIT_LIVE_POSITION':raw?'BYBIT_MARKET_PRICE':'BYBIT_LIVE_TRADE'},historical_only:historical,
        trading_universe_member:!!raw,market:raw?{source:raw.source||'bybit',price:raw.price,change_24h_pct:raw.change_24h_pct,
          ticker_health:raw.ticker_health||raw.availability||'UNAVAILABLE',ticker_observed_at:raw.ticker_observed_at||raw.observed_at,
          ticker_expires_at:raw.ticker_expires_at||raw.expires_at,market_observed_at:market.observed_at,frames:raw.frames||{}}:null,
        market_frames:raw?.frames||{},technical:{},technical_status:'UNAVAILABLE',luna:{status:'UNAVAILABLE'},
        sol:{status:'UNAVAILABLE',records:[]},positions_status:live.open_positions?.availability||'UNAVAILABLE',
        trades_status:live.completed_trades?.availability||'UNAVAILABLE',positions:open,trades:closed,position_reviews:[]};
    });
    const universeAssets=assets.filter(a=>a.market).map(a=>({exchange:'bybit',symbol:a.identity.instrument_id,
      pair:a.identity.instrument_id+'/USDT:USDT',asset:a.identity.instrument_id.replace(/USDT$/,''),
      price:a.market.price,change_24h_pct:a.market.change_24h_pct}));
    const marketRows=assets.filter(a=>a.market).map(a=>a.market),expiries=marketRows.map(a=>asTime(a.ticker_expires_at)).filter(Number.isFinite);
    const observedAt=marketRows.map(a=>a.ticker_observed_at).filter(Boolean).sort().at(-1)||live.served_at;
    const expiresAt=expiries.length?new Date(Math.min(...expiries)).toISOString():null;
    const universeState=!universeAssets.length?'UNAVAILABLE':expiresAt&&now<Math.min(...expiries)?'CURRENT':'STALE';
    const historyItems=trades.filter(row=>identityOf(row)).map(row=>({timestamp:row.closed_at,symbol:row.symbol,
      side:row.side,rank:null,event:'BYBIT_LIVE_TRADE_CLOSED',identity:identityOf(row)})).sort((a,b)=>asTime(b.timestamp)-asTime(a.timestamp));
    return {version:'asset-analysis-read-v1',mode:'bybit_live',read_only:true,availability:assets.length?'AVAILABLE':'UNAVAILABLE',
      served_at:live.served_at,shortlists:{LONG:{state:'UNAVAILABLE',items:[]},SHORT:{state:'UNAVAILABLE',items:[]}},
      trading_universe:{state:universeState,observed_at:observedAt,expires_at:expiresAt,pool_asset_count:universeAssets.length,assets:universeAssets},
      assets,market_prices:live.market_prices||{},canonical_observations:{market_context:live.overview?.interpretation||live.overview?.market_context},
      history:{status:historyItems.length?'AVAILABLE':'UNAVAILABLE',items:historyItems.slice(0,30),limit:30,
        scope:'BYBIT_LIVE_CLOSED_TRADES',explanation:'Historical trade records come from the reconciled Bybit Live ledger.'},fallback:true};
  }
  function includeUniverse(response) {
    const universe=response.trading_universe;
    const known=['CURRENT','STALE'].includes(universe?.state)&&Array.isArray(universe.assets)
      && Number.isFinite(asTime(universe.observed_at))&&asTime(universe.observed_at)<=Date.now()
      && universe.assets.length<=100&&universe.pool_asset_count===universe.assets.length
      && universe.assets.every(r=>r.exchange==='bybit'&&/^[A-Z0-9]{1,30}USDT$/.test(r.symbol||'')&&r.pair===r.symbol+'/USDT:USDT')
      && new Set(universe.assets.map(r=>r.symbol)).size===universe.assets.length;
    if(!known)return {...response,trading_universe:{state:'UNAVAILABLE'},universe_known:false};
    const matches=(a,r)=>a.identity.exchange===r.exchange&&a.identity.instrument_id===r.symbol&&a.identity.instrument_type==='linear_perpetual';
    const current=universe.assets.map(r=>{
      const existing=response.assets.find(a=>matches(a,r));
      const selection=existing&&!existing.historical_only?existing.selection:{symbol:r.symbol,side:'UNSELECTED',rank:null,observed_at:null,provenance:{}};
      return {...existing,identity:{exchange:r.exchange,instrument_id:r.symbol,instrument_type:'linear_perpetual'},selection,
        historical_only:false,trading_universe_member:true,market:r,
        technical:existing?.technical||{},luna:existing?.luna||{status:'UNAVAILABLE'},sol:existing?.sol||{status:'UNAVAILABLE',records:[]},
        positions:existing?.positions||[],trades:existing?.trades||[],selection_assessment:existing?.selection_assessment||{}};
    });
    const historical=response.assets.filter(a=>!universe.assets.some(r=>matches(a,r))).map(a=>{const liveOpen=array(a.positions).length>0;return {...a,historical_only:!liveOpen&&array(a.trades).length>0,trading_universe_member:false,selection:{...a.selection,side:liveOpen?'OPEN':!array(a.trades).length?'UNSELECTED':'HISTORICAL'}};});
    return {...response,trading_universe:universe,universe_known:true,assets:[...current,...historical]};
  }
  function includeSavedIntelligence(response) {
    const saved=array(response.asset_intelligence);
    const technical=array(response.technical_assessments);
    return {...response,assets:response.assets.map(a=>{
      const matches=saved.filter(v=>['exchange','instrument_id','instrument_type'].every(k=>v.identity?.[k]===a.identity[k]));
      const frames=technical.filter(v=>['exchange','instrument_id','instrument_type'].every(k=>v.identity?.[k]===a.identity[k]));
      if(frames.length===1)a={...a,technical:object(frames[0].technical),market_frames:object(frames[0].market_frames||a.market_frames)};
      return matches.length===1?{...a,luna:object(matches[0].luna)}:a;
    })};
  }
  function renderSummary() {
    const universe=data.trading_universe, current=data.assets.filter(a=>a.trading_universe_member).length;
    const open=data.assets.reduce((n,a)=>n+array(a.positions).length,0),closed=data.assets.reduce((n,a)=>n+array(a.trades).length,0);
    const technical=data.assets.filter(a=>Object.values(object(a.technical)).some(f=>f?.status==='ASSESSED'&&f?.state==='CURRENT')).length;
    $('summary').replaceChildren(...Array.from(pairs([
      ['Bybit Live assets',data.assets.length],['Market cards',data.universe_known?current:'UNAVAILABLE'],
      ['Current positions',open],['Historical live trades',closed],['Current technical records',technical],
      ['Market freshness',data.universe_known?freshness(universe):'UNAVAILABLE']],'aa-summary').children));
    $('status').textContent=data.universe_known?`Bybit Live evidence loaded · market context ${freshness(universe)}.`:
      'Bybit Live activity loaded · market membership UNAVAILABLE; saved activity remains separately identified.';
    $('evidence').replaceChildren(pairs([['Source','Bybit Live ledger + shared market/research evidence'],['API version',data.version],['API read time',time(data.served_at)],
      ['Market snapshot',data.universe_known?freshness(universe):'UNAVAILABLE'],['Market observed at',time(universe?.observed_at)],
      ['Market snapshot expiry',time(universe?.expires_at)],['Market source',universe?.provenance?.source||'UNAVAILABLE'],
      ['Selection shortlist','UNAVAILABLE · not used by this live projection']]));
  }
  function renderCards() {
    host.replaceChildren();
    data.assets.forEach(a=>{
      const row=a.selection, symbol=row.symbol.replace(/USDT$/,''), historical=a.historical_only===true, member=a.trading_universe_member===true, unselected=row.side==='UNSELECTED';
      const card=node('button',undefined,'aa-card');card.type='button';card.dataset.asset=key(a);card.setAttribute('aria-expanded',String(selected===a));card.setAttribute('aria-controls',panel.id);card.setAttribute('aria-label',historical?`View retained AI activity for ${symbol}`:`View full analysis for ${symbol}`);
      const head=node('span',undefined,'aa-card-heading'),logo=node('span',undefined,'aa-logo');
      paintLogo(logo,symbol,a.identity);
      const name=node('strong',window.AssetDisplayName?.resolve(a.identity).toUpperCase()||symbol,'aa-card-symbol');
      const instrument=node('small',a.identity.instrument_id);instrument.style.display='block';name.append(instrument);
      head.append(logo,name,node('span',member?'TRADING ASSET':historical?'HISTORICAL':'MEMBERSHIP UNAVAILABLE','aa-direction '+tone(row.side)));
      const alignment=node('span',undefined,'aa-alignments');frames.forEach(tf=>{const item=node('span');item.append(node('strong',tf),badge(direction(a.technical?.[tf]||a.market_frames?.[tf])));alignment.append(item);});
      const assessed=object(a.selection_assessment);
      const activity=array(a.positions).length?'OPEN BYBIT LIVE POSITION':historical?'HISTORICAL BYBIT LIVE TRADE':
        a.assessment_only?'RETAINED SOL ASSESSMENT':unselected?'MARKET CARD':'BYBIT LIVE';
      const description=array(a.positions).length?'Current reconciled live position':historical?'Historical reconciled live trade':
        a.assessment_only?'Saved assessment history':'Saved Bybit market context';
      card.append(head,node('span',activity,'aa-rank'),node('span',description,'aa-technical'),alignment);
      const latestActivity=historical?([...array(a.sol?.records),...array(a.position_reviews)].sort((x,y)=>asTime(y.timestamp)-asTime(x.timestamp))[0]?.decision||'HISTORICAL_ACTIVITY'):sol(a);
      if(member)card.append(pairs([['Saved price',a.market.price===null||a.market.price===undefined?'UNAVAILABLE':a.market.price+' USDT'],['Universe status',freshness(data.trading_universe)]],'aa-card-evidence'));
      const evidence=pairs([['Asset news',news(a)],[historical?'Live trade history':'Live position review',latestActivity],['Market snapshot',a.market?.ticker_health||'UNAVAILABLE']], 'aa-card-evidence');
      evidence.querySelectorAll('dd').forEach((dd,i)=>dd.className=tone(i?sol(a):news(a)));card.append(evidence);
      card.append(node('span',historical?'Bybit Live history · '+time(row.observed_at):member?freshness(data.trading_universe)+' · market '+time(data.trading_universe.observed_at):freshness(row)+' · record '+time(row.observed_at),'aa-card-time'));
      const action=node('span',undefined,'aa-action');action.append(node('span','View Full Analysis'),node('span','↓'));card.append(action);
      card.addEventListener('click',()=>open(a,card));host.append(card);
    });
    if(!data.assets.length){
      host.append(node('p','No assets are available in the returned universe or retained analysis.','aa-note'));
      const gaps=array(data.history?.gaps);
      if(gaps.some(g=>['retained_account_decisions_unavailable','position_review_history_unavailable','position_review_history_window_truncated'].includes(g)))host.append(node('p','Historical AI activity retrieval is PARTIAL or UNAVAILABLE; the retained account or review history could not be fully read. No decisions were inferred.','aa-note'));
    }
  }
  function open(a,card,options={}) {
    selected=a;origin=card;activeTab=Number.isInteger(options.tab)&&options.tab>=0&&options.tab<names.length?options.tab:0;planContext=options.plan||null;
    host?.querySelectorAll('.aa-card').forEach(c=>c.setAttribute('aria-expanded',String(c===card)));
    paintBanner(a.identity.instrument_id.replace(/USDT$/,''),a);
    panel.hidden=false;renderTabs();maintainQuote();clearInterval(evidenceRefreshTimer);evidenceRefreshTimer=setInterval(refreshSelectedEvidence,30000);if(host){$('panel-title').focus({preventScroll:true});panel.scrollIntoView({behavior:'instant',block:'start'});}
  }
  function close() {clearQuoteExpiry();clearInterval(positionRefreshTimer);clearInterval(evidenceRefreshTimer);chartObserver?.disconnect();panel.hidden=true;selected=null;host.querySelectorAll('.aa-card').forEach(c=>c.setAttribute('aria-expanded','false'));origin?.focus({preventScroll:true});}
  function renderTabs() {
    tabs.replaceChildren();
    names.forEach((name,i)=>{const b=node('button',name);b.type='button';b.id=idPrefix+'aa-tab-'+i;b.setAttribute('role','tab');b.setAttribute('aria-selected',String(i===activeTab));b.setAttribute('aria-controls',tabPanelId);b.tabIndex=i===activeTab?0:-1;b.addEventListener('click',()=>selectTab(i));b.addEventListener('keydown',e=>{let next;if(e.key==='ArrowRight')next=(i+1)%names.length;if(e.key==='ArrowLeft')next=(i+names.length-1)%names.length;if(e.key==='Home')next=0;if(e.key==='End')next=names.length-1;if(next!==undefined){e.preventDefault();selectTab(next);tabs.children[next].focus();}});tabs.append(b);});if(selected)renderDetail();else detail.replaceChildren(node('p','Loading saved asset analysis...','aa-note'));
  }
  function selectTab(i) {activeTab=i;renderTabs();}
  const fmtPrice=n=>Number.isFinite(n)?new Intl.NumberFormat('en-US',{maximumSignificantDigits:9}).format(n):'Unavailable';
  const fmtMoney=n=>Number.isFinite(n)?new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}).format(n)+' USDT':'Unavailable';
  const fmtPercent=n=>Number.isFinite(n)?n.toFixed(2):'Unavailable';
  function drawCandles(chart,candles,position,frame){
    chart.replaceChildren();if(!candles?.length){chart.append(node('p','CANDLE DATA UNAVAILABLE','aa-note'));return;}
    const w=Math.max(260,chart.clientWidth||760),h=chart.clientHeight||290,left=72,right=10,top=10,bottom=41,plotW=w-left-right,plotH=h-top-bottom;
    const markers=[position?.entry_price,position?.protection?.active_stop??position?.protection?.original_stop,position?.protection?.take_profit??position?.take_profit].map(Number).filter(v=>Number.isFinite(v)&&v>0);
    let lo=Math.min(...candles.map(c=>c.low),...markers),hi=Math.max(...candles.map(c=>c.high),...markers);const padding=(hi-lo)*.04||Math.abs(hi)*.005||1;lo-=padding;hi+=padding;const span=hi-lo,slot=plotW/candles.length,y=v=>top+(hi-v)/span*plotH,x=i=>left+i*slot+slot/2,svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox',`0 0 ${w} ${h}`);svg.setAttribute('role','img');svg.setAttribute('aria-label',`Bybit ${frame} candlestick chart. Price in USDT on the vertical axis; Brisbane time on the horizontal axis.`);
    const element=(name,attrs,text)=>{const out=document.createElementNS(svg.namespaceURI,name);for(const [key,val] of Object.entries(attrs))out.setAttribute(key,String(val));if(text!==undefined)out.textContent=text;return out;};
    const axisPrice=new Intl.NumberFormat('en-US',{maximumSignificantDigits:5});
    for(let i=0;i<=4;i++){const value=hi-span*i/4,yy=top+plotH*i/4;svg.append(element('line',{x1:left,y1:yy,x2:w-right,y2:yy,class:'aa-chart-gridline'}),element('text',{x:left-8,y:yy+4,'text-anchor':'end',class:'aa-chart-y-axis-label'},axisPrice.format(value)));}
    candles.forEach((c,i)=>{const cx=x(i),up=c.close>=c.open,col=up?'#56d99a':'#ff7272',wick=element('line',{x1:cx,x2:cx,y1:y(c.high),y2:y(c.low),stroke:col}),body=element('rect',{x:cx-slot*.32,width:Math.max(1,slot*.64),y:Math.min(y(c.open),y(c.close)),height:Math.max(1,Math.abs(y(c.open)-y(c.close))),fill:col}),tip=element('title',{},`${new Date(c.time).toLocaleString('en-AU',{timeZone:'Australia/Brisbane'})} Brisbane · O ${fmtPrice(c.open)} H ${fmtPrice(c.high)} L ${fmtPrice(c.low)} C ${fmtPrice(c.close)}`);body.append(tip);svg.append(wick,body);});
    const axisTime=new Intl.DateTimeFormat('en-AU',{timeZone:'Australia/Brisbane',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}),tickFractions=w<380?[0,1]:w<520?[0,.5,1]:[0,.25,.5,.75,1],tickIndices=[...new Set(tickFractions.map(f=>Math.round(f*(candles.length-1))))];
    tickIndices.forEach((idx,i)=>{const c=candles[idx],tickX=x(idx);svg.append(element('line',{x1:tickX,y1:top+plotH,x2:tickX,y2:top+plotH+4,class:'aa-chart-tick'}));const label=element('text',{x:tickX,y:h-17,'text-anchor':i===0?'start':i===tickIndices.length-1?'end':'middle',class:'aa-chart-x-axis-label'},axisTime.format(new Date(c.time)));const title=element('title',{},new Date(c.time).toLocaleString('en-AU',{timeZone:'Australia/Brisbane'})+' Brisbane');label.append(title);svg.append(label);});
    svg.append(element('text',{x:14,y:top+plotH/2,transform:`rotate(-90 14 ${top+plotH/2})`,'text-anchor':'middle',class:'aa-chart-axis-title'},'Price (USDT)'),element('text',{x:left+plotW/2,y:h-2,'text-anchor':'middle',class:'aa-chart-axis-title'},'Time · Brisbane'));
    const line=(price,label,color)=>{if(!Number.isFinite(Number(price))||Number(price)<=0)return;const yy=y(Number(price));svg.append(element('line',{x1:left,x2:w-right,y1:yy,y2:yy,stroke:color,'stroke-dasharray':'5 4','data-marker':label}));};
    line(position?.entry_price,'Entry','#7adcf0');line(position?.protection?.active_stop??position?.protection?.original_stop,'Stop','#ffab73');line(position?.protection?.take_profit??position?.take_profit,'Target','#8ae3b4');chart.append(svg);
  }
  const pendingQuotes=new Map(), refreshedQuotes=new Map(), refreshingQuotes=new Set(), quoteRetryAt=new Map();
  const quoteKey=identity=>[identity?.exchange,identity?.instrument_id,identity?.instrument_type].join(':');
  function verifiedQuote(raw,asset){
    const identity=asset?.identity,provided=object(raw?.identity);
    if(!identity||raw?.symbol!==identity.instrument_id||raw?.source!=='bybit')return null;
    if(Object.keys(provided).length&&['exchange','instrument_id','instrument_type'].some(k=>provided[k]!==identity[k]))return null;
    for(const key of ['exchange','instrument_id','instrument_type'])if(raw[key]!==undefined&&raw[key]!==identity[key])return null;
    const availability=raw.availability||raw.ticker_health,price=Number(raw.last_traded_price??raw.price);
    const sourceAt=raw.source_at||raw.ticker_observed_at,observedAt=raw.observed_at||raw.evidence?.ticker?.observed_at||sourceAt;
    const expiresAt=raw.expires_at||raw.ticker_expires_at,source=Date.parse(sourceAt),observed=Date.parse(observedAt),expires=Date.parse(expiresAt);
    if(!['AVAILABLE','PARTIAL','STALE'].includes(availability)||!Number.isFinite(price)||price<=0||
      !Number.isFinite(source)||!Number.isFinite(observed)||!Number.isFinite(expires)||source>observed||observed>Date.now()+30000||expires<=source)return null;
    return {...raw,identity:{exchange:identity.exchange,instrument_id:identity.instrument_id,instrument_type:identity.instrument_type},
      symbol:identity.instrument_id,price,last_traded_price:price,price_basis:'LAST_TRADED',availability,
      source_at:sourceAt,observed_at:observedAt,expires_at:expiresAt};
  }
  function acceptQuote(candidate,key){
    const previous=refreshedQuotes.get(key),source=Date.parse(candidate.source_at),observed=Date.parse(candidate.observed_at);
    if(previous){const oldSource=Date.parse(previous.source_at),oldObserved=Date.parse(previous.observed_at);
      if(source<oldSource||observed<oldObserved||source===oldSource&&observed===oldObserved)return;}
    refreshedQuotes.set(key,candidate);
  }
  function maintainQuote() {
    clearQuoteExpiry();
    if(!selected||document.hidden)return;
    const key=quoteKey(selected.identity);
    if(refreshingQuotes.has(key))return;
    const quote=savedQuote(selected.identity.instrument_id),expiry=Date.parse(quote?.ticker_expires_at);
    const wait=currentQuote(quote)?expiry-Date.now():(quoteRetryAt.get(key)||0)-Date.now();
    if(Number.isFinite(wait)&&wait>0)quoteExpiryTimer=setTimeout(maintainQuote,wait);
    else refreshQuote(selected);
  }
  function updateQuoteDisplay(quote) {
    paintHeaderQuote(quote);
    if(activeTab===0)paintQuoteDetails(detail.querySelector('#'+tabPanelId),quote);
  }
  document.addEventListener('visibilitychange',()=>{
    if(selected&&!document.hidden)updateQuoteDisplay(savedQuote(selected.identity.instrument_id));
    maintainQuote();
  });
  function currentQuote(quote) {
    return ['AVAILABLE','PARTIAL'].includes(quote?.ticker_health)
      && Date.parse(quote.ticker_expires_at)>Date.now()
      && Number.isFinite(quote.price)&&quote.price>0;
  }
  async function refreshQuote(asset) {
    const symbol=asset.identity.instrument_id;
    const key=quoteKey(asset.identity);
    if(refreshingQuotes.has(key))return;
    refreshingQuotes.add(key);updateQuoteDisplay(savedQuote(symbol));
    if(!pendingQuotes.has(key)){
      const request=fetchJson('asset-quotes/'+encodeURIComponent(symbol));pendingQuotes.set(key,request);
      request.then(()=>{if(pendingQuotes.get(key)===request)pendingQuotes.delete(key);},()=>{if(pendingQuotes.get(key)===request)pendingQuotes.delete(key);});
    }
    try {
      const quote=verifiedQuote(await pendingQuotes.get(key),asset);
      if(!quote)throw Error('Invalid quote');
      acceptQuote(quote,key);
    } catch { /* Keep the last verified quote visible during transient failures. */ }
    finally {
      refreshingQuotes.delete(key);quoteRetryAt.set(key,Date.now()+30000);
      if(selected&&quoteKey(selected.identity)===key){updateQuoteDisplay(savedQuote(symbol));maintainQuote();}
    }
  }
  function savedQuote(symbol) {
    if(!selected||selected.identity.instrument_id!==symbol)return null;
    const key=quoteKey(selected.identity),cached=refreshedQuotes.get(key);
    const raw=data?.market_prices?.[symbol]||data?.canonical_observations?.market_context?.market?.assets?.[symbol];
    const saved=verifiedQuote(raw,selected);if(saved)acceptQuote(saved,key);let quote=saved;
    if(cached&&(!saved||Date.parse(cached.source_at)>Date.parse(saved.source_at)||
      Date.parse(cached.source_at)===Date.parse(saved.source_at)&&Date.parse(cached.observed_at)>Date.parse(saved.observed_at)))quote=cached;
    if(!quote){if(refreshingQuotes.has(key))return {identity:selected.identity,ticker_health:'UNAVAILABLE',refreshing:true};return data?.fallback?{ticker_health:'RETRIEVAL FAILED'}:null;}
    return {...quote,ticker_health:quote.availability,ticker_observed_at:quote.source_at,
      ticker_expires_at:quote.expires_at,refreshing:refreshingQuotes.has(key),
      evidence:{ticker:{source:quote.source,observed_at:quote.observed_at}}};
  }
  let quoteExpiryTimer;
  function clearQuoteExpiry(){clearTimeout(quoteExpiryTimer);}
  const valueTone = n => n>0?'aa-positive':n<0?'aa-negative':'';
  function paintHeaderQuote(quote) {
    if(!banner)return;
    banner.querySelector('.aa-header-quote')?.remove();
    const summary=node('div',undefined,'aa-header-quote');
    const price=quote?.price, change=quote?.change_24h_pct;
    const expiry=Date.parse(quote?.ticker_expires_at);
    const remaining=expiry-Date.now();
    const state=remaining<=0?'STALE':quote?.ticker_health||(quote?'UNKNOWN':'UNAVAILABLE');
    const current=currentQuote(quote),hasQuote=Number.isFinite(Number(price))&&Number(price)>0&&Number.isFinite(Date.parse(quote?.ticker_observed_at));
    if(hasQuote){
      const value=node('strong',fmtPrice(price),'aa-quote-price');
      value.append(node('small',' USDT'));
      summary.append(node('span','Last traded','aa-quote-label'),value);
    }else summary.append(node('span',quote?.refreshing?'Refreshing quote...':state==='RETRIEVAL FAILED'?'Quote refresh failed':'Price unavailable','aa-quote-unavailable'));
    if(hasQuote&&Number.isFinite(change))summary.append(node('span',(change>0?'+':'')+fmtPercent(change)+'% / 24h','aa-quote-change '+valueTone(change)));
    banner.insertBefore(summary,banner.lastElementChild);
    if(current&&quote?.ticker_health==='AVAILABLE'&&!quote?.refreshing)return;
    const label=state==='STALE'||state==='CURRENT'?'Quote freshness':'Quote feed';
    const status=node('span',quote?.refreshing?'Refreshing \u00b7 '+state:label+' \u00b7 '+(state==='AVAILABLE'?'UNKNOWN':state),'aa-quote-state');
    status.dataset.quoteState=state;
    summary.append(status);
  }
  function paintQuoteDetails(body,quote){
    if(body&&quote){
      const existing=body.querySelector('.aa-market');
      const market=existing||node('details',undefined,'aa-market');
      market.replaceChildren(node('summary','Market data details'),pairs([
        ['Instrument',quote.identity?[quote.identity.exchange,quote.identity.instrument_id,quote.identity.instrument_type].join(' \u00b7 '):'UNAVAILABLE'],
        ['Price basis','Last traded'],['Last traded price',fmtPrice(quote.price)+' USDT'],
        ['Mark price',Number.isFinite(Number(quote.mark_price))&&Number(quote.mark_price)>0?fmtPrice(Number(quote.mark_price))+' USDT':'UNAVAILABLE'],
        ['Source',quote.evidence?.ticker?.source||'UNKNOWN'],['Source timestamp',time(quote.ticker_observed_at)],
        ['Observed at',time(quote.evidence?.ticker?.observed_at)],['Expiry',time(quote.ticker_expires_at)],
        ['Feed health',Date.parse(quote.ticker_expires_at)<=Date.now()?'STALE':quote.ticker_health||'UNKNOWN']
      ]));
      if(!existing)body.prepend(market);
    }
  }
  function paintMarketFrames(target,a){
    target.replaceChildren(node('h3','Saved market frames'));
    const available=[],missing=[];
    frames.forEach(tf=>{const f=object(a.market_frames?.[tf]);
      if(!['CURRENT','STALE'].includes(f.state)){missing.push(tf);return;}
      available.push(pairs([[tf+' state',f.state],['Direction',f.direction],['Momentum',f.momentum],['Return (%)',f.return_pct],['Source',f.source],['Source timestamp',time(f.source_at||f.evaluated_at)],['Observed at',time(f.observed_at)],['Expiry',time(f.expires_at)]]));
    });
    if(available.length)target.append(...available);
    if(missing.length)target.append(node('p',available.length?`No saved market frame for ${missing.join(', ')}.`:'No saved market frames are available for this asset.','aa-note'));
  }
  function memoryUnavailableReason(memory){
    const state=object(memory.diagnostics).status||memory.state;
    if(state==='TOOL_NOT_REQUESTED')return 'SOL did not request optional asset research; no historical record is inferred.';
    if(state==='FAILED_WRITE')return 'SOL research ran, but its record could not be saved.';
    if(state==='EXPIRED_RECORDS'||memory.state==='STALE')return 'Retained SOL research exists, but it has expired.';
    if(state==='INVALID_RECORDS')return 'The saved SOL research record failed validation.';
    return 'No valid retained Asset Research Memory record is available.';
  }
  function paintResearchMemory(target,memory){
    const records=array(memory.rows);target.replaceChildren(node('h3','Asset Research Memory'));
    if(!records.length){target.append(node('p',memoryUnavailableReason(memory),'aa-note'));return;}
    target.append(pairs([['Saved records',records.length],['Latest record',time(memory.observed_at)],['Source identity',memory.identity?.exchange&&memory.identity?.instrument_id&&memory.identity?.instrument_type?[memory.identity.exchange,memory.identity.instrument_id,memory.identity.instrument_type].join(' · '):'UNAVAILABLE']]));
    records.forEach(row=>{const details=node('details',undefined,'aa-evidence');details.append(node('summary',`${row.topic||'Research'} · ${row.freshness||'UNAVAILABLE'} · ${time(row.observed_at)}`),pairs([['Topic',row.topic],['Timeframe',row.timeframe],['Source',row.source],['Observed at',time(row.observed_at)],['Expires at',time(row.expires_at)],['Freshness',row.freshness],['Saved facts',row.facts]]));target.append(details);});
  }
  async function renderOverview(body,a){
    const version=++overviewVersion,symbol=a.identity.instrument_id;
    paintQuoteDetails(body,savedQuote(symbol));
    const positionSummary=node('div',undefined,'aa-position-summary');
    positionSummary.hidden=true;
    const layout=node('div',undefined,'aa-overview-grid'),chartSection=section('Price chart'),positionSection=section('Open position');
    chartSection.classList.add('aa-chart-panel');
    const chart=node('div',undefined,'aa-chart');chart.append(node('p','Loading candle data...','aa-note'));
    const controls=node('div',undefined,'aa-timeframes');
    controls.setAttribute('role','group');controls.setAttribute('aria-label','Chart timeframe');
    [['15','15m'],['60','1h'],['240','4h']].forEach(([tf,label])=>{const b=node('button',label);b.type='button';b.setAttribute('aria-pressed',String(chartFrame===tf));b.addEventListener('click',()=>{if(chartFrame===tf)return;chartFrame=tf;controls.querySelectorAll('button').forEach(button=>button.setAttribute('aria-pressed',String(button===b)));loadCandles();});controls.append(b);});
    chartSection.append(controls,chart);
    const pos=node('div','Loading position data...','aa-note');positionSection.append(pos);layout.append(chartSection,positionSection);
    body.append(positionSummary,layout);
    const frameSection=section('Saved market frames');frameSection.id='aa-market-frames';paintMarketFrames(frameSection,a);
    body.append(frameSection);
    const memory=object(data?.asset_research_memory?.[symbol]), memorySection=section('Asset Research Memory');memorySection.id='aa-research-memory';
    paintResearchMemory(memorySection,memory);
    body.append(memorySection);
    const canonical=node('details',undefined,'aa-evidence');canonical.append(node('summary','Canonical backend observations'),node('pre',JSON.stringify(data?.canonical_observations||{status:'UNAVAILABLE'},null,2),'aa-technical-json'));body.append(canonical);
    let p, inventoryAsOf=0, candleData=null, candleFrame=null, chartWidth=0, chartHeight=0;
    const timeframeLabel = frame => ({'15':'15m','60':'1h','240':'4h'})[frame] || frame;
    const paintChart = () => {
      chartWidth=chart.clientWidth;chartHeight=chart.clientHeight;
      drawCandles(chart,candleData.candles,p,timeframeLabel(candleFrame));
      chartSection.querySelector('h3').textContent=freshness(candleData)==='STALE'?'Price chart · STALE':'Price chart';
    };
    chartObserver=new ResizeObserver(()=>{
      if(candleData&&candleFrame===chartFrame&&(chartWidth!==chart.clientWidth||chartHeight!==chart.clientHeight))paintChart();
    });
    chartObserver.observe(chart);
    const isCurrentOverview=()=>version===overviewVersion&&panel.isConnected&&!panel.hidden&&activeTab===0&&
      selected?.identity?.exchange===a.identity.exchange&&selected?.identity?.instrument_id===symbol&&
      selected?.identity?.instrument_type===a.identity.instrument_type;
    const loadCandles=async()=>{
      const frame=chartFrame,label=timeframeLabel(frame);
      candleData=null;
      chartSection.querySelector('h3').textContent='Price chart';
      chart.replaceChildren(node('p','Loading candle data...','aa-note'));
      try {
        const url=API+'asset-candles/'+encodeURIComponent(symbol)+'?interval='+encodeURIComponent(frame);
        const response=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(10000)});
        if(!response.ok)throw Error('candles');
        const saved=await response.json();
        if(saved.version!=='asset-candles-read-v1'||!['CURRENT','STALE'].includes(saved.state)||
          saved.identity?.instrument_id!==symbol||saved.timeframe!==label||!Array.isArray(saved.candles))throw Error('candles');
        if(!isCurrentOverview()||frame!==chartFrame)return;
        candleData=saved;candleFrame=frame;paintChart();
      } catch {
        if(isCurrentOverview()&&frame===chartFrame){candleData=null;drawCandles(chart,[],p,label);}
      }
    };
    async function loadPosition(){
      let inventory=null;
      try {
        const response=await fetch(API+'live',{cache:'no-store',signal:AbortSignal.timeout(10000)});
        if(!response.ok)throw Error('live_inventory_unavailable');
        const snapshot=await response.json(),source=snapshot?.open_positions;
        const observed=Date.parse(source?.as_of),expires=Date.parse(source?.expires_at);
        if(snapshot.version!=='live-read-api-v1'||snapshot.mode!=='bybit_live'||source?.availability!=='AVAILABLE'||
          source.inventory_availability!=='AVAILABLE'||source.verified_inventory!==true||!Array.isArray(source.items)||
          !Number.isFinite(observed)||observed>Date.now()||!Number.isFinite(expires)||expires<=Date.now()||expires<=observed)
          throw Error('live_inventory_not_verified');
        inventory=source;
      } catch {}
      if(!isCurrentOverview())return;
      if(inventory&&Date.parse(inventory.as_of)<inventoryAsOf)return;
      if(inventory){
        inventoryAsOf=Date.parse(inventory.as_of);
        const matches=inventory.items.filter(row=>row.exchange===a.identity.exchange&&row.symbol===symbol&&
          (!row.identity||['exchange','instrument_id','instrument_type'].every(k=>row.identity[k]===a.identity[k]))&&
          (!row.instrument_type||row.instrument_type===a.identity.instrument_type));
        p=matches[0]||null;
        if(p)p={...p,inventory_as_of:inventory.as_of};
        positionSummary.replaceChildren();
        if(!p){pos.textContent='NO OPEN POSITION';pos.dataset.inventoryState='AVAILABLE';positionSummary.hidden=true;}
        else {
          const financials=p.financials||{},protection=p.protection||{},activeStop=protection.active_stop??protection.original_stop;
          const markExpires=Date.parse(p.mark_expires_at),markObserved=Date.parse(p.mark_observed_at);
          const fresh=p.availability==='AVAILABLE'&&Number.isFinite(markObserved)&&markObserved<=Date.now()&&
            Number.isFinite(markExpires)&&markExpires>Date.now()&&markExpires>markObserved;
          const numeric=v=>v===null||v===undefined||v===''?null:Number.isFinite(Number(v))?Number(v):null;
          const opened=Date.parse(p.entered_at),elapsed=Number.isFinite(opened)?Math.max(0,Date.now()-opened):null;
          const duration=elapsed===null?'Unavailable':`${Math.floor(elapsed/3600000)}h ${Math.floor(elapsed%3600000/60000)}m`;
          const pnl=fresh?(numeric(financials.estimated_net_pnl_usdt)??numeric(p.unrealized_pnl)):null;
          positionSummary.append(node('strong','Open position'),node('span',p.side,'aa-position-side '+tone(p.side)));
          if(numeric(p.leverage)!==null)positionSummary.append(node('span',p.leverage+'× leverage'));
          if(numeric(p.entry_price)!==null)positionSummary.append(node('span','Entry '+fmtPrice(numeric(p.entry_price))+' USDT'));
          positionSummary.append(node('span',pnl===null?'Unrealised P/L unavailable':'Unrealised P/L '+fmtMoney(pnl),valueTone(pnl)));
          positionSummary.hidden=false;
          const dynamic=p.dynamic_take_profit,targetState=object(p.dynamic_take_profit_state);
          const target=numeric(targetState.target??(dynamic&&typeof dynamic==='object'?(dynamic.target??dynamic.price):dynamic));
          const targetStatus=targetState.state==='EXCHANGE_CONFIRMED_TARGET'&&target!==null?`${fmtPrice(target)} USDT · Bybit confirmed`
            :targetState.state==='PENDING_EXCHANGE_CONFIRMATION'?'Pending Bybit confirmation'
            :targetState.state==='DISABLED'?'Dynamic take profit disabled'
            :targetState.state==='ENABLED_NOT_ARMED'?'Enabled · no exchange target armed':'Dynamic take-profit state unavailable';
          const roi=fresh&&numeric(financials.estimated_net_return_pct)!==null?numeric(financials.estimated_net_return_pct).toFixed(2)+'%'
            :fresh&&numeric(financials.margin_used_usdt)>0&&numeric(p.unrealized_pnl)!==null?(numeric(p.unrealized_pnl)/numeric(financials.margin_used_usdt)*100).toFixed(2)+'%':'Unavailable';
          pos.dataset.inventoryState='AVAILABLE';pos.className='aa-position-card';
          pos.replaceChildren(node('h4',`OPEN ${p.side} · ${numeric(p.leverage)!==null?p.leverage+'×':'Leverage unavailable'}${fresh?'':' · STALE'}`),
            pairs([['Size',numeric(financials.position_notional_usdt)===null?'Unavailable':fmtMoney(numeric(financials.position_notional_usdt))],
              ['Entry',numeric(p.entry_price)===null?'Unavailable':fmtPrice(numeric(p.entry_price))+' USDT'],
              ['Mark price',fresh&&numeric(p.current_mark)!==null?fmtPrice(numeric(p.current_mark))+' USDT':'STALE / unavailable'],
              ['Mark observed',time(p.mark_observed_at)],['Position origin',p.entry_authority||'UNAVAILABLE'],
              ['Stop loss',numeric(activeStop)===null?'Unavailable':fmtPrice(numeric(activeStop))+' USDT'],['Take profit',targetStatus],
              ['Unrealised P/L',pnl===null?'Unavailable':fmtMoney(pnl)],['ROI',roi],['Duration',duration]],'aa-fields'));
        }
      } else {
        pos.dataset.inventoryState='UNAVAILABLE';
        if(p) {
          pos.querySelector('h4')?.replaceChildren(document.createTextNode(
            `OPEN ${p.side} · ${p.leverage||'Leverage unavailable'} · STALE`));
          pos.querySelector('.aa-position-stale')?.remove();
          pos.append(node('p','Position data unavailable · Last verified position retained as stale','aa-position-stale'));
          positionSummary.replaceChildren(node('strong','Last verified position · STALE'),
            node('span',p.side,'aa-position-side '+tone(p.side)),
            node('span','Inventory observed '+time(p.inventory_as_of)));
          positionSummary.hidden=false;
        } else {pos.textContent='POSITION DATA UNAVAILABLE';positionSummary.hidden=true;}
      }
    if(candleData&&candleFrame===chartFrame)paintChart();
    }
    loadCandles();loadPosition();positionRefreshTimer=setInterval(loadPosition,30000);
  }
  function refreshOverviewResearch(a) {
    const frameSection=detail.querySelector('#aa-market-frames'), memorySection=detail.querySelector('#aa-research-memory');
    if(frameSection)paintMarketFrames(frameSection,a);
    if(memorySection){
      const symbol=a.identity.instrument_id,memory=object(data?.asset_research_memory?.[symbol]);
      paintResearchMemory(memorySection,memory);
    }
  }
  function renderDetail() {
    clearInterval(positionRefreshTimer);chartObserver?.disconnect();
    detail.replaceChildren();const body=node('div');body.id=tabPanelId;body.setAttribute('role','tabpanel');body.setAttribute('aria-labelledby',idPrefix+'aa-tab-'+activeTab);body.tabIndex=0;detail.append(body);
    const a=selected,row=a.selection,assessment=object(a.selection_assessment);if(activeTab!==0)overviewVersion++;
    paintHeaderQuote(savedQuote(a.identity.instrument_id));
    if(activeTab===0){
      renderOverview(body,a);
    } else if(activeTab===1){
      body.append(node('p','Saved technical assessments retain their source time; stale values are labelled and never treated as current.','aa-note'));
      const labels={'15m':'15m — Short-Term','1h':'1h — Medium-Term','4h':'4h — Higher-Timeframe'};
      const present=entries=>entries.filter(([,v])=>v!==undefined&&v!==null&&v!==''&&(!Array.isArray(v)||v.length));
      const hasSavedTechnical=frames.some(tf=>a.technical?.[tf]?.status==='ASSESSED'
        &&Number.isFinite(Date.parse(a.technical[tf].evaluated_at))&&Date.parse(a.technical[tf].evaluated_at)<=Date.now());
      if(!hasSavedTechnical)body.append(node('p','No retained 15m, 1h or 4h technical assessment is available for this asset.','aa-note'));
      else frames.forEach(tf=>{
        const f=object(a.technical?.[tf]), original=object(f.recorded_payload), params=object(f.parameters);
        const block=section(labels[tf]);block.classList.add('aa-technical-frame');
        const expiry=Date.parse(f.expires_at), assessedAt=Date.parse(f.evaluated_at);
        if(f.status!=='ASSESSED'||!Number.isFinite(assessedAt)||assessedAt>Date.now()){
          block.append(node('p',f.state==='STALE'?'STALE · saved technical assessment':'UNAVAILABLE · no saved technical assessment','aa-note'));
          if(f.evaluated_at||f.timestamp)block.append(node('p','Last update: '+time(f.evaluated_at||f.timestamp),'aa-technical-stamp'));
          body.append(block);return;
        }
        const state=f.state==='STALE'||!Number.isFinite(expiry)||Date.now()>=expiry?'STALE':'CURRENT', exact=false;
        block.append(node('p',state==='CURRENT'?'Current validated technical assessment':'STALE · saved technical assessment; values are historical','aa-note'),
          node('p','Last assessed '+time(f.evaluated_at),'aa-technical-stamp'));
        const signals=node('div',undefined,'aa-technical-signals');
        present([['Direction',f.direction],['Trend',f.trend],['Momentum',f.momentum]]).forEach(([k,v])=>{
          const item=node('span');item.append(node('small',k),badge(value(v),v));signals.append(item);
        });block.append(signals);
        const indicatorLabels={close:'Closing price',ema_fast:params.ema_fast?`EMA${params.ema_fast}`:'Fast EMA',ema_slow:params.ema_slow?`EMA${params.ema_slow}`:'Slow EMA',rsi:params.rsi_period?`RSI${params.rsi_period}`:'RSI',atr:params.atr_period?`ATR${params.atr_period}`:'ATR',atr_pct:'ATR (%)',distance_from_fast_ema_pct:'Distance from fast EMA (%)'};
        block.append(pairs(present(Object.entries(object(f.indicators))).map(([k,v])=>[indicatorLabels[k]||k,v]),'aa-fields aa-indicators'));
        const early=object(object(f.recorded_payload).early_breakout||object(f.early_breakout));
        if(tf==='1h'||tf==='15m'){
          const div=object(early.divergence), compression=object(early.compression), breakout=object(early.breakout);
          const earlyFields=tf==='1h' ? [['1h RSI divergence',div.status||'UNAVAILABLE'],['Divergence direction',div.direction||'UNAVAILABLE'],['Signal age (closed bars)',div.age_bars??'UNAVAILABLE']] : [['15m volatility compression',compression.flag===true?'YES':compression.flag===false?'NO':'UNAVAILABLE'],['Bandwidth (%)',compression.bandwidth_pct??'UNAVAILABLE'],['Historical median bandwidth (%)',compression.historical_median_pct??'UNAVAILABLE'],['Nearest breakout direction',breakout.direction||'UNAVAILABLE'],['Breakout level',breakout.level??'UNAVAILABLE'],['Distance to breakout (%)',breakout.distance_pct??'UNAVAILABLE']];
          const earlyBlock=section('Early breakout evidence');earlyBlock.append(pairs(earlyFields,'aa-fields aa-indicators'),node('p','Same saved technical evidence supplied to AI. Freshness follows this frame: '+state+'.','aa-technical-stamp'));block.append(earlyBlock);
        }

        const sides=node('div',undefined,'aa-technical-sides');
        ['LONG','SHORT'].forEach(side=>{
          const saved=object(f.sides?.[side]||f[side]);if(!Object.keys(saved).length)return;
          const group=node('div');group.append(node('strong',side,tone(side)));
          if(saved.condition!==undefined)group.append(node('p',value(saved.condition),tone(saved.condition)));
          if(array(saved.warnings).length)group.append(list(saved.warnings));
          const other=Object.entries(saved).filter(([k])=>!['condition','warnings'].includes(k));if(other.length)group.append(pairs(present(other)));
          sides.append(group);
        });block.append(sides);
        if(array(original.reasons).length)block.append(list(original.reasons));
        const assessed=asTime(f.evaluated_at||f.timestamp), age=Number.isFinite(assessed)?Math.max(0,Math.floor((Date.now()-assessed)/1000)):null;
        block.append(pairs(present([['Source candle',f.timestamp?time(f.timestamp):null],['Source at',f.source_at?time(f.source_at):null],['Observed at',f.observed_at?time(f.observed_at):null],['Original expiry',f.expires_at?time(f.expires_at):null],['Assessment age',age===null?null:`${age} seconds`],['Decision request',exact?f.request_key:null],['Freshness',state]])));
        const details=node('details',undefined,'aa-evidence');details.append(node('summary','Validated evidence & additional fields'),node('pre',JSON.stringify(Object.keys(original).length?original:f,null,2),'aa-technical-json'));block.append(details);body.append(block);
      });
    } else if(activeTab===2){
      const themeHost=node('section');
      body.append(themeHost);
      if(window.EvolvingIntelligence)window.EvolvingIntelligence.mount(themeHost,{asset:row.symbol});
      else themeHost.append(node('p','Saved news themes are unavailable.'));
    } else if(activeTab===3){
      body.classList.add('aa-sol-tab');
      body.append(node('p','These are retained AI assessments and position reviews. Current market conditions are shown under Overview and Technical Analysis.','aa-note'));
      const records=array(a.sol?.records).map(d=>({...d,activity_type:'ENTRY'}));
      const planKey=typeof planContext?.request_key==='string'&&/^[a-f0-9]{64}$/.test(planContext.request_key)?planContext.request_key:null;
      const original=planContext?.originating_decision;
      // Only a persisted request key plus asset and direction may attach a plan receipt.
      if(planKey&&original?.request_key===planKey&&original.symbol===a.identity.instrument_id&&original.decision===planContext.side&&original.assessment_completed===true&&!records.some(d=>d.request_key===planKey))records.push({...original,activity_type:'ENTRY'});
      const reviews=array(a.position_reviews).map(d=>({...d,activity_type:'POSITION_REVIEW'}));
      const activity=[...records,...reviews].filter(d=>asTime(d.timestamp)>-Infinity).sort((x,y)=>asTime(y.timestamp)-asTime(x.timestamp));
      const decisionName=d=>String(d.decision||d.status||'').toUpperCase();
      const typeName=d=>d.activity_type==='ENTRY'?'Entry Decision':'Position Management';
      const reasoning=d=>d.reasoning||d.recorded_reasoning||'Recorded reasoning is unavailable.';
      const reasoningBox=text=>{
        const box=document.createElement('div');box.className='aa-reasoning';
        const source=String(text??'');
        const segments=typeof Intl.Segmenter==='function'
          ? Array.from(new Intl.Segmenter(undefined,{granularity:'sentence'}).segment(source),part=>part.segment)
          : [source];
        segments.forEach(segment=>{const line=document.createElement('span');line.textContent=segment;box.append(line);});
        return box;
      };
      const latest=activity[0];
      const matched=planKey?activity.find(d=>d.activity_type==='ENTRY'&&d.request_key===planKey&&d.decision===planContext.side):null;
      const markPlan=(card,d)=>{if(d!==matched)return;card.classList.add('aa-plan-origin');const label=node('span','Originating AI decision for selected plan','aa-plan-origin-label');const summary=card.querySelector(':scope > summary');if(summary)summary.append(label);else card.prepend(label);};
      if(planContext){
        const context=section('Selected conditional entry plan',node('p',`${row.symbol.replace(/USDT$/,'')} \u00b7 ${value(planContext.side)} \u00b7 ${value(planContext.status)}`,'aa-note'),node('p',planContext.status==='CLAIMED'?'Entry processing started; this plan does not confirm a fill.':'Awaiting entry confirmation; this plan is not an executed position.','aa-note'));
        context.classList.add('aa-plan-context');
        const condition={WAIT_FOR_PULLBACK:'Pullback, then 5-minute entry confirmation',WAIT_FOR_BREAKOUT:'5-minute breakout confirmation',TRADE_NOW:'Immediate entry proposed'}[planContext.action];
        const planDetails=[['Entry condition',condition],['Plan created',planContext.created_at&&time(planContext.created_at)],['Last candle checked',planContext.last_candle_at&&time(planContext.last_candle_at)],['Plan expires',planContext.expires_at&&time(planContext.expires_at)]].filter(([,v])=>v);
        if(planDetails.length)context.append(pairs(planDetails));
        context.append(node('p',matched?(matched===latest?'The latest AI decision above originated this plan.':'The originating AI decision is highlighted in Previous AI Decisions.') :planKey?'Original AI decision unavailable in the returned records. Normal decision history remains available; the latest decision is not assumed to belong to this plan.':'Original AI decision unavailable: this plan has no reliable saved decision reference. Normal decision history remains available.','aa-plan-link-status'));
        body.append(context);
      }
      body.append(section('LATEST AI TRADING DECISION',latest?(()=>{
        const card=node('div',undefined,'aa-decision-card');
        card.append(node('div',undefined,'aa-decision-heading'));
        card.firstChild.append(badge(decisionName(latest)||'UNKNOWN',decisionName(latest)),node('span',typeName(latest),'aa-type-badge'));
        const stamp=node('time',time(latest.timestamp),'aa-sol-timestamp');stamp.dateTime=latest.timestamp;card.append(stamp);
        card.append(node('p','Retained SOL assessment · recorded at the time shown','aa-note'));
        const directions=node('div',undefined,'aa-sol-directions'),saved=object(object(latest.decision_input).snapshot).evidence;
        ['5m','15m','1h','4h'].forEach(tf=>{const evidence=object(object(saved)['technical.'+tf]),dir=object(evidence.data).direction,arrow={UP:'\u2191',BULLISH:'\u2191',DOWN:'\u2193',BEARISH:'\u2193',FLAT:'\u2192',NEUTRAL:'\u2192',MIXED:'\u2194'}[dir];if(arrow){const indicator=node('span',`${tf} ${arrow} ${dir}`,tone(dir));indicator.title='Recorded decision-time direction - '+value(evidence.state);directions.append(indicator);}});
        if(directions.childElementCount)card.append(directions);
        if(latest.execution)card.append(node('p',`Recorded outcome: ${value(latest.execution)}`,'aa-outcome'));
        card.append(reasoningBox(reasoning(latest)));
        const technical=node('details',undefined,'aa-technical-details'),risk=object(latest.risk);technical.append(node('summary','Decision assessment details'),pairs([['Confidence',latest.confidence],['Model',latest.model],['Proposed leverage',risk.leverage],['Proposed stop',risk.stop_loss],['Proposed target',risk.take_profit],['Position size',risk.position_size],['Position ID',latest.position_id],['Correlation ID',latest.request_key],['Cycle',latest.cycle_started_at],['Evidence references',array(latest.evidence_refs).join(', ')],['Record source',latest.source],['Blocking reason',[...array(latest.rejection),latest.error].filter(Boolean).join(', ')]].filter(([,v])=>v!==undefined&&v!=='')));const group=node('div',undefined,'aa-sol-evidence');group.append(technical,decisionEvidence(latest));card.append(group);markPlan(card,latest);return card;
      })():node('p','No AI decision or position review has been recorded for this asset.','aa-note')));
      if(planContext)body.append(body.firstChild);
      body.append(section('RESEARCH STATUS'));body.lastChild.classList.add('aa-sol-research');
      const statusPanel=body.lastChild;
      if(a.historical_only)statusPanel.append(badge('BYBIT LIVE TRADE HISTORY','HISTORICAL'),node('p','No current Bybit Live position or market card is attached. Retained live trade and decision records remain available.','aa-note'));
      else {
        const current=object(a.sol?.current_selection),currentDecision=object(a.sol?.current);
        const evaluated=current.status==='EVALUATED'&&currentDecision.decision;
        statusPanel.append(badge(current.status==='NO_CURRENT_SELECTION'?'NO CURRENT LIVE DECISION':evaluated?'Saved Bybit Live decision':'Bybit Live decision unavailable',evaluated?currentDecision.decision:'NOT_SELECTED'));
        statusPanel.append(node('p',current.status==='NO_CURRENT_SELECTION'?'No saved current Bybit Live decision is available. Historical live activity remains available.':evaluated?`${value(currentDecision.decision)} · ${time(currentDecision.timestamp)}`:current.status==='CORRELATION_UNAVAILABLE'?'The retained Bybit Live decision could not be matched reliably. No current decision is inferred.':'No current Bybit Live decision is recorded. Historical live activity remains available.','aa-note'));
        // Suppress the paragraph only when the saved entry identity and displayed reasoning agree.
        const repeatsLatest=latest?.activity_type==='ENTRY'&&latest.request_key
          && latest.request_key===currentDecision.request_key
          && latest.decision===currentDecision.decision
          && reasoning(latest)===reasoning(currentDecision);
        if(evaluated&&!repeatsLatest)statusPanel.append(reasoningBox(reasoning(currentDecision)));
      }
      body.append(node('p','AI decisions are recommendations; conditional entry plans await confirmation. OPENED records a position opening, not a pending plan or proof that a position is still open. See Open Positions and Trade History for recorded Bybit Live execution.','aa-note'));
      const previous=activity.slice(1);
      body.append(section('Previous AI Decisions',previous.length?node('div',undefined,'aa-decision-list'):node('p','No earlier recorded AI decisions are available.','aa-note')));
      const decisionList=body.lastChild.querySelector('.aa-decision-list');
      if(decisionList)previous.forEach(d=>{const item=node('details',undefined,'aa-decision-row');const summary=node('summary');summary.append(node('time',time(d.timestamp)),badge(decisionName(d)||'UNKNOWN',decisionName(d)),node('span',typeName(d),'aa-type-badge'));if(d.execution)summary.append(node('span',value(d.execution),'aa-sol-execution'));item.append(summary);item.append(node('p',d.execution?`Recorded outcome: ${value(d.execution)}`:'Recorded outcome unavailable.','aa-outcome'),reasoningBox(reasoning(d)));
        const ev=array(d.evidence_refs);if(ev.length)item.append(pairs([['Supporting evidence',ev.join(', ')]]));
        const risk=object(d.risk),technical=node('details',undefined,'aa-technical-details');technical.append(node('summary','Decision assessment details'),pairs([['Confidence',d.confidence],['Model',d.model],['Proposed leverage',risk.leverage],['Proposed stop',risk.stop_loss],['Proposed target',risk.take_profit],['Position size',risk.position_size],['Position ID',d.position_id],['Correlation ID',d.request_key],['Cycle',d.cycle_started_at],['Record source',d.source],['Blocking reason',[...array(d.rejection),d.error].filter(Boolean).join(', ')],['Stop loss',d.stop_loss],['Technical details',d.technical_details]].filter(([,v])=>v!==undefined&&v!=='')));item.append(technical,decisionEvidence(d));if(d===matched){item.open=true;markPlan(item,d);}decisionList.append(item);});
    } else {
      const events=[];const add=(timestamp,type,summary,details,kind='trade')=>{if(asTime(timestamp)>-Infinity)events.push({timestamp,type,summary,details,kind});};
      array(a.sol?.records).forEach(d=>add(d.timestamp,'AI recommendation',`${value(d.decision||d.status)} · entry recommendation`,[['Recorded outcome',d.execution],['Position ID',d.position_id],['Correlation ID',d.request_key],['Evidence references',array(d.evidence_refs).join(', ')]].filter(([,v])=>v!==undefined&&v!==''),'recommendation'));
      array(a.position_reviews).forEach(r=>add(r.timestamp,'Position review',`${value(r.decision)} · ${value(r.execution)}`,Object.entries(r).filter(([k,v])=>!['timestamp','decision','execution'].includes(k)&&v!==undefined&&v!==''),'management'));
      const tradeIds=new Set(array(a.trades).map(t=>t.id).filter(Boolean));
      array(a.positions).filter(p=>!p.id||!tradeIds.has(p.id)).forEach(p=>add(p.entered_at,'Bybit Live trade entry',`${value(p.side)} position opened`,Object.entries(p).filter(([k,v])=>!['entered_at'].includes(k)&&v!==undefined&&v!=='')));
      array(a.trades).forEach(t=>{
        const size=t.quantity??t.size;
        add(t.entered_at,'Bybit Live trade entry',`${value(t.side)}${size!==undefined&&size!==null&&size!==''?` · ${value(size)}`:''}`,Object.entries(t).filter(([k,v])=>!['entered_at','closed_at'].includes(k)&&v!==undefined&&v!==''));
        add(t.closed_at,'Bybit trade exit',`${value(t.side)} · realised P/L ${value(t.realized_pnl)} USDT${t.net_pnl!==undefined?` · net ${value(t.net_pnl)} USDT`:''}${t.exit_reason?` · ${value(t.exit_reason)}`:''}`,Object.entries(t).filter(([k,v])=>!['entered_at','closed_at'].includes(k)&&v!==''&&v!==undefined));
        [['stop_loss_adjusted_at','Stop-loss adjustment'],['stop_loss_updated_at','Stop-loss adjustment']].forEach(([key,label])=>add(t[key],label,`Recorded stop loss ${value(t.stop_loss)}`,Object.entries(t).filter(([k,v])=>!['entered_at','closed_at'].includes(k)&&v!==''&&v!==undefined)));
      });
      events.sort((x,y)=>asTime(y.timestamp)-asTime(x.timestamp));
      const listNode=node('div',undefined,'aa-trade-timeline');
      events.forEach(e=>{const item=node('details',undefined,'aa-trade-event '+e.kind),summary=node('summary');summary.append(node('time',time(e.timestamp)),node('span',e.type,'aa-type-badge'),node('strong',e.summary));item.append(summary);const content=node('div',undefined,'aa-trade-details');content.append(pairs([['Timestamp',time(e.timestamp)],['Event type',e.type],['Recorded outcome',e.type==='Bybit trade exit'?e.summary:e.kind==='management'?e.summary:'Not recorded']]),pairs(e.details));item.append(content);listNode.append(item);});
      body.append(section('Trade History',events.length?listNode:node('p','No timestamped Bybit Live trades or position activity are available for this asset.','aa-note')));
      body.append(node('p','AI recommendations, accepted position-management outcomes and executed Bybit Live trades are shown as separate recorded events. No relationship is inferred when the records do not contain an explicit link.','aa-note'));
    }
  }
  function renderHistory() {
    const history=object(data.history), items=array(history.items).slice(0,30);
    $('history-status').textContent=`${history.status||'NOT_RECORDED'} · ${history.explanation||'No historical Bybit Live trade history is exposed.'}`;
    const target=$('history');target.replaceChildren();if(!items.length)return;
    const table=node('table',undefined,'aa-history-table'),head=node('thead'),tr=node('tr');['Closed at (Brisbane)','Asset','Side','Rank','Record'].forEach(v=>tr.append(node('th',v)));head.append(tr);table.append(head);
    const body=node('tbody');items.slice(0,historyCount).forEach(v=>{const row=node('tr');[time(v.timestamp),v.symbol,v.side,'#'+value(v.rank),v.event].forEach((t,i)=>{const cell=node('td',value(t));if(i===1)cell.dataset.assetAnalysisSymbol=t;row.append(cell);});body.append(row);});table.append(body);const scroll=node('div',undefined,'aa-history-scroll');scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Retained selection records');scroll.append(table);target.append(scroll);
    if(items.length>historyCount){const more=node('button','Show more retained records','aa-history-more');more.type='button';more.addEventListener('click',()=>{historyCount=Math.min(30,historyCount+10);renderHistory();});target.append(more);}
    target.append(node('p',`Showing ${Math.min(historyCount,items.length)} of ${items.length} returned records (maximum 30). Rank is not applicable to Bybit Live trade history.`,'aa-note'));
  }
  async function readEvidence(force=false, {includeLive=true}={}) {
    if(pendingEvidence)return pendingEvidence;
    if(!force&&cachedEvidence&&!cachedEvidence.fallback&&Date.now()-cachedAt<30000)return cachedEvidence;
    pendingEvidence=(async()=>{
      let response;
      try {response=await fetchJson('asset-analysis');if(response.version!=='asset-analysis-read-v1'||response.mode!=='bybit_live'||response.read_only!==true)throw Error('Invalid evidence contract');}
      catch {
        if(cachedEvidence)return cachedEvidence;
        if(!includeLive)throw Error('Saved analysis unavailable');
        response=fallback(await fetchJson('live'));
      }
      const servedAt=asTime(response.served_at);
      if(!Number.isFinite(servedAt)||(!response.fallback&&servedAt<evidenceAt)){
        if(cachedEvidence)return cachedEvidence;
        throw Error('Invalid evidence timestamp');
      }
      response.assets=array(response.assets).filter(validIdentity);
      const next=includeSavedIntelligence(includeUniverse(response));
      next.assets=next.assets.map(asset=>retainAssessments(asset,servedAt,!response.fallback));
      for(const [key,asset] of savedAssessments){
        if(!next.assets.some(row=>instrumentKey(row.identity)===key))next.assets.push(asset);
      }
      if(!response.fallback)evidenceAt=servedAt;
      cachedEvidence=next;cachedAt=Date.now();return cachedEvidence;
    })();
    try{return await pendingEvidence;}finally{pendingEvidence=null;}
  }
  async function refreshSelectedEvidence() {
    if(!selected||panel.hidden)return;
    if(activeTab===2){
      const host=detail.querySelector('.evolving-intelligence');
      if(host&&window.EvolvingIntelligence){
        const asset=selected.identity.instrument_id,scroll=detail.scrollTop;
        const expanded=[...host.querySelectorAll('.evolving-theme[open]')].map(item=>item.dataset.themeId);
        await window.EvolvingIntelligence.mount(host,{asset});
        for(const id of expanded){const item=[...host.querySelectorAll('.evolving-theme')].find(node=>node.dataset.themeId===id);if(item)item.open=true;}
        detail.scrollTop=scroll;
      }
      return;
    }
    const requested=key(selected), version=requestVersion;
    try {
      const refreshed=await readEvidence(true,{includeLive:false});
      if(version!==requestVersion||!selected||panel.hidden||key(selected)!==requested)return;
      const next=refreshed.assets.find(a=>key(a)===requested);
      if(!next)return;
      data=refreshed;selected=next;
      if(activeTab===0){refreshOverviewResearch(next);updateQuoteDisplay(savedQuote(next.identity.instrument_id));return;}
      const panelScroll=panel.scrollTop,detailScroll=detail.scrollTop;
      renderDetail();panel.scrollTop=panelScroll;detail.scrollTop=detailScroll;
    } catch { /* Retain the last saved view when a refresh is temporarily unavailable. */ }
  }
  let preparedEvidence, preparedAt;
  async function supportedInstruments() {
    // Use the same saved evidence for eligibility and the first popup open.
    const request=readEvidence();
    preparedEvidence=request;preparedAt=Date.now();
    try {
      const evidence=await request;
      return new Set(evidence.assets.map(asset=>asset.identity.instrument_id));
    } catch (error) {
      if(preparedEvidence===request)preparedEvidence=null;
      throw error;
    }
  }
  let requestVersion=0;
  function catalogueRecord(row) {
    if(!row||row.exchange!=='bybit'||row.instrument_type!=='linear_perpetual'||
      !/^[A-Z0-9]{1,30}USDT$/.test(row.instrument_id||'')||row.account_eligibility!=='NOT_ASSESSED')return null;
    const identity={exchange:row.exchange,instrument_id:row.instrument_id,instrument_type:row.instrument_type,
      asset_class:row.asset_class,base_asset:row.base_asset,name:row.name||null};
    return {identity,selection:{...identity,symbol:row.instrument_id,side:'UNSELECTED',rank:null,
      observed_at:row.catalogue_observed_at,source:'PUBLIC_SUPPORTED_ASSET_CATALOGUE'},
      trading_universe_member:true,catalogue_only:true,market:{source:'bybit',price:row.price,
        change_24h_pct:row.change_24h_pct,turnover_24h_usdt:row.turnover_24h_usdt,
        ticker_health:row.market_availability,ticker_observed_at:row.catalogue_source_at,
        ticker_expires_at:row.catalogue_valid_until,market_observed_at:row.catalogue_observed_at,frames:{}},
      market_frames:{},technical:{},technical_status:'UNAVAILABLE',luna:{status:'UNAVAILABLE'},
      sol:{status:'UNAVAILABLE',records:[]},positions_status:'UNAVAILABLE',trades_status:'UNAVAILABLE',
      positions:[],trades:[],position_reviews:[]};
  }
  async function showAsset(symbol,side,options={}) {
    const version=++requestVersion;
    clearQuoteExpiry();selected=null;activeTab=options.tab===3?3:0;planContext=null;renderTabs();paintBanner(symbol.replace(/USDT$/,''));panel.hidden=false;panel.setAttribute('aria-busy','true');
    try {
      const request=preparedEvidence&&Date.now()-preparedAt<30000?preparedEvidence:readEvidence();
      preparedEvidence=null;
      const evidence=await request;
      if(version!==requestVersion)return;
      data=evidence;
      const instrument=symbol.endsWith('USDT')?symbol:symbol+'USDT';
      const matches=data.assets.filter(a=>a.identity.instrument_id===instrument);
      let asset=matches.find(a=>a.selection.side===side)||matches[0];
      const catalogue=options.catalogueAsset?catalogueRecord(options.catalogueAsset):null;
      if(!asset&&catalogue)asset=catalogue;
      if(!asset){detail.replaceChildren(node('p',`UNAVAILABLE · No verified saved analysis record was returned for ${instrument}. No analysis has been inferred.`,'aa-note'));return;}
      if(catalogue&&!asset.catalogue_only)asset={...asset,identity:{...asset.identity,asset_class:catalogue.identity.asset_class,
        base_asset:catalogue.identity.base_asset,name:catalogue.identity.name}};
      open(asset,null,{...options,tab:activeTab});
    } catch {
      if(version===requestVersion&&options.catalogueAsset){
        data ||= {assets:[],trading_universe:{state:'UNAVAILABLE'},market_prices:{},history:{items:[],status:'UNAVAILABLE'}};
        const catalogue=catalogueRecord(options.catalogueAsset);
        if(catalogue)open(catalogue,null,{...options,tab:activeTab});
        else detail.replaceChildren(node('p','UNAVAILABLE · Bybit Live asset evidence could not be verified. Close and reopen to retry.','aa-note'));
      } else if(version===requestVersion)detail.replaceChildren(node('p','UNAVAILABLE · Bybit Live asset evidence could not be verified. Close and reopen to retry.','aa-note'));
    } finally {if(version===requestVersion)panel.setAttribute('aria-busy','false');}
  }
  function clear(keepContent=false){clearQuoteExpiry();clearInterval(positionRefreshTimer);clearInterval(evidenceRefreshTimer);chartObserver?.disconnect();requestVersion++;planContext=null;selected=null;if(!keepContent){tabs.replaceChildren();detail.replaceChildren();}panel.setAttribute('aria-busy','false');}
  async function load() {
    $('refresh').disabled=true;host.setAttribute('aria-busy','true');$('status').textContent='Loading Bybit Live evidence…';close();
    try {
      data=await readEvidence(true);historyCount=10;renderSummary();renderCards();renderHistory();
      const requested=new URLSearchParams(location.search).get('asset');
      if(requested){const match=data.assets.find(a=>a.identity.instrument_id===requested.toUpperCase()+'USDT'||a.identity.instrument_id===requested.toUpperCase());if(match)open(match,null);else $('status').textContent=`No verified Asset Analysis record is available for ${requested.toUpperCase()}.`;}
    } catch {
      data=null;$('status').textContent='UNAVAILABLE · Bybit Live evidence could not be verified.';host.replaceChildren(node('p','Refresh to retry. No analysis has been inferred.','aa-note'));$('summary').replaceChildren();$('evidence').replaceChildren(node('p','UNAVAILABLE · request failed or the saved selection contract was not returned.'));$('history-status').textContent='UNAVAILABLE · no retained history could be read.';$('history').replaceChildren();
    } finally {host.setAttribute('aria-busy','false');$('refresh').disabled=false;}
  }
  window.addEventListener('rrr-asset-display-names-updated',()=>{if(data&&host)renderCards();if(selected)paintBanner(selected.identity.instrument_id.replace(/USDT$/,''),selected);});
  if(host){$('close').addEventListener('click',close);panel.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();close();}});$('refresh').addEventListener('click',load);load();}
  return {showAsset,clear,supportedInstruments};
  }
  window.AssetAnalysis=Object.freeze({create});
  if(document.body.dataset.page==='asset-analysis')create(document);
})();
