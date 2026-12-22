// Стратегия «CVD-дивергенция (поглощение)», золото 1h — ЭКСПЕРИМЕНТАЛЬНАЯ, только демо-счёт.
// Правило (то же, что в бэктесте): подтверждённый свинг-максимум (фрактал 3 свечи), где CVD выше прошлого свинга, а цена ниже → SELL.
// Свинг-минимум, где CVD ниже прошлого, а цена выше → BUY. Прошлый свинг не дальше 60 свечей.
// Вход — по закрытию свечи, подтвердившей свинг; стоп за свингом ±0.2 $; тейк 2R; стоп от 1.5 до 18 $; лот 0.01.
// На истории 2023–24 стратегия в минусе (−190 / −238 $), с 2025 в плюсе: результат нестабилен.
'use strict';
const { candles } = require('./feed.js');

const F = 3, GAP = 60, RR = 2, CAP = 18, MIN = 1.5, BACK = 2, LOT = 0.01;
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
  const all = (await candles(tf, { limit: 400 }, 'binance')).bars;
  all.pop();                                                                   // последняя свеча не закрыта
  const added = [];
  for (const s of find(all).filter(x => x.i >= all.length - BACK)) {
    const at = all[s.i].t + MS[tf], side = s.side > 0 ? 'BUY' : 'SELL', rd = x => +x.toFixed(2);
    if (mine.concat(added).some(e => e.trade.side === side && Math.abs(e.trade.entry - s.entry) < 0.01)) continue;
    if (lead.some(e => e.trade.side !== side)) { console.log(`CVD ${tf}: ${side} пропущен — против открытой сделки CVD 1h`); continue; }
    const target = s.entry + s.side * s.risk * RR;
    added.push({
      id: `cvd-xau-${tf}-${at}`, at: new Date(at).toISOString(), sym: 'XAUUSD', origin: 'cvd', tf, src: 'binance',
      head: `${s.side > 0 ? 'LONG' : 'SHORT'} · R:R ${RR.toFixed(2)} · CVD-дивергенция (${tf})`,
      trade: { side, entry: rd(s.entry), stop: rd(s.stop), target: rd(target), rr: RR, inZone: true, lot: LOT,
        stopPips: Math.round(s.risk / 0.1), targetPips: Math.round(s.risk * RR / 0.1) },
      action: { done: false, why: 'CVD-дивергенция, демо' },
    });
    break;
  }
  return added;
}

module.exports = { cvdScan, find };
