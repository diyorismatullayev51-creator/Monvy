// Источник свечей золота для агента.
//   • OANDA (форекс XAU_USD, демо-счёт Practice) — цены почти как в MT5. Включается MONVY_FEED=oanda.
//     Ключ OANDA в код не пишем: его подставляет сетевой прокси облачного окружения (секрет для api-fxpractice.oanda.com)
//     или переменная OANDA_TOKEN на своём сервере.
//   • Binance PAXGUSDT (токен золота) — по умолчанию и как запасной, если OANDA не ответил.
//   • Deriv XAUUSD ('deriv') — ICT 15m, Пробой 4h и EMA 1h с 02.01.2027; CVD остаётся на Binance: ей нужен объём.
// Формат свечи: { t, time, open, high, low, close, vol, buy, n }. У OANDA нет объёма покупок — buy = половина объёма.
'use strict';

const { marketClosed } = require('./market.js');
const BINANCE = 'https://data-api.binance.vision/api/v3', PAXG = 'PAXGUSDT';
const OANDA = process.env.MONVY_OANDA_HOST || 'https://api-fxpractice.oanda.com';
const GRAN = { '1m': 'M1', '5m': 'M5', '15m': 'M15', '1h': 'H1', '4h': 'H4', '1d': 'D' };
const MS = { '1m': 6e4, '5m': 3e5, '15m': 9e5, '1h': 36e5, '4h': 144e5, '1d': 864e5 };
const wantOanda = () => (process.env.MONVY_FEED || '').toLowerCase() === 'oanda';

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function getJSON(url, headers) {
  let err;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers, signal: AbortSignal.timeout(15000) });
      const j = await r.json();
      if (!r.ok) throw new Error(`${r.status} ${JSON.stringify(j).slice(0, 200)}`);
      return j;
    } catch (e) { err = e; await sleep(1500); }
  }
  throw err;
}

// ── Binance ──
const kbar = k => ({ t: k[0], time: k[0] / 1000, open: +k[1], high: +k[2], low: +k[3], close: +k[4], vol: +k[5], buy: +k[9], n: +k[8] });
async function binance(interval, { limit = 1000, from } = {}, sym = PAXG) {
  if (from === undefined) return (await getJSON(`${BINANCE}/klines?symbol=${sym}&interval=${interval}&limit=${limit}`)).map(kbar);
  const out = []; let start = from;
  for (;;) {
    const j = await getJSON(`${BINANCE}/klines?symbol=${sym}&interval=${interval}&limit=1000&startTime=${start}`);
    if (!Array.isArray(j) || !j.length) break;
    j.forEach(k => out.push(kbar(k)));
    start = j[j.length - 1][0] + MS[interval];
    if (j.length < 1000) break;
  }
  return out;
}

// ── OANDA v20 ──
// Свечи с выравниванием дня по UTC (как у Binance), цена — середина между bid и ask.
const obar = c => {
  const t = Date.parse(c.time), v = +c.volume || 0;
  return { t, time: t / 1000, open: +c.mid.o, high: +c.mid.h, low: +c.mid.l, close: +c.mid.c, vol: v, buy: v / 2, n: v };
};
async function oanda(interval, { limit = 1000, from } = {}) {
  const g = GRAN[interval]; if (!g) throw new Error('OANDA: нет ТФ ' + interval);
  const headers = { Authorization: `Bearer ${process.env.OANDA_TOKEN || 'proxy-injects-token'}`, 'Accept-Datetime-Format': 'RFC3339' };
  const base = `${OANDA}/v3/instruments/XAU_USD/candles?price=M&granularity=${g}&dailyAlignment=0&alignmentTimezone=UTC`;
  if (from === undefined) {
    const j = await getJSON(`${base}&count=${Math.min(5000, limit)}`, headers);
    return (j.candles || []).map(obar);
  }
  const out = []; let start = from;
  for (let n = 0; n < 20; n++) {
    const j = await getJSON(`${base}&count=5000&from=${new Date(start).toISOString()}`, headers);
    const cs = j.candles || []; if (!cs.length) break;
    cs.forEach(c => out.push(obar(c)));
    start = Date.parse(cs[cs.length - 1].time) + MS[interval];
    if (cs.length < 5000) break;
  }
  return out;
}

// ── Deriv XAUUSD (без ключа) ── объёма нет; страница не больше 1400 свечей (1700 мест по 15m и старше с выходными и перерывами в неё влезают). Нет ответа — ошибка: подменять цены другим источником нельзя
async function deriv(interval, { from, to = Date.now() }, get = require('./banksig.js').load) {
  const ms = MS[interval], step = (ms < 9e5 ? 1300 : 1700) * ms, out = new Map();
  for (let a = Math.floor(from / ms) * ms; a <= to; a += step) for (const x of await get(ms, a, Math.min(to, a + step - 1))) if (ms === 864e5 || ms === 144e5 || !marketClosed(x.t)) out.set(x.t, x);
  return [...out.values()].sort((p, q) => p.t - q.t);
}

// Свечи: OANDA, если включён, иначе/при ошибке — Binance PAXG. Возвращает { bars, src }.
// Последняя свеча у обоих источников может быть ещё не закрыта.
async function candles(interval, opts = {}, src) {
  if (src === 'deriv') return { bars: await deriv(interval, opts), src };
  // 'binance:BTCUSDT' — другой инструмент Binance (для сделок, добавленных с графика сайта)
  if (src && src.startsWith('binance:')) return { bars: await binance(interval, opts, src.slice(8)), src };
  const want = src || (wantOanda() ? 'oanda' : 'binance');
  if (want === 'oanda') {
    try { return { bars: await oanda(interval, opts), src: 'oanda' }; }
    catch (e) { if (src === 'oanda') throw e; console.error('OANDA не ответил, беру Binance PAXG:', e.message); }
  }
  return { bars: await binance(interval, opts), src: 'binance' };
}

const SRC_NAME = { oanda: 'XAUUSD · OANDA', binance: 'PAXGUSDT · Binance', deriv: 'XAUUSD · Deriv' };
module.exports = { candles, SRC_NAME };
