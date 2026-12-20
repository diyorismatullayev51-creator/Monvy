#!/usr/bin/env node
// Сравнение всех стратегий Monvy на одной истории (с 2023-01-01) — для страницы «Бэктест».
//   • ICT (15m, PAXG): готовые сделки из site/backtest.json (agent/backtest.js), без безубытка.
//   • CVD-дивергенция (1h, PAXG): правило agent/cvdsig.js, стоп за свингом, тейк 2R.
//   • Monvy агент (4H): правила теханалитика (EMA50/200, RSI, MACD), стоп 1.5×ATR, тейк 2R —
//     золото (PAXG), биткоин (BTCUSDT), Nasdaq (QQQ через Twelve Data, если есть TWELVEDATA_API_KEY).
//     Спор агентов и решение Claude на истории не повторить, поэтому это бэктест ПРАВИЛ, без Claude.
// Везде: одна сделка за раз, вход по закрытию свечи, если стоп и тейк в одной свече — стоп.
// Запуск: node agent/btall.js --out compare.json
'use strict';
const fs = require('fs');
const path = require('path');
const { candles } = require('./feed.js');
const { find: cvdFind } = require('./cvdsig.js');

const START = Date.parse('2023-01-01T00:00:00Z');
const OUT = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : null;
const H = { '1h': 36e5, '4h': 144e5 };

// ── Статистика в R ──
function stats(trades) {
  const c = trades.filter(x => x.r !== undefined);
  const n = c.length, w = c.filter(x => x.r > 0), l = c.filter(x => x.r < 0);
  const sum = c.reduce((a, x) => a + x.r, 0), gw = w.reduce((a, x) => a + x.r, 0), gl = -l.reduce((a, x) => a + x.r, 0);
  let eq = 0, pk = 0, dd = 0; const curve = [];
  for (const x of c) { eq += x.r; pk = Math.max(pk, eq); dd = Math.max(dd, pk - eq); curve.push([x.at.slice(0, 10), +eq.toFixed(2)]); }
  const years = {};
  for (const x of c) { const y = x.at.slice(0, 4); (years[y] = years[y] || []).push(x); }
  const ys = {};
  for (const [y, l2] of Object.entries(years)) {
    const s = l2.reduce((a, x) => a + x.r, 0);
    ys[y] = { n: l2.length, winPct: +(100 * l2.filter(x => x.r > 0).length / l2.length).toFixed(1), totalR: +s.toFixed(1) };
  }
  return {
    n, win: w.length, loss: l.length, winPct: n ? +(100 * w.length / n).toFixed(1) : null,
    totalR: +sum.toFixed(1), avgR: n ? +(sum / n).toFixed(3) : null, pf: gl ? +(gw / gl).toFixed(2) : null,
    maxDD_R: +dd.toFixed(1), from: c[0]?.at.slice(0, 10) || null, to: c[n - 1]?.at.slice(0, 10) || null,
    years: ys, curve: curve.filter((_, i) => i % Math.max(1, Math.ceil(curve.length / 150)) === 0 || i === curve.length - 1),
  };
}

// Исход сделки: идём по свечам после входа. Стоп и тейк в одной свече — стоп.
function outcome(bars, k, side, entry, stop, target) {
  for (let j = k; j < bars.length; j++) {
    const x = bars[j];
    if (side > 0 ? x.low <= stop : x.high >= stop) return { r: -1, end: j };
    if (side > 0 ? x.high >= target : x.low <= target) return { r: Math.abs(target - entry) / Math.abs(entry - stop), end: j };
  }
  return { end: bars.length };                                    // сделка ещё открыта — не считаем
}

// ── ICT: готовые сделки бэктеста ──
function ict() {
  const d = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'site', 'backtest.json'), 'utf8'));
  const ci = n => d.cols.indexOf(n);
  const tr = d.rows.map(r => ({ at: r[ci('at')], r: r[ci('r')] }));
  return { id: 'ict', name: 'Smart Trend (ICT)', market: 'Золото (PAXG)', tf: d.tf, ...stats(tr), note: `стоп ≤ ${d.maxsl} $, тейк — ближайшая ликвидность ≥ 1R; файл от ${d.made}` };
}

// ── CVD-дивергенция 1h ──
function cvd(bars) {
  const sig = cvdFind(bars).sort((a, b) => a.i - b.i);
  const tr = []; let busy = -1;
  for (const s of sig) {
    if (s.i <= busy || bars[s.i].t < START || s.i >= bars.length - 1) continue;
    const target = s.entry + s.side * s.risk * 2;
    const o = outcome(bars, s.i + 1, s.side, s.entry, s.stop, target);
    busy = o.end;
    if (o.r !== undefined) tr.push({ at: new Date(bars[s.i].t + H['1h']).toISOString(), r: o.r });
  }
  return { id: 'cvd', name: 'CVD-дивергенция', market: 'Золото (PAXG)', tf: '1h', ...stats(tr), note: 'стоп за свингом 1.5–18 $, тейк 2R' };
}

// ── Monvy агент: правила теханалитика (как team/indicators.py + тестовый судья) ──
function ewm(v, { span, alpha, adjust = true }) {
  const a = alpha || 2 / (span + 1), out = []; let num = 0, den = 0, prev;
  for (const x of v) {
    if (adjust) { num = x + (1 - a) * num; den = 1 + (1 - a) * den; out.push(num / den); }
    else { prev = prev === undefined ? x : a * x + (1 - a) * prev; out.push(prev); }
  }
  return out;
}
function monvy(bars, name) {
  const c = bars.map(b => b.close);
  const e50 = ewm(c, { span: 50 }), e200 = ewm(c, { span: 200 });
  const e12 = ewm(c, { span: 12 }), e26 = ewm(c, { span: 26 });
  const macd = e12.map((x, i) => x - e26[i]), sig = ewm(macd, { span: 9 });
  const d = c.map((x, i) => i ? x - c[i - 1] : 0);
  const up = ewm(d.map(x => Math.max(x, 0)), { alpha: 1 / 14, adjust: false }), dn = ewm(d.map(x => Math.max(-x, 0)), { alpha: 1 / 14, adjust: false });
  const tr = bars.map((b, i) => i ? Math.max(b.high - b.low, Math.abs(b.high - bars[i - 1].close), Math.abs(b.low - bars[i - 1].close)) : b.high - b.low);
  const atr = ewm(tr, { alpha: 1 / 14, adjust: false });
  const out = []; let busy = -1;
  for (let i = 200; i < bars.length - 1; i++) {
    if (i <= busy || bars[i].t < START) continue;
    const rsi = 100 - 100 / (1 + up[i] / (dn[i] || 1e-12));
    const trend = e50[i] > e200[i] && c[i] > e50[i] ? 1 : e50[i] < e200[i] && c[i] < e50[i] ? -1 : 0;
    const mUp = macd[i] > sig[i];
    let side = 0;
    if (trend > 0 && rsi >= 40 && rsi <= 65 && mUp) side = 1;
    else if (trend < 0 && rsi >= 35 && rsi <= 60 && !mUp) side = -1;
    if (!side) continue;
    const entry = c[i], stop = entry - side * 1.5 * atr[i], target = entry + side * 3 * atr[i];
    const o = outcome(bars, i + 1, side, entry, stop, target);
    busy = o.end;
    if (o.r !== undefined) out.push({ at: new Date(bars[i].t + H['4h']).toISOString(), r: o.r });
  }
  return { id: 'monvy-' + name.id, name: 'Monvy агент (правила)', market: name.market, tf: '4h', ...stats(out),
    note: 'EMA50/200 + RSI + MACD, стоп 1.5×ATR, тейк 2R; без спора агентов и Claude' };
}

async function twelve(symbol) {
  const key = process.env.TWELVEDATA_API_KEY; if (!key) return null;
  const r = await fetch(`https://api.twelvedata.com/time_series?symbol=${symbol}&interval=4h&outputsize=5000&order=ASC&apikey=${key}`);
  const j = await r.json();
  if (!j.values) throw new Error(j.message || 'Twelve Data: нет данных');
  return j.values.map(v => { const t = Date.parse(v.datetime.replace(' ', 'T') + 'Z'); return { t, open: +v.open, high: +v.high, low: +v.low, close: +v.close }; });
}

(async () => {
  const lo = START - 120 * 864e5;                                 // запас истории под EMA200
  const res = [], errors = [];
  const run = async (label, fn) => { try { const r = await fn(); if (r) res.push(r); } catch (e) { errors.push(`${label}: ${e.message}`); console.error(label, e.message); } };

  await run('ICT', async () => ict());
  await run('CVD', async () => { const b = (await candles('1h', { from: lo }, 'binance')).bars; b.pop(); return cvd(b); });
  await run('Monvy золото', async () => { const b = (await candles('4h', { from: lo }, 'binance')).bars; b.pop(); return monvy(b, { id: 'xau', market: 'Золото (PAXG)' }); });
  await run('Monvy биткоин', async () => { const b = (await candles('4h', { from: lo }, 'binance:BTCUSDT')).bars; b.pop(); return monvy(b, { id: 'btc', market: 'Биткоин' }); });
  await run('Monvy Nasdaq', async () => { const b = await twelve('QQQ'); if (!b) { errors.push('Nasdaq: нет ключа TWELVEDATA_API_KEY'); return null; } b.pop(); return monvy(b, { id: 'nas', market: 'Nasdaq (QQQ)' }); });

  // «Самая рабочая»: не меньше 30 сделок, PF > 1; лучшая — по среднему R на сделку
  const ok = res.filter(s => s.n >= 30 && s.pf > 1).sort((a, b) => b.avgR - a.avgR);
  const out = { made: new Date().toISOString(), start: '2023-01-01', best: ok[0]?.id || null, strategies: res, errors };
  for (const s of res) console.log(`${(s.name + ' · ' + s.market).padEnd(40)} ${s.tf.padEnd(4)} сделок ${String(s.n).padStart(4)} · винрейт ${s.winPct}% · ${s.totalR}R · среднее ${s.avgR}R · PF ${s.pf} · просадка ${s.maxDD_R}R`);
  console.log('Лучшая:', out.best, errors.length ? '· ошибки: ' + errors.join('; ') : '');
  if (OUT) fs.writeFileSync(OUT, JSON.stringify(out));
})().catch(e => { console.error('Ошибка:', e.message); process.exit(1); });
