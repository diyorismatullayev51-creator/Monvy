#!/usr/bin/env node
// Облачный агент Monvy: анализ золота → решение → (если включено) сделка в MT5 через MetaApi.
// Итог пишет в agent/data/last.json и agent/data/journal.json — их показывает сайт.
//
// Торговля ВЫКЛЮЧЕНА, пока не заданы все три:
//   MONVY_TRADE=1                 — разрешить сделки
//   MONVY_ACCOUNT=<id счёта MetaApi>
//   MONVY_METAAPI_HOST=mt-client-api-v1.<регион>.agiliumtrade.ai   (регион — из кабинета MetaApi)
// Ключ MetaApi сюда не пишется: его подставляет прокси облака Claude в заголовок auth-token
// (сохранён как секрет окружения). Без секрета запросы к MetaApi просто не пройдут.
//
// Защиты (их нельзя выключить переменными):
//   • только демо-счёт; на реальном агент откажется торговать;
//   • лот не больше 0.04;
//   • не больше 2 сделок в день и не больше 1 открытой позиции/ордера агента;
//   • если эквити за день упало на 3% и больше — до завтра без сделок;
//   • цель дня: закрыто +40 $ (демо-счёт, лот 0.04) — до завтра новых сделок нет;
//   • прибыль в сделке больше 1.5R — стоп в безубыток (считает outcome.js);
//   • общий риск, дневной убыток и закрытый рынок (limits.js);
//   • один сигнал — одна заявка: сверяем с историей брокера за сутки и с записью на этой машине; если сверить нельзя, заявки нет.
'use strict';
const fs = require('fs');
const path = require('path');
const { scan, print } = require('./signal.js');
const { settle, dayPnl, closeDay, lotFor, DAY_TARGET } = require('./outcome.js');
const { chartScan } = require('./chartsig.js');
const { cvdScan } = require('./cvdsig.js');
const { h4Run } = require('./h4sig.js');
const { bankRun } = require('./banksig.js');
const { liqRun } = require('./liqsig.js');
const { mssRun } = require('./mssig.js');
const { emRun } = require('./emsig.js');
const { nasRun } = require('./nassig.js');
const { marketClosed } = require('./market.js');
const { newsScan } = require('./news.js');
const { fxQuote } = require('./fxquote.js');
const { goldState, blocked, gate, openRisk, dayNet, WHY, RISK_MAX, DAY_LOSS, COST } = require('./limits.js');
const { issues, apply } = require('./closes.js');
const { health } = require('./health.js');

const DATA = process.env.MONVY_DATA_DIR || path.join(__dirname, 'data');   // в облаке — папка из ветки agent-data (там же журнал и дневные лимиты)
const PIP = 0.1;
const MAX_LOT = 0.04, MAX_TRADES = 2, MAX_DAY_LOSS = 0.03;
const env = process.env;
const cfg = {
  trade: env.MONVY_TRADE === '1',
  account: env.MONVY_ACCOUNT || '',
  host: env.MONVY_METAAPI_HOST || '',
  symbol: env.MONVY_SYMBOL || 'XAUUSD',          // на счетах Exness Standard бывает XAUUSDm
  lot: Math.min(MAX_LOT, +env.MONVY_LOT || 0.02),
  dry: process.argv.includes('--dry'),            // всё посчитать, но заявку не отправлять
};

const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const writeJson = (f, v) => { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(f, JSON.stringify(v, null, 2) + '\n'); };
const round = (x, d = 2) => +x.toFixed(d);

// ── MetaApi REST ─────────────────────────────
async function api(method, p, body) {
  const url = `https://${cfg.host}/users/current/accounts/${cfg.account}${p}`;
  const r = await fetch(url, {
    method,
    headers: { 'auth-token': 'set-by-proxy', 'content-type': 'application/json' },   // настоящий ключ подставит прокси
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30000),
  });
  const text = await r.text();
  let j; try { j = JSON.parse(text); } catch (e) { j = { raw: text.slice(0, 300) }; }
  if (!r.ok) throw new Error(`MetaApi ${method} ${p}: HTTP ${r.status} ${JSON.stringify(j).slice(0, 300)}`);
  return j;
}

// Отпечаток сигнала: сторона и вход. Видён в clientId заявки — по нему узнаём свою заявку в истории брокера
const SENT = process.env.MONVY_SENT_FILE || path.join(require('os').tmpdir(), 'monvy-sent.json');
const mark = t => `${t.side === 'BUY' ? 'B' : 'S'}${Math.round(+t.entry)}`;
const sameMark = (a, b) => !!a && a[0] === b[0] && Math.abs(a.slice(1) - b.slice(1)) <= 1;
const markOf = x => (/^monvy_([BS]\d+)_/.exec(String(x.clientId || '')) || [])[1];

async function execute(sig, journal) {
  const t = sig.trade, today = new Date().toISOString().slice(0, 10);
  const day = journal.days[today] || (journal.days[today] = { trades: 0, startEquity: null });

  const info = await api('GET', '/account-information');
  if (!/DEMO/i.test(String(info.type || ''))) return { done: false, why: `счёт не демо (${info.type || 'тип неизвестен'}) — агент торгует только на демо` };
  if (day.startEquity === null) day.startEquity = info.equity;
  if (info.equity <= day.startEquity * (1 - MAX_DAY_LOSS)) return { done: false, why: `за день −${MAX_DAY_LOSS * 100}% или больше — до завтра без сделок` };
  if (day.trades >= MAX_TRADES) return { done: false, why: `уже ${day.trades} сделки за день — лимит` };

  const [positions, orders] = await Promise.all([api('GET', '/positions'), api('GET', '/orders')]);
  const mine = x => String(x.comment || '').startsWith('monvy') || String(x.clientId || '').startsWith('monvy');
  if (positions.some(mine) || orders.some(mine)) return { done: false, why: 'у агента уже есть открытая позиция или ордер' };

  // Сделка могла открыться и сразу закрыться, а журнал — не сохраниться. Поэтому сверяемся с историей брокера, а не только с журналом
  const now = Date.now(), my = mark(t), sent = readJson(SENT, []).filter(x => now - x.at < 864e5);
  if (sent.some(x => sameMark(x.mark, my))) return { done: false, why: 'по этому сигналу заявка уже отправлялась' };
  const hist = await api('GET', `/history-orders/time/${encodeURIComponent(new Date(now - 864e5).toISOString())}/${encodeURIComponent(new Date(now + 36e5).toISOString())}`);
  if (!Array.isArray(hist)) return { done: false, why: 'история брокера не получена — заявку не отправляю' };
  const past = hist.filter(mine);
  if (past.some(x => sameMark(markOf(x), my))) return { done: false, why: 'по этому сигналу заявка уже была у брокера' };
  const ids = new Set(past.filter(x => String(x.time || x.doneTime || '').slice(0, 10) === today && markOf(x)).map(x => x.clientId));
  if (ids.size >= MAX_TRADES) return { done: false, why: `у брокера уже ${ids.size} сделки за день — лимит` };

  // Цены считаем от настоящей цены MT5, а не от PAXG: берём только расстояния в пипсах.
  const q = await api('GET', `/symbols/${encodeURIComponent(cfg.symbol)}/current-price`);
  const buy = t.side === 'BUY', mkt = buy ? q.ask : q.bid;
  const atMarket = t.inZone || Math.abs(t.entryFromPrice) < 5;
  const entry = atMarket ? mkt : mkt + t.entryFromPrice * PIP;
  const stop = entry + (buy ? -1 : 1) * t.stopPips * PIP;
  const take = entry + (buy ? 1 : -1) * t.targetPips * PIP;
  const order = {
    actionType: atMarket ? (buy ? 'ORDER_TYPE_BUY' : 'ORDER_TYPE_SELL') : (buy ? 'ORDER_TYPE_BUY_LIMIT' : 'ORDER_TYPE_SELL_LIMIT'),
    symbol: cfg.symbol, volume: cfg.lot,
    stopLoss: round(stop), takeProfit: round(take),
    comment: 'monvy', clientId: `monvy_${my}_${Math.floor(now / 6e4).toString(36)}`,
  };
  if (!atMarket) {
    order.openPrice = round(entry);
    order.expiration = { type: 'ORDER_TIME_SPECIFIED', time: new Date(Date.now() + 2 * 3600e3).toISOString() };   // лимитка живёт 2 часа
  }
  if (cfg.dry) return { done: false, why: 'пробный режим (--dry): заявка не отправлена', order };
  fs.writeFileSync(SENT, JSON.stringify([...sent, { mark: my, at: now }]));          // до отправки: даже без ответа брокера второй раз не шлём
  const res = await api('POST', '/trade', order);
  const ok = res.numericCode === 0 || /DONE|PLACED/i.test(String(res.stringCode || ''));
  if (ok) day.trades++;
  return { done: ok, why: ok ? 'заявка принята' : `брокер отказал: ${res.stringCode || ''} ${res.message || ''}`.trim(), order, result: res };
}

// Сделки храним все: по ним считаются баланс и статистика. Ограничены только отметки «сетапа нет» — последние 500
function trim(events, max = 500) {
  let extra = events.filter(e => !e.trade).length - max;
  return events.filter(e => e.trade || extra-- <= 0);
}

async function main() {
  // Нет цен Deriv — нет и сигнала ICT (подмены нет), но остальные стратегии и итоги сделок считаем дальше
  const out = await scan().catch(e => { console.log('ICT не проверен:', e.message);
    return { at: new Date().toISOString(), symbol: 'XAUUSD', src: 'deriv', settings: {}, frames: [{ tf: '15m', error: e.message, head: 'Нет цен Deriv, жду' }], signal: null, fail: true }; });
  print(out);
  const journal = readJson(path.join(DATA, 'journal.json'), { days: {}, events: [] });
  // Сделки, добавленные вручную с графика сайта (agent/manual.json): один раз попадают в журнал, итог считается как у бота
  for (const m of readJson(path.join(__dirname, 'manual.json'), [])) {
    if (m && m.id && m.trade && !journal.events.some(e => e.id === m.id)) journal.events.push({ ...m, action: { done: false, why: 'сделка с графика сайта' } });
  }
  // Сделки с графика считаем только с 16.12 15:50 UTC (запуск авто-сетапов) и вручную внесённые из manual.json — более ранние убираем
  const manualIds = new Set(readJson(path.join(__dirname, 'manual.json'), []).map(m => m.id));
  journal.events = journal.events.filter(e => e.origin !== 'chart' || manualIds.has(e.id) || Date.parse(e.at) >= Date.parse('2026-12-16T15:50:00Z'));
  journal.events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  // Цель дня (+40 $ закрыто за день по Ташкенту): дальше сделки не открываем
  const dayP = dayPnl(journal), dayDone = dayP >= DAY_TARGET;
  const STOP_WHY = `цель дня +${DAY_TARGET} $ взята (сегодня ${dayP >= 0 ? '+' : '−'}${Math.abs(dayP).toFixed(2)} $) — до завтра без новых сделок`;
  if (dayDone) console.log(STOP_WHY);
  const closed = marketClosed(Date.now());
  if (closed) console.log('Рынок золота закрыт (выходные) — новых сигналов нет');
  const gold = await goldState();                                 // праздник или перерыв: свежих цен XAUUSD нет — новых входов нет
  if (!closed && !gold.open) console.log(gold.open === null ? 'Цены XAUUSD не получены: ' + gold.err : 'Рынок золота закрыт (праздник или перерыв) — новых входов нет');
  const sig = dayDone || closed ? null : out.signal;
  if (sig && sig.trade && !sig.trade.lot) sig.trade.lot = lotFor('XAUUSD', +sig.trade.entry, +sig.trade.stop);   // лот демо-счёта: 0.02 или 0.01
  let action = { done: false, why: dayDone ? STOP_WHY : sig ? 'только сигнал: торговля выключена' : 'сигнала нет' };

  // Тот же сигнал, что уже в журнале (в том числе отклонённый общими лимитами)
  const lastSig = [...journal.events].reverse().find(e => e.trade && !e.origin), lr = lastSig && lastSig.result;
  const sameSig = sig && sig.trade && lastSig && lastSig.trade.side === sig.trade.side && Math.abs(lastSig.trade.entry - sig.trade.entry) < 0.5 &&
    (!lr || !['tp', 'sl', 'cancel'].includes(lr.res) || (!!WHY[lr.why] && Date.now() - Date.parse(lastSig.at) < 864e5));
  const no = sig && cfg.trade ? blocked(journal, { at: out.at, trade: sig.trade }, Date.now(), gold) : '';
  if (sig && cfg.trade && (sameSig || no)) action = { done: false, why: no ? WHY[no] : 'этот сигнал уже в журнале' };
  else if (sig && cfg.trade) {
    if (!cfg.account || !cfg.host) action = { done: false, why: 'торговля включена, но не заданы MONVY_ACCOUNT и MONVY_METAAPI_HOST' };
    else {
      try { action = await execute(sig, journal); }
      catch (e) { action = { done: false, why: 'ошибка MetaApi: ' + e.message }; }
    }
  }

  const f = sig || out.signal || out.frames[0];
  const last = {
    at: out.at, symbol: out.symbol, src: out.src, settings: out.settings,
    tf: f.tf, price: f.price, head: dayDone ? 'Цель дня взята · до завтра без сделок' : f.head, killzone: f.killzone, bias: f.bias, checks: f.checks,
    trade: sig ? sig.trade : null,
    action: { ...action, lot: cfg.lot, symbol: cfg.symbol, trading: cfg.trade },
  };
  // Цена брокера (Exness) рядом с ценой Binance PAXG — сайт по разнице сам сдвигает график Volume
  if (/binance/.test(out.src || '')) try { const fx = await fxQuote(last.price); if (fx) last.fx = fx; } catch (e) { console.log('Цена брокера не получена: ' + e.message); }
  // Проверка идёт каждые 5 минут (GitHub Actions) — в журнал пишем не каждую, а только новое:
  // новый сигнал (другая сторона или вход), смену статуса рынка или раз в час «пульс».
  const ev = { at: out.at, src: out.src, head: last.head, trade: last.trade, action: { done: action.done, why: action.why, order: action.order } };
  const prev = [...journal.events].reverse().find(e => !e.origin);
  const quiet = prev && !ev.trade && !prev.trade && prev.head === ev.head && Date.parse(ev.at) - Date.parse(prev.at) < 36e5;
  const before = new Set(journal.events), seen = { ict: out.fail ? out.frames[0].error : null };
  if (!sameSig && !quiet && !out.fail) journal.events.push(ev);
  // Сетапы с графика сайта (золото 1m, BTC и ETH 1m/5m/15m) — каждый идёт в демо-счёт: стоп — минус, тейк — плюс
  // Идеи с графика золота 1m идут в демо-журнал как сделки (виртуально, без ордеров), чтобы видеть их итог.
  // На истории стабильного плюса не было. Выключить: переменная MONVY_CHART=0.
  if (!dayDone && !closed && process.env.MONVY_CHART !== '0') try { const cs = await chartScan(journal); cs.forEach(e => console.log(`График: ${e.sym} ${e.tf} ${e.head}`)); journal.events.push(...cs.filter(e => e.sym === 'XAUUSD')); }
  catch (e) { console.log('Сетапы с графика не проверены:', e.message); }
  // CVD-дивергенция по золоту 1h (экспериментальная, демо). 15m выключен 25.12: на истории около нуля или в минусе. Выключить на сервере: MONVY_CVD=0
  if (process.env.MONVY_CVD !== '0') seen.cvd1h = null;
  if (!dayDone && !closed && process.env.MONVY_CVD !== '0') try { const cv = await cvdScan(journal, '1h'); cv.forEach(e => console.log(`CVD: ${e.head} вход ${e.trade.entry} стоп ${e.trade.stop} тейк ${e.trade.target}`)); journal.events.push(...cv); }
  catch (e) { seen.cvd1h = e; console.log('CVD-дивергенция не проверена:', e.message); }
  // Пробой 20 и CVD по тренду на 4h, EMA 20/100 на 1h (демо, h4sig.js): свои стоп и выход, цель дня их не останавливает. Выключить: MONVY_H4=0
  if (process.env.MONVY_H4 !== '0') try { (await h4Run(journal, Date.now(), undefined, (k, e) => { seen[k === 'cvd' ? 'cvd4h' : k] = e; })).forEach(e => console.log(`${e.tf}: ${e.head} вход ${e.trade.entry} стоп ${e.trade.stop} тейк ${e.trade.target || 'по сигналу'}`)); }
  catch (e) { console.log('Стратегии 4h и EMA 1h не проверены:', e.message); }
  // BANK ENTRY 1h по ценам XAUUSD (Deriv), демо, banksig.js: стоп 4.5 $, тейк 9 $, лот 0.01. Выключить: MONVY_BANK=0
  if (process.env.MONVY_BANK !== '0') try { seen.bank = null; (await bankRun(journal)).forEach(e => console.log(`${e.tf}: ${e.head} вход ${e.trade.entry} стоп ${e.trade.stop} тейк ${e.trade.target}`)); }
  catch (e) { seen.bank = e; console.log('BANK ENTRY 1h не проверен:', e.message); }
  // ICT Liquidity 15m по ценам XAUUSD (Deriv), демо, liqsig.js: стоп 10 $, тейк 10 $, лот 0.01. Выключить: MONVY_LIQ=0
  if (process.env.MONVY_LIQ !== '0') try { seen.liq = null; (await liqRun(journal)).forEach(e => console.log(`${e.tf}: ${e.head} вход ${e.trade.entry} стоп ${e.trade.stop} тейк ${e.trade.target}`)); }
  catch (e) { seen.liq = e; console.log('ICT Liquidity 15m не проверен:', e.message); }
  // MSS 15m, только SELL, по ценам XAUUSD (Deriv), демо, mssig.js: стоп за вершиной прокола, тейк 3R, лот 0.01. Выключить: MONVY_MSS=0
  if (process.env.MONVY_MSS !== '0') try { seen.mss = null; (await mssRun(journal)).forEach(e => console.log(`${e.tf}: ${e.head} вход ${e.trade.entry} стоп ${e.trade.stop} тейк ${e.trade.target}`)); }
  catch (e) { seen.mss = e; console.log('MSS 15m не проверен:', e.message); }
  // EM 4h (SN и X3 Third) по ценам XAUUSD (Deriv), демо, emsig.js: стоп на true stop, тейк 2R, лот 0.01. Выключить: MONVY_EM=0
  if (process.env.MONVY_EM !== '0') try { seen.em = null; (await emRun(journal)).forEach(e => console.log(`${e.tf}: ${e.head} вход ${e.trade.entry} стоп ${e.trade.stop} тейк ${e.trade.target}`)); }
  catch (e) { seen.em = e; console.log('EM 4h не проверен:', e.message); }
  // Расход на сделку — только у новых
  const added = journal.events.filter(e => e.trade && !before.has(e));
  for (const e of added) e.trade.cost = COST;
  journal.events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  journal.events = trim(journal.events);
  // Итоги сигналов (TP / SL / отменён) по реальным ценам — для статистики на сайте
  try { await settle(journal); } catch (e) { console.log('Итоги сигналов не обновлены:', e.message); }
  // Ручные закрытия владельца, потом общие лимиты для новых сделок
  const shut = [...readJson(path.join(__dirname, 'closed.json'), [])];
  try { shut.push(...await issues()); } catch (e) { console.log('Заявки владельца не прочитаны:', e.message); }
  for (const c of shut) try { (await apply(journal, [c])).forEach(e => console.log(`Закрыто владельцем: ${e.head} ${e.result.px || 'ордер отменён'}`)); } catch (e) { console.log('Закрытие владельца не записано:', e.message); }
  gate(journal, added, Date.now(), gold).forEach(e => console.log(`Не открыта: ${e.head} — ${WHY[e.result.why]}`));
  const cd = closeDay(journal);                                   // цель дня взята — снимаем неисполненные лимитки
  if (cd.done && !dayDone) console.log(`Цель дня взята: +${cd.pnl.toFixed(2)} $ — новые сделки до завтра не открываются`);
  const keep = Object.keys(journal.days).sort().slice(-14);
  journal.days = Object.fromEntries(keep.map(k => [k, journal.days[k]]));
  const nowEnd = Date.now(), rd2 = x => +x.toFixed(2);
  last.health = health((readJson(path.join(DATA, 'last.json'), {}) || {}).health, seen, journal, nowEnd, gold);
  last.limits = { risk: rd2(openRisk(journal)), riskMax: RISK_MAX, day: rd2(dayNet(journal, nowEnd)), dayMax: DAY_LOSS, cost: COST, open: gold.open };
  for (const [k, h] of Object.entries(last.health)) if (!h.ok) console.log(`Сбой стратегии ${k}: ${h.err}`);
  writeJson(path.join(DATA, 'last.json'), last);
  writeJson(path.join(DATA, 'journal.json'), journal);
  try { console.log('Новости FF:', await newsScan(DATA)); } catch (e) { console.error('Новости FF не обновились:', e.message); }

  // NAS100: только сигналы в отдельный nas.json, журнал и баланс не трогает. Выключить: MONVY_NAS=0
  if (process.env.MONVY_NAS !== '0') try { (await nasRun(DATA)).forEach(s => console.log(`NAS100 сигнал: ${s.side} ${s.strat} ${s.tf} вход ${s.entry} стоп ${s.stop}`)); }
  catch (e) { console.log('Сигналы NAS100 не проверены:', e.message); }

  console.log(`\nДЕЙСТВИЕ: ${action.done ? 'сделка открыта' : 'без сделки'} — ${action.why}`);
  if (action.order) console.log('Заявка:', JSON.stringify(action.order));
}

module.exports = { execute, cfg, trim };
if (require.main === module) main().catch(e => { console.error('Ошибка агента:', e.message); process.exit(1); });
