// Сетапы с графика сайта → журнал демо-счёта.
// Тот же анализ, что рисует график сайта (site/ict.js, те же старшие ТФ и настройки), по золоту (PAXG) и ETH (BTC отключён).
// Каждый новый сетап записывается в журнал как сделка «с графика»; итог (TP / SL / отменён) считает outcome.js,
// и он идёт в баланс демо-счёта на сайте: стоп — минус, тейк — плюс.
// ТФ 1h/4h не берём: стоп там бывает шире всего депозита 100 $ при лоте 0.04.
// Золото 15m не берём: его уже ведёт сам бот (signal.js) тем же анализом — иначе одна сделка посчиталась бы дважды. 5m выключен.
'use strict';
const path = require('path');
const ICT = require(path.join(__dirname, '..', 'site', 'ict.js'));
const { candles } = require('./feed.js');
const { lotFor } = require('./outcome.js');

const HTF = { '1m': '1h', '5m': '4h', '15m': '4h', '1h': '1d', '4h': '1d' };          // как на графике сайта (chart.js)
const HTF_NAME = { '1h': '1ч', '4h': '4ч', '1d': 'дневки' };
const MS = { '1m': 6e4, '5m': 3e5, '15m': 9e5, '1h': 36e5, '4h': 144e5 };
// Сколько последних закрытых свечей проверять: проверка раз в 5 минут, сетап на 1m мог появиться и пропасть между ними
const BACK = { '1m': 6, '5m': 2, '15m': 1, '1h': 1, '4h': 1 };
const STREAMS = [
  // Золото 1m выключено 26.12.2026 (пользователь): на демо 31 сделка, винрейт 19%, −33 $. Старые сделки остаются в журнале.
  // Вернуть: { sym: 'XAUUSD', src: 'binance', gold: true, tfs: ['1m'] },
  // BTC и ETH убраны по просьбе (бот работает только по золоту XAUUSD); старые сделки по ним досчитываются до TP/SL
];
const PIP = 0.1, FINAL = new Set(['tp', 'sl', 'be', 'cancel', 'dup']);
const key = e => `${e.sym}|${e.tf}`;

// Возвращает новые события для журнала (уже без повторов и без сетапов, пока по этому графику открыта сделка)
async function chartScan(journal) {
  const added = [];
  const busy = new Set(journal.events.filter(e => e.origin === 'chart' && e.tf && e.trade && (!e.result || !FINAL.has(e.result.res))).map(key));
  for (const s of STREAMS) {
    try {
      const get = async (tf, limit) => (await candles(tf, { limit }, s.src)).bars;
      const daily = await get('1d', 60);
      const htfs = {};
      for (const h of new Set(s.tfs.map(t => HTF[t]))) htfs[h] = h === '1d' ? daily : await get(h, 500);
      for (const tf of s.tfs) {
        if (busy.has(`${s.sym}|${tf}`)) continue;
        const all = await get(tf, 1000);
        all.pop();                                                        // последняя свеча не закрыта
        for (let k = BACK[tf] - 1; k >= 0; k--) {
          const bars = all.slice(0, all.length - k), last = bars[bars.length - 1];
          const at = last.t + MS[tf];                                     // сетап виден после закрытия этой свечи
          const htf = htfs[HTF[tf]].filter(x => x.t < at);
          const r = ICT.analyze(bars, htf, daily.filter(x => x.t < at), { htfName: HTF_NAME[HTF[tf]], ...(s.gold ? { maxStop: 150 * PIP } : {}) });
          const t = r && r.trade;
          if (!t) continue;
          const side = t.dir > 0 ? 'BUY' : 'SELL', dec = t.entry >= 100 ? 2 : 4, rd = x => +x.toFixed(dec);
          const same = journal.events.concat(added).some(e => e.origin === 'chart' && e.sym === s.sym && e.tf === tf && e.trade &&
            e.trade.side === side && Math.abs(e.trade.entry - t.entry) <= Math.abs(t.entry) * 1e-5);
          if (same) continue;
          added.push({
            id: `chart-${s.sym.slice(0, 3).toLowerCase()}-${tf}-${at}`, at: new Date(at).toISOString(),
            sym: s.sym, origin: 'chart', tf, src: s.src,
            head: `${t.dir > 0 ? 'LONG' : 'SHORT'} · R:R ${t.rr.toFixed(2)} · сделка с графика (${tf})`,
            trade: { side, entry: rd(t.entry), stop: rd(t.stop), target: rd(t.target), rr: +t.rr.toFixed(2), inZone: !!t.inZone, lot: lotFor(s.sym, t.entry, t.stop),
              stopPips: s.gold ? Math.round(Math.abs(t.stop - t.entry) / PIP) : 0, targetPips: s.gold ? Math.round(Math.abs(t.target - t.entry) / PIP) : 0 },
            action: { done: false, why: 'сделка с графика сайта' },
          });
          break;                                                          // по этому графику теперь открыта сделка — новых не берём
        }
      }
    } catch (e) { console.log(`Сетапы с графика ${s.sym} не проверены:`, e.message); }
  }
  return added;
}

module.exports = { chartScan, STREAMS };
