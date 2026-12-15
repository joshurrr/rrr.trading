'use strict';
// Generate the public cache from CoinGecko's explicit Bybit contract associations.
const fs=require('node:fs'),path=require('node:path');
const {buildIndex,withCatalogue}=require('../asset-display-name.js');
async function get(url){const r=await fetch(url,{signal:AbortSignal.timeout(60000)});if(!r.ok)throw Error('HTTP '+r.status);return r.json();}
async function main(){
  let tickers,coins,assets;
  if(process.argv[2]==='--input'){
    const rows=JSON.parse(fs.readFileSync(process.argv[3],'utf8').replace(/^\uFEFF/,''));
    tickers=rows.map(r=>({symbol:r.symbol,base:r.base,coin_id:r.coin_id,rwa_id:r.rwa_id,trade_url:r.url,target:'USDT',contract_type:'perpetual'}));
    if(process.argv[4]==='--catalogue'){
      const raw=fs.readFileSync(process.argv[5],'utf8').replace(/^\uFEFF/,'').trim();
      assets=raw.split(/\r?\n/).flatMap(line=>JSON.parse(line));
    }
    coins=rows.filter(r=>r.coin_id&&r.name).map(r=>({id:r.coin_id,name:r.name}));
  }else{
    const root='https://api.coingecko.com/api/v3/';
    const [d,c]=await Promise.all([get(root+'derivatives/exchanges/bybit?include_tickers=unexpired'),get(root+'coins/list')]);
    tickers=d.tickers;coins=c;
    const catalogue=await get('https://v4.rrr.trading/v4/asset-catalogue');
    if(!Array.isArray(catalogue.assets)||catalogue.universe_count!==catalogue.assets.length)throw Error('Invalid catalogue');
    assets=catalogue.assets;
  }
  const mapped=buildIndex(tickers,coins);
  if(!Object.values(mapped).some(v=>v[3]))throw Error('Empty provider names');
  const instruments=withCatalogue(mapped,assets);
  if(!Object.keys(instruments).length)throw Error('Empty metadata');
  const out={version:1,source:'CoinGecko Bybit derivatives and coins list; V4.2 Bybit catalogue',generated_at:new Date().toISOString(),instruments};
  fs.writeFileSync(path.join(__dirname,'../data/bybit-display-names.json'),JSON.stringify(out)+'\n');
  console.log('Generated',Object.keys(instruments).length,'contract records');
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
