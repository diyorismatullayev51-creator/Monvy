// Трендовые стратегии по золоту 4h и 1h (с 25.12.2026) — только демо-учёт, ордеров брокеру не шлёт.
//   • brk — пробой: закрытие 4h выше максимума (ниже минимума) 20 прошлых свечей по направлению EMA200.
//           Стоп 2×ATR14, тейка нет: выход, когда 4h закрылась за каналом 20 свечей в обратную сторону.
//   • cvd — CVD-дивергенция (поглощение, фрактал 3 свечи, прошлый свинг не дальше 60) только по тренду EMA200.
//           Стоп за свингом ±0.2 $, тейк 2R.
//   • ema — 1h: EMA20 пересекла EMA100, вход по направлению. Стоп 3×ATR14, тейка нет: выход на обратном пересечении.
// Вход — цена открытия следующей свечи. Безубытка и лимита дня нет: в бэктесте их тоже не было.
// С 31.12.2026: прибыль от 60 $ → стоп на 40 $ ниже лучшей (trailStop в outcome.js).
// Подбор на 2023–2025, проверка на отложенном годе (25.12.2025–25.12.2026, спред 0.3 $, лот 0.01):
//   brk 20 сделок, PF 2.41, +857 $; cvd 28 сделок, PF 1.71, +906 $. Сделок мало — удачу исключить нельзя.
//   ema 77 сделок, PF 1.81, +991 $. Метка события h4: true — «свои правила» (без безубытка и цели дня), в том числе у ema на 1h.
'use strict';
const { candles } = require('./feed.js');
const { marketClosed } = require('./market.js');
const { trailStop, trailFrom } = require('./outcome.js'), G = require('../site/gold-bars.js');

const H4 = 144e5, H1 = 36e5, LOT = 0.01, MIN = 1.5, WARM = 210;
const LATE = 2 * 36e5;                       // опоздали с проверкой больше чем на 2 часа — сигнал пропускаем
const HIST = 300 * 864e5;                    // истории 1h для EMA200 на 4h
const NAMES = { brk: 'Пробой 20 (4h)', cvd: 'CVD-дивергенция (4h)', ema: 'EMA 20/100 (1h)' };
// Пробой и EMA — по XAUUSD Deriv (с 02.01.2027), CVD — по Binance: ей нужен объём, а Deriv его по золоту не даёт
const KINDS = [{ kind: 'brk', tf: '4h', ms: H4, key: 'brk4h', src: 'deriv' }, { kind: 'cvd', tf: '4h', ms: H4, key: 'h4', src: 'binance' }, { kind: 'ema', tf: '1h', ms: H1, key: 'ema1h', src: 'deriv' }];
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
  const e200 = [], e20 = [], e100 = [], atr = [], div = Array(b.length).fill(null);
  let e = b[0].close, f = e, s = e, a = null, p = b[0].close, c = 0, H = null, L = null; const cvd = [];
  b.forEach(x => {
    e200.push(e = x.close * 2 / 201 + e * (1 - 2 / 201));
    e20.push(f = x.close * 2 / 21 + f * (1 - 2 / 21)); e100.push(s = x.close * 2 / 101 + s * (1 - 2 / 101));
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
  return { e200, e20, e100, atr, div };
}

const trend = (b, q, i) => b[i].close > q.e200[i] && q.e200[i] > q.e200[i - 10] ? 1 : b[i].close < q.e200[i] && q.e200[i] < q.e200[i - 10] ? -1 : 0;

const side = (q, i) => Math.sign(q.e20[i] - q.e100[i]);

// Сигнал закрытой свечи i; вход — открытие свечи i+1
function signal(kind, b, q, i) {
  const nx = b[i + 1];
  if (!nx || i < WARM) return null;
  const tr = kind === 'ema' ? side(q, i) : trend(b, q, i);
  if (!tr) return null;
  let d, stop;
  if (kind === 'ema') {
    if (side(q, i - 1) === tr) return null;                                  // пересечения не было
    d = tr; stop = nx.open - d * 3 * q.atr[i];
  } else
  if (kind === 'brk') {
    const c = chan(b, i, 20); d = b[i].close > c.hi ? 1 : b[i].close < c.lo ? -1 : 0;
    stop = nx.open - d * 2 * q.atr[i];
  } else { if (!q.div[i]) return null; ({ d, stop } = q.div[i]); }
  if (d !== tr) return null;
  const risk = (nx.open - stop) * d;
  if (risk <= Math.max(MIN, 0.3 * q.atr[i])) return null;
  return { d, entry: nx.open, stop, risk, at: nx.start, target: kind === 'cvd' ? nx.open + d * 2 * risk : null };
}

// Итог сделки: стоп и тейк — по мелким свечам (стоп раньше тейка, разрыв — по худшей цене), выход по сигналу (канал, обратное пересечение EMA) — по закрытию свечи.
// b — бары таймфрейма стратегии, q — prep(b), ms — длина бара; done(i) — закрыта ли свеча i.
function judge(ev, bs, b, q, ms, done, from = 0) {
  const t = ev.trade, d = t.side === 'BUY' ? 1 : -1, at = Date.parse(ev.at), risk = Math.abs(t.entry - t.stop);
  const end = (px, closedAt, why) => {
    const m = +((px - t.entry) * d).toFixed(2);
    return { res: m > 0 ? 'tp' : 'sl', closedAt, fillAt: at, pips: Math.round(m / 0.1), r: +(m / risk).toFixed(2), move: m, px: +px.toFixed(2), why };
  };
  let exit = null;                                                           // первая свеча с сигналом на выход
  if (ev.strat !== 'cvd') for (let i = 20; i < b.length && !exit; i++) {
    if (b[i].t + ms <= at || !done(i)) continue;
    let out;
    if (ev.strat === 'ema') out = side(q, i) === -d;
    else { const c = chan(b, i, 20); out = d > 0 ? b[i].close < c.lo : b[i].close > c.hi; }
    if (out) exit = { t: b[i].t + ms, px: b[i].close };
  }
  let best = 0, lock = null;                                                 // lock — стоп в плюсе
  for (const x of bs) {
    if (x.t < at || marketClosed(x.t)) continue;
    if (exit && x.t >= exit.t) break;
    if (lock !== null && (d > 0 ? x.low <= lock : x.high >= lock)) return end(d > 0 ? Math.min(lock, x.open) : Math.max(lock, x.open), x.t, 'trail');
    if (d > 0 ? x.low <= t.stop : x.high >= t.stop) return end(d > 0 ? Math.min(t.stop, x.open) : Math.max(t.stop, x.open), x.t, 'stop');
    if (t.target && (d > 0 ? x.high >= t.target : x.low <= t.target)) return end(t.target, x.t, 'target');
    if (x.t >= from) { best = Math.max(best, d > 0 ? x.high - t.entry : t.entry - x.low); lock = trailStop(ev, best); }
  }
  return exit ? end(exit.px, exit.t, 'signal') : { res: 'open', fillAt: at, ...(lock !== null ? { lock: +lock.toFixed(2) } : {}) };
}

// Свечи одного источника: { h4, h1 } без закрытых часов рынка. Binance — 300 дней 1h с объёмом; Deriv — 280 дней готовых 4h, 57 дней 1h, свежая часть из 15m.
async function series(src, now, get) {
  if (src !== 'deriv') {
    const h1 = (await get('1h', { from: Math.floor((now - HIST) / H1) * H1 }, 'binance')).bars.filter(x => x.t <= now);
    return { h4: toH4(h1), h1: h1.filter(x => !marketClosed(x.t)).map(x => ({ ...x, start: x.t })) };
  }
  const one = async (tf, d) => (await get(tf, { from: G.from(now, G.DAYS[d]), to: now }, 'deriv')).bars;
  const [m15, h4, h1] = await Promise.all([one('15m', 'm15'), one('4h', 'h4long'), one('1h', 'h1')]);
  return { h4: G.join(h4, m15, H4), h1: G.join(h1, m15, H1) };
}
const small = age => age < 4 * 864e5 ? '5m' : age < 14 * 864e5 ? '15m' : '1h';   // мельче свечи — точнее порядок событий

// Обновляет открытые сделки и добавляет новые. Каждую сделку доводим по её источнику (src), даже если стратегия перешла на другой.
// Меняет journal.events и journal[key] (какую свечу стратегия уже проверила). Сбой одного источника не мешает второму.
// report(kind, ошибка или null) — для состояния стратегий на сайте
async function h4Run(journal, now = Date.now(), get = candles, report = () => {}) {
  const closed = marketClosed(now), added = [], rd = x => +x.toFixed(2), cache = {}, fails = [];
  const load = src => cache[src] || (cache[src] = series(src, now, get));
  for (const g of KINDS) {
    const start = Math.floor(now / g.ms) * g.ms, fresh = !closed && journal[g.key] !== start;
    const open = journal.events.filter(e => e.h4 && e.strat === g.kind && e.trade && isOpen(e));
    report(g.kind, null);
    try {
      for (const e of open) {
        const src = e.src === 'deriv' ? 'deriv' : 'binance', b = (await load(src))[g.tf === '4h' ? 'h4' : 'h1'], at = Date.parse(e.at);
        if (b.length < WARM + 20) throw new Error('мало истории ' + g.tf);
        const bs = (await get(src === 'deriv' ? small(now - at) : '5m', { from: at, to: now }, src)).bars.filter(x => x.t <= now);
        e.result = judge(e, bs, b, prep(b), g.ms, i => i < b.length - 1 || b[i].t + g.ms <= now || closed, trailFrom(journal, now));
      }
      if (!fresh) continue;
      const b = (await load(g.src))[g.tf === '4h' ? 'h4' : 'h1'], q = b.length && prep(b);
      if (b.length < WARM + 20) throw new Error('мало истории ' + g.tf);
      if (b[b.length - 1].t !== start) continue;                               // новая свеча ещё не появилась — проверим в следующий раз
      for (const i of journal.events.some(e => e.h4 && e.strat === g.kind && isOpen(e)) ? [] : [b.length - 3, b.length - 2]) {
        const s = signal(g.kind, b, q, i);
        if (!s || now - s.at > LATE) continue;
        const id = `h4-${g.kind}-${s.at}`;
        // Прошлая сделка этой стратегии ещё шла, когда закрылась сигнальная свеча
        if (journal.events.some(e => e.id === id || (e.h4 && e.strat === g.kind && e.result && e.result.closedAt > s.at))) continue;
        added.push({
          id, at: new Date(s.at).toISOString(), sym: 'XAUUSD', origin: g.kind, strat: g.kind, h4: true, tf: g.tf, src: g.src,
          head: `${s.d > 0 ? 'LONG' : 'SHORT'} · ${NAMES[g.kind]}`,
          trade: { side: s.d > 0 ? 'BUY' : 'SELL', entry: rd(s.entry), stop: rd(s.stop), target: s.target ? rd(s.target) : null, rr: s.target ? 2 : 0, inZone: true, lot: LOT,
            stopPips: Math.round(s.risk / 0.1), targetPips: s.target ? Math.round(2 * s.risk / 0.1) : 0 },
          action: { done: false, why: `${NAMES[g.kind]}, демо` }, result: { res: 'open', fillAt: s.at },
        });
        break;
      }
      journal[g.key] = start;
    } catch (e) { report(g.kind, e); fails.push(`${NAMES[g.kind]}: ${e.message}`); }
  }
  journal.events.push(...added);
  if (fails.length) console.log('Не проверены:', fails.join('; '));
  return added;
}

module.exports = { h4Run, toH4, prep, signal, judge, series };
