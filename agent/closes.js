// Ручные закрытия владельца: одинаковы у бота, на телефоне и на компьютере.
//   • agent/closed.json — закрытия, записанные в репозитории (цена известна);
//   • заявка на GitHub (issue) «Закрыть сделку <номер> по <цена>»: её создаёт кнопка на сайте. Считаются только заявки владельца репозитория,
//     время берём у GitHub. Цену сверяем со свечой: за её пределы она выйти не может. Ключей и паролей нет.
// Если стоп или тейк сработал раньше заявки, остаётся итог бота.
'use strict';
const { candles } = require('./feed.js');
const REPO = 'diyorismatullayev51-creator/Monvy', OWNER = REPO.split('/')[0], DAY = 864e5, M5 = 3e5;
const TITLE = /^(?:Закрыть|Отменить) сделку (\S+)(?: по (\d+(?:\.\d+)?))?$/;
const DONE = new Set(['tp', 'sl', 'be', 'cancel']);
const ekey = e => e.id || (e.at + '|' + (e.sym || 'XAUUSD'));

function parse(list) {
  return list.filter(x => x && !x.pull_request && x.user && x.user.login === OWNER && TITLE.test(String(x.title).trim())).map(x => {
    const m = TITLE.exec(x.title.trim()); return { key: m[1], px: m[2] ? +m[2] : null, at: Date.parse(x.created_at) };
  }).sort((a, b) => a.at - b.at);
}
async function issues(now = Date.now(), token = process.env.GITHUB_TOKEN) {
  const url = `https://api.github.com/repos/${REPO}/issues?state=all&creator=${OWNER}&per_page=100&since=${new Date(now - 7 * DAY).toISOString()}`;
  const ask = t => fetch(url, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'monvy-agent', ...(t ? { authorization: 'Bearer ' + t } : {}) }, signal: AbortSignal.timeout(10e3) });
  let r = await ask(token); if (!r.ok && token) r = await ask('');
  if (!r.ok) throw new Error('GitHub: HTTP ' + r.status);
  return parse(await r.json());
}

// Меняет journal.events. Вызывать, когда итоги сделок уже досчитаны. Возвращает закрытые сейчас
async function apply(journal, list, now = Date.now(), get = candles) {
  const out = [];
  for (const c of list) {
    const e = journal.events.find(x => x.trade && ekey(x) === c.key), r = e && e.result || {};
    if (!e || r.manual || r.res === 'dup' || !(c.at > Date.parse(e.at)) || c.at > now || (DONE.has(r.res) && r.closedAt <= c.at)) continue;
    let res = { res: 'cancel', closedAt: c.at, manual: true };
    if (r.fillAt && r.fillAt <= c.at) {
      const t = e.trade; let px = c.px;
      if (!c.sure) {
        const b = (await get('5m', { from: c.at - 4 * DAY, to: c.at }, e.src || 'binance')).bars.filter(x => x.t <= c.at).slice(-2);
        if (!b.length) throw new Error('нет свечей для закрытия ' + c.key);
        px = px === null ? b[b.length - 1].close : Math.min(Math.max(...b.map(x => x.high)), Math.max(Math.min(...b.map(x => x.low)), px));
      }
      const m = +((px - t.entry) * (t.side === 'BUY' ? 1 : -1)).toFixed(2);
      res = { res: m > 0 ? 'tp' : m < 0 ? 'sl' : 'be', closedAt: c.at, fillAt: r.fillAt, pips: Math.round(m / 0.1), r: +(m / Math.abs(t.entry - t.stop)).toFixed(2), move: m, px: +px.toFixed(2), manual: true };
    }
    if (DONE.has(r.res)) e.fixes = [...(e.fixes || []), { at: new Date(now).toISOString(), why: 'владелец закрыл сделку раньше', was: r }];   // без записи guard.js вернёт прежний итог
    e.result = res; out.push(e);
  }
  return out;
}
module.exports = { parse, issues, apply };
