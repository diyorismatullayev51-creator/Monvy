#!/usr/bin/env node
// Снимок GEX по опционам GLD (золотой ETF) — копим историю для будущего бэктеста.
// Источник (MONVY_GEX_SRC): yahoo (по умолчанию, без ключа), cboe (с GitHub даёт 403), av (Alpha Vantage: опционы там платные, на бесплатном ключе недоступны).
// Пишет MONVY_DATA_DIR/gex/YYYY-MM-DD.json: по страйкам GEX колл/пут, Γ-flip, стены, цена GLD и спот PAXG.
// ВАЖНО: Cboe может не пускать запросы с серверов (защита от ботов) — тогда выходим с ошибкой, ничего не выдумывая.
'use strict';
const fs = require('fs');
const path = require('path');
const { candles } = require('./feed.js');

const CBOE = process.env.MONVY_GEX_URL || 'https://cdn.cboe.com/api/global/delayed_quotes/options/GLD.json';
const AV = process.env.MONVY_AV_URL || 'https://www.alphavantage.co/query';   // Alpha Vantage: ключ ALPHAVANTAGE_KEY берём из окружения (в код и git не пишем)
const AVKEY = process.env.ALPHAVANTAGE_KEY || '';
const OCC = /^[A-Z]+(\d{6})([CP])(\d{8})$/;                    // Cboe: GLD261218C00400000 → дата, тип, страйк*1000
const TS = [14, 30, 45, 60, 90, 140, 200, 300, 450];          // корзины сроков (дни), как на странице GEX

async function getJ(url, what) {
  const r = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(45000) });
  const txt = await r.text();
  if (!r.ok) throw new Error(`${what} ответил ${r.status} (${txt.slice(0, 60).replace(/\s+/g, ' ')})`);
  try { return JSON.parse(txt); } catch (e) { throw new Error(`${what}: не JSON (${txt.slice(0, 80).replace(/\s+/g, ' ')})`); }
}
// Единый вид: { S, asof, opts: [{ K, call, days, gamma, oi }] }
async function fromAlphaVantage() {
  const date = process.env.MONVY_GEX_DATE ? `&date=${process.env.MONVY_GEX_DATE}` : '';       // без даты — последний торговый день
  const j = await getJ(`${AV}?function=HISTORICAL_OPTIONS&symbol=GLD${date}&apikey=${AVKEY}`, 'Alpha Vantage');
  if (!Array.isArray(j.data)) throw new Error('Alpha Vantage: нет data — ' + JSON.stringify(j).slice(0, 160).replace(AVKEY, '***'));
  const q = await getJ(`${AV}?function=GLOBAL_QUOTE&symbol=GLD&apikey=${AVKEY}`, 'Alpha Vantage (цена GLD)');
  const S = +(q['Global Quote'] || {})['05. price'];
  const asof = (j.data[0] && j.data[0].date) || new Date().toISOString().slice(0, 10);
  const t0 = Date.parse(asof + 'T21:00:00Z');
  const opts = j.data.map(o => ({ K: +o.strike, call: String(o.type).toLowerCase().startsWith('c'), days: (Date.parse(o.expiration + 'T21:00:00Z') - t0) / 864e5, gamma: +o.gamma || 0, oi: +o.open_interest || 0 }));
  return { S, asof, opts };
}
async function fromCboe() {
  const j = (await getJ(CBOE, 'Cboe')).data;
  const S = +j.current_price || +j.close;
  const opts = (j.options || []).map(o => { const m = OCC.exec(o.option || ''); if (!m) return null;
    return { K: +m[3] / 1000, call: m[2] === 'C', days: (Date.UTC(2000 + +m[1].slice(0, 2), +m[1].slice(2, 4) - 1, +m[1].slice(4, 6)) - Date.now()) / 864e5, gamma: +o.gamma || 0, oi: +o.open_interest || 0 }; }).filter(Boolean);
  return { S, asof: new Date().toISOString().slice(0, 10), opts };
}

// Yahoo Finance (неофициально, без ключа): cookie → crumb → цепочка по каждой дате; гамма считается по IV (Блэк-Шоулз, r=0)
async function fromYahoo() {
  const UA = { 'User-Agent': 'monvy-gex/1.0', Accept: '*/*' };
  const c0 = await fetch('https://fc.yahoo.com', { headers: UA, redirect: 'manual', signal: AbortSignal.timeout(20000) });
  const cookie = (c0.headers.getSetCookie ? c0.headers.getSetCookie() : []).map(x => x.split(';')[0]).join('; ');
  const cr = await fetch('https://query1.finance.yahoo.com/v1/test/getcrumb', { headers: { ...UA, Cookie: cookie }, signal: AbortSignal.timeout(20000) });
  const crumb = (await cr.text()).trim();
  if (!cr.ok || !crumb || crumb.length > 40) throw new Error(`Yahoo: нет crumb (${cr.status} ${crumb.slice(0, 60).replace(/\s+/g, ' ')})`);
  const get = async d => { const r = await fetch(`https://query2.finance.yahoo.com/v7/finance/options/GLD?crumb=${encodeURIComponent(crumb)}${d ? '&date=' + d : ''}`, { headers: { ...UA, Cookie: cookie }, signal: AbortSignal.timeout(30000) });
    const t = await r.text(); if (!r.ok) throw new Error(`Yahoo ответил ${r.status} (${t.slice(0, 60).replace(/\s+/g, ' ')})`); return JSON.parse(t).optionChain.result[0]; };
  const first = await get(), S = +first.quote.regularMarketPrice, now = Date.now(), opts = [];
  const norm = x => Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI);
  const dates = (first.expirationDates || []).filter(d => d * 1000 - now < 460 * 864e5).slice(0, 24);
  for (const d of dates) {
    const o = (d === first.expirationDates[0] ? first : await get(d)).options[0]; if (!o) continue;
    const days = (d * 1000 - now) / 864e5, t = Math.max(days, 0.5) / 365;
    for (const [list, call] of [[o.calls || [], true], [o.puts || [], false]]) for (const x of list) {
      const iv = +x.impliedVolatility; if (!(iv > 0.05 && iv < 3) || !(x.openInterest > 0)) continue;
      const d1 = (Math.log(S / x.strike) + 0.5 * iv * iv * t) / (iv * Math.sqrt(t));
      opts.push({ K: +x.strike, call, days, gamma: norm(d1) / (S * iv * Math.sqrt(t)), oi: +x.openInterest });
    }
    await new Promise(r => setTimeout(r, 400));
  }
  return { S, asof: new Date().toISOString().slice(0, 10), opts };
}

async function main() {
  const which = (process.env.MONVY_GEX_SRC || 'yahoo').toLowerCase();
  const src = which === 'av' ? await fromAlphaVantage() : which === 'cboe' ? await fromCboe() : await fromYahoo();
  const S = src.S;
  if (!(S > 0) || !src.opts.length) throw new Error('Нет цены GLD или списка опционов в ответе');
  const strikes = new Map();
  for (const o of src.opts) {
    const K = o.K, oi = o.oi, g = o.gamma, days = o.days;
    if (!oi || !g || !(K > 0) || Math.abs(K / S - 1) > 0.25) continue;
    const gex = g * oi * 100 * S * S * 0.01;                  // $ на 1% движения цены
    if (days < 0 || days > 460) continue;
    const b = TS.findIndex(t => days <= t), x = strikes.get(K) || { k: K, call: 0, put: 0, cells: TS.map(() => 0) };
    const sg = o.call ? gex : -gex;
    if (o.call) x.call += gex; else x.put -= gex;
    x.cells[b < 0 ? TS.length - 1 : b] += sg;       // дилеры: колл — плюс, пут — минус (общепринятое допущение)
    strikes.set(K, x);
  }
  const rows = [...strikes.values()].sort((a, b) => a.k - b.k).map(x => ({ ...x, net: x.call + x.put }));
  if (rows.length < 5) throw new Error('Слишком мало страйков с гаммой и открытым интересом');
  // Γ-flip (ГРУБО): пересечение нуля нетто-GEX между соседними страйками, ближайшее к цене GLD (интерполяция). Сырые rows сохраняем — позже пересчитаем точнее.
  let flip = null, best = Infinity;
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1], b = rows[i];
    if (a.net * b.net < 0) { const k = a.k + (b.k - a.k) * (-a.net) / (b.net - a.net); if (Math.abs(k - S) < best) { best = Math.abs(k - S); flip = +k.toFixed(2); } }
  }
  const callWall = rows.reduce((a, x) => (x.call > a.call ? x : a)).k, putWall = rows.reduce((a, x) => (x.put < a.put ? x : a)).k;
  let paxg = null;
  try { paxg = (await candles('1m', { limit: 2 })).bars.pop().close; } catch (e) { /* не страшно */ }
  const out = { v: 2, ts: TS, src: which, asof: src.asof, at: new Date().toISOString(), gld: S, paxg, ratio: paxg ? +(paxg / S).toFixed(4) : null, flip, callWall, putWall, netTotal: rows.reduce((a, x) => a + x.net, 0), rows };
  const dir = path.join(process.env.MONVY_DATA_DIR || path.join(__dirname, 'data'), 'gex');
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, src.asof + '.json');
  fs.writeFileSync(f, JSON.stringify(out));
  fs.writeFileSync(path.join(dir, 'latest.json'), JSON.stringify(out));          // сайт читает именно его
  console.log(`GEX GLD ${S}: flip ${flip}, call-стена ${callWall}, put-стена ${putWall}, страйков ${rows.length} → ${f}`);
}
main().catch(e => { console.error('GEX: не удалось —', e.message); process.exit(1); });
