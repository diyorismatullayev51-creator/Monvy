// Итог каждого сигнала агента по реальным ценам (свечи 5m того же источника — OANDA или PAXG) — для статистики на сайте.
// Правила те же, что у сигнала на графике сайта:
//   • вход по рынку (если цена была в зоне) или лимитом; ждём вход 6 часов, иначе «отменён»;
//   • если цена дошла до тейка раньше входа — «отменён»;
//   • после входа: стоп раньше тейка — «SL», тейк — «TP»; если оба в одной свече — считаем SL (честнее);
//   • пока сигнал активен, новые сигналы агента — «повтор» и в статистику не идут.
'use strict';

const { candles } = require('./feed.js');
const TF = 3e5, WAIT = 6 * 36e5, KEEP = 14 * 864e5;
const FINAL = new Set(['tp', 'sl', 'cancel', 'dup']);

// Свечи 5m того же источника, по которому дан сигнал (старые сигналы без src — Binance PAXG)
async function bars(from, to, src, tf = '5m') {
  return (await candles(tf, { from }, src)).bars.filter(x => x.t <= to).map(x => ({ t: x.t, high: x.high, low: x.low }));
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
    // move — путь цены в $ за единицу (для денег на любом инструменте: $ = move × контракт × лот)
    if (d > 0 ? x.low <= t.stop : x.high >= t.stop) return { res: 'sl', closedAt: x.t, fillAt, pips: -t.stopPips, r: -1, move: -Math.abs(t.entry - t.stop) };
    if (d > 0 ? x.high >= t.target : x.low <= t.target) return { res: 'tp', closedAt: x.t, fillAt, pips: t.targetPips, r: t.rr, move: Math.abs(t.target - t.entry) };
  }
  if (!filled && now - at > WAIT) return { res: 'cancel', closedAt: at + WAIT };
  return { res: filled ? 'open' : 'wait', fillAt };
}

// Обновляет ev.result у сигналов журнала. Ошибка сети — не страшно: досчитаем в следующий запуск.
async function settle(journal, now = Date.now()) {
  const ev = journal.events.filter(e => e.trade && +e.trade.entry && now - Date.parse(e.at) < KEEP);
  const todo = ev.filter(e => !e.result || !FINAL.has(e.result.res));
  if (!todo.length) return;
  // Сделки с графика 1m проверяем по свечам 1m (за последние 2 дня), остальные — по 5m
  const bkey = e => (e.src || 'binance') + '|' + (e.tf === '1m' && now - Date.parse(e.at) < 2 * 864e5 ? '1m' : '5m');
  const cache = {};
  for (const k of new Set(todo.map(bkey))) {
    const [src, tf] = k.split('|');
    const from = Math.min(...todo.filter(e => bkey(e) === k).map(e => Date.parse(e.at))) - TF;
    try { cache[k] = await bars(from, now, src, tf); } catch (e) { console.log('Нет свечей', k, e.message); }
  }
  // Повторы считаем отдельно для бота и для сделок с графика, и по каждому инструменту
  const activeUntil = {};                          // до этого времени держится предыдущий сигнал
  for (const e of [...ev].sort((p, q) => Date.parse(p.at) - Date.parse(q.at))) {
    const at = Date.parse(e.at), key = (e.sym || 'XAUUSD') + '|' + (e.origin || 'bot') + '|' + (e.tf || '');
    if (at < (activeUntil[key] ?? -Infinity)) { e.result = { res: 'dup' }; continue; }
    if (!e.result || !FINAL.has(e.result.res) || e.result.res === 'dup') { const bs = cache[bkey(e)]; if (!bs) continue; e.result = judge(e, bs, now); }
    activeUntil[key] = e.result.closedAt || Infinity;
  }
}

module.exports = { settle, judge };
