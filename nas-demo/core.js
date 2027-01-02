'use strict';
// Чистая логика бумажного режима: без файлов, процессов и сети. Один код для локального запуска и для облака.
const C = require('./config.js'), E = require('./engine.js');

const ev = (type, p, at, more) => ({ type, id: p.id, at, side: p.dir > 0 ? 'BUY' : 'SELL', entry: p.entry, stop: p.stop, target: p.target, ...more });

// Прогоняем открытую позицию по закрытым M1. Если в одной M1 задето два уровня, считается стоп.
function manage(st, m1, now) {
  if (!st.pos) return null;
  const pos = { ...st.pos }, events = []; let managed = st.managed;
  for (const x of m1) {
    if (x.t < Math.max(st.managed, pos.at) || x.t + 6e4 > now) continue;
    const was = pos.status; E.step(pos, x, 6e4, C, null); managed = x.t + 6e4;
    if (was === 'pending' && pos.status !== 'pending' && pos.status !== 'cancel') events.push(ev('open', pos, pos.openAt, { fill: pos.fill }));
    if (pos.status === 'cancel') events.push(ev('cancel', pos, pos.closeAt, { why: pos.why }));
    if (pos.status === 'closed') events.push(ev('close', pos, pos.closeAt, { res: pos.res, exit: pos.exit, r: +pos.r.toFixed(3) }));
    if (pos.status === 'cancel' || pos.status === 'closed') break;
  }
  return managed > st.managed ? { at: now, managed, events, pos } : null;
}

// Новая закрытая M15. Каждая свеча обрабатывается один раз; устаревшие данные дают запись о пропуске, но не вход.
function onCandle(st, D, tick, now, analyze) {
  const b = D.m15.at(-1); if (!b || b.t <= st.candle) return null;
  const at = b.t + C.tf, row = { at: now, candle: b.t, events: [] };
  if (st.pos) return row;
  const why = now - at > C.candleAge ? 'свеча устарела' : !tick || now - tick.t > C.tickAge || tick.t < at ? 'нет свежего тика' : '';
  const { signal } = E.decide(D.m15, D.h4, D.d1, at, C, analyze);
  if (!signal || st.used.has(signal.id)) return row;
  if (why) { row.events.push(ev('skip', signal, now, { why })); return row; }
  const pos = E.place(signal, tick.p, now, C);
  row.events.push(ev('signal', signal, now, { rr: signal.rr }));
  if (pos.status === 'open') row.events.push(ev('open', pos, now, { fill: pos.fill }));
  if (pos.status === 'cancel') row.events.push(ev('cancel', pos, now, { why: pos.why }));
  row.pos = pos; row.managed = Math.ceil(now / 6e4) * 6e4;   // текущую минуту не разбираем: её начало было до входа
  return row;
}

// Что из сделки попадает в отчёт
const outcome = ({ id, dir, at, entry, stop, target, status, why, res, fill, exit, openAt, closeAt, r }) => ({ id, dir, at, entry, stop, target, status, why, res, fill, exit, openAt, closeAt, r });
module.exports = { manage, onCandle, outcome };
