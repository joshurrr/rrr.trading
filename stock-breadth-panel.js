'use strict';
(() => {
  const $=id=>document.getElementById(id);
  const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
  const stamp=v=>typeof v==='string'&&/(?:Z|[+-]\d\d:\d\d)$/.test(v)&&Number.isFinite(Date.parse(v))?Date.parse(v):null;
  const date=v=>stamp(v)===null?'unavailable':new Intl.DateTimeFormat('en-AU',{timeZone:'Australia/Brisbane',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hour12:true}).format(new Date(v))+' AEST';
  const fmt=(v,d=2)=>new Intl.NumberFormat('en-AU',{maximumFractionDigits:d}).format(v);
  function viewState(v,now){
    const source=stamp(v?.source_at),observed=stamp(v?.observed_at),expires=stamp(v?.expires_at);
    if(!v||!['CURRENT','STALE'].includes(v.state)||source===null||observed===null||expires===null||source>observed||observed>now+30000||expires<=source)return 'UNAVAILABLE';
    return v.state==='STALE'||now>=expires?'STALE':'CURRENT';
  }
  function breadthDirection({up,down}){
    const lead=Math.round((up-down)*100)/100;
    return lead>=10?'positive':lead<=-10?'negative':'neutral';
  }
  let retainedStock=null;
  function renderTickers(catalogue,fresh,history,now){
    const host=$('stock-tickers');
    if(!host)return;
    host.replaceChildren();
    for(const [symbol,name] of [['QQQ','Invesco QQQ (Nasdaq-100 ETF)'],['SPY','SPDR S&P 500 ETF']]){
      const asset=catalogue?.assets.find(a=>a.asset_class==='EQUITY_ETFS' &&
        [symbol+'USDT',symbol+'STOCKUSDT'].includes(a.instrument_id));
      const id=asset?.instrument_id,change=asset?.change_24h_pct;
      const card=node('article'),chart=node('div');
      card.className='home-market-card home-coin-card';
      card.dataset.symbol=symbol;
      card.dataset.state=!(asset?.price>0)?'UNAVAILABLE':fresh?'CURRENT':'STALE';
      card.dataset.tone=change>0?'positive':change<0?'negative':'neutral';
      const price=node('strong',asset?.price>0?fmt(asset.price,6)+' USDT':'Unavailable');
      price.style.setProperty('--price-length',price.textContent.length);
      const note=Number.isFinite(change)?(change>0?'+':'')+fmt(change)+'%':'Unavailable';
      chart.className='home-coin-sparkline';
      const points=id&&window.MarketVisuals.sparklinePoints(history?.[id],id.slice(0,-4),now);
      window.MarketVisuals.renderSparkline(chart,{label:symbol,history:points});
      card.append(node('h3',name+' · '+(id||symbol)),price,
        node('small','24h '+note+(points?'':' · Chart unavailable')),chart);
      host.append(card);
    }
    const breadth=node('article');
    breadth.id='stock-breadth-card';breadth.className='home-market-card stock-breadth-card';
    breadth.append(node('h3','24h Stock Breadth'),node('strong','Unavailable'),node('small','No verified breadth'));
    host.append(breadth);
  }
  function validCounts(f){
    return f&&['eligible','covered','advancing','declining','unchanged'].every(k=>Number.isInteger(f[k])&&f[k]>=0)&&
      f.covered>0&&f.covered<=f.eligible&&f.advancing+f.declining+f.unchanged===f.covered;
  }
  function renderIntervals(host,stock,state){
    if(!window.MarketVisuals)return 0;
    let available=0;
    for(const [key,label] of [['5m','5 Min'],['15m','15 Min'],['1h','1 Hour'],['4h','4 Hour']]){
      const f=stock?.frames?.[key];
      const data={label,state,warming:state==='CURRENT'&&f?.status==='WARMING_UP'};
      if(state==='CURRENT'&&validCounts(f)&&f.valid!==false&&
        ['AVAILABLE','PARTIAL'].includes(f.status??f.state??'AVAILABLE')&&
        stamp(f.baseline_at)!==null&&stamp(f.source_at)===stamp(stock.source_at)&&
        stamp(f.baseline_at)<stamp(f.source_at)){
        const up=100*f.advancing/f.covered,down=100*f.declining/f.covered;
        Object.assign(data,{up,down,neutral:100*f.unchanged/f.covered,missing:0,
          tone:breadthDirection({up,down}),covered:f.covered,tracked:f.eligible,
          sampled:true,baseline:f.baseline_at,source:stock.source_at});
        available++;
      }
      const card=window.MarketVisuals.renderTimeframe(data);
      if(data.sampled){
        card.title=label+' · Bybit stock perpetual ticker samples · '+date(f.baseline_at)+' to '+date(f.source_at);
        if(f.unknown_trade_time)card.append(node('small','Trade time unverified'));
        if(f.covered<f.eligible||f.status==='PARTIAL'||f.state==='PARTIAL')card.append(node('small','Partial coverage'));
      }
      host.append(card);
    }
    return available;
  }
  function renderStockPulse(incoming,now,catalogue,fresh,history){
    renderTickers(catalogue,fresh,history,now);
    const frame24=incoming?.frames?.['24h'];
    const validSource=incoming?.version==='bybit-stock-breadth-v1'&&incoming.universe==='bybit_listed_equity_perpetual_subset'&&
      viewState({...incoming,state:incoming.status==='STALE'?'STALE':'CURRENT'},now)!=='UNAVAILABLE'&&
      ['AVAILABLE','PARTIAL','STALE'].includes(incoming.status)&&frame24&&
      validCounts(frame24);
    if(validSource&&(!retainedStock||stamp(incoming.source_at)>=stamp(retainedStock.source_at)))retainedStock=incoming;
    const stock=retainedStock;
    const heading=$('home-pulse-daily-title'),total=$('home-pulse-daily'),coverage=$('home-pulse-coverage');
    if(heading)heading.textContent='24h Stock Perpetual Breadth';
    const source=$('home-pulse-source'),condition=$('home-pulse-condition'),title=$('home-pulse-condition-title');
    const note=$('home-pulse-condition-note'),frames=$('home-pulse-frames'),summary=$('home-pulse-summary');
    const frame=stock?.frames?.['24h'];
    const state=stock?viewState({...stock,state:stock.status==='STALE'?'STALE':'CURRENT'},now):'UNAVAILABLE';
    const top=$('stock-breadth-card');
    if(top){
      const value=top.querySelector('strong'), detail=top.querySelector('small');
      top.dataset.state=state;
      top.dataset.tone=state==='CURRENT'&&validCounts(frame)?breadthDirection({up:100*frame.advancing/frame.covered,down:100*frame.declining/frame.covered}):'neutral';
      value.textContent=state!=='UNAVAILABLE'&&validCounts(frame)?fmt(100*frame.advancing/frame.covered)+'% advancing':'Unavailable';
      detail.textContent=state!=='UNAVAILABLE'&&validCounts(frame)?frame.covered+'/'+frame.eligible+' covered · '+(state==='STALE'?'STALE':stock.status):'No verified breadth';
    }
    source.textContent=state==='UNAVAILABLE'?'Bybit stock source unavailable':'Bybit stock perpetuals · '+date(stock.source_at)+' · '+state;
    total.textContent='Unavailable';coverage.hidden=true;frames.replaceChildren();summary.replaceChildren();
    condition.dataset.tone='neutral';title.textContent='BYBIT-LISTED EQUITY SUBSET';
    note.textContent='Rolling 24h perpetual changes. Cash-equity market breadth is unavailable.';
    const available=renderIntervals(frames,stock,state);
    if(state==='UNAVAILABLE'){summary.append(node('li','Stock breadth unavailable'));return;}
    const direction=breadthDirection({up:100*frame.advancing/frame.covered,down:100*frame.declining/frame.covered});
    condition.dataset.tone=state==='STALE'?'neutral':direction==='neutral'?'mixed':direction;
    title.textContent=state==='STALE'?'Stock breadth stale':direction==='positive'?'Bullish stock perpetuals':direction==='negative'?'Bearish stock perpetuals':'Mixed stock perpetuals';
    note.textContent='24-hour Bybit-listed stock perpetual participation.'+(stock.status==='PARTIAL'||frame.covered<frame.eligible?' Coverage is limited.':'')+
      (available===4?'':available?' Partial intraday coverage.':' Intraday stock momentum is unavailable.');
    const percent=count=>fmt(100*count/frame.covered)+'%';
    const up=node('span',percent(frame.advancing)+' Advancing'),down=node('span',percent(frame.declining)+' Declining');
    up.className='home-breadth-up';down.className='home-breadth-down';
    total.replaceChildren(up,document.createTextNode(' / '),down);
    coverage.hidden=false;coverage.textContent=frame.covered+'/'+frame.eligible+' covered · '+percent(frame.unchanged)+' unchanged'+(state==='STALE'?' · STALE':stock.status==='PARTIAL'?' · PARTIAL':'');

    summary.append(node('li','US session · '+(stock.session?.state||'UNKNOWN')));
    const sectors=stock.sector_breadth;
    const sectorRows=['AVAILABLE','PARTIAL'].includes(sectors?.status)?Object.entries(sectors.by_sector||{}):[];
    summary.append(node('li','Sectors · '+(sectorRows.length?sectorRows.map(([name,row])=>
      name+' '+row.advancing+' up / '+row.declining+' down ('+row.covered+'/'+row.eligible+')').join(' · '):'Unavailable')));
    const ma=stock.moving_average;
    const maCurrent=ma&&['AVAILABLE','PARTIAL'].includes(ma.status)&&stamp(ma.expires_at)!==null&&now<stamp(ma.expires_at);
    summary.append(node('li',maCurrent?'1h MA'+ma.period+' · '+ma.above+'/'+ma.covered+' above':'Moving-average participation unavailable'));
  }
  window.StockBreadthPanel=Object.freeze({render:renderStockPulse});
})();
