// Стратегия «CVD-дивергенция (поглощение)», золото 1h — ЭКСПЕРИМЕНТАЛЬНАЯ, только демо-счёт.
// Правило (то же, что в бэктесте): подтверждённый свинг-максимум (фрактал 3 свечи), где CVD выше прошлого свинга, а цена ниже → SELL.
// Свинг-минимум, где CVD ниже прошлого, а цена выше → BUY. Прошлый свинг не дальше 60 свечей.
// Вход — по закрытию свечи, подтвердившей свинг; стоп за свингом ±0.2 $; стоп от 1.5 до 18 $; лот 0.01.
// С 22.12: тейк всегда 25 $, при +10 $ стоп на вход (б/у). Лимит CVD — 50 $ в день (по Ташкенту): набрали — до завтра без сделок CVD.
// На истории 2023–24 стратегия в минусе (−190 / −238 $), с 2025 в плюсе: результат нестабилен.
'use strict';
const { candles } = require('./feed.js');

const F = 3, GAP = 60, CAP = 18, MIN = 1.5, BACK = 2, LOT = 0.01;
const TP_USD = 25, BE_USD = 10, DAY_USD = 50;          // при лоте 0.01 на золоте 1 $ цены = 1 $ прибыли
const dayKey = t => new Date(t + 5 * 36e5).toISOString().slice(0, 10);   // день по Ташкенту
const MS = { '1h': 36e5, '15m': 9e5 };   // 15m — параллельный эксперимент на демо с 21.12
const FINAL = new Set(['tp', 'sl', 'be', 'cancel', 'dup']);

// Все сигналы по закрытым свечам: [{ i, side, entry, stop }]
function find(b) {
  const cvd = []; let c = 0; b.forEach(x => { c += 2 * x.buy - x.vol; cvd.push(c); });
  const out = []; let lastH = null, lastL = null;
  for (let i = F * 2; i < b.length; i++) {
    const p = i - F;
    const isH = b.slice(p - F, p).every(x => x.high < b[p].high) && b.slice(p + 1, p + F + 1).every(x => x.high < b[p].high);
    const isL = b.slice(p - F, p).every(x => x.low > b[p].low) && b.slice(p + 1, p + F + 1).every(x => x.low > b[p].low);
    for (const [up, isS] of [[true, isH], [false, isL]]) {
      if (!isS) continue;
      const prev = up ? lastH : lastL, cur = { p, v: up ? b[p].high : b[p].low, c: cvd[p] };
      if (up) lastH = cur; else lastL = cur;
      if (!prev || p - prev.p > GAP) continue;
      const abs = up ? (cur.c > prev.c && cur.v < prev.v) : (cur.c < prev.c && cur.v > prev.v);   // CVD — новый экстремум, цена — нет
      if (!abs) continue;
      const side = up ? -1 : 1, entry = b[i].close, stop = cur.v + (up ? 0.2 : -0.2), risk = Math.abs(entry - stop);
      if ((entry - stop) * side <= 0 || risk < MIN || risk > CAP) continue;
      out.push({ i, side, entry, stop, risk });
    }
  }
  return out;
}

// Новые события для журнала (без повторов и пока по этой стратегии не закрыта прошлая сделка)
async function cvdScan(journal, tf = '1h') {
  const mine = journal.events.filter(e => e.origin === 'cvd' && e.trade && (e.tf || '1h') === tf);
  if (mine.some(e => !e.result || !FINAL.has(e.result.res))) return [];
  // 1h главный: пока открыта сделка CVD 1h, сигналы 15m против неё пропускаем (бэктест: 15m −339 → −160 $, вместе −48 → +130 $)
  const lead = tf === '1h' ? [] : journal.events.filter(e => e.origin === 'cvd' && e.trade && (e.tf || '1h') === '1h' && (!e.result || !FINAL.has(e.result.res)));
  // Лимит дня: закрытые сегодня сделки CVD + по 25 $ за каждую открытую — не больше 50 $
  const today = dayKey(Date.now()), cvdAll = journal.events.filter(e => e.origin === 'cvd' && e.trade);
  const dayP = cvdAll.filter(e => e.result && ['tp', 'sl', 'be'].includes(e.result.res) && e.result.closedAt && dayKey(e.result.closedAt) === today)
    .reduce((a, e) => a + (e.result.res === 'sl' ? -1 : 1) * Math.abs(+e.result.move || 0), 0);
  const openN = cvdAll.filter(e => !e.result || !FINAL.has(e.result.res)).length;
  if (dayP + TP_USD * openN >= DAY_USD) { console.log(`CVD ${tf}: лимит дня ${DAY_USD} $ — сегодня ${dayP.toFixed(2)} $, открыто ${openN}`); return []; }
  const all = (await candles(tf, { limit: 400 }, 'binance')).bars;
  all.pop();                                                                   // последняя свеча не закрыта
  const added = [];
  for (const s of find(all).filter(x => x.i >= all.length - BACK)) {
    const at = all[s.i].t + MS[tf], side = s.side > 0 ? 'BUY' : 'SELL', rd = x => +x.toFixed(2);
    if (mine.concat(added).some(e => e.trade.side === side && Math.abs(e.trade.entry - s.entry) < 0.01)) continue;
    if (lead.some(e => e.trade.side !== side)) { console.log(`CVD ${tf}: ${side} пропущен — против открытой сделки CVD 1h`); continue; }
    const target = s.entry + s.side * TP_USD, rr = +(TP_USD / s.risk).toFixed(2);
    added.push({
      id: `cvd-xau-${tf}-${at}`, at: new Date(at).toISOString(), sym: 'XAUUSD', origin: 'cvd', tf, src: 'binance',
      head: `${s.side > 0 ? 'LONG' : 'SHORT'} · R:R ${rr.toFixed(2)} · CVD-дивергенция (${tf})`,
      trade: { side, entry: rd(s.entry), stop: rd(s.stop), target: rd(target), rr, inZone: true, lot: LOT, beUsd: BE_USD,
        stopPips: Math.round(s.risk / 0.1), targetPips: Math.round(TP_USD / 0.1) },
      action: { done: false, why: 'CVD-дивергенция, демо' },
    });
    break;
  }
  return added;
}

module.exports = { cvdScan, find };
