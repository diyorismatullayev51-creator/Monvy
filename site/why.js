/* Почему бот вошёл и чего он ждёт сейчас. Те же правила, что в agent/h4sig.js, agent/cvdsig.js и agent/signal.js; BANK ENTRY, ICT Liquidity, MSS и EM — общие файлы bank-rule.js, liq-rule.js, mss-rule.js и em-rule.js
   (сверку с ними делает tests/why.test.cjs). Только показ: в журнал, сделки и работу бота ничего не пишет. */
(root => {
  'use strict';
  const REST = 'https://data-api.binance.vision/api/v3';
  const MS = { '1m': 6e4, '5m': 3e5, '15m': 9e5, '1h': 36e5, '4h': 144e5, '1d': 864e5 };
  const HTF = { '1m': '1h', '5m': '4h', '15m': '4h' }, HTF_NAME = { '1h': '1ч', '4h': '4ч' };
  const marketClosed = ms => { const d = new Date(ms), w = d.getUTCDay(), h = d.getUTCHours(); return (w === 5 && h >= 22) || w === 6 || (w === 0 && h < 23); };
  const f = v => (+v).toFixed(2);
  const BR = typeof require === 'function' && typeof module !== 'undefined' ? require('./bank-rule.js') : root.BankRule;
  const LR = typeof require === 'function' && typeof module !== 'undefined' ? require('./liq-rule.js') : root.LiqRule;
  const MR = typeof require === 'function' && typeof module !== 'undefined' ? require('./mss-rule.js') : root.MssRule;
  const GB = typeof require === 'function' && typeof module !== 'undefined' ? require('./gold-bars.js') : root.GoldBars;
  const ER = typeof require === 'function' && typeof module !== 'undefined' ? require('./em-rule.js') : root.EmRule;

  // ── Свечи ──
  const bar = k => ({ t: k[0], time: k[0] / 1000, open: +k[1], high: +k[2], low: +k[3], close: +k[4], vol: +k[5], n: +k[8], buy: +k[9] });
  async function get(sym, tf, from, to) {
    const parts = [];
    for (let s = from; s < to; s += 1000 * MS[tf]) parts.push(s);
    const all = await Promise.all(parts.map(async s => {
      const r = await fetch(`${REST}/klines?symbol=${sym}&interval=${tf}&startTime=${s}&endTime=${Math.min(to, s + 1000 * MS[tf]) - 1}&limit=1000`);
      if (!r.ok) throw new Error('Binance ' + r.status);
      return (await r.json()).map(bar);
    }));
    return all.flat();
  }
  // 300 дней часовых свечей нужны для EMA200 на 4h; держим в памяти 5 минут
  let hist = null, histAt = 0;
  function history(now = Date.now()) {
    if (!hist || now - histAt > 3e5) {
      histAt = now;
      hist = get('PAXGUSDT', '1h', Math.floor((now - 300 * 864e5) / MS['1h']) * MS['1h'], now).catch(e => { hist = null; throw e; });
    }
    return hist;
  }

  // XAUUSD Deriv: те же окна, что у бота (gold-bars.js). at — момент сделки, to — до какого времени брать цены
  const dv = async (tf, from, to) => (await root.GoldFeed.candles(tf, 1400, 'frxXAUUSD', { start: from / 1000, end: Math.floor(Math.min(to, Date.now()) / 1000) })).map(k => ({ t: k[0], open: k[1], high: k[2], low: k[3], close: k[4] }));
  const dvAll = (names, at, to) => Promise.all(names.map(([tf, d]) => dv(tf, GB.from(at, GB.DAYS[d]), to)));
  async function trendBars(at, to) { const [m15, h4, h1] = await dvAll([['15m', 'm15'], ['4h', 'h4long'], ['1h', 'h1']], at, to); return { h4: GB.join(h4, m15, GB.H4), h1: GB.join(h1, m15, GB.H1) }; }

  // ── Правила стратегий ──
  function toH4(h1) {
    const out = [];
    for (const x of h1) {
      if (marketClosed(x.t)) continue;
      const t = Math.floor(x.t / MS['4h']) * MS['4h'], l = out[out.length - 1];
      if (l && l.t === t) { l.high = Math.max(l.high, x.high); l.low = Math.min(l.low, x.low); l.close = x.close; l.vol += x.vol; l.buy += x.buy; }
      else out.push({ t, start: x.t, open: x.open, high: x.high, low: x.low, close: x.close, vol: x.vol, buy: x.buy });
    }
    return out;
  }
  const toH1 = h1 => h1.filter(x => !marketClosed(x.t)).map(x => ({ ...x, start: x.t }));
  const chan = (b, i, n) => { let hi = -Infinity, lo = Infinity; for (let j = i - n; j < i; j++) { hi = Math.max(hi, b[j].high); lo = Math.min(lo, b[j].low); } return { hi, lo }; };
  // Свинги (фрактал 3) и дивергенции CVD: div[i] = { d, stop, now, prev }; H и L — последние свинги
  function swings(b) {
    const div = Array(b.length).fill(null), cvd = []; let c = 0, H = null, L = null;
    b.forEach(x => cvd.push(c += 2 * x.buy - x.vol));
    for (let i = 6; i < b.length; i++) {
      const k = i - 3, near = [k - 3, k - 2, k - 1, k + 1, k + 2, k + 3];
      if (near.every(j => b[j].high < b[k].high)) {
        const u = { k, v: b[k].high, c: cvd[k] };
        if (H && k - H.k <= 60 && u.c > H.c && u.v < H.v) div[i] = { d: -1, stop: u.v + 0.2, now: u, prev: H };
        H = u;
      }
      if (near.every(j => b[j].low > b[k].low)) {
        const u = { k, v: b[k].low, c: cvd[k] };
        if (L && k - L.k <= 60 && u.c < L.c && u.v > L.v) div[i] = { d: 1, stop: u.v - 0.2, now: u, prev: L };
        L = u;
      }
    }
    return { div, H, L };
  }
  function prep(b) {
    const e200 = [], e20 = [], e100 = [], atr = [];
    let e = b[0].close, q = e, s = e, a = null, p = e;
    b.forEach(x => {
      e200.push(e = x.close * 2 / 201 + e * (1 - 2 / 201)); e20.push(q = x.close * 2 / 21 + q * (1 - 2 / 21)); e100.push(s = x.close * 2 / 101 + s * (1 - 2 / 101));
      const tr = Math.max(x.high - x.low, Math.abs(x.high - p), Math.abs(x.low - p));
      atr.push(a = a === null ? tr : a + (tr - a) / 14); p = x.close;
    });
    return { e200, e20, e100, atr, ...swings(b) };
  }
  const trend = (b, q, i) => b[i].close > q.e200[i] && q.e200[i] > q.e200[i - 10] ? 1 : b[i].close < q.e200[i] && q.e200[i] < q.e200[i - 10] ? -1 : 0;
  const side = (q, i) => Math.sign(q.e20[i] - q.e100[i]);
  // Сигнал свечи i, вход — открытие следующей
  function signal(kind, b, q, i) {
    const nx = b[i + 1]; if (!nx || i < 210) return null;
    const tr = kind === 'ema' ? side(q, i) : trend(b, q, i); if (!tr) return null;
    let d, stop;
    if (kind === 'ema') { if (side(q, i - 1) === tr) return null; d = tr; stop = nx.open - d * 3 * q.atr[i]; }
    else if (kind === 'brk') { const c = chan(b, i, 20); d = b[i].close > c.hi ? 1 : b[i].close < c.lo ? -1 : 0; stop = nx.open - d * 2 * q.atr[i]; }
    else { if (!q.div[i]) return null; ({ d, stop } = q.div[i]); }
    if (d !== tr) return null;
    const risk = (nx.open - stop) * d;
    return risk <= Math.max(1.5, 0.3 * q.atr[i]) ? null : { d, entry: nx.open, stop, at: nx.start };
  }

  // ── Слова ──
  const ok = text => ({ ok: true, text }), no = text => ({ ok: false, text }), info = text => ({ ok: null, text });
  const divLines = (x, b) => x.d < 0
    ? [ok(`Цена сделала максимум ${f(x.now.v)}, ниже прошлого ${f(x.prev.v)}`), ok('CVD при этом выше прошлого: покупали, но цена не выросла')]
    : [ok(`Цена сделала минимум ${f(x.now.v)}, выше прошлого ${f(x.prev.v)}`), ok('CVD при этом ниже прошлого: продавали, но цена не упала')];
  const trendLine = (b, q, i, d) => ok(d > 0 ? `Тренд вверх: цена ${f(b[i].close)} выше EMA200 ${f(q.e200[i])}` : `Тренд вниз: цена ${f(b[i].close)} ниже EMA200 ${f(q.e200[i])}`);
  function explain(kind, b, q, i, d) {
    if (kind === 'brk') { const c = chan(b, i, 20); return [
      ok(d > 0 ? `Свеча 4h закрылась по ${f(b[i].close)}, выше максимума 20 прошлых свечей ${f(c.hi)}` : `Свеча 4h закрылась по ${f(b[i].close)}, ниже минимума 20 прошлых свечей ${f(c.lo)}`),
      trendLine(b, q, i, d), info(`Стоп: 2 ATR от входа, это ${f(2 * q.atr[i])} $`)]; }
    if (kind === 'ema') return [
      ok(d > 0 ? `EMA20 пересекла EMA100 вверх: ${f(q.e20[i])} и ${f(q.e100[i])}` : `EMA20 пересекла EMA100 вниз: ${f(q.e20[i])} и ${f(q.e100[i])}`), info(`Стоп: 3 ATR от входа, это ${f(3 * q.atr[i])} $`)];
    return [...divLines(q.div[i], b), trendLine(b, q, i, d), info('Стоп за этим экстремумом, тейк 2R')];
  }

  // Старшие ТФ на момент сделки: последняя свеча тогда была не закрыта, собираем её из мелких
  function cut(big, small, ms, at) {
    const t0 = Math.floor(at / ms) * ms, part = small.filter(x => x.t >= t0 && x.t < at), out = big.filter(x => x.t < t0);
    if (part.length) out.push({ ...part[0], t: t0, time: t0 / 1000, high: Math.max(...part.map(x => x.high)), low: Math.min(...part.map(x => x.low)), close: part[part.length - 1].close,
      vol: part.reduce((a, x) => a + x.vol, 0), buy: part.reduce((a, x) => a + x.buy, 0) });
    return out;
  }
  const same = (r, t) => { const x = r && r.trade; return x && (x.dir > 0) === (t.side === 'BUY') && Math.abs(x.entry - t.entry) <= Math.max(.5, t.entry * 1e-4) ? r.checks : null; };
  async function ictBasis(ev, tf, bn) {
    const at = Date.parse(ev.at), t = ev.trade;
    if (ev.src === 'deriv') { const [m15, h4, d1] = await dvAll([['15m', 'm15'], ['4h', 'h4'], ['1d', 'd1']], at, at), x = GB.ict(m15, h4, d1, at); return same(root.ICT.analyze(x.bars, x.htf, x.daily, { htfName: '4H', now: new Date(at), maxStop: 15 }), t); }
    const end = Math.floor(at / MS[tf]) * MS[tf], h = HTF[tf], hs = tf === '1m' ? '5m' : '15m';
    const [b, big, fine, days, d15] = await Promise.all([get(bn, tf, end - 1000 * MS[tf], end), get(bn, h, end - 500 * MS[h], end), get(bn, hs, Math.floor(at / MS[h]) * MS[h], at), get(bn, '1d', end - 60 * MS['1d'], end), get(bn, '15m', Math.floor(at / 864e5) * 864e5, at)]);
    const r = root.ICT.analyze(b, cut(big, fine, MS[h], at), cut(days, d15, MS['1d'], at), { htfName: ev.origin === 'chart' ? HTF_NAME[h] : '4H', now: new Date(at), ...(bn === 'PAXGUSDT' ? { maxStop: 15 } : {}) });
    return same(r, t);
  }
  // Основа для входа: пересчитываем правило по тем же свечам. Не сошлось со сделкой — честно возвращаем null
  async function basis(ev, bn = 'PAXGUSDT') {
    const at = Date.parse(ev.at), t = ev.trade, d = t.side === 'BUY' ? 1 : -1, near = (a, b) => Math.abs(a - b) < .02;
    if (ev.origin === 'bank') {
      const b = await bankHours(at, at + 9e5), i = b.findIndex(x => x.t === at) - 1, s = i > 0 && BR.signal(b, i);
      return s && s.d === d && near(s.entry, t.entry) ? bankWhy(b, i, s) : null;
    }
    if (ev.origin === 'liq') {
      const { b, h4 } = await liqBars(at, at + 9e5), i = b.findIndex(x => x.t === at) - 1, s = i > 0 && LR.signal(b, h4, i);
      return s && s.d === d && near(s.entry, t.entry) ? liqWhy(b, i, s) : null;
    }
    if (ev.origin === 'mss') {
      const { b, h4 } = await liqBars(at, at + 9e5), i = b.findIndex(x => x.t === at) - 1, s = i > 0 && MR.signal(b, h4, i);
      return s && s.d === d && near(s.entry, t.entry) ? mssWhy(s) : null;
    }
    if (ev.origin === 'em') {
      const { b, h4 } = await liqBars(at, at + 9e5), q = h4.filter(x => x.t < at), s = ER.signal(q, q.length - 1, b.find(x => x.t === at));
      return s && s.d === d && near(s.entry, t.entry) ? emWhy(s) : null;
    }
    if (ev.h4) {
      const h1 = ev.src === 'deriv' ? null : (await history()).filter(x => x.t <= at), b = h1 ? (ev.tf === '4h' ? toH4(h1) : toH1(h1)) : (await trendBars(at, at + 9e5))[ev.tf === '4h' ? 'h4' : 'h1'], i = b.findIndex(x => x.start === at) - 1;
      if (i < 210) return null;
      const q = prep(b), s = signal(ev.strat, b, q, i);
      return s && s.d === d && near(s.entry, t.entry) ? explain(ev.strat, b, q, i, d) : null;
    }
    if (ev.origin === 'cvd') {
      const tf = ev.tf || '1h', b = await get(bn, tf, at - 400 * MS[tf], at), i = b.length - 1, x = swings(b).div[i];
      return x && x.d === d && near(b[i].close, t.entry) ? [...divLines(x, b), info('Стоп за этим экстремумом, тейк 2R')] : null;
    }
    for (const tf of ev.tf ? [ev.tf] : ev.src === 'deriv' ? ['15m'] : ['15m', '5m']) { const r = HTF[tf] && await ictBasis(ev, tf, bn); if (r) return r; }
    return null;
  }

  // ── BANK ENTRY: цены Deriv XAUUSD ──
  async function bankHours(at, to) {
    const D = 864e5, rows = await root.GoldFeed.candles('15m', 1400, 'frxXAUUSD', { start: Math.floor((at - 12 * D) / D) * D / 1000, end: Math.floor(Math.min(to, Date.now()) / 1000) });
    return BR.hours(rows.map(k => ({ t: k[0], open: k[1], high: k[2], low: k[3], close: k[4] })));
  }
  const way = (name, x) => x && x.d ? info(x.d > 0 ? `${name}: вверх` : `${name}: вниз`) : info(`${name}: без направления`);
  function bankWhy(b, i, s) {
    const x = b[i], up = s.d > 0;
    return [ok(up ? 'Прошлый день и последняя 4h закрылись вверх' : 'Прошлый день и последняя 4h закрылись вниз'),
      ok(up ? `Свеча 1h проколола минимум прошлого часа ${f(s.level)} и закрылась выше: ${f(x.close)}` : `Свеча 1h проколола максимум прошлого часа ${f(s.level)} и закрылась ниже: ${f(x.close)}`),
      info('Стоп 45 пипсов, тейк 90 пипсов')];
  }
  function bankWait(all, now) {
    const b = all.filter(x => x.t + BR.H1 <= now), i = b.length - 1;
    if (i < 1) return bankNone();
    const z = BR.bias(b, i), q = b[i], px = all[all.length - 1].close, base = { kind: 'bank', src: 'deriv', tf: '1h', bars: all.slice(-90), price: px, plan: null, levels: [] };
    const top = [way('Прошлый день', z.d1), way('Последняя 4h', z.h4)];
    if (!z.d) return { ...base, lines: [...top, no('Ждём, когда день и 4h смотрят в одну сторону')] };
    const lv = z.d > 0 ? q.low : q.high;
    return { ...base, d: z.d, levels: [lv], lines: [...top, no(z.d > 0 ? `Для BUY: прокол ${f(lv)} и закрытие часа выше` : `Для SELL: прокол ${f(lv)} и закрытие часа ниже`), info('Стоп 45 пипсов, тейк 90 пипсов')] };
  }
  const bankNone = () => ({ kind: 'bank', src: 'deriv', tf: '1h', bars: null, plan: null, levels: [], lines: [info('Нет свечей Deriv. Попробую ещё раз через минуту.')] });

  // ── ICT Liquidity: цены Deriv XAUUSD, 15m и уровни 4h ──
  async function liqBars(at, to) {
    const w = LR.from(at), one = async (tf, a, z) => (await root.GoldFeed.candles(tf, 1400, 'frxXAUUSD', { start: a / 1000, end: Math.floor(Math.min(z, Date.now()) / 1000) })).map(k => ({ t: k[0], open: k[1], high: k[2], low: k[3], close: k[4] })).filter(x => !marketClosed(x.t));
    const [h1, b] = await Promise.all([one('1h', w.h1, w.m15 - 1), one('15m', w.m15, to)]);
    return { b, h4: LR.join(h1, b) };
  }
  function liqWhy(b, i, s) {
    const c = f(b[i].close);
    return [ok(s.d > 0 ? 'Тренд 4h вверх' : 'Тренд 4h вниз'),
      ok(s.d > 0 ? `Цена проколола старый минимум 4h ${f(s.level)} и вернулась выше` : `Цена проколола старый максимум 4h ${f(s.level)} и вернулась ниже`),
      ok(s.d > 0 ? `Слом структуры: 15m закрылась по ${c}, выше ${f(s.line)}` : `Слом структуры: 15m закрылась по ${c}, ниже ${f(s.line)}`), info('Стоп 100 пипсов, тейк 100 пипсов')];
  }
  function liqWait(all, h4, now) {
    const b = all.filter(x => x.t + LR.M15 <= now); if (!b.length || h4.length < 50) return liqNone();
    const z = LR.scan(b, h4), px = all[all.length - 1].close, base = { kind: 'liq', src: 'deriv', tf: '15m', bars: all.slice(-90), price: px, plan: null, levels: [] };
    if (!z.d) return { ...base, lines: [no('Нет ясного тренда 4h')] };
    const way = ok(z.d > 0 ? 'Тренд 4h вверх' : 'Тренд 4h вниз'), stop = info('Стоп 100 пипсов, тейк 100 пипсов'), p = z.pend[z.pend.length - 1];
    if (p) return { ...base, d: p.d, levels: [p.p, p.line], lines: [way, ok(p.d > 0 ? `Минимум 4h ${f(p.p)} проколот` : `Максимум 4h ${f(p.p)} проколот`), no(p.d > 0 ? `Ждём закрытие 15m выше ${f(Math.max(p.p, p.line))}` : `Ждём закрытие 15m ниже ${f(Math.min(p.p, p.line))}`), stop] };
    const lv = z.levels.filter(x => x.d === z.d).map(x => x.p).sort((a, c) => Math.abs(a - px) - Math.abs(c - px))[0];
    if (!lv) return { ...base, d: z.d, lines: [way, no('Рядом нет нетронутого уровня 4h')] };
    return { ...base, d: z.d, levels: [lv], lines: [way, no(z.d > 0 ? `Для BUY: прокол минимума 4h ${f(lv)} и слом вверх на 15m` : `Для SELL: прокол максимума 4h ${f(lv)} и слом вниз на 15m`), stop] };
  }
  const liqNone = () => ({ kind: 'liq', src: 'deriv', tf: '15m', bars: null, plan: null, levels: [], lines: [info('Нет свечей Deriv. Попробую ещё раз через минуту.')] });

  // ── MSS 15m: те же свечи, что у ICT Liquidity, только SELL ──
  const mssTop = s => ok(`Ложный пробой: цена проколола максимум 3h ${f(s.hi)} и закрылась ниже`), mssEnd = () => info('Стоп за вершиной прокола, тейк 3R');
  const mssWhy = s => [ok('Тренд 4h вниз'), mssTop(s), ok(`MSS: 15m закрылась ниже ${f(s.level)}`), ok(`Ретест: цена вернулась к ${f(s.level)} и закрылась ниже`), mssEnd()];
  function mssWait(all, h4, now) {
    const b = all.filter(x => x.t + MR.M15 <= now), i = b.length - 1; if (i < MR.TOP || h4.length < 50) return mssNone();
    const d = MR.trend(h4, now), base = { kind: 'mss', src: 'deriv', tf: '15m', bars: all.slice(-90), price: all[all.length - 1].close, plan: null, levels: [] };
    if (d >= 0) return { ...base, lines: [no(d ? 'Тренд 4h вверх' : 'Нет ясного тренда 4h'), info('Эта стратегия только продаёт, ждём тренд 4h вниз')] };
    const way = ok('Тренд 4h вниз'), l = MR.live(b, i).filter(x => !x.retest), s = l.find(x => x.shift) || l[0];
    if (!s) { const hi = MR.top(b, b.length); return { ...base, d, levels: [hi], lines: [way, no(`Для SELL: ложный пробой максимума 3h ${f(hi)}`), mssEnd()] }; }
    return { ...base, d, levels: [s.level], lines: [way, mssTop(s), ...(s.shift ? [ok(`MSS: 15m закрылась ниже ${f(s.level)}`), no(`Ждём возврат к ${f(s.level)} и красную свечу 15m`)] : [no(`Ждём MSS: закрытие 15m ниже ${f(s.level)}`)]), mssEnd()] };
  }
  const mssNone = () => ({ ...liqNone(), kind: 'mss' });

  // ── EM 4h: модели SN и X3 Third на тех же свечах ──
  const emX3 = () => ok('Свеча X3 на 4h пробила максимум и минимум прошлой свечи'), emEnd = () => info('Стоп на true stop, тейк 2R');
  const emWhy = s => [emX3(), ok(s.kind === 'sn' ? (s.d > 0 ? `SN: минимум ${f(s.stop)} устоял, следующая свеча закрылась вверх` : `SN: максимум ${f(s.stop)} устоял, следующая свеча закрылась вниз`)
    : (s.d > 0 ? `Third: третий прокол вниз до ${f(s.stop)}, свеча закрылась обратно` : `Third: третий прокол вверх до ${f(s.stop)}, свеча закрылась обратно`)), emEnd()];
  function emWait(all, h4, now) {
    const b = h4.filter(x => x.t + ER.H4 <= now), i = b.length - 1; if (i < 5 || !all.length) return emNone();
    const s = ER.live(b, i), base = { kind: 'em', src: 'deriv', tf: '4h', bars: h4.slice(-90), price: all[all.length - 1].close, plan: null, levels: [] };
    if (!s) return { ...base, levels: [b[i].high, b[i].low], lines: [no('Прошлая свеча ещё не X3'), no(`Ждём X3 свечу 4h: пробой ${f(b[i].high)} и ${f(b[i].low)}`), emEnd()] };
    const hold = no(s.d > 0 ? `Для BUY: 4h держит минимум ${f(s.level)} и закрывается вверх` : `Для SELL: 4h держит максимум ${f(s.level)} и закрывается вниз`);
    return { ...base, d: s.d, levels: [s.level], lines: [emX3(), ...(s.n ? [info(s.d > 0 ? `Проколов вниз после X3: ${s.n} из 3` : `Проколов вверх после X3: ${s.n} из 3`)] : [hold]), ...(s.n === 2 ? [no(`Ждём третий прокол ${f(s.level)} и закрытие 4h обратно`)] : []), emEnd()] };
  }
  const emNone = () => ({ ...liqNone(), kind: 'em', tf: '4h' });

  // ── Чего стратегии ждут сейчас ──
  function wait(kind, all, tf, now) {
    const b = all.filter(x => x.t + MS[tf] <= now), i = b.length - 1, q = prep(b), px = all[all.length - 1].close;
    const base = { kind, src: kind === 'cvd' ? 'binance' : 'deriv', tf, bars: all.slice(-90), price: px, plan: null, levels: [] };
    if (kind === 'brk') {
      const c = chan(b, b.length, 20), d = trend(b, q, i);
      if (!d) return { ...base, lines: [no(`Нет ясного тренда по EMA200 ${f(q.e200[i])}`), info('Пока тренда нет, вход запрещён')], levels: [c.hi, c.lo] };
      const lv = d > 0 ? c.hi : c.lo;
      return { ...base, d, lines: [trendLine(b, q, i, d), no(d > 0 ? `Ждём закрытие 4h выше ${f(lv)}, сейчас ${f(px)}` : `Ждём закрытие 4h ниже ${f(lv)}, сейчас ${f(px)}`)],
        plan: { side: d > 0 ? 'BUY' : 'SELL', entry: lv, stop: lv - d * 2 * q.atr[i], target: 0 }, levels: [lv] };
    }
    if (kind === 'ema') {
      const d = -side(q, i) || 1, gap = Math.abs(q.e20[i] - q.e100[i]);
      return { ...base, d, lines: [info(d > 0 ? `EMA20 ниже EMA100 на ${f(gap)} $` : `EMA20 выше EMA100 на ${f(gap)} $`), no(d > 0 ? 'Ждём пересечение вверх, тогда BUY' : 'Ждём пересечение вниз, тогда SELL'), info(`Стоп будет 3 ATR от входа, это ${f(3 * q.atr[i])} $`)] };
    }
    const d = tf === '4h' ? trend(b, q, i) : 0, fresh = u => u && i - u.k <= 60, L = [];
    if (tf === '4h') L.push(d ? trendLine(b, q, i, d) : no(`Нет ясного тренда по EMA200 ${f(q.e200[i])}`));
    if (fresh(q.H) && (tf !== '4h' || d < 0)) L.push(no(`Для SELL: максимум ниже ${f(q.H.v)}, а CVD выше прошлого`));
    if (fresh(q.L) && (tf !== '4h' || d > 0)) L.push(no(`Для BUY: минимум выше ${f(q.L.v)}, а CVD ниже прошлого`));
    L.push(info('Стоп за этим экстремумом, тейк 2R'));
    return { ...base, d, lines: L, levels: [fresh(q.H) && d <= 0 && q.H.v, fresh(q.L) && d >= 0 && q.L.v].filter(Boolean) };
  }
  async function ideas(now = Date.now()) {
    const bank = root.GoldFeed ? bankHours(now, now).then(b => bankWait(b, now)).catch(bankNone) : bankNone();
    const m15 = root.GoldFeed ? liqBars(now, now) : Promise.reject(new Error('нет Deriv'));
    const liq = m15.then(x => liqWait(x.b, x.h4, now)).catch(liqNone), mss = m15.then(x => mssWait(x.b, x.h4, now)).catch(mssNone), em = m15.then(x => emWait(x.b, x.h4, now)).catch(emNone);
    const none = (kind, tf) => ({ ...liqNone(), kind, tf }), tr = root.GoldFeed ? trendBars(now, now) : Promise.reject(new Error('нет Deriv'));
    const brk = tr.then(x => wait('brk', x.h4, '4h', now)).catch(() => none('brk', '4h')), ema = tr.then(x => wait('ema', x.h1, '1h', now)).catch(() => none('ema', '1h'));
    const cvd = history(now).then(h => { const h1 = h.filter(x => x.t <= now); return [wait('cvd', h1.slice(-400), '1h', now), wait('cvd', toH4(h1), '4h', now)]; }).catch(() => [0, 1].map(i => ({ kind: 'cvd', tf: i ? '4h' : '1h', bars: null, plan: null, levels: [], lines: [info('Нет свечей Binance. Попробую ещё раз через минуту.')] })));
    // CVD 1h бот считает по всем часам, включая выходные, как и здесь
    const [cvd1h, cvd4h] = await cvd;
    return { cvd1h, cvd4h, brk: await brk, ema: await ema, bank: await bank, liq: await liq, mss: await mss, em: await em };
  }

  const api = { basis, ideas, wait, bankWait, bankWhy, liqWait, liqWhy, mssWait, mssWhy, emWait, emWhy, toH4, toH1, trendBars, prep, signal, swings, marketClosed };
  if (typeof module !== 'undefined') module.exports = api; else root.Why = api;
})(typeof window === 'undefined' ? globalThis : window);
