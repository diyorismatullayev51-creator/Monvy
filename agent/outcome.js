// Итог каждого сигнала агента по реальным ценам (PAXG, свечи 5m) — для статистики на сайте.
// Правила те же, что у сигнала на графике сайта:
//   • вход по рынку (если цена была в зоне) или лимитом; ждём вход 6 часов, иначе «отменён»;
//   • если цена дошла до тейка раньше входа — «отменён»;
//   • после входа: стоп раньше тейка — «SL», тейк — «TP»; если оба в одной свече — считаем SL (честнее);
//   • пока сигнал активен, новые сигналы агента — «повтор» и в статистику не идут.
'use strict';

const REST = 'https://data-api.binance.vision/api/v3';
const SYM = 'PAXGUSDT', TF = 3e5, WAIT = 6 * 36e5, KEEP = 14 * 864e5;
const FINAL = new Set(['tp', 'sl', 'cancel', 'dup']);

async function bars(from, to) {
  const out = [];
  let start = from;
  while (start < to) {
    const r = await fetch(`${REST}/klines?symbol=${SYM}&interval=5m&limit=1000&startTime=${start}`, { signal: AbortSignal.timeout(15000) });
    const j = await r.json();
    if (!Array.isArray(j) || !j.length) break;
    j.forEach(k => out.push({ t: k[0], high: +k[2], low: +k[3] }));
    start = j[j.length - 1][0] + TF;
    if (j.length < 1000) break;
  }
  return out;
}

// Прогон одного сигнала по свечам. now — текущее время (незакрытая свеча тоже идёт в расчёт).
function judge(ev, bs, now) {
  const t = ev.trade, d = t.side === 'BUY' ? 1 : -1, at = Date.parse(ev.at);
  let filled = !!t.inZone, fillAt = filled ? at : null;
  for (const x of bs) {
    if (x.t < at) continue;
    if (!filled) {
      if (x.t - at > WAIT) return { res: 'cancel', closedAt: x.t };
      if (d > 0 ? x.high >= t.target : x.low <= t.target) return { res: 'cancel', closedAt: x.t };
      if (d > 0 ? x.low <= t.entry : x.high >= t.entry) { filled = true; fillAt = x.t; } else continue;
    }
    if (d > 0 ? x.low <= t.stop : x.high >= t.stop) return { res: 'sl', closedAt: x.t, fillAt, pips: -t.stopPips, r: -1 };
    if (d > 0 ? x.high >= t.target : x.low <= t.target) return { res: 'tp', closedAt: x.t, fillAt, pips: t.targetPips, r: t.rr };
  }
  if (!filled && now - at > WAIT) return { res: 'cancel', closedAt: at + WAIT };
  return { res: filled ? 'open' : 'wait', fillAt };
}

// Обновляет ev.result у сигналов журнала. Ошибка сети — не страшно: досчитаем в следующий запуск.
async function settle(journal, now = Date.now()) {
  const ev = journal.events.filter(e => e.trade && +e.trade.entry && now - Date.parse(e.at) < KEEP);
  const todo = ev.filter(e => !e.result || !FINAL.has(e.result.res));
  if (!todo.length) return;
  const from = Math.min(...todo.map(e => Date.parse(e.at))) - TF;
  const bs = await bars(from, now);
  let activeUntil = -Infinity;                     // до этого времени держится предыдущий сигнал
  for (const e of ev) {
    const at = Date.parse(e.at);
    if (at < activeUntil) { e.result = { res: 'dup' }; continue; }
    if (!e.result || !FINAL.has(e.result.res) || e.result.res === 'dup') e.result = judge(e, bs, now);
    activeUntil = e.result.closedAt || Infinity;
  }
}

module.exports = { settle, judge };
