'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const G = require('../site/gold-bars.js'), { scan } = require('../agent/signal.js'), { h4Run, judge } = require('../agent/h4sig.js'), W = require('../site/why.js'), ICT = require('../site/ict.js');
const M15 = 9e5, D = 864e5, T0 = Date.UTC(2026, 0, 4, 23);
// Псевдослучайное золото 15m без выходных и вечернего перерыва
function market(seed, days) {
  let x = seed, p = 3000; const rnd = () => (x = (x * 16807) % 2147483647) / 2147483647, out = [];
  for (let t = T0; t < T0 + days * D; t += M15) {
    if (G.shut(t) || new Date(t).getUTCHours() === 22) continue;
    const o = p, c = o + (rnd() - .5) * 9 + Math.sin(t / 9e9 * 20) * .5; p = c;
    out.push({ t, open: o, close: c, high: Math.max(o, c) + rnd() * 3, low: Math.min(o, c) - rnd() * 3 });
  }
  return out;
}
const MS = { '5m': M15, '15m': M15, '1h': 36e5, '4h': 144e5, '1d': D };
const raw = (b, ms) => { const o = new Map(); for (const x of b) { const t = Math.floor(x.t / ms) * ms, l = o.get(t); if (l) { l.high = Math.max(l.high, x.high); l.low = Math.min(l.low, x.low); l.close = x.close; } else o.set(t, { ...x, t }); } return [...o.values()]; };
// Ненастоящий Deriv: как в жизни, последний час в готовых 1h, 4h и 1d ещё не учтён
const view = (b, tf, from, to) => raw(b.filter(x => x.t <= (MS[tf] > M15 ? to - 36e5 : to)), MS[tf]).filter(x => x.t >= from && x.t <= to);

test('свежие свечи собраны из 15m, воскресный час входит в понедельник', () => {
  const b = market(7, 60), now = b.at(-1).t, m = b.filter(x => x.t >= G.from(now, 17));
  for (const tf of ['1h', '4h', '1d']) {
    const j = G.join(view(b, tf, T0 - D, now), m, MS[tf]), full = G.agg(b, MS[tf]);
    assert.deepEqual(j.slice(1).map(x => [x.t, x.open, x.high, x.low, x.close]), full.slice(1).map(x => [x.t, x.open, x.high, x.low, x.close]), tf);
    assert.ok(j.every((x, i) => !i || x.t > j[i - 1].t));
  }
  assert.ok(G.agg(b, D).every(x => new Date(x.t).getUTCDay() >= 1 && new Date(x.t).getUTCDay() <= 5));
});

test('ICT: бот и сайт видят одно и то же, будущее не влияет, фильтры DVWAP и POC работают', async () => {
  let trades = 0, filters = 0, seen = 0;
  const oldWin = globalThis.GoldFeed; globalThis.ICT = ICT;
  for (const seed of [11, 5, 77]) for (let b = market(seed, 126), t = T0 + 112 * D; t < T0 + 125 * D; t += 2 * M15) {
    if (G.shut(t) || [22, 23].includes(new Date(t).getUTCHours())) continue;
    const at = t + 7e4, out = await scan(at, async (tf, from) => view(b, tf, from, at)), f = out.frames[0];
    assert.equal(out.src, 'deriv'); seen++;
    if (f.checks.some(c => /DVWAP/.test(c))) filters++;
    if (!out.signal) continue;
    trades++;
    globalThis.GoldFeed = { candles: async (tf, n, s, r) => view(b, tf, r.start * 1000, r.end * 1000).map(x => [x.t, x.open, x.high, x.low, x.close]) };
    assert.ok(await W.basis({ at: out.at, src: 'deriv', trade: out.signal.trade }), 'сайт повторил вход');
  }
  globalThis.GoldFeed = oldWin; delete globalThis.ICT;
  assert.ok(trades > 2, 'сделок ' + trades); assert.ok(filters > seen * .9, `${filters} из ${seen}`);
});

test('ICT: каждый вход проверен фильтрами, первая свеча после перерыва входа не даёт', async () => {
  for (const seed of [11, 5]) for (let b = market(seed, 126), t = T0 + 112 * D; t < T0 + 125 * D; t += M15) {
    if (G.shut(t) || new Date(t).getUTCHours() > 0) continue;
    const at = t + 7e4, out = await scan(at, async (tf, from) => view(b, tf, from, at));
    if (out.signal) assert.ok(out.signal.checks.some(c => /DVWAP/.test(c)) && out.signal.checks.some(c => /POC/.test(c)));
  }
  const b = market(3, 60), i = b.findIndex((x, k) => k > 3000 && x.t - b[k - 1].t > 36e5), at = b[i].t + M15 + 7e4;
  assert.equal((await scan(at, async (tf, from) => view(b, tf, from, at))).signal, null);
});

test('ICT: старая цена входа не даёт', async () => {
  const b = market(11, 150); let fresh = 0;
  for (let t = T0 + 110 * D; t < T0 + 128 * D && !fresh; t += M15) {
    if (G.shut(t) || [22, 23].includes(new Date(t).getUTCHours())) continue;
    const at = t + 7e4, get = async (tf, from) => view(b, tf, from, at);
    if (!(await scan(at, get)).signal) continue;
    fresh++; const late = await scan(at + 4 * M15, get);
    assert.equal(late.signal, null);
  }
  assert.equal(fresh, 1);
});

const feed = (b, log = []) => async (tf, o, src) => { log.push(src);
  return { src, bars: view(b, tf, o.from, o.to ?? Infinity).map(x => ({ ...x, vol: 100, buy: 50 + (x.t / M15) % 9 - 4 })) }; };
test('Пробой и EMA берут Deriv, CVD остаётся на Binance, сайт повторяет вход', async () => {
  const b = market(21, 260), n = { brk: 0, ema: 0 }, j = { days: {}, events: [], trailAt: new Date(T0).toISOString() };
  for (let t = Math.ceil((T0 + 200 * D) / 36e5) * 36e5; t < T0 + 259 * D; t += 36e5) {
    if (G.shut(t)) continue;
    const now = t + 7e4, seen = b.filter(x => x.t <= now);
    for (const e of await h4Run(j, now, feed(seen))) {
      assert.equal(e.src, e.strat === 'cvd' ? 'binance' : 'deriv');
      if (e.strat === 'cvd') continue;
      n[e.strat]++;
      globalThis.GoldFeed = { candles: async (tf, k, s, r) => view(b, tf, r.start * 1000, r.end * 1000).map(x => [x.t, x.open, x.high, x.low, x.close]) };
      assert.ok(await W.basis(e), e.id); delete globalThis.GoldFeed;
    }
  }
  assert.ok(n.brk > 1 && n.ema > 1, JSON.stringify(n));
});

test('старая сделка на Binance доводится по Binance, сбой Deriv ей не мешает и подмены нет', async () => {
  const b = market(21, 260), now = T0 + 248 * D + 11 * 36e5, at = now - 20 * 36e5, log = [], ok = feed(b.filter(x => x.t <= now), log);
  const px = b.find(x => x.t >= at).open, old = { id: 'h4-brk-1', at: new Date(at).toISOString(), origin: 'brk', strat: 'brk', h4: true, tf: '4h', src: 'binance', sym: 'XAUUSD', trade: { side: 'SELL', entry: px, stop: px + 4000, target: null, lot: .01 }, result: { res: 'open', fillAt: at } };
  const j = { days: {}, events: [old], trailAt: new Date(at).toISOString() };
  const added = await h4Run(j, now, async (tf, o, src) => { if (src === 'deriv') throw new Error('нет связи'); return ok(tf, o, src); });
  assert.ok(added.every(e => e.strat === 'cvd')); assert.ok(log.length && log.every(s => s === 'binance'));
  assert.ok(old.result && ['open', 'tp', 'sl'].includes(old.result.res));
  assert.equal(j.ema1h, undefined); assert.ok(j.h4);              // EMA проверим в следующий раз, CVD проверена
});
