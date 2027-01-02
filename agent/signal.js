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
// Цены: XAUUSD Deriv (до 02.01.2027 — Binance PAXG; вернуть: MONVY_FEED=binance). У брокера цена немного другая,
// поэтому вход, стоп и тейк выдаются ещё и в пипсах от текущей цены — их можно ставить в MT5 как есть.
'use strict';
const path = require('path');
const ICT = require(path.join(__dirname, '..', 'site', 'ict.js'));

const { candles, SRC_NAME } = require('./feed.js'), G = require('../site/gold-bars.js');
const PIP = 0.1;
const SL = +process.env.MONVY_SL || 0, TP1 = +process.env.MONVY_TP1 || 100, TP2 = +process.env.MONVY_TP2 || 150, MAXSL = +process.env.MONVY_MAXSL || 150;
const FRAMES = [['15m', '4h', '4H']];   // рабочий ТФ, старший ТФ для тренда
// 5m выключен 28.12.2026 (пользователь): на истории 2023–26 PF 1.11 и просадка 37R, у 15m — 1.37 и 11R. Вернуть: ['5m', '4h', '4H']

const pips = x => Math.round(x / PIP);
const f2 = x => x.toFixed(2);

// С 02.01.2027 цены XAUUSD Deriv. Свечи готовит site/gold-bars.js, подмены другим источником нет
async function scanDeriv(now = Date.now(), get = (tf, from) => candles(tf, { from, to: now }, 'deriv').then(r => r.bars)) {
  const f = d => G.from(now, G.DAYS[d]);
  const [m15, h4, d1] = await Promise.all([get('15m', f('m15')), get('4h', f('h4')), get('1d', f('d1'))]);
  const { bars, htf, daily } = G.ict(m15, h4, d1, now), last = bars[bars.length - 1];
  // Цена старше 20 минут (перерыв, праздник, сбой) — вход не даём. Первая 15m после перерыва тоже без входа: на ней ict.js не считает DVWAP и POC
  const prev = bars[bars.length - 2];
  return { out: { at: new Date(now).toISOString(), symbol: 'XAUUSD', src: 'deriv', settings: { stop: 'extreme', maxsl: MAXSL, minRR: 1 }, frames: [] }, list: [['15m', '4H', bars, htf, daily]], stale: !prev || last.t - prev.t > G.H1 || now - last.t - G.M15 > 12e5 };
}

async function scan(now, get) {
  if (!/^(oanda|binance)$/i.test(process.env.MONVY_FEED || '')) {
    const { out, list, stale } = await scanDeriv(now, get);
    for (const [tf, htfName, bars, htf, daily] of list) frame(out, tf, bars, htf, daily, htfName, null);
    const t = out.frames[0]; if (stale && t.trade) { delete t.trade; t.head = 'Ждём свежие цены Deriv'; }
    out.signal = out.frames.find(f => f.trade) || null;
    return out;
  }
  // Источник выбираем один раз (OANDA, если включён и отвечает, иначе Binance PAXG) — все ТФ берём из него же
  const d1 = await candles('1d', { limit: 60 }), src = d1.src, daily = d1.bars;
  const klines = async (interval, limit) => (await candles(interval, { limit }, src)).bars;
  const fixed = SL ? { stop: SL * PIP, tpMin: TP1 * PIP, tpMax: TP2 * PIP } : null;
  const out = { at: new Date().toISOString(), symbol: src === 'oanda' ? 'XAUUSD' : 'PAXGUSDT', src, settings: SL ? { sl: SL, tp1: TP1, tp2: TP2 } : { stop: 'extreme', maxsl: MAXSL, minRR: 1 }, frames: [] };

  for (const [tf, htfTf, htfName] of FRAMES) {
    const [bars, htf] = await Promise.all([klines(tf, 1000), klines(htfTf, 500)]);
    bars.pop();                                   // последняя свеча ещё не закрыта — анализируем по закрытым
    frame(out, tf, bars, htf, daily, htfName, fixed);
  }

  out.signal = out.frames.find(f => f.trade) || null;
  return out;
}

function frame(out, tf, bars, htf, daily, htfName, fixed) {
    const r = ICT.analyze(bars, htf, daily, { htfName, fixed, maxStop: MAXSL * PIP, now: new Date(out.at) });
    if (!r) { out.frames.push({ tf, error: 'мало данных', head: 'Мало данных' }); return; }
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

function print(out) {

  const kz = out.frames[0].killzone;
  console.log(`Monvy агент · золото (${SRC_NAME[out.src]}) · ${out.at.slice(0, 16).replace('T', ' ')} UTC`);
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
      console.log(`    (${SRC_NAME[out.src]}: вход ${x.entry}, стоп ${x.stop}, тейк ${x.target})`);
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
