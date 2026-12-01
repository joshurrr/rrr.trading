'use strict';

(() => {
  const terminal = document.getElementById('home-research-terminal');
  if (!terminal) return;

  const status = terminal.querySelector('.home-terminal-status');
  const viewport = terminal.querySelector('.home-terminal-viewport');
  const list = terminal.querySelector('.home-terminal-events');
  const empty = terminal.querySelector('.home-terminal-empty');
  const note = terminal.querySelector('.home-terminal-note');
  const categories = new Set(['SCAN', 'FILTER', 'ANALYSIS', 'RANK', 'AI', 'REJECTED', 'APPROVED', 'TRADE', 'WORKER']);
  const legacyCategories = new Map([
    ['DISCOVERY', 'SCAN'], ['SCREENING', 'FILTER'], ['TECHNICAL', 'ANALYSIS'],
    ['MOMENTUM', 'ANALYSIS'], ['BREAKOUT', 'ANALYSIS'], ['RANKING', 'RANK'], ['SOL', 'AI'],
  ]);
  const present = text => window.AITerminology?.present(text) ?? text;
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Australia/Brisbane', hour: '2-digit', minute: '2-digit', second: '2-digit'
  });
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const maxEvents = 32;
  const maxWorkerEvents = 8;
  const pollInterval = 15000;
  const url = 'https://v4.rrr.trading/v4/live/research-activity';
  let events = new Map();
  let telemetry = null;
  let failed = false;
  let retryDelay = pollInterval;
  let timer, statusTimer, request;
  const active = () => !terminal.hidden && !document.hidden;
  const timestamp = value => typeof value === 'string' ? Date.parse(value) : NaN;

  function renderStatus() {
    clearTimeout(statusTimer);
    const now = telemetry ? telemetry.servedAt + performance.now() - telemetry.receivedAt : NaN;
    const current = !failed && telemetry?.availability === 'CURRENT' && now < telemetry.expiresAt;
    let label = 'CONNECTING';
    let message = 'Connecting to worker telemetry.';
    if (failed || telemetry?.availability === 'UNAVAILABLE') {
      label = 'UNAVAILABLE';
      message = events.size ? 'Telemetry unavailable. Showing last recorded events.' : 'Worker telemetry is currently unavailable.';
    } else if (current) {
      label = 'LIVE';
      message = telemetry.nextAssessmentAt > now ?
        'Waiting for the next scheduled assessment window · ' + time.format(telemetry.nextAssessmentAt) + ' AEST' :
        telemetry.note;
      const updateAt = telemetry.nextAssessmentAt > now ?
        Math.min(telemetry.expiresAt, telemetry.nextAssessmentAt) : telemetry.expiresAt;
      if (active()) statusTimer = setTimeout(renderStatus, updateAt - now);
    } else if (telemetry) {
      label = 'STALE';
      message = events.size ? 'Worker telemetry is stale. Showing last recorded events.' : 'Worker telemetry is stale.';
    }
    terminal.dataset.state = label;
    if (status.textContent !== label) status.textContent = label;
    note.textContent = present(message);
  }

  function recordEvents(rows, servedAt) {
    let changed = false;
    const previousKeys = [...events.keys()];
    const follow = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 24;
    for (const row of rows) {
      const at = timestamp(row?.at);
      const label = legacyCategories.get(row?.category) ?? row?.category;
      if (!categories.has(label) || !Number.isFinite(at) || at > servedAt ||
          typeof row.message !== 'string' || !row.message.trim() || row.message.length > 160) continue;
      if (row.category === 'SOL' && row.message.startsWith('No SOL entry assessments')) continue;
      const key = JSON.stringify([at, label, row.message]);
      if (events.has(key)) continue;
      const element = document.createElement('li');
      const stamp = document.createElement('time');
      stamp.dateTime = new Date(at).toISOString();
      stamp.textContent = time.format(at);
      stamp.title = stamp.dateTime;
      const category = document.createElement('span');
      category.className = 'home-terminal-category';
      category.textContent = label;
      element.dataset.category = label;
      const message = document.createElement('span');
      message.textContent = present(row.message);
      element.append(stamp, category, message);
      events.set(key, {at, element});
      changed = true;
    }
    if (!changed) return;
    const ordered = [...events].sort((a, b) => a[1].at - b[1].at);
    let workersToDrop = ordered.filter(([, row]) => row.element.dataset.category === 'WORKER').length - maxWorkerEvents;
    events = new Map(ordered.filter(([, row]) => {
      if (row.element.dataset.category !== 'WORKER' || workersToDrop <= 0) return true;
      workersToDrop -= 1;
      return false;
    }).slice(-maxEvents));
    if (previousKeys.length === events.size && previousKeys.every(key => events.has(key))) return;
    const anchor = [...events.values()].find(row => row.element.parentNode === list)?.element;
    const previousOffset = anchor?.offsetTop ?? 0;
    const previousScroll = viewport.scrollTop;
    list.replaceChildren(...[...events.values()].map(row => row.element));
    empty.hidden = true;
    if (follow) {
      viewport.scrollTo({top: viewport.scrollHeight, behavior: previousKeys.length && !reducedMotion.matches ? 'smooth' : 'instant'});
    } else if (anchor) {
      viewport.scrollTop = previousScroll + anchor.offsetTop - previousOffset;
    }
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
          !Array.isArray(data.events) || data.events.length > 24) throw Error('invalid_research_telemetry');
      if (!active()) return;
      telemetry = {availability: data.availability, servedAt, expiresAt, receivedAt: performance.now(),
        nextAssessmentAt: timestamp(data.next_assessment_at),
        note: typeof data.note === 'string' && data.note.length <= 120 ? data.note : 'Waiting for new worker activity.'};
      failed = false;
      retryDelay = pollInterval;
      recordEvents(data.events, servedAt);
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
        timer = setTimeout(refresh, retryDelay);
      }
    }
  }

  function sync() {
    clearTimeout(timer);
    if (active()) {
      renderStatus();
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
      recordEvents([{at: frame.source, category: 'ANALYSIS', message}], now);
    },
  });

  new MutationObserver(sync).observe(terminal, {attributes: true, attributeFilter: ['hidden']});
  document.addEventListener('visibilitychange', sync);
  sync();
})();
