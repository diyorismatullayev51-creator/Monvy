// BANK ENTRY 1h по золоту XAUUSD (с 01.01.2027) — только демо-учёт, ордеров брокеру не шлёт. Правила — site/bank-rule.js.
// Цены — Deriv frxXAUUSD (публичный поток, без ключа), а не Binance PAXG: на них стратегия и проверялась. Нет цен Deriv — нет и сигнала, подмены нет.
// История 16.01–31.12.2026, лот 0.01, с расходом ~0.4 $ на сделку: 148 сделок, 45% в плюс, PF 1.43, +38.6R (≈ +174 $), просадка 7.5R (≈ 34 $).
// Подбор по август: 110 сделок, PF 1.34; отложенные сентябрь–декабрь: 38 сделок, PF 1.75. Вариант выбран из 20, сделок мало — удачу исключить нельзя.
// Метка h4: true — «свои правила»: без безубытка и цели дня, как у 4h и EMA. Одна сделка за раз.
'use strict';
const R = require('../site/bank-rule.js');
const { marketClosed } = require('./market.js');

const URL = 'wss://api.derivws.com/trading/v1/options/ws/public', SYMBOL = 'frxXAUUSD';
const LOT = 0.01, LATE = 30 * 6e4;           // сигнал старше 30 минут пропускаем: цена могла уйти
const DAYS = 12 * 864e5;                     // истории хватает на прошлый день даже после праздников
const sleep = ms => new Promise(r => setTimeout(r, ms));
const isOpen = e => !e.result || e.result.res === 'open';

// Одна страница свечей Deriv [from, now]
function page(ms, from, now, { WS = globalThis.WebSocket, timeout = 12e3 } = {}) {
  return new Promise((ok, no) => {
    if (!WS) return no(new Error('нужен Node.js 22'));
    const ws = new WS(URL), stop = (f, v) => { clearTimeout(t); ws.onclose = ws.onerror = ws.onmessage = null; try { ws.close(); } catch (e) { /* уже закрыт */ } f(v); };
    const t = setTimeout(() => stop(no, new Error('Deriv не ответил')), timeout);
    ws.onerror = ws.onclose = () => stop(no, new Error('нет связи с Deriv'));
    ws.onopen = () => ws.send(JSON.stringify({ ticks_history: SYMBOL, style: 'candles', granularity: ms / 1000, start: Math.floor(from / 1000), end: Math.floor(now / 1000), count: 1400, adjust_start_time: 1, req_id: 1 }));
    ws.onmessage = m => {
      let j; try { j = JSON.parse(m.data); } catch (e) { return; }
      if (j.error) return stop(no, new Error('Deriv: ' + (j.error.message || j.error.code)));
      if (!Array.isArray(j.candles)) return;
      if (j.echo_req && j.echo_req.ticks_history !== SYMBOL) return stop(no, new Error('Deriv ответил по другому символу'));
      stop(ok, R.clean(j.candles.map(c => ({ t: +c.epoch * 1000, open: +c.open, high: +c.high, low: +c.low, close: +c.close })), ms).filter(b => b.t >= from && b.t <= now));
    };
  });
}
async function load(ms, from, now, opt = {}) {
  for (let n = 0; ; n++) try { return await page(ms, from, now, opt); }
  catch (e) { if (n >= 1) throw e; await sleep(opt.retry ?? (/rate/i.test(e.message) ? 12e3 : 2e3)); }
}
// Мельче свечи — точнее порядок «стоп или тейк»; страница Deriv — не больше 1400 свечей
const fine = age => age < 20 * 36e5 ? 6e4 : age < 4 * 864e5 ? 3e5 : age < 14 * 864e5 ? 9e5 : 36e5;

// Итог: стоп раньше тейка, если оба в одной свече; разрыв за стоп — по открытию свечи
function judge(ev, bars) {
  const t = ev.trade, d = t.side === 'BUY' ? 1 : -1, at = Date.parse(ev.at), risk = Math.abs(t.entry - t.stop);
  const end = (px, x, why) => { const m = +((px - t.entry) * d).toFixed(2);
    return { res: m > 0 ? 'tp' : 'sl', closedAt: x.t, fillAt: at, pips: Math.round(m / 0.1), r: +(m / risk).toFixed(2), move: m, px: +px.toFixed(2), why }; };
  for (const x of bars) {
    if (x.t < at) continue;
    if (d > 0 ? x.low <= t.stop : x.high >= t.stop) return end(d > 0 ? Math.min(t.stop, x.open) : Math.max(t.stop, x.open), x, 'stop');
    if (d > 0 ? x.high >= t.target : x.low <= t.target) return end(t.target, x, 'target');
  }
  return { res: 'open', fillAt: at };
}

// Меняет journal.events и journal.bank.bar (какой час уже проверен)
async function bankRun(journal, now = Date.now(), get = load) {
  const open = journal.events.filter(e => e.origin === 'bank' && e.trade && isOpen(e)), hour = Math.floor(now / R.H1) * R.H1;
  for (const e of open) { const at = Date.parse(e.at); e.result = judge(e, await get(fine(now - at), at, now)); }
  if (marketClosed(now) || (journal.bank && journal.bank.bar === hour)) return [];
  if (now - hour > LATE) return [];                                          // час начался давно — ждём следующий
  const b = R.hours(await get(9e5, Math.floor((now - DAYS) / R.D1) * R.D1, now)), i = b.length - 2;
  if (!b.length || b[b.length - 1].t !== hour) return [];                    // новой часовой свечи ещё нет (перерыв или задержка) — проверим в следующий раз
  journal.bank = { bar: hour };
  const s = R.signal(b, i), id = s && `bank-1h-${s.at}`;
  // Одна сделка за раз: прошлая ещё идёт или закрылась уже после закрытия сигнальной свечи
  if (!s || journal.events.some(e => e.id === id || (e.origin === 'bank' && e.trade && (isOpen(e) || e.result.closedAt >= s.at)))) return [];
  const rd = x => +x.toFixed(2), ev = {
    id, at: new Date(s.at).toISOString(), sym: 'XAUUSD', origin: 'bank', strat: 'bank', h4: true, tf: '1h', src: 'deriv',
    head: `${s.d > 0 ? 'LONG' : 'SHORT'} · BANK ENTRY (1h)`,
    trade: { side: s.d > 0 ? 'BUY' : 'SELL', entry: rd(s.entry), stop: rd(s.stop), target: rd(s.target), rr: R.RR, inZone: true, lot: LOT, stopPips: Math.round(R.STOP / 0.1), targetPips: Math.round(R.STOP * R.RR / 0.1) },
    action: { done: false, why: 'BANK ENTRY (1h), демо' }, result: { res: 'open', fillAt: s.at },
  };
  journal.events.push(ev);
  return [ev];
}
module.exports = { bankRun, judge, load, fine, SYMBOL };
