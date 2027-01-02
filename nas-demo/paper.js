#!/usr/bin/env node
'use strict';
// Бумажное наблюдение NAS100. Ничего не покупает и не продаёт, к брокеру не подключается.
//   node nas-demo/paper.js check            одна проверка данных, журнал не меняется
//   node nas-demo/paper.js start --enable   запуск (без --enable не стартует)
//   node nas-demo/paper.js stop             остановка из другого окна
//   node nas-demo/paper.js status           что в журнале
//   node nas-demo/paper.js export           файл для сайта: nas-demo/local/nas-demo.json
const fs = require('fs'), path = require('path');
const C = require('./config.js'), E = require('./engine.js'), { Feed } = require('./feed.js'), { manage, onCandle, outcome } = require('./core.js');

/* Журнал: одна строка на одну обработанную свечу, вместе со всеми её событиями. Строка либо записана целиком,
   либо отброшена при чтении, поэтому после перезапуска свеча не обрабатывается второй раз. */
class Journal {
  constructor(file) { this.file = file; }
  read() {
    if (!fs.existsSync(this.file)) return [];
    return fs.readFileSync(this.file, 'utf8').split('\n').flatMap(s => { try { const j = JSON.parse(s); return j && j.at ? [j] : []; } catch { return []; } });
  }
  add(row) { fs.appendFileSync(this.file, '\n' + JSON.stringify(row)); }   // перевод строки впереди отделяет запись от оборванной
  state() {
    const s = { candle: 0, managed: 0, pos: null, used: new Set(), trades: [], events: [] };
    for (const r of this.read()) {
      if (r.candle) s.candle = Math.max(s.candle, r.candle);
      if (r.managed) s.managed = Math.max(s.managed, r.managed);
      for (const e of r.events || []) { s.events.push(e); if (e.type === 'signal') s.used.add(e.id); }
      if ('pos' in r) { s.pos = r.pos && (r.pos.status === 'open' || r.pos.status === 'pending') ? r.pos : null; if (r.pos && !s.pos) s.trades.push(r.pos); }
    }
    return s;
  }
}
async function history(f, now) {
  const m15 = await f.candles(C.tf, now - 40 * C.day, now), h4 = await f.candles(C.htf, now - 200 * C.day, now), d1 = await f.candles(C.day, now - 90 * C.day, now);
  return { m15, h4, d1 };
}
async function pass(J, f, clock = Date.now) {
  let st = J.state();
  if (st.pos) {
    const now = clock(), row = manage(st, await f.candles(6e4, Math.max(st.managed, st.pos.at) - 6e4, now), now);
    if (row) { J.add(row); st = J.state(); }
  }
  const slot = Math.floor(clock() / C.tf) * C.tf - C.tf;
  if (slot <= st.candle) return st;
  const last = (await f.candles(C.tf, slot - 4 * C.tf, clock())).at(-1);
  if (!last || last.t <= st.candle) return st;             // рынок закрыт: новых свечей нет
  const D = await history(f, clock()), tick = await f.tick(), row = onCandle(st, D, tick, clock());
  if (row) J.add(row);
  return J.state();
}

function report(J, running, now = Date.now()) {
  const s = J.state(), rows = J.read();
  return { kind: 'monvy-nas-demo', version: 1, symbol: C.symbol, exportedAt: now, startedAt: rows.length ? rows[0].at : null, running, lastCandle: s.candle || null,
    costs: { spread: C.spread, slip: C.slip }, position: s.pos, trades: s.trades.map(outcome), stats: E.stats(s.trades) };
}

function files(dir) { return { log: path.join(dir, 'journal.jsonl'), lock: path.join(dir, 'paper.lock'), stop: path.join(dir, 'paper.stop'), out: path.join(dir, 'nas-demo.json') }; }
const alive = lock => { try { const pid = +fs.readFileSync(lock, 'utf8'); process.kill(pid, 0); return pid; } catch (e) { return e.code === 'EPERM' ? -1 : 0; } };
const say = s => console.log(new Date().toISOString().slice(11, 19), s);

async function main(cmd, flag, dir = path.join(__dirname, 'local')) {
  const F = files(dir); fs.mkdirSync(dir, { recursive: true }); const J = new Journal(F.log);
  if (cmd === 'check') {
    const f = new Feed();
    try {
      const now = Date.now(), D = await history(f, now), t = await f.tick(), b = D.m15.at(-1), r = E.decide(D.m15, D.h4, D.d1, b.t + C.tf, C);
      console.log(`Свечи: M15 ${D.m15.length}, H4 ${D.h4.length}, D1 ${D.d1.length}`);
      console.log(`Последний тик ${t ? t.p + ', ' + Math.round((Date.now() - t.t) / 1000) + ' с назад' : 'не пришёл'}`);
      console.log('На последней закрытой M15:', r.signal ? `${r.signal.dir > 0 ? 'BUY' : 'SELL'} ${r.signal.entry.toFixed(2)}, стоп ${r.signal.stop.toFixed(2)}, тейк ${r.signal.target.toFixed(2)}` : r.why);
      console.log('Журнал не изменён.');
    } finally { f.close(); }
    return;
  }
  if (cmd === 'stop') { if (!alive(F.lock)) return console.log('Демо не запущено.'); fs.writeFileSync(F.stop, ''); return console.log('Останавливаю, это займёт до 30 секунд.'); }
  if (cmd === 'status') { const r = report(J, !!alive(F.lock)); return console.log(r.running ? 'Демо работает.' : 'Демо не запущено.', r.startedAt ? JSON.stringify(r.stats) : 'Журнала нет.', r.position ? 'Есть открытая запись.' : ''); }
  if (cmd === 'export') { if (!J.read().length) return console.log('Журнала нет, выгружать нечего.'); fs.writeFileSync(F.out, JSON.stringify(report(J, !!alive(F.lock)), null, 1)); return console.log('Готово:', F.out); }
  if (cmd !== 'start') return console.log('Команды: check, start --enable, stop, status, export');
  if (flag !== '--enable') return console.log('Демо выключено. Для запуска: node nas-demo/paper.js start --enable');
  if (alive(F.lock)) return console.log('Демо уже запущено.');
  fs.rmSync(F.lock, { force: true }); fs.rmSync(F.stop, { force: true });
  fs.writeFileSync(F.lock, String(process.pid), { flag: 'wx' });
  let on = true; const off = () => { on = false; }; process.on('SIGINT', off); process.on('SIGTERM', off);
  if (!J.read().length) J.add({ at: Date.now(), events: [] });
  say('Бумажное наблюдение NAS100 запущено. Остановить: Ctrl+C или node nas-demo/paper.js stop');
  let seen = J.state().events.length, f = new Feed();
  try {
    while (on && !fs.existsSync(F.stop)) {
      try { const s = await pass(J, f); s.events.slice(seen).forEach(e => say(`${e.type} ${e.side} ${e.entry.toFixed(2)} ${e.why || e.res || ''}`)); seen = s.events.length; }
      catch (e) { say('Данные недоступны, входов нет: ' + e.message); f.close(); f = new Feed(); }
      for (let i = 0; i < 20 && on && !fs.existsSync(F.stop); i++) await new Promise(r => setTimeout(r, 1000));
    }
  } finally { f.close(); fs.rmSync(F.lock, { force: true }); fs.rmSync(F.stop, { force: true }); }
  say('Остановлено.');
}
if (require.main === module) main(process.argv[2], process.argv[3]).catch(e => { console.error('Ошибка:', e.message); process.exitCode = 1; });
module.exports = { Journal, manage, onCandle, pass, report, main };
