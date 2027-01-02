'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const L = require('../site/liq-rule.js'), { liqRun } = require('../agent/liqsig.js'), W = require('../site/why.js'), { marketClosed } = require('../agent/market.js');
const T0 = Date.UTC(2026, 0, 5), M = L.M15, D = 864e5;
// Лестница вверх: волна +30, откат −18. Каждый пятый откат глубже: снимает прошлый минимум 4h и резко возвращается. flip — зеркально вниз
function market(flip) {
  const pts = [[0, 3000]], LEG = 64, out = []; let k = 0, top = 3000, low = 3000;
  for (let n = 1; n <= 75; n++) {
    top = low + 30; k += LEG; pts.push([k, top]);
    if (n % 5 === 0) { pts.push([k += LEG - 6, low + 3], [k += 2, low - 1.5], [k += 6, low + 9]); low += 9; }   // прокол на 2 свечи
    else { low = top - 18; k += LEG; pts.push([k, low]); }
  }
  for (let t = T0, n = 0, s = 0; n < k; t += M) {
    if (marketClosed(t)) continue;
    const y = m => { while (pts[s + 1][0] < m) s++; const [a, p] = pts[s], [b, q] = pts[s + 1]; return p + (q - p) * (m - a) / (b - a) + (m % 12 === 0 ? 2.5 : 0); };
    const o = y(n), c = y(++n), z = v => flip ? 7000 - v : v, e = n % 12 === 0 || n === pts[s + 1][0] ? .5 : .2, h = Math.max(o, c) + e, l = Math.min(o, c) - e;   // вершина — у одной свечи, не у двух соседних
    out.push({ t, open: z(o), close: z(c), high: flip ? z(l) : h, low: flip ? z(h) : l });
  }
  return out;
}
const SIDES = [false, true].map(f => { const B = market(f), H4 = L.agg(B, L.H4), ALL = L.scan(B, H4).list.filter(s => B[s.i + 1]), late = ALL.filter(s => B[s.i].t > T0 + 90 * D);
  return { B, H4, ALL, late, src: async (ms, from, now) => L.agg(B, ms).filter(x => x.t >= from && x.t <= now), at: s => B[s.i + 1].t }; });
const { B, H4, late, src, at } = SIDES[0];

test('ICT Liquidity: прокол по тренду, возврат за уровень и слом структуры, стоп и тейк по 100 пипсов', () => {
  SIDES.forEach((x, k) => assert.ok(x.late.length && x.ALL.every(s => s.d === (k ? -1 : 1)), 'сигналов ' + x.late.length));
  for (const { B, H4, ALL, at } of SIDES) for (const s of ALL) {
    const x = B[s.i], k = B.findIndex(b => b.t === s.sweep), q = B[k];
    assert.ok(s.d > 0 ? x.close > s.level && x.close > s.line : x.close < s.level && x.close < s.line);
    assert.ok(s.d > 0 ? q.low < s.level : q.high > s.level); assert.ok(s.i - k <= 24);
    const e = L.signal(B, H4, s.i); assert.equal(e.at, at(s)); assert.ok(Math.abs((e.entry - e.stop) * s.d - 10) < 1e-9 && Math.abs((e.target - e.entry) * s.d - 10) < 1e-9);
  }
});
test('ICT Liquidity: уровень — экстремум 4h, до прокола его никто не трогал', () => {
  for (const { B, H4, ALL } of SIDES) for (const s of ALL) { const k = H4.findLastIndex(h => h.t < s.sweep && (s.d > 0 ? h.low : h.high) === s.level); assert.ok(k >= 0);
    assert.ok(!B.some(b => b.t >= H4[k].t + L.H4 && b.t < s.sweep && (s.d > 0 ? b.low < s.level : b.high > s.level))); }
});
test('ICT Liquidity: будущие свечи сигнал не меняют, окно бота даёт то же, что вся история', () => {
  for (const { B, late, at } of SIDES) for (const s of late) { const now = at(s) + 15e3, f = L.from(now), b = B.filter(x => x.t >= f.m15 && x.t <= now), h = L.agg(B, L.H1).filter(x => x.t >= f.h1 && x.t < f.m15);
    const q = L.signal(b, L.join(h, b), b.length - 2); assert.ok(q, new Date(now).toISOString()); assert.deepEqual([q.d, q.level, q.line, q.at], [s.d, s.level, s.line, at(s)]); }
});
test('ICT Liquidity: одна демо-сделка на сигнал, и после перезапуска тоже', async () => {
  const s = late[0], j = { events: [] }, now = at(s) + 15e3, a = await liqRun(j, now, src);
  assert.equal(a.length, 1); const e = j.events[0];
  assert.deepEqual([e.origin, e.src, e.h4, e.tf, e.sym, e.trade.lot, e.trade.stopPips, e.trade.targetPips, e.action.done], ['liq', 'deriv', true, '15m', 'XAUUSD', .01, 100, 100, false]);
  await liqRun(j, now + 3e5, src); delete j.liq; e.result = { res: 'sl', closedAt: now - D, move: -10 }; await liqRun(j, now + 6e5, src); assert.equal(j.events.length, 1);
});
test('ICT Liquidity: не входит при открытой сделке, с опозданием, в выходные и без новой свечи', async () => {
  const s = late[0], now = at(s) + 15e3, old = result => ({ events: [{ id: 'x', at: new Date(now - D).toISOString(), origin: 'liq', h4: true, trade: { side: 'BUY', entry: 3000, stop: 1, target: 9999 }, result }] });
  for (const j of [old({ res: 'open' }), old({ res: 'tp', closedAt: at(s) })]) { assert.equal((await liqRun(j, now, src)).length, 0); assert.equal(j.events.length, 1); }
  assert.equal((await liqRun({ events: [] }, now + 14.5 * 6e4, src)).length, 0);
  assert.equal((await liqRun({ events: [] }, Date.UTC(2026, 3, 11, 10), () => { throw Error('не должен спрашивать'); })).length, 0);
  const j = { events: [] }; assert.equal((await liqRun(j, now, async (ms, a, z) => src(ms, a, Math.min(z, at(s) - 1)))).length, 0); assert.equal(j.liq, undefined);
});
test('ICT Liquidity: сбой Deriv ничего не меняет, чужие сделки не трогает', async () => {
  const s = late[0], now = at(s) + 15e3, bank = { id: 'b', at: new Date(now - D).toISOString(), origin: 'bank', trade: { side: 'BUY', entry: 3000, stop: 1, target: 9999 }, result: { res: 'open' } }, j = { events: [bank] }, was = JSON.stringify(j);
  await assert.rejects(liqRun(j, now, async () => { throw Error('429'); })); assert.equal(JSON.stringify(j), was);
  assert.equal((await liqRun(j, now, src)).length, 1); assert.equal(JSON.stringify(j.events[0]), JSON.stringify(bank));
});
test('сайт: объяснение входа и ожидание без выдуманного плана', () => {
  const s = late[0], e = L.signal(B, H4, s.i); assert.equal(W.liqWhy(B, s.i, e).filter(x => x.ok).length, 3);
  for (let i = B.length - 1; i > B.length - 400; i -= 9) { const b = B.slice(0, i + 1).filter(x => x.t > B[i].t - 12 * D), w = W.liqWait(b, H4.filter(h => h.t + L.H4 <= B[i].t), B[i].t + 15e3); assert.equal(w.plan, null); assert.equal(w.src, 'deriv'); assert.ok(w.lines.length); assert.ok(w.levels.every(Number.isFinite)); }
});
