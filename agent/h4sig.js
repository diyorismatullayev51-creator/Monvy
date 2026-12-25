// Две стратегии по золоту 4h (с 25.12.2026) — только демо-учёт, ордеров брокеру не шлёт.
//   • brk — пробой: закрытие 4h выше максимума (ниже минимума) 20 прошлых свечей по направлению EMA200.
//           Стоп 2×ATR14, тейка нет: выход, когда 4h закрылась за каналом 20 свечей в обратную сторону.
//   • cvd — CVD-дивергенция (поглощение, фрактал 3 свечи, прошлый свинг не дальше 60) только по тренду EMA200.
//           Стоп за свингом ±0.2 $, тейк 2R.
// Вход — цена открытия следующей свечи 4h. Безубытка и лимита дня нет: в бэктесте их тоже не было.
// Подбор на 2023–2025, проверка на отложенном годе (25.12.2025–25.12.2026, спред 0.3 $, лот 0.01):
//   brk 20 сделок, PF 2.41, +857 $; cvd 28 сделок, PF 1.71, +906 $. Сделок мало — удачу исключить нельзя.
'use strict';
const { candles } = require('./feed.js');
const { marketClosed } = require('./market.js');

const H4 = 144e5, LOT = 0.01, MIN = 1.5, WARM = 210;
const LATE = 2 * 36e5;                       // опоздали с проверкой больше чем на 2 часа — сигнал пропускаем
const HIST = 300 * 864e5;                    // истории 1h для EMA200 на 4h
const NAMES = { brk: 'Пробой 20 (4h)', cvd: 'CVD-дивергенция (4h)' };
const isOpen = e => !e.result || e.result.res === 'open';

// 4h из часовых свечей без выходных (как в бэктесте). start — время первой часовой свечи внутри бара.
function toH4(h1) {
  const out = [];
  for (const x of h1) {
    if (marketClosed(x.t)) continue;
    const t = Math.floor(x.t / H4) * H4, l = out[out.length - 1];
    if (l && l.t === t) { l.high = Math.max(l.high, x.high); l.low = Math.min(l.low, x.low); l.close = x.close; l.vol += x.vol; l.buy += x.buy; }
    else out.push({ t, start: x.t, open: x.open, high: x.high, low: x.low, close: x.close, vol: x.vol, buy: x.buy });
  }
  return out;
}

const chan = (b, i, n) => { let hi = -Infinity, lo = Infinity; for (let j = i - n; j < i; j++) { hi = Math.max(hi, b[j].high); lo = Math.min(lo, b[j].low); } return { hi, lo }; };

function prep(b) {
  const e200 = [], atr = [], div = Array(b.length).fill(null);
  let e = b[0].close, a = null, p = b[0].close, c = 0, H = null, L = null; const cvd = [];
  b.forEach(x => {
    e200.push(e = x.close * 2 / 201 + e * (1 - 2 / 201));
    const tr = Math.max(x.high - x.low, Math.abs(x.high - p), Math.abs(x.low - p));
    atr.push(a = a === null ? tr : a + (tr - a) / 14); p = x.close;
    cvd.push(c += 2 * x.buy - x.vol);
  });
  for (let i = 6; i < b.length; i++) {
    const k = i - 3, near = [k - 3, k - 2, k - 1, k + 1, k + 2, k + 3];
    if (near.every(j => b[j].high < b[k].high)) {
      const u = { k, v: b[k].high, c: cvd[k] };
      if (H && k - H.k <= 60 && u.c > H.c && u.v < H.v) div[i] = { d: -1, stop: u.v + 0.2 };
      H = u;
    }
    if (near.every(j => b[j].low > b[k].low)) {
      const u = { k, v: b[k].low, c: cvd[k] };
      if (L && k - L.k <= 60 && u.c < L.c && u.v > L.v) div[i] = { d: 1, stop: u.v - 0.2 };
      L = u;
    }
  }
  return { e200, atr, div };
}

const trend = (b, q, i) => b[i].close > q.e200[i] && q.e200[i] > q.e200[i - 10] ? 1 : b[i].close < q.e200[i] && q.e200[i] < q.e200[i - 10] ? -1 : 0;

// Сигнал закрытой свечи i; вход — открытие свечи i+1
function signal(kind, b, q, i) {
  const nx = b[i + 1], tr = i >= WARM && nx ? trend(b, q, i) : 0;
  if (!tr) return null;
  let d, stop;
  if (kind === 'brk') {
    const c = chan(b, i, 20); d = b[i].close > c.hi ? 1 : b[i].close < c.lo ? -1 : 0;
    stop = nx.open - d * 2 * q.atr[i];
  } else { if (!q.div[i]) return null; ({ d, stop } = q.div[i]); }
  if (d !== tr) return null;
  const risk = (nx.open - stop) * d;
  if (risk <= Math.max(MIN, 0.3 * q.atr[i])) return null;
  return { d, entry: nx.open, stop, risk, at: nx.start, target: kind === 'cvd' ? nx.open + d * 2 * risk : null };
}

// Итог сделки: стоп и тейк — по мелким свечам (стоп раньше тейка, разрыв — по худшей цене), выход по каналу — по закрытию 4h.
// b — бары 4h; done(i) — закрыта ли свеча i.
function judge(ev, bs, b, done) {
  const t = ev.trade, d = t.side === 'BUY' ? 1 : -1, at = Date.parse(ev.at), risk = Math.abs(t.entry - t.stop);
  const end = (px, closedAt, why) => {
    const m = +((px - t.entry) * d).toFixed(2);
    return { res: m > 0 ? 'tp' : 'sl', closedAt, fillAt: at, pips: Math.round(m / 0.1), r: +(m / risk).toFixed(2), move: m, px: +px.toFixed(2), why };
  };
  let exit = null;                                                           // первая 4h, закрывшаяся за каналом
  if (ev.strat === 'brk') for (let i = 20; i < b.length && !exit; i++) {
    if (b[i].t + H4 <= at || !done(i)) continue;
    const c = chan(b, i, 20);
    if (d > 0 ? b[i].close < c.lo : b[i].close > c.hi) exit = { t: b[i].t + H4, px: b[i].close };
  }
  for (const x of bs) {
    if (x.t < at || marketClosed(x.t)) continue;
    if (exit && x.t >= exit.t) break;
    if (d > 0 ? x.low <= t.stop : x.high >= t.stop) return end(d > 0 ? Math.min(t.stop, x.open) : Math.max(t.stop, x.open), x.t, 'stop');
    if (t.target && (d > 0 ? x.high >= t.target : x.low <= t.target)) return end(t.target, x.t, 'target');
  }
  return exit ? end(exit.px, exit.t, 'channel') : { res: 'open', fillAt: at };
}

// Обновляет открытые сделки 4h и добавляет новые. Меняет journal.events и journal.h4 (какую свечу уже проверили).
async function h4Run(journal, now = Date.now()) {
  const mine = journal.events.filter(e => e.h4 && e.trade), open = mine.filter(isOpen);
  const bucket = Math.floor(now / H4) * H4, closed = marketClosed(now), fresh = !closed && journal.h4 !== bucket;
  if (!open.length && !fresh) return [];
  const b = toH4((await candles('1h', { from: Math.floor((now - HIST) / 36e5) * 36e5 }, 'binance')).bars.filter(x => x.t <= now));
  if (b.length < WARM + 20) throw new Error('мало истории 4h');
  const done = i => i < b.length - 1 || b[i].t + H4 <= now || marketClosed(now);
  if (open.length) {
    const from = Math.min(...open.map(e => Date.parse(e.at)));
    const bs = (await candles('5m', { from }, 'binance')).bars.filter(x => x.t <= now);
    for (const e of open) e.result = judge(e, bs, b, done);
  }
  const added = [];
  if (!fresh || b[b.length - 1].t !== bucket) return added;                   // новая свеча ещё не появилась — проверим в следующий раз
  const q = prep(b), rd = x => +x.toFixed(2);
  for (const kind of ['brk', 'cvd']) {
    if (mine.some(e => e.strat === kind && isOpen(e))) continue;
    for (const i of [b.length - 3, b.length - 2]) {
      const s = signal(kind, b, q, i);
      if (!s || now - s.at > LATE) continue;
      const id = `h4-${kind}-${s.at}`;
      // Прошлая сделка этой стратегии ещё шла, когда закрылась сигнальная свеча
      if (journal.events.some(e => e.id === id || (e.h4 && e.strat === kind && e.result && e.result.closedAt > s.at))) continue;
      const rr = s.target ? 2 : 0;
      added.push({
        id, at: new Date(s.at).toISOString(), sym: 'XAUUSD', origin: kind, strat: kind, h4: true, tf: '4h', src: 'binance',
        head: `${s.d > 0 ? 'LONG' : 'SHORT'} · ${NAMES[kind]}`,
        trade: { side: s.d > 0 ? 'BUY' : 'SELL', entry: rd(s.entry), stop: rd(s.stop), target: s.target ? rd(s.target) : null, rr, inZone: true, lot: LOT,
          stopPips: Math.round(s.risk / 0.1), targetPips: s.target ? Math.round(2 * s.risk / 0.1) : 0 },
        action: { done: false, why: `${NAMES[kind]}, демо` }, result: { res: 'open', fillAt: s.at },
      });
      break;
    }
  }
  journal.h4 = bucket;
  journal.events.push(...added);
  return added;
}

module.exports = { h4Run, toH4, prep, signal, judge };
