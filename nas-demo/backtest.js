#!/usr/bin/env node
'use strict';
// node nas-demo/backtest.js load      скачать историю в nas-demo/local
// node nas-demo/backtest.js dev       сравнить пределы стопа, только участок разработки
// node nas-demo/backtest.js report    итог с выбранными параметрами на обоих участках, пишет nas-demo/report.json
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const C0 = require('./config.js'), E = require('./engine.js'), { Feed } = require('./feed.js');
const DIR = path.join(__dirname, 'local'), FILE = path.join(DIR, 'history.json'), day = t => new Date(t).toISOString().slice(0, 10);

function run(H, C, from, to, fine) {
  const { m15, h4, d1 } = H, out = [], used = new Set(); let p = null;
  for (let i = 0; i < m15.length; i++) {
    const x = m15[i], at = x.t + C.tf;
    if (at > to) break;
    if (p) { E.step(p, x, C.tf, C, fine); if (p.status === 'closed' || p.status === 'cancel') p = null; }
    if (p || at < from) continue;
    const next = m15[i + 1];
    if (!next || next.t !== at || next.t + C.tf > to) continue;        // рынок закрыт или край участка: новых входов нет
    const { signal } = E.decide(m15, h4, d1, at, C);
    if (!signal || used.has(signal.id)) continue;
    used.add(signal.id);
    p = E.place(signal, next.open, at, C); out.push(p);
    if (p.status === 'cancel') p = null;
  }
  return out;
}

async function load() {
  const f = new Feed(), to = Date.now(), from = to - 400 * 864e5, H = { at: to };
  for (const [k, tf] of [['d1', 864e5], ['h4', 144e5], ['m15', 9e5]]) { H[k] = await f.candles(tf, from, to); console.log(k, H[k].length, day(H[k][0].t), '…', day(H[k].at(-1).t)); }
  f.close(); H.m1 = {}; fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(H));
}

// Мелкие свечи нужны только там, где внутри M15 задето несколько уровней: сначала собираем список, потом догружаем
async function withFine(H, job) {
  for (let k = 0; k < 6; k++) {
    const need = new Set(), res = job(x => { if (!(x.t in H.m1)) need.add(x.t); return H.m1[x.t]; });
    if (!need.size) return res;
    const f = new Feed({ pause: 0 });
    for (const t of need) H.m1[t] = (await f.candles(6e4, t, t + 9e5)).filter(b => b.t < t + 9e5);
    f.close(); fs.writeFileSync(FILE, JSON.stringify(H));
  }
  throw new Error('не удалось догрузить M1');
}
const line = (n, s) => console.log(`${n.padEnd(34)} сделок ${s.n} · в плюс ${s.winPct ?? '–'}% · средний ${s.avgR ?? '–'}R · итог ${s.totalR}R · просадка ${s.maxDD}R · PF ${s.pf ?? '–'}`);

async function main(cmd) {
  if (cmd === 'load') return load();
  if (cmd !== 'dev' && cmd !== 'report') return console.log('Команды: load, dev, report');
  if (!fs.existsSync(FILE)) throw new Error('Сначала: node nas-demo/backtest.js load');
  const H = JSON.parse(fs.readFileSync(FILE)), split = Date.parse(C0.split + 'T00:00:00Z'), last = H.m15.at(-1).t + C0.tf;
  const first = Math.max(H.m15[Math.min(C0.bars, H.m15.length - 1)].t, H.h4[C0.minHtf - 1].t + C0.htf);
  console.log(`OTC_NDX, решения с ${day(first)}, разработка до ${C0.split}, история до ${new Date(last).toISOString().slice(0, 16)} UTC`);
  if (cmd === 'dev') {
    for (const maxStopAtr of [2, 3, 0]) line(maxStopAtr ? `стоп до ${maxStopAtr} ATR` : 'стоп без предела', E.stats(await withFine(H, f => run(H, { ...C0, maxStopAtr }, first, split, f))));
    return;
  }
  const parts = {};
  for (const [name, a, b] of [['разработка', first, split], ['контроль', split, last]]) {
    parts[name] = { from: day(a), to: day(b), costs: [] };
    for (const [spread, slip] of [[0, 0], [0.5, 0.5], [C0.spread, C0.slip], [4, 2]]) {
      const t = await withFine(H, f => run(H, { ...C0, spread, slip }, a, b, f)), s = E.stats(t);
      line(`${name} · спред ${spread}, проск. ${slip}`, s);
      parts[name].costs.push({ spread, slip, ...s, signals: t.length, cancelled: t.filter(x => x.status === 'cancel').length, unfinished: t.filter(x => x.status === 'open' || x.status === 'pending').length,
        byM1: t.filter(x => x.fine).length, worstCase: t.filter(x => x.guess).length });
      if (spread === C0.spread && slip === C0.slip) parts[name].trades = t.map(x => ({ at: new Date(x.at).toISOString(), side: x.dir > 0 ? 'BUY' : 'SELL', entry: +x.entry.toFixed(2), stop: +x.stop.toFixed(2), target: +x.target.toFixed(2), status: x.status, res: x.res, r: x.r === undefined ? undefined : +x.r.toFixed(3) }));
    }
  }
  const src = JSON.stringify([H.m15, H.h4, H.d1]);
  fs.writeFileSync(path.join(__dirname, 'report.json'), JSON.stringify({ kind: 'backtest', symbol: C0.symbol, source: 'Deriv public API', loaded: new Date(H.at).toISOString(), sha256: crypto.createHash('sha256').update(src).digest('hex'),
    candles: { M15: [H.m15.length, day(H.m15[0].t), day(H.m15.at(-1).t)], H4: [H.h4.length, day(H.h4[0].t), day(H.h4.at(-1).t)], D1: [H.d1.length, day(H.d1[0].t), day(H.d1.at(-1).t)] }, config: C0, parts }, null, 1) + '\n');
}
if (require.main === module) main(process.argv[2]).catch(e => { console.error('Ошибка:', e.message); process.exitCode = 1; });
module.exports = { run };
