'use strict';
// Shared catalogue view. The caller owns fetching and freshness.
(() => {
  const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
  const name=a=>window.AssetAnalysis?.assetName?.(a.instrument_id)||a.name||a.instrument_id;
  const format=n=>typeof n==='number'&&Number.isFinite(n)?new Intl.NumberFormat('en-AU',{maximumSignificantDigits:7}).format(n):'Unavailable';
  const states=new WeakMap();
  function render(host,catalogue,assets,market,section){
    if(!host)return;
    let state=states.get(host);
    if(!state){
      host.append(node('h2','Asset Explorer'));
      const controls=node('div');controls.className='market-explorer-controls';
      const search=node('input');search.type='search';search.placeholder='Symbol or asset name';
      const sl=node('label','Search assets');sl.append(search);
      const sort=node('select');
      for(const [value,label] of [['turnover','24h turnover'],['name','Name'],['change','24h change']]){
        const o=node('option',label);o.value=value;sort.append(o);
      }
      const so=node('label','Sort by');so.append(sort);
      const direction=node('select');
      for(const [value,label] of [['all','All changes'],['up','Rising'],['down','Falling'],['flat','Unchanged']]){
        const o=node('option',label);o.value=value;direction.append(o);
      }
      const dl=node('label','24h direction');dl.append(direction);
      controls.append(sl,so,dl);host.append(controls);
      const results=node('div');results.className='market-explorer-results';host.append(results);
      const full=node('a','Open full Asset Explorer');host.append(full);
      state={search,sort,results,full,assets:[],catalogue:null};states.set(host,state);
      const draw=()=>{
        const query=search.value.trim().toLowerCase();
        const rows=state.assets.filter(a=>(name(a)+' '+a.instrument_id).toLowerCase().includes(query)
          &&(direction.value==='all'||typeof a.change_24h_pct==='number'&&
            (direction.value==='up'?a.change_24h_pct>0:direction.value==='down'?a.change_24h_pct<0:a.change_24h_pct===0)));
        const key=sort.value;
        rows.sort((a,b)=>key==='name'?name(a).localeCompare(name(b)):
          (typeof b[key==='turnover'?'turnover_24h_usdt':'change_24h_pct']==='number'?b[key==='turnover'?'turnover_24h_usdt':'change_24h_pct']:-Infinity)
          -(typeof a[key==='turnover'?'turnover_24h_usdt':'change_24h_pct']==='number'?a[key==='turnover'?'turnover_24h_usdt':'change_24h_pct']:-Infinity)||name(a).localeCompare(name(b)));
        if(window.HomeV2)return window.HomeV2.explorer(results,rows,state.catalogue,name,format);
        results.replaceChildren();
        if(!rows.length)results.append(node('p',state.catalogue?'No matching instruments.':'Verified catalogue unavailable.'));
        for(const a of rows.slice(0,30)){
          const card=node('article');
          const button=node('button',name(a));button.type='button';
          button.addEventListener('click',()=>window.HomepageAnalysisModal?.open(a.instrument_id,button,undefined,{
            catalogueAsset:{...a,catalogue_source_at:state.catalogue.source_at,
              catalogue_observed_at:state.catalogue.observed_at,catalogue_valid_until:state.catalogue.valid_until}}));
          card.append(button,node('small',a.instrument_id+' · '+format(a.price)+' USDT'));
          results.append(card);
        }
        if(rows.length>30)results.append(node('p','Showing 30 of '+rows.length+' matches. Refine your search or open the full explorer.'));
      };
      direction.addEventListener('change',draw);search.addEventListener('input',draw);sort.addEventListener('change',draw);state.draw=draw;
    }
    state.assets=assets;state.catalogue=catalogue;
    state.full.href='/asset-explorer/?market='+encodeURIComponent(market)+(section?'&section='+encodeURIComponent(section):'');
    state.draw();
  }
  window.MarketExplorer=Object.freeze({render});
})();
