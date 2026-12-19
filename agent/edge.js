#!/usr/bin/env node
// Поиск закономерностей (edge) на золоте (Binance PAXG) и, для проверки на устойчивость, на BTC.
// Часовые свечи. Выборка делится: ОБУЧЕНИЕ 2023-01…2024-12, ТЕСТ 2025-01…сегодня. Правила заданы заранее, не подгонялись.
// Вход на закрытии сигнальной свечи, стоп 1 ATR, тейк 1.5 ATR или 3 ATR, выход по времени через 24 часа.
// Стоп и тейк в одной свече — стоп. Спред+проскальзывание: 0.25 $ на золоте (на BTC 5 $), вычитается из каждой сделки.
// Критерий «живая идея»: плюс после спреда и в обучении, и в тесте, сделок в тесте ≥ 60. Всего проверено 12 идей × 2 выхода — это
// много проверок, часть «побед» будет случайной, поэтому главное — устойчивость на обеих половинах и на обоих рынках.
// Запуск: NODE_USE_ENV_PROXY=1 node agent/edge.js
'use strict';
const { candles } = require('./feed.js');
const SPLIT = Date.parse('2025-01-01T00:00:00Z'), START = Date.parse('2023-01-01T00:00:00Z'), H = 36e5, DAY = 864e5, HOLD = 24;

const ema = (v, n) => { const k = 2 / (n + 1), o = []; let e = v[0]; for (let i = 0; i < v.length; i++) { e = i ? v[i] * k + e * (1 - k) : v[0]; o.push(e); } return o; };
function atrA(b, n = 14) { const a = new Array(b.length).fill(null); let s = 0; for (let i = 1; i < b.length; i++) { const tr = Math.max(b[i].high - b[i].low, Math.abs(b[i].high - b[i - 1].close), Math.abs(b[i].low - b[i - 1].close)); if (i <= n) { s += tr; if (i === n) a[i] = s / n; } else a[i] = (a[i - 1] * (n - 1) + tr) / n; } return a; }
function rsiA(c, n = 2) { const o = new Array(c.length).fill(50); let g = 0, l = 0; for (let i = 1; i < c.length; i++) { const d = c[i] - c[i - 1], up = Math.max(d, 0), dn = Math.max(-d, 0); if (i <= n) { g += up / n; l += dn / n; } else { g = (g * (n - 1) + up) / n; l = (l * (n - 1) + dn) / n; } o[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); } return o; }

function run(b, cost) {
  const A = atrA(b), E20 = ema(b.map(x => x.close), 20), E200 = ema(b.map(x => x.close), 200), R2 = rsiA(b.map(x => x.close), 2);
  const vavg = i => { let s = 0; for (let k = i - 20; k < i; k++) s += b[k].vol; return s / 20; };
  const ideas = {};
  const add = (name, i, d) => { (ideas[name] = ideas[name] || []).push({ i, d }); };
  // для «часы суток»: статистика по обучению
  const hourStat = Array.from({ length: 24 }, () => ({ s: 0, s2: 0, n: 0 }));
  for (let i = 30; i < b.length; i++) { if (b[i].t >= SPLIT || !A[i]) continue; const x = (b[i].close - b[i].open) / A[i - 1] ; const h = new Date(b[i].t).getUTCHours(); const o = hourStat[h]; o.s += x; o.s2 += x * x; o.n++; }
  function A_(i) { return A[i]; }
  const hourDir = hourStat.map(o => { const m = o.s / o.n, sd = Math.sqrt(Math.max(1e-12, o.s2 / o.n - m * m)), t = m / (sd / Math.sqrt(o.n)); return Math.abs(t) > 2 ? Math.sign(m) : 0; });
  let lastDay = -1, dayOpen = 0, asiaHi = 0, asiaLo = 0, asiaOk = false, firedA = -1, firedB = -1, firedH = -1;
  for (let i = 210; i < b.length - 1; i++) {
    const x = b[i], a = A[i]; if (!a || x.t < START) continue;
    const t = new Date(x.t), hr = t.getUTCHours(), day = Math.floor(x.t / DAY);
    if (day !== lastDay) { lastDay = day; dayOpen = x.open; asiaHi = -1e9; asiaLo = 1e9; asiaOk = false; }
    if (hr < 8) { asiaHi = Math.max(asiaHi, x.high); asiaLo = Math.min(asiaLo, x.low); }
    // 1. Прорыв азиатского диапазона на открытии Лондона
    if (hr === 8 && asiaHi > -1e8 && firedA !== day) { if (x.close > asiaHi) { add('1 Прорыв азиатского диапазона', i, 1); firedA = day; } else if (x.close < asiaLo) { add('1 Прорыв азиатского диапазона', i, -1); firedA = day; } }
    // 2. Продолжение дня к 12:00 UTC: цена далеко от открытия дня
    if (hr === 12 && firedB !== day && Math.abs(x.close - dayOpen) > 1.2 * a) { add('2 Продолжение дня к 12:00 UTC', i, Math.sign(x.close - dayOpen)); firedB = day; }
    // 3. RSI(2) возврат к среднему по тренду
    if (R2[i] < 5 && x.close > E200[i]) add('3 RSI2 возврат (по тренду)', i, 1); else if (R2[i] > 95 && x.close < E200[i]) add('3 RSI2 возврат (по тренду)', i, -1);
    // 4. Откат к EMA20 по тренду
    if (x.close > E200[i] && x.low <= E20[i] && x.close > E20[i] && x.close > x.open) add('4 Откат к EMA20 по тренду', i, 1); else if (x.close < E200[i] && x.high >= E20[i] && x.close < E20[i] && x.close < x.open) add('4 Откат к EMA20 по тренду', i, -1);
    // 5. Пробой 24-часового экстремума на объёме
    { let hi = -1e9, lo = 1e9; for (let k = i - 24; k < i; k++) { hi = Math.max(hi, b[k].high); lo = Math.min(lo, b[k].low); } if (x.vol >= 1.5 * vavg(i)) { if (x.close > hi) add('5 Пробой 24ч экстремума на объёме', i, 1); else if (x.close < lo) add('5 Пробой 24ч экстремума на объёме', i, -1); } }
    // 6. Кульминация объёма: против большой свечи на объёме ≥3×
    if (x.vol >= 3 * vavg(i) && (x.high - x.low) >= 1.5 * a) add('6 Кульминация объёма (против свечи)', i, x.close > x.open ? -1 : 1);
    // 7. Импульс: свеча ≥2 ATR, закрытие у края — продолжение
    if ((x.high - x.low) >= 2 * a) { const p = (x.close - x.low) / (x.high - x.low); if (p > 0.8) add('7 Импульсная свеча (продолжение)', i, 1); else if (p < 0.2) add('7 Импульсная свеча (продолжение)', i, -1); }
    // 8. Сжатие волатильности и прорыв 12-часового диапазона
    { let lowest = 1e9, n = 0; for (let k = i - 120; k < i; k++) { if (A[k] && A[k] < lowest) lowest = A[k]; n++; } let rank = 0; for (let k = i - 120; k < i; k++) if (A[k] && A[k] <= A[i - 1]) rank++;
      if (rank / 120 < 0.2) { let hi = -1e9, lo = 1e9; for (let k = i - 12; k < i; k++) { hi = Math.max(hi, b[k].high); lo = Math.min(lo, b[k].low); } if (x.close > hi) add('8 Сжатие и прорыв', i, 1); else if (x.close < lo) add('8 Сжатие и прорыв', i, -1); } }
    // 9. Сбор ликвидности вчерашнего дня (хай/лой) и возврат
    { const ds = Math.floor(x.t / DAY) * DAY; let pdH = -1e9, pdL = 1e9; for (let k = i - 48; k < i; k++) if (b[k].t >= ds - DAY && b[k].t < ds) { pdH = Math.max(pdH, b[k].high); pdL = Math.min(pdL, b[k].low); }
      if (pdH > -1e8) { if (x.high > pdH && x.close < pdH) add('9 Сбор вчерашнего хая/лоя и возврат', i, -1); else if (x.low < pdL && x.close > pdL) add('9 Сбор вчерашнего хая/лоя и возврат', i, 1); } }
    // 10. Часы суток (направление выбрано по ОБУЧЕНИЮ, t > 2)
    if (hourDir[hr] !== 0) add('10 Часы суток (по обучению)', i, hourDir[hr]);
    // 11. Конец тренда: 4 свечи подряд в одну сторону — против
    if (b[i].close > b[i].open && b[i - 1].close > b[i - 1].open && b[i - 2].close > b[i - 2].open && b[i - 3].close > b[i - 3].open) add('11 Четыре свечи подряд (против)', i, -1);
    else if (b[i].close < b[i].open && b[i - 1].close < b[i - 1].open && b[i - 2].close < b[i - 2].open && b[i - 3].close < b[i - 3].open) add('11 Четыре свечи подряд (против)', i, 1);
    // 12. Закрытие выше/ниже EMA200 с объёмом — тренд
    if (b[i - 1].close < E200[i - 1] && x.close > E200[i] && x.vol >= 1.5 * vavg(i)) add('12 Пересечение EMA200 на объёме', i, 1); else if (b[i - 1].close > E200[i - 1] && x.close < E200[i] && x.vol >= 1.5 * vavg(i)) add('12 Пересечение EMA200 на объёме', i, -1);
  }
  const out = {};
  for (const [name, sigs] of Object.entries(ideas)) for (const tp of [1.5, 3]) {
    let busy = -1; const tr = [];
    for (const s of sigs) {
      if (s.i <= busy) continue;
      const a = A[s.i], entry = b[s.i].close, d = s.d, stop = entry - d * a, tgt = entry + d * tp * a; let r = null, k;
      for (k = s.i + 1; k < Math.min(b.length, s.i + 1 + HOLD); k++) {
        const y = b[k];
        if (d > 0 ? y.low <= stop : y.high >= stop) { r = -1; break; }
        if (d > 0 ? y.high >= tgt : y.low <= tgt) { r = tp; break; }
      }
      if (r === null) { k = Math.min(b.length - 1, s.i + HOLD); r = (b[k].close - entry) * d / a; }
      tr.push({ t: b[s.i].t, r: r - cost / a }); busy = k;
    }
    out[name + ' · тейк ' + tp + ' ATR'] = tr;
  }
  return out;
}
const st = l => { const n = l.length; if (!n) return { n: 0, txt: '—' }; const w = l.filter(x => x.r > 0).length, s = l.reduce((a, x) => a + x.r, 0), gw = l.filter(x => x.r > 0).reduce((a, x) => a + x.r, 0), gl = -l.filter(x => x.r < 0).reduce((a, x) => a + x.r, 0); return { n, avg: s / n, sum: s, txt: `${String(n).padStart(4)} · ${(100 * w / n).toFixed(0).padStart(2)}% · ${s.toFixed(1).padStart(6)}R · ср ${(s / n).toFixed(2).padStart(5)}R · PF ${gl ? (gw / gl).toFixed(2) : '—'}` }; };
const A = []; // заполняется в run через замыкание (см. ниже)

(async () => {
  const mk = async (src, cost, label) => {
    const bars = (await candles('1h', { from: START - 20 * DAY }, src)).bars;
    A.length = 0; atrA(bars).forEach((v, i) => A[i] = v);
    const res = run(bars, cost); return { label, res };
  };
  const gold = await mk('binance', 0.25, 'ЗОЛОТО (PAXG), спред 0.25 $');
  const btc = await mk('binance:BTCUSDT', 5, 'BTC, спред 5 $');
  console.log('\nОбучение 2023–2024 | Тест 2025–2026. Столбцы: сделок · побед · итог · среднее на сделку · PF (все с учётом спреда)\n');
  const alive = [];
  for (const name of Object.keys(gold.res)) {
    const g = gold.res[name], b = btc.res[name] || [];
    const gt = st(g.filter(x => x.t < SPLIT)), gs = st(g.filter(x => x.t >= SPLIT)), bt = st(b.filter(x => x.t < SPLIT)), bs = st(b.filter(x => x.t >= SPLIT));
    const ok = gt.avg > 0 && gs.avg > 0 && gs.n >= 60;
    const okb = bt.avg > 0 && bs.avg > 0;
    console.log(name.padEnd(48), (ok ? '★ ' : '  ') + (ok && okb ? '(и BTC) ' : ''));
    console.log('   золото обучение:', gt.txt); console.log('   золото ТЕСТ    :', gs.txt);
    console.log('   BTC    обучение:', bt.txt); console.log('   BTC    ТЕСТ    :', bs.txt);
    if (ok) alive.push(name + (okb ? '  [и на BTC]' : '  [только золото]'));
  }
  console.log('\nИдеи, прошедшие критерий на золоте (плюс в обучении и в тесте, сделок в тесте ≥ 60):');
  console.log(alive.length ? alive.map(x => ' • ' + x).join('\n') : ' нет');
})().catch(e => { console.error('Ошибка:', e.message); process.exit(1); });
