/* BANK ENTRY 1h по золоту XAUUSD (Deriv frxXAUUSD). Одни и те же правила для бота (agent/banksig.js) и сайта (why.js).
   • Направление: последняя закрытая свеча дня (UTC) и последняя закрытая 4h — обе растут (BUY) или обе падают (SELL).
   • BUY: часовая свеча проколола минимум прошлого часа, не выше его максимума, закрылась обратно выше этого минимума и растущей. SELL зеркально.
   • Вход — открытие следующего часа. Стоп 4.5 $ (45 пипсов), тейк 9 $ (2R). Часы должны идти подряд, без закрытого рынка между ними.
   Свеча: { t (мс), open, high, low, close }. Это упрощённый вход: EM, FU, X3, HCS и LAOL из полной версии не учтены. */
(root => {
  'use strict';
  const H1 = 36e5, H4 = 144e5, D1 = 864e5, STOP = 4.5, RR = 2;
  const ok = b => b && b.t > 0 && [b.open, b.high, b.low, b.close].every(v => Number.isFinite(v) && v > 0) && b.high >= Math.max(b.open, b.close) && b.low <= Math.min(b.open, b.close);
  const clean = (list, ms) => [...new Map((list || []).filter(b => ok(b) && b.t % ms === 0).map(b => [b.t, b])).values()].sort((a, b) => a.t - b.t);
  // Часовые свечи собираем из 15m, как при проверке на истории: в готовых 1h Deriv иногда нет последнего часа
  function hours(list) {
    const out = [];
    for (const x of clean(list, 9e5)) {
      const t = Math.floor(x.t / H1) * H1, l = out[out.length - 1];
      if (l && l.t === t) { l.high = Math.max(l.high, x.high); l.low = Math.min(l.low, x.low); l.close = x.close; }
      else out.push({ t, open: x.open, high: x.high, low: x.low, close: x.close });
    }
    return out;
  }
  // Последний закрытый к моменту at бар старшего таймфрейма из часовых свечей
  function upper(b, i, ms, at) {
    let end = i; while (end >= 0 && Math.floor(b[end].t / ms) * ms + ms > at) end--;
    if (end < 0) return null;
    const t = Math.floor(b[end].t / ms) * ms; let s = end; while (s > 0 && b[s - 1].t >= t) s--;
    return { t, open: b[s].open, close: b[end].close, d: Math.sign(b[end].close - b[s].open), first: s === 0 && b[0].t > t };   // first — начало бара не попало в историю
  }
  function bias(b, i) {
    const at = b[i].t + H1, h4 = upper(b, i, H4, at), d1 = upper(b, i, D1, at);
    return { h4, d1, d: h4 && d1 && !d1.first && h4.d === d1.d ? h4.d : 0 };
  }
  // Сигнал закрытой свечи i; вход — открытие свечи i+1
  function signal(b, i) {
    const x = b[i], q = b[i - 1], n = b[i + 1];
    if (!x || !q || !n || q.t !== x.t - H1 || n.t !== x.t + H1) return null;
    const d = x.low < q.low && x.high <= q.high && x.close > q.low && x.close > x.open ? 1
      : x.high > q.high && x.low >= q.low && x.close < q.high && x.close < x.open ? -1 : 0;
    if (!d || bias(b, i).d !== d) return null;
    return { d, at: n.t, entry: n.open, stop: n.open - d * STOP, target: n.open + d * STOP * RR, level: d > 0 ? q.low : q.high };
  }
  const api = { signal, bias, clean, hours, H1, H4, D1, STOP, RR };
  if (typeof module !== 'undefined') module.exports = api; else root.BankRule = api;
})(typeof window === 'undefined' ? globalThis : window);
