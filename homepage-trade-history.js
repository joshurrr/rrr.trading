'use strict';
(() => {
  const body=document.getElementById('home-closed-trades-body');
  const state=document.getElementById('home-closed-trades-state');
  if(!body||!state)return;
  const number=value=>{
    if((typeof value!=='number'&&typeof value!=='string')||(typeof value==='string'&&!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim())))return null;
    const result=Number(value);return Number.isFinite(result)?result:null;
  };
  const stamp=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))?Date.parse(value):null;
  const date=value=>new Intl.DateTimeFormat('en-AU',{timeZone:'Australia/Brisbane',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(value))+' AEST';
  const price=value=>{const amount=number(value);return amount===null?'—':amount.toLocaleString('en-AU',{maximumSignificantDigits:10});};
  const cell=(row,value)=>{const td=document.createElement('td');td.textContent=value;row.append(td);return td;};
  const closeReasons=Object.freeze({PROTECTIVE_STOP:'Protective Stop',STOP_LOSS:'Stop Loss',TRAILING_STOP:'Trailing Stop',TAKE_PROFIT:'Take Profit',SOL_EXIT:'AI Exit',RISK_EXIT:'Risk Exit',MANUAL_EXIT:'Manual Exit'});
  const closeReason=value=>typeof value==='string'?closeReasons[value.trim().toUpperCase()]||'Not recorded':'Not recorded';
  const unavailable=message=>{body.replaceChildren();const row=document.createElement('tr'),td=cell(row,message);td.colSpan=12;state.textContent=message;body.append(row);};
  let lastEvent;
  function render(event){
    lastEvent=event;
    const data=event.detail||{};
    const summary=document.getElementById('home-closed-summary');
    summary.textContent='Trades Closed: '+(data.count===null?'Unavailable':data.count)+' | Net P/L: '+window.HomePerformance.money(data.net);
    if(!['AVAILABLE','PARTIAL','STALE'].includes(data.availability)||!Array.isArray(data.trades)){unavailable('Closed trade history unavailable · complete, validated V4 ledger evidence is missing.');return;}
    const status=data.availability==='STALE'?
      'History STALE · Last known Bybit history as of '+(stamp(data.financialAsOf)===null?'timestamp unavailable':date(data.financialAsOf))+
        (stamp(data.financialAsOf)===null?'':' · '+Math.floor(Math.max(0,Date.now()-stamp(data.financialAsOf))/3600000)+'h old'):
      data.complete?'':'History '+data.availability+' · Display rows incomplete; aggregate metrics reported separately.';
    state.textContent=status;body.replaceChildren();
    if(!data.trades.length){unavailable(data.complete&&data.availability!=='STALE'?'No trades closed in the last 24 hours.':status);return;}
    for(const trade of data.trades){
      const row=document.createElement('tr'),closed=stamp(trade.closed_at),entered=stamp(trade.entered_at);
      const name=window.AssetDisplayName?.resolve({exchange:trade.exchange||(data.live?'bybit':null),instrument_type:trade.instrument_type||'linear_perpetual',instrument_id:trade.symbol,base_asset:trade.symbol.replace(/USDT$/,'')})||trade.symbol.replace(/USDT$/,'');
      const asset=cell(row,name.toUpperCase());asset.append(document.createElement('br'));
      const instrument=document.createElement('small');instrument.textContent=trade.symbol;asset.append(instrument);
      asset.dataset.assetAnalysisSymbol=trade.symbol;cell(row,trade.side);
      cell(row,trade.entry_authority==='SOL'?'SOL':trade.entry_authority==='MANUAL'?'Manual':'—');
      cell(row,price(trade.entry_price));
      cell(row,price(trade.exit_price));
      cell(row,entered===null?'—':date(entered));
      const duration=entered===null||closed===null?null:Math.max(0,closed-entered),hours=duration===null?null:Math.floor(duration/3600000),minutes=duration===null?null:Math.floor(duration%3600000/60000);
      cell(row,duration===null?'—':hours?hours+'h '+minutes+'m':minutes+'m');cell(row,closed===null?'—':date(closed));
      const pnl=cell(row,window.HomePerformance.money(number(trade.net_pnl)));
      pnl.dataset.tone=window.HomePerformance.tone(number(trade.net_pnl));cell(row,closeReason(trade.exit_reason));cell(row,number(trade.entry_fee)===null?'Unavailable':number(trade.entry_fee).toFixed(2));cell(row,number(trade.exit_fee)===null?'Unavailable':number(trade.exit_fee).toFixed(2));body.append(row);
    }
  }
  window.addEventListener('rrr-v4-completed-trade-activity',render);
  window.addEventListener('rrr-asset-display-names-updated',()=>{if(lastEvent)render(lastEvent);});
})();
