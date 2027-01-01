'use strict';

(() => {
  const terminal = document.getElementById('home-research-terminal');
  if (!terminal) return;

  const status = terminal.querySelector('.home-terminal-status');
  const viewport = terminal.querySelector('.home-terminal-viewport');
  const list = terminal.querySelector('.home-terminal-events');
  const empty = terminal.querySelector('.home-terminal-empty');
  const heading = terminal.querySelector('#home-terminal-title');
  const creditWarning = terminal.querySelector('.home-terminal-credit-banner');
  const categories = new Set(['SCAN', 'FILTER', 'ANALYSIS', 'TECHNICAL', 'NEWS', 'MONITOR', 'RANK', 'AI', 'REJECTED', 'APPROVED', 'TRADE',
    'MARKET', 'POSITION', 'REVIEW', 'RISK', 'STATUS']);
  const phases = new Set(['RESEARCHING', 'WAITING', 'MONITORING', 'DEGRADED', 'DISABLED']);
  const aliases = new Map([
    ['DISCOVERY', 'SCAN'], ['SCREENING', 'FILTER'], ['ANALYSIS', 'TECHNICAL'],
    ['MOMENTUM', 'TECHNICAL'], ['BREAKOUT', 'TECHNICAL'], ['RANKING', 'RANK'],
  ]);
  const present = text => (window.AITerminology?.present(text) ?? text)
    .replace(/\bSOL(?:USDT)?\b/g, 'SOLANA').replace(/\b([A-Z0-9]{1,30})USDT\b/g, '$1');
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Australia/Brisbane', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const maxEvents = 100;
  const defaultPollInterval = 15000;
  const storageKey = 'rrr.home.research-activity.v1';
  const url = 'https://v4.rrr.trading/v4/live/research-activity';
  const active = () => !terminal.hidden && !document.hidden;
  const timestamp = value => typeof value === 'string' ? Date.parse(value) : NaN;
  const atTop = () => viewport.scrollTop < 12;
  const routinePositionEvent = (category, message) =>
    (category === 'POSITION' && message.startsWith('Bybit position monitoring refreshed marks and stop observations for ')) ||
    (category === 'RISK' && message.startsWith('Protection worker completed ')) ||
    (category === 'MARKET' && message.startsWith('Bybit WebSocket supplied fresh prices for ')) ||
    (category === 'STATUS' && ([
      'Position monitoring observation expired.',
      'Position monitoring resumed reporting current observations.',
      'Bybit WebSocket observation expired.',
      'Bybit WebSocket resumed reporting current observations.',
    ].includes(message) || message.startsWith('Bybit WebSocket supplied fresh quotes for ')));

  let history = new Map();
  const rendered = new Map();
  let telemetry = null;
  let positionSnapshot = null;
  let failed = false;
  let retryDelay = defaultPollInterval;
  let pollTimer, statusTimer, scrollbarTimer, request;
  let following = true;
  let feedTimer, lastPaint = 0;
  const important = row => ['REVIEW', 'RISK', 'TRADE', 'APPROVED', 'REJECTED', 'STATUS'].includes(row.category) ||
    (row.category === 'FILTER' && /Entry deferred because position capacity was reached\.?/i.test(row.message));

  const windowKey = row => Math.floor(timestamp(row.at) / 900000);
  const latest = rows => rows.reduce((a, b) => timestamp(a.at) >= timestamp(b.at) ? a : b);
  const derived = (key, rows, category, message) => ({key, row:{at:latest(rows).at, category, message, completed:true}});
  const summarize = rows => {
    const output = [], windows = new Map(), activity = new Map(), statuses = new Map(), breadth = new Map();
    const retain = (key, row) => output.push({key,row});
    const bucket = (map, key) => { if (!map.has(key)) map.set(key, []); return map.get(key); };
    const capacityNotice = value => /Entry deferred because position capacity was reached\.?/i.test(value || '');
    const compacted = [];
    for (const row of rows) {
      const previous = compacted.at(-1);
      if (previous && capacityNotice(previous.message) && capacityNotice(row.message))
        compacted[compacted.length-1] = row;
      else compacted.push(row);
    }
    for (const row of compacted) {
      if (['STATUS','FILTER'].includes(row.category) && capacityNotice(row.message)) {
        retain('capacity-filled', {...row, message:'Position capacity is full or reserved. Monitoring open trades.'}); continue;
      }
      const win = windowKey(row), msg = row.message;
      if (/protection|protective stop|reconcil|failed live checks|worker unavailable/i.test(msg) &&
          ['RISK','REJECTED','TRADE'].includes(row.category)) {
        retain(JSON.stringify([row.at,row.category,msg]),row); continue;
      }
      if (row.category==='REJECTED' && /live .*order|execution|fill|exchange position|exchange protection/i.test(msg)) {
        retain(JSON.stringify([row.at,row.category,msg]),row); continue;
      }
      if (row.category === 'SCAN' || row.category === 'FILTER' || row.category === 'RANK' ||
          (row.category === 'REJECTED' && /unavailable|could not be verified|failed validation/i.test(msg)) ||
          (row.category === 'AI' && /SOL assessments attempted: \d+\./.test(msg)) ||
          (row.category === 'REJECTED' && /chose NO TRADE/i.test(msg))) {
        bucket(windows, win).push(row); continue;
      }
      if (row.category === 'TECHNICAL') {
        if (/^Market context · 15m Bybit breadth:/i.test(msg)) {
          const key = JSON.stringify(['MARKET', win]);
          breadth.set(key,{...row,category:'MARKET',message:msg.replace(/^Market context · /i,'')}); continue;
        }
        if (/^(?:Prepared technical evidence|Calculated EMA|Mapped swing|Measured momentum|Timeframe signals|Measured price volatility|Evaluated relative volume|The worker gathered technical evidence)/i.test(msg)) continue;
        const asset = msg.match(/^([A-Z0-9]{1,30}):/)?.[1];
        const key = JSON.stringify([row.category,asset || msg]);
        const prior = activity.get(key);
        if (!prior || timestamp(row.at) > timestamp(prior.at)) activity.set(key, row);
        continue;
      }
      if (['NEWS','MONITOR'].includes(row.category)) {
        const key = JSON.stringify([row.category,msg]);
        const prior = activity.get(key);
        if (!prior || timestamp(row.at) > timestamp(prior.at)) activity.set(key, row);
        continue;
      }
      if (row.category === 'ANALYSIS' && /Market context/.test(msg) ||
          (row.category === 'MARKET' && (/^\d+m Bybit breadth:/i.test(msg) || /^Crypto breadth:/i.test(msg)))) {
        const key = JSON.stringify([row.category, win]);
        breadth.set(key,row); continue;
      }
      if (row.category === 'STATUS' && /partial coverage|unavailable|failed|expired|interruption|resumed/i.test(msg)) {
        bucket(statuses, JSON.stringify([win,msg])).push(row); continue;
      }
      retain(JSON.stringify([row.at,row.category,msg]),row);
    }
    for (const [win, items] of windows) {
      const discovery = items.filter(r => r.category === 'SCAN');
      const screening = items.filter(r => r.category === 'FILTER' && /screening|shortlist/i.test(r.message));
      if (discovery.length || screening.length) {
        const count = text => text.match(/(?:pool of|shortlisted|discovery evaluated a pool of) (\d+)/i)?.[1];
        const parts = [];
        const pool=discovery.filter(r=>/evaluated .*pool/i.test(r.message));
        const classes=discovery.filter(r=>/Bybit discovery found/i.test(r.message));
        const other=discovery.filter(r=>!pool.includes(r)&&!classes.includes(r));
        if (pool.length) parts.push('Discovery and liquidity screening evaluated ' + (count(latest(pool).message) || 'an unreported number of') + ' instruments');
        if (classes.length) parts.push([...new Set(classes.map(r=>r.message.replace(/\.$/,'')))].join('; '));
        if (other.length) parts.push([...new Set(other.map(r=>r.message.replace(/\.$/,'')))].join('; '));
        if (screening.length) parts.push('shortlisted ' + (count(latest(screening).message) || 'an unreported number of'));
        retain('discovery:'+win, derived('discovery:'+win,[...discovery,...screening],'SCAN',parts.join('; ')+'.').row);
      }
      const otherFilters=items.filter(r=>r.category==='FILTER'&&!/screening|shortlist/i.test(r.message));
      for(const row of new Map(otherFilters.map(r=>[r.message,r])).values()) retain(
        JSON.stringify([win,'filter',row.message]),{...row,at:latest(otherFilters).at});
      const rankRows = new Map();
      for (const r of items.filter(r=>r.category==='RANK')) {
        const m = r.message.match(/^(.+?) ranked #(\d+)(.*)\.$/);
        if (!m) continue;
        const side = m[3].match(/\b(LONG|SHORT)\b/);
        const score = m[3].match(/opportunity score (-?\d+(?:\.\d+)?)/);
        rankRows.set(m[1],{rank:Number(m[2]),name:m[1],side:side?.[1],score:score?.[1]});
      }
      const ranks = [...rankRows.values()].sort((a,b)=>a.rank-b.rank);
      const rankItems=items.filter(r=>r.category==='RANK');
      if (ranks.length) retain('rank:'+win, derived('rank:'+win,rankItems,'RANK',
        'Top opportunities: '+ranks.slice(0,3).map(r=>'#'+r.rank+' '+r.name+(r.side?' '+r.side:'')+(r.score?' · opportunity score '+r.score:'')).join(' · ')+'.').row);
      else for (const row of rankItems) retain(JSON.stringify([row.at,row.category,row.message]),row);
      const assessments=items.filter(r=>r.category==='AI' && /SOL assessments attempted: \d+\./.test(r.message));
      if (assessments.length) retain('assessments:'+win,derived('assessments:'+win,assessments,'AI',latest(assessments).message).row);
      const missing = items.filter(r => r.category === 'REJECTED' && /unavailable|could not be verified|failed validation/i.test(r.message));
      if (missing.length) {
        const names = [...new Set(missing.map(r=>r.message.match(/^([A-Z0-9]{1,30}USDT):/)?.[1]).filter(Boolean))];
        const excludedCount = names.length || new Set(missing.map(r=>r.message)).size;
        retain('missing:'+win, derived('missing:'+win,missing,'FILTER',
          'Excluded '+excludedCount+' candidate'+(excludedCount===1?'':'s')+' because required evidence was unavailable'+(names.length?': '+names.join(', '):'')+'.').row);
      }
      const noTradeByAsset = new Map();
      for (const r of items.filter(r=>r.category==='REJECTED' && /chose NO TRADE/i.test(r.message))) {
        noTradeByAsset.set(r.message.match(/^([A-Z0-9]{1,30}USDT):/)?.[1] || r.message,r);
      }
      const noTrade = [...noTradeByAsset.values()];
      if (noTrade.length === 1) {
        const row = noTrade[0];
        retain('no-trade:'+win, {...row, category:'REJECTED',
          message:row.message.replace(/\. Confidence: (high|moderate|low)\./i, ' · $1 confidence.')});
      } else if (noTrade.length) {
        const confidence = {high:0,moderate:0,low:0};
        for (const row of noTrade) { const c=row.message.match(/Confidence: (high|moderate|low)/i)?.[1]?.toLowerCase(); if(c) confidence[c]++; }
        const distribution=Object.entries(confidence).filter(([,n])=>n).map(([c,n])=>c+' '+n).join(', ');
        retain('no-trade:'+win, derived('no-trade:'+win,noTrade,'AI',
          noTrade.length+' NO TRADE assessment'+(noTrade.length===1?'':'s')+' summarized'+(distribution?'; confidence: '+distribution:'')+'.').row);
      }
      const patternByMessage = new Map();
      for (const r of items.filter(r=>r.category==='ANALYSIS' && /RSI divergence|continuation signal|breakout reference|breakout signal/i.test(r.message))) patternByMessage.set(r.message,r);
      const patterns = [...patternByMessage.values()];
      if (patterns.length) {
        const names=[...new Set(patterns.map(r=>r.message.match(/^([A-Z0-9]{1,30}USDT)/)?.[1]).filter(Boolean))];
        const references=patterns.filter(r=>/potential .*breakout reference|breakout reference levels/i.test(r.message)).length;
        const confirmed=patterns.filter(r=>/confirmed breakout signal/i.test(r.message)).length;
        const kinds=[...new Set(patterns.map(r=>/RSI divergence/i.test(r.message)?'RSI divergence':/continuation signal/i.test(r.message)?'trend continuation':'breakout observation'))];
        const caution=references?' Potential breakout references are not confirmed signals.':'';
        retain('patterns:'+win,derived('patterns:'+win,patterns,'ANALYSIS',kinds.join(', ')+': '+patterns.length+' observation'+(patterns.length===1?'':'s')+(names.length?' across '+names.join(', '):'')+'.'+(confirmed?' Confirmed breakout signals: '+confirmed+'.':'')+caution).row);
      }
    }
    for (const [key,row] of activity) retain('activity:'+key,row);
    for (const row of breadth.values()) retain('breadth:'+row.message,row);
    for (const [key, items] of statuses) {
      const row=derived(key,items,'STATUS',items[0].message+(items.length>1?' (repeated '+items.length+' times).':'' )).row;
      retain(key,row);
    }
    return output.sort((a,b)=>timestamp(a.row.at)-timestamp(b.row.at));
  };

  function renderStatus() {
    clearTimeout(statusTimer);
    const now = telemetry ? telemetry.servedAt + performance.now() - telemetry.receivedAt : NaN;
    const current = !failed && telemetry?.availability === 'CURRENT' && now < telemetry.expiresAt;
    let label = failed || telemetry?.availability === 'UNAVAILABLE' ? 'UNAVAILABLE' : telemetry ? 'STALE' : 'CONNECTING';
    let title = label === 'STALE' ? 'AI trading engine unavailable · telemetry stale' : 'AI trading engine unavailable';
    let phase = '';
    let delay = current ? telemetry.expiresAt - now : Infinity;
    const worker = telemetry?.components.find(row => row.label === 'Trading worker');
    if (current) for (const component of telemetry.components) if (component.expiresAt > now) delay = Math.min(delay, component.expiresAt - now);
    const creditBlocked = telemetry?.creditBalanceExhausted === true;
    if (creditWarning) creditWarning.hidden = !creditBlocked;
    if (creditBlocked) {
      title = 'AI assessments blocked – automatic recovery pending';
      phase = 'DEGRADED';
      label = 'BLOCKED';
    } else if (current) {
      phase = telemetry.phase;
      const windows = telemetry.windows;
      const workerAvailable = windows?.workerAvailable && (!worker || (worker.state === 'CURRENT' && now < worker.expiresAt));
      const cap = positionSnapshot;
      const capacityFresh = cap?.capacityCurrent === true && cap.expiresAt > Date.now();
      const verifiedInventoryFull = cap?.verifiedInventoryFull === true && cap.expiresAt > Date.now();
      const slots = capacityFresh ? cap.availableSlots : null;
      if (capacityFresh || verifiedInventoryFull) delay = Math.min(delay, cap.expiresAt - Date.now());
      const live = lane => workerAvailable && lane && ['STARTED','RUNNING'].includes(lane.state) && Number.isFinite(lane.observedAt) && lane.observedAt <= now && Number.isFinite(lane.activeUntil) && now < lane.activeUntil;
      const entry = windows?.entry, review = windows?.position_review;
      const reviewing = live(review) && review.state === 'RUNNING' && review.eligible > 0;
      const researching = live(entry) && entry.eligible !== 0;
      const capacityPause = windows?.entryPaused && windows.entryRestrictionCode === 'MAX_POSITIONS_REACHED';
      const fullCapacity = capacityFresh && slots === 0;
      const suffix = slots === null ? ' – slot availability unknown' : ` – ${slots} slot${slots === 1 ? '' : 's'} available`;
      if (phase === 'DISABLED') title = 'AI trading paused';
      else if ((windows?.entryPaused && !capacityPause) || entry?.state === 'BLOCKED') {
        title = 'AI entries temporarily blocked'; phase = 'DEGRADED';
      }
      else if (!workerAvailable || phase === 'DEGRADED' || ['FAILED','UNAVAILABLE'].includes(entry?.state)) {
        title = 'AI monitoring delayed – entry status unknown'; phase = 'DEGRADED';
      }
      else if (capacityPause && !(fullCapacity || verifiedInventoryFull)) {
        title = 'Position limit reported – checking current positions'; phase = 'DEGRADED';
      }
      else if (capacityPause || fullCapacity || verifiedInventoryFull) {
        title = `AI monitoring – ${cap.occupiedSlots} of ${cap.positionLimit} positions filled`;
      }
      else if (reviewing && (!researching || review.observedAt >= entry.observedAt)) { title = 'AI monitoring open positions'; phase = 'REVIEWING'; }
      else if (researching) title = `AI researching next trade${suffix}`;
      else if (entry?.state === 'NO_ELIGIBLE_WORK' || entry?.state === 'ALLOWANCE_REACHED' || entry?.eligible === 0) title = 'AI waiting for eligible candidates';
      else if (entry?.state === 'WAITING' || entry?.state === 'COMPLETED' || entry?.state === 'PARTIAL') title = 'AI waiting for fresh market evidence';
      else title = `AI researching next trade${suffix}`;
      label = phase === 'DEGRADED' ? 'DEGRADED' : phase === 'DISABLED' ? 'DISABLED' : 'LIVE';
      if (!workerAvailable) label = 'DEGRADED';
      for (const lane of [entry, review]) if (lane?.observedAt && live(lane)) delay = Math.min(delay, lane.activeUntil-now);
    }
    terminal.dataset.state = label;
    terminal.dataset.phase = phase;
    if (status.textContent !== label) status.textContent = label;
    if (heading.textContent !== title) heading.textContent = title;
    if (current && active() && Number.isFinite(delay)) statusTimer = setTimeout(renderStatus, Math.max(1, delay));
  }
  function makeLine(row) {
    const element = document.createElement('li');
    const stamp = document.createElement('time');
    stamp.dateTime = new Date(row.at).toISOString();
    stamp.textContent = time.format(Date.parse(row.at));
    stamp.title = stamp.dateTime;
    const category = document.createElement('span');
    category.className = 'home-terminal-category';
    category.textContent = row.category;
    element.dataset.category = row.category;
    const content = document.createElement('span');
    content.className = 'home-terminal-content';
    const message = document.createElement('span');
    message.className = 'home-terminal-message';
    message.textContent = row.message;
    content.append(message);
    if (row.completed) {
      const check = document.createElement('span');
      check.className = 'home-terminal-check';
      check.setAttribute('aria-hidden', 'true');
      content.append(check);
    }
    element.append(stamp, category, content);
    return element;
  }

  function updateLine(element, row) {
    const stamp = element.querySelector('time');
    stamp.dateTime = new Date(row.at).toISOString();
    stamp.textContent = time.format(Date.parse(row.at));
    stamp.title = stamp.dateTime;
    const category = element.querySelector('.home-terminal-category');
    category.textContent = row.category;
    element.dataset.category = row.category;
    const content = element.querySelector('.home-terminal-content');
    let message = content.querySelector('.home-terminal-message');
    if (!message) {
      message = [...content.children].find(child => !child.classList.contains('home-terminal-check'));
      if (!message) message = document.createElement('span');
      message.className = 'home-terminal-message';
      if (!message.parentNode) content.prepend(message);
    }
    message.textContent = row.message;
    const check = content.querySelector('.home-terminal-check');
    if (row.completed && !check) {
      const badge = document.createElement('span');
      badge.className = 'home-terminal-check';
      badge.setAttribute('aria-hidden', 'true');
      content.append(badge);
    } else if (!row.completed && check) check.remove();
  }

  function paint(animateFrom = Infinity) {
    const top = viewport.scrollTop;
    const anchor = following ? null : [...list.children].find(node =>
      node.offsetTop + node.offsetHeight > top);
    const offset = anchor?.offsetTop ?? 0;
    const created = [];
    const visible = summarize([...history.values()]);
    const visibleKeys = new Set(visible.map(item=>item.key));
    for (const [key, node] of rendered) {
      if (!visibleKeys.has(key)) {
        node.remove();
        rendered.delete(key);
      }
    }
    let next = list.firstElementChild;
    for (const {key,row} of visible.reverse()) {
      let node = rendered.get(key);
      const signature = JSON.stringify(row);
      if (!node) {
        node = makeLine(row);
        node._activitySignature = signature;
        rendered.set(key,node);
        if (timestamp(row.at) >= animateFrom) created.push(node);
      } else if (node._activitySignature !== signature) {
        updateLine(node,row);
        node._activitySignature = signature;
      }
      if (node === next) next = next.nextElementSibling;
      else list.insertBefore(node,next);
    }
    empty.hidden = rendered.size > 0;
    if (following && active()) {
      viewport.scrollTop = 0;
    } else if (anchor?.isConnected) {
      viewport.scrollTop = top + anchor.offsetTop - offset;
    }
    if (created.length && active() && !reducedMotion.matches) {
      for (const node of created) {
        node.querySelector('.home-terminal-content').animate([{opacity:0.65},{opacity:1}],
          {duration:180, easing:'ease-out'});
      }
    }
  }

  function recordEvents(rows, servedAt, animate, persist = true) {
    const previous = history;
    const additions = new Map();
    const newest = timestamp([...previous.values()].at(-1)?.at);
    for (const row of rows) {
      const at = timestamp(row?.at);
      let category = aliases.get(row?.category) ?? row?.category;
      if (category === 'POSITION' && /^[A-Z0-9]{1,30}USDT: AI position review recorded (HOLD|PROTECT|REDUCE|EXIT)\.$/.test(row.message || '')) category = 'REVIEW';
      if (!categories.has(category) || !Number.isFinite(at) || at > servedAt ||
          typeof row.message !== 'string' || !row.message.trim() || row.message.length > 180 ||
          routinePositionEvent(category, row.message)) continue;
      if (row.category === 'SOL' && row.message.startsWith('No SOL entry assessments')) continue;
      const message = present(category === 'REVIEW' ? row.message.replace('AI position review recorded ', 'AI recommended ') : row.message);
      const key = JSON.stringify([at, category, message]);
      if (!previous.has(key)) additions.set(key, {at: row.at, category, message, completed: row.completed === true});
    }
    if (!additions.size) return;
    history = new Map([...previous, ...additions].sort((a, b) => timestamp(a[1].at) - timestamp(b[1].at)).slice(-maxEvents));
    if (history.size === previous.size && [...history.keys()].every(key => previous.has(key))) return;

    // Reconcile the projection once so an immediate paint cannot consume new rows.
    const repaint = () => {
      feedTimer = null;
      lastPaint = performance.now();
      paint(animate ? (Number.isFinite(newest) ? newest : -Infinity) : Infinity);
    };
    if (!animate || [...additions.values()].some(important) || performance.now() - lastPaint >= 5000) {
      clearTimeout(feedTimer);
      repaint();
    } else if (!feedTimer) {
      feedTimer = setTimeout(repaint, Math.max(1, 5000 - (performance.now() - lastPaint)));
    }
    if (persist) {
      try { localStorage.setItem(storageKey, JSON.stringify([...history.values()])); } catch {}
    }
  }

  function restore() {
    try {
      const raw = localStorage.getItem(storageKey);
      const rows = raw && raw.length <= 40000 ? JSON.parse(raw) : null;
      if (Array.isArray(rows) && rows.length <= maxEvents) recordEvents(rows, Date.now(), false, false);
    } catch {}
  }

  function parseWindows(raw) {
    if (!raw || !raw.entry || !raw.position_review) return null;
    const lane = value => ({
      state: ['STARTED','RUNNING','COMPLETED','PARTIAL','NO_ELIGIBLE_WORK','WAITING','UNAVAILABLE',
        'BLOCKED','FAILED','MISSED','DISABLED','ALLOWANCE_REACHED','DEADLINE_EXHAUSTED'].includes(value.state) ? value.state : 'UNAVAILABLE',
      nextAt: timestamp(value.next_scheduled_at), observedAt: timestamp(value.observed_at),
      activeUntil: timestamp(value.active_until),
      eligible: Number.isInteger(value.eligible) && value.eligible >= 0 ? value.eligible : null
    });
    return {entry:lane(raw.entry), position_review:lane(raw.position_review),
      positionsExpireAt: timestamp(raw.positions_expires_at),
      openPositions: Number.isInteger(raw.open_positions) && raw.open_positions >= 0 ? raw.open_positions : null,
      entryPaused: raw.entry_paused === true, workerAvailable: raw.worker_available === true,
      entryRestrictionCode: typeof raw.entry_restriction_code === 'string' ? raw.entry_restriction_code : '',
      restriction: typeof raw.entry_restriction === 'string' ? raw.entry_restriction.slice(0,160) : ''};
  }

  async function refresh() {
    if (!active() || request) return;
    const controller = new AbortController();
    request = controller;
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(url, {signal: controller.signal, credentials: 'omit',
        headers: {Accept: 'application/json'}});
      if (!response.ok) throw Error('research_telemetry_unavailable');
      const data = await response.json();
      const servedAt = timestamp(data?.served_at), expiresAt = timestamp(data?.expires_at);
      if (data?.version !== 'live-research-activity-v1' || data.mode !== 'bybit_live' || data.read_only !== true ||
          !['CURRENT', 'STALE', 'UNAVAILABLE'].includes(data.availability) || !Number.isFinite(servedAt) ||
          (data.availability !== 'UNAVAILABLE' && !Number.isFinite(expiresAt)) ||
          !Array.isArray(data.events) || data.events.length > maxEvents) throw Error('invalid_research_telemetry');
      if (!active()) return;
      const components = Object.values(data.components || {}).slice(0, 8).flatMap(row => {
        const deadline = timestamp(row?.expires_at);
        return row && typeof row.label === 'string' && row.label.length <= 32 && Number.isFinite(deadline) ?
          [{label: row.label, state: row.state, expiresAt: deadline,
            note: typeof row.note === 'string' ? row.note.slice(0, 100) : ''}] : [];
      });
      const animate = telemetry !== null && !reducedMotion.matches;
      telemetry = {availability: data.availability, servedAt, expiresAt, receivedAt: performance.now(), components,
        phase: phases.has(data.phase) ? data.phase : '',
        creditBalanceExhausted: data.sol_credit_balance_exhausted === true,
        windows: parseWindows(data.assessment_windows), nextEntryAt: timestamp(data.next_assessment_at),
        note: typeof data.note === 'string' ? data.note.slice(0, 220) : 'Waiting for new worker activity.'};
      failed = false;
      const interval = data.poll_interval_seconds;
      retryDelay = Number.isInteger(interval) && interval >= 5 && interval <= 15
        ? interval * 1000 : defaultPollInterval;
      recordEvents(data.events, servedAt, animate);
    } catch {
      if (active()) {
        failed = true;
        retryDelay = Math.min(retryDelay * 2, 120000);
      }
    } finally {
      clearTimeout(timeout);
      request = null;
      if (active()) {
        renderStatus();
        pollTimer = setTimeout(refresh, retryDelay);
      }
    }
  }

  function sync() {
    clearTimeout(pollTimer);
    if (active()) {
      if (following) viewport.scrollTop = 0;
      renderStatus();
      refresh();
    } else {
      clearTimeout(statusTimer);
      clearTimeout(feedTimer);
      feedTimer = null;
      paint();
      request?.abort();
    }
  }

  window.HomeResearchTerminal = Object.freeze({
    recordMarketContext(frames, now) {
      if (!Number.isFinite(now)) return;
      const frame = frames.find(item => item.label === '15 Min' && item.state === 'CURRENT');
      if (!frame || !Number.isInteger(frame.covered) || frame.covered <= 0) return;
      const message = `Market context · 15m Bybit breadth: ${frame.up}% rising, ${frame.down}% falling · ${frame.covered}/${frame.tracked} instruments covered.`;
      recordEvents([{at: frame.source, category: 'ANALYSIS', message, completed: true}], now, active() && rendered.size > 0);
    },
  });

  function manualScroll() {
    following = false;
    viewport.classList.add('is-scrolling');
    clearTimeout(scrollbarTimer);
    scrollbarTimer = setTimeout(() => {
      viewport.classList.remove('is-scrolling');
      if (atTop()) following = true;
    }, 1000);
  }

  window.addEventListener('rrr-v4-home-position-snapshot', event => {
    const data = event.detail?.data;
    const capacity = data?.entry_capacity;
    const inventory = data?.open_positions;
    const capacityObserved = timestamp(capacity?.as_of);
    const expires = timestamp(capacity?.expires_at);
    const inventoryObserved = timestamp(inventory?.as_of);
    const inventoryExpires = timestamp(inventory?.expires_at);
    const verifiedInventory = data?.version === 'live-read-api-v1' && data.mode === 'bybit_live' &&
      inventory?.availability === 'AVAILABLE' && inventory.verified_inventory === true &&
      Array.isArray(inventory.items) && Number.isFinite(inventoryObserved) &&
      inventoryObserved <= Date.now() && Date.now() < inventoryExpires;
    const validPositionLimit = Number.isInteger(capacity?.position_limit) && capacity.position_limit > 0;
    const inventoryCountMatches = Number.isInteger(capacity?.occupied_slots) && capacity.occupied_slots >= 0 &&
      verifiedInventory && inventory.items.length === capacity.occupied_slots;
    const consistent = validPositionLimit &&
      Number.isInteger(capacity?.occupied_slots) && capacity.occupied_slots >= 0 &&
      Number.isInteger(capacity?.reserved_slots) && capacity.reserved_slots >= 0 &&
      Number.isInteger(capacity?.available_slots) && capacity.available_slots >= 0 &&
      capacity.occupied_slots + capacity.reserved_slots + capacity.available_slots === capacity.position_limit &&
      inventoryCountMatches;
    const currentCapacity = capacity?.version === 'live-entry-capacity-v1' &&
      capacity.availability === 'CURRENT' && consistent &&
      Number.isFinite(capacityObserved) && capacityObserved <= Date.now() &&
      Number.isFinite(expires) && Date.now() < expires;
    const verifiedFullInventory = capacity?.version === 'live-entry-capacity-v1' &&
      capacity.availability === 'STALE' && validPositionLimit && inventoryCountMatches &&
      capacity.occupied_slots === capacity.position_limit &&
      timestamp(capacity.inventory_as_of) === inventoryObserved &&
      timestamp(capacity.inventory_expires_at) === inventoryExpires;
    positionSnapshot = currentCapacity || verifiedFullInventory ? {
        positionLimit:capacity.position_limit, occupiedSlots:capacity.occupied_slots,
        reservedSlots:currentCapacity ? capacity.reserved_slots : null,
        availableSlots:currentCapacity ? capacity.available_slots : null,
        capacityCurrent:currentCapacity, verifiedInventoryFull:verifiedFullInventory,
        expiresAt:currentCapacity ? expires : inventoryExpires,
      } : null;
    renderStatus();
  });
  new MutationObserver(sync).observe(terminal, {attributes: true, attributeFilter: ['hidden']});
  for (const event of ['wheel', 'touchstart', 'pointerdown']) {
    viewport.addEventListener(event, manualScroll, {passive: true});
  }
  viewport.addEventListener('keydown', event => {
    if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', ' '].includes(event.key)) manualScroll();
  });
  viewport.addEventListener('scroll', () => {
    following = atTop();
  }, {passive: true});
  document.addEventListener('visibilitychange', sync);
  restore();
  sync();
})();
