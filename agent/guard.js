#!/usr/bin/env node
// Защита журнала перед сохранением (вызывает cloud.sh): node agent/guard.js <старый journal.json> <новый journal.json>
//   • один сигнал, записанный дважды в пределах одной проверки, остаётся один раз;
//   • повреждённый журнал или внезапная потеря записей не сохраняются — в облаке остаётся прошлая версия.
// Стратегии и итоги сделок не меняет.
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
module.exports = { dedupe, check };

if (require.main === module) {
  const [, , was, file] = process.argv, read = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };
  const oldRaw = read(was), oldJ = oldRaw && Array.isArray(oldRaw.events) ? oldRaw : null, newJ = read(file), bad = check(oldJ, newJ);
  if (!oldJ && fs.existsSync(was) && fs.statSync(was).size) { console.error('Журнал не сохранён: прошлая версия не читается, нужна проверка вручную'); process.exit(1); }
  if (bad) { console.error('Журнал не сохранён: ' + bad); process.exit(1); }
  const kept = dedupe(newJ.events), n = newJ.events.length - kept.length;
  if (n) { newJ.events = kept; fs.writeFileSync(file, JSON.stringify(newJ, null, 2) + '\n'); console.log('Убрано повторов сигнала: ' + n); }
}
