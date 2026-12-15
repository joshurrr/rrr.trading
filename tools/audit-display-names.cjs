'use strict';
const fs=require('node:fs'),path=require('node:path');
const names=require('../asset-display-name.js');
async function audit(assets){
  assets=assets.map(a=>({...a,symbol:a.symbol??a.instrument_id}));
  const seed=JSON.parse(fs.readFileSync(path.join(__dirname,'../data/bybit-display-names.json'),'utf8'));
  const original=global.fetch;
  global.fetch=async()=>({ok:true,json:async()=>seed});
  try{await names.loadNames();}finally{global.fetch=original;}
  if(!names.registerCatalogue({version:'asset-catalogue-read-v1',mode:'bybit_live',read_only:true,status:'AVAILABLE',universe_count:assets.length,assets}))
    throw Error('Invalid catalogue');
  const unresolved=assets.filter(a=>[a.base_asset,a.instrument_id].includes(names.resolve(a).toUpperCase()))
    .map(a=>({instrument:a.instrument_id,asset_class:a.asset_class}));
  return {count:assets.length,full_names:assets.length-unresolved.length,unresolved};
}
if(require.main===module){
  const file=process.argv[2];if(!file)throw Error('Supply catalogue JSON or JSONL file');
  const raw=fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'').trim();
  let assets;try{const value=JSON.parse(raw);assets=Array.isArray(value)?value:value.assets;}
  catch{assets=raw.split(/\r?\n/).flatMap(line=>JSON.parse(line));}
  audit(assets).then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error(e.message);process.exitCode=1;});
}
module.exports={audit};
