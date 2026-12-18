'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(require.resolve('./site-header.js'), 'utf8');
const calendar = source.slice(source.indexOf('function startCalendarBanner()'), source.indexOf('const updateCalendar ='));
const start = Date.parse('2026-12-18T13:30:00Z');
const hour = 3600000;
const iso = n => new Date(n).toISOString();
const event = (title, at, extra = {}) => ({
  title, scheduled_at: iso(at), impact: 'HIGH', impact_verified: true,
  time_status: 'VERIFIED', country: 'US', ...extra,
});

async function setup(events) {
  let now = start;
  let timer;
  const title = {}, time = {};
  const banner = { querySelector: selector => selector === 'time' ? time : title,
    removeAttribute(name) { delete this[name]; } };
  class ClockDate extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  const context = vm.createContext({
    Date: ClockDate, Intl, AbortSignal,
    mount: { querySelector: () => banner }, document: { hidden: false },
    fetch: async () => ({ ok: true, json: async () => ({
      schema_version: 1, status: 'ok', generated_at: iso(start - 1000),
      expires_at: iso(start + 48 * hour), events,
    }) }),
    setTimeout: (fn, delay) => { timer = { fn, at: now + delay }; return timer; },
    clearTimeout: () => { timer = undefined; },
  });
  const update = vm.runInContext(calendar + '\nstartCalendarBanner()', context);
  update();
  await new Promise(resolve => setImmediate(resolve));
  return { banner, title, time, advance(ms) {
    const end = now + ms;
    while (timer && timer.at <= end) {
      const current = timer;
      now = current.at;
      timer = undefined;
      current.fn();
    }
    now = end;
  } };
}

test('24-hour window, filters, ordering and Brisbane formatting', async () => {
  const state = await setup([
    event('Five days', start + 120 * hour), event('48 hours', start + 48 * hour),
    event('25 hours', start + 25 * hour), event('Outside', start + 24 * hour + 1),
    event('Boundary', start + 24 * hour), event('12 hours', start + 12 * hour),
    event('One hour', start + hour),
    event('Nearest', start + 15 * 60000, { scheduled_at: '2026-12-18T23:45:00+10:00' }),
    event('Released', start), event('Past', start - 1),
    event('Medium', start + 1000, { impact: 'MEDIUM' }),
    event('Unverified', start + 1000, { impact_verified: false }),
    event('Cancelled', start + 1000, { event_status: 'CANCELLED' }),
    event('No zone', start + 1000, { scheduled_at: '2026-12-18T13:30:01' }),
  ]);
  assert.equal(state.banner.hidden, false);
  assert.equal(state.title.textContent, 'Major release · Nearest');
  assert.match(state.time.textContent, /11:45pm AEST · \+3 more/);
  assert.equal(state.time.dateTime, iso(start + 15 * 60000));
  state.advance(1);
  assert.match(state.time.textContent, /\+4 more/);
  state.advance(15 * 60000 - 1);
  assert.equal(state.title.textContent, 'Major release · One hour');
  assert.match(state.time.textContent, /\+3 more/);
});

test('hidden line enters and expires without a refresh', async () => {
  const state = await setup([event('Release', start + 24 * hour + 1000)]);
  assert.equal(state.banner.hidden, true);
  state.advance(999);
  assert.equal(state.banner.hidden, true);
  state.advance(1);
  assert.equal(state.banner.hidden, false);
  state.advance(24 * hour);
  assert.equal(state.banner.hidden, true);
});
