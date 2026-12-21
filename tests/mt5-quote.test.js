// Offline tests: node --test tests/mt5-quote.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const client = fs.readFileSync(require.resolve('../site/mt5-quote.js'), 'utf8');
const reader = fs.readFileSync(require.resolve('../agent/fxquote.js'), 'utf8');

const now = 1800000000000;
const quote = { source: 'mt5', symbol: 'XAUUSDm', tickAt: now - 900, bid: 3657.753, ask: 3657.983, digits: 3 };
const connection = { url: 'https://test.invalid', key: 'fake-test-key' };
const settle = () => new Promise(resolve => setImmediate(resolve));
function fixture(config, response, extra = {}) {
  const listeners = {}, timers = new Map(), requests = [];
  let id = 0;
  const addEventListener = (name, callback) => { listeners[name] = callback; };
  const document = { hidden: false, addEventListener };
  const window = { addEventListener };
  class Clock extends Date { static now() { return now; } }
  vm.runInNewContext(client, {
    ...extra, document, window, Date: Clock, AbortSignal, navigator: { onLine: true }, AbortController, URL,
    localStorage: { getItem: key => key === 'monvy.bot' ? JSON.stringify(config) : '24.32' },
    fetch: async (url, init) => {
      requests.push({ url, ...init });
      const result = await response();
      return { ok: true, json: async () => result };
    },
    setTimeout(callback, ms) {
      const handle = ++id;
      timers.set(handle, { ms, callback() { timers.delete(handle); return callback(); } });
      return handle;
    },
    clearTimeout(handle) { timers.delete(handle); },
  });
  const feed = window.MonvyQuote;
  feed.active(true);
  return { feed, requests, document, listeners, timers };
}
test('read terminal Bid as supplied, even if a manual candle offset is stored', async () => {
  const { feed, requests, timers } = fixture(connection, () => quote);
  await settle();
  assert.equal(requests[0].url, connection.url + '/api/quote');
  assert.equal(requests[0].headers['X-Key'], connection.key);
  assert.equal(requests[0].redirect, 'error');
  assert.equal(feed.state.value, '3657.753');
  assert.equal(feed.state.live.ask, 3657.983);
  [...timers.values()].find(t => t.ms === 9100).callback();
  assert.equal(feed.state.kind, 'stale');
  assert.equal(feed.state.value, '—');
  assert.equal(feed.state.live, null);
});
test('agent price is always a labelled snapshot and receives no key', async () => {
  const { feed, requests } = fixture(null, () => ({ fx: quote }));
  await settle();
  assert.equal(feed.state.kind, 'snapshot');
  assert.equal(feed.state.live, null);
  assert.equal(feed.state.value, '3657.753');
  assert.deepEqual(Object.keys(requests[0].headers), []);
  assert.match(requests[0].url, /^https:\/\/raw\.githubusercontent\.com\//);
});
test('reject bad quotes and stale prices, including pre-update agent records', async () => {
  for (const bad of [{ source:'paper' }, { tickAt:undefined, at:now }, { symbol:'BTCUSD' },
    { tickAt:now+6000 }, { tickAt:now-12000 }, { bid:0 }, { bid:NaN }, { ask:1 }]) {
    const { feed } = fixture(connection, () => ({...quote, ...bad}));
    await settle();
    assert.equal(feed.state.value, '—');
  }
  const { feed } = fixture(null, () => ({fx: {...quote, tickAt:now-901000}}));
  await settle();
  assert.equal(feed.state.kind, 'stale');
});
test('discard late responses and stop requests when the view closes', async () => {
  let done;
  const { feed, timers, requests } = fixture(connection, () => new Promise(resolve => { done = resolve; }));
  feed.active(false);
  done(quote);
  await settle();
  assert.equal(requests[0].signal.aborted, true);
  assert.equal(feed.state.live, null);
  assert.equal(timers.size, 0);
});
test('ignore out-of-order ticks and pause polling when hidden', async () => {
  const data = [quote, {...quote, bid:3500, tickAt:now-5000}];
  const { feed, timers, document, listeners } = fixture(connection, () => data.shift());
  await settle();
  await [...timers.values()].find(t => t.ms === 1000).callback();
  assert.equal(feed.state.value, '3657.753');
  document.hidden = true;
  listeners.visibilitychange();
  assert.equal(feed.state.live, null);
  assert.equal(timers.size, 0);
});
test('a failed local connection cannot silently switch to a different account', async () => {
  const { feed, requests } = fixture(connection, () => { throw new Error('offline'); });
  await settle();
  assert.equal(feed.state.kind, 'offline');
  assert.equal(requests.length, 1);
  const blocked = fixture({...connection, url:'http://test.invalid'}, () => quote);
  assert.equal(blocked.requests.length, 0);
});
test('MetaApi retains tick time and a separate quote symbol without changing order settings', async () => {
  const module = {exports:{}};
  const env = {MONVY_ACCOUNT:'test', METAAPI_TOKEN:'test', MONVY_SYMBOL:'XAUUSD', MONVY_QUOTE_SYMBOL:'XAUUSDc'};
  const tick = {symbol:'XAUUSDc', time:'2026-01-06T14:30:11.108Z', bid:2501.125, ask:2501.325};
  const requests = [];
  vm.runInNewContext(reader, {module, process:{env}, AbortSignal,
    fetch:async url=>{requests.push(url); return {ok:true, json:async()=>tick};}});
  const result = await module.exports.fxQuote(2500);
  assert.equal(result.tickAt, Date.parse(tick.time));
  assert.equal(result.bid, 2501.125);
  assert.equal(result.source, 'mt5');
  assert.equal(env.MONVY_SYMBOL, 'XAUUSD');
  assert.match(requests[0], /\/symbols\/XAUUSDc\/current-price$/);
  tick.symbol = 'BTCUSD';
  assert.equal(await module.exports.fxQuote(2500), null);
  delete env.MONVY_QUOTE_SYMBOL; delete env.MONVY_SYMBOL;
  assert.equal(await module.exports.fxQuote(2500), null);
  assert.equal(requests.length, 2);
});

test('without MT5 server: Deriv tick is shown under its own name, and snapshot does not override it', async () => {
  let sock;
  class FakeWS { constructor(url) { sock = this; this.url = url; this.sent = []; } send(m) { this.sent.push(m); } close() {} }
  const { feed } = fixture(null, () => ({ fx: quote }), { WebSocket: FakeWS });
  await settle();
  assert.match(sock.url, /^wss:\/\/ws\.derivws\.com\//);
  assert.equal(feed.state.src, 'MT5 Bid');                       // сначала снимок MT5
  sock.onmessage({ data: JSON.stringify({ tick: { quote: 3631.28, epoch: Math.floor(now / 1000) } }) });
  assert.equal(feed.state.kind, 'live');
  assert.equal(feed.state.src, 'Deriv');
  assert.equal(feed.state.value, '3631.28');
  sock.onmessage({ data: JSON.stringify({ tick: { quote: -1, epoch: 0 } }) });   // мусор игнорируем
  assert.equal(feed.state.value, '3631.28');
});
test('Deriv and snapshot unavailable: Gold API is labelled as Gold API', async () => {
  const { feed } = fixture(null, () => ({ price: 3630.5 }));
  await settle();
  assert.equal(feed.state.src, 'Gold API');
  assert.equal(feed.state.value, '3630.50');
});
