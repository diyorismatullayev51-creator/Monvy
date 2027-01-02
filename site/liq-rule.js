/* ICT Liquidity 15m по золоту XAUUSD (Deriv frxXAUUSD). Одни и те же правила для бота (agent/liqsig.js) и сайта (why.js).
   • Уровень: максимум или минимум 4h, выше (ниже) трёх соседних свечей с каждой стороны, не старше 200 свечей и ещё не тронутый ценой.
   • Тренд 4h: куда цена последний раз закрылась за подтверждённый экстремум. BUY только вверх, SELL только вниз.
   • BUY: 15m прокалывает минимум 4h и не позже 24 свечей закрывается выше него и выше последнего максимума 15m (слом структуры). SELL зеркально.
   • Вход — открытие следующей 15m. Стоп 10 $ (100 пипсов), тейк 10 $ (1R).
   Свеча: { t (мс), open, high, low, close }. Закрытые часы рынка вызывающий убирает сам. */
(root => {
  'use strict';
  const M15 = 9e5, H1 = 36e5, H4 = 144e5, D1 = 864e5, STOP = 10, RR = 1, SIDE = 3, OLD = 200, WAIT = 24;
  // Сколько истории нужно: 1h для уровней и тренда, 15m для прокола и слома
  const from = now => ({ h1: Math.floor((now - 75 * D1) / D1) * D1, m15: Math.floor((now - 12 * D1) / D1) * D1 });
  function agg(list, ms) {
    const out = [];
    for (const x of list) {
      const t = Math.floor(x.t / ms) * ms, l = out[out.length - 1];
      if (l && l.t === t) { l.high = Math.max(l.high, x.high); l.low = Math.min(l.low, x.low); l.close = x.close; }
      else out.push({ t, open: x.open, high: x.high, low: x.low, close: x.close });
    }
    return out;
  }
  // 4h: старая часть из 1h, свежая из 15m (в готовых 1h Deriv иногда нет последнего часа)
  const join = (h1, m15) => { const t = m15.length ? Math.floor(m15[0].t / D1) * D1 : 0; return agg([...h1.filter(x => x.t < t), ...m15], H4); };
  // Экстремум становится известен через n свечей после себя: out[i] знает только свечи до i включительно
  function swings(l, n) {
    const out = Array(l.length).fill(null);
    for (let i = n; i < l.length - n; i++) {
      let h = true, w = true;
      for (let k = 1; k <= n; k++) { if (l[i - k].high >= l[i].high || l[i + k].high >= l[i].high) h = false; if (l[i - k].low <= l[i].low || l[i + k].low <= l[i].low) w = false; }
      if (h || w) out[i + n] = { h: h ? l[i].high : 0, l: w ? l[i].low : 0 };
    }
    return out;
  }
  // Проходит 15m по порядку. list — сигналы (вход на свече i+1), d — тренд 4h, levels — нетронутые уровни, pend — проколы, ждущие слома
  function scan(b, h4) {
    const big = swings(h4, SIDE), two = swings(h4, 2), small = swings(b, 2), list = [];
    let levels = [], pend = [], k = 0, d = 0, hi = 0, lo = 0, iH = 0, iL = 0;
    const cross = (L, x) => L.d < 0 ? x.high > L.p : x.low < L.p;
    b.forEach((x, i) => {
      for (; k < h4.length && h4[k].t + H4 <= x.t; k++) {
        const q = h4[k], s = two[k], e = big[k];
        if (q.t + H4 <= b[0].t) levels = levels.filter(L => !cross(L, q));
        if (e && e.h) levels.push({ d: -1, p: e.h, k }); if (e && e.l) levels.push({ d: 1, p: e.l, k });
        if (s && s.h) hi = s.h; if (s && s.l) lo = s.l;
        if (hi && q.close > hi) { d = 1; hi = 0; } else if (lo && q.close < lo) { d = -1; lo = 0; }
      }
      if (small[i]) { iH = small[i].h || iH; iL = small[i].l || iL; }
      levels = levels.filter(L => { if (k - L.k > OLD) return false; if (!cross(L, x)) return true;
        const line = L.d > 0 ? iH : iL; if (L.d === d && line) pend.push({ d: L.d, p: L.p, i, line }); return false; });
      const hit = pend.filter(s => s.d > 0 ? x.close > s.p && x.close > s.line : x.close < s.p && x.close < s.line);
      pend = pend.filter(s => !hit.includes(s) && i - s.i < WAIT);
      if (hit.length) { const s = hit[hit.length - 1]; list.push({ i, d: s.d, level: s.p, line: s.line, sweep: b[s.i].t }); }
    });
    return { list, d, levels, pend };
  }
  // Сигнал закрытой свечи i; вход — открытие свечи i+1
  function signal(b, h4, i) {
    const n = b[i + 1], s = n && scan(b.slice(0, i + 1), h4).list.find(x => x.i === i);
    return s ? { ...s, at: n.t, entry: n.open, stop: n.open - s.d * STOP, target: n.open + s.d * STOP * RR } : null;
  }
  const api = { signal, scan, join, agg, from, M15, H1, H4, STOP, RR };
  if (typeof module !== 'undefined') module.exports = api; else root.LiqRule = api;
})(typeof window === 'undefined' ? globalThis : window);
