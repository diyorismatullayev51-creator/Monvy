// Итог каждого сигнала агента по реальным ценам (свечи 5m того же источника — OANDA или PAXG) — для статистики на сайте.
// Правила те же, что у сигнала на графике сайта:
//   • вход по рынку (если цена была в зоне) или лимитом; ждём вход 6 часов, иначе «отменён»;
//   • если цена дошла до тейка раньше входа — «отменён»;
//   • после входа: стоп раньше тейка — «SL», тейк — «TP»; если оба в одной свече — считаем SL (честнее);
//   • прибыль больше 1.5R (1.5 × расстояние до стопа) → стоп на вход (безубыток); если потом цена вернулась на вход — «Б/У», 0 $
//     (раньше было «больше 5 $»: бэктест 2023–26 показал, что такой ранний БУ съедает ~75% прибыли — см. agent/sweep.js);
//   • прибыль дошла до +60 $ → стоп в плюс, на 40 $ ниже лучшей прибыли, и дальше идёт за ценой (trailStop, для всех стратегий);
//   • пока сигнал активен, новые сигналы агента — «повтор» и в статистику не идут.
'use strict';

const { candles } = require('./feed.js');
const { marketClosed } = require('./market.js');
const TF = 3e5, WAIT = 6 * 36e5;
const FINAL = new Set(['tp', 'sl', 'be', 'cancel', 'dup']);
// Правила демо-счёта (лот 0.04, как на сайте по умолчанию):
//   • прибыль в сделке больше BE_R × риск → стоп переносится в безубыток (на вход): в минус сделка уже не уйдёт, итог «Б/У» 0 $;
//   • за день (по Ташкенту) закрыто в плюс DAY_TARGET $ и больше → до завтра новые сделки не открываются.
const LOT = 0.04, BE_USD = 5, BE_R = 1.5, DAY_TARGET = 40;                     // LOT — лот старых сделок (до 17.12), у новых лот записан в trade.lot
const CONTRACT = { XAUUSD: 100, BTCUSD: 1, ETHUSD: 1 };             // $ = путь цены × контракт × лот (Exness)
const lotOf = e => (e.trade && +e.trade.lot) || LOT;
const usdOf = (e, move) => move * (CONTRACT[e.sym] || 100) * lotOf(e);
// Итог закрытой сделки в $ с расходами (trade.cost $ за унцию есть только у сделок с 02.01.2027)
const netOf = e => { const r = e.result || {}; return ['tp', 'sl', 'be'].includes(r.res) ? usdOf(e, (r.res === 'sl' ? -1 : 1) * Math.abs(+r.move || 0) - (+e.trade.cost || 0)) : 0; };
// Лот новой сделки: 0.02; если стоп широкий и при 0.02 убыток был бы больше 5 $ — 0.01
const LOT_MAX = 0.02, LOT_MIN = 0.01, LOT_RISK = 5;
const lotFor = (sym, entry, stop) => Math.abs(entry - stop) * (CONTRACT[sym] || 100) * LOT_MAX > LOT_RISK ? LOT_MIN : LOT_MAX;
const dayKey = t => new Date(t + 5 * 36e5).toISOString().slice(0, 10);   // день по Ташкенту (UTC+5)

// Защита прибыли (31.12.2026, пользователь), для всех стратегий: лучшая прибыль сделки TRAIL.start $ и больше → стоп на TRAIL.gap $ ниже неё.
// На истории 2023–26 (5 стратегий): +5971 $ и просадка 732 $ против +7216 $ и 1088 $ без неё; закрытие по +40 $ давало меньше.
const TRAIL = { start: 60, gap: 40 };
// move — лучший путь цены в плюс. Возвращает цену стопа или null, если до порога не дошли.
function trailStop(e, move) {
  const k = (CONTRACT[e.sym] || 100) * lotOf(e), best = move * k;
  return best + 1e-9 >= TRAIL.start ? e.trade.entry + (e.trade.side === 'BUY' ? 1 : -1) * (best - TRAIL.gap) / k : null;
}
// Правило действует с первого запуска с ним (journal.trailAt): раньше набранную прибыль открытых сделок задним числом не фиксируем.
const trailFrom = (journal, now) => Date.parse(journal.trailAt || (journal.trailAt = new Date(now).toISOString()));

// Свечи 5m того же источника, по которому дан сигнал (старые сигналы без src — Binance PAXG)
async function bars(from, to, src, tf = '5m') {
  return (await candles(tf, { from }, src)).bars.filter(x => x.t <= to).map(x => ({ t: x.t, open: x.open, high: x.high, low: x.low }));
}

// Прогон одного сигнала по свечам. now — текущее время (незакрытая свеча тоже идёт в расчёт).
function judge(ev, bs, now, from = 0) {
  const t = ev.trade, d = t.side === 'BUY' ? 1 : -1, at = Date.parse(ev.at);
  const risk = Math.abs(t.entry - t.stop);
  // Стоп при разрыве — по открытию свечи, если цена открылась уже за ним. Если цена прошла стоп ещё в свече входа, разрыва не было — по стопу
  let first = null;                                                          // свеча, внутри которой был вход по рынку
  const exit = (stop, x) => { const px = x.t === fillAt || (first && (d > 0 ? first.low <= stop : first.high >= stop)) ? stop : d > 0 ? Math.min(stop, x.open ?? stop) : Math.max(stop, x.open ?? stop); return { px, m: +((px - t.entry) * d).toFixed(2) }; };
  let filled = !!t.inZone, fillAt = filled ? at : null, be = false, best = 0, lock = null;   // lock — стоп в плюсе
  const beMove = BE_R * Math.abs(t.entry - t.stop);                          // сколько цене пройти в плюс, чтобы стоп ушёл на вход (1.5R)
  for (const x of bs) {
    if (x.t < at && x.t + TF > at) first = x;
    if (x.t < at || marketClosed(x.t)) continue;
    if (!filled) {
      if (x.t - at > WAIT) return { res: 'cancel', closedAt: x.t };
      if (d > 0 ? x.high >= t.target : x.low <= t.target) return { res: 'cancel', closedAt: x.t };
      if (d > 0 ? x.low <= t.entry : x.high >= t.entry) { filled = true; fillAt = x.t; } else continue;
    }
    // move — путь цены в $ за единицу (для денег на любом инструменте: $ = move × контракт × лот)
    // Стоп в плюсе: цена вернулась к нему (при разрыве — по открытию свечи)
    if (lock !== null && (d > 0 ? x.low <= lock : x.high >= lock)) {
      const px = d > 0 ? Math.min(lock, x.open ?? lock) : Math.max(lock, x.open ?? lock), m = +((px - t.entry) * d).toFixed(2);
      return { res: m > 0 ? 'tp' : 'sl', closedAt: x.t, fillAt, pips: Math.round(m / 0.1), r: +(m / Math.abs(t.entry - t.stop)).toFixed(2), move: m, px: +px.toFixed(2), why: 'trail' };
    }
    // Стоп уже в безубытке: цена вернулась на вход — закрыто в 0
    if (be && (d > 0 ? x.low <= t.entry : x.high >= t.entry)) {
      const { px, m } = exit(t.entry, x);
      return m < 0 ? { res: 'sl', closedAt: x.t, fillAt, pips: Math.round(m / 0.1), r: +(m / risk).toFixed(2), move: m, px: +px.toFixed(2), why: 'gap' } : { res: 'be', closedAt: x.t, fillAt, pips: 0, r: 0, move: 0 };
    }
    if (!be && (d > 0 ? x.low <= t.stop : x.high >= t.stop)) {
      const { px, m } = exit(t.stop, x);
      return m < -risk - 0.005 ? { res: 'sl', closedAt: x.t, fillAt, pips: Math.round(m / 0.1), r: +(m / risk).toFixed(2), move: m, px: +px.toFixed(2), why: 'gap' } : { res: 'sl', closedAt: x.t, fillAt, pips: -t.stopPips, r: -1, move: -risk };
    }
    if (d > 0 ? x.high >= t.target : x.low <= t.target) return { res: 'tp', closedAt: x.t, fillAt, pips: t.targetPips, r: t.rr, move: Math.abs(t.target - t.entry) };
    // Прибыль в этой свече дошла до 5 $ → со следующей свечи стоп на входе (внутри свечи порядок цен неизвестен — честнее со следующей)
    if (!be && (d > 0 ? x.high - t.entry : t.entry - x.low) > beMove) be = true;
    if (x.t >= from) { best = Math.max(best, d > 0 ? x.high - t.entry : t.entry - x.low); lock = trailStop(ev, best); }
  }
  if (!filled && now - at > WAIT) return { res: 'cancel', closedAt: at + WAIT };
  return filled ? { res: 'open', fillAt, ...(be ? { be: true } : {}), ...(lock !== null ? { lock: +lock.toFixed(2) } : {}) } : { res: 'wait' };
}

// Обновляет ev.result у сигналов журнала. Ошибка сети — не страшно: досчитаем в следующий запуск.
// Готовый итог (tp, sl, be, cancel) не меняется никогда. 01.01.2027 бот переписал 21 старую сделку: исходная вышла из окна 14 дней,
// а её «повтор» был пересчитан на свечах другой, новой сделки. Поэтому в цепочке участвуют все сделки журнала, без окна по времени.
const DONE = new Set(['tp', 'sl', 'be', 'cancel']);
const RECHECK = 864e5;   // «повтор» можно пересмотреть только первые сутки: прошлая сделка могла закрыться в той же свече чуть раньше него
async function settle(journal, now = Date.now()) {
  const time = e => Date.parse(e.at), res = e => e.result && e.result.res;
  const ev = journal.events.filter(e => e.trade && !e.h4 && +e.trade.entry).sort((p, q) => time(p) - time(q));
  const live = e => !FINAL.has(res(e)), fresh = e => res(e) === 'dup' && now - time(e) < RECHECK;
  if (!ev.some(live)) return;
  // Сделки с графика 1m проверяем по свечам 1m (за последние 2 дня), остальные — по 5m
  const bkey = e => (e.src || 'binance') + '|' + (e.tf === '1m' && now - time(e) < 2 * 864e5 ? '1m' : '5m');
  const need = ev.filter(e => live(e) || fresh(e)), cache = {};
  for (const k of new Set(need.map(bkey))) {
    const [src, tf] = k.split('|');
    const from = Math.min(...need.filter(e => bkey(e) === k).map(time)) - TF;
    try { cache[k] = await bars(from, now, src, tf); } catch (e) { console.log('Нет свечей', k, e.message); }
  }
  // Повторы считаем отдельно для бота и для сделок с графика, и по каждому инструменту
  const activeUntil = {};                          // до этого времени держится предыдущий сигнал; null — неизвестно, нет свечей
  for (const e of ev) {
    const at = time(e), key = (e.sym || 'XAUUSD') + '|' + (e.origin || 'bot') + '|' + (e.tf || ''), until = key in activeUntil ? activeUntil[key] : -Infinity;
    if (DONE.has(res(e))) { if (until !== null) activeUntil[key] = Math.max(until, e.result.closedAt || at); continue; }
    if (until === null || (res(e) === 'dup' && !fresh(e))) continue;
    if (at < until) { e.result = { res: 'dup' }; continue; }
    const bs = cache[bkey(e)];
    if (!bs) { if (live(e)) activeUntil[key] = null; continue; }
    e.result = judge(e, bs, now, trailFrom(journal, now));
    activeUntil[key] = e.result.closedAt || Infinity;
  }
}

// Закрытый итог дня (по Ташкенту) в $ при лоте 0.04 — для цели дня. Сделки 4h (h4sig.js) не входят: у них свои правила.
function dayPnl(journal, now = Date.now()) {
  const k = dayKey(now);
  return journal.events.reduce((a, e) => {
    const r = e.result;
    return r && !e.h4 && ['tp', 'sl', 'be'].includes(r.res) && r.closedAt && dayKey(r.closedAt) === k ? a + netOf(e) : a;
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

module.exports = { netOf, usdOf, dayKey, trailStop, trailFrom, TRAIL, settle, judge, dayPnl, closeDay, lotFor, DAY_TARGET, BE_USD, LOT };
