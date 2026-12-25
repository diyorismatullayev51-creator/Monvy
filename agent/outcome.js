// Итог каждого сигнала агента по реальным ценам (свечи 5m того же источника — OANDA или PAXG) — для статистики на сайте.
// Правила те же, что у сигнала на графике сайта:
//   • вход по рынку (если цена была в зоне) или лимитом; ждём вход 6 часов, иначе «отменён»;
//   • если цена дошла до тейка раньше входа — «отменён»;
//   • после входа: стоп раньше тейка — «SL», тейк — «TP»; если оба в одной свече — считаем SL (честнее);
//   • прибыль больше 1.5R (1.5 × расстояние до стопа) → стоп на вход (безубыток); если потом цена вернулась на вход — «Б/У», 0 $
//     (раньше было «больше 5 $»: бэктест 2023–26 показал, что такой ранний БУ съедает ~75% прибыли — см. agent/sweep.js);
//   • пока сигнал активен, новые сигналы агента — «повтор» и в статистику не идут.
'use strict';

const { candles } = require('./feed.js');
const { marketClosed } = require('./market.js');
const TF = 3e5, WAIT = 6 * 36e5, KEEP = 14 * 864e5;
const FINAL = new Set(['tp', 'sl', 'be', 'cancel', 'dup']);
// Правила демо-счёта (лот 0.04, как на сайте по умолчанию):
//   • прибыль в сделке больше BE_R × риск → стоп переносится в безубыток (на вход): в минус сделка уже не уйдёт, итог «Б/У» 0 $;
//   • за день (по Ташкенту) закрыто в плюс DAY_TARGET $ и больше → до завтра новые сделки не открываются.
const LOT = 0.04, BE_USD = 5, BE_R = 1.5, DAY_TARGET = 40;                     // LOT — лот старых сделок (до 17.12), у новых лот записан в trade.lot
const CONTRACT = { XAUUSD: 100, BTCUSD: 1, ETHUSD: 1 };             // $ = путь цены × контракт × лот (Exness)
const lotOf = e => (e.trade && +e.trade.lot) || LOT;
const usdOf = (e, move) => move * (CONTRACT[e.sym] || 100) * lotOf(e);
// Лот новой сделки: 0.02; если стоп широкий и при 0.02 убыток был бы больше 5 $ — 0.01
const LOT_MAX = 0.02, LOT_MIN = 0.01, LOT_RISK = 5;
const lotFor = (sym, entry, stop) => Math.abs(entry - stop) * (CONTRACT[sym] || 100) * LOT_MAX > LOT_RISK ? LOT_MIN : LOT_MAX;
const dayKey = t => new Date(t + 5 * 36e5).toISOString().slice(0, 10);   // день по Ташкенту (UTC+5)

// Свечи 5m того же источника, по которому дан сигнал (старые сигналы без src — Binance PAXG)
async function bars(from, to, src, tf = '5m') {
  return (await candles(tf, { from }, src)).bars.filter(x => x.t <= to).map(x => ({ t: x.t, high: x.high, low: x.low }));
}

// Прогон одного сигнала по свечам. now — текущее время (незакрытая свеча тоже идёт в расчёт).
function judge(ev, bs, now) {
  const t = ev.trade, d = t.side === 'BUY' ? 1 : -1, at = Date.parse(ev.at);
  let filled = !!t.inZone, fillAt = filled ? at : null, be = false;
  // сколько цене пройти в плюс, чтобы стоп ушёл на вход: 1.5R, а если у сделки задан beUsd (CVD) — столько $ прибыли
  const beMove = +t.beUsd ? +t.beUsd / ((CONTRACT[ev.sym] || 100) * lotOf(ev)) : BE_R * Math.abs(t.entry - t.stop);
  for (const x of bs) {
    if (x.t < at || marketClosed(x.t)) continue;
    if (!filled) {
      if (x.t - at > WAIT) return { res: 'cancel', closedAt: x.t };
      if (d > 0 ? x.high >= t.target : x.low <= t.target) return { res: 'cancel', closedAt: x.t };
      if (d > 0 ? x.low <= t.entry : x.high >= t.entry) { filled = true; fillAt = x.t; } else continue;
    }
    // move — путь цены в $ за единицу (для денег на любом инструменте: $ = move × контракт × лот)
    // Стоп уже в безубытке: цена вернулась на вход — закрыто в 0
    if (be && (d > 0 ? x.low <= t.entry : x.high >= t.entry)) return { res: 'be', closedAt: x.t, fillAt, pips: 0, r: 0, move: 0 };
    if (!be && (d > 0 ? x.low <= t.stop : x.high >= t.stop)) return { res: 'sl', closedAt: x.t, fillAt, pips: -t.stopPips, r: -1, move: -Math.abs(t.entry - t.stop) };
    if (d > 0 ? x.high >= t.target : x.low <= t.target) return { res: 'tp', closedAt: x.t, fillAt, pips: t.targetPips, r: t.rr, move: Math.abs(t.target - t.entry) };
    // Прибыль в этой свече дошла до 5 $ → со следующей свечи стоп на входе (внутри свечи порядок цен неизвестен — честнее со следующей)
    if (!be && (d > 0 ? x.high - t.entry : t.entry - x.low) > beMove) be = true;
  }
  if (!filled && now - at > WAIT) return { res: 'cancel', closedAt: at + WAIT };
  return filled ? { res: 'open', fillAt, ...(be ? { be: true } : {}) } : { res: 'wait' };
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

// Закрытый итог дня (по Ташкенту) в $ при лоте 0.04 — для цели дня
function dayPnl(journal, now = Date.now()) {
  const k = dayKey(now);
  return journal.events.reduce((a, e) => {
    const r = e.result;
    return r && ['tp', 'sl', 'be'].includes(r.res) && r.closedAt && dayKey(r.closedAt) === k ? a + usdOf(e, (r.res === 'sl' ? -1 : 1) * Math.abs(+r.move || 0)) : a;
  }, 0);
}

// Цель дня взята: лимитки, которые ещё не исполнились, снимаем — новых сделок до завтра не открываем
function closeDay(journal, now = Date.now()) {
  const pnl = dayPnl(journal, now);
  if (pnl < DAY_TARGET) return { done: false, pnl };
  for (const e of journal.events) if (e.trade && e.result && e.result.res === 'wait' && dayKey(Date.parse(e.at)) === dayKey(now))
    e.result = { res: 'cancel', closedAt: now, why: 'цель дня' };
  return { done: true, pnl };
}

module.exports = { settle, judge, dayPnl, closeDay, lotFor, DAY_TARGET, BE_USD, LOT };
