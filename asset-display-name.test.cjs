'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const names=require('./asset-display-name.js');
const row=(symbol,asset_class='CRYPTO',name=symbol)=>({...names.bybit(symbol),symbol,base_asset:symbol.slice(0,-4),asset_class,name});
const catalogue=assets=>({version:'asset-catalogue-read-v1',mode:'bybit_live',read_only:true,status:'AVAILABLE',universe_count:assets.length,assets});
const ticker=(symbol,coin_id,rwa_id=null)=>({symbol,base:symbol.slice(0,-4),target:'USDT',contract_type:'perpetual',coin_id,rwa_id,trade_url:'https://www.bybit.com/trade/usdt/'+symbol});
test('exact exchange contracts, explicit asset IDs and collision rejection',async()=>{
  const index=names.buildIndex([ticker('NEWUSDT','new-asset'),ticker('XAUUSDT',null,'gold'),
    ticker('DUPUSDT','one'),ticker('DUPUSDT','two'),{...ticker('BADUSDT','bad'),trade_url:'https://example.com'}],
    [{id:'new-asset',name:'New Asset'},{id:'one',name:'One'}]);
  assert.equal(index.NEWUSDT[3],'New Asset');assert.equal(index.XAUUSDT[3],'gold');
  assert.equal(index.DUPUSDT,undefined);assert.equal(index.BADUSDT,undefined);
  assert.equal(names.registerCatalogue(catalogue([row('NEWUSDT'),row('NEWUSDT')])),false);
});
test('asynchronous catalogue and name refresh update existing identities without changing instruments',async()=>{
  const source=fs.readFileSync(require.resolve('./asset-display-name.js'),'utf8');
  let release;const delayed=new Promise(r=>release=r),events=[],calls=[];
  const assets=[row('NEWUSDT'),row('XAUUSDT','PRECIOUS_METALS'),row('MISSINGUSDT')];
  const storage=new Map(),scope={dispatchEvent:e=>events.push(e.type)};
  const fetch=async url=>{
    calls.push(url);
    if(url.includes('asset-catalogue')){await delayed;return {ok:true,json:async()=>catalogue(assets)};}
    if(url.includes('bybit-display-names'))return {ok:true,json:async()=>({version:1,instruments:{}})};
    if(url.includes('derivatives/exchanges'))return {ok:true,json:async()=>({tickers:[ticker('NEWUSDT','new'),ticker('XAUUSDT',null,'gold')]})};
    if(url.includes('coins/list'))return {ok:true,json:async()=>[{id:'new',name:'New Asset'}]};
    throw Error(url);
  };
  vm.runInNewContext(source,{window:scope,document:{},fetch,AbortSignal,Date,CustomEvent:class{constructor(type){this.type=type;}},
    localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)}});
  const resolver=scope.AssetDisplayName,original=JSON.stringify(assets);
  assert.equal(resolver.resolve(names.bybit('NEWUSDT')),'NEW');
  release();await resolver.ensure();
  assert.equal(resolver.resolve(names.bybit('NEWUSDT')),'New Asset');
  assert.equal(resolver.resolve(names.bybit('XAUUSDT')),'gold');
  assert.equal(resolver.resolve(names.bybit('MISSINGUSDT')),'MISSING');
  assert.equal(resolver.resolve({...names.bybit('NEWUSDT'),asset_class:'EQUITIES'}),'NEW');
  assert.equal(resolver.resolve({exchange:'other',instrument_type:'linear_perpetual',instrument_id:'NEWUSDT',base_asset:'NEW'}),'NEW');
  assert.equal(JSON.stringify(assets),original);assert.ok(events.length>=2);
  assert.equal(calls.filter(u=>u.includes('derivatives/exchanges')).length,1);
});
test('published cache resolves representative contracts and safely falls back',async()=>{
  const {audit}=require('./tools/audit-display-names.cjs');
  const assets=[row('BTCUSDT'),row('ETHUSDT'),row('SOLUSDT'),row('ZECUSDT'),row('LITUSDT'),row('WALUSDT'),
    row('CLANKERUSDT'),row('XAUUSDT','PRECIOUS_METALS'),row('XAGUSDT','PRECIOUS_METALS'),row('NEWLISTEDUSDT')];
  const result=await audit(assets);
  assert.deepEqual(result.unresolved.map(a=>a.instrument),['NEWLISTEDUSDT']);
  assert.equal(names.resolve(assets[0]),'Bitcoin');assert.equal(names.resolve(assets[3]),'Zcash');
  assert.equal(names.resolve(assets[4]),'Lighter');assert.equal(names.resolve(assets[5]),'Walrus');
  assert.equal(names.resolve(assets[6]),'tokenbot');assert.equal(names.resolve(assets[7]),'gold');
  assert.equal(names.resolve(assets[8]),'silver');
});
