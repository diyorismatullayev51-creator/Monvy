'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const L = require('../site/liq-rule.js'), R = require('../site/em-rule.js'), { emRun } = require('../agent/emsig.js'), W = require('../site/why.js');
const T0 = Date.UTC(2026, 0, 6), H4 = R.H4, M = R.M15;      // вторник, дальше среда и четверг: рынок открыт
// Строка: open, high, low, close относительно 4000. flip — зеркально, SELL
const bars = (rows, flip) => rows.map(([o, h, l, c], k) => flip ? { t: T0 + k * H4, open: 4000 - o, high: 4000 - l, low: 4000 - h, close: 4000 - c } : { t: T0 + k * H4, open: 4000 + o, high: 4000 + h, low: 4000 + l, close: 4000 + c });
const CALM = [[0, 2, -2, 1], [1, 2.5, -1, 0], [0, 2, -1.5, .5]];
const SN = [...CALM, [.5, 5, -9, -7], [-7, 1, -8, 0]], THIRD = [...CALM, [.5, 5, -4, -3], [-3, -2, -7, -6], [-6, -5, -11, -10], [-10, -6, -16, -9]], FIRST = [...CALM, [.5, 5, -4, -3], [-3, 1, -7, 0]];
const sig = (rows, flip, gap = 0) => { const b = bars(rows, flip), x = b[b.length - 1]; return R.signal(b, b.length - 1, { t: x.t + H4, open: x.close + gap }); };
// 15m внутри каждой 4h: open → low → high → close, плюс первая 15m новой 4h
function m15(rows, flip) {
  const b = bars([...CALM, ...CALM, ...rows], flip), out = []; for (const x of b) for (let k = 0; k < 16; k++) { const o = k ? x.close : x.open; out.push({ t: x.t + k * M, open: o, close: x.close, high: k === 5 ? x.high : Math.max(o, x.close), low: k === 2 ? x.low : Math.min(o, x.close) }); }
  const e = b[b.length - 1]; out.push({ t: e.t + H4, open: e.close, high: e.close + .2, low: e.close - .2, close: e.close }); return out;
}
const B = m15(SN), at = B[B.length - 1].t, now = at + 15e3, feed = l => async (ms, a, z) => L.agg(l, ms).filter(x => x.t >= a && x.t <= z), src = feed(B);

test('EM: SN и X3 Third, стоп на true stop, тейк 2R, BUY и SELL зеркально', () => {
  for (const [rows, kind, ext] of [[SN, 'sn', -9], [THIRD, 'third', -16]]) for (const flip of [false, true]) {
    const s = sig(rows, flip); assert.ok(s, kind); assert.deepEqual([s.kind, s.d], [kind, flip ? -1 : 1]);
    assert.equal(s.stop, 4000 + (flip ? -ext : ext)); assert.ok(Math.abs((s.target - s.entry) * s.d - 2 * (s.entry - s.stop) * s.d) < 1e-9);
  }
});
test('EM: X3 First, обычный прокол и отменённые модели не торгуются', () => {
  const alter = (rows, n, r) => sig(rows.map((x, k) => k === n ? r : x));
  assert.equal(sig(FIRST), null);
  assert.equal(alter(SN, 3, [.5, 1.9, -9, -7]), null);          // не X3: максимум не пробит
  assert.equal(alter(SN, 3, [-7, 5, -9, .5]), null);            // X3 закрылась вверх
  assert.equal(alter(SN, 4, [-7, -3, -8, -7.5]), null);         // не развернулась
  assert.equal(alter(THIRD, 5, [-6, -5, -6.5, -6]), null);      // второй прокол не состоялся
  assert.equal(alter(THIRD, 6, [-10, -6, -16, -12]), null);     // третья закрылась ниже
  assert.equal(sig(SN, false, 32), null); assert.ok(sig(SN, false, 30));   // стоп дальше 40 $
});
test('EM: бот ставит одну демо-сделку на сигнал, и после перезапуска тоже; чужие не трогает', async () => {
  const bank = { id: 'b', at: new Date(now - 864e5).toISOString(), origin: 'bank', trade: { side: 'BUY', entry: 3000, stop: 1, target: 9999 }, result: { res: 'open' } }, was = JSON.stringify(bank), j = { events: [bank] };
  await assert.rejects(emRun(j, now, async () => { throw Error('429'); })); assert.equal(j.events.length, 1);
  assert.equal((await emRun(j, now, src)).length, 1); const e = j.events[1];
  assert.deepEqual([e.origin, e.src, e.h4, e.tf, e.head, e.trade.side, e.trade.lot, e.trade.stopPips, e.trade.targetPips, e.action.done], ['em', 'deriv', true, '4h', 'LONG · EM SN (4h)', 'BUY', .01, 90, 180, false]);
  await emRun(j, now + 3e5, src); delete j.em; e.result = { res: 'sl', closedAt: now - 864e5, move: -9 }; await emRun(j, now + 6e5, src);
  assert.equal(j.events.length, 2); assert.equal(JSON.stringify(j.events[0]), was);
  const s = { events: [] }, sell = await emRun(s, now + 2 * H4, feed(m15(THIRD, true))); assert.deepEqual([sell[0].trade.side, sell[0].head], ['SELL', 'SHORT · EM X3 Third (4h)']);
});
test('EM: не входит при открытой сделке, с опозданием, внутри 4h, в выходные и без новой свечи', async () => {
  const old = result => ({ events: [{ id: 'x', at: new Date(now - 864e5).toISOString(), origin: 'em', h4: true, trade: { side: 'BUY', entry: 3000, stop: 1, target: 9999 }, result }] });
  for (const j of [old({ res: 'open' }), old({ res: 'tp', closedAt: at })]) assert.equal((await emRun(j, now, src)).length, 0);
  assert.equal((await emRun({ events: [] }, at + 31 * 6e4, src)).length, 0); assert.equal((await emRun({ events: [] }, at + 2 * 36e5, src)).length, 0);
  assert.equal((await emRun({ events: [] }, Date.UTC(2026, 3, 11, 12, 1), () => { throw Error('не должен спрашивать'); })).length, 0);
  const j = { events: [] }; assert.equal((await emRun(j, now, async (ms, a, z) => src(ms, a, Math.min(z, at - 1)))).length, 0); assert.equal(j.em, undefined);
});
test('сайт: объяснение входа и ожидание без выдуманного плана', () => {
  for (const r of [SN, THIRD]) for (const f of [false, true]) assert.equal(W.emWhy(sig(r, f)).filter(x => x.ok).length, 2);
  const seen = []; for (const f of [false, true]) for (const rows of [SN, THIRD]) for (let n = 3; n <= rows.length; n++) { const b = bars([...CALM, ...rows.slice(0, n)], f), t = b[b.length - 1].t + H4, w = W.emWait([{ close: 4000 }], b, t); assert.equal(w.plan, null); assert.ok(w.levels.every(Number.isFinite)); seen.push(...w.lines.map(l => l.text)); }
  for (const s of ['Ждём X3', 'Для BUY', 'Для SELL', 'Проколов вниз после X3: 2 из 3', 'Проколов вверх после X3: 1 из 3', 'Ждём третий']) assert.ok(seen.some(x => x.startsWith(s)), s);
  globalThis.EMSEEN = seen;
});
