#!/usr/bin/env node
// Сравнение правил безубытка (БУ) и простых фильтров на сигналах бота (результат agent/backtest.js --json).
// Запуск: node agent/backtest.js 15m 2023-01-01 --json bt15.json && node agent/sweep.js bt15.json
// Честность: свечи 15m, при стопе и тейке в одной свече — стоп; БУ включается со следующей свечи после достижения уровня.
'use strict';
const fs = require('fs');
const { candles } = require('./feed.js');
const sig = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')).signals.filter(s => s.plain.res !== 'cancel' && s.plain.res !== 'open');

function run(s, bars, i0, be) {                          // be: { usd } | { r } | null
  const d = s.side === 'BUY' ? 1 : -1, risk = Math.abs(s.entry - s.stop);
  const trig = !be ? Infinity : be.usd !== undefined ? be.usd : be.r * risk;
  let on = false;
  for (let k = i0; k < bars.length; k++) {
    const x = bars[k];
    if (on && (d > 0 ? x.low <= s.entry : x.high >= s.entry)) return 0;
    if (!on && (d > 0 ? x.low <= s.stop : x.high >= s.stop)) return -1;
    if (d > 0 ? x.high >= s.target : x.low <= s.target) return s.rr;
    if (!on && (d > 0 ? x.high - s.entry : s.entry - x.low) > trig) on = true;
  }
  return null;
}
const stat = l => { const n = l.length, sum = l.reduce((a, x) => a + x.r, 0); let e = 0, pk = 0, dd = 0; for (const x of l) { e += x.r; pk = Math.max(pk, e); dd = Math.max(dd, pk - e); }
  const gw = l.filter(x => x.r > 0).reduce((a, x) => a + x.r, 0), gl = -l.filter(x => x.r < 0).reduce((a, x) => a + x.r, 0);
  return { n, win: n ? 100 * l.filter(x => x.r > 0).length / n : 0, sum, avg: n ? sum / n : 0, pf: gl ? gw / gl : 0, dd }; };
const fmt = (nm, l) => { const s = stat(l); return `${nm.padEnd(26)} n=${String(s.n).padStart(3)} · плюс ${s.win.toFixed(0).padStart(2)}% · ${(s.sum >= 0 ? '+' : '') + s.sum.toFixed(1).padStart(5)}R · ${s.avg.toFixed(2).padStart(5)}R/сделку · PF ${s.pf.toFixed(2)} · просадка ${s.dd.toFixed(1)}R`; };

(async () => {
  const bars = (await candles('15m', { from: Date.parse(sig[0].at) - 864e5 })).bars;
  const idx = new Map(bars.map((b, i) => [b.t, i]));
  const V = [['без БУ', null], ...[1, 2.5, 4, 6, 8, 12].map(u => ['БУ при +' + u + '$', { usd: u }]), ...[0.5, 0.75, 1, 1.5].map(r => ['БУ при +' + r + 'R', { r }])];
  const rows = sig.map(s => ({ s, i0: idx.get(Date.parse(s.plain.fillAt ? new Date(s.plain.fillAt).toISOString() : s.at)) ?? idx.get(Date.parse(s.at)) })).filter(x => x.i0 !== undefined);
  const res = V.map(([nm, be]) => ({ nm, list: rows.map(({ s, i0 }) => ({ at: s.at, s, r: run(s, bars, i0, be) })).filter(x => x.r !== null) }));
  const split = l => [l.filter(x => x.at < '2025-01-01'), l.filter(x => x.at >= '2025-01-01')];
  console.log(`Сигналов: ${rows.length}. Ставки: все годы | 2023–24 (обучение) | 2025–26 (проверка)\n`);
  for (const { nm, list } of res) { const [a, b] = split(list); console.log(fmt(nm, list) + '\n   ' + fmt('2023–24', a).trim() + '\n   ' + fmt('2025–26', b).trim()); }
  console.log('\n— Фильтры поверх «без БУ» —');
  const base = res[0].list;
  const F = [['все', x => true], ['без Лондона', x => x.s.kz !== 'Лондон'], ['R:R < 1.5', x => x.s.rr < 1.5], ['R:R >= 1.5', x => x.s.rr >= 1.5], ['R:R >= 2.5', x => x.s.rr >= 2.5], ['риск <= 10$', x => x.s.risk <= 10], ['риск > 10$', x => x.s.risk > 10], ['только BUY', x => x.s.side === 'BUY'], ['только SELL', x => x.s.side === 'SELL']];
  for (const [nm, f] of F) { const l = base.filter(f), [a, b] = split(l); console.log(fmt(nm, l) + '\n   ' + fmt('2023–24', a).trim() + '\n   ' + fmt('2025–26', b).trim()); }
})();
