'use strict';
((scope) => {
  const definitions = [
    ['crypto','CRYPTO',[]],
    ['equities','EQUITIES',[['stocks','Stocks','EQUITIES'],['etfs','ETFs','EQUITY_ETFS'],['indices','Indices','EQUITY_INDICES']]],
    ['commodities','COMMODITIES',[['precious-metals','Precious Metals','PRECIOUS_METALS'],['energy','Energy','ENERGY'],['industrial-metals','Industrial Metals','INDUSTRIAL_METALS']]],
    ['fx','FX',[['majors','Majors',null],['minors','Minors',null],['exotics','Exotics',null]]]
  ];
  const markets = Object.freeze(definitions.map(([id,label,sections]) => Object.freeze({
    id,label,visible:true,classes:Object.freeze(id==='crypto'?['CRYPTO']:id==='fx'?['FOREX']:sections.map(s=>s[2]).filter(Boolean)),
    sections:Object.freeze(sections.map(([id,label,cls])=>Object.freeze({id,label,cls})))
  })));
  const get = id => markets.find(m=>m.id===id) || null;
  const aliases = {overview:'crypto',stocks:'equities',etfs:'equities',indices:'equities',forex:'fx'};
  const href = (id,section) => {
    if(id==='overview'||id==='crypto'&&!section)return '/';
    const primary=aliases[id]||id;
    const sub=section||(['stocks','etfs','indices'].includes(id)?id:null);
    return '/markets/?market='+encodeURIComponent(primary)+(sub?'&section='+encodeURIComponent(sub):'');
  };
  function fromURL(value) {
    const url=new URL(value,'https://rrr.trading/');
    if(['/', '/index.html'].includes(url.pathname))return get('crypto');
    if(!['/markets','/markets/','/markets/index.html'].includes(url.pathname))return null;
    const raw=url.searchParams.get('market'), id=aliases[raw]||raw, market=get(id);
    if(!market)return null;
    const section=url.searchParams.get('section')||(['stocks','etfs','indices'].includes(raw)?raw:null)||market.sections[0]?.id;
    if(section&&!market.sections.some(s=>s.id===section))return null;
    return {...market,section:section||null};
  }
  function classesFor(id,section) {
    if(aliases[id]){if(['stocks','etfs','indices'].includes(id))section=id;id=aliases[id];}
    const market=get(id);
    if(!market)return [];
    if(!section)return market.classes;
    const sub=market.sections.find(s=>s.id===section);
    // The catalogue identifies FX as FOREX without a verified tier.
    return sub?.cls?[sub.cls]:[];
  }
  const matches=(row,id,section)=>row?.exchange==='bybit'&&row?.instrument_type==='linear_perpetual'
    &&classesFor(id,section).includes(row.asset_class);
  const api=Object.freeze({markets,get,href,fromURL,classesFor,matches});
  scope.MarketContext=api;
  if(typeof module!=='undefined')module.exports=api;
})(typeof window==='undefined'?globalThis:window);
