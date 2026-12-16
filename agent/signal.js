#!/usr/bin/env node
// Облачный агент Monvy: смотрит золото по стратегии из конспекта (тот же анализ, что на сайте)
// и печатает сигнал для MT5. Сам ничего не открывает — это «только сигналы».
//
// Запуск:  node agent/signal.js            — текст для человека
//          node agent/signal.js --json     — то же в JSON
// Стоп по умолчанию — за экстремумом sweep; если он шире MONVY_MAXSL (150 пипсов) — сигнал пропускаем.
// Тейк — ближайшая ликвидность не меньше 1R. Проверено на истории PAXG 15m 2023–2026.
// Фиксированные стоп/тейк — только если задан MONVY_SL (и MONVY_TP1/MONVY_TP2), в пипсах золота (1 пипс = 0.1 $).
//
// Цены: Binance PAXG (токен золота). Он может отличаться от XAUUSD у брокера на 10–20 $,
// поэтому вход, стоп и тейк выдаются ещё и в пипсах от текущей цены — их можно ставить в MT5 как есть.
'use strict';
const path = require('path');
const ICT = require(path.join(__dirname, '..', 'site', 'ict.js'));

const REST = 'https://data-api.binance.vision/api/v3';
const SYM = 'PAXGUSDT', PIP = 0.1;
const SL = +process.env.MONVY_SL || 0, TP1 = +process.env.MONVY_TP1 || 100, TP2 = +process.env.MONVY_TP2 || 150, MAXSL = +process.env.MONVY_MAXSL || 150;
const FRAMES = [['15m', '4h', '4H'], ['5m', '4h', '4H']];   // рабочий ТФ, старший ТФ для тренда

const toBar = k => ({ t: k[0], time: k[0] / 1000, open: +k[1], high: +k[2], low: +k[3], close: +k[4], vol: +k[5], buy: +k[9], n: +k[8] });
async function klines(interval, limit) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(`${REST}/klines?symbol=${SYM}&interval=${interval}&limit=${limit}`, { signal: AbortSignal.timeout(15000) });
      const j = await r.json();
      if (Array.isArray(j) && j.length) return j.map(toBar);
      throw new Error(JSON.stringify(j).slice(0, 200));
    } catch (e) { if (i === 2) throw e; await new Promise(r => setTimeout(r, 2000)); }
  }
}

const pips = x => Math.round(x / PIP);
const f2 = x => x.toFixed(2);

async function scan() {
  const daily = await klines('1d', 60);
  const fixed = SL ? { stop: SL * PIP, tpMin: TP1 * PIP, tpMax: TP2 * PIP } : null;
  const out = { at: new Date().toISOString(), symbol: SYM, settings: SL ? { sl: SL, tp1: TP1, tp2: TP2 } : { stop: 'extreme', maxsl: MAXSL, minRR: 1 }, frames: [] };

  for (const [tf, htfTf, htfName] of FRAMES) {
    const [bars, htf] = await Promise.all([klines(tf, 1000), klines(htfTf, 500)]);
    bars.pop();                                   // последняя свеча ещё не закрыта — анализируем по закрытым
    const r = ICT.analyze(bars, htf, daily, { htfName, fixed, maxStop: MAXSL * PIP });
    if (!r) { out.frames.push({ tf, error: 'мало данных' }); continue; }
    const px = r.price, t = r.trade;
    const fr = { tf, price: px, head: r.head, killzone: r.killzone, bias: r.bias.text, checks: r.checks.map(c => (c.ok ? '✓ ' : '✗ ') + c.text) };
    if (t) {
      fr.trade = {
        side: t.dir > 0 ? 'BUY' : 'SELL', rr: +t.rr.toFixed(2), inZone: !!t.inZone,
        entry: +f2(t.entry), stop: +f2(t.stop), target: +f2(t.target),
        // для MT5: расстояния в пипсах (не зависят от разницы PAXG и XAUUSD)
        entryFromPrice: pips(t.entry - px), stopPips: pips(Math.abs(t.stop - t.entry)), targetPips: pips(Math.abs(t.target - t.entry)),
      };
    }
    out.frames.push(fr);
  }

  out.signal = out.frames.find(f => f.trade) || null;
  return out;
}

function print(out) {

  const kz = out.frames[0].killzone;
  console.log(`Monvy агент · золото (${SYM}) · ${out.at.slice(0, 16).replace('T', ' ')} UTC`);
  console.log(`Сессия: ${kz || 'вне killzone'} · ${SL ? `стоп ${SL}п, тейк ${TP1}–${TP2}п` : `стоп за экстремумом (до ${MAXSL}п), тейк — ликвидность ≥ 1R`}`);
  for (const f of out.frames) {
    if (f.error) { console.log(`\n[${f.tf}] ${f.error}`); continue; }
    console.log(`\n[${f.tf}] цена ${f2(f.price)} · ${f.head}`);
    f.checks.forEach(c => console.log('  ' + c));
    if (f.trade) {
      const x = f.trade, dir = x.side === 'BUY' ? 'ниже' : 'выше';
      console.log(`  → ${x.side} · R:R ${x.rr}`);
      console.log(x.inZone || Math.abs(x.entryFromPrice) < 5
        ? '    Вход: по рынку'
        : `    Вход: лимит на ${Math.abs(x.entryFromPrice)}п ${dir} текущей цены`);
      console.log(`    Стоп: ${x.stopPips}п от входа · Тейк: ${x.targetPips}п от входа`);
      console.log(`    (по PAXG: вход ${x.entry}, стоп ${x.stop}, тейк ${x.target})`);
    }
  }
  console.log(out.signal ? `\nИТОГ: есть сигнал на ${out.signal.tf}` : '\nИТОГ: сигнала нет');
}

module.exports = { scan, print };

if (require.main === module) {
  scan()
    .then(out => process.argv.includes('--json') ? console.log(JSON.stringify(out, null, 2)) : print(out))
    .catch(e => { console.error('Ошибка агента:', e.message); process.exit(1); });
}
