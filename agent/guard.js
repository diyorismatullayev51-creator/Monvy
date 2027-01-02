#!/usr/bin/env node
// Защита журнала перед сохранением (вызывает cloud.sh): node agent/guard.js <старый journal.json> <новый journal.json>
//   • один сигнал, записанный дважды в пределах одной проверки, остаётся один раз;
//   • повреждённый журнал или внезапная потеря записей не сохраняются — в облаке остаётся прошлая версия.
//   • готовый итог, вход, стоп и тейк старой сделки не меняются, сделка не исчезает: прошлая запись возвращается на место.
//     Согласованная правка проходит, только если в сделке добавлена запись fixes: [{ at, why, was }] — так видна история правок.
'use strict';
const fs = require('fs');
const WINDOW = 4 * 60e3;       // меньше шага проверки: повторный сигнал на следующей проверке решают правила бота
const same = (a, b) => (a.id && a.id === b.id) || (!!a.trade && !!b.trade && (a.origin || '') === (b.origin || '') && (a.tf || '') === (b.tf || '') &&
  (a.sym || 'XAUUSD') === (b.sym || 'XAUUSD') && a.trade.side === b.trade.side && a.trade.entry === b.trade.entry && Math.abs(Date.parse(a.at) - Date.parse(b.at)) < WINDOW);

function dedupe(events) {
  const kept = [];
  for (const e of events) if (!kept.some(k => same(k, e))) kept.push(e);
  return kept;
}
function check(oldJ, newJ) {
  if (!newJ || !Array.isArray(newJ.events) || !newJ.days) return 'новый журнал повреждён';
  if (oldJ && oldJ.events.length > 20 && newJ.events.length < oldJ.events.length * 0.8) return `пропали записи: было ${oldJ.events.length}, стало ${newJ.events.length}`;
  return '';
}
// Возвращает, что пришлось вернуть. Меняет newJ.events
const DONE = new Set(['tp', 'sl', 'be', 'cancel']), DAY = 864e5;
const key = e => e.id || [e.at, e.sym || 'XAUUSD', e.src || '', e.origin || '', e.tf || ''].join('|');
function protect(oldJ, newJ, now = Date.now()) {
  const back = [], now_ = new Map(newJ.events.filter(e => e.trade).map(e => [key(e), e]));
  for (const o of oldJ ? oldJ.events : []) {
    if (!o.trade) continue;
    const e = now_.get(key(o)), r = o.result && o.result.res;
    if (!e) { newJ.events.push(o); back.push(`${key(o)}: сделка пропала`); continue; }
    if ((e.fixes || []).length > (o.fixes || []).length) continue;
    if (JSON.stringify(e.trade) !== JSON.stringify(o.trade)) { e.trade = o.trade; back.push(`${key(o)}: изменён вход`); }
    const done = DONE.has(r) || (r === 'dup' && now - Date.parse(o.at) > DAY);      // «повтор» бот может пересмотреть в первые сутки
    if (done && JSON.stringify(e.result) !== JSON.stringify(o.result)) { back.push(`${key(o)}: ${r} → ${e.result && e.result.res}`); e.result = o.result; }
  }
  if (back.length) newJ.events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return back;
}
module.exports = { dedupe, check, protect };

if (require.main === module) {
  const [, , was, file] = process.argv, read = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };
  const oldRaw = read(was), oldJ = oldRaw && Array.isArray(oldRaw.events) ? oldRaw : null, newJ = read(file), bad = check(oldJ, newJ);
  if (!oldJ && fs.existsSync(was) && fs.statSync(was).size) { console.error('Журнал не сохранён: прошлая версия не читается, нужна проверка вручную'); process.exit(1); }
  if (bad) { console.error('Журнал не сохранён: ' + bad); process.exit(1); }
  const back = protect(oldJ, newJ), kept = dedupe(newJ.events), n = newJ.events.length - kept.length;
  if (back.length) console.log('Возвращены старые итоги: ' + back.join('; '));
  if (n) console.log('Убрано повторов сигнала: ' + n);
  if (n || back.length) { newJ.events = kept; fs.writeFileSync(file, JSON.stringify(newJ, null, 2) + '\n'); }
}
