/* EM 4h (Entry Model) по золоту XAUUSD (Deriv frxXAUUSD). Одни и те же правила для бота (agent/emsig.js) и сайта (why.js). Модели взяты с рисунков владельца.
   • X3 свеча 4h: пробила и максимум, и минимум прошлой свечи. Ниже — для BUY (X3 закрылась вниз), SELL зеркально.
   • SN: следующая свеча не пробила минимум X3, закрылась вверх и выше минимума свечи перед X3. True stop — минимум X3.
   • X3 Third: минимум пробили три свечи подряд после X3, каждая минимум предыдущей, и третья закрылась обратно выше. True stop — минимум третьей.
   • Вход — открытие следующей 4h. Стоп — true stop, от 1 до 40 $. Тейк 2R.
   X3 First, HCS и цепочка Swing → TES не торгуются: на истории они дали минус или почти не дали сделок.
   Свеча: { t (мс), open, high, low, close }. Закрытые часы рынка вызывающий убирает сам. */
(root => {
  'use strict';
  const H4 = 144e5, M15 = 9e5, RR = 2, MIN = 1, MAX = 40;
  const x3 = (b, j) => j > 0 && b[j].high > b[j - 1].high && b[j].low < b[j - 1].low;
  // Взгляд «снизу»: для SELL цены переворачиваем, и правило одно
  const view = d => ({ L: x => d > 0 ? x.low : -x.high, C: x => d * x.close, O: x => d * x.open });
  const against = (b, j, d) => { const v = view(d); return x3(b, j) && v.C(b[j]) < v.O(b[j]); };
  // Модель, закрытая свечой i: { kind, d, stop, x3 } или null
  function model(b, i) {
    const out = [];
    for (const d of [1, -1]) {
      const { L, C, O } = view(d), x = b[i];
      if (i > 1 && against(b, i - 1, d) && L(x) > L(b[i - 1]) && C(x) > O(x) && C(x) > L(b[i - 2])) out.push({ kind: 'sn', d, stop: d * L(b[i - 1]), x3: i - 1 });
      if (i > 3 && against(b, i - 3, d) && [i - 2, i - 1, i].every(k => L(b[k]) < L(b[k - 1])) && C(x) > L(b[i - 1])) out.push({ kind: 'third', d, stop: d * L(x), x3: i - 3 });
    }
    return out.length && out.every(m => m.d === out[0].d) ? out[0] : null;
  }
  // Заготовка к свече i: X3 уже закрылась, n — сколько проколов после неё
  function live(b, i) {
    for (let n = 0; n < 3 && i - n > 0; n++) for (const d of [1, -1]) {
      const { L } = view(d); let ok = against(b, i - n, d);
      for (let k = i - n + 1; ok && k <= i; k++) ok = L(b[k]) < L(b[k - 1]);
      if (ok) return { d, n, level: d * L(b[i]) };
    }
    return null;
  }
  // Сигнал закрытой 4h свечи i; n — первая 15m следующей 4h, вход по её открытию
  function signal(b, i, n) {
    const m = n && b[i] && model(b, i), at = n && n.t, risk = m && (n.open - m.stop) * m.d;
    if (!m || at % H4 || at < b[i].t + H4 || !(risk >= MIN && risk <= MAX)) return null;
    return { ...m, at, entry: n.open, target: n.open + m.d * risk * RR, risk };
  }
  const api = { signal, model, live, x3, H4, M15, RR, MIN, MAX };
  if (typeof module !== 'undefined') module.exports = api; else root.EmRule = api;
})(typeof window === 'undefined' ? globalThis : window);
