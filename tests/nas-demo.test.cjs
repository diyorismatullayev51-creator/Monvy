const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), os = require('os'), path = require('path');
const C = { ...require('../nas-demo/config.js'), spread: 2, slip: 1 }, E = require('../nas-demo/engine.js'), { Feed, clean } = require('../nas-demo/feed.js');
const P = require('../nas-demo/paper.js'), { run } = require('../nas-demo/backtest.js'), D = require('../site/nas-demo.js');
const T0 = Date.UTC(2026, 5, 1), M = 9e5, bar = (t, open, high, low, close) => ({ t, open, high, low, close });
const sig = o => ({ id: 'B1', at: T0, dir: 1, entry: 100, stop: 90, target: 120, rr: 2, market: false, ...o });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nasdemo-'));

// Псевдослучайная история со сделками: M15 подряд, H4 и D1 собраны из них же
function world(n = 6000, seed = 7) {
  let s = seed, px = 20000; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647, m15 = [];
  for (let i = 0; i < n; i++) { const o = px, k = Math.sin(i / 130) * 4; px += (rnd() - .5) * 60 + k; const c = px; m15.push(bar(T0 + i * M, o, Math.max(o, c) + rnd() * 20, Math.min(o, c) - rnd() * 20, c)); }
  const up = tf => { const m = new Map(); for (const x of m15) { const t = Math.floor(x.t / tf) * tf, y = m.get(t); if (!y) m.set(t, { ...x, t }); else { y.high = Math.max(y.high, x.high); y.low = Math.min(y.low, x.low); y.close = x.close; } } return [...m.values()]; };
  return { m15, h4: up(C.htf), d1: up(C.day) };
}
const W = world(), firstSignal = () => { for (let i = 3300; i < W.m15.length; i++) { const at = W.m15[i].t + M, r = E.decide(W.m15, W.h4, W.d1, at, C); if (r.signal) return { i, at, s: r.signal }; } };

test('решение не видит будущего и незакрытых свечей старших периодов', () => {
  const { at, s } = firstSignal();
  const cut = (l, tf) => l.filter(b => b.t + tf <= at);
  assert.deepEqual(E.decide(cut(W.m15, M), cut(W.h4, C.htf), cut(W.d1, C.day), at, C).signal, s);
  const wild = (l, tf) => l.map(b => b.t + tf <= at ? b : bar(b.t, 1, 9e6, 1, 9e6));
  assert.deepEqual(E.decide(wild(W.m15, M), wild(W.h4, C.htf), wild(W.d1, C.day), at, C).signal, s);
  assert.equal(E.decide(W.m15, W.h4.slice(0, 50), W.d1, at, C).why, 'мало истории');
});
test('издержки: спред на входе и выходе, проскальзывание на рынке и стопе', () => {
  let p = E.place(sig({ market: true }), 100, T0, C); assert.equal(p.fill, 102);
  E.step(p, bar(T0, 100, 120.9, 99, 120), M, C); assert.equal(p.status, 'open');
  E.step(p, bar(T0 + M, 120, 121, 119, 120), M, C); assert.equal(p.res, 'tp'); assert.ok(Math.abs(p.r - 1.8) < 1e-9);
  p = E.place(sig(), 105, T0, C);
  E.step(p, bar(T0, 105, 106, 99.5, 101), M, C); assert.equal(p.status, 'pending');
  E.step(p, bar(T0 + M, 101, 102, 99, 100), M, C); assert.equal(p.status, 'open'); assert.equal(p.fill, 100);
  E.step(p, bar(T0 + 2 * M, 100, 101, 91, 95), M, C); assert.equal(p.res, 'sl'); assert.ok(Math.abs(p.r + 1.1) < 1e-9);
  p = E.place(sig({ dir: -1, stop: 110, target: 80, market: true }), 100, T0, C); assert.equal(p.fill, 98);
  E.step(p, bar(T0, 115, 116, 114, 115), M, C); assert.equal(p.exit, 117);
});
test('SL и TP в одной свече: порядок по M1, иначе считается стоп', () => {
  const x = bar(T0 + M, 100, 125, 85, 100), open = () => ({ ...sig(), status: 'open', fill: 100, risk: 10 });
  assert.equal(E.step(open(), x, M, C, () => [bar(x.t, 100, 122, 99, 121), bar(x.t + 6e4, 121, 122, 85, 86)]).res, 'tp');
  assert.equal(E.step(open(), x, M, C, () => [bar(x.t, 100, 101, 85, 86)]).res, 'sl');
  const p = E.step(open(), x, M, C, () => []); assert.equal(p.res, 'sl'); assert.equal(p.guess, true);
  assert.equal(E.step(E.place(sig(), 105, T0, C), x, M, C, null).res, 'sl');
});
test('ордер отменяется через 6 часов и если цель достигнута без входа', () => {
  assert.match(E.step(E.place(sig(), 105, T0, C), bar(T0 + C.wait, 105, 106, 99, 100), M, C).why, /6 часов/);
  assert.match(E.step(E.place(sig(), 105, T0, C), bar(T0, 118, 125, 117, 121), M, C).why, /без входа/);
});
test('статистика в R', () => {
  const s = E.stats([1, -1, -1, 2].map(r => ({ status: 'closed', r })).concat({ status: 'cancel' }));
  assert.deepEqual(s, { n: 4, win: 2, winPct: 50, avgR: .25, totalR: 1, maxDD: 2, pf: 1.5 });
});
test('бэктест повторяем, позиции не пересекаются, участок не заходит за границу', () => {
  const from = W.m15[3300].t, mid = W.m15[4600].t, a = run(W, C, from, mid, null), b = run(W, C, from, mid, null);
  assert.ok(a.length > 3); assert.deepEqual(a, b);
  const wild = { ...W, m15: W.m15.map(x => x.t < mid ? x : bar(x.t, 1, 9e6, 1, 5)) }; assert.deepEqual(run(wild, C, from, mid, null), a);
  a.slice(1).forEach((p, i) => assert.ok(p.at >= a[i].closeAt)); assert.equal(new Set(a.map(x => x.id)).size, a.length);
});
test('свечи: повторы, сетка и OHLC', () => {
  const c = (epoch, o, h, l, cl) => ({ epoch, open: o, high: h, low: l, close: cl });
  assert.deepEqual(clean([c(1800, 2, 3, 1, 2), c(900, 1, 2, 1, 2), c(900, 1, 3, 1, 2), c(1000, 1, 2, 1, 2), c(2700, 5, 4, 1, 2), c(3600, 'x', 1, 1, 1)], M).map(b => [b.t, b.high]), [[9e5, 3], [18e5, 3]]);
});
test('загрузка листает назад, ждёт при лимите и не заполняет пропуски', async () => {
  let n = 0; const asked = [];
  class WS { constructor() { setImmediate(() => this.onopen()); } close() {} send(m) { const q = JSON.parse(m); asked.push(q); n++;
    const j = n === 1 ? { error: { code: 'RateLimit', message: 'rate limit' } } : { echo_req: q, candles: n === 2 ? [2700, 3600].map(e => ({ epoch: e, open: 1, high: 1, low: 1, close: 1 })) : n === 3 ? [{ epoch: 900, open: 1, high: 1, low: 1, close: 1 }] : [] };
    setImmediate(() => this.onmessage({ data: JSON.stringify({ ...j, req_id: q.req_id }) })); } }
  const f = new Feed({ WS, pause: 0, retry: 1 }), b = await f.candles(M, 9e5, 5e6);
  assert.deepEqual(b.map(x => x.t / 1000), [900, 2700, 3600]); assert.ok(asked.every(q => q.ticks_history === 'OTC_NDX'));
});
test('бумажный режим: одна свеча один раз, после перезапуска повтора нет', () => {
  const { i, at, s } = firstSignal(), J = new P.Journal(path.join(tmp(), 'j')), H = { m15: W.m15.slice(0, i + 1), h4: W.h4, d1: W.d1 }, now = at + 5e3, tick = { t: now - 1e3, p: W.m15[i].close };
  const row = P.onCandle(J.state(), H, tick, now); assert.equal(row.events[0].type, 'signal'); J.add(row);
  const st = new P.Journal(J.file).state(); assert.equal(st.candle, W.m15[i].t); assert.ok(st.used.has(s.id));
  assert.equal(P.onCandle(st, H, tick, now), null);
  fs.appendFileSync(J.file, '\n{"at":1,"candle":99999999999999'); assert.equal(J.state().candle, W.m15[i].t);
  J.add({ at: now, candle: at, events: [] }); assert.equal(J.state().candle, at);
});
test('бумажный режим: на устаревших данных входа нет', () => {
  const { i, at } = firstSignal(), H = { m15: W.m15.slice(0, i + 1), h4: W.h4, d1: W.d1 }, st = { candle: 0, managed: 0, pos: null, used: new Set() }, px = W.m15[i].close;
  for (const [tick, now, why] of [[null, at + 5e3, /тика/], [{ t: at + 1e3, p: px }, at + 2e4, /тика/], [{ t: at - 1e3, p: px }, at + 2e3, /тика/], [{ t: at + 299e3, p: px }, at + 3e5, /устарела/]]) {
    const r = P.onCandle(st, H, tick, now); assert.equal(r.pos, undefined); assert.deepEqual(r.events.map(e => e.type), ['skip']); assert.match(r.events[0].why, why);
  }
});
test('бумажный режим: позиция доводится по M1 после простоя, итог уходит в выгрузку', () => {
  const J = new P.Journal(path.join(tmp(), 'j')), pos = E.place(sig({ at: T0 }), 105, T0, C);
  J.add({ at: T0, candle: T0 - M, events: [{ type: 'signal', id: 'B1', at: T0 }], pos, managed: T0 });
  const m1 = [bar(T0 - 6e4, 100, 200, 1, 100), bar(T0, 105, 106, 104, 105), bar(T0 + 6e4, 101, 102, 98, 100), bar(T0 + 12e4, 100, 122, 99, 121)], now = T0 + 36e5;
  const r = P.manage(J.state(), m1, now); assert.deepEqual(r.events.map(e => e.type), ['open', 'close']); J.add(r);
  const st = J.state(); assert.equal(st.pos, null); assert.equal(P.manage(st, m1, now), null);
  const d = D.parse(JSON.stringify(P.report(J, false, now))); assert.equal(d.trades.length, 1); assert.equal(d.trades[0].r, 2); assert.equal(D.stats(d.trades).n, 1);
});
test('без --enable демо не стартует и журнал не создаёт', async () => {
  const dir = tmp(), log = console.log, out = []; console.log = (...a) => out.push(a.join(' '));
  try { await P.main('start', undefined, dir); await P.main('status', undefined, dir); await P.main('export', undefined, dir); await P.main('stop', undefined, dir); } finally { console.log = log; }
  assert.match(out[0], /выключено/); assert.match(out[1], /не запущено/); assert.deepEqual(fs.readdirSync(dir), []);
});
test('сайт принимает только файл демо NAS100', () => {
  const ok = { kind: 'monvy-nas-demo', version: 1, symbol: 'OTC_NDX', exportedAt: 1, trades: [] }, t = { id: 'B1', dir: 1, at: 1, entry: 1, stop: 1, target: 1, closeAt: 1, status: 'closed', r: 1 };
  assert.ok(D.parse(JSON.stringify(ok)));
  for (const bad of ['', 'x', '{}', JSON.stringify({ ...ok, symbol: 'XAUUSD' }), JSON.stringify({ ...ok, trades: [t, t] }), JSON.stringify({ ...ok, trades: [{ ...t, r: 'a' }] })]) assert.equal(D.parse(bad), null);
});
test('опыт не связан с агентами, расписанием и чужими журналами', () => {
  const dir = path.join(__dirname, '..', 'nas-demo');
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.js'))) assert.doesNotMatch(fs.readFileSync(path.join(dir, f), 'utf8'), /require\([^)]*(agent|bot|team)\b|agent-data|PAXG|QQQ|metaapi|telegram/i, f);
  const wf = path.join(__dirname, '..', '.github', 'workflows'); for (const f of fs.readdirSync(wf)) assert.doesNotMatch(fs.readFileSync(path.join(wf, f), 'utf8'), /nas-demo/);
});
test('цикл наблюдения: свеча закрылась, вход, перезапуск без повтора, закрытый рынок', async () => {
  const { i, at, s } = firstSignal(), J = new P.Journal(path.join(tmp(), 'j')); let now = at + 5e3, asked = 0;
  const m1 = []; for (const x of W.m15.slice(i + 1, i + 400)) for (const [k, y] of [[0, x.open], [5, x.high], [10, x.low], [14, x.close]]) m1.push(bar(x.t + k * 6e4, y, y, y, y));
  const f = { candles: async (tf, a, b) => { asked++; return ({ [M]: W.m15, [C.htf]: W.h4, [C.day]: W.d1, 60000: m1 })[tf].filter(x => x.t >= a && x.t + tf <= b); }, tick: async () => ({ t: now - 500, p: W.m15[i].close }) };
  let st = await P.pass(J, f, () => now); assert.equal(st.candle, W.m15[i].t); assert.ok(st.used.has(s.id));
  const rows = J.read().length; asked = 0; st = await P.pass(new P.Journal(J.file), f, () => now); assert.equal(J.read().length, rows); assert.ok(asked <= 1);
  for (let k = 0; k < 300 && st.pos; k++) { now += M; st = await P.pass(J, f, () => now); }
  assert.equal(st.pos, null); assert.equal(st.trades.filter(t => t.id === s.id).length, 1);
  const shut = { candles: async () => [], tick: async () => { throw new Error('не должен спрашивать'); } }, n = J.read().length; now += 864e5; await P.pass(J, shut, () => now); assert.equal(J.read().length, n);
});
test('запуск, второй запуск, остановка и обрыв связи', async () => {
  const dir = tmp(), log = console.log, WS = globalThis.WebSocket, out = []; console.log = (...a) => out.push(a.join(' '));
  globalThis.WebSocket = class { constructor() { setImmediate(() => this.onerror && this.onerror({})); } close() {} };
  try { const job = P.main('start', '--enable', dir); await new Promise(r => setTimeout(r, 200)); await P.main('start', '--enable', dir); await P.main('stop', undefined, dir); await job; } finally { console.log = log; globalThis.WebSocket = WS; }
  assert.match(out.join('\n'), /запущено[\s\S]*нет связи[\s\S]*уже запущено[\s\S]*Останавливаю[\s\S]*Остановлено/); assert.deepEqual(fs.readdirSync(dir), ['journal.jsonl']);
});
