// Состояние каждой стратегии для сайта (last.json → health): { ok, at — последняя удачная проверка, since — с какого времени сбой, err }.
'use strict';
const M15 = 9e5, H1 = 36e5, H4 = 144e5;
// Какую свечу стратегия обязана была проверить и сколько на это даём времени
const BARS = { liq: [M15, 10 * 6e4, j => j.liq && j.liq.bar], mss: [M15, 10 * 6e4, j => j.mss && j.mss.bar], bank: [H1, 20 * 6e4, j => j.bank && j.bank.bar], em: [H4, 20 * 6e4, j => j.em && j.em.bar],
  ema: [H1, 20 * 6e4, j => j.ema1h], brk: [H4, 20 * 6e4, j => j.brk4h], cvd4h: [H4, 20 * 6e4, j => j.h4] };
const text = e => String(e && e.message || e).replace(/https?:\S+/g, '').slice(0, 90).trim();

// seen: { стратегия: null (проверена) | ошибка }. gold — goldState из limits.js
function health(prev, seen, journal, now, gold) {
  const out = {};
  for (const [k, e] of Object.entries(seen)) {
    const was = (prev || {})[k] || {}, [ms, grace, bar] = BARS[k] || [];
    let err = e ? text(e) : '';
    if (!err && ms && gold.open) { const slot = Math.floor(now / ms) * ms; if (now - slot > grace && gold.at(slot) && !(bar(journal) >= slot)) err = 'не проверена свеча ' + new Date(slot + 5 * H1).toISOString().slice(11, 16); }
    out[k] = err ? { ok: false, at: was.at || null, since: was.ok === false && was.since || new Date(now).toISOString(), err } : { ok: true, at: new Date(now).toISOString() };
  }
  return out;
}
module.exports = { health };
