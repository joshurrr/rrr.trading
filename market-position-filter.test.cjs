'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs'), vm=require('node:vm');
const context=require('./market-context.js');
const script=fs.readFileSync(__dirname+'/homepage-positions.js','utf8');

class Element {
  constructor(tag){this.tag=tag;this.children=[];this.dataset={};this.classList={add(){},contains(){return false;},toggle(){}};}
  append(...nodes){this.children.push(...nodes);}
  setAttribute(){}
  addEventListener(){}
  querySelector(){return this;}
  querySelectorAll(){return [];}
  insertBefore(fragment){for(const node of fragment.children){node.parent=this;this.children.push(node);}}
  get lastElementChild(){return this.children.at(-1);}
  remove(){if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this);}
}
test('mixed inventory renders crypto only and preserves the account snapshot',async()=>{
  const now=Date.now(), iso=n=>new Date(now+n).toISOString();
  const asset=(symbol,asset_class)=>({symbol,instrument_id:symbol,asset_class,exchange:'bybit',
    instrument_type:'linear_perpetual',exchange_status:'Trading'});
  const cat={version:'asset-catalogue-read-v1',mode:'bybit_live',read_only:true,
    source:'BYBIT_ACTIVE_USDT_LINEAR_PERPETUAL_INVENTORY',status:'AVAILABLE',
    source_at:iso(-2000),observed_at:iso(-1000),served_at:iso(0),valid_until:iso(120000),
    universe_count:2,assets:[asset('BTCUSDT','CRYPTO'),asset('AAPLUSDT','EQUITIES')]};
  const position=symbol=>({id:symbol,symbol,exchange:'bybit',instrument_type:'linear_perpetual',
    identity:{exchange:'bybit',instrument_type:'linear_perpetual',instrument_id:symbol},
    position_type:'BYBIT_LIVE',entry_authority:symbol==='BTCUSDT'?'MANUAL':'SOL',side:'LONG',availability:'AVAILABLE',quantity:1,entry_price:100,
    current_mark:102,mark_observed_at:iso(-1000),mark_expires_at:iso(120000),
    financials:{estimated_net_pnl_usdt:2},protection:{status:'PROTECTED',active_stop:95}});
  const data={version:'live-read-api-v1',mode:'bybit_live',served_at:iso(0),
    open_positions:{as_of:iso(-1000),availability:'AVAILABLE',inventory_availability:'AVAILABLE',verified_inventory:true,
      expires_at:iso(120000),items:['BTCUSDT','AAPLUSDT','UNKNOWNUSDT'].map(position)}};
  const ids=new Map(['home-demo-positions','home-position-list','home-positions-state',
    'home-position-time','home-market-position-count'].map(id=>[id,new Element(id)]));
  const document={hidden:false,getElementById:id=>ids.get(id)||null,createElement:tag=>new Element(tag),
    createDocumentFragment:()=>new Element('fragment'),addEventListener(){}};
  const events=[],stored=new Map();let refresh,elapsed=0;
  const skewedDate=class extends Date {static now(){return now-43200000+elapsed;}};
  const window={MarketContext:context,dispatchEvent:e=>events.push(e),addEventListener(){},matchMedia:()=>({matches:true})};
  const sandbox={window,document,Date:skewedDate,Intl,AbortSignal,performance:{now:()=>elapsed},AbortController,CustomEvent:class {
    constructor(type,options){this.type=type;this.detail=options.detail;}
  },setInterval:fn=>{refresh=fn;},setTimeout,clearTimeout,
    localStorage:{getItem:key=>stored.get(key)||null,setItem:(key,value)=>stored.set(key,value)},
    fetch:async url=>url.endsWith('asset-catalogue')?{ok:true,json:async()=>cat}:{ok:false}};
  vm.runInNewContext(script,sandbox);
  await new Promise(r=>setImmediate(r));
  window.HomeDemoPositions.render(data,false,{estimated_server_time_ms:now+elapsed});
  const list=ids.get('home-position-list');
  assert.equal(list.children.filter(n=>n.tag==='article').length,1);
  assert.equal(list.children.find(n=>n.tag==='article').dataset.positionKey,'BTCUSDT');
  assert.match(ids.get('home-market-position-count').textContent,/1.*1 unclassified/);
  assert.equal(events.at(-1).detail.data.open_positions.items.length,3);
  data.open_positions.items=[position('AAPLUSDT')];
  window.HomeDemoPositions.render(data,false,{estimated_server_time_ms:now+elapsed});
  assert.match(list.children[0].textContent,/No Open Crypto Positions/);
  assert.match(ids.get('home-market-position-count').textContent,/0$/);
  data.open_positions.items=[position('BTCUSDT'),position('AAPLUSDT')];
  sandbox.fetch=async()=>({ok:false});
  await refresh();
  assert.equal(list.children[0].dataset.positionKey,'BTCUSDT');
  elapsed=180000;
  await refresh();
  assert.equal(list.children[0].dataset.positionKey,'BTCUSDT');
  assert.match(ids.get('home-market-position-count').textContent,/classification stale/i);
  elapsed=720000;
  await refresh();
  assert.equal(list.children[0].dataset.positionKey,'BTCUSDT');
  assert.match(ids.get('home-market-position-count').textContent,/classification stale/i);
  sandbox.fetch=async()=>({ok:true,json:async()=>({...cat,observed_at:iso(720000),served_at:iso(720000),valid_until:iso(840000)})});
  await refresh();
  assert.equal(list.children[0].dataset.positionKey,'BTCUSDT');
  assert.doesNotMatch(ids.get('home-market-position-count').textContent,/stale/i);
});
