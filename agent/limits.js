// Общие ограничения для всех стратегий (с 02.01.2027, решение владельца). Сами сигналы, стопы и тейки не меняют — решают, можно ли входить:
//   • рынок золота открыт: есть свежие свечи XAUUSD Deriv. В праздник и в дневной перерыв их нет, хотя золото Binance торгуется круглосуточно;
//   • риск всех открытых сделок вместе с новой не больше RISK_MAX $;
//   • убыток за день по Ташкенту (все стратегии, с расходами) дошёл до DAY_LOSS $ — до завтра новых входов нет.
// Отклонённый сигнал остаётся в журнале: result { res: 'cancel', why: 'shut' | 'feed' | 'risk' | 'dayloss' }. В баланс и статистику не входит.
// Расход COST $ за унцию (0.40 $ при лоте 0.01) пишется в trade.cost только у новых сделок: прошлые итоги не меняются.
'use strict';
const { netOf, usdOf, dayKey } = require('./outcome.js');
const { marketClosed } = require('./market.js');
const RISK_MAX = 30, DAY_LOSS = 10, COST = 0.4, M5 = 3e5, QUIET = 15 * 6e4, BACK = 5 * 36e5;
const WHY = { shut: 'рынок золота закрыт', feed: 'нет цен XAUUSD, не проверить, открыт ли рынок', risk: `общий риск был бы больше ${RISK_MAX} $`, dayloss: `убыток за день дошёл до ${DAY_LOSS} $, до завтра без новых сделок` };
const isLive = e => e.trade && +e.trade.entry && (!e.result || e.result.res === 'open' || e.result.res === 'wait');

// Открыт ли рынок сейчас (open: true, false или null — цен не получили) и был ли открыт в момент t (at)
async function goldState(now = Date.now(), get = require('./banksig.js').load) {
  if (marketClosed(now)) return { open: false, at: () => false };
  try {
    const b = await get(M5, now - BACK, now), at = t => b.some(x => x.t <= t + M5 && x.t > t - QUIET);
    return { open: b.length > 0 && now - b[b.length - 1].t <= QUIET, at };
  } catch (e) { return { open: null, err: e.message, at: () => false }; }
}

// Сколько $ потеряет сделка на текущем стопе (стоп на входе или в плюсе — 0)
function riskOf(e) {
  const t = e.trade, d = t.side === 'BUY' ? 1 : -1, r = e.result || {}, stop = r.lock ? +r.lock : r.be ? +t.entry : +t.stop;
  return Math.max(0, usdOf(e, (t.entry - stop) * d));
}
const openRisk = (journal, skip = new Set()) => journal.events.filter(e => isLive(e) && !skip.has(e)).reduce((a, e) => a + riskOf(e), 0);
const dayNet = (journal, now, skip = new Set()) => journal.events.filter(e => !skip.has(e) && e.result && e.result.closedAt && dayKey(e.result.closedAt) === dayKey(now)).reduce((a, e) => a + netOf(e), 0);

// Почему нельзя входить; '' — можно
function blocked(journal, e, now, gold, skip) {
  if (gold.open === null) return 'feed';
  if (!gold.open || !gold.at(Date.parse(e.at))) return 'shut';
  if (dayNet(journal, now, skip) <= -DAY_LOSS) return 'dayloss';
  return openRisk(journal, skip) + riskOf({ ...e, result: null }) > RISK_MAX + 1e-9 ? 'risk' : '';
}

// fresh — сделки, добавленные в этом запуске. Вызывать после settle: «повторы» уже помечены. Возвращает отклонённые
function gate(journal, fresh, now, gold) {
  const wait = new Set(fresh), out = [];
  for (const e of [...fresh].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    const why = e.result && e.result.res === 'dup' ? '' : e.action && e.action.done ? '' : blocked(journal, e, now, gold, wait);
    wait.delete(e);
    if (!why) continue;
    e.result = { res: 'cancel', closedAt: now, why }; out.push(e);
  }
  // Дневной лимит взят: лимитки, которые ещё не исполнились, тоже снимаем
  if (dayNet(journal, now) <= -DAY_LOSS) for (const e of journal.events) if (e.trade && e.result && e.result.res === 'wait') { e.result = { res: 'cancel', closedAt: now, why: 'dayloss' }; out.push(e); }
  return out;
}
module.exports = { goldState, riskOf, openRisk, dayNet, blocked, gate, WHY, RISK_MAX, DAY_LOSS, COST };
