const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), os = require('os'), path = require('path');
const { DatabaseSync } = require('node:sqlite');
const C = require('../nas-demo/config.js'), E = require('../nas-demo/engine.js'), { Feed } = require('../nas-demo/feed.js'), L = require('../nas-demo/cloud/src/light.js');
const { Store } = require('../nas-demo/cloud/src/store.js'), { run } = require('../nas-demo/cloud/src/pass.js'), { api, ORIGIN } = require('../nas-demo/cloud/src/api.js'), P = require('../nas-demo/paper.js'), D = require('../site/nas-demo.js');
const M = C.tf, M1 = 6e4, DAY = C.day, T0 = Date.UTC(2026, 5, 1), DIR = path.join(__dirname, '..', 'nas-demo', 'cloud');

// D1 на обычном SQLite: batch это транзакция, как в Cloudflare
function d1() {
  const db = new DatabaseSync(':memory:'), run1 = (q, a) => { const s = db.prepare(q); const rows = /^\s*SELECT/i.test(q) ? s.all(...a) : null; if (rows) return { results: rows.map(x => ({ ...x })), meta: {} }; return { results: [], meta: { changes: Number(s.run(...a).changes) } }; };
  const st = (q, a = []) => ({ q, a, bind: (...b) => st(q, b), all: async () => run1(q, a), run: async () => run1(q, a) });
  db.exec(fs.readFileSync(path.join(DIR, 'schema.sql'), 'utf8')); db.exec(fs.readFileSync(path.join(DIR, 'schema.sql'), 'utf8'));
  return { db, prepare: q => st(q), async batch(l) { db.exec('BEGIN'); try { const r = l.map(x => run1(x.q, x.a)); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } }, one: q => ({ ...db.prepare(q).get() }), count: t => db.prepare(`SELECT count(*) n FROM ${t}`).get().n };
}
// История без выходных, M1 выводятся из M15
function world(days, seed = 7) {
  let s = seed, px = 20000; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647, m15 = [];
  for (let i = 0; i < days * 96; i++) { const t = T0 + i * M; if ([0, 6].includes(new Date(t).getUTCDay())) continue; const o = px; px += (rnd() - .5) * 60 + Math.sin(i / 130) * 4; m15.push({ t, open: o, high: Math.max(o, px) + rnd() * 20, low: Math.min(o, px) - rnd() * 20, close: px }); }
  const up = tf => { const m = new Map(); for (const x of m15) { const t = Math.floor(x.t / tf) * tf, y = m.get(t); if (!y) m.set(t, { ...x, t }); else { y.high = Math.max(y.high, x.high); y.low = Math.min(y.low, x.low); y.close = x.close; } } return [...m.values()]; };
  const m1 = m15.flatMap(x => Array.from({ length: 15 }, (_, k) => { const v = k === 4 ? x.high : k === 9 ? x.low : k > 9 ? x.close : x.open; return { t: x.t + k * M1, open: v, high: v, low: v, close: v }; }));
  return { [M]: m15, [C.htf]: up(C.htf), [DAY]: up(DAY), [M1]: m1 };
}
const W = world(260), START = T0 + 211 * DAY + 2e3;
// Ненастоящий Deriv: отвечает из истории на момент now
function deriv(w, clock, o = {}) {
  return class { constructor() { setImmediate(() => o.down ? this.onerror() : this.onopen()); } close() {}
    send(m) { const q = JSON.parse(m), now = clock(); o.asked && o.asked.push(q); let j;
      const i = w[M].findLastIndex(x => x.t <= now), cur = w[M][i], open = cur && now - cur.t < M;
      if (o.error) j = { error: o.error };
      else if (q.active_symbols) j = { active_symbols: [{ underlying_symbol: 'OTC_NDX', exchange_is_open: o.shut || !open ? 0 : 1, is_trading_suspended: 0 }] };
      else if (q.style === 'ticks') j = { echo_req: q, history: o.noTick || !open ? { times: [], prices: [] } : { times: [Math.floor((now - (o.tickAge || 1e3)) / 1000)], prices: [cur.open] } };
      else j = { echo_req: o.symbol ? { ticks_history: o.symbol } : q, candles: o.noCandles ? [] : w[q.granularity * 1000].filter(x => x.t >= q.start * 1000 && x.t <= Math.min(q.end * 1000, now)).slice(-q.count).map(x => ({ epoch: x.t / 1000, open: x.open, high: x.high, low: x.low, close: x.close })) };
      setImmediate(() => this.onmessage({ data: JSON.stringify({ ...j, req_id: q.req_id }) })); } };
}
function cloud(o = {}) {
  const db = d1(), x = { db, now: START, enabled: true, w: W, ...o, store: new Store(db) };
  x.pass = (more = {}) => run({ store: x.store, enabled: x.enabled, clock: () => x.now, open: () => new Feed({ WS: deriv(x.w, () => x.now, { ...x.net, ...more }), timeout: 50 }) });
  x.warm = async () => { let n = 0, r; while ((r = await x.pass()) === 'warmup' || db.one('SELECT candle FROM state').candle === 0) { n++; x.now += M1; assert.ok(n < 20); } return n; };
  x.rep = async (q = '') => (await api({ ttl: 0 })(new Request('https://x.workers.dev/v1/nas-demo' + q), x.store, x.now)).json();
  return x;
}
// Копия готовой базы, чтобы не прогревать историю в каждом тесте
let warmed; async function ready(o) { if (!warmed) { const x = cloud(); await x.warm(); warmed = { now: x.now, rows: ['state', 'candles', 'beat', 'totals', 'journal', 'used', 'trades'].map(t => [t, x.db.db.prepare(`SELECT * FROM ${t}`).all()]) }; }
  const x = cloud(o); x.now = warmed.now; for (const [t, rows] of warmed.rows) { x.db.db.exec(`DELETE FROM ${t}`); for (const r of rows) { const k = Object.keys(r); x.db.db.prepare(`INSERT INTO ${t} (${k}) VALUES (${k.map(() => '?')})`).run(...Object.values(r)); } } return x; }
const signalAt = from => { for (const x of W[M]) { const at = x.t + M; if (at < from) continue; const i = W[M].indexOf(x), r = E.decide(W[M].slice(Math.max(0, i - 1100), i + 1), W[C.htf], W[DAY], at, C); if (r.signal) return { at, s: r.signal }; } };
// Перематываем историю к моменту сигнала так же, как её собрал бы сам Worker
const toCandle = async (x, at) => { x.db.db.exec("UPDATE candles SET data = '[]', n = 0, last = 0, back = 0, ready = 0; UPDATE state SET candle = 9e15, dir = NULL"); x.now = at - 30 * M1; await x.warm(); x.now = at + 5e3; x.db.db.prepare('UPDATE state SET candle = ?, dir = ?').run(at - 2 * M, L.trend(W[C.htf].filter(y => y.t + C.htf <= at).slice(-500)));
  for (const tf of [M, C.htf, DAY]) { const l = W[tf].filter(y => y.t + tf <= at).slice(tf === M ? -1100 : -520); x.db.db.prepare('UPDATE candles SET data = ?, n = ?, last = ? WHERE tf = ?').run(JSON.stringify(l), l.length, l.at(-1).t, tf); } };

test('облегчённый расчёт даёт тот же ответ, что ict.js', () => {
  let n = 0; for (const seed of [7, 8]) { const w = seed === 7 ? W : world(130, seed); for (let i = 5200; i < w[M].length; i += seed === 7 ? 9 : 5) { const at = w[M][i].t + M, b = w[M].slice(i - 1100, i + 1), a = E.decide(b, w[C.htf], w[DAY], at, C).signal; assert.deepEqual(E.decide(b, w[C.htf], w[DAY], at, C, L.analyze).signal, a); const prep = JSON.parse(JSON.stringify(L.prepare(b.slice(-1000, -1)))); assert.equal(prep.n, 999);
    assert.deepEqual(E.decide(b, w[C.htf], w[DAY], at, C, (x, h, d) => { const r = L.analyze(x, h, d, undefined, prep); assert.ok(!r || r.head === 'trend' || prep.n === 1000); return r; }).signal, a); n += !!a; } }
  assert.ok(n > 50);
});
test('выключено по умолчанию: есть отметка расписания, запросов к Deriv и записей нет', async () => {
  const x = cloud({ enabled: false }); let opened = 0; assert.equal(await run({ store: x.store, enabled: false, clock: () => x.now, open: () => { opened++; } }), 'paused'); assert.equal(opened, 0);
  const r = await x.rep(); assert.equal(r.cloud.enabled, false); assert.equal(r.cloud.beatAt, x.now); assert.equal(r.running, false); assert.equal(r.cloud.checkedAt, null); assert.equal(x.db.count('journal'), 0);
});
test('прогрев порциями, решений до конца истории нет, окна не урезаны', async () => {
  const x = cloud(), asked = []; x.net = { asked }; assert.equal(await x.pass(), 'warmup'); let r = await x.rep();
  assert.equal(r.cloud.status, 'warmup'); assert.ok(r.cloud.history.m15.have > 0 && r.cloud.history.m15.have < 1000); assert.equal(r.cloud.history.m15.ready, false); assert.equal(x.db.count('journal'), 0);
  assert.ok(await x.warm() < 15); r = await x.rep(); assert.deepEqual(Object.values(r.cloud.history).map(h => [h.have, h.need, h.ready]), [[1000, 1000, true], [500, 500, true], [60, 60, true]]);
  assert.ok(asked.every(q => q.active_symbols || q.ticks_history === 'OTC_NDX')); assert.equal(r.cloud.status, 'watch');
});
test('облако и локальный запуск дают одни и те же сделки и итог', async () => {
  const x = await ready(), J = new P.Journal(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nascloud-')), 'j')), s0 = x.db.one('SELECT candle FROM state').candle; J.add({ at: x.now, candle: s0, events: [] });
  const f = { candles: async (tf, a, b) => W[tf].filter(y => y.t >= a && y.t + tf <= b), tick: async () => { const c = W[M].findLast(y => y.t <= x.now); return { t: x.now - 1e3, p: c.open }; } }, H = { ...f, candles: async (tf, a, b) => f.candles(tf, tf === M ? Math.max(a, b - 17 * DAY) : a, b) };
  // Каждые 15 минут; между ними M1 догоняются внутри прохода одинаково
  let two = 0; const from = Math.ceil(x.now / M) * M + 5e3; for (let t = from; t < from + 26 * DAY; t += M) { const c = W[M].findLast(y => y.t <= t); if (!c || t - c.t > M) continue; x.now = t; await x.pass(); const was = W[M][W[M].indexOf(c) - 1].t; for (let k = 0; k < 4 && x.db.one('SELECT candle FROM state').candle < was; k++) { x.now += M1; await x.pass(); two++; } await P.pass(J, H, () => x.now); }
  assert.ok(two > 50);
  const a = await x.rep(), b = P.report(J, true, x.now); assert.ok(b.trades.length > 5, String(b.trades.length));
  assert.deepEqual(a.trades.toReversed(), JSON.parse(JSON.stringify(b.trades))); assert.equal(a.total.n, b.stats.n); assert.ok(Math.abs(a.total.total - b.stats.totalR) < .006); assert.ok(Math.abs(a.total.dd - b.stats.maxDD) < .006); assert.equal(a.lastCandle, b.lastCandle);
  const d = D.parseCloud(JSON.stringify(a)); assert.ok(d); assert.equal(D.stats(d.trades).n, a.total.n);
}, { timeout: 12e4 });
test('вход только по свежему тику и не позже 2 минут; одна свеча и одна зона один раз', async () => {
  const base = await ready(), { at, s } = signalAt(base.now);
  for (const [net, late, why] of [[{ noTick: true }, 0, 'tick'], [{ tickAge: 2e4 }, 3e4, 'tick'], [{ tickAge: 9e3 }, 0, 'tick'], [{}, 15e4, 'late']]) { const x = await ready(); await toCandle(x, at); x.now += late; await x.pass(net); const r = await x.rep(); assert.equal(r.position, null); assert.equal(r.cloud.why, why); assert.equal(x.db.count('used'), 0); }
  const x = await ready(); await toCandle(x, at); await x.pass(); let r = await x.rep(); assert.equal(r.position.entry, s.entry); assert.equal(x.db.count('used'), 1); const n = x.db.count('journal');
  x.now += M1; await x.pass(); assert.equal(x.db.count('journal') >= n, true); assert.equal(x.db.one(`SELECT count(*) n FROM journal WHERE type='signal'`).n, 1);
  const y = await ready(); await toCandle(y, at); y.db.db.prepare('INSERT INTO used VALUES (?, ?)').run(s.id, at); await y.pass(); assert.equal((await y.rep()).position, null); assert.equal((await y.rep()).cloud.why, 'used');
});
test('два запуска сразу: записывает один, повтор события и сделки не удваивает итог', async () => {
  const x = await ready(), { at } = signalAt(x.now); await toCandle(x, at); const r = await Promise.all([x.pass(), x.pass()]); assert.deepEqual(r.sort(), ['busy', 'watch']); assert.equal(x.db.count('used'), 1);
  const t = { id: 'Z1', dir: 1, at: 1, entry: 1, stop: 1, target: 1, status: 'closed', closeAt: 2, r: -1.5 }, v = () => x.db.one('SELECT ver FROM state').ver;
  for (let i = 0; i < 2; i++) assert.equal(await x.store.commit(v(), { state: { status: 'watch' }, trades: [t] }), true);
  assert.equal(await x.store.commit(v() - 1, { state: { status: 'bad' }, trades: [{ ...t, id: 'Z2' }], events: [{ type: 'close', id: 'Z2', at: 1 }] }), false);
  const q = await x.rep(); assert.deepEqual([q.total.n, q.total.total, q.total.dd, q.trades.length], [1, -1.5, 1.5, 1]); assert.equal(q.cloud.status, 'watch');
});
test('пропущенные M1 догружаются по порядку кусками, вход до этого не проверяется', async () => {
  const x = await ready(), { at } = signalAt(x.now); await toCandle(x, at); await x.pass(); const pos = JSON.parse(x.db.one('SELECT pos FROM state').pos), c0 = x.db.one('SELECT candle FROM state').candle;
  x.now = at + 30 * 36e5; while (new Date(x.now).getUTCDay() % 6 === 0) x.now += DAY; x.now += 5e3; const from = [], asked = []; x.net = { asked }; let n = 0;
  while (await x.pass() === 'catchup') { from.push(asked.find(q => q.granularity === 60).start); asked.length = 0; assert.equal(x.db.one('SELECT candle FROM state').candle, c0); x.now += M1; assert.ok(++n < 20); }
  const ref = { ...pos }, m1 = W[M1].filter(y => y.t + M1 <= x.now), want = P.manage({ pos: ref, managed: Math.ceil((at + 5e3) / M1) * M1 }, m1, x.now).pos, got = (await x.rep()).trades[0];
  if (want.status === 'closed' || want.status === 'cancel') { assert.equal(got.id, pos.id); assert.equal(got.closeAt, want.closeAt); assert.equal(got.r, want.r); } assert.deepEqual(from, [...from].sort((a, b) => a - b));
});
test('лимитный ордер отменяется после 6 часов', async () => {
  const x = await ready(), t = Math.floor(x.now / M1) * M1, pos = { id: 'B9', at: t, dir: 1, entry: 1, stop: .5, target: 9e6, status: 'pending', risk: .5 }; x.db.db.prepare('UPDATE state SET pos = ?, managed = ?').run(JSON.stringify(pos), t);
  for (let i = 0; i < 9 && x.db.count('trades') === 0; i++) { x.now += 36e5; await x.pass(); } const r = await x.rep(); assert.equal(r.trades[0].why, 'ордер ждал 6 часов'); assert.deepEqual([r.total.n, r.total.cancelled], [0, 1]); assert.ok(r.trades[0].closeAt >= t + C.wait);
});
test('закрытый рынок, запоздавшие данные и отсутствие сигнала различаются', async () => {
  const x = await ready(); const { candle } = x.db.one('SELECT candle FROM state'); x.now = candle + 2 * M + 2e3;
  assert.equal(await x.pass({ noCandles: true, noTick: true }), 'stale'); assert.equal(await x.pass({ noCandles: true, noTick: true, shut: true }), 'closed'); assert.equal((await x.rep()).cloud.market, 'closed'); assert.equal(await x.pass({ noCandles: true }), 'watch');
});
test('сбой, лимит и чужой символ: пауза растёт, прошлые данные целы, потом работа продолжается', async () => {
  const x = await ready(), a = await x.rep(); let wait = 0;
  for (const [net, why] of [[{ down: true }, 'offline'], [{ error: { code: 'RateLimit', message: 'rate limit' } }, 'limit'], [{ symbol: 'R_100' }, 'symbol'], [{ error: { code: 'X', message: 'y' } }, 'refused']]) {
    x.now += 16 * M1; assert.equal(await x.pass(net), 'offline'); const r = await x.rep(); assert.equal(r.cloud.why, why); assert.equal(r.cloud.checkedAt, a.cloud.checkedAt); assert.ok(r.cloud.nextAt - x.now > wait); wait = r.cloud.nextAt - x.now; assert.deepEqual(r.trades, a.trades); x.now += 1e3; assert.equal(await x.pass(), 'wait');
  }
  x.now += 30 * M1; assert.notEqual(await x.pass(), 'offline'); assert.equal(x.db.one('SELECT fails FROM state').fails, 0);
});
test('отказ базы не проходит молча и не меняет состояние', async () => {
  const x = await ready(), { at } = signalAt(x.now); await toCandle(x, at); const v = x.db.one('SELECT ver FROM state'); x.db.batch = async () => { throw new Error('D1_ERROR: daily limit'); };
  await assert.rejects(x.pass()); assert.equal(x.db.one('SELECT ver FROM state').ver, v.ver); const r = await api()(new Request('https://x/v1/nas-demo'), x.store, 1); assert.equal(r.status, 503); assert.deepEqual(await r.json(), { error: 'unavailable' });
});
test('пауза сохраняет журнал, долгая остановка догоняет историю', async () => {
  const x = await ready(); x.enabled = false; x.now += M1; await x.pass(); assert.equal((await x.rep()).cloud.enabled, false); assert.equal((await x.rep()).lastCandle !== null, true);
  x.enabled = true; x.now += 12 * DAY; while (new Date(x.now).getUTCDay() !== 3) x.now += DAY; const n0 = x.db.count('journal'); let r = await x.pass(); if (r === 'watch' || r === 'catchup') r = await x.pass(); assert.equal(r, 'warmup'); assert.equal(x.db.count('journal'), n0); assert.ok(await x.warm() < 20); const l = x.db.db.prepare('SELECT data FROM candles WHERE tf = 900000').get(), t = JSON.parse(l.data).map(y => y.t);
  const want = W[M].filter(y => y.t + M <= x.now).slice(-t.length).map(y => y.t); assert.deepEqual(t.slice(-1000), want.slice(-1000));
});
test('публичный адрес только читает', async () => {
  const x = await ready(), a = api({ ttl: 0, perMinute: 30 }), before = JSON.stringify(x.db.one('SELECT * FROM state')), U = 'https://x.workers.dev', q = (p, o) => a(new Request(U + p, o), x.store, x.now);
  for (const m of ['POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']) assert.equal((await q('/v1/nas-demo', { method: m })).status, 405, m);
  for (const p of ['/', '/v1', '/v1/nas-demo/', '/v1/journal', '/v1/candles', '/__scheduled', '/v1/nas-demo%00']) assert.equal((await q(p)).status, 404, p);
  for (const p of ['?before=0', '?before=1;DROP', '?before=-1', '?x=1', '?before=1&before=2', '?enabled=1']) assert.equal((await q('/v1/nas-demo' + p)).status, 400, p);
  let r = await q('/v1/nas-demo', { headers: { Origin: ORIGIN } }); assert.equal(r.headers.get('Access-Control-Allow-Origin'), ORIGIN); assert.equal(r.headers.get('Access-Control-Allow-Credentials'), null);
  for (const o of ['https://evil.example', ORIGIN + '.evil.example', 'null']) assert.equal((await q('/v1/nas-demo', { headers: { Origin: o } })).headers.get('Access-Control-Allow-Origin'), null);
  r = await q('/v1/nas-demo', { method: 'OPTIONS', headers: { Origin: ORIGIN } }); assert.equal(r.status, 204); assert.equal(r.headers.get('Access-Control-Allow-Methods'), 'GET, OPTIONS');
  const j = await x.rep(); assert.deepEqual(Object.keys(j).sort(), ['cloud', 'costs', 'exportedAt', 'kind', 'lastCandle', 'next', 'position', 'running', 'startedAt', 'symbol', 'total', 'trades', 'version']); assert.doesNotMatch(JSON.stringify(j), /"ver"|journal|"open"\s*:/);
  let code = 0; for (let i = 0; i < 31; i++) code = (await q('/v1/nas-demo')).status; assert.equal(code, 429); assert.equal(JSON.stringify(x.db.one('SELECT * FROM state')), before); assert.equal((await api()(new Request(U + '/v1/nas-demo'), null)).status, 503);
});
test('история длиннее 5000 сделок: страницы без потерь и отдельный итог', async () => {
  const x = await ready(), ins = x.db.db.prepare('INSERT INTO trades (id, data) VALUES (?, ?)'); let eq = 0, top = 0, dd = 0, win = 0, gain = 0, loss = 0; x.db.db.exec('BEGIN');
  for (let i = 0; i < 5200; i++) { const r = i % 3 ? -1 : 1.7; eq += r; top = Math.max(top, eq); dd = Math.max(dd, top - eq); win += r > 0; gain += Math.max(r, 0); loss += Math.max(-r, 0); ins.run('T' + i, JSON.stringify({ id: 'T' + i, dir: 1, at: i, entry: 1, stop: 1, target: 1, status: 'closed', closeAt: i, r })); }
  x.db.db.exec('COMMIT'); x.db.db.prepare('UPDATE totals SET n = 5200, win = ?, gain = ?, loss = ?, eq = ?, top = ?, dd = ?').run(win, gain, loss, eq, top, dd);
  const ids = new Set(); let q = '', pages = 0; do { const r = await x.rep(q); assert.ok(D.parseCloud(JSON.stringify(r), !!q)); assert.equal(r.total.n, 5200); r.trades.forEach(t => ids.add(t.id)); q = r.next ? '?before=' + r.next : ''; pages++; } while (q); assert.equal(ids.size, 5200); assert.equal(pages, 104);
});
test('сайт проверяет ответ облака и адрес', async () => {
  const r = await (await ready()).rep(), ok = o => D.parseCloud(JSON.stringify({ ...r, ...o })); assert.ok(ok({}));
  for (const bad of [{ symbol: 'XAUUSD' }, { cloud: null }, { cloud: { ...r.cloud, status: '<b>' } }, { cloud: { ...r.cloud, beatAt: 'x' } }, { total: { ...r.total, n: 3 } }, { total: { ...r.total, total: null } }, { total: { ...r.total, dd: -1 } }, { next: 'x' }, { trades: 1 }]) assert.equal(ok(bad), null, JSON.stringify(bad).slice(0, 80));
  for (const u of ['https://monvy-nas-demo.me.workers.dev', ' https://monvy-nas-demo.me.workers.dev/ ', 'https://monvy-nas-demo.me.workers.dev/v1/nas-demo']) assert.equal(D.cleanUrl(u), 'https://monvy-nas-demo.me.workers.dev');
  for (const u of ['', 'x', 'http://a.b.workers.dev', 'https://a.b.workers.dev/?k=1', 'https://a.b.workers.dev/#x', 'https://u:p@a.b.workers.dev', 'https://a.b.workers.dev:8443', 'https://a.b.workers.dev/other', 'https://evil.com', 'https://a.b.workers.dev.evil.com', 'javascript:alert(1)']) assert.equal(D.cleanUrl(u), null, u);
});
test('worker.js собран из текущих исходников, без секретов и внешних модулей; настройки кабинета не затираются', async () => {
  const { build, OUT } = require('../nas-demo/cloud/build.js'), src = fs.readFileSync(OUT, 'utf8'); assert.equal(src, build()); assert.doesNotMatch(src, /^\s*import |require\('(fs|path|process|node:)/m); assert.doesNotMatch(src, /(token|secret|password|api[_-]?key)\s*[:=]\s*['"]/i);
  const w = (await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'))).default; assert.deepEqual(Object.keys(w).sort(), ['fetch', 'scheduled']); assert.equal((await w.fetch(new Request('https://x/v1/nas-demo'), {})).status, 503);
  const toml = fs.readFileSync(path.join(DIR, 'wrangler.toml'), 'utf8').replace(/^#.*$/gm, ''); assert.match(toml, /keep_vars = true/); assert.doesNotMatch(toml, /crons|NAS_DEMO_ENABLED|account_id|database_id/);
});
