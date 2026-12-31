// Календарь новостей Forex Factory (бесплатный JSON-фид faireconomy). Сайт сам его не достаёт (CORS) —
// агент кладёт копию в agent/data/news.json, не чаще раза в 30 минут.
'use strict';
const fs = require('fs'), path = require('path');
const URL_ = 'https://nfs.faireconomy.media/ff_calendar_thisweek.json';
async function newsScan(dir) {
  const f = path.join(dir, 'news.json');
  // Смотрим дату внутри файла: время самого файла после git clone всегда «сейчас»
  let age = NaN;
  try { age = Date.now() - Date.parse(JSON.parse(fs.readFileSync(f, 'utf8')).at); } catch (e) { /* файла ещё нет или он битый */ }
  if (age >= 0 && age < 30 * 6e4) return 'свежие';
  const r = await fetch(URL_, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('news ' + r.status);
  const j = await r.json();
  if (!Array.isArray(j) || !j.length) throw new Error('news: пустой ответ');
  const items = j.map(x => ({ t: Date.parse(x.date), title: x.title, cur: x.country, imp: x.impact, fc: x.forecast || '', prev: x.previous || '' }))
    .filter(x => x.t > 0).sort((a, b) => a.t - b.t);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), items }) + '\n');
  return items.length + ' событий';
}
module.exports = { newsScan };
