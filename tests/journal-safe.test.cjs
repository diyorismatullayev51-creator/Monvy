// Журнал: готовые итоги не меняются, сделки не пропадают (сбой 01.01.2027: 21 старая сделка переписана, +49.55 $ лишних)
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path');
const feed = require('../agent/feed.js');
let bars = [], asked = [], fail = null;
feed.candles = async (tf, { from }, src) => { asked.push({ tf, from, src }); if (fail === src) throw new Error('нет связи'); return { bars: bars.filter(b => b.t >= from), src }; };
const { settle } = require('../agent/outcome.js'), { protect, check } = require('../agent/guard.js'), { trim } = require('../agent/run.js');
const M5 = 3e5, H = 36e5, DAY = 864e5, T = Date.UTC(2026, 11, 16, 10);
const flat = (from, to, px) => { const a = []; for (let t = from; t <= to; t += M5) a.push({ t, open: px, high: px + 1, low: px - 1, close: px }); return a; };
const sell = (at, result, x = {}) => ({ at: new Date(at).toISOString(), src: 'binance', trade: { side: 'SELL', entry: 3632, stop: 3637, target: 3614, rr: 3, inZone: true, stopPips: 50, targetPips: 180, lot: .01 }, ...(result ? { result } : {}), ...x });
const fresh = at => sell(at, null, { origin: 'cvd', tf: '1h', trade: { side: 'BUY', entry: 3500, stop: 3400, target: 3700, rr: 2, inZone: true, stopPips: 1000, targetPips: 2000, lot: .01 } });
const copy = x => JSON.parse(JSON.stringify(x)), run = async (J, now) => { asked = []; await settle(J, now); return J; };

test('граница 14 дней: повтор не становится сделкой, когда рядом новая', async () => {
  for (const m of [-5, 0, 5, 60 * 24 * 30]) {
    const now = T + 14 * DAY + m * 6e4; bars = flat(T - H, now, 3500);
    const J = { trailAt: '2026-12-31T05:00:00Z', events: [sell(T, { res: 'sl', closedAt: T + 2 * H, move: -5 }), sell(T + H, { res: 'dup' }), sell(T + 3 * H, { res: 'tp', closedAt: T + 4 * H, move: 18 }), fresh(now - H)] }, was = copy(J.events.slice(0, 3));
    await run(J, now);
    assert.deepEqual(J.events.slice(0, 3), was); assert.equal(J.events[3].result.res, 'open');
    assert.ok(asked.every(a => a.from >= now - 2 * H), 'старые свечи зря не грузим');
  }
});
test('готовый итог не перезаписывается повтором, даже если попал внутрь другой сделки', async () => {
  const now = T + 5 * H; bars = flat(T - H, now, 3630);
  const J = { trailAt: '2026-12-31T05:00:00Z', events: [sell(T), sell(T + H, { res: 'sl', closedAt: T + 2 * H, move: -5 }), sell(T + 3 * H)] };
  await run(J, now);
  assert.deepEqual(J.events.map(e => e.result.res), ['open', 'sl', 'dup']); assert.equal(J.events[1].result.move, -5);
});
test('первые сутки повтор ещё можно пересмотреть: прошлая закрылась в той же свече раньше него', async () => {
  const at = T + H + 12e4, J = { trailAt: '2026-12-31T05:00:00Z', events: [sell(T, { res: 'sl', closedAt: T + H, move: -5 }), sell(at, { res: 'dup' }), fresh(T + 2 * H)] };
  bars = flat(T - H, T + 3 * H, 3630); await run(J, T + 3 * H); assert.equal(J.events[1].result.res, 'open');
  const late = { ...J, events: [J.events[0], sell(at, { res: 'dup' }), fresh(at + DAY)] };
  bars = flat(T - H, at + DAY + H, 3630); await run(late, at + DAY + H); assert.equal(late.events[1].result.res, 'dup');
});
test('сделка старше 14 дней доводится до итога', async () => {
  const now = T + 20 * DAY; bars = flat(T - H, now - H, 3630).concat({ t: now - M5, open: 3630, high: 3640, low: 3629, close: 3639 });
  const J = await run({ trailAt: '2026-12-31T05:00:00Z', events: [sell(T)] }, now); assert.equal(J.events[0].result.res, 'sl');
});
test('нет свечей по открытой сделке: следующая ждёт, а не считается', async () => {
  const now = T + 3 * H; bars = flat(T - H, now, 3630); fail = 'binance';
  const J = { trailAt: '2026-12-31T05:00:00Z', events: [sell(T, { res: 'open' }), sell(T + H, null, { src: 'deriv' })] };
  await run(J, now); fail = null; assert.equal(J.events[0].result.res, 'open'); assert.equal(J.events[1].result, undefined);
  await run(J, now); assert.equal(J.events[1].result.res, 'dup');
});
test('501-я запись: сделки остаются все, отметок не больше 500', () => {
  const ev = [sell(T, { res: 'tp', closedAt: T, move: 18 }), sell(T, { res: 'open' }, { origin: 'cvd', tf: '1h' })];
  for (let i = 0; i < 700; i++) { ev.push({ at: new Date(T + i * H).toISOString(), trade: null, n: i }); if (i % 10 === 0) ev.push(sell(T + i * H, { res: 'be' })); }
  const r = trim(ev), p = r.filter(e => !e.trade);
  assert.equal(r.filter(e => e.trade).length, 72); assert.equal(p.length, 500); assert.equal(p[0].n, 200); assert.equal(p.at(-1).n, 699);
  assert.deepEqual(trim(ev.slice(0, 100)), ev.slice(0, 100)); const next = trim([...r, { at: 'x', trade: null, n: 700 }]); assert.equal(next.length, r.length); assert.equal(check({ events: r }, { days: {}, events: next }), '');
});
test('защита возвращает старый итог, вход и пропавшую сделку, правку с записью пропускает', () => {
  const now = T + 20 * DAY, old = { days: {}, events: [sell(T, { res: 'sl', closedAt: T + H, move: -5 }), sell(T + H, { res: 'dup' }), sell(T + 2 * H, { res: 'cancel', closedAt: T + 3 * H }), sell(now - H, { res: 'dup' }), sell(now - H, { res: 'open' }, { id: 'x' })] };
  const bad = copy(old); bad.events[0].result = { res: 'tp', move: 18 }; bad.events[1].result = { res: 'cancel' }; bad.events[0].trade.entry = 1; bad.events.splice(2, 1);
  bad.events[2].result = { res: 'open' }; bad.events[3].result = { res: 'tp', move: 9 };
  const back = protect(old, bad, now); assert.equal(back.length, 4);
  assert.deepEqual(bad.events.slice(0, 3), old.events.slice(0, 3)); assert.equal(bad.events[3].result.res, 'open'); assert.equal(bad.events[4].result.res, 'tp');
  const fix = copy(old); fix.events[0].result = { res: 'be', move: 0 }; fix.events[0].fixes = [{ at: 'x', why: 'y', was: old.events[0].result }];
  assert.deepEqual(protect(old, fix, now), []); assert.equal(fix.events[0].result.res, 'be');
  assert.deepEqual(protect(null, copy(old), now), []); assert.deepEqual(protect(old, copy(old), now), []);
});
