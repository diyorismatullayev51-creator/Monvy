'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const L = require('../site/liq-rule.js'), R = require('../site/mss-rule.js'), { mssRun } = require('../agent/mssig.js'), W = require('../site/why.js'), { marketClosed } = require('../agent/market.js');
const T0 = Date.UTC(2026, 0, 5), M = R.M15, D = 864e5;
// Лестница: 64 свечи по тренду на 30 $, 64 назад на 18 $. Потом боковик и ложный пробой вверх → слом → ретест. way −1 — тренд вниз
function market(way, tail) {
  const out = []; let t = T0, p = 4000; const next = () => { do t += M; while (marketClosed(t)); };
  const add = (o, h, l, c) => { out.push({ t, open: o, high: h, low: l, close: c }); next(); };
  while (t < T0 + 85 * D) for (const [n, s] of [[64, way * 30 / 64], [64, -way * 18 / 64]]) for (let k = 0; k < n; k++) { const c = p + s; add(p, Math.max(p, c) + .1, Math.min(p, c) - .1, c); p = c; }
  while (new Date(t).getUTCDay() !== 3 || new Date(t).getUTCHours() !== 8) add(p, p + 1, p - 1, p);
  for (let k = 0; k < 14; k++) add(p, p + 1, p - 1, p);
  for (const q of tail) add(...q.map(v => p + v));
  return { b: out, p };
}
// прокол, слом ниже −1, ретест красной свечой, вход, дальше
const GOOD = [[0, 6, -.5, .5], [.5, .6, -3, -2.5], [-2.5, -2, -4, -3], [-1.5, -.5, -3, -2.5], [-2.4, -2, -3, -2.6], [-2.6, -2, -3, -2.5]], IN = GOOD.length - 2;
const mk = (way, tail = GOOD) => { const { b, p } = market(way, tail), h4 = L.agg(b, L.H4), i = b.length - tail.length + 3; return { b, p, h4, i, at: b[i + 1].t, sig: R.signal(b, h4, i) }; };
const X = mk(-1), src = async (ms, from, now) => L.agg(X.b, ms).filter(x => x.t >= from && x.t <= now), now = X.at + 15e3;
const alter = (n, row) => mk(-1, GOOD.map((q, k) => k === n ? row : q)).sig;

test('MSS: ложный пробой, слом, ретест при тренде 4h вниз — SELL, стоп за проколом, тейк 3R', () => {
  const s = X.sig; assert.ok(s); assert.equal(s.d, -1); assert.equal(s.at, X.at);
  assert.ok(Math.abs(s.entry - (X.p - 2.4)) < 1e-9 && Math.abs(s.stop - (X.p + 6)) < 1e-9 && Math.abs(s.entry - s.target - 3 * (s.stop - s.entry)) < 1e-9);
  assert.equal(R.signal(X.b, X.h4, X.i - 1), null); assert.equal(R.signal(X.b, X.h4, X.i + 1), null);
});
test('MSS: при тренде 4h вверх не продаёт', () => { const u = mk(1); assert.ok(R.live(u.b, u.i).some(s => s.retest)); assert.equal(u.sig, null); });
test('MSS: нет прокола, слома, ретеста или вход выше уровня — нет сигнала', () => {
  assert.equal(alter(0, [0, .9, -.5, .5]), null);            // не проколол
  assert.equal(alter(0, [0, 6, -.5, 2]), null);              // закрылся над максимумом
  assert.equal(alter(2, [-2.5, 6, -4, -3]), null);           // новый максимум
  assert.equal(alter(3, [-1.5, -1.2, -3, -2.5]), null);      // не вернулся к уровню
  assert.equal(alter(3, [-2.5, -.5, -3, -1.5]), null);       // свеча зелёная
  assert.equal(alter(IN, [-.9, 0, -3, -2]), null);           // вход выше уровня
  assert.equal(alter(0, [0, 39, -.5, .5]), null);            // стоп дальше 40 $
  assert.ok(alter(0, [0, 37, -.5, .5]));
});
test('MSS: будущие свечи сигнал не меняют, окно бота даёт то же', () => {
  const f = L.from(now), b = X.b.filter(x => x.t >= f.m15 && x.t <= now), h = L.agg(X.b, L.H1).filter(x => x.t >= f.h1 && x.t < f.m15), q = R.signal(b, L.join(h, b), b.length - 2);
  assert.ok(q); assert.deepEqual([q.at, q.entry, q.stop, q.level], [X.sig.at, X.sig.entry, X.sig.stop, X.sig.level]);
});
test('MSS: одна демо-сделка на сигнал, и после перезапуска тоже; чужие сделки не трогает', async () => {
  const bank = { id: 'b', at: new Date(now - D).toISOString(), origin: 'bank', trade: { side: 'BUY', entry: 3000, stop: 1, target: 9999 }, result: { res: 'open' } }, was = JSON.stringify(bank), j = { events: [bank] };
  await assert.rejects(mssRun(j, now, async () => { throw Error('429'); })); assert.equal(j.events.length, 1);
  assert.equal((await mssRun(j, now, src)).length, 1); const e = j.events[1];
  assert.deepEqual([e.origin, e.src, e.h4, e.tf, e.sym, e.trade.side, e.trade.lot, e.trade.stopPips, e.trade.targetPips, e.action.done], ['mss', 'deriv', true, '15m', 'XAUUSD', 'SELL', .01, 84, 252, false]);
  await mssRun(j, now + 3e5, src); delete j.mss; e.result = { res: 'sl', closedAt: now - D, move: -8 }; await mssRun(j, now + 6e5, src);
  assert.equal(j.events.length, 2); assert.equal(JSON.stringify(j.events[0]), was);
});
test('MSS: не входит при открытой сделке, с опозданием, в выходные и без новой свечи', async () => {
  const old = result => ({ events: [{ id: 'x', at: new Date(now - D).toISOString(), origin: 'mss', h4: true, trade: { side: 'SELL', entry: 3000, stop: 99999, target: 1 }, result }] });
  for (const j of [old({ res: 'open' }), old({ res: 'tp', closedAt: X.at })]) assert.equal((await mssRun(j, now, src)).length, 0);
  assert.equal((await mssRun({ events: [] }, now + 14.5 * 6e4, src)).length, 0);
  assert.equal((await mssRun({ events: [] }, Date.UTC(2026, 3, 11, 10), () => { throw Error('не должен спрашивать'); })).length, 0);
  const j = { events: [] }; assert.equal((await mssRun(j, now, async (ms, a, z) => src(ms, a, Math.min(z, X.at - 1)))).length, 0); assert.equal(j.mss, undefined);
});
test('сайт: объяснение входа и ожидание без выдуманного плана', () => {
  assert.equal(W.mssWhy(X.sig).filter(x => x.ok).length, 4); const seen = new Set();
  for (let i = X.b.length - 1; i > X.b.length - 60; i--) { const n = X.b[i].t + 15e3, w = W.mssWait(X.b.slice(0, i + 1), X.h4, n); assert.equal(w.plan, null); assert.equal(w.src, 'deriv'); assert.ok(w.levels.every(Number.isFinite)); w.lines.forEach(l => seen.add((l.text || l.t || JSON.stringify(l)).slice(0, 12))); }
  assert.ok(['Ждём MSS', 'Ждём возврат', 'Для SELL'].every(s => [...seen].join('|').includes(s)), [...seen].join('|'));
});
