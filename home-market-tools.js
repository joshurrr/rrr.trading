'use strict';
(() => {
  const host=document.getElementById('home-market-explorer');
  if(!host)return;
  const news=document.getElementById('home-market-news-select');
  const content=document.getElementById('home-market-news-content');
  let busy=false,selected='',catalogue=null,account=null;
  function positions(){
    const target=document.getElementById('home-crypto-position-summary');
    if(!target)return;
    const source=account?.open_positions,now=Date.now();
    if(!catalogue||!(Date.parse(catalogue.valid_until)>now)||account?.mode!=='bybit_live'
      ||account.version!=='live-read-api-v1'||!(now-Date.parse(account.served_at)<120000)
      ||!(Date.parse(account.served_at)<=now+30000)||source?.verified_inventory!==true
      ||source.inventory_availability!=='AVAILABLE'||!(Date.parse(source.expires_at)>now)||!Array.isArray(source.items)){
      target.textContent='Verified crypto position inventory unavailable.';return;
    }
    let unknown=0;const crypto=[];
    for(const row of source.items){
      const id=row.identity||row;
      const asset=catalogue.assets.find(a=>a.exchange===id.exchange&&a.instrument_type===id.instrument_type
        &&a.instrument_id===row.symbol&&(id.instrument_id||row.symbol)===a.instrument_id);
      if(!asset){unknown++;continue;}
      if(window.MarketContext.matches(asset,'crypto'))crypto.push(asset.instrument_id+' · '+(['LONG','SHORT'].includes(row.side)?row.side:'Side unknown'));
    }
    target.textContent=(crypto.length?crypto.join(' / '):'No classified crypto positions found.')
      +(unknown?' · '+unknown+' account position(s) unclassified.':'');
  }
  window.addEventListener('rrr-v4-home-position-snapshot',event=>{
    account=event.detail?.data;positions();
  });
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
    catalogue=cat;positions();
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
