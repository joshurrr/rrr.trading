'use strict';
(() => {
  const $ = id => document.getElementById('market-' + id);
  const context = window.MarketContext;
  const market = context?.fromURL(location.href);
  const node = (tag, text) => {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    return element;
  };
  if (!market || market.id === 'overview') {
    $('title').textContent = 'Market unavailable';
    $('description').textContent = 'This market is not currently enabled.';
    $('status').textContent = 'Choose an available market from the navigation.';
    $('refresh').hidden = true;
    $('unavailable').hidden = false;
    return;
  }
  document.body.dataset.market = market.id;
  const stocksLayout = market.id === 'stocks' && market.section === 'stocks';
  if (stocksLayout) document.body.dataset.layout = 'stocks';
  const section = market.sections.find(s => s.id === market.section);
  $('title').textContent = market.label + (section && section.id !== 'stocks' ? ' · ' + section.label : '');
  const tabs = $('tabs');
  tabs.hidden = market.id === 'stocks';
  if (!tabs.hidden) for (const sub of market.sections) {
    const link = node('a', sub.label);
    link.href = context.href(market.id, sub.id);
    if (sub.id === market.section) link.setAttribute('aria-current', 'page');
    tabs.append(link);
  }
  $('description').textContent = 'Bybit linear perpetual observations · Market visibility does not imply trading eligibility.';
  if (!context.classesFor(market.id, market.section).length) {
    $('status').textContent = 'Coming soon · This category has no verified instrument classification in the current feed.';
    $('unavailable').hidden = false;
    $('refresh').hidden = true;
    return;
  }
  const classes = context.classesFor(market.id, market.section);
  $('explorer').href = classes.length === 1 ? '/asset-explorer/?class=' + encodeURIComponent(classes[0])
    : '/asset-explorer/?market=' + encodeURIComponent(market.id);
  let catalogue = null, live = null, busy = false, newsAsset = '', lastAttempt = 0, catalogueAttempt = 0;
  const financialCache = new window.PublicFinancialSnapshot.Cache();
  const positionRoot = document.getElementById('home-demo-positions');
  positionRoot.dataset.market = market.id;
  if (market.section) positionRoot.dataset.section = market.section;
  const positionLabel = stocksLayout ? 'Stock' : (section?.label || market.label).toLowerCase().replace(/^./, c => c.toUpperCase());
  positionRoot.dataset.label = positionLabel;
  document.getElementById('home-positions-title').textContent = 'Open ' + positionLabel + ' Positions';
  const stamp = value => typeof value === 'string' ? Date.parse(value) : NaN;
  const numeric = value => typeof value === 'number' && Number.isFinite(value);
  const format = value => numeric(value) ? new Intl.NumberFormat('en-AU', { maximumSignificantDigits: 8 }).format(value) : 'Unavailable';
  const time = value => Number.isFinite(stamp(value))
    ? new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Brisbane', dateStyle: 'medium', timeStyle: 'short' }).format(stamp(value)) + ' Brisbane'
    : 'unavailable';
  const current = source => source && source.status !== 'STALE' && stamp(source.source_at) <= stamp(source.observed_at)
    && stamp(source.observed_at) <= Date.now() + 30000 && stamp(source.valid_until) > Date.now();
  function validCatalogue(data) {
    return data?.version === 'asset-catalogue-read-v1' && data.mode === 'bybit_live' && data.read_only === true
      && data.source === 'BYBIT_ACTIVE_USDT_LINEAR_PERPETUAL_INVENTORY'
      && ['AVAILABLE', 'PARTIAL', 'STALE'].includes(data.status)
      && Number.isFinite(stamp(data.source_at)) && stamp(data.source_at) <= stamp(data.observed_at)
      && stamp(data.observed_at) <= stamp(data.served_at) && Number.isFinite(stamp(data.valid_until))
      && Array.isArray(data.assets) && data.assets.length <= 4000 && data.universe_count === data.assets.length
      && data.assets.every(a => a?.exchange === 'bybit' && a.instrument_type === 'linear_perpetual'
        && /^[A-Z0-9]{1,30}USDT$/.test(a.instrument_id || '') && a.symbol === a.instrument_id
        && typeof a.asset_class === 'string' && a.exchange_status === 'Trading'
        && (a.name == null || typeof a.name === 'string')
        && (a.price == null || numeric(a.price)) && (a.change_24h_pct == null || numeric(a.change_24h_pct)))
      && new Set(data.assets.map(a => a.instrument_id)).size === data.assets.length;
  }
  const scoped = () => (catalogue?.assets || []).filter(a => context.matches(a, market.id, market.section));
  const name = a => window.AssetAnalysis?.assetName?.(a.instrument_id) || a.name || a.instrument_id + ' (name unavailable)';
  const identityMatches = (row, asset) => {
    const id = row?.identity || row;
    return id?.exchange === asset.exchange && id?.instrument_type === asset.instrument_type
      && row?.symbol === asset.instrument_id && (id.instrument_id || row.symbol) === asset.instrument_id;
  };
  function renderMarket() {
    const assets = scoped(), fresh = current(catalogue);
    window.MarketExplorer?.render($('embedded-explorer'), catalogue, assets, market.id, market.section);
    $('status').textContent = catalogue ? (fresh ? catalogue.status + ' catalogue' : 'STALE catalogue')
      + ' · Source ' + time(catalogue.source_at) : 'Market catalogue unavailable.';
    if (stocksLayout) $('status').textContent = catalogue ? time(catalogue.source_at) + ' · ' + (fresh ? catalogue.status : 'STALE') + ' · Bybit observations' : 'Timestamp unavailable · Market catalogue unavailable';
    $('source').textContent = catalogue
      ? 'Bybit USDT linear perpetual catalogue · ' + assets.length + ' matching instruments'
        + (catalogue.status === 'PARTIAL' ? ' · Partial coverage' : '') + (!fresh ? ' · Last known values' : '')
      : 'Bybit catalogue unavailable. Research and execution availability are unverified.';
    const cards = $('snapshot');
    cards.replaceChildren();
    const ranked = [...assets].sort((a, b) => (numeric(b.turnover_24h_usdt) ? b.turnover_24h_usdt : -1)
      - (numeric(a.turnover_24h_usdt) ? a.turnover_24h_usdt : -1));
    for (const asset of ranked.slice(0, 6)) {
      const card = node('article');
      const change = asset.change_24h_pct;
      const delta = node('p', numeric(change) ? (change > 0 ? '+' : '') + format(change) + '% · 24h' : '24h change unavailable');
      delta.dataset.tone = numeric(change) ? change > 0 ? 'up' : change < 0 ? 'down' : 'neutral' : 'neutral';
      card.append(node('h3', name(asset)), node('small', asset.instrument_id + ' · Bybit'),
        node('p', numeric(asset.price) ? format(asset.price) + ' USDT' : 'Price unavailable'), delta);
      cards.append(card);
    }
    if (!assets.length) cards.append(node('p', catalogue ? 'No matching instruments in this catalogue.' : 'No verified market data.'));
    const changes = assets.map(a => a.change_24h_pct).filter(numeric);
    $('breadth').textContent = changes.length
      ? (fresh ? '' : 'STALE · ') + changes.filter(v => v > 0).length + ' rising / '
        + changes.filter(v => v < 0).length + ' falling / ' + changes.filter(v => v === 0).length
        + ' unchanged · ' + changes.length + ' of ' + assets.length + ' catalogue instruments with 24h change'
      : 'Breadth unavailable.';
    const stockHost = document.getElementById('stock-breadth-host');
    if (stockHost && market.id === 'stocks' && market.section === 'stocks') {
      stockHost.hidden = false;
      document.getElementById('generic-breadth').hidden = true;
      window.StockBreadthPanel?.render(live?.overview?.stock_breadth, Date.now(), catalogue, current(catalogue), live?.market_price_history);
    }
    const select = $('news-asset'), previous = newsAsset;
    select.replaceChildren(new Option('Select an asset', ''));
    for (const a of [...assets].sort((a, b) => name(a).localeCompare(name(b))))
      select.add(new Option(name(a) + ' · ' + a.instrument_id, a.instrument_id));
    select.disabled = !fresh || !assets.length;
    if (fresh && assets.some(a => a.instrument_id === previous)) select.value = previous;
    else if (previous) clearNews();
  }
  function renderLive() {
    const performance = $('performance');
    performance.textContent = 'Live market performance unavailable.';
    const view = financialCache.display();
    live = view.data;
    window.HomeDemoPositions.render(view.data, false, view.diagnostics, view.retainedPositions);
    const source = view.retainedPositions || live?.open_positions, now = Date.now();
    const served = stamp(live?.served_at);
    const fresh = live?.mode === 'bybit_live' && live.version === 'live-read-api-v1'
      && served <= now + 30000 && now - served < 120000 && current(catalogue) && view.diagnostics.display !== 'RETAINED';
    const inventoryAvailable = fresh && source?.verified_inventory === true
      && source.inventory_availability === 'AVAILABLE' && stamp(source.expires_at) > now && Array.isArray(source.items);
    const account = $('account');
    account.textContent = inventoryAvailable
      ? 'Account-wide Open Positions: ' + source.items.length + ' Active · Bybit'
      : 'Account-wide open exposure unavailable' + (source?.verified_inventory ? ' · Last seen: ' + source.items.length : '') + '.';
    const metrics = live?.completed_trades?.performance?.statistics;
    if (fresh && metrics?.availability === 'AVAILABLE'
      && stamp(metrics.expires_at) > now && stamp(metrics.as_of) <= served
      && now - stamp(metrics.as_of) < 120000 && numeric(metrics.net_pnl_24h))
      account.textContent += ' · Account-wide 24h net P/L ' + format(metrics.net_pnl_24h) + ' USDT';
    const all = catalogue?.assets || [];
    const match = row => all.find(a => identityMatches(row, a));
    if ($('history')) $('history').replaceChildren(node('li', 'Market history unavailable.'));
    const history = live?.completed_trades, asOf = stamp(history?.as_of);
    if (!fresh || history?.availability !== 'AVAILABLE' || history.truncated === true || !Array.isArray(history.items)
        || !(stamp(history.expires_at) > now) || !(asOf <= served) || now - asOf >= 120000) return;
    const recent = history.items.filter(row => stamp(row.closed_at) > asOf - 86400000 && stamp(row.closed_at) <= asOf);
    if (history.items.some(row => !Number.isFinite(stamp(row.closed_at))) || recent.some(row => !match(row))) return;
    const keys = recent.map(row => row.id ? 'id:' + row.id
      : JSON.stringify([row.symbol, row.side, row.entered_at, row.closed_at, row.entry_price, row.exit_price]));
    if (new Set(keys).size !== keys.length) return;
    const trades = recent.filter(row => context.matches(match(row), market.id, market.section));
    if (!trades.every(row => numeric(row.net_pnl) || typeof row.net_pnl === 'string'
        && /^-?\d+(?:\.\d+)?$/.test(row.net_pnl) && Number.isFinite(Number(row.net_pnl)))) return;
    const historyList = $('history');
    if (historyList) {
      historyList.replaceChildren();
      for (const row of [...trades].sort((a,b)=>stamp(b.closed_at)-stamp(a.closed_at)))
        historyList.append(node('li', row.symbol + ' · ' + time(row.closed_at) + ' · Net ' + format(Number(row.net_pnl)) + ' USDT'));
      if (!trades.length) historyList.append(node('li', 'No classified closed trades in the last 24 hours.'));
    }
    const net = trades.reduce((sum, row) => sum + Number(row.net_pnl), 0);
    performance.textContent = '24h closed trades · ' + trades.length + ' · Net ' + format(net) + ' USDT · ' + time(history.as_of);
    performance.dataset.tone = net > 0 ? 'up' : net < 0 ? 'down' : 'neutral';
  }
  function clearNews() {
    newsAsset = '';
    $('analysis').href = '/asset-analysis/';
    $('news-content').replaceChildren(node('p', 'Select an asset to view its saved news themes.'));
  }
  $('news-asset').addEventListener('change', () => {
    const asset = $('news-asset').value;
    clearNews();
    if (!current(catalogue) || !scoped().some(a => a.instrument_id === asset)) {
      $('analysis').href = '/asset-analysis/';
      return;
    }
    newsAsset = asset;
    $('analysis').href = '/asset-analysis/?asset=' + encodeURIComponent(asset);
    // Each selection owns a separate host so late responses cannot replace another asset's news.
    const host = node('div');
    $('news-content').replaceChildren(host);
    window.EvolvingIntelligence?.mount(host, { asset });
  });
  async function read(url) {
    const response = await fetch(url, { credentials: 'omit', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw Error('Unavailable');
    return response.json();
  }
  let cataloguePending = false;
  async function refreshCatalogue() {
    if (cataloguePending || (catalogueAttempt && Date.now() - catalogueAttempt < 60000)) return;
    cataloguePending = true;
    catalogueAttempt = Date.now();
    try {
      const data = await read('https://v4.rrr.trading/v4/asset-catalogue');
      if (validCatalogue(data) && (!catalogue || stamp(data.observed_at) >= stamp(catalogue.observed_at))) {
        catalogue = data;
        window.HomeDemoPositions.setCatalogue(catalogue);
        window.AssetDisplayName?.registerCatalogue(catalogue);
        renderMarket();
        renderLive();
      }
    } catch { /* Retain validated classifications within the renderer's grace period. */ }
    finally { cataloguePending = false; }
  }
  async function refresh() {
    if (busy) return;
    busy = true;
    lastAttempt = Date.now();
    $('refresh').disabled = true;
    try {
    refreshCatalogue();
    try {
      const data = await read('https://v4.rrr.trading/v4/live');
      if (data?.mode === 'bybit_live') financialCache.accept(data);
      else financialCache.fail({state: 'VALIDATION_FAILED', reason: 'invalid_live_mode'});
    } catch {
      financialCache.fail({state: 'REQUEST_FAILED', reason: 'live_unavailable'});
    }
    live = financialCache.display().data;
    renderMarket();
    renderLive();
    $('panels').hidden = false;
    } finally {
      $('refresh').disabled = false;
      busy = false;
    }
  }
  $('refresh').addEventListener('click', refresh);
  window.AssetDisplayName?.loadNames();
  refresh();
  setInterval(() => {
    if (document.hidden) return;
    if (catalogue && !current(catalogue)) { renderMarket(); renderLive(); }
    else if (live) renderLive();
    if (market.id === 'stocks' && market.section === 'stocks') window.StockBreadthPanel?.render(live?.overview?.stock_breadth, Date.now(), catalogue, current(catalogue), live?.market_price_history);
  }, 10000);
  // Bybit inventory expires after 30 seconds. Match the homepage cadence.
  setInterval(() => { if (!document.hidden) refresh(); }, 15000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - lastAttempt >= 15000) refresh();
  });
})();
