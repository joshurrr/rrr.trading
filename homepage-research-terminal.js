'use strict';

(() => {
  const terminal = document.getElementById('home-research-terminal');
  if (!terminal) return;

  const status = terminal.querySelector('.home-terminal-status');
  const creditBanner = terminal.querySelector('.home-terminal-credit-banner');
  const viewport = terminal.querySelector('.home-terminal-viewport');
  const list = terminal.querySelector('.home-terminal-events');
  const empty = terminal.querySelector('.home-terminal-empty');
  const note = terminal.querySelector('.home-terminal-note');
  const categories = new Set(['SCAN', 'FILTER', 'ANALYSIS', 'RANK', 'AI', 'REJECTED', 'APPROVED', 'TRADE',
    'MARKET', 'POSITION', 'RISK', 'STATUS']);
  const phases = new Set(['RESEARCHING', 'WAITING', 'MONITORING', 'DEGRADED', 'DISABLED']);
  const aliases = new Map([
    ['DISCOVERY', 'SCAN'], ['SCREENING', 'FILTER'], ['TECHNICAL', 'ANALYSIS'],
    ['MOMENTUM', 'ANALYSIS'], ['BREAKOUT', 'ANALYSIS'], ['RANKING', 'RANK'], ['SOL', 'AI'],
  ]);
  const present = text => window.AITerminology?.present(text) ?? text.replace(/\bSOL\b/g, 'AI');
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
  let pending = new Set();
  let telemetry = null;
  let failed = false;
  let retryDelay = defaultPollInterval;
  let pollTimer, statusTimer, renderTimer, scrollbarTimer, request;
  let following = true;

  function renderStatus() {
    clearTimeout(statusTimer);
    const exhausted = !failed && telemetry?.creditBalanceExhausted === true;
    creditBanner.hidden = !exhausted;
    const now = telemetry ? telemetry.servedAt + performance.now() - telemetry.receivedAt : NaN;
    const researchComponents = telemetry?.components.filter(row =>
      row.label === 'Trading worker' || row.label === 'Market breadth') ?? [];
    const current = !failed && researchComponents.some(row =>
      ['CURRENT', 'DEGRADED'].includes(row.state) && now < row.expiresAt);
    let label = 'CONNECTING';
    let message = 'Connecting to research telemetry.';
    let phase = '';
    if (failed || telemetry?.availability === 'UNAVAILABLE') {
      label = 'UNAVAILABLE';
      message = failed ? 'Research feed unavailable. Retrying.' : 'Waiting for worker observations.';
      if (history.size) message += ' Showing last recorded events.';
    } else if (telemetry) {
      const issues = telemetry.components.filter(row => row.state === 'DEGRADED' || now >= row.expiresAt);
      const researchIssues = issues.filter(row => row.label === 'Trading worker' || row.label === 'Market breadth');
      let delay = Math.min(telemetry.expiresAt - now,
        ...telemetry.components.map(row => row.expiresAt - now).filter(value => value > 0));
      if (current) {
        phase = exhausted || researchIssues.length ? 'DEGRADED' : telemetry.phase;
        label = ['DEGRADED', 'DISABLED'].includes(phase) ? phase : 'LIVE';
        message = telemetry.note;
        const remaining = telemetry.nextAssessmentAt - now;
        if (label === 'LIVE' && phase !== 'RESEARCHING' && remaining > 0) {
          const seconds = Math.ceil(remaining / 1000);
          const countdown = String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
          message = message.replace(/\.$/, '') + ' · Scheduled AI window in ' + countdown;
          delay = Math.min(delay, remaining % 1000 || 1000);
        }
      } else {
        label = 'STALE';
        message = issues.length ? issues.map(row => row.label).join(', ') + ' stale.' : 'Research telemetry is stale.';
        if (history.size) message += ' Showing last recorded events.';
      }
      if (current && active()) statusTimer = setTimeout(renderStatus, Math.max(1, delay));
    }
    terminal.dataset.state = label;
    terminal.dataset.phase = phase;
    if (status.textContent !== label) status.textContent = label;
    const displayMessage = present(message);
    const countdown = /( · Scheduled AI window in )(\d{2}:\d{2})$/.exec(displayMessage);
    if (countdown && note.textContent !== displayMessage) {
      const highlight = document.createElement('span');
      highlight.className = 'home-terminal-countdown';
      highlight.textContent = countdown[2];
      note.replaceChildren(document.createTextNode(displayMessage.slice(0, countdown.index) + countdown[1]), highlight);
    } else if (!countdown && note.textContent !== displayMessage) {
      note.textContent = displayMessage;
    }
    note.title = note.textContent;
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

  function paint(keys, animate = false) {
    const top = viewport.scrollTop;
    const anchor = following ? null : [...list.children].find(node =>
      node.offsetTop + node.offsetHeight > top);
    const offset = anchor?.offsetTop ?? 0;
    const created = [];
    for (const [key, node] of rendered) {
      if (!history.has(key)) {
        node.remove();
        rendered.delete(key);
      }
    }
    let next = null;
    for (const [key, row] of history) {
      let node = rendered.get(key);
      if (!node && keys.has(key)) {
        node = makeLine(row);
        list.insertBefore(node, next);
        rendered.set(key, node);
        created.push(node);
      }
      if (node) next = node;
    }
    empty.hidden = rendered.size > 0;
    if (following && active()) {
      viewport.scrollTop = 0;
    } else if (anchor?.isConnected) {
      viewport.scrollTop = top + anchor.offsetTop - offset;
    }
    if (animate) {
      const newest = list.firstElementChild;
      if (following && created.includes(newest)) {
        list.animate([{transform: 'translateY(-' + newest.offsetHeight + 'px)'}, {transform: 'none'}],
          {duration: 220, easing: 'ease-out'});
      }
      for (const node of created) {
        node.querySelector('.home-terminal-content').animate([
          {clipPath: 'inset(0 100% 0 0)', opacity: 0.45},
          {clipPath: 'inset(0 0 0 0)', opacity: 1},
        ], {duration: 220, easing: 'steps(12, end)'});
      }
    }
  }

  function drain() {
    if (!active() || renderTimer || !pending.size) return;
    if (reducedMotion.matches) {
      paint(pending);
      pending.clear();
      return;
    }
    const key = pending.values().next().value;
    pending.delete(key);
    paint(new Set([key]), true);
    renderTimer = setTimeout(() => {
      renderTimer = null;
      drain();
    }, 280);
  }

  function recordEvents(rows, servedAt, animate, persist = true) {
    const previous = history;
    const additions = new Map();
    const newest = timestamp([...previous.values()].at(-1)?.at);
    for (const row of rows) {
      const at = timestamp(row?.at);
      const category = aliases.get(row?.category) ?? row?.category;
      if (!categories.has(category) || !Number.isFinite(at) || at > servedAt ||
          typeof row.message !== 'string' || !row.message.trim() || row.message.length > 180 ||
          routinePositionEvent(category, row.message)) continue;
      if (row.category === 'SOL' && row.message.startsWith('No SOL entry assessments')) continue;
      const message = present(row.message);
      const key = JSON.stringify([at, category, message]);
      if (!previous.has(key)) additions.set(key, {at: row.at, category, message, completed: row.completed === true});
    }
    if (!additions.size) return;
    history = new Map([...previous, ...additions].sort((a, b) => timestamp(a[1].at) - timestamp(b[1].at)).slice(-maxEvents));
    if (history.size === previous.size && [...history.keys()].every(key => previous.has(key))) return;

    const immediate = new Set();
    for (const [key, row] of history) {
      if (!additions.has(key)) continue;
      if (animate && (!Number.isFinite(newest) || timestamp(row.at) >= newest)) pending.add(key);
      else immediate.add(key);
    }
    pending = new Set([...history.keys()].filter(key => pending.has(key)));
    // Keep history visible when a full rolling buffer replaces the old one.
    if (!immediate.size && ![...rendered.keys()].some(key => history.has(key)) && pending.size) {
      const key = pending.values().next().value;
      pending.delete(key);
      immediate.add(key);
    }
    if (immediate.size || rendered.size + pending.size > history.size) paint(immediate);
    if (persist) {
      try { localStorage.setItem(storageKey, JSON.stringify([...history.values()])); } catch {}
    }
    drain();
  }

  function restore() {
    try {
      const raw = localStorage.getItem(storageKey);
      const rows = raw && raw.length <= 40000 ? JSON.parse(raw) : null;
      if (Array.isArray(rows) && rows.length <= maxEvents) recordEvents(rows, Date.now(), false, false);
    } catch {}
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
        nextAssessmentAt: timestamp(data.next_assessment_at),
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
    clearTimeout(renderTimer);
    renderTimer = null;
    if (active()) {
      if (following) viewport.scrollTop = 0;
      renderStatus();
      drain();
      refresh();
    } else {
      clearTimeout(statusTimer);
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
