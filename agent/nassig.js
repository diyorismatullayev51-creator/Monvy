// Сигналы NAS100 (OTC_NDX, Deriv) — только анализ. Сделок нет: ни ордеров, ни демо-сделок, ни записей в journal.json, балансе и статистике.
// Пишет отдельный файл agent/data/nas.json, его показывает раздел «Уведомления» на сайте.
// Правила те же, что на золоте: ICT 15m (nas-demo/engine.js), Пробой 20 (4h) и EMA 20/100 (1h) (h4sig.js), BANK ENTRY 1h (site/bank-rule.js).
// CVD нет: у Deriv по NAS100 нет объёма покупок и продаж.
// 2026 год, расход 4 пункта на сделку: Пробой +1.5R (22 сделки), EMA −2.4R (31), BANK −13.8R (116), ICT −5.1R (52). Преимущества нет, поэтому только сигналы.
'use strict';
const fs = require('fs'), path = require('path');
const C = require('../nas-demo/config.js'), E = require('../nas-demo/engine.js'), { Feed } = require('../nas-demo/feed.js');
const S = require('./h4sig.js'), R = require('../site/bank-rule.js');

const M15 = 9e5, H1 = 36e5, H4 = 144e5, D1 = 864e5;
const BANK_STOP = 25;                        // 4.5 $ золота в пересчёте на обычный размах часа NAS100 (данные до сентября 2026)
const LATE = 14 * 6e4, WAIT = C.wait, KEEP = 60;
const live = s => s.res === 'open' || s.res === 'wait', rd = x => +x.toFixed(1);

// Старшие свечи из мелких. start — время первой мелкой свечи: после ночного перерыва бар начинается позже своей сетки
function agg(list, ms) {
  const out = [];
  for (const x of list) {
    const t = Math.floor(x.t / ms) * ms, p = out[out.length - 1];
    if (p && p.t === t) { p.high = Math.max(p.high, x.high); p.low = Math.min(p.low, x.low); p.close = x.close; }
    else out.push({ t, start: x.start || x.t, open: x.open, high: x.high, low: x.low, close: x.close, vol: 0, buy: 0 });
  }
  return out;
}

// Что стало с сигналом: цена дошла до входа, стопа или тейка; у Пробоя и EMA ещё и сигнал на выход
function follow(s, m15, bars, ms, now) {
  const d = s.side === 'BUY' ? 1 : -1; let out = null;
  if (bars) {
    const q = S.prep(bars);
    for (let i = 21; i < bars.length && !out; i++) {
      const at = bars[i].t + ms; if (at <= s.upTo || at > now) continue;
      const w = bars.slice(i - 20, i), x = bars[i].close;
      if (s.strat === 'ema' ? Math.sign(q.e20[i] - q.e100[i]) === -d : d > 0 ? x < Math.min(...w.map(b => b.low)) : x > Math.max(...w.map(b => b.high))) out = { at, px: x };
    }
  }
  const end = (res, at, px) => Object.assign(s, { res, endAt: at, px: rd(px) });
  for (const x of m15) {
    if (x.t < s.upTo || x.t + M15 > now) continue;
    if (out && x.t >= out.at) break;
    if (s.res === 'wait') {
      if (x.t - s.at >= WAIT || (d > 0 ? x.high >= s.target : x.low <= s.target) && !(d > 0 ? x.low <= s.entry : x.high >= s.entry)) return end('cancel', Math.min(x.t, s.at + WAIT), x.open);
      if (!(d > 0 ? x.low <= s.entry : x.high >= s.entry)) { s.upTo = x.t + M15; continue; }
      s.res = 'open'; s.fillAt = x.t;
    }
    if (d > 0 ? x.low <= s.stop : x.high >= s.stop) return end('sl', x.t, d > 0 ? Math.min(s.stop, x.open) : Math.max(s.stop, x.open));
    if (s.target && (d > 0 ? x.high >= s.target : x.low <= s.target)) return end('tp', x.t, s.target);
    s.upTo = x.t + M15;
  }
  if (out) return end('exit', out.at, out.px);
  if (s.res === 'wait' && now - s.at > WAIT) end('cancel', s.at + WAIT, s.entry);
}

// D: m15 и h1 вместе с идущей свечой, h4 и d1 для ICT. Меняет st.signals, возвращает новые сигналы
function scan(st, D, now) {
  const m15 = D.m15, last = m15[m15.length - 1], added = [];
  const from = Math.floor(m15[0].t / D1) * D1 + D1, h1 = agg([...D.h1.filter(x => x.t < from), ...m15.filter(x => x.t >= from)], H1), h4 = agg(h1, H4);
  const SET = { brk: [h4, H4], ema: [h1, H1] };
  for (const s of st.signals.filter(live)) follow(s, m15, ...(SET[s.strat] || [null, 0]), now);
  const busy = (k, at) => st.signals.some(s => s.strat === k && (live(s) || s.endAt >= at));
  const add = (strat, tf, d, at, entry, stop, target, res) => {
    const id = `nas-${strat}-${at}`; if (now - at > LATE || at > now || busy(strat, at) || st.signals.some(s => s.id === id)) return;
    added.push({ id, strat, tf, side: d > 0 ? 'BUY' : 'SELL', at, entry: rd(entry), stop: rd(stop), target: target ? rd(target) : null, res, upTo: at });
  };
  for (const [kind, [b, ms]] of Object.entries(SET)) {                       // вход — открытие новой свечи
    if (b.length < 230 || b[b.length - 1].t + ms <= now) continue;
    const s = S.signal(kind, b, S.prep(b), b.length - 2); if (s) add(kind, kind === 'brk' ? '4h' : '1h', s.d, s.at, s.entry, s.stop, null, 'open');
  }
  const b = R.signal(h1, h1.length - 2); if (b) add('bank', '1h', b.d, b.at, b.entry, b.entry - b.d * BANK_STOP, b.entry + b.d * BANK_STOP * R.RR, 'open');
  const done = m15.filter(x => x.t + M15 <= now), c = done[done.length - 1], at = c.t + M15;
  if (now - at <= LATE && last.t >= at) {                                    // одна зона — один сигнал
    const { signal: s } = E.decide(done, D.h4, D.d1, at, C);
    if (s && !(st.zones || []).includes(s.id)) { const n = added.length; add('ict', '15m', s.dir, at, s.entry, s.stop, s.target, s.market ? 'open' : 'wait'); if (added.length > n) st.zones = [...(st.zones || []), s.id].slice(-40); }
  }
  const all = [...st.signals, ...added], rest = all.length - KEEP;
  st.signals = all.filter((s, i) => i >= rest || live(s));
  return added;
}

async function load(now, feed) {
  const page = (tf, days) => feed.page(tf, Math.floor((now - days * D1) / 1000), Math.floor(now / 1000));
  return { m15: await page(M15, 40), h1: await page(H1, 300), h4: await page(H4, 300), d1: await page(D1, 120) };
}

// Раз в 15 минут. Ошибка связи ничего не меняет: попробуем в следующую проверку бота
async function nasRun(dir, now = Date.now(), get = load, feed = new Feed({ retry: 4e3, timeout: 12e3 })) {
  const f = path.join(dir, 'nas.json'), slot = Math.floor(now / M15); let st = null, t;
  try { st = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { /* первого файла ещё нет */ }
  if (!st || !Array.isArray(st.signals)) st = { kind: 'monvy-nas-signals', version: 1, signals: [] };
  if (st.slot === slot) return [];
  try {
    const D = await Promise.race([get(now, feed), new Promise((_, no) => { t = setTimeout(() => no(new Error('Deriv отвечает слишком долго')), 6e4); })]);
    if (!D.m15.length || D.h1.length < 230 || D.h4.length < C.minHtf) throw new Error('мало истории');
    const added = scan(st, D, now), x = D.m15[D.m15.length - 1];
    Object.assign(st, { at: now, slot, market: now - x.t < 2 * M15 ? 'open' : 'closed', price: x.close });
    fs.writeFileSync(f, JSON.stringify(st) + '\n');
    return added;
  } finally { clearTimeout(t); feed.close(); }
}
module.exports = { nasRun, scan, agg, follow };
