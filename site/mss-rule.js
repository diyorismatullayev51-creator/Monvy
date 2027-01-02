/* MSS 15m по золоту XAUUSD (Deriv frxXAUUSD), только SELL. Одни и те же правила для бота (agent/mssig.js) и сайта (why.js).
   • Ложный пробой: 15m прокалывает максимум прошлых 12 свечей (3 часа) и закрывается под ним, не трогая минимум прошлых 4 свечей.
   • MSS (слом): за 8 свечей 15m закрывается ниже этого минимума. Ретест: ещё за 8 свечей цена возвращается к нему, и красная свеча закрывается ниже.
     Новый максимум выше прокола или закрытие обратно над уровнем после слома отменяют сигнал.
   • Тренд 4h вниз (тот же, что у ICT Liquidity). Вход — открытие следующей 15m, ниже уровня. Стоп — вершина прокола, но не дальше 40 $. Тейк 3R.
   Свеча: { t (мс), open, high, low, close }. Закрытые часы рынка вызывающий убирает сам. */
(root => {
  'use strict';
  const L = typeof require === 'function' && typeof module !== 'undefined' ? require('./liq-rule.js') : root.LiqRule;
  const M15 = L.M15, TOP = 12, LOW = 4, WAIT = 8, RR = 3, MAX = 40;
  const top = (b, j) => Math.max(...b.slice(j - TOP, j).map(x => x.high));
  // Ложный пробой на свече j и что было с ним к свече end: shift — слом уже был, retest — возврат закрылся на свече end. null — нет или отменён
  function setup(b, j, end) {
    const a = b[j];
    if (j < TOP || a.t - b[j - TOP].t !== TOP * M15) return null;
    const hi = top(b, j), level = Math.min(...b.slice(j - LOW, j).map(x => x.low));
    if (!(a.high > hi && a.close < hi && a.low > level)) return null;
    let shift = 0;
    for (let k = j + 1; k <= end; k++) {
      const r = b[k];
      if (r.t !== a.t + (k - j) * M15 || r.high >= a.high) return null;
      if (!shift) { if (r.close < level) shift = k; else if (k >= j + WAIT) return null; continue; }
      if (r.close >= level) return null;
      if (r.high >= level && r.close < r.open) return k === end ? { j, level, hi, sl: a.high, shift, retest: k } : null;
      if (k >= shift + WAIT) return null;
    }
    return { j, level, hi, sl: a.high, shift, retest: 0 };
  }
  // Живые заготовки к свече i, новые первыми
  function live(b, i) { const out = []; for (let j = i; j >= Math.max(TOP, i - 2 * WAIT); j--) { const s = setup(b, j, i); if (s) out.push(s); } return out; }
  // Тренд 4h на момент t: только закрытые к нему свечи
  const trend = (h4, t) => L.scan([{ t, open: 0, high: 0, low: 0, close: 0 }], h4).d;
  // Сигнал закрытой свечи i; вход — открытие свечи i+1
  function signal(b, h4, i) {
    const n = b[i + 1]; if (!n || n.t !== b[i].t + M15) return null;
    const s = live(b, i).find(x => x.retest), risk = s && s.sl - n.open;
    if (!s || n.open >= s.level || risk <= 0 || risk > MAX || trend(h4, n.t) >= 0) return null;
    return { ...s, d: -1, at: n.t, entry: n.open, stop: s.sl, target: n.open - risk * RR, risk };
  }
  const api = { signal, live, trend, top, M15, RR, MAX, TOP };
  if (typeof module !== 'undefined') module.exports = api; else root.MssRule = api;
})(typeof window === 'undefined' ? globalThis : window);
