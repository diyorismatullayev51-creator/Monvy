// ICT Liquidity 15m по золоту XAUUSD (с 02.01.2027) — только демо-учёт, ордеров брокеру не шлёт. Правила — site/liq-rule.js, цены Deriv, как у BANK ENTRY.
// Включена по решению владельца, чтобы проверить вживую. История со стопом 10 $, тейком 10 $ и расходом 0.4 $ на сделку:
// 2026 (XAUUSD Deriv) — 18 сделок, 61% в плюс, +3.3R; 2023–2025 (PAXG) — 26 сделок, −11R. Преимущество не доказано.
// Метка h4: true — «свои правила»: без безубытка и цели дня. Одна сделка за раз. Выключить: MONVY_LIQ=0
'use strict';
const L = require('../site/liq-rule.js'), { judge, load, fine } = require('./banksig.js');
const { marketClosed } = require('./market.js');
const LOT = 0.01, LATE = 14 * 6e4;           // сигнал старше 14 минут пропускаем: цена могла уйти
const isOpen = e => !e.result || e.result.res === 'open', rd = x => +x.toFixed(2);

// Меняет journal.events и journal.liq.bar (какая 15m уже проверена)
async function liqRun(journal, now = Date.now(), get = load) {
  const mine = journal.events.filter(e => e.origin === 'liq' && e.trade), slot = Math.floor(now / L.M15) * L.M15;
  for (const e of mine.filter(isOpen)) { const at = Date.parse(e.at); e.result = judge(e, await get(fine(now - at), at, now)); }
  if (marketClosed(now) || now - slot > LATE || (journal.liq && journal.liq.bar === slot)) return [];
  const f = L.from(now), shut = x => !marketClosed(x.t);
  const b = (await get(L.M15, f.m15, now)).filter(shut);
  if (!b.length || b[b.length - 1].t !== slot) return [];                    // новой 15m ещё нет (перерыв или задержка) — проверим в следующий раз
  const h4 = L.join((await get(L.H1, f.h1, f.m15 - 1)).filter(shut), b);
  if (h4.length < 250) throw new Error('мало истории 4h');
  journal.liq = { bar: slot };
  const s = L.signal(b, h4, b.length - 2), id = s && `liq-15m-${s.at}`;
  // Одна сделка за раз: прошлая ещё идёт или закрылась уже после закрытия сигнальной свечи
  if (!s || mine.some(e => e.id === id || isOpen(e) || e.result.closedAt >= s.at)) return [];
  const ev = {
    id, at: new Date(s.at).toISOString(), sym: 'XAUUSD', origin: 'liq', strat: 'liq', h4: true, tf: '15m', src: 'deriv',
    head: `${s.d > 0 ? 'LONG' : 'SHORT'} · ICT Liquidity (15m)`,
    trade: { side: s.d > 0 ? 'BUY' : 'SELL', entry: rd(s.entry), stop: rd(s.stop), target: rd(s.target), rr: L.RR, inZone: true, lot: LOT, stopPips: Math.round(L.STOP / 0.1), targetPips: Math.round(L.STOP * L.RR / 0.1) },
    action: { done: false, why: 'ICT Liquidity (15m), демо' }, result: { res: 'open', fillAt: s.at },
  };
  journal.events.push(ev);
  return [ev];
}
module.exports = { liqRun };
