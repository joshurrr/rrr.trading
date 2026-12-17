'use strict';
(() => {
  const host=document.getElementById('home-market-explorer');
  if(!host)return;
  const news=document.getElementById('home-market-news-select');
  const content=document.getElementById('home-market-news-content');
  let busy=false,selected='';
  news.addEventListener('change',()=>{
    selected=news.value;
    const inner=document.createElement('div');content.replaceChildren(inner);
    if(selected)window.EvolvingIntelligence?.mount(inner,{asset:selected});
    else inner.textContent='Select a crypto asset to view saved news.';
  });
  async function refresh(){
    if(busy)return;
    busy=true;
    let cat=null;
    try{
      const response=await fetch('https://v4.rrr.trading/v4/asset-catalogue',{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(20000)});
      if(!response.ok)throw Error();
      const c=await response.json();
      if(c.version!=='asset-catalogue-read-v1'||c.mode!=='bybit_live'||c.read_only!==true
        ||c.source!=='BYBIT_ACTIVE_USDT_LINEAR_PERPETUAL_INVENTORY'||!['AVAILABLE','PARTIAL'].includes(c.status)
        ||!(Date.parse(c.valid_until)>Date.now())||!(Date.parse(c.source_at)<=Date.parse(c.observed_at))
        ||!(Date.parse(c.observed_at)<=Date.parse(c.served_at))||!Array.isArray(c.assets)
        ||c.universe_count!==c.assets.length||c.assets.length>4000
        ||!c.assets.every(a=>a.exchange==='bybit'&&a.instrument_type==='linear_perpetual'
          &&/^[A-Z0-9]{1,30}USDT$/.test(a.instrument_id)&&a.symbol===a.instrument_id))throw Error();
      cat=c;
    }catch{}finally{busy=false;}
    const assets=(cat?.assets||[]).filter(a=>window.MarketContext.matches(a,'crypto'));
    window.MarketExplorer.render(host,cat,assets,'crypto');
    news.replaceChildren(new Option('Select a crypto asset',''));
    for(const a of assets)news.add(new Option(a.name||a.instrument_id,a.instrument_id));
    news.disabled=!assets.length;
    if(assets.some(a=>a.instrument_id===selected))news.value=selected;
    else if(selected){selected='';content.textContent='Select a crypto asset to view saved news.';}
  }
  refresh();
  setInterval(()=>{if(!document.hidden)refresh();},60000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
})();
