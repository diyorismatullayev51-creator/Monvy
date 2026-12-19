#!/usr/bin/env node
// Бэктест ICT-бота на истории Binance PAXG (золото). Те же правила, что у агента (agent/signal.js):
//   рабочий ТФ 15m (или 5m), старший ТФ 4H, стоп за sweep не шире 15 $, тейк — ликвидность >= 1R.
// Идём по закрытым свечам; сигнал считаем по данным до этой свечи (без заглядывания вперёд).
// Исход считаем по свечам того же ТФ: если стоп и тейк в одной свече — SL (честнее).
//
// Запуск: node agent/backtest.js [15m|5m] [YYYY-MM-DD старт] [--json out.json]
'use strict';
const fs = require('fs');
const path = require('path');
const ICT = require(path.join(__dirname, '..', 'site', 'ict.js'));
const { candles } = require('./feed.js');

const TF = process.argv[2] && /^\d+m$/.test(process.argv[2]) ? process.argv[2] : '15m';
const START = Date.parse((process.argv[3] && /^\d{4}-/.test(process.argv[3]) ? process.argv[3] : '2023-01-01') + 'T00:00:00Z');
const NOTREND = process.argv.includes('--notrend');
const argv = n => { const i = process.argv.indexOf(n); return i > 0 ? +process.argv[i + 1] : 0; };
ICT.P.tgSkip = argv('--skip'); ICT.P.fixRR = argv('--fixrr');       // дальняя цель: --skip N (N-я ликвидность по счёту) или --fixrr R
const OUT = process.argv.includes('--json') ? process.argv[process.argv.indexOf('--json') + 1] : null;
const MS = { '5m': 3e5, '15m': 9e5 }[TF];
const MAXSL = 15, WAIT = 6 * 36e5, BE_MOVE = 2.5;           // BE: прибыль > 2.5 $ по цене (лот 0.02 ≈ 5 $) → стоп на вход
const HTF = 144e5, DAY = 864e5, WIN = 1000;

// Исход одной сделки по свечам после сигнала. be — включить правило безубытка.
function judge(t, at, bars, from, be) {
  const d = t.dir; let filled = !!t.inZone, fillAt = filled ? at : null, beOn = false;
  for (let k = from; k < bars.length; k++) {
    const x = bars[k];
    if (!filled) {
      if (x.t - at > WAIT) return { res: 'cancel' };
      if (d > 0 ? x.high >= t.target : x.low <= t.target) return { res: 'cancel' };
      if (d > 0 ? x.low <= t.entry : x.high >= t.entry) { filled = true; fillAt = x.t; } else continue;
    }
    if (beOn && (d > 0 ? x.low <= t.entry : x.high >= t.entry)) return { res: 'be', r: 0, usd: 0, k, fillAt };
    if (!beOn && (d > 0 ? x.low <= t.stop : x.high >= t.stop)) return { res: 'sl', r: -1, usd: -Math.abs(t.entry - t.stop), k, fillAt };
    if (d > 0 ? x.high >= t.target : x.low <= t.target) return { res: 'tp', r: t.rr, usd: Math.abs(t.target - t.entry), k, fillAt };
    if (be && !beOn && (d > 0 ? x.high - t.entry : t.entry - x.low) > BE_MOVE) beOn = true;
  }
  return { res: 'open', k: bars.length - 1 };
}

function stats(list) {
  const c = list.filter(x => x.res !== 'cancel' && x.res !== 'open');
  const n = c.length, w = c.filter(x => x.r > 0), l = c.filter(x => x.r < 0), z = c.filter(x => x.r === 0);
  const sum = c.reduce((a, x) => a + x.r, 0), gw = w.reduce((a, x) => a + x.r, 0), gl = -l.reduce((a, x) => a + x.r, 0);
  let eq = 0, pk = 0, dd = 0;
  for (const x of c) { eq += x.r; pk = Math.max(pk, eq); dd = Math.max(dd, pk - eq); }
  return { n, win: w.length, loss: l.length, be: z.length, winPct: n ? +(100 * w.length / n).toFixed(1) : null,
    totalR: +sum.toFixed(1), avgR: n ? +(sum / n).toFixed(3) : null, pf: gl ? +(gw / gl).toFixed(2) : null,
    maxDD_R: +dd.toFixed(1), usd: +c.reduce((a, x) => a + x.usd, 0).toFixed(0) };
}
const show = (name, s) => console.log(`${name.padEnd(22)} сделок ${String(s.n).padStart(4)} · плюс ${String(s.win).padStart(3)} / минус ${String(s.loss).padStart(3)} / 0: ${String(s.be).padStart(3)} · винрейт ${s.winPct}% · сумма ${s.totalR}R · среднее ${s.avgR}R · PF ${s.pf} · просадка ${s.maxDD_R}R · по цене ${s.usd}$`);

(async () => {
  const lo = START - 60 * DAY;
  const [b, h, dly] = await Promise.all([candles(TF, { from: lo }), candles('4h', { from: lo }), candles('1d', { from: lo })]);
  const bars = b.bars, htfAll = h.bars, dayAll = dly.bars;
  console.error(`Свечи ${TF}: ${bars.length}, 4h: ${htfAll.length}, 1d: ${dayAll.length}; ${new Date(bars[0].t).toISOString().slice(0, 10)} — ${new Date(bars[bars.length - 1].t).toISOString().slice(0, 10)}`);
  const first = bars.findIndex(x => x.t >= START);
  const sigs = []; let busy = -1, hp = 0, dp = 0;
  for (let i = Math.max(first, 60); i < bars.length - 1; i++) {
    if (i <= busy) continue;                                  // пока идёт прошлая сделка, новые — повторы
    const close = bars[i].t + MS;                             // время закрытия свечи
    while (hp < htfAll.length && htfAll[hp].t + HTF <= close) hp++;
    while (dp < dayAll.length && dayAll[dp].t + DAY <= close) dp++;
    const r = ICT.analyze(bars.slice(Math.max(0, i - WIN + 1), i + 1), htfAll.slice(Math.max(0, hp - 500), hp), dayAll.slice(Math.max(0, dp - 60), dp), { htfName: '4H', fixed: null, maxStop: MAXSL, now: close, noTrend: NOTREND });
    if (!r || !r.trade) continue;
    const t = r.trade, at = close;
    const a = judge(t, at, bars, i + 1, false), bb = judge(t, at, bars, i + 1, true);
    if (a.res === 'cancel') { busy = i + Math.round(WAIT / MS); continue; }
    busy = Math.max(a.k, bb.k);
    sigs.push({ at: new Date(at).toISOString(), side: t.dir > 0 ? 'BUY' : 'SELL', entry: +t.entry.toFixed(2), stop: +t.stop.toFixed(2), target: +t.target.toFixed(2), rr: +t.rr.toFixed(2),
      risk: +Math.abs(t.entry - t.stop).toFixed(2), kz: r.killzone || '', withTrend: r.bias.dir === t.dir, plain: a, be: bb });
  }
  const plain = sigs.map(s => ({ ...s.plain, at: s.at })), be = sigs.map(s => ({ ...s.be, at: s.at }));
  console.log(`\nБэктест ICT-бота · PAXG ${TF} · с ${new Date(START).toISOString().slice(0, 10)} · стоп ≤ ${MAXSL}$ · тейк ≥ 1R\n`);
  show('Все, без безубытка', stats(plain));
  show('Все, с безубытком', stats(be));
  console.log('\nПо годам (без безубытка):');
  for (const y of [...new Set(sigs.map(s => s.at.slice(0, 4)))]) show(' ' + y, stats(plain.filter(x => x.at.startsWith(y))));
  if (NOTREND) { console.log('\nПо тренду 4H:'); for (const [nm, f] of [['по тренду', x => x], ['ПРОТИВ тренда', x => x]]) show(' ' + nm, stats(plain.filter((x, j) => (nm === 'по тренду') === sigs[j].withTrend))); }
  console.log('\nПо сторонам:'); for (const s of ['BUY', 'SELL']) show(' ' + s, stats(plain.filter((x, k) => sigs[k].side === s)));
  console.log('\nПо killzone:');
  for (const k of ['', ...new Set(sigs.map(s => s.kz).filter(Boolean))]) { const l = plain.filter((x, j) => sigs[j].kz === k); if (l.length) show(' ' + (k || 'вне killzone'), stats(l)); }
  console.log('\nПо R:R сигнала:');
  for (const [nm, f] of [['R:R < 1.5', s => s.rr < 1.5], ['R:R 1.5–2.5', s => s.rr >= 1.5 && s.rr < 2.5], ['R:R >= 2.5', s => s.rr >= 2.5]]) show(' ' + nm, stats(plain.filter((x, j) => f(sigs[j]))));
  if (OUT) fs.writeFileSync(OUT, JSON.stringify({ tf: TF, start: START, maxsl: MAXSL, signals: sigs }, null, 1));
})().catch(e => { console.error('Ошибка:', e.message); process.exit(1); });
