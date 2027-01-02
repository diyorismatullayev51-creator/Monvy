const test = require('node:test'), assert = require('node:assert/strict');
const { days, grid, dayOf } = require('../site/journal-cal.js');
const at = s => Date.parse(s), D = 864e5;
test('день по Ташкенту, плюс и минус делятся по деньгам', () => {
  const m = days([{ end: at('2026-12-17T18:59:00Z'), pnl: 9 }, { end: at('2026-12-17T19:01:00Z'), pnl: 9 }, { end: at('2026-12-18T10:00:00Z'), pnl: -3 }, { end: at('2026-12-18T11:00:00Z'), pnl: 0 }]);
  const a = m.get(Date.UTC(2026, 11, 17) / D), b = m.get(Date.UTC(2026, 11, 18) / D);
  assert.deepEqual([a.net, a.pct, a.win, a.loss], [9, 100, 1, 0]);
  assert.deepEqual([b.net, b.pct, b.win, b.loss, b.zero, b.rows.length], [6, 75, 1, 1, 1, 3]);
});
test('только минус 0%, только Б/У без доли, малая доля видна, мусор пропущен', () => {
  const t = at('2026-12-20T10:00:00Z'), one = L => days(L.map(pnl => ({ end: t, pnl }))).get(dayOf(t));
  assert.equal(one([-5]).pct, 0); assert.equal(one([0]).pct, null); assert.equal(one([1000, -.5]).pct, 99); assert.equal(one([.01, -50]).pct, 1);
  assert.equal(days([{ end: NaN, pnl: 1 }, { end: t, pnl: NaN }]).size, 0);
});
test('сетка месяца начинается с понедельника', () => {
  const j = grid(2027, 0), f = grid(2028, 1);
  assert.equal(j.indexOf(Date.UTC(2027, 0, 1) / D), 4); assert.equal(j.filter(x => x !== null).length, 31); assert.equal(f.filter(x => x !== null).length, 29);
});
test('подписи сделки доходят до списка дня, строка собирается из тех же сделок, что и итог', () => {
  const t = at('2026-12-30T17:50:00Z'), x = days([{ end: t, pnl: 91.24, t: { ev: 'a' } }, { end: t + 1, pnl: -3, t: { ev: 'b' } }]).get(dayOf(t));
  assert.deepEqual(x.rows.map(r => r.t.ev), ['a', 'b']); assert.equal(+x.rows.reduce((s, r) => s + r.pnl, 0).toFixed(2), +x.net.toFixed(2));
});
