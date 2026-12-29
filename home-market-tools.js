'use strict';
(() => {
  const host=document.getElementById('home-market-explorer');
  if(!host)return;
  const API='https://api.rrr.trading';
  const news=document.getElementById('home-market-news-select');
  const content=document.getElementById('home-market-news-content');
  let busy=false,selected='';
  async function get(path){const r=await fetch(API+path,{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(12000)});if(!r.ok){const e=Error('Unavailable');e.status=r.status;throw e;}return r.json();}
  async function approvedPool(){
    try{return await get('/api/assets/approved');}catch(e){if(e.status!==404)throw e;}
    const [u,c]=await Promise.all([get('/api/trading-universe'),get('/api/trading-universe/candidates')]);
    const registry=[];let total;
    for(let offset=0;offset<10000;offset+=500){
      const p=await get(`/api/v2/intelligence/assets?limit=500&offset=${offset}`);
      if(!Number.isInteger(p.total)||p.total<0||p.total>10000||!Array.isArray(p.assets)||(total!==undefined&&total!==p.total))throw Error();
      total=p.total;registry.push(...p.assets);
      if(registry.length>=total){if(registry.length!==total||new Set(registry.map(a=>a.symbol)).size!==total)throw Error();break;}
      if(p.assets.length!==500)throw Error();
    }
    if(registry.length!==total||u.schema_version!==1||u.status!=='ok'||c.status!=='ok'
      ||!Array.isArray(u.excluded_pairs)||!Number.isInteger(u.eligible_market_count)||u.eligible_market_count<1
      ||c.universe_version!==u.universe_version||c.generated_at!==u.generated_at
      ||!Number.isFinite(Date.parse(u.generated_at))||Date.parse(u.generated_at)>Date.now()+30000
      ||!Number.isFinite(Date.parse(u.valid_until))||Date.parse(u.valid_until)<=Date.now()
      ||!Array.isArray(c.candidates)||c.candidates.length!==u.eligible_market_count)throw Error();
    const identities=new Map(registry.filter(a=>a.enabled===true&&a.exchange==='bybit'&&a.market_type==='linear_perpetual'&&a.exchange_symbol===a.symbol+'USDT').map(a=>[a.symbol,a]));
    if(c.candidates.some(a=>typeof a.symbol!=='string'||!/^[A-Z0-9]{1,20}$/.test(a.symbol)
      ||a.pair!==a.symbol+'/USDT:USDT'||!identities.has(a.symbol)||u.excluded_pairs.includes(a.pair))
      ||new Set(c.candidates.map(a=>a.symbol)).size!==c.candidates.length)throw Error();
    return {schema_version:1,status:'ok',generated_at:u.generated_at,valid_until:u.valid_until,
      assets:c.candidates.map(a=>({symbol:a.symbol,name:identities.get(a.symbol).name,pair:a.pair}))};
  }
  news.addEventListener('change',()=>{
    selected=news.value;
    const inner=document.createElement('div');content.replaceChildren(inner);
    if(selected)window.EvolvingIntelligence?.mount(inner,{asset:selected});
    else inner.textContent='Select a crypto asset to view saved news.';
  });
  async function refresh(){
    if(busy)return;
    busy=true;
    let cat=null, pool=null;
    try{
      const [response,p]=await Promise.all([
        fetch('https://v4.rrr.trading/v4/asset-catalogue',{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(20000)}),
        approvedPool()
      ]);
      if(!response.ok)throw Error();
      const c=await response.json();
      if(c.version!=='asset-catalogue-read-v1'||c.mode!=='bybit_live'||c.read_only!==true
        ||c.source!=='BYBIT_ACTIVE_USDT_LINEAR_PERPETUAL_INVENTORY'||!['AVAILABLE','PARTIAL'].includes(c.status)
        ||!(Date.parse(c.valid_until)>Date.now())||!(Date.parse(c.source_at)<=Date.parse(c.observed_at))
        ||!(Date.parse(c.observed_at)<=Date.parse(c.served_at))||!Array.isArray(c.assets)
        ||c.universe_count!==c.assets.length||c.assets.length>4000
        ||!c.assets.every(a=>a.exchange==='bybit'&&a.instrument_type==='linear_perpetual'
          &&/^[A-Z0-9]{1,30}USDT$/.test(a.instrument_id)&&a.symbol===a.instrument_id))throw Error();
      if(p.schema_version!==1||p.status!=='ok'||!Number.isFinite(Date.parse(p.generated_at))
        ||Date.parse(p.generated_at)>Date.now()+30000||!Number.isFinite(Date.parse(p.valid_until))
        ||Date.parse(p.valid_until)<=Date.now()||Date.parse(p.valid_until)<=Date.parse(p.generated_at)
        ||!Array.isArray(p.assets)||!p.assets.length||p.assets.length>10000
        ||!p.assets.every(a=>typeof a.symbol==='string'&&/^[A-Z0-9]{1,20}$/.test(a.symbol)
          &&a.pair===a.symbol+'/USDT:USDT'&&(a.name==null||typeof a.name==='string'))
        ||new Set(p.assets.map(a=>a.symbol)).size!==p.assets.length)throw Error();
      cat=c;
      pool=new Map(p.assets.map(a=>[a.symbol,a]));
    }catch{}finally{busy=false;}
    const assets=cat&&pool?[...new Map(cat.assets.filter(a=>window.MarketContext.matches(a,'crypto')
      &&pool.has(a.instrument_id.replace(/USDT$/,''))).map(a=>[a.instrument_id,{...a,name:pool.get(a.instrument_id.replace(/USDT$/,''))?.name||a.name}])).values()]:[];
    window.MarketExplorer.render(host,cat,assets,'crypto');
    if(window.HomeV2)window.HomeV2.options(news,assets);
    else news.replaceChildren(new Option('Select a crypto asset',''));
    if(!window.HomeV2)for(const a of assets)news.add(new Option(a.name||a.instrument_id,a.instrument_id));
    news.disabled=!assets.length;
    if(assets.some(a=>a.instrument_id===selected))news.value=selected;
    else if(selected){selected='';content.textContent='Select a crypto asset to view saved news.';}
  }
  refresh();
  setInterval(()=>{if(!document.hidden)refresh();},60000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
})();
