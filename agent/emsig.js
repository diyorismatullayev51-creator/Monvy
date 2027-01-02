// BANK ENTRY, вход EM 4h (модели SN и X3 Third) по золоту XAUUSD (с 02.01.2027) — только демо-учёт, ордеров брокеру не шлёт. Правила — site/em-rule.js, цены Deriv.
// Включена по решению владельца, чтобы проверить вживую. История с расходом 0.4 $ на сделку: 2023–2025 (PAXG) — 114 сделок, 41% в плюс, +21R;
// 2026 (XAUUSD Deriv) — 41 сделка, 34% в плюс, −3R. Вариант лучший из многих, преимущество не доказано.
// Метка h4: true — «свои правила»: без безубытка и цели дня. На сайте это часть BANK ENTRY. Одна сделка EM за раз, вход 1h (banksig.js) ведётся отдельно. Выключить: MONVY_EM=0
'use strict';
const L = require('../site/liq-rule.js'), R = require('../site/em-rule.js'), { judge, load, fine } = require('./banksig.js');
const { marketClosed } = require('./market.js');
const LOT = 0.01, LATE = 30 * 6e4;           // сигнал старше 30 минут пропускаем: цена могла уйти
const isOpen = e => !e.result || e.result.res === 'open', rd = x => +x.toFixed(2);

// Меняет journal.events и journal.em.bar (какая 4h уже проверена)
async function emRun(journal, now = Date.now(), get = load) {
  const mine = journal.events.filter(e => e.origin === 'em' && e.trade), slot = Math.floor(now / R.H4) * R.H4;
  for (const e of mine.filter(isOpen)) { const at = Date.parse(e.at); e.result = judge(e, await get(fine(now - at), at, now)); }
  if (marketClosed(now) || now - slot > LATE || (journal.em && journal.em.bar === slot)) return [];
  const b = (await get(R.M15, L.from(now).m15, now)).filter(x => !marketClosed(x.t)), n = b.find(x => x.t === slot);
  if (!n) return [];                                                         // новой 15m ещё нет (перерыв или задержка) — проверим в следующий раз
  const h4 = L.agg(b.filter(x => x.t < slot), R.H4);
  if (h4.length < 6) throw new Error('мало истории 4h');
  journal.em = { bar: slot };
  const s = R.signal(h4, h4.length - 1, n), id = s && `em-4h-${s.at}`;
  // Одна сделка за раз: прошлая ещё идёт или закрылась уже после закрытия сигнальной свечи
  if (!s || mine.some(e => e.id === id || isOpen(e) || e.result.closedAt >= s.at)) return [];
  const name = s.kind === 'sn' ? 'SN' : 'X3 Third', ev = {
    id, at: new Date(s.at).toISOString(), sym: 'XAUUSD', origin: 'em', strat: 'em', h4: true, tf: '4h', src: 'deriv',
    head: `${s.d > 0 ? 'LONG' : 'SHORT'} · BANK ENTRY ${name} (4h)`,
    trade: { side: s.d > 0 ? 'BUY' : 'SELL', entry: rd(s.entry), stop: rd(s.stop), target: rd(s.target), rr: R.RR, inZone: true, lot: LOT, stopPips: Math.round(s.risk / 0.1), targetPips: Math.round(s.risk * R.RR / 0.1) },
    action: { done: false, why: `BANK ENTRY EM ${name} (4h), демо` }, result: { res: 'open', fillAt: s.at },
  };
  journal.events.push(ev);
  return [ev];
}
module.exports = { emRun };
