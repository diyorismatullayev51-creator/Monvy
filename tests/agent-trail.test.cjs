const test = require('node:test'), assert = require('node:assert/strict');
const { judge, trailStop, trailFrom } = require('../agent/outcome.js'), h4 = require('../agent/h4sig.js');
const T = Date.parse('2026-12-22T10:00:00Z'), M = 3e5;
// Путь цены: каждая свеча [high, low, open]
const bars = a => a.map(([high, low, open], i) => ({ t: T + i * M, high, low, open: open ?? (high + low) / 2 }));
const ev = (side, o = {}, lot = 0.01) => ({ at: new Date(T).toISOString(), sym: 'XAUUSD', strat: 'cvd', trade: { side, entry: 3600, stop: side === 'BUY' ? 3570 : 3630, target: side === 'BUY' ? 3900 : 3300, rr: 10, inZone: true, lot, stopPips: 300, targetPips: 3000, ...o } });
const both = (e, b, from) => [judge(e, b, T + 1e8, from), h4.judge(e, b, [], {}, 36e5, () => true, from)];
test('До +60 $ стоп не трогаем, с +60 $ — на 40 $ ниже лучшей прибыли', () => {
  assert.equal(trailStop(ev('SELL'), 59.9), null); assert.equal(trailStop(ev('SELL'), 60), 3580); assert.equal(trailStop(ev('BUY'), 100), 3660);
  assert.equal(trailStop(ev('SELL', {}, 0.02), 30), 3590);                       // лот 0.02: 30 $ цены = 60 $, стоп на +20 $ = 10 $ цены
});
test('SELL и BUY закрываются на +60 $ после лучшей +100 $', () => {
  for (const r of both(ev('SELL'), bars([[3601, 3590], [3560, 3500], [3541, 3530]]))) { assert.equal(r.res, 'tp'); assert.equal(r.move, 60); assert.equal(r.why, 'trail'); assert.equal(r.closedAt, T + 2 * M); }
  for (const r of both(ev('BUY'), bars([[3610, 3599], [3700, 3650], [3670, 3659]]))) assert.equal(r.move, 60);
});
test('Стоп не отодвигается назад, в той же свече не срабатывает, разрыв — по худшей цене', () => {
  for (const r of both(ev('SELL'), bars([[3600, 3500]]))) { assert.equal(r.res, 'open'); assert.equal(r.lock, 3540); }
  for (const r of both(ev('SELL'), bars([[3560, 3500], [3539, 3530]]))) assert.equal(r.lock, 3540);
  for (const r of both(ev('SELL'), bars([[3560, 3500], [3560, 3545, 3550]]))) assert.equal(r.move, 50);
});
test('Обычный стоп и тейк работают как раньше', () => {
  for (const r of both(ev('SELL'), bars([[3601, 3590], [3631, 3600, 3610]]))) { assert.equal(r.res, 'sl'); assert.equal(r.move, -30); }
  for (const r of both(ev('SELL', { target: 3540, rr: 2 }), bars([[3601, 3539]]))) { assert.equal(r.res, 'tp'); assert.equal(r.move, 60); assert.notEqual(r.why, 'trail'); }
});
test('Прибыль до включения правила задним числом не фиксируется', () => {
  const b = bars([[3560, 3500], [3570, 3560], [3565, 3535], [3585, 3570, 3572]]);
  for (const r of both(ev('SELL'), b, T + M)) { assert.equal(r.move, 25); assert.equal(r.closedAt, T + 3 * M); }
  for (const r of both(ev('SELL'), b.slice(0, 2), T + M)) { assert.equal(r.res, 'open'); assert.equal(r.lock, undefined); }
  const j = {}; assert.equal(trailFrom(j, T), T); assert.equal(trailFrom(j, T + M), T);
});
