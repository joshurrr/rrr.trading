'use strict';
// Single shared header for every public page.
(() => {
const mount = document.querySelector('[data-site-header]');
if (!mount) return;
const framed = window.frameElement?.id === 'page-content' && !!window.parent.SiteNavigation;
const showCalendar = !framed && mount.hasAttribute('data-banner-calendar');
if (framed) document.documentElement.classList.add('radio-framed');
const modes = [
  { key: 'home', href: 'https://rrr.trading/', label: 'OVERVIEW', menu: 'HOME', icon: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M12 12 18.5 5.5"/>' },
  { key: 'intelligence', href: 'https://rrr.trading/market-conditions/', label: 'NEWS', icon: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 11h18"/>' },
  { key: 'v4-trading', href: 'https://v4.rrr.trading/', label: 'ASSETS', icon: '<path d="m13 2-9 12h7l-1 8 10-12h-7l1-8Z"/>' },
  { key: 'tools', href: 'https://admin.rrr.trading/', label: 'ADMIN', icon: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/>' }
];
// The shared header is the sole source of primary navigation destinations.
const analysisLinks = [
  { href: '/news/', label: 'News &amp; Themes' },
  { href: '/macro/', label: 'Market Conditions' },
  { href: '/schedule/', label: 'Economic Calendar' }
];
const assetLinks = [
  { href: '/asset-explorer/', label: 'Asset Explorer' },
  { href: '/asset-analysis/', label: 'Asset Analysis' }
];
mount.innerHTML = `<a class="skip" href="${document.getElementById('overview-main') ? '#overview-main' : '#main'}">Skip to content</a><header class="site-header shell">
<a class="brand" href="https://rrr.trading/" aria-label="RRR.Trading home"><span class="brand-mark" aria-hidden="true">RRR<span>↗</span></span><span class="brand-name">RRR.TRADING</span></a>
<div class="header-tools"><div class="radio" aria-label="Radio RRR live player"><button type="button" id="radio-toggle" aria-label="Play Radio RRR" aria-pressed="false" hidden>▶</button><strong><a href="https://radiorrr.com" target="_blank" rel="noopener noreferrer">RadioRRR.com</a></strong><audio id="radio-audio" controls preload="none"></audio></div><span class="header-note"><i class="dot" aria-hidden="true"></i><span id="radio-status" role="status">Live trading music</span></span></div><div class="header-content"><div class="header-status-block"><div class="header-programme"><p class="header-session-title">Loading Brisbane time…</p></div><p id="header-market-status" role="status"></p>${showCalendar ? '<a id="header-announcement" class="header-announcement" href="/schedule/" aria-live="polite"><span class="header-announcement-title">Economic calendar data unavailable</span><time hidden></time></a>' : ''}</div><div class="header-targets"><span class="header-target-label">TARGET TRADES:</span><div id="header-assets" class="header-assets" aria-label="Shared Top 10 selection"><span class="header-asset-note">Loading saved Top 10…</span></div></div><p class="header-commentary">We find assets and automatically trade them during this program</p></div></header>`;
mount.insertAdjacentHTML('beforeend', `<nav class="operating-modes" aria-label="Primary navigation">${modes.map(mode => {
  const link = `<a class="mode-button" href="${mode.href}" data-page="${mode.key}">${mode.key === 'home' ? '<span class="live-dot" aria-hidden="true"></span>' : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${mode.icon}</svg>`}<span>${mode.label}</span></a>`;
  if (['intelligence','v4-trading'].includes(mode.key)) return `<div class="intelligence-navigation"><button type="button" class="mode-button" data-page="${mode.key}" aria-expanded="false" aria-controls="${mode.key}-shortcuts">${link.slice(link.indexOf('<svg'),link.lastIndexOf('</a>'))} <span aria-hidden="true">▾</span></button><div id="${mode.key}-shortcuts" class="intelligence-shortcuts" hidden>${(mode.key === 'intelligence' ? analysisLinks : assetLinks).map(item => `<a href="https://rrr.trading${item.href}">${item.label}</a>`).join('')}</div></div>`;
  return link;
}).join('')}</nav>`);
if (framed) { mount.hidden = true; mount.querySelector('#radio-audio').remove(); }
mount.querySelectorAll('.intelligence-navigation').forEach(nav => {
  const menu = nav.querySelector('.intelligence-shortcuts');
  const toggle = nav.querySelector('button');
  const close = () => { menu.hidden = true; toggle.setAttribute('aria-expanded','false'); };
  toggle.addEventListener('click', () => { const open = menu.hidden; menu.hidden = !open; toggle.setAttribute('aria-expanded',String(open)); });
  toggle.addEventListener('keydown', event => { if (event.key === 'ArrowDown') { event.preventDefault(); menu.hidden = false; toggle.setAttribute('aria-expanded','true'); menu.querySelector('a').focus(); } });
  nav.addEventListener('keydown', event => { if(event.key === 'Escape') { event.preventDefault(); close(); toggle.focus(); } });
  nav.addEventListener('focusout', event => { if(!nav.contains(event.relatedTarget)) close(); });
  document.addEventListener('click', event => { if(!nav.contains(event.target) || event.target.closest('.intelligence-shortcuts a')) close(); });
});
// One presentation clock and hero selection for every page. Existing universe
// renderers supply their saved responses; informational pages use the same public feed.
// Regular cash-equity hours in each exchange's local minutes since midnight.
// Exchange holidays and special hours are outside this schedule.
const sessions = [
  ['AUSTRALIA', 'AUSTRALIAN SESSION', 'Australian', 'Australia/Sydney', [[10 * 60, 16 * 60]]],
  ['ASIA', 'ASIAN SESSION', 'Asian', 'Asia/Tokyo', [[9 * 60, 11 * 60 + 30], [12 * 60 + 30, 15 * 60 + 30]]],
  ['ASIA', 'ASIAN SESSION', 'Asian', 'Asia/Hong_Kong', [[9 * 60 + 30, 12 * 60], [13 * 60, 16 * 60]]],
  ['EUROPE', 'EUROPEAN SESSION', 'European', 'Europe/London', [[8 * 60, 16 * 60 + 30]]],
  ['US', 'US SESSION', 'US', 'America/New_York', [[9 * 60 + 30, 16 * 60]]],
].map(([region, label, market, timeZone, windows]) => ({
  region, label, market, windows,
  clock: new Intl.DateTimeFormat('en-US', {
    timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }),
}));
const openSessions = now => sessions.filter(({clock, windows}) => {
  const {weekday, hour, minute} = Object.fromEntries(clock.formatToParts(now).map(({type, value}) => [type, value]));
  const localMinute = Number(hour) * 60 + Number(minute);
  return weekday !== 'Sat' && weekday !== 'Sun'
    && windows.some(([open, close]) => localMinute >= open && localMinute < close);
});
const activeSessions = (now = new Date()) => [...new Set(openSessions(now).map(({region}) => region))];
// During overlaps, give priority to the US, Europe, Asia, then Australia.
const sessionName = (now = new Date()) => openSessions(now).at(-1)?.label ?? 'MARKETS CLOSED';
const brisbaneClock = new Intl.DateTimeFormat('en-AU', {
  timeZone: 'Australia/Brisbane', weekday: 'long', day: '2-digit', month: 'short',
  hour: '2-digit', minute: '2-digit', hour12: true,
});
const heading = mount.querySelector('.header-session-title');
const marketStatus = mount.querySelector('#header-market-status');
const marketList = new Intl.ListFormat('en-AU', { type: 'conjunction' });
const updateSession = () => {
  const now = new Date();
  const {weekday, day, month, hour, minute, dayPeriod} = Object.fromEntries(
    brisbaneClock.formatToParts(now).map(({type, value}) => [type, value])
  );
  const title = `ITS ${weekday.toUpperCase()} - ${day} ${month.toUpperCase()} ${hour}:${minute}${dayPeriod.toLowerCase()}`;
  if (heading.textContent !== title) heading.textContent = title;

  const openMarkets = [...new Set(openSessions(now).map(({market}) => market))];
let status = 'Regular stock market sessions are closed';
  if (openMarkets.length === 1 && openMarkets[0] === 'US') {
    status = 'US markets are open - YAY!';
  } else if (openMarkets.length) {
    status = `${marketList.format(openMarkets)} markets are open and trading`;
  }
  if (marketStatus.textContent !== status) marketStatus.textContent = status;
};
function startCalendarBanner() {
  const banner = mount.querySelector('#header-announcement');
  const title = banner.querySelector('.header-announcement-title');
  const time = banner.querySelector('time');
  const dayMs = 24 * 60 * 60 * 1000;
  const dateFormat = new Intl.DateTimeFormat('en-AU', {
    timeZone: 'Australia/Brisbane', day: 'numeric', month: 'short',
  });
  const timeFormat = new Intl.DateTimeFormat('en-AU', {
    timeZone: 'Australia/Brisbane', hour: 'numeric', minute: '2-digit', hour12: true,
  });
  const stamp = value => typeof value === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(value)
    ? Date.parse(value) : NaN;
  const excluded = new Set(['CANCELLED', 'POSTPONED', 'MISSING_FROM_SOURCE', 'CONFIRMED_RELEASED', 'RELEASED', 'COMPLETED']);
  let snapshot;
  let calendarValid = false;
  let refreshAt = 0;

  function render(now) {
    const fresh = snapshot && now >= snapshot.generated - 30000 &&
      now - snapshot.generated <= dayMs && now < snapshot.expires;
    const due = fresh ? snapshot.events.filter(event => now < event.at) : [];
    const next = due[0];
    banner.hidden = false;
    if (!next) {
      title.textContent = calendarValid && fresh
        ? 'No upcoming high-impact announcements'
        : 'Economic calendar data unavailable';
      time.hidden = true;
      banner.title = title.textContent;
      return;
    }

    const day = dateFormat.format(next.at);
    const date = day === dateFormat.format(now) ? '' : day + ' ';
    const when = date + timeFormat.format(next.at).replace(/\s/g, '') + ' AEST';
    title.textContent = 'Major release · ' + next.title;
    time.hidden = false;
    time.dateTime = new Date(next.at).toISOString();
    time.textContent = when;
    if (due.length > 1) time.textContent += ` · +${due.length - 1} more`;
    banner.title = title.textContent + ' · ' + time.textContent;
  }

  async function readCalendar() {
    try {
      const response = await fetch('https://api.rrr.trading/api/schedule/economic', {
        credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) return;
      const data = await response.json();
      const generated = stamp(data?.generated_at);
      const expires = stamp(data?.expires_at);
      if (data?.schema_version !== 1 || !['ok', 'partial'].includes(data.status) || data.stale === true ||
          !Number.isFinite(generated) || !(expires > generated) || !Array.isArray(data.events)) {
        snapshot = null;
        calendarValid = false;
        return;
      }

      const events = new Map();
      for (const event of data.events.slice(0, 500)) {
        if (event?.impact !== 'HIGH' || event.impact_verified !== true || event.time_status !== 'VERIFIED' ||
            event.stale === true || excluded.has(event.event_status) || excluded.has(event.event_risk?.state) ||
            typeof event.title !== 'string' || !event.title.trim()) continue;
        const at = stamp(event.scheduled_at);
        if (!Number.isFinite(at) || stamp(event.actual_release_at) <= Date.now()) continue;
        const name = event.title.trim();
        const key = JSON.stringify([at, event.country, name.toLowerCase()]);
        events.set(key, {at, title: name});
      }
      snapshot = {generated, expires, events: [...events.values()].sort((a, b) => a.at - b.at)};
      calendarValid = data.status === 'ok';
    } catch {
      // Keep an earlier verified calendar through a temporary request failure until its expiry.
    } finally {
      render(Date.now());
    }
  }

  return () => {
    const now = Date.now();
    render(now);
    if (!document.hidden && now >= refreshAt) {
      refreshAt = now + 5 * 60 * 1000;
      readCalendar();
    }
  };
}
const updateCalendar = showCalendar ? startCalendarBanner() : null;
// Align every page to the same UTC minute boundary rather than page-load time.
const updateBanner = () => {updateSession();updateCalendar?.();};
const tick=()=>{updateBanner();setTimeout(tick,60000-Date.now()%60000);};
tick();
document.addEventListener('visibilitychange',()=>{if(!document.hidden)updateBanner();});
let opportunitySnapshot = null;
const renderAssets=data=>{
  if (framed) window.parent.SiteNavigation.renderAssets(data);
  const target=mount.querySelector('#header-assets'), assets=data?.assets;
  const generated=Date.parse(data?.generated_at), expires=Date.parse(data?.valid_until);
  const valid=data?.schema_version===1&&['ok','stale'].includes(data.status)&&typeof data.universe_version==='string'&&Number.isFinite(generated)&&generated<=Date.now()+30000&&Number.isFinite(expires)&&expires>generated&&Array.isArray(assets)&&assets.length===10&&new Set(assets.map(a=>a?.pair)).size===10&&assets.every((a,i)=>a?.rank===i+1&&/^[A-Z0-9]{1,20}$/.test(a.symbol)&&a.pair===a.symbol+'/USDT:USDT'&&typeof a.opportunity_score==='number'&&Number.isFinite(a.opportunity_score)&&a.opportunity_score>=0&&a.opportunity_score<=100&&typeof a.reason==='string');
  opportunitySnapshot = valid ? data : null;
  const stale=valid&&(data.status==='stale'||Date.now()>expires);
  const signature=JSON.stringify({symbols:valid?assets.map(a=>a.symbol):[],state:valid?stale?'stale':'current':'unavailable'});
  if(target.dataset.selection===signature)return;
  target.dataset.selection=signature;target.replaceChildren();
  if(valid)assets.forEach((asset,index)=>{const b=document.createElement('button');b.type='button';b.className=`header-asset header-asset-${index%4}`;b.textContent=asset.symbol;b.dataset.intelligenceSymbol=asset.symbol;b.setAttribute('aria-haspopup','dialog');b.setAttribute('aria-label',`Inspect ${asset.symbol} asset intelligence`);target.append(b);});
  if(!valid||stale){const note=document.createElement('span');note.className='header-asset-note';note.textContent=valid?'Saved Top 10 · stale selection':'Top 10 selection unavailable';target.append(note);}
};
// Retained for cached callers; market sentiment is no longer shown in the banner.
const renderSentiment=()=>{};
window.SiteHeader=Object.freeze({activeSessions,sessionName,renderAssets,renderSentiment,opportunityFor: symbol => { const d=opportunitySnapshot, asset=d?.assets.find(a=>a.symbol===symbol); return asset ? { symbol, asset, current:d.status==='ok', assessment:{generated_at:d.generated_at,valid_until:d.valid_until,universe_version:d.universe_version,membership:'top',poolEligible:asset.approved_for_new_entries} } : null; }});
window.homepageActiveSessions=activeSessions;
const pageOwnsUniverse=[...document.scripts].some(s=>/(?:^|\/)(?:trading-universe|trading-universe-bot|asset-explorer)\.js$/.test(new URL(s.src||location.href).pathname));
if(document.body.id!=='home' && !pageOwnsUniverse && !window.SiteNavigation){
  let busy=false;
  const refresh=async()=>{if(busy)return;busy=true;try{const response=await fetch('https://api.rrr.trading/api/trading-universe',{cache:'no-store',signal:AbortSignal.timeout(20000)});if(!response.ok)throw Error('Unavailable');renderAssets(await response.json());}catch{renderAssets(null);}finally{busy=false;}};
  refresh();setInterval(()=>{if(!document.hidden)refresh();},60000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
}

const audio = document.querySelector('#radio-audio');
const visualiser = document.createElement('canvas');
visualiser.className = 'radio-visualiser';
visualiser.setAttribute('aria-hidden', 'true');
visualiser.hidden = true;
visualiser.width = 420;
visualiser.height = 116;
mount.querySelector('.header-tools').append(visualiser);
const toggle = document.querySelector('#radio-toggle');
const status = document.querySelector('#radio-status');
if (audio) {
audio.controls = false;
audio.hidden = true;
toggle.hidden = false;
const streamURL = 'https://stream.radiorrr.com/radio.mp3';
audio.crossOrigin = 'anonymous';
audio.src = streamURL;
let freshConnection = false;
let retryStartup = false;
let corsFallbackUsed = false;
let analysisUnavailable = false;
let audioContext;
let analyser;
let source;
let frameId;
let resumePending = false;
let samples;
let levels = Array(28).fill(0);
let recentHighs = Array(28).fill(0);
let recentLows = Array(28).fill(0);
let trends = Array(28).fill(1);
let bandReady = Array(28).fill(false);
let bassEnvelope = 0;
let bassBaseline = 0;
let kickPulse = 0;
let connectionTimer;
let playAttempt = 0;
function clearConnectionTimer() {
  clearTimeout(connectionTimer);
  connectionTimer = undefined;
}
function waitForStream() {
  if (connectionTimer) return;
  connectionTimer = setTimeout(() => streamFailed('Stream timed out · Retry'), 15000);
}
function radioState(playing, message) {
  if (!playing) stopVisualiser();
  toggle.textContent = playing ? 'Ⅱ' : '▶';
  toggle.setAttribute('aria-label', playing ? 'Pause Radio RRR' : 'Play Radio RRR');
  toggle.setAttribute('aria-pressed', String(playing));
  status.textContent = message;
}
function stopVisualiser() {
  if (frameId) cancelAnimationFrame(frameId);
  frameId = undefined;
  visualiser.hidden = true;
  for (const property of ['--radio-kick-glow','--radio-kick-spread','--radio-kick-alpha','--radio-kick-scale','--radio-kick-ring']) {
    toggle.style.removeProperty(property);
  }
  if (audioContext && audioContext.state === 'running') void audioContext.suspend().catch(() => {});
}
function prepareAnalyser() {
  if (analyser || corsFallbackUsed) return;
  if (!audioContext) {
    analysisUnavailable = true;
    status.textContent = 'Live audio playing · visualiser unavailable';
    return;
  }
  try {
    // canplay in anonymous CORS mode confirms the stream permits Web Audio access.
    if (!source) source = audioContext.createMediaElementSource(audio);
    analyser = audioContext.createAnalyser();
    analyser.fftSize = 4096;
    analyser.smoothingTimeConstant = 0.72;
    source.connect(analyser);
    analyser.connect(audioContext.destination);
    samples = new Uint8Array(analyser.frequencyBinCount);
    if (!audio.paused) resumeVisualiser();
  } catch {
    analyser = undefined;
    analysisUnavailable = true;
    if (source) {
      try { source.connect(audioContext.destination); } catch { /* Already connected directly. */ }
      void audioContext.resume().catch(() => {});
    }
    status.textContent = 'Live audio playing · analysis unavailable';
  }
}
function renderVisualiser() {
  if (!analyser || audio.paused || document.hidden || audioContext.state !== 'running') {
    stopVisualiser();
    return;
  }
  analyser.getByteFrequencyData(samples);
  const ctx = visualiser.getContext('2d');
  const width = visualiser.width;
  const height = visualiser.height;
  ctx.clearRect(0, 0, width, height);
  ctx.lineCap = 'square';
  const nyquist = audioContext.sampleRate / 2;
  const minFreq = 35;
  const maxFreq = Math.min(16000, nyquist);
  const bassFrom = Math.max(1, Math.floor(40 / nyquist * samples.length));
  const bassTo = Math.max(bassFrom + 1, Math.ceil(150 / nyquist * samples.length));
  let bassSum = 0;
  for (let bin = bassFrom; bin < bassTo && bin < samples.length; bin++) bassSum += samples[bin];
  const bassEnergy = bassSum / Math.max(1, Math.min(bassTo, samples.length) - bassFrom) / 255;
  bassEnvelope = bassEnergy > bassEnvelope ? bassEnvelope + (bassEnergy - bassEnvelope) * 0.55 : bassEnvelope * 0.84;
  bassBaseline += (bassEnvelope - bassBaseline) * 0.025;
  const kickAttack = Math.max(0, bassEnvelope - bassBaseline - 0.035);
  kickPulse = Math.max(Math.min(1, kickAttack * 4.5), kickPulse * 0.82);
  const impact = Math.min(1, kickPulse + bassEnvelope * 0.12);
  toggle.style.setProperty('--radio-kick-glow', `${8 + impact * 26}px`);
  toggle.style.setProperty('--radio-kick-spread', `${14 + impact * 36}px`);
  toggle.style.setProperty('--radio-kick-alpha', String(0.15 + impact * 0.6));
  toggle.style.setProperty('--radio-kick-scale', String(1 + impact * 0.055));
  toggle.style.setProperty('--radio-kick-ring', `${impact * 6}px`);
  const count = levels.length;
  const slotWidth = width / count;
  const bodyWidth = slotWidth * 0.72;
  const chartTop = 28;
  const chartBottom = height - 8;
  const yFor = value => chartBottom - Math.sqrt(Math.max(0, value)) * (chartBottom - chartTop);
  for (let i = 0; i < count; i++) {
    const low = minFreq * (maxFreq / minFreq) ** (i / count);
    const high = minFreq * (maxFreq / minFreq) ** ((i + 1) / count);
    const from = Math.max(1, Math.floor(low / nyquist * samples.length));
    const to = Math.max(from + 1, Math.ceil(high / nyquist * samples.length));
    let sum = 0;
    for (let bin = from; bin < to && bin < samples.length; bin++) sum += samples[bin];
    let energy = sum / Math.max(1, Math.min(to, samples.length) - from) / 255;
    const isBass = i < 9;
    if (isBass) energy *= 0.95;
    const target = isBass ? Math.min(0.82, energy ** 1.35) : Math.min(0.95, energy ** 0.78);
    if (!bandReady[i]) {
      levels[i] = target;
      recentHighs[i] = target;
      recentLows[i] = target;
      bandReady[i] = true;
    }
    const open = levels[i];
    levels[i] = target > open ? open + (target - open) * 0.88 : open + (target - open) * 0.84;
    const close = levels[i];
    const delta = close - open;
    if (delta > 0.025) trends[i] = 1;
    else if (delta < -0.025) trends[i] = -1;
    recentHighs[i] = Math.max(close, recentHighs[i] - 0.006);
    recentLows[i] = Math.min(close, recentLows[i] + 0.006);
    const x = i * slotWidth + (slotWidth - bodyWidth) / 2;
    const center = i * slotWidth + slotWidth / 2;
    const openY = yFor(open);
    const closeY = yFor(close);
    const bodyTop = Math.min(openY, closeY);
    const bodyHeight = Math.max(4, Math.abs(closeY - openY));
    const highY = yFor(recentHighs[i]);
    const lowY = yFor(recentLows[i]);
    const peakStrength = Math.min(1, close * 0.65 + (recentHighs[i] - recentLows[i]) * 1.6);
    const color = trends[i] > 0 ? '#00e676' : '#ff5252';
    ctx.shadowColor = color;
    ctx.shadowBlur = 3 + peakStrength * 12;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(center, highY);
    ctx.lineTo(center, lowY);
    ctx.stroke();
    const bodyGradient = ctx.createLinearGradient(0, bodyTop, 0, bodyTop + bodyHeight);
    bodyGradient.addColorStop(0, trends[i] > 0 ? '#8affbd' : '#ffaaa5');
    bodyGradient.addColorStop(0.35, color);
    bodyGradient.addColorStop(1, color);
    ctx.fillStyle = bodyGradient;
    ctx.fillRect(x, bodyTop, bodyWidth, bodyHeight);
    ctx.shadowBlur = 0;
  }
  frameId = requestAnimationFrame(renderVisualiser);
}
function resumeVisualiser() {
  if (!analyser || audio.paused || document.hidden || frameId || resumePending) return;
  resumePending = true;
  void audioContext.resume().then(() => {
    resumePending = false;
    if (!audio.paused && !document.hidden && !frameId) {
      visualiser.hidden = false;
      frameId = requestAnimationFrame(renderVisualiser);
    }
  }).catch(() => { resumePending = false; status.textContent = 'Live audio playing · analysis unavailable'; });
}
function streamFailed(message, retry = true) {
  clearConnectionTimer();
  freshConnection = true;
  if (retry && retryStartup) {
    retryStartup = false;
    void startPlayback('Reconnecting…');
    return;
  }
  retryStartup = false;
  ++playAttempt;
  audio.pause();
  radioState(false, message);
}
async function startPlayback(message) {
  const attempt = ++playAttempt;
  if (!corsFallbackUsed) {
    audio.crossOrigin = 'anonymous';
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!audioContext && AudioContextClass) {
      try { audioContext = new AudioContextClass(); } catch { audioContext = undefined; }
    }
  }
  if (freshConnection || audio.error || audio.ended) {
    // Force a new connection only after an interruption. First play
    // uses the direct station URL already set on the audio element.
    const url = new URL(streamURL);
    url.searchParams.set('reconnect', String(Date.now()) + '-' + attempt);
    audio.src = url.href;
    audio.load();
    freshConnection = false;
  }
  toggle.textContent = 'Ⅱ';
  toggle.setAttribute('aria-label', 'Cancel Radio RRR connection');
  status.textContent = message;
  waitForStream();
  try { await audio.play(); }
  catch (error) {
    if (attempt === playAttempt) streamFailed('Stream unavailable · Retry', error?.name !== 'NotAllowedError');
  }
}
toggle.addEventListener('click', () => {
  if (!audio.paused && !audio.error && !audio.ended && !freshConnection) {
    retryStartup = false;
    ++playAttempt;
    clearConnectionTimer();
    audio.pause();
    return;
  }
  retryStartup = true;
  void startPlayback('Connecting…');
});
audio.addEventListener('playing', () => {
  retryStartup = false;
  clearConnectionTimer();
  radioState(true, analysisUnavailable ? 'Live audio playing · visualiser unavailable' : 'Live audio playing');
  resumeVisualiser();
});
audio.addEventListener('pause', () => {
  if (!audio.paused || freshConnection || audio.ended) return;
  clearConnectionTimer();
  radioState(false, 'Paused · Press play');
});
for (const event of ['waiting', 'stalled']) audio.addEventListener(event, () => {
  if (audio.paused) return;
  stopVisualiser();
  status.textContent = 'Buffering…';
  waitForStream();
});
audio.addEventListener('ended', () => streamFailed('Stream ended · Retry', false));
audio.addEventListener('error', () => {
  if (!audio.error) return;
  if (!corsFallbackUsed && audio.crossOrigin === 'anonymous') {
    // A failed CORS response must not prevent ordinary media playback.
    corsFallbackUsed = true;
    audio.removeAttribute('crossorigin');
    stopVisualiser();
    retryStartup = true;
    streamFailed('Retrying audio · analysis unavailable');
    return;
  }
  streamFailed('Stream unavailable · Retry');
});
audio.addEventListener('canplay', prepareAnalyser);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopVisualiser();
  else if (!audio.paused) resumeVisualiser();
});


}
const links = [...mount.querySelectorAll('.operating-modes [data-page]')];
const onHome = location.hostname === 'rrr.trading' && ['/', '/index.html'].includes(location.pathname);
function activate(key) {
  const onHome = location.hostname === 'rrr.trading' && ['/', '/index.html'].includes(location.pathname);
  links.forEach(link => {
    if (link.dataset.page === key) link.setAttribute('aria-current', onHome && key !== 'home' ? 'location' : 'page');
    else link.removeAttribute('aria-current');
  });
}
function currentPage() {
  const path = location.pathname;
  const onHome = location.hostname === 'rrr.trading' && ['/', '/index.html'].includes(path);
  const botPage = window.BotRegistry.bots.some(bot => path === bot.dashboard.replace(/\/$/,'') || path.startsWith(bot.dashboard)) || path === '/demo' || path.startsWith('/demo/') || path.startsWith('/website/demo/');
  const pageKey = botPage ? 'bots' : (path === '/reports.html' || path.startsWith('/reports/') ? 'reports' : document.body.dataset.page || path.split('/').filter(Boolean)[0]);
  const adminPage = location.hostname === 'admin.rrr.trading' || ['rrr.trading','v4.rrr.trading'].includes(location.hostname) && path.startsWith('/admin');
  const intelligence = location.hostname === 'rrr.trading' && ['macro','news','themes','crypto-scanner','market-conditions','research-news','trading-assessment','schedule'].includes(pageKey);
  const assets = location.hostname === 'rrr.trading' && ['asset-analysis','asset-explorer'].includes(pageKey);
  activate(onHome ? 'home' : adminPage ? 'tools' : assets ? 'v4-trading' : intelligence ? 'intelligence' : pageKey);
  mount.querySelectorAll('.intelligence-shortcuts a').forEach(link => { if (link.pathname === path || link.pathname + 'index.html' === path) link.setAttribute('aria-current','page'); else link.removeAttribute('aria-current'); });
}
currentPage();
window.addEventListener('hashchange', currentPage);

})();
