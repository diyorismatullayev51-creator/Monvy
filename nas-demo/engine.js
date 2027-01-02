'use strict';
// Правила опыта NAS100. Один и тот же код решает и в бэктесте, и в бумажном режиме.
const ICT = require('../site/ict.js');

const closedBy = (list, tf, at) => { let lo = 0, hi = list.length; while (lo < hi) { const m = lo + hi >> 1; if (list[m].t + tf <= at) lo = m + 1; else hi = m; } return lo; };

// Решение на закрытии последней свечи M15. bars, htf, daily могут быть длиннее: берём только закрытое к моменту at.
// analyze: облако подставляет облегчённый расчёт с тем же ответом (cloud/src/light.js)
function decide(bars, htf, daily, at, C, analyze = ICT.analyze) {
  const n = closedBy(bars, C.tf, at), b = bars.slice(Math.max(0, n - C.bars), n);
  const hn = closedBy(htf, C.htf, at), h = htf.slice(Math.max(0, hn - C.htfBars), hn);
  if (b.length < 50 || h.length < C.minHtf) return { why: 'мало истории' };
  const today = Math.floor(b.at(-1).t / C.day) * C.day, cur = b.filter(x => x.t >= today);
  const dn = closedBy(daily, C.day, today), d = daily.slice(Math.max(0, dn - C.dayBars), dn);
  // Текущий день собираем из уже закрытых M15: PDH/PDL тогда берутся с вчерашнего закрытого дня
  d.push({ t: today, open: cur[0].open, high: Math.max(...cur.map(x => x.high)), low: Math.min(...cur.map(x => x.low)), close: cur.at(-1).close });
  const r = analyze(b, h, d, { htfName: 'H4', now: new Date(at), maxStop: C.maxStopAtr ? C.maxStopAtr * ICT.atr(b).at(-1) : 0 });
  if (!r || !r.trade) return { why: r ? r.head : 'мало истории' };
  const t = r.trade;
  return { signal: { id: `${t.dir > 0 ? 'B' : 'S'}${b[t.i].t}`, at, dir: t.dir, entry: t.entry, stop: t.stop, target: t.target, rr: t.rr, market: !!t.inZone, atr: r.atr } };
}

// Цена в свечах считается серединой. Покупаем по середине + спред/2, продаём по середине − спред/2.
// Проскальзывание добавляем к входу по рынку и к стопу. Лимит и тейк исполняем ровно по уровню, без улучшения.
function place(s, open, at, C) {
  const p = { ...s, status: s.market ? 'open' : 'pending', risk: Math.abs(s.entry - s.stop) };
  if (!s.market) return p;
  p.fill = open + s.dir * (C.spread / 2 + C.slip); p.openAt = at;
  // Рынок успел уйти за стоп или тейк до входа: сделки нет
  if ((open - s.stop) * s.dir <= C.spread / 2 || (s.target - open) * s.dir <= C.spread / 2) { p.status = 'cancel'; p.why = 'цена ушла до входа'; p.closeAt = at; }
  return p;
}

const R = (p, exit) => (exit - p.fill) * p.dir / p.risk;
const end = (p, res, exit, at) => Object.assign(p, { status: 'closed', res, exit, closeAt: at, r: R(p, exit) });

/* Одна закрытая свеча x длительностью ms. fine(x) отдаёт более мелкие свечи внутри x.
   Если внутри свечи задето больше одного уровня, порядок смотрим по мелким свечам;
   если и там неясно, считаем худший вариант: сначала вход, потом стоп. */
function step(p, x, ms, C, fine) {
  if (p.status !== 'pending' && p.status !== 'open') return p;
  const d = p.dir, half = C.spread / 2, bid = v => v - d * half;              // цена закрытия позиции
  const worst = d > 0 ? x.low : x.high, best = d > 0 ? x.high : x.low;
  if (p.status === 'pending' && x.t - p.at >= C.wait) return Object.assign(p, { status: 'cancel', why: 'ордер ждал 6 часов', closeAt: x.t });
  const hitE = p.status === 'pending' && (p.entry - (worst + d * half)) * d >= 0;
  const hitS = (bid(worst) - p.stop) * d <= 0, hitT = (bid(best) - p.target) * d >= 0;
  const many = p.status === 'pending' ? (hitE && (hitS || hitT)) : hitS && hitT;
  if (many && fine) {
    const f = fine(x);
    if (f && f.length) { for (const y of f) step(p, y, 6e4, C, null); p.fine = true; return p; }
  }
  if (many) p.guess = true;
  const at = x.t + ms;
  if (p.status === 'pending') {
    if (!hitE) return hitT ? Object.assign(p, { status: 'cancel', why: 'цель достигнута без входа', closeAt: at }) : p;
    Object.assign(p, { status: 'open', fill: p.entry, openAt: at });
    if (hitS) return end(p, 'sl', gap(p, x, d, half, C), at);
    return p;                                                                 // тейк в свече входа не засчитываем: порядок неизвестен
  }
  if (hitS) return end(p, 'sl', gap(p, x, d, half, C), at);
  if (hitT) return end(p, 'tp', p.target, at);
  return p;
}
// Стоп исполняется по уровню, а если свеча открылась уже за ним, то по цене открытия. Плюс проскальзывание.
const gap = (p, x, d, half, C) => (d > 0 ? Math.min(p.stop, x.open - half) : Math.max(p.stop, x.open + half)) - d * C.slip;

function stats(list) {
  const c = list.filter(x => x.status === 'closed'), w = c.filter(x => x.r > 0), l = c.filter(x => x.r <= 0);
  const sum = a => a.reduce((s, x) => s + x.r, 0), f = (v, k = 2) => +v.toFixed(k);
  let eq = 0, top = 0, dd = 0; c.forEach(x => { eq += x.r; top = Math.max(top, eq); dd = Math.max(dd, top - eq); });
  return { n: c.length, win: w.length, winPct: c.length ? f(100 * w.length / c.length, 1) : null, avgR: c.length ? f(sum(c) / c.length, 3) : null,
    totalR: f(sum(c)), maxDD: f(dd), pf: l.length && sum(l) ? f(sum(w) / -sum(l)) : null };
}
module.exports = { decide, place, step, stats, closedBy };
