#!/usr/bin/env node
// Проверка фильтра «берём только сигналы с малым R:R» на устойчивость: пороги, по годам/кварталам, с БУ 1.5R, доверительный интервал.
// Запуск: node agent/rrcheck.js bt15.json
'use strict';
const fs = require('fs');
const { candles } = require('./feed.js');
const sig = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')).signals.filter(s => s.plain.res !== 'cancel' && s.plain.res !== 'open');
function run(s, bars, i0, beR) {
  const d = s.side === 'BUY' ? 1 : -1, risk = Math.abs(s.entry - s.stop); let on = false;
  for (let k = i0; k < bars.length; k++) { const x = bars[k];
    if (on && (d > 0 ? x.low <= s.entry : x.high >= s.entry)) return 0;
    if (!on && (d > 0 ? x.low <= s.stop : x.high >= s.stop)) return -1;
    if (d > 0 ? x.high >= s.target : x.low <= s.target) return s.rr;
    if (beR && !on && (d > 0 ? x.high - s.entry : s.entry - x.low) > beR * risk) on = true; }
  return null;
}
const st = l => { const n = l.length, sum = l.reduce((a, x) => a + x.r, 0); let e = 0, pk = 0, dd = 0; for (const x of l) { e += x.r; pk = Math.max(pk, e); dd = Math.max(dd, pk - e); }
  const gw = l.filter(x => x.r > 0).reduce((a, x) => a + x.r, 0), gl = -l.filter(x => x.r < 0).reduce((a, x) => a + x.r, 0);
  return { n, sum, avg: n ? sum / n : 0, pf: gl ? gw / gl : 0, dd, win: n ? 100 * l.filter(x => x.r > 0).length / n : 0 }; };
const f = (nm, l) => { const s = st(l); return `${nm.padEnd(22)} n=${String(s.n).padStart(3)} · плюс ${s.win.toFixed(0).padStart(2)}% · ${(s.sum >= 0 ? '+' : '') + s.sum.toFixed(1).padStart(5)}R · ${s.avg.toFixed(2)}R/сделку · PF ${s.pf.toFixed(2)} · просадка ${s.dd.toFixed(1)}R`; };
function boot(l, B = 4000) { const m = []; for (let b = 0; b < B; b++) { let s = 0; for (let i = 0; i < l.length; i++) s += l[(Math.random() * l.length) | 0].r; m.push(s / l.length); } m.sort((a, b) => a - b); return [m[(B * .05) | 0], m[(B * .95) | 0]]; }
(async () => {
  const bars = (await candles('15m', { from: Date.parse(sig[0].at) - 864e5 })).bars, idx = new Map(bars.map((b, i) => [b.t, i]));
  const rows = sig.map(s => ({ s, i0: idx.get(s.plain.fillAt) ?? idx.get(Date.parse(s.at)) })).filter(x => x.i0 !== undefined);
  for (const [tag, beR] of [['без БУ', 0], ['БУ 1.5R', 1.5]]) {
    const all = rows.map(({ s, i0 }) => ({ at: s.at, s, r: run(s, bars, i0, beR) })).filter(x => x.r !== null);
    console.log(`\n=== ${tag} ===\n` + f('все сигналы', all));
    for (const th of [1.2, 1.5, 1.8, 2.0]) console.log(f('R:R < ' + th, all.filter(x => x.s.rr < th)) + '  | остальные: ' + st(all.filter(x => x.s.rr >= th)).avg.toFixed(2) + 'R');
    const sel = all.filter(x => x.s.rr < 1.5), [lo, hi] = boot(sel);
    console.log(`R:R<1.5: среднее ${st(sel).avg.toFixed(2)}R, 90% интервал [${lo.toFixed(2)}; ${hi.toFixed(2)}]`);
    console.log('по кварталам (R:R < 1.5 / все):');
    const qs = [...new Set(all.map(x => x.at.slice(0, 4) + 'Q' + (1 + Math.floor((+x.at.slice(5, 7) - 1) / 3))))].sort();
    let pos = 0, tot = 0;
    for (const q of qs) { const k = x => x.at.slice(0, 4) + 'Q' + (1 + Math.floor((+x.at.slice(5, 7) - 1) / 3)) === q, a = st(sel.filter(k)), b = st(all.filter(k)); if (a.n) { tot++; if (a.sum > 0) pos++; } console.log(`  ${q}  ${String(a.n).padStart(2)} сд ${(a.sum >= 0 ? '+' : '') + a.sum.toFixed(1).padStart(5)}R   | все ${String(b.n).padStart(2)} сд ${(b.sum >= 0 ? '+' : '') + b.sum.toFixed(1).padStart(5)}R`); }
    console.log(`кварталов в плюсе (R:R<1.5): ${pos} из ${tot}`);
  }
})();
