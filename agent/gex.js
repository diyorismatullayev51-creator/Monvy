#!/usr/bin/env node
// Снимок GEX по опционам GLD (золотой ETF) — копим историю для будущего бэктеста.
// Источник: отложенные котировки Cboe (бесплатно, задержка ~15 мин). Раз в день, после открытия США.
// Пишет MONVY_DATA_DIR/gex/YYYY-MM-DD.json: по страйкам GEX колл/пут, Γ-flip, стены, цена GLD и спот PAXG.
// ВАЖНО: Cboe может не пускать запросы с серверов (защита от ботов) — тогда выходим с ошибкой, ничего не выдумывая.
'use strict';
const fs = require('fs');
const path = require('path');
const { candles } = require('./feed.js');

const URL = process.env.MONVY_GEX_URL || 'https://cdn.cboe.com/api/global/delayed_quotes/options/GLD.json';
const OCC = /^[A-Z]+(\d{6})([CP])(\d{8})$/;
const TS = [14, 30, 45, 60, 90, 140, 200, 300, 450];          // корзины сроков (дни), как на странице GEX                     // GLD261218C00400000 → тип, страйк*1000

async function main() {
  const r = await fetch(URL, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
  const txt = await r.text();
  if (!r.ok) throw new Error(`Cboe ответил ${r.status} (${txt.slice(0, 60).replace(/\s+/g, ' ')})`);
  const j = JSON.parse(txt).data;
  const S = +j.current_price || +j.close;
  if (!(S > 0) || !Array.isArray(j.options)) throw new Error('Нет цены GLD или списка опционов в ответе');
  const strikes = new Map();
  for (const o of j.options) {
    const m = OCC.exec(o.option || ''); if (!m) continue;
    const K = +m[3] / 1000, oi = +o.open_interest || 0, g = +o.gamma || 0;
    if (!oi || !g || Math.abs(K / S - 1) > 0.25) continue;
    const gex = g * oi * 100 * S * S * 0.01;                  // $ на 1% движения цены
    const days = (Date.UTC(2000 + +m[1].slice(0, 2), +m[1].slice(2, 4) - 1, +m[1].slice(4, 6)) - Date.now()) / 864e5;
    if (days < 0 || days > 460) continue;
    const b = TS.findIndex(t => days <= t), x = strikes.get(K) || { k: K, call: 0, put: 0, cells: TS.map(() => 0) };
    const sg = m[2] === 'C' ? gex : -gex;
    if (m[2] === 'C') x.call += gex; else x.put -= gex;
    x.cells[b < 0 ? TS.length - 1 : b] += sg;       // дилеры: колл — плюс, пут — минус (общепринятое допущение)
    strikes.set(K, x);
  }
  const rows = [...strikes.values()].sort((a, b) => a.k - b.k).map(x => ({ ...x, net: x.call + x.put }));
  if (rows.length < 5) throw new Error('Слишком мало страйков с гаммой и открытым интересом');
  // Γ-flip (ГРУБО): страйк, где накопленный net по возрастанию страйков меняет знак. Строки rows сохраняем целиком — позже пересчитаем точнее.
  // Γ-flip (ГРУБО): пересечение нуля нетто-GEX между соседними страйками, ближайшее к цене GLD (интерполяция). Сырые rows сохраняем — позже пересчитаем точнее.
  let flip = null, best = Infinity;
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1], b = rows[i];
    if (a.net * b.net < 0) { const k = a.k + (b.k - a.k) * (-a.net) / (b.net - a.net); if (Math.abs(k - S) < best) { best = Math.abs(k - S); flip = +k.toFixed(2); } }
  }
  const callWall = rows.reduce((a, x) => (x.call > a.call ? x : a)).k, putWall = rows.reduce((a, x) => (x.put < a.put ? x : a)).k;
  let paxg = null;
  try { paxg = (await candles('1m', { limit: 2 })).bars.pop().close; } catch (e) { /* не страшно */ }
  const out = { v: 2, ts: TS, at: new Date().toISOString(), gld: S, paxg, ratio: paxg ? +(paxg / S).toFixed(4) : null, flip, callWall, putWall, netTotal: rows.reduce((a, x) => a + x.net, 0), rows };
  const dir = path.join(process.env.MONVY_DATA_DIR || path.join(__dirname, 'data'), 'gex');
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, out.at.slice(0, 10) + '.json');
  fs.writeFileSync(f, JSON.stringify(out));
  fs.writeFileSync(path.join(dir, 'latest.json'), JSON.stringify(out));          // сайт читает именно его
  console.log(`GEX GLD ${S}: flip ${flip}, call-стена ${callWall}, put-стена ${putWall}, страйков ${rows.length} → ${f}`);
}
main().catch(e => { console.error('GEX: не удалось —', e.message); process.exit(1); });
