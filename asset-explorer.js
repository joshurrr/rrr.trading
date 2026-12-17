'use strict';
// Public directory backed by the read-only V4.2 supported-instrument catalogue.
(() => {
  const API = 'https://v4.rrr.trading', $ = id => document.getElementById('explorer-' + id);
  const classes = ['CRYPTO','PRECIOUS_METALS','ENERGY','INDUSTRIAL_METALS','FOREX','EQUITY_ETFS','EQUITY_INDICES','EQUITIES'];
  const symbolOK = s => typeof s === 'string' && /^[A-Z0-9]{1,30}USDT$/.test(s);
  const stamp = s => typeof s === 'string' ? Date.parse(s) : NaN;
  const node = (tag, text, cls) => { const e = document.createElement(tag); e.textContent = text; if (cls) e.className = cls; return e; };
  const label = s => String(s || 'UNAVAILABLE').replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
  const number = n => typeof n === 'number' && Number.isFinite(n) ? n : null;
  const money = n => n === null ? '—' : new Intl.NumberFormat('en-US',{maximumSignificantDigits:9}).format(n) + ' USDT';
  const amount = n => n === null ? '—' : new Intl.NumberFormat('en-US',{maximumSignificantDigits:7,notation:n>=1e9?'compact':'standard'}).format(n);
  let snapshot = null, rows = [], busy = false, limit = 50;
  const params = new URLSearchParams(location.search);
  const requestedClass = params.get('class');
  const requestedMarket = window.MarketContext?.fromURL(
    '/markets/?market='+encodeURIComponent(params.get('market')||'')+
    (params.get('section')?'&section='+encodeURIComponent(params.get('section')):''));
  const scopedClasses = requestedMarket ? window.MarketContext.classesFor(requestedMarket.id,requestedMarket.section) : null;
  let marketClasses = scopedClasses;
  if (scopedClasses?.length === 1) $('class').value = scopedClasses[0];
  if (classes.includes(requestedClass)) $('class').value = requestedClass;
  function validCatalogue(c) {
    return c?.version === 'asset-catalogue-read-v1' && c.mode === 'bybit_live' && c.read_only === true
      && ['AVAILABLE','PARTIAL','STALE'].includes(c.status) && c.source === 'BYBIT_ACTIVE_USDT_LINEAR_PERPETUAL_INVENTORY'
      && Number.isFinite(stamp(c.source_at)) && Number.isFinite(stamp(c.observed_at)) && Number.isFinite(stamp(c.valid_until))
      && stamp(c.source_at) <= stamp(c.observed_at) && stamp(c.observed_at) <= stamp(c.served_at)
      && Array.isArray(c.assets) && c.assets.length <= 4000
      && c.universe_count === c.assets.length && c.account_eligibility_scope === 'NOT_ASSESSED_PER_ACCOUNT'
      && c.assets.every(a => symbolOK(a?.instrument_id) && a.symbol === a.instrument_id && a.exchange === 'bybit'
        && a.instrument_type === 'linear_perpetual' && typeof a.base_asset === 'string' && a.base_asset.length > 0
        && classes.includes(a.asset_class) && a.account_eligibility === 'NOT_ASSESSED'
        && ['Trading'].includes(a.exchange_status)
        && (a.name == null || typeof a.name === 'string')
        && ['price','change_24h_pct','volume_24h','turnover_24h_usdt'].every(k => a[k] == null || number(a[k]) !== null))
      && new Set(c.assets.map(a => a.instrument_id)).size === c.assets.length;
  }
  function assetName(row) { return window.AssetDisplayName?.resolve(row) || row.base_asset; }
  function sortValue(row, key) {
    if (key === 'name') { const name=assetName(row); return name==='Name unavailable'?null:name.toLocaleLowerCase(); }
    if (key === 'price') return number(row.price);
    if (key === 'change') return number(row.change_24h_pct);
    if (key === 'volume') return number(row.volume_24h);
    if (key === 'turnover') return number(row.turnover_24h_usdt);
    return number(row.research_rank);
  }
  function render() {
    if (!snapshot) return;
    const query = $('search').value.trim().toLocaleLowerCase(), assetClass = $('class').value;
    const eligibility = $('eligibility').value, order = $('sort').value;
    const filtered = rows.filter(r => `${assetName(r)} ${r.instrument_id}`.toLocaleLowerCase().includes(query)
      && (!marketClasses || marketClasses.includes(r.asset_class))
      && (assetClass === 'all' || r.asset_class === assetClass)
      && (eligibility === 'all' || (eligibility === 'exchange' ? r.exchange_status === 'Trading' : r.account_eligibility === 'NOT_ASSESSED')));
    const descending = order !== 'name';
    filtered.sort((a,b) => {
      const av = sortValue(a,order), bv = sortValue(b,order);
      if (av == null || bv == null) return av == null ? bv == null ? a.instrument_id.localeCompare(b.instrument_id) : 1 : -1;
      if (av !== bv) return descending ? bv-av : String(av).localeCompare(String(bv));
      return a.instrument_id.localeCompare(b.instrument_id);
    });
    $('count').textContent = `${rows.length} supported instruments · ${filtered.length} match · showing ${Math.min(limit,filtered.length)}`;
    const host = $('assets'); host.replaceChildren();
    const body = document.createElement('tbody');
    for (const row of filtered.slice(0,limit)) {
      const tr = document.createElement('tr'); tr.className = 'explorer-asset-row'; tr.dataset.instrument = row.instrument_id;
      const nameCell = document.createElement('td'), open = node('button',assetName(row),'explorer-open-asset'); open.type='button'; open.dataset.openInstrument=row.instrument_id;
      open.dataset.assetClass=row.asset_class; open.dataset.exchange=row.exchange; open.dataset.instrumentType=row.instrument_type;
      open.dataset.baseAsset=row.base_asset; open.dataset.assetName=row.name || '';
      open.setAttribute('aria-label',`Open ${assetName(row)} (${row.instrument_id}) in asset analysis`);
      nameCell.append(open,node('span',row.instrument_id,'explorer-symbol')); tr.append(nameCell);
      const values=[label(row.asset_class),money(number(row.price)),number(row.change_24h_pct)===null?'—':`${row.change_24h_pct>0?'+':''}${row.change_24h_pct.toFixed(2)}%`,amount(number(row.volume_24h)),amount(number(row.turnover_24h_usdt)),row.account_eligibility==='NOT_ASSESSED'?'Not assessed':'Unavailable'];
      values.forEach((v,i)=>tr.append(node('td',v,i===2&&number(row.change_24h_pct)!==null?(row.change_24h_pct>0?'positive':row.change_24h_pct<0?'negative':'') :'')));
      tr.addEventListener('click',e=>{if(e.target.closest('button')||!window.HomepageAnalysisModal)return;openAsset(row,tr);});
      open.addEventListener('click',e=>{e.stopPropagation();openAsset(row,open);}); body.append(tr);
    }
    if (!filtered.length) {
      const emptyRow=document.createElement('tr'),cell=node('td',rows.length?'No assets match these filters. Try another search or clear filters.':'No supported instruments are currently available.','muted');
      cell.colSpan=7;emptyRow.append(cell);body.append(emptyRow);
    }
    host.append(body);
    $('more').hidden = limit >= filtered.length;
    const stale = snapshot.status === 'STALE' || Date.now() >= stamp(snapshot.valid_until);
    $('status').textContent = `${rows.length} supported Bybit USDT linear perpetual instruments across ${new Set(rows.map(r=>r.asset_class)).size} verified asset classes. Account-specific automated-trading eligibility is not assessed or disclosed.`
      + (snapshot.status === 'PARTIAL' ? ' Some market observations are unavailable.' : '');
    $('snapshot').textContent = `${stale?'STALE · last complete catalogue retained':'Market data '+snapshot.status.toLowerCase()} · source ${new Date(snapshot.source_at).toLocaleString('en-AU',{timeZone:'Australia/Brisbane',dateStyle:'medium',timeStyle:'short'})} Brisbane.`;
  }
  function openAsset(row,source) {
    window.HomepageAnalysisModal?.open(row.instrument_id,source,undefined,{catalogueAsset:{...row,
      catalogue_source_at:snapshot.source_at,catalogue_observed_at:snapshot.observed_at,
      catalogue_valid_until:snapshot.valid_until}});
  }
  async function refresh(force=false) {
    if (busy) return;
    busy=true; $('refresh').disabled=true; $('results').setAttribute('aria-busy','true');
    if (!snapshot) $('count').textContent='Loading supported asset catalogue…';
    try {
      const next=await window.AssetDisplayName.loadCatalogue(force); if(!validCatalogue(next))throw Error('Catalogue invalid');
      snapshot=next; rows=next.assets;
    } catch {
      if(snapshot) snapshot={...snapshot,status:'STALE'};
      else { $('status').textContent='The supported asset catalogue is unavailable. Retry to check again.'; $('snapshot').textContent='Market data freshness unavailable.'; }
    } finally {
      busy=false; $('refresh').disabled=false; $('results').setAttribute('aria-busy','false');
      if(snapshot)render(); else $('count').textContent='Asset count unavailable';
    }
  }
  window.addEventListener('rrr-asset-display-names-updated',()=>{if(snapshot)render();});
  for(const id of ['search','class','eligibility','sort'])$(id).addEventListener(id==='search'?'input':'change',()=>{limit=50;render();});
  $('clear').addEventListener('click',()=>{marketClasses=scopedClasses;$('search').value='';$('class').value='all';$('eligibility').value='all';$('sort').value='turnover';limit=50;render();$('search').focus();});
  $('refresh').addEventListener('click',()=>refresh(true));
  $('more').addEventListener('click',()=>{limit+=50;render();});
  refresh();
})();
