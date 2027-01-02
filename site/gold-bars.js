/* Свечи золота XAUUSD (Deriv frxXAUUSD) для ICT 15m, Пробоя 4h и EMA 1h. Один файл для бота (agent/signal.js, agent/h4sig.js) и сайта (why.js).
   • Последний час в готовых 1h, 4h и 1d у Deriv бывает неполным, поэтому свежую часть собираем из 15m, а из готовых берём только старую.
   • Вечерний час воскресенья относим к понедельнику: иначе «прошлым днём» стала бы свеча из одного часа.
   • Объёма по золоту Deriv не даёт. Вес каждой свечи одинаковый, поэтому DVWAP — средняя цена дня по времени, а POC — цена, где рынок стоял дольше всего.
   Свеча: { t (мс), open, high, low, close }. */
(root => {
  'use strict';
  const M15 = 9e5, H1 = 36e5, H4 = 144e5, D1 = 864e5, WIN = 999;
  const shut = ms => { const d = new Date(ms), w = d.getUTCDay(), h = d.getUTCHours(); return (w === 5 && h >= 22) || w === 6 || (w === 0 && h < 23); };
  const floor = (t, ms) => Math.floor(t / ms) * ms;
  const slot = (t, ms) => { const s = floor(t, ms); return ms === D1 && new Date(s).getUTCDay() === 0 ? s + D1 : s; };
  // start — время первой мелкой свечи внутри: по нему считается момент входа
  function agg(list, ms) {
    const out = [];
    for (const x of list) {
      const t = slot(x.t, ms), l = out[out.length - 1];
      if (l && l.t === t) { l.high = Math.max(l.high, x.high); l.low = Math.min(l.low, x.low); l.close = x.close; }
      else out.push({ t, time: t / 1000, start: x.t, open: x.open, high: x.high, low: x.low, close: x.close, vol: 1, buy: .5 });
    }
    return out;
  }
  // Старая часть — готовые свечи, свежая — из 15m. Стык по границе дня, не в понедельник: его воскресный час остался бы в старой части
  function join(old, m15, ms) {
    const b = m15.filter(x => !shut(x.t)); if (!b.length) return [];
    let t0 = Math.ceil(b[0].t / D1) * D1; if (new Date(t0).getUTCDay() === 1) t0 += D1;
    return agg([...old.filter(x => x.t < t0 && !(ms <= H1 && shut(x.t))), ...b.filter(x => x.t >= t0)], ms);
  }
  // Сколько истории брать: одинаково у бота и сайта, поэтому пересчёт на сайте даёт тот же вход
  const from = (now, days) => floor(now - days * D1, D1);
  const DAYS = { m15: 17, h4: 120, d1: 100, h1: 57, h4long: 280 };
  // Всё для ICT на момент now: только закрытые 15m, старшие свечи собраны из них же
  function ict(m15, h4, d1, now) {
    const b = m15.filter(x => !shut(x.t) && x.t + M15 <= now);
    return { bars: b.slice(-WIN).map(x => ({ ...x, time: x.t / 1000, vol: 1 })), htf: join(h4, b, H4).slice(-500), daily: join(d1, b, D1).slice(-60) };
  }
  const api = { agg, join, from, ict, shut, DAYS, M15, H1, H4, D1 };
  if (typeof module !== 'undefined') module.exports = api; else root.GoldBars = api;
})(typeof window === 'undefined' ? globalThis : window);
