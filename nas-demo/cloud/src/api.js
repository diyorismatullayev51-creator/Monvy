'use strict';
// Публичный отчёт: только чтение, только обезличенное демо. Записи, журнала событий и свечей здесь нет
const C = require('../../config.js');
const ORIGIN = 'https://diyorismatullayev51-creator.github.io', PAGE = 50, FRESH = 18e4;
const NEED = { [C.tf]: C.bars, [C.htf]: C.htfBars, [C.day]: C.dayBars }, NAME = { [C.tf]: 'm15', [C.htf]: 'h4', [C.day]: 'd1' };

function build(r, now) {
  const s = r.state, b = r.beat, t = r.totals, list = r.trades.slice(0, PAGE), pos = s.pos ? JSON.parse(s.pos) : null, on = b.enabled === 1;
  return {
    kind: 'monvy-nas-demo', version: 1, symbol: C.symbol, exportedAt: now, startedAt: s.started_at, running: on && !!b.at && now - b.at < FRESH, lastCandle: s.candle || null,
    costs: { spread: C.spread, slip: C.slip },
    position: pos && { dir: pos.dir, at: pos.at, entry: pos.entry, stop: pos.stop, target: pos.target, status: pos.status },
    trades: list.map(x => JSON.parse(x.data)),
    cloud: { enabled: on, beatAt: b.at, checkedAt: s.ok_at, status: s.status, why: s.why, market: s.market, nextAt: s.next_at > now ? s.next_at : null,
      history: Object.fromEntries(r.feeds.map(x => [NAME[x.tf], { have: Math.min(x.n, NEED[x.tf]), need: NEED[x.tf], ready: x.ready === 1 }])) },
    total: { n: t.n, win: t.win, cancelled: t.cancelled, gain: t.gain, loss: t.loss, total: t.eq, dd: t.dd },
    next: r.trades.length > PAGE ? list.at(-1).seq : null,
  };
}

// Короткий кэш и предел частоты живут в памяти экземпляра: это защита бесплатного лимита, а не авторизация
function api({ ttl = 15e3, perMinute = 120 } = {}) {
  const cache = new Map(); let win = 0, hits = 0;
  return async (req, store, now = Date.now()) => {
    const url = new URL(req.url), from = req.headers.get('Origin'), h = { 'Cache-Control': 'public, max-age=15', 'X-Content-Type-Options': 'nosniff', Vary: 'Origin' };
    if (from === ORIGIN) h['Access-Control-Allow-Origin'] = ORIGIN;
    const say = (code, body, more) => new Response(body === null ? null : JSON.stringify(body), { status: code, headers: { ...h, ...(body === null ? {} : { 'Content-Type': 'application/json; charset=utf-8' }), ...(code > 299 ? { 'Cache-Control': 'no-store' } : {}), ...more } });
    if (url.pathname !== '/v1/nas-demo') return say(404, { error: 'not_found' });
    if (req.method === 'OPTIONS') return say(204, null, { 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Max-Age': '86400' });
    if (req.method !== 'GET') return say(405, { error: 'read_only' }, { Allow: 'GET, OPTIONS' });
    const q = [...url.searchParams], v = q.length ? q[0][1] : '';
    if (q.length > 1 || (q.length && (q[0][0] !== 'before' || !/^[1-9]\d{0,14}$/.test(v)))) return say(400, { error: 'bad_request' });
    if (now - win >= 6e4) { win = now; hits = 0; }
    if (++hits > perMinute) return say(429, { error: 'slow_down' }, { 'Retry-After': '60' });
    const old = cache.get(v); if (old && now - old.at < ttl) return say(200, old.body);
    try {
      if (!store) throw new Error('setup');
      const body = build(await store.report(v ? +v : Number.MAX_SAFE_INTEGER, PAGE), now);
      if (cache.size > 20) cache.clear(); cache.set(v, { at: now, body });
      return say(200, body);
    } catch (e) { return say(503, { error: !store || /no such table|setup|undefined/.test(e.message) ? 'setup' : 'unavailable' }); }   // подробности только в журнале Cloudflare
  };
}
module.exports = { api, build, ORIGIN };
