'use strict';
// Shared display metadata. Instrument IDs are never rewritten.
(function(scope){
  const API='https://v4.rrr.trading/v4/asset-catalogue';
  const GEO='https://api.coingecko.com/api/v3/';
  const DAY=86400000, CACHE='rrr-bybit-display-names-v1';
  const catalogue=new Map();
  let index={}, seedAt=0, refreshedAt=0, attemptAt=0, catalogueRequest, namesRequest, refreshRequest;
  const key=id=>JSON.stringify([id?.exchange,id?.instrument_type,id?.instrument_id]);
  const validId=id=>id?.exchange==='bybit'&&id?.instrument_type==='linear_perpetual'&&/^[A-Z0-9]{1,30}USDT$/.test(id?.instrument_id||'');
  const bybit=instrument_id=>({exchange:'bybit',instrument_type:'linear_perpetual',instrument_id});
  const clean=s=>typeof s==='string'&&s.trim()&&s.trim().length<=120?s.trim():null;
  const baseOf=id=>validId(id)?id.instrument_id.slice(0,-4):null;
  function buildIndex(tickers,coins){
    const names=new Map(coins.filter(c=>c&&typeof c.id==='string'&&clean(c.name)).map(c=>[c.id,c.name.trim()]));
    const result={}, duplicates=new Set();
    for(const t of tickers){
      if(!t||t.contract_type!=='perpetual'||t.target!=='USDT'||!validId(bybit(t.symbol))||
        t.base!==t.symbol.slice(0,-4)||t.trade_url!=='https://www.bybit.com/trade/usdt/'+t.symbol)continue;
      if(Object.hasOwn(result,t.symbol)||duplicates.has(t.symbol)){delete result[t.symbol];duplicates.add(t.symbol);continue;}
      const coin=typeof t.coin_id==='string'&&t.coin_id&&!t.rwa_id?t.coin_id:null;
      const rwa=typeof t.rwa_id==='string'&&t.rwa_id&&!t.coin_id?t.rwa_id:null;
      // A single-word RWA identifier is a source-provided label, such as gold.
      const name=coin?names.get(coin)||null:rwa&&/^[a-z]{3,}$/.test(rwa)?rwa:null;
      result[t.symbol]=[t.base,coin?'CRYPTO':rwa?'RWA':null,coin||rwa||null,name];
    }
    return result;
  }
  function withCatalogue(instruments,assets){
    const result={...instruments};
    for(const row of assets||[]){
      if(validId(row)&&/^[A-Z0-9]{1,30}$/.test(row.base_asset||'')&&!Object.hasOwn(result,row.instrument_id))
        result[row.instrument_id]=[row.base_asset,null,null,null];
    }
    return result;
  }
  function registerCatalogue(response){
    if(response?.version!=='asset-catalogue-read-v1'||response.mode!=='bybit_live'||response.read_only!==true||
      !['AVAILABLE','PARTIAL','STALE'].includes(response.status)||!Array.isArray(response.assets)||
      response.universe_count!==response.assets.length)return false;
    const next=new Map();
    for(const row of response.assets){
      if(!validId(row)||row.symbol!==row.instrument_id||typeof row.base_asset!=='string'||!/^[A-Z0-9]{1,30}$/.test(row.base_asset)||!clean(row.asset_class)||next.has(key(row)))return false;
      next.set(key(row),row);
    }
    catalogue.clear();for(const [k,v] of next)catalogue.set(k,v);
    notify();return true;
  }
  function resolve(id){
    const derived=baseOf(id);
    if(!derived)return clean(id?.base_asset)||clean(id?.instrument_id)||'';
    const row=catalogue.get(key(id));
    const base=row?.base_asset||clean(id.base_asset)||derived;
    if(id.asset_class&&row&&id.asset_class!==row.asset_class)return base;
    const cls=row?.asset_class||id.asset_class;
    const supplied=[row?.name,id.name].map(clean).find(n=>n&&n.toUpperCase()!==base&&!/^[^\s]*USDT$/i.test(n));
    if(supplied)return supplied;
    const entry=index[id.instrument_id];
    if(Array.isArray(entry)&&entry[0]===base&&clean(entry[2])&&clean(entry[3])&&
      (entry[1]==='CRYPTO'?cls==='CRYPTO':entry[1]==='RWA'&&!!cls&&cls!=='CRYPTO'&&cls!=='UNKNOWN'))return entry[3];
    return row?.base_asset||base;
  }
  function notify(){if(typeof document!=='undefined')scope.dispatchEvent(new CustomEvent('rrr-asset-display-names-updated'));}
  async function json(url,timeout=20000){
    const r=await fetch(url,{signal:AbortSignal.timeout(timeout)});if(!r.ok)throw Error('Metadata unavailable');return r.json();
  }
  function loadCatalogue(force=false){
    if(force)catalogueRequest=null;
    if(!catalogueRequest)catalogueRequest=json(API+(force?'?refresh=true':'' )).then(d=>{
      if(!registerCatalogue(d))throw Error('Invalid catalogue');if(force)ensure();return d;
    }).catch(e=>{catalogueRequest=null;throw e;});
    return catalogueRequest;
  }
  function loadNames(){
    if(!namesRequest)namesRequest=json('/data/bybit-display-names.json?v=20261215.2').then(d=>{
      if(d.version!==1||!d.instruments||typeof d.instruments!=='object')throw Error('Invalid name cache');
      index=d.instruments;seedAt=Date.parse(d.generated_at)||0;
      try{const cached=JSON.parse(localStorage.getItem(CACHE));if(cached?.version===1&&cached.instruments&&
        Number.isFinite(cached.at)&&cached.at>=seedAt&&Date.now()-cached.at>=0&&Date.now()-cached.at<DAY)index=cached.instruments;}catch{}
      notify();return index;
    }).catch(()=>index);
    return namesRequest;
  }
  function refreshNames(){
    if(!refreshRequest){attemptAt=Date.now();refreshRequest=Promise.all([json(GEO+'derivatives/exchanges/bybit?include_tickers=unexpired'),json(GEO+'coins/list')])
      .then(([d,c])=>{
        if(!Array.isArray(d.tickers)||!Array.isArray(c))throw Error('Invalid provider metadata');
        const mapped=buildIndex(d.tickers,c);
        if(!Object.values(mapped).some(v=>clean(v[3])))throw Error('Empty provider names');
        const instruments=withCatalogue(mapped,catalogue.values());
        if(!Object.keys(instruments).length)throw Error('Empty provider metadata');
        index=instruments;refreshedAt=Date.now();try{localStorage.setItem(CACHE,JSON.stringify({version:1,at:Date.now(),instruments}));}catch{}
        notify();
      }).catch(()=>{}).finally(()=>{refreshRequest=null;});}
    return refreshRequest;
  }
  function ensure(){
    return Promise.all([loadNames(),loadCatalogue().catch(()=>null)]).then(()=>{
      // Refresh only when the catalogue has a contract absent from the generated cache.
      const missing=[...catalogue.values()].some(r=>!Object.hasOwn(index,r.instrument_id));
      let recent=Date.now()-refreshedAt<DAY;try{const c=JSON.parse(localStorage.getItem(CACHE));recent=recent||(c?.version===1&&Date.now()-c.at>=0&&Date.now()-c.at<DAY);}catch{}
      if(refreshRequest)return refreshRequest;
      if((missing||(!recent&&Date.now()-seedAt>DAY))&&Date.now()-attemptAt>900000)return refreshNames();
    });
  }
  const logoSlug=id=>{
    const entry=index[id?.instrument_id];
    return validId(id)&&['EQUITIES','EQUITY_ETFS','EQUITY_INDICES','PRECIOUS_METALS','ENERGY','INDUSTRIAL_METALS','FOREX'].includes(id.asset_class)
      &&entry?.[1]==='RWA'&&/^[a-z0-9]+$/.test(entry[2]||'')?entry[2]:null;
  };
  const api=Object.freeze({bybit,resolve,logoSlug,buildIndex,withCatalogue,registerCatalogue,loadCatalogue,loadNames,ensure});
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  if(typeof document!=='undefined'){scope.AssetDisplayName=api;if(document.currentScript?.dataset.lazy!=='true')ensure();}
})(typeof window==='undefined'?globalThis:window);
