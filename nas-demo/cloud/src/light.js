'use strict';
/* Тот же ответ, что у ICT.analyze без объёма, но в пределах 10 мс CPU бесплатного Worker.
   Правила не свои: окна, пороги и порядок взяты из site/ict.js. Там каждая зона и каждый уровень заново
   проходят всю историю; здесь лишние отсекаются заранее по накопленным минимумам и максимумам.
   Считается только сторона тренда H4: против него опыт не входит. Совпадение с исходником проверяет тест. */
const ICT = require('../../../site/ict.js'), P = ICT.P;
const week = t => Math.floor((t / 864e5 + 3) / 7);

// ext[k]: худшая для уровня цена на свечах k..to
function ahead(b, to, side) {
  const e = new Array(to + 2).fill(-side * Infinity);
  for (let k = to; k >= 0; k--) e[k] = side > 0 ? Math.max(e[k + 1], b[k].high) : Math.min(e[k + 1], b[k].low);
  return e;
}
const hit = (x, p, side) => side > 0 ? x.high > p : x.low < p;
// Первая свеча, где уровень снят, но только если это случилось не раньше from; −1 не снят, −2 снят раньше
function swept(b, p, start, from, side, e) {
  if (start < from && (side > 0 ? e[start] > p : e[start] < p)) return -2;
  for (let j = Math.max(start, from); j < b.length; j++) if (hit(b[j], p, side)) return j;
  return -1;
}
// Максимумы и минимумы прошлого дня и прошлой недели
function dayLevels(b, daily, side) {
  if (!daily || daily.length <= 2) return [];
  const last = b.length - 1, start = daily.at(-1).t, pd = daily.at(-2), cw = week(start), pw = daily.filter(x => week(x.t) === cw - 1);
  const at = f => { const i = b.findIndex(f); return i < 0 ? last : i; }, out = [[side > 0 ? pd.high : pd.low, at(x => x.t >= start)]];
  if (pw.length) out.push([side > 0 ? Math.max(...pw.map(x => x.high)) : Math.min(...pw.map(x => x.low)), at(x => week(x.t) === cw)]);
  return out;
}

/* Заготовка для следующей свечи. Уровни, ATR и структура идут слева направо, поэтому для окна,
   к которому добавится одна свеча, их можно посчитать заранее, в свободную минуту, и потом сделать один шаг. */
const start = () => ({ n: 0, hi: [], lo: [], a: [], s: 0, ev: [], sh: null, sl: null, tr: 0 });
function steps(p, b) {
  for (let j = p.n; j < b.length; j++) {
    const x = b[j], y = b[j - 1], tr = j ? Math.max(x.high - x.low, Math.abs(x.high - y.close), Math.abs(x.low - y.close)) : x.high - x.low, n = P.atrLen;
    if (j < n) { p.s += tr; p.a.push(p.s / (j + 1)); } else p.a.push((p.a[j - 1] * (n - 1) + tr) / n);
    const i = j - 2; if (i >= 2) { const q = b[i].high, w = b[i].low, h1 = b[i - 1], h2 = b[i - 2]; if (q > h1.high && q > h2.high && q >= y.high && q >= x.high) p.hi.push({ i, p: q, conf: j }); if (w < h1.low && w < h2.low && w <= y.low && w <= x.low) p.lo.push({ i, p: w, conf: j }); }
    if (j >= 2) { const o = b[j - 2]; if (y.high > o.high && y.high >= x.high) p.sh = y.high; if (y.low < o.low && y.low <= x.low) p.sl = y.low; }
    if (p.sh !== null && x.close > p.sh) { p.ev.push({ dir: 1, i: j }); p.sh = null; } else if (p.sl !== null && x.close < p.sl) { p.ev.push({ dir: -1, i: j }); p.sl = null; }
  }
  p.n = b.length; return p;
}
// b: окно без самой старой свечи. first и last проверяют, что заготовка именно для этого окна
const prepare = b => ({ ...steps(start(), b), first: b[0].t, last: b.at(-1).t });
const ready = (p, b) => p && p.n === b.length - 1 && p.first === b[0].t && p.last === b.at(-2).t ? p : start();

// dir: готовое направление H4, prep: заготовка. Без них всё считается на месте
function analyze(b, htf, daily, dir, prep) {
  if (!b || b.length < 50) return null;
  const d = typeof dir === 'number' ? dir : ICT.bias(htf).dir, last = b.length - 1, px = b[last].close;
  if (!d) return { head: 'trend', trade: null };
  const none = { head: 'setup', trade: null }, sw = steps(ready(prep, b), b), a = sw.a;

  // 1. Последнее снятие ликвидности против тренда за lookback свечей
  const from = Math.max(0, b.length - P.lookback), s = -d, e = ahead(b, from - 1, s); let si = -1;
  const see = (p, start) => { const j = swept(b, p, start, from, s, e); if (j > si && (s > 0 ? b[j].close < p : b[j].close > p)) si = j; };
  (s > 0 ? sw.hi : sw.lo).forEach(x => see(x.p, x.conf + 1)); dayLevels(b, daily, s).forEach(([p, i]) => see(p, i));
  if (si < 0) return none;

  // 2. Слом структуры
  const mss = sw.ev.find(x => x.dir === d && x.i >= si && x.i - si <= P.mssWithin);
  if (!mss) return none;

  // 3. Самая новая рабочая зона: FVG после снятия или IFVG, перевёрнутая после снятия
  const before = new Array(si + 2).fill(d * Infinity);                       // лучшее для d закрытие до снятия; зона не должна перевернуться раньше
  for (let k = si - 1; k >= 0; k--) before[k] = d > 0 ? Math.max(before[k + 1] === Infinity ? -Infinity : before[k + 1], b[k].close) : Math.min(before[k + 1] === -Infinity ? Infinity : before[k + 1], b[k].close);
  let zone = null;
  for (let i = last; i >= 2 && !zone; i--) {
    const x = b[i - 2], z = b[i], min = P.fvgMin * a[i];
    const g = z.low > x.high && z.low - x.high >= min ? { dir: 1, lo: x.high, hi: z.low } : z.high < x.low && x.low - z.high >= min ? { dir: -1, lo: z.high, hi: x.low } : null;
    if (!g) continue;
    if (g.dir === d) {                                                       // своя FVG: родилась после снятия и не пробита за середину
      if (i < si) continue;
      const ce = (g.lo + g.hi) / 2; let ok = true;
      for (let j = i + 1; j <= last && ok; j++) if (d > 0 ? b[j].close < ce : b[j].close > ce) ok = false;
      if (ok) zone = { ...g, since: i };
    } else {                                                                 // чужая FVG: пробита телом насквозь после снятия
      if (i + 1 < si && (d > 0 ? before[i + 1] > g.hi : before[i + 1] < g.lo)) continue;
      let inv = -1, end = false;
      for (let j = Math.max(i + 1, si); j <= last && !end; j++) { if (d > 0 ? b[j].close > g.hi : b[j].close < g.lo) { if (inv < 0) inv = j; else end = true; } }   // второе такое закрытие снимает зону, как в ict.js
      if (inv >= 0 && !end) zone = { ...g, since: inv };
    }
  }
  if (!zone) return none;

  // 4. Вход, стоп и цель
  const since = zone.since; let ext = d > 0 ? b[si].low : b[si].high;
  for (let j = si; j <= Math.max(mss.i, since); j++) ext = d > 0 ? Math.min(ext, b[j].low) : Math.max(ext, b[j].high);
  const inZone = px <= zone.hi && px >= zone.lo, entry = inZone ? px : d > 0 ? zone.hi : zone.lo;
  const stop = ext - d * P.stopPad * a[last], risk = (entry - stop) * d;
  if (risk <= 0) return none;
  const e2 = ahead(b, since, d), lv = [];
  (d > 0 ? sw.hi : sw.lo).forEach(x => { const j = swept(b, x.p, x.conf + 1, since + 1, d, e2); if (j !== -2) lv.push({ p: x.p, free: j < 0 }); });
  const free = lv.filter(x => x.free);                                       // равные вершины и донья: остаётся одна из пары
  free.forEach((l, k) => { const twin = free.slice(k + 1).find(o => Math.abs(o.p - l.p) <= P.eqTol * a[last]); if (twin) { l.dup = false; twin.dup = true; } });
  dayLevels(b, daily, d).forEach(([p, i]) => { if (swept(b, p, i, since + 1, d, e2) !== -2) lv.push({ p }); });
  let target = entry + d * 2 * risk, near = Infinity;
  for (const l of lv) { const far = (l.p - entry) * d; if (!l.dup && far > 0 && far >= P.minRR * risk && far < near) { near = far; target = l.p; } }
  for (let j = since + 1; j <= last; j++) if (d > 0 ? b[j].low <= stop || b[j].high >= target : b[j].high >= stop || b[j].low <= target) return none;
  return { head: 'signal', atr: a[last], trade: { dir: d, entry, stop, target, rr: Math.abs(target - entry) / risk, i: since, inZone } };
}
module.exports = { analyze, prepare, trend: h => ICT.bias(h).dir };
