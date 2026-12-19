#!/usr/bin/env node
// Бэктест входов от ордер-блоков (OB) на золоте (Binance PAXG), с силой блока, разными тейками и риском.
// Правила заданы заранее и НЕ подбирались:
//   Бычий OB: последняя медвежья свеча (из 5 перед импульсом) перед импульсной свечой вверх (тело ≥ 1.5 ATR) с закрытием выше
//   максимума 10 предыдущих свечей (слом структуры). Медвежий — зеркально. Зона = от low до high свечи OB.
//   Вход лимиткой на ближайшей границе зоны (хай для бычьего), только по тренду 4H (как у бота). Лимитка живёт 12 часов
//   и снимается, если свеча закрылась за дальней границей зоны. Стоп за зоной (+0.1 ATR), не шире 15 $.
//   Сила блока (баллы): импульс ≥ 2.5 ATR; перед блоком был сбор ликвидности (экстремум 20 свечей снят за 12 свечей до блока);
//   импульс оставил FVG; объём импульса ≥ 1.5× от среднего. Сильный ≥ 3 баллов, обычный 2, слабый ≤ 1.
//   Тейки (заранее): слабый 1.5R, обычный 2R, сильный 3R. Риск (доля депозита): слабый 0.5, обычный 1, сильный 1.5.
//   Стоп и тейк в одной свече — стоп. Без заглядывания вперёд. Спред: 0.25 $ на сделку.
// Запуск: NODE_USE_ENV_PROXY=1 node agent/obtest.js [15m|5m] [YYYY-MM-DD]
'use strict';
const path = require('path');
const ICT = require(path.join(__dirname, '..', 'site', 'ict.js'));
const { candles } = require('./feed.js');
const TF = /^\d+m$/.test(process.argv[2] || '') ? process.argv[2] : '15m';
const START = Date.parse((/^\d{4}-/.test(process.argv[3] || '') ? process.argv[3] : '2023-01-01') + 'T00:00:00Z');
const MS = { '5m': 3e5, '15m': 9e5 }[TF], DAY = 864e5, HTF = 144e5, MAXSL = 15, WAIT = 48 * (9e5 / MS), COST = 0.25;
const MULT = { strong: 1.5, normal: 1, weak: 0.5 }, TPS = { strong: 3, normal: 2, weak: 1.5 };

function atrA(b, n = 14) { const a = new Array(b.length).fill(null); let s = 0; for (let i = 1; i < b.length; i++) { const tr = Math.max(b[i].high - b[i].low, Math.abs(b[i].high - b[i - 1].close), Math.abs(b[i].low - b[i - 1].close)); if (i <= n) { s += tr; if (i === n) a[i] = s / n; } else a[i] = (a[i - 1] * (n - 1) + tr) / n; } return a; }

// исход лимитной заявки: { r (в R до спреда), fill, k }; null если не исполнилась
function simulate(d, zone, entry, stop, target, bars, from, wait) {
  let filled = false, fk = -1;
  for (let k = from; k < bars.length; k++) {
    const x = bars[k];
    if (!filled) {
      if (k - from > wait) return null;
      if (d > 0 ? x.close < zone.lo : x.close > zone.hi) return null;           // зона пробита закрытием
      if (d > 0 ? x.low <= entry : x.high >= entry) { filled = true; fk = k; if (d > 0 ? x.low <= stop : x.high >= stop) return { r: -1, fill: k, k }; continue; }
      continue;
    }
    if (d > 0 ? x.low <= stop : x.high >= stop) return { r: -1, fill: fk, k };
    if (d > 0 ? x.high >= target : x.low <= target) return { r: Math.abs(target - entry) / Math.abs(entry - stop), fill: fk, k };
  }
  return null;
}
function stats(list, key = 'r') {
  const n = list.length; if (!n) return '—';
  const w = list.filter(x => x[key] > 0).length, s = list.reduce((a, x) => a + x[key], 0);
  const gw = list.filter(x => x[key] > 0).reduce((a, x) => a + x[key], 0), gl = -list.filter(x => x[key] < 0).reduce((a, x) => a + x[key], 0);
  let eq = 0, pk = 0, dd = 0; for (const x of list) { eq += x[key]; pk = Math.max(pk, eq); dd = Math.max(dd, pk - eq); }
  return `${String(n).padStart(4)} сд · побед ${(100 * w / n).toFixed(0)}% · ${s.toFixed(1).padStart(6)}R · ср ${(s / n).toFixed(2)}R · PF ${gl ? (gw / gl).toFixed(2) : '—'} · просадка ${dd.toFixed(1)}R`;
}

(async () => {
  const lo = START - 60 * DAY;
  const [bb, hh] = await Promise.all([candles(TF, { from: lo }, 'binance'), candles('4h', { from: lo }, 'binance')]);
  const bars = bb.bars, htf = hh.bars, A = atrA(bars);
  const avgVol = i => { let s = 0; for (let k = i - 20; k < i; k++) s += bars[k].vol; return s / 20; };
  const first = bars.findIndex(x => x.t >= START);
  const all = []; let hp = 0;
  for (let i = Math.max(first, 60); i < bars.length - 1; i++) {
    const a = A[i], x = bars[i]; if (!a) continue;
    const body = x.close - x.open, d = body > 0 ? 1 : -1;
    if (Math.abs(body) < 1.5 * a) continue;
    // слом структуры: закрытие за экстремумом 10 предыдущих свечей
    let ext10 = d > 0 ? -1e9 : 1e9; for (let k = i - 10; k < i; k++) ext10 = d > 0 ? Math.max(ext10, bars[k].high) : Math.min(ext10, bars[k].low);
    if (d > 0 ? x.close <= ext10 : x.close >= ext10) continue;
    // свеча OB: последняя противоположная из 5 перед импульсом
    let ob = -1; for (let k = i - 1; k >= i - 5; k--) if (d > 0 ? bars[k].close < bars[k].open : bars[k].close > bars[k].open) { ob = k; break; }
    if (ob < 0) continue;
    const zone = { lo: bars[ob].low, hi: bars[ob].high };
    // тренд 4H на момент закрытия импульса
    const close = x.t + MS; while (hp < htf.length && htf[hp].t + HTF <= close) hp++;
    const bs = ICT.bias(htf.slice(Math.max(0, hp - 500), hp));
    if (bs.dir !== d) continue;
    // сила
    let sc = 0;
    if (Math.abs(body) >= 2.5 * a) sc++;
    { let sw = false; for (let k = Math.max(21, ob - 12); k <= i && !sw; k++) { let m = d > 0 ? 1e9 : -1e9; for (let q = k - 20; q < k; q++) m = d > 0 ? Math.min(m, bars[q].low) : Math.max(m, bars[q].high); if (d > 0 ? bars[k].low < m && bars[k].close > m : bars[k].high > m && bars[k].close < m) sw = true; } if (sw) sc++; }
    if (d > 0 ? bars[i + 1] && bars[i + 1].low > bars[i - 1].high + 0.05 * a : bars[i + 1] && bars[i + 1].high < bars[i - 1].low - 0.05 * a) sc++;
    if (x.vol >= 1.5 * avgVol(i)) sc++;
    const cls = sc >= 3 ? 'strong' : sc === 2 ? 'normal' : 'weak';
    const entry = d > 0 ? zone.hi : zone.lo, stop = d > 0 ? zone.lo - 0.1 * a : zone.hi + 0.1 * a, risk = Math.abs(entry - stop);
    if (risk <= 0.05 * a || risk > MAXSL) continue;
    const out = {};
    for (const tp of [1.5, 2, 3]) {
      const sim = simulate(d, zone, entry, stop, entry + d * tp * risk, bars, i + 2, WAIT);       // i+1 — свеча, дающая FVG; заявка живёт со следующей
      out[tp] = sim ? { r: sim.r - COST / risk, fill: sim.fill, k: sim.k } : null;
    }
    all.push({ i, t: x.t, d, cls, sc, risk, out });
  }
  console.log(`\nОрдер-блоки · PAXG ${TF} · с ${new Date(START).toISOString().slice(0, 10)} · по тренду 4H · стоп ≤ ${MAXSL}$ · спред ${COST}$\n`);
  const cnt = c => all.filter(x => x.cls === c).length;
  console.log(`Найдено блоков по тренду: ${all.length} (сильных ${cnt('strong')}, обычных ${cnt('normal')}, слабых ${cnt('weak')})\n`);
  console.log('Сетка «класс × тейк» (каждый блок независимо, только исполненные заявки):');
  for (const c of ['strong', 'normal', 'weak']) for (const tp of [1.5, 2, 3]) {
    const l = all.filter(x => x.cls === c && x.out[tp]).map(x => ({ ...x.out[tp], t: x.t }));
    console.log(' ', c.padEnd(7), 'тейк ' + tp + 'R', stats(l));
  }
  console.log('  проверка устойчивости «слабый + 3R» (одна из 9 ячеек, найдена после просмотра):');
  for (const [nm, f] of [['2023–2024', t => t < Date.parse('2025-01-01')], ['2025–2026', t => t >= Date.parse('2025-01-01')]]) console.log('   ', nm, stats(all.filter(x => x.cls === 'weak' && x.out[3] && f(x.t)).map(x => x.out[3])));
  // предрегистрированная схема: тейк и риск по классу; блоки независимы (все), и «по одному» (как у бота)
  const sched = all.map(x => { const o = x.out[TPS[x.cls]]; return o ? { t: x.t, r: o.r, w: o.r * MULT[x.cls], fill: o.fill, k: o.k, cls: x.cls } : null; }).filter(Boolean).sort((p, q) => p.fill - q.fill);
  console.log('\nСхема (слабый 1.5R риск 0.5 · обычный 2R риск 1 · сильный 3R риск 1.5):');
  console.log('  все блоки, без учёта риска    ', stats(sched, 'r'));
  console.log('  все блоки, с весом риска      ', stats(sched, 'w'));
  let busy = -1; const one = []; for (const s of sched) { if (s.fill <= busy) continue; one.push(s); busy = s.k; }
  console.log('  по одному, без учёта риска    ', stats(one, 'r'));
  console.log('  по одному, с весом риска      ', stats(one, 'w'));
  for (const [nm, f] of [['2023–2024', t => t < Date.parse('2025-01-01')], ['2025–2026', t => t >= Date.parse('2025-01-01')]]) console.log('  ' + nm + ' (по одному, с весом)', stats(one.filter(s => f(s.t)), 'w'));
  console.log('\nДля сравнения наш бот (15m): 316 сделок · 46% · +77R · среднее 0.24R · просадка 11R (без спреда)');
})().catch(e => { console.error('Ошибка:', e.message); process.exit(1); });
