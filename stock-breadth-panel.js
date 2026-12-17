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
  function renderStockPulse(incoming,now){
    const frame24=incoming?.frames?.['24h'];
    const validSource=incoming?.version==='bybit-stock-breadth-v1'&&incoming.universe==='bybit_listed_equity_perpetual_subset'&&
      viewState({...incoming,state:incoming.status==='STALE'?'STALE':'CURRENT'},now)!=='UNAVAILABLE'&&
      ['AVAILABLE','PARTIAL','STALE'].includes(incoming.status)&&frame24&&
      ['eligible','covered','advancing','declining','unchanged'].every(k=>Number.isInteger(frame24[k])&&frame24[k]>=0)&&
      frame24.covered>0&&frame24.covered<=frame24.eligible&&frame24.advancing+frame24.declining+frame24.unchanged===frame24.covered;
    if(validSource&&(!retainedStock||stamp(incoming.source_at)>=stamp(retainedStock.source_at)))retainedStock=incoming;
    const stock=retainedStock;
    const panel=$('home-market-pulse');
    if(panel)panel.dataset.view='stock';
    const heading=$('home-pulse-daily-title'),total=$('home-pulse-daily'),coverage=$('home-pulse-coverage');
    if(heading)heading.textContent='24h Stock Perpetual Breadth';
    const source=$('home-pulse-source'),condition=$('home-pulse-condition'),title=$('home-pulse-condition-title');
    const note=$('home-pulse-condition-note'),frames=$('home-pulse-frames'),summary=$('home-pulse-summary');
    const frame=stock?.frames?.['24h'];
    const valid=stock?.version==='bybit-stock-breadth-v1'&&stock.universe==='bybit_listed_equity_perpetual_subset'&&
      ['AVAILABLE','PARTIAL','STALE'].includes(stock.status)&&frame&&
      ['eligible','covered','advancing','declining','unchanged'].every(k=>Number.isInteger(frame[k])&&frame[k]>=0)&&
      frame.covered>0&&frame.covered<=frame.eligible&&frame.advancing+frame.declining+frame.unchanged===frame.covered;
    const state=valid?viewState({...stock,state:stock.status==='STALE'?'STALE':'CURRENT'},now):'UNAVAILABLE';
    source.textContent=state==='UNAVAILABLE'?'Bybit stock source unavailable':'Bybit stock perpetuals · '+date(stock.source_at)+' · '+state;
    total.textContent='Unavailable';coverage.hidden=true;frames.replaceChildren();summary.replaceChildren();
    condition.dataset.tone='neutral';title.textContent='BYBIT-LISTED EQUITY SUBSET';
    note.textContent='Rolling 24h perpetual changes. Cash-equity market breadth is unavailable.';
    if(state==='UNAVAILABLE'){summary.append(node('li','Stock breadth unavailable'));return;}
    const direction=breadthDirection({up:100*frame.advancing/frame.covered,down:100*frame.declining/frame.covered});
    condition.dataset.tone=state==='STALE'?'neutral':direction==='neutral'?'mixed':direction;
    title.textContent=state==='STALE'?'Stock breadth stale':direction==='positive'?'Bullish stock perpetuals':direction==='negative'?'Bearish stock perpetuals':'Mixed stock perpetuals';
    note.textContent='24-hour Bybit-listed stock perpetual participation.'+(stock.status==='PARTIAL'||frame.covered<frame.eligible?' Coverage is limited.':'')+
      ' Intraday stock momentum is unavailable.';
    const percent=count=>fmt(100*count/frame.covered)+'%';
    const up=node('span',percent(frame.advancing)+' Advancing'),down=node('span',percent(frame.declining)+' Declining');
    up.className='home-breadth-up';down.className='home-breadth-down';
    total.replaceChildren(up,document.createTextNode(' / '),down);
    coverage.hidden=false;coverage.textContent=frame.covered+'/'+frame.eligible+' covered · '+percent(frame.unchanged)+' unchanged'+(state==='STALE'?' · STALE':stock.status==='PARTIAL'?' · PARTIAL':'');
    const card=node('article');card.className='home-pulse-frame';
    card.append(node('h4','24h · Stock perpetuals'),node('strong',frame.advancing+' advancing · '+frame.declining+' declining · '+frame.unchanged+' unchanged'));
    const bar=node('div');bar.className='home-pulse-bar';bar.setAttribute('aria-hidden','true');
    for(const [kind,count] of [['up',frame.advancing],['down',frame.declining],['neutral',frame.unchanged],['missing',frame.eligible-frame.covered]]){
      const segment=node('span');segment.dataset.kind=kind;segment.style.flexBasis=100*count/frame.eligible+'%';bar.append(segment);
    }
    card.append(bar,node('small','Percentages use covered stocks · '+(stock.price_freshness||'UNKNOWN')+' trade-time freshness'));
    frames.append(card);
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
