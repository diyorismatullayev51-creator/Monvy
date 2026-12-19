#!/usr/bin/env node
// Бэктест стратегий Артёма Звездина (видео «112 стратегий — 3 рабочих») на золоте (Binance PAXG).
// Пороги заданы заранее и НЕ подбирались под результат (правила в видео без цифр, цифры — наши).
//   S1: отскок от хая/лоя вчерашнего дня: касание уровня + рост объёма + сжатие свечей + импульс назад. Стоп за моделью, тейк 1.5R.
//   S2: захват ликвидности: прокол уровня на повышенном объёме и возврат за уровень. Стоп за проколом, тейк 2R.
// Уровни: хай/лой вчерашнего дня (UTC); для S2 ещё свежие свинги (фрактал 3) за последние 24 часа.
// Исход: по свечам после входа; стоп и тейк в одной свече — стоп. Без заглядывания вперёд. Стоп не шире 15 $ (как у бота).
// Запуск: node agent/zvezdin.js [15m|5m] [YYYY-MM-DD]
'use strict';
const { candles } = require('./feed.js');
const TF = /^\d+m$/.test(process.argv[2] || '') ? process.argv[2] : '15m';
const START = Date.parse((/^\d{4}-/.test(process.argv[3] || '') ? process.argv[3] : '2023-01-01') + 'T00:00:00Z');
const MS = { '5m': 3e5, '15m': 9e5 }[TF], DAY = 864e5, MAXSL = 15;
const BARS_DAY = DAY / MS;

function atrArr(b, n = 14) { const a = new Array(b.length).fill(null); let s = 0; for (let i = 1; i < b.length; i++) { const tr = Math.max(b[i].high - b[i].low, Math.abs(b[i].high - b[i - 1].close), Math.abs(b[i].low - b[i - 1].close)); if (i <= n) { s += tr; if (i === n) a[i] = s / n; } else a[i] = (a[i - 1] * (n - 1) + tr) / n; } return a; }

function judge(d, entry, stop, target, bars, from) {
  for (let k = from; k < bars.length; k++) {
    const x = bars[k], hitSL = d > 0 ? x.low <= stop : x.high >= stop, hitTP = d > 0 ? x.high >= target : x.low <= target;
    if (hitSL) return { r: -1, k };
    if (hitTP) return { r: Math.abs(target - entry) / Math.abs(entry - stop), k };
  }
  return null;
}
function stats(list) {
  const n = list.length, w = list.filter(x => x.r > 0).length, sum = list.reduce((a, x) => a + x.r, 0);
  const gw = list.filter(x => x.r > 0).reduce((a, x) => a + x.r, 0), gl = -list.filter(x => x.r < 0).reduce((a, x) => a + x.r, 0);
  let eq = 0, pk = 0, dd = 0; for (const x of list) { eq += x.r; pk = Math.max(pk, eq); dd = Math.max(dd, pk - eq); }
  return `${String(n).padStart(4)} сделок · побед ${n ? (100 * w / n).toFixed(0) : '—'}% · ${sum.toFixed(1)}R · среднее ${n ? (sum / n).toFixed(2) : '—'}R · PF ${gl ? (gw / gl).toFixed(2) : '—'} · просадка ${dd.toFixed(1)}R`;
}

(async () => {
  const lo = START - 10 * DAY;
  const bars = (await candles(TF, { from: lo }, 'binance')).bars, daily = (await candles('1d', { from: lo }, 'binance')).bars;
  const A = atrArr(bars), dIdx = new Map(daily.map(d => [d.t, d]));
  const first = bars.findIndex(x => x.t >= START);
  const res = { S1: [], S2: [], S2novol: [], S1novol: [], S3a: [], S3b: [], S3nv: [] };
  const busy = { S1: -1, S2: -1, S2novol: -1, S1novol: -1, S3a: -1, S3b: -1, S3nv: -1 };
  const avgVol = (i, n) => { let s = 0; for (let k = i - n; k < i; k++) s += bars[k].vol; return s / n; };

  for (let i = Math.max(first, 60); i < bars.length - 1; i++) {
    const a = A[i]; if (!a) continue;
    const x = bars[i], dayT = Math.floor(x.t / DAY) * DAY, pd = dIdx.get(dayT - DAY);
    if (!pd) continue;
    const levels = [{ p: pd.high, s: 1 }, { p: pd.low, s: -1 }];            // s=1: уровень сверху (сопротивление)
    // свежие свинги (фрактал 3) за последние 24 часа, ещё не перебитые до текущей свечи
    const from = Math.max(3, i - BARS_DAY);
    for (let j = from; j < i - 3; j++) {
      const hi = bars[j].high > Math.max(...[1, 2, 3].map(q => bars[j - q].high)) && bars[j].high > Math.max(...[1, 2, 3].map(q => bars[j + q].high));
      const lw = bars[j].low < Math.min(...[1, 2, 3].map(q => bars[j - q].low)) && bars[j].low < Math.min(...[1, 2, 3].map(q => bars[j + q].low));
      if (hi && !bars.slice(j + 4, i).some(y => y.high > bars[j].high)) levels.push({ p: bars[j].high, s: 1, sw: true });
      if (lw && !bars.slice(j + 4, i).some(y => y.low < bars[j].low)) levels.push({ p: bars[j].low, s: -1, sw: true });
    }
    const volUp = avgVol(i, 20) > 0 && bars[i].vol >= 1.5 * avgVol(i, 20);
    const vol3 = (bars[i].vol + bars[i - 1].vol + bars[i - 2].vol) / 3 >= 1.3 * avgVol(i - 3, 20);

    // S3 (видео «Smart Money»): уровень снят (прокол на объёме) → сжатие (3 узкие свечи) → импульс назад больше сжатия; вход на закрытии импульса,
    // стоп за импульсной свечой, тейк 1.5R (S3a) / 2R (S3b); S3nv — то же без условия объёма (тейк 2R)
    for (const [kind, rr, needVol] of [['S3a', 1.5, true], ['S3b', 2, true], ['S3nv', 2, false]]) {
      if (i <= busy[kind]) continue;
      let done = false;
      for (const L of levels) {
        if (done) break;
        for (let j = i - 8; j <= i - 4 && !done; j++) {
          const y = bars[j], aj = A[j]; if (!aj) continue;
          const pierced = L.s > 0 ? y.high > L.p + 0.05 * aj : y.low < L.p - 0.05 * aj;
          if (!pierced) continue;
          if (bars.slice(j - 10, j).some(q => L.s > 0 ? q.high > L.p : q.low < L.p)) continue;      // уровень уже был тронут раньше — не свежий
          if (needVol && !(y.vol >= 1.5 * avgVol(j, 20))) continue;
          const sq = bars.slice(i - 3, i), sqAvg = sq.reduce((t, q) => t + (q.high - q.low), 0) / 3;
          const sqHi = Math.max(...sq.map(q => q.high)), sqLo = Math.min(...sq.map(q => q.low));
          const d = -L.s, rng = x.high - x.low;
          const imp = L.s > 0 ? x.close < x.open && x.close < sqLo : x.close > x.open && x.close > sqHi;
          if (!(sqAvg < 0.7 * a && imp && rng > 1.5 * sqAvg)) continue;
          if (L.s > 0 ? x.close > L.p : x.close < L.p) continue;                                 // цена должна вернуться за уровень
          const entry = x.close, stop = (L.s > 0 ? x.high : x.low) + L.s * 0.1 * a, risk = Math.abs(stop - entry);
          if (risk <= 0.05 * a || risk > MAXSL) continue;
          const r = judge(d, entry, stop, entry + d * rr * risk, bars, i + 1);
          if (r) { res[kind].push({ at: x.t, r: r.r, d, risk }); busy[kind] = r.k; done = true; }
        }
      }
    }
    // S2: прокол уровня и возврат (свеча i проколола и закрылась за уровнем), объём свечи ≥ 1.5 от среднего
    for (const kind of ['S2', 'S2novol']) {
      if (i <= busy[kind]) continue;
      if (kind === 'S2' && !volUp) continue;
      for (const L of levels) {
        const d = -L.s, pierced = L.s > 0 ? x.high > L.p + 0.05 * a && x.close < L.p : x.low < L.p - 0.05 * a && x.close > L.p;
        if (!pierced) continue;
        const entry = x.close, ext = L.s > 0 ? x.high : x.low, stop = ext + L.s * 0.1 * a;
        const risk = Math.abs(stop - entry); if (risk <= 0.05 * a || risk > MAXSL) continue;
        const r = judge(d, entry, stop, entry + d * 2 * risk, bars, i + 1);
        if (r) { res[kind].push({ at: x.t, r: r.r, d, risk }); busy[kind] = r.k; break; }
      }
    }
    // S1: только хай/лой вчерашнего дня: касание (в пределах 0.25 ATR), объём растёт, 4 свечи сжатия, потом импульсная свеча назад
    for (const kind of ['S1', 'S1novol']) {
      if (i <= busy[kind]) continue;
      if (kind === 'S1' && !vol3) continue;
      for (const L of levels.slice(0, 2)) {
        const near = L.s > 0 ? bars.slice(i - 5, i + 1).some(y => y.high >= L.p - 0.25 * a) : bars.slice(i - 5, i + 1).some(y => y.low <= L.p + 0.25 * a);
        if (!near) continue;
        const sq = bars.slice(i - 4, i).reduce((s, y) => s + (y.high - y.low), 0) / 4 < 0.7 * a;       // последние 4 свечи до импульса — узкие
        const body = Math.abs(x.close - x.open), imp = body >= 0.8 * a && (L.s > 0 ? x.close < x.open : x.close > x.open);
        if (!sq || !imp) continue;
        const d = -L.s, entry = x.close, ext = L.s > 0 ? Math.max(...bars.slice(i - 4, i + 1).map(y => y.high)) : Math.min(...bars.slice(i - 4, i + 1).map(y => y.low));
        const stop = ext + L.s * 0.1 * a, risk = Math.abs(stop - entry); if (risk <= 0.05 * a || risk > MAXSL) continue;
        const r = judge(d, entry, stop, entry + d * 1.5 * risk, bars, i + 1);
        if (r) { res[kind].push({ at: x.t, r: r.r, d, risk }); busy[kind] = r.k; break; }
      }
    }
  }
  console.log(`\nСтратегии Звездина · PAXG ${TF} · с ${new Date(START).toISOString().slice(0, 10)} · стоп ≤ ${MAXSL}$ · без фильтра тренда\n`);
  const names = { S1: 'S1 отскок от PDH/PDL (с объёмом)', S1novol: 'S1 без условия объёма', S2: 'S2 захват ликвидности (с объёмом)', S2novol: 'S2 без условия объёма', S3a: 'S3 Smart Money, тейк 1.5R', S3b: 'S3 Smart Money, тейк 2R', S3nv: 'S3 без объёма, тейк 2R' };
  const COST = 0.25;      // спред+проскальзывание, $ на сделку (золото у брокера ≈ 0.2–0.3 $)
  for (const k of ['S1', 'S1novol', 'S2', 'S2novol', 'S3a', 'S3b', 'S3nv']) {
    console.log(names[k].padEnd(36), stats(res[k]));
    console.log('   со спредом', COST + '$:', stats(res[k].map(t => ({ ...t, r: t.r - COST / t.risk }))), '· средний стоп', (res[k].reduce((a, t) => a + t.risk, 0) / Math.max(1, res[k].length)).toFixed(2) + '$');
    for (const y of [...new Set(res[k].map(t => new Date(t.at).getUTCFullYear()))]) console.log('   ' + y, stats(res[k].filter(t => new Date(t.at).getUTCFullYear() === y)));
    for (const [nm, dd] of [['BUY', 1], ['SELL', -1]]) console.log('   ' + nm, stats(res[k].filter(t => t.d === dd)));
  }
})().catch(e => { console.error('Ошибка:', e.message); process.exit(1); });
