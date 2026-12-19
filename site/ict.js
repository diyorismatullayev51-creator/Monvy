/* Monvy — авто-анализ по модели ICT (конспект Bootcamp 2.0).
   Чистые функции: на входе свечи {t, open, high, low, close}, на выходе зоны, уровни и идея сделки.
   Числовые параметры (ATR-множители, допуски) — подбираемые, в курсе их нет. */
(function (root) {
  'use strict';

  const P = {
    atrLen: 14,
    dispK: 1.5,        // displacement: тело > 1.5·ATR
    eqTol: 0.1,        // equal highs/lows: разница ≤ 0.1·ATR
    fvgMin: 0.05,      // FVG меньше 0.05·ATR не считаем
    lookback: 80,      // сколько последних свечей ищем сбор ликвидности
    mssWithin: 30,     // MSS должен случиться не позже чем через 30 свечей после сбора
    stopPad: 0.1,      // запас стопа за экстремумом, в ATR
    minRR: 1,          // цель — ликвидность не ближе 1R
  };

  /* ── базовые расчёты ── */
  function atr(b, n = P.atrLen) {
    const out = new Array(b.length).fill(0);
    let s = 0;
    for (let i = 0; i < b.length; i++) {
      const tr = i ? Math.max(b[i].high - b[i].low, Math.abs(b[i].high - b[i - 1].close), Math.abs(b[i].low - b[i - 1].close)) : b[i].high - b[i].low;
      if (i < n) { s += tr; out[i] = s / (i + 1); } else out[i] = (out[i - 1] * (n - 1) + tr) / n;
    }
    return out;
  }
  function ema(vals, n) {
    const k = 2 / (n + 1), out = [];
    vals.forEach((v, i) => out.push(i ? v * k + out[i - 1] * (1 - k) : v));
    return out;
  }
  const body = x => Math.abs(x.close - x.open);

  /* Swing: фрактал. side=1 — классические 3 свечи, side=2 — 5 свечей (для ликвидности, меньше шума). */
  function swings(b, side = 1) {
    const hi = [], lo = [];
    for (let i = side; i < b.length - side; i++) {
      let h = true, l = true;
      for (let k = 1; k <= side; k++) {
        if (!(b[i].high > b[i - k].high && b[i].high >= b[i + k].high)) h = false;
        if (!(b[i].low < b[i - k].low && b[i].low <= b[i + k].low)) l = false;
      }
      if (h) hi.push({ i, p: b[i].high, conf: i + side });
      if (l) lo.push({ i, p: b[i].low, conf: i + side });
    }
    return { hi, lo };
  }

  /* Структура: BOS — закрытие телом за swing по тренду; MSS (CHoCH) — первое закрытие против тренда. */
  function structure(b, a) {
    const sw = swings(b, 1);
    const byConf = new Map();
    sw.hi.forEach(s => byConf.set('h' + s.conf, s));
    sw.lo.forEach(s => byConf.set('l' + s.conf, s));
    let sh = null, sl = null, trend = 0;
    const events = [];
    for (let j = 0; j < b.length; j++) {
      const nh = byConf.get('h' + j), nl = byConf.get('l' + j);
      if (nh) sh = nh;
      if (nl) sl = nl;
      const disp = Math.max(body(b[j]), j ? body(b[j - 1]) : 0) > P.dispK * a[j];
      if (sh && b[j].close > sh.p) {
        events.push({ type: trend === -1 ? 'MSS' : 'BOS', dir: 1, i: j, from: sh.i, level: sh.p, disp });
        trend = 1; sh = null;
      } else if (sl && b[j].close < sl.p) {
        events.push({ type: trend === 1 ? 'MSS' : 'BOS', dir: -1, i: j, from: sl.i, level: sl.p, disp });
        trend = -1; sl = null;
      }
    }
    return { trend, events, sw };
  }

  /* FVG и IFVG. Бычий: low[i] > high[i-2]; медвежий: high[i] < low[i-2].
     Закрытие телом за серединой — зона слабая; закрытие насквозь — IFVG (роль меняется). */
  function gaps(b, a) {
    const out = [];
    for (let i = 2; i < b.length; i++) {
      const x = b[i - 2], z = b[i];
      let g = null;
      if (z.low > x.high && z.low - x.high >= P.fvgMin * a[i]) g = { dir: 1, lo: x.high, hi: z.low };
      else if (z.high < x.low && x.low - z.high >= P.fvgMin * a[i]) g = { dir: -1, lo: z.high, hi: x.low };
      if (!g) continue;
      g.i = i - 1; g.born = i; g.ce = (g.lo + g.hi) / 2; g.state = 'fvg'; g.inv = -1; g.end = -1; g.touched = false;
      for (let j = i + 1; j < b.length && g.end < 0; j++) {
        const c = b[j].close;
        if (g.state === 'ifvg') {                        // после инверсии зона работает в обратную сторону
          if (g.dir === 1 ? c > g.hi : c < g.lo) g.end = j;
          else if (g.dir === 1 ? b[j].high >= g.lo : b[j].low <= g.hi) g.touched = true;
          continue;
        }
        if (g.dir === 1 ? c < g.lo : c > g.hi) {         // пробит телом насквозь → IFVG
          g.dir = -g.dir; g.state = 'ifvg'; g.inv = j; g.touched = false;
        } else if (g.state === 'fvg' && (g.dir === 1 ? c < g.ce : c > g.ce)) g.state = 'weak';
        else if (g.dir === 1 ? b[j].low <= g.hi : b[j].high >= g.lo) g.touched = true;
      }
      out.push(g);
    }
    return out;
  }

  /* Ликвидность: swing high/low (5 свечей), равные вершины/донья, PDH/PDL, PWH/PWL. */
  function liquidity(b, a, daily) {
    const sw = swings(b, 2), last = b.length - 1, A = a[last];
    const lv = [];
    const take = (s, side) => {
      let sweptAt = -1;
      for (let j = s.conf + 1; j <= last; j++) if (side > 0 ? b[j].high > s.p : b[j].low < s.p) { sweptAt = j; break; }
      lv.push({ side, p: s.p, i: s.i, from: s.conf, kind: 'swing', sweptAt });
    };
    sw.hi.forEach(s => take(s, 1));
    sw.lo.forEach(s => take(s, -1));
    // Equal highs/lows среди нетронутых
    [1, -1].forEach(side => {
      const open = lv.filter(l => l.side === side && l.kind === 'swing' && l.sweptAt < 0);
      open.forEach((l, k) => {
        const twin = open.slice(k + 1).find(o => Math.abs(o.p - l.p) <= P.eqTol * A);
        if (twin) { l.kind = 'eq'; twin.kind = 'eq-dup'; }
      });
    });
    if (daily && daily.length > 2) {
      const dayStart = daily[daily.length - 1].t;
      const firstToday = b.findIndex(x => x.t >= dayStart);
      const pd = daily[daily.length - 2];
      const wk = t => Math.floor((t / 864e5 + 3) / 7);
      const cw = wk(dayStart);
      const prevW = daily.filter(d => wk(d.t) === cw - 1);
      const lvl = (side, p, kind, from) => {
        let sweptAt = -1;
        for (let j = Math.max(0, from); j <= last; j++) if (side > 0 ? b[j].high > p : b[j].low < p) { sweptAt = j; break; }
        lv.push({ side, p, i: Math.max(0, from), from: Math.max(0, from), kind, sweptAt });
      };
      const fromDay = firstToday < 0 ? last : firstToday;
      lvl(1, pd.high, 'PDH', fromDay); lvl(-1, pd.low, 'PDL', fromDay);
      if (prevW.length) {
        const wStart = b.findIndex(x => wk(x.t) === cw);
        const from = wStart < 0 ? last : wStart;
        lvl(1, Math.max(...prevW.map(d => d.high)), 'PWH', from);
        lvl(-1, Math.min(...prevW.map(d => d.low)), 'PWL', from);
      }
    }
    return lv.filter(l => l.kind !== 'eq-dup');
  }

  /* Сбор ликвидности: тень за уровнем и закрытие телом обратно. */
  function sweeps(b, lv) {
    const out = [], from = Math.max(0, b.length - P.lookback);
    lv.forEach(l => {
      const j = l.sweptAt;
      if (j < from || j < 0) return;
      const x = b[j];
      if (l.side > 0 ? x.close < l.p : x.close > l.p) out.push({ dir: -l.side, i: j, level: l.p, ext: l.side > 0 ? x.high : x.low, kind: l.kind });
    });
    return out.sort((p, q) => p.i - q.i);
  }

  function killzone(now = new Date()) {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: 'numeric', hourCycle: 'h23', weekday: 'short' });
    const parts = Object.fromEntries(f.formatToParts(now).map(p => [p.type, p.value]));
    if (parts.weekday === 'Sat' || parts.weekday === 'Sun') return null;
    const m = +parts.hour * 60 + +parts.minute;
    const zones = [['Лондон', 120, 300], ['Нью-Йорк', 420, 600], ['Нью-Йорк PM', 810, 960]];
    const z = zones.find(([, s, e]) => m >= s && m < e);
    return z ? z[0] : null;
  }

  /* Направление старшего ТФ: структура + EMA 50/200. */
  function bias(h) {
    if (!h || h.length < 60) return { dir: 0, text: 'мало данных старшего ТФ' };
    const a = atr(h), st = structure(h, a);
    const closes = h.map(x => x.close);
    const e50 = ema(closes, 50), e200 = ema(closes, 200);
    const last = h.length - 1, c = closes[last];
    const score = st.trend + Math.sign(c - e50[last]) + (h.length >= 200 ? Math.sign(e50[last] - e200[last]) : 0);
    const dir = Math.abs(score) >= 2 ? Math.sign(score) : 0;
    const parts = [st.trend > 0 ? 'структура вверх' : st.trend < 0 ? 'структура вниз' : 'структуры нет',
      c > e50[last] ? 'цена выше EMA 50' : 'цена ниже EMA 50'];
    if (h.length >= 200) parts.push(e50[last] > e200[last] ? 'EMA 50 выше 200' : 'EMA 50 ниже 200');
    // Диапазон для premium/discount: последний swing high и swing low старшего ТФ
    const sh = st.sw.hi[st.sw.hi.length - 1], sl = st.sw.lo[st.sw.lo.length - 1];
    const range = sh && sl && sh.p > sl.p ? { hi: sh.p, lo: sl.p, eq: (sh.p + sl.p) / 2 } : null;
    return { dir, text: parts.join(', '), range, ema50: e50[last] };
  }

  /* Идея сделки по модели автора: sweep → displacement/MSS → FVG/IFVG → вход на ретесте. */
  function idea(b, a, st, gs, lv, sw, d, fx) {
    const last = b.length - 1, A = a[last], px = b[last].close;
    const sweep = sw.filter(s => s.dir === d).pop();
    if (!sweep) return { d, step: 0 };
    const mss = st.events.find(e => e.dir === d && e.i >= sweep.i && e.i - sweep.i <= P.mssWithin);
    if (!mss) return { d, step: 1, sweep };
    const zones = gs.filter(g => g.dir === d && g.end < 0 && g.state !== 'weak' &&
      (g.state === 'ifvg' ? g.inv >= sweep.i : g.born >= sweep.i));
    const zone = zones.pop();
    if (!zone) return { d, step: 2, sweep, mss };
    let ext = sweep.ext;
    for (let j = sweep.i; j <= Math.max(mss.i, zone.state === 'ifvg' ? zone.inv : zone.born); j++) ext = d > 0 ? Math.min(ext, b[j].low) : Math.max(ext, b[j].high);
    const inZone = px <= zone.hi && px >= zone.lo;
    const entry = inZone ? px : d > 0 ? zone.hi : zone.lo;
    const since = zone.state === 'ifvg' ? zone.inv : zone.born;
    // Свои правила (fx): стоп фиксированный, тейк — ликвидность в коридоре min…max, иначе min
    const stop = fx ? entry - d * fx.stop : ext - d * P.stopPad * A;
    const risk = (entry - stop) * d;
    if (risk <= 0) return { d, step: 2, sweep, mss };
    const open = lv.filter(l => l.side === d && (l.sweptAt < 0 || l.sweptAt > since) && (l.p - entry) * d > 0)
      .sort((p, q) => (p.p - q.p) * d);
    const tg = fx ? open.find(l => (l.p - entry) * d >= fx.tpMin && (l.p - entry) * d <= fx.tpMax)
      : (P.tgSkip ? open.filter(l => (l.p - entry) * d >= P.minRR * risk)[P.tgSkip] : open.find(l => (l.p - entry) * d >= P.minRR * risk));   // P.tgSkip / P.fixRR — только для бэктеста
    const target = P.fixRR && !fx ? entry + d * P.fixRR * risk : tg ? tg.p : entry + d * (fx ? fx.tpMin : 2 * risk);
    const blocker = fx ? open.find(l => (l.p - entry) * d < fx.tpMin) : null;   // ликвидность раньше цели
    const tight = fx ? (ext - stop) * d < 0 : false;                           // стоп ближе экстремума sweep
    for (let j = since + 1; j <= last; j++) {
      if (d > 0 ? b[j].low <= stop : b[j].high >= stop) return { d, step: 2, sweep, mss, dead: 'стоп' };
      if (d > 0 ? b[j].high >= target : b[j].low <= target) return { d, step: 2, sweep, mss, dead: 'цель' };
    }
    return {
      d, step: 3, sweep, mss, zone, entry, stop, target, targetKind: tg ? tg.kind : fx ? 'fixed' : '2R',
      rr: Math.abs(target - entry) / risk, inZone, i: since, blocker, tight,
    };
  }

  /* DVWAP — средняя цена текущего дня (с 00:00 UTC) с учётом объёма. Только для ТФ до 1 часа
     и когда с начала дня прошло хотя бы 4 свечи; иначе null (рано судить). */
  function dvwap(b) {
    const last = b.length - 1;
    if (last < 1 || b[last].t - b[last - 1].t > 36e5) return { on: false };
    const day = Math.floor(b[last].t / 864e5);
    let pv = 0, v = 0, n = 0;
    for (let j = last; j >= 0 && Math.floor(b[j].t / 864e5) === day; j--, n++) {
      const x = b[j]; if (!(x.vol > 0)) continue;
      pv += (x.high + x.low + x.close) / 3 * x.vol; v += x.vol;
    }
    if (!v) return { on: false };
    return { on: true, v: n >= 4 ? pv / v : null };
  }

  /* POC — цена с наибольшим объёмом по свечам [from..to] (объём свечи раскладываем по её диапазону, 60 строк). */
  function pocOf(b, from, to) {
    let lo = Infinity, hi = -Infinity, v = 0;
    for (let j = from; j <= to; j++) { lo = Math.min(lo, b[j].low); hi = Math.max(hi, b[j].high); v += b[j].vol || 0; }
    if (!v || !(hi > lo)) return null;
    const R = 60, step = (hi - lo) / R, rows = new Array(R).fill(0);
    for (let j = from; j <= to; j++) {
      const x = b[j], a = Math.max(0, Math.floor((x.low - lo) / step)), z = Math.min(R - 1, Math.floor((x.high - lo) / step));
      for (let r = a; r <= z; r++) rows[r] += (x.vol || 0) / (z - a + 1);
    }
    let pk = 0; rows.forEach((x, r) => { if (x > rows[pk]) pk = r; });
    return lo + (pk + 0.5) * step;
  }
  /* Фильтр зоны стоимости: шорт только от POC и выше, лонг только от POC и ниже.
     POC берём за последние сутки и за текущий день (с 00:00 UTC) — достаточно любого. Только ТФ до 1 часа. */
  function pocs(b) {
    const last = b.length - 1;
    if (last < 1 || b[last].t - b[last - 1].t > 36e5) return null;
    let r0 = last; while (r0 > 0 && b[r0 - 1].t > b[last].t - 864e5) r0--;
    const day = Math.floor(b[last].t / 864e5);
    let d0 = last; while (d0 > 0 && Math.floor(b[d0 - 1].t / 864e5) === day) d0--;
    return { roll: pocOf(b, r0, last), day: last - d0 >= 3 ? pocOf(b, d0, last) : null };
  }

  const NAMES = { fixed: () => 'фикс.', swing: d => d > 0 ? 'Buyside' : 'Sellside', eq: d => d > 0 ? 'EQH' : 'EQL', PDH: () => 'PDH', PDL: () => 'PDL', PWH: () => 'PWH', PWL: () => 'PWL', '2R': () => '2R' };
  const KIND = { swing: d => d > 0 ? 'swing high' : 'swing low', eq: d => d > 0 ? 'равные вершины' : 'равные донья', PDH: () => 'максимум прошлого дня', PDL: () => 'минимум прошлого дня', PWH: () => 'максимум прошлой недели', PWL: () => 'минимум прошлой недели' };
  const fmtP = v => v >= 1000 ? v.toFixed(1) : v >= 10 ? v.toFixed(2) : v.toFixed(4);

  // RSI(2) по закрытиям часовых свечей, собранных из рабочего ТФ; текущий (неполный) час не берём
  function rsi2h(b) {
    const H = 36e5, cur = Math.floor(b[b.length - 1].t / H), cl = [];
    for (const x of b) { const h = Math.floor(x.t / H); if (h >= cur) break; if (cl.length && cl[cl.length - 1].h === h) cl[cl.length - 1].c = x.close; else cl.push({ h, c: x.close }); }
    if (cl.length < 8) return null;
    let g = 0, l = 0, v = 50;
    for (let i = 1; i < cl.length; i++) { const dd = cl[i].c - cl[i - 1].c, u = Math.max(dd, 0), dn = Math.max(-dd, 0); if (i <= 2) { g += u / 2; l += dn / 2; } else { g = (g + u) / 2; l = (l + dn) / 2; } v = l === 0 ? 100 : 100 - 100 / (1 + g / l); }
    return v;
  }
  function analyze(b, htf, daily, opts = {}) {
    if (!b || b.length < 50) return null;
    const a = atr(b), last = b.length - 1, px = b[last].close;
    const st = structure(b, a);
    const gs = gaps(b, a);
    const lv = liquidity(b, a, daily);
    const sw = sweeps(b, lv);
    const bs = bias(htf);
    const kz = killzone(opts.now);

    // Что рисовать: ближайшие живые зоны и уровни
    // Рисуем минимум: по одной ближайшей FVG и одному уровню ликвидности сверху и снизу
    const live = gs.filter(g => g.end < 0 && g.state === 'fvg' && g.born > last - 400);
    const nearZones = [
      live.filter(g => g.hi >= px).sort((p, q) => p.lo - q.lo)[0],
      live.filter(g => g.lo < px).sort((p, q) => q.hi - p.hi)[0],
    ].filter(Boolean);
    const levels = [1, -1].map(side => lv.filter(l => l.side === side && l.sweptAt < 0 && (l.p - px) * side > 0)
      .sort((p, q) => (p.p - q.p) * side)[0]).filter(Boolean);

    // Идея: сначала по направлению старшего ТФ
    const fx = opts.fixed || null;
    const longI = idea(b, a, st, gs, lv, sw, 1, fx), shortI = idea(b, a, st, gs, lv, sw, -1, fx);
    const main = opts.noTrend ? (longI.step > shortI.step ? longI : shortI.step > longI.step ? shortI : (bs.dir < 0 ? shortI : longI)) : bs.dir > 0 ? longI : bs.dir < 0 ? shortI : (longI.step >= shortI.step ? longI : shortI);   // opts.noTrend — только для бэктеста
    const d = main.d;
    const pd = bs.range && main.zone ? ((main.zone.lo + main.zone.hi) / 2 - bs.range.eq) * d < 0 : null;
    const sideName = d > 0 ? 'лонг' : 'шорт';
    const lastSweep = main.sweep;
    // Фильтр из урока AMT: лонг только выше DVWAP дня, шорт только ниже (проверено на истории PAXG 15m)
    const vw = dvwap(b), vwOk = !vw.on || (vw.v !== null && (px - vw.v) * d > 0);
    // Фильтр POC (проверен на истории): продаём дорого — вход выше POC, покупаем дёшево — ниже POC
    const pc = main.step === 3 ? pocs(b) : null;
    const pOk = !pc || (pc.roll === null && pc.day === null) ||
      [pc.roll, pc.day].some(p => p !== null && (main.entry - p) * d <= 0);
    const pRef = pc ? (pc.day !== null ? pc.day : pc.roll) : null;

    const checks = [
      { ok: bs.dir !== 0 && bs.dir === d, text: bs.dir === 0 ? `Тренд старшего ТФ неясен (${bs.text})` : `Тренд ${opts.htfName || 'старшего ТФ'}: ${bs.dir > 0 ? 'вверх' : 'вниз'} — ${bs.text}` },
      { ok: !!lastSweep, text: lastSweep ? `Снята ${d > 0 ? 'sell-side' : 'buy-side'} ликвидность ${fmtP(lastSweep.level)} (${KIND[lastSweep.kind] ? KIND[lastSweep.kind](-d) : lastSweep.kind})` : `Ждём сбор ${d > 0 ? 'sell-side ликвидности снизу' : 'buy-side ликвидности сверху'}` },
      { ok: !!main.mss, text: main.mss ? `${main.mss.type === 'MSS' ? 'MSS (смена структуры)' : 'BOS'} ${d > 0 ? 'вверх' : 'вниз'}${main.mss.disp ? ' с импульсом' : ', импульс слабый'}` : 'Ждём слом структуры (MSS) с импульсом' },
      { ok: !!main.zone, text: main.zone ? `${main.zone.state === 'ifvg' ? 'IFVG' : 'FVG'} для входа ${fmtP(main.zone.lo)}–${fmtP(main.zone.hi)}` : 'Ждём FVG/IFVG после слома' },
      { ok: pd === true, text: pd === null ? 'Premium/discount: нет диапазона' : pd ? `Зона в ${d > 0 ? 'discount (дёшево)' : 'premium (дорого)'}` : `Зона в ${d > 0 ? 'premium — для лонга дорого' : 'discount — для шорта дёшево'}` },
      vw.on ? { ok: vwOk, text: vw.v === null ? 'DVWAP: день только начался — ждём 4 свечи' : `Цена ${px > vw.v ? 'выше' : 'ниже'} DVWAP ${fmtP(vw.v)}${vwOk ? '' : ` — для ${sideName}а против дня`}` } : null,
      pc && pRef !== null ? { ok: pOk, text: pOk ? `Вход ${d > 0 ? 'ниже' : 'выше'} POC (${d > 0 ? 'дёшево' : 'дорого'})` : `Вход ${d > 0 ? 'выше' : 'ниже'} POC ${fmtP(pRef)} — ${d > 0 ? 'для лонга дорого' : 'для шорта дёшево'}` } : null,
      { ok: !!kz, text: kz ? `Сейчас киллзона: ${kz}` : 'Сейчас не киллзона: лучше ждать Лондон или Нью-Йорк' },
    ].filter(Boolean);
    if (main.step === 3 && fx) {
      if (main.blocker) checks.push({ ok: false, text: `Ликвидность ${fmtP(main.blocker.p)} ближе тейка — цена может развернуться там` });
      if (main.tight) checks.push({ ok: false, text: 'Фиксированный стоп ближе экстремума sweep — его могут выбить' });
      if (main.targetKind !== 'fixed') checks.push({ ok: true, text: `Тейк на ликвидности (${KIND[main.targetKind] ? KIND[main.targetKind](d) : main.targetKind})` });
    }
    // Стоп за экстремумом: если он шире лимита (opts.maxStop, в цене) — сигнал пропускаем (проверено на истории 2023–2026)
    const sOk = fx || !opts.maxStop || main.step !== 3 || Math.abs(main.entry - main.stop) <= opts.maxStop + 1e-9;
    if (main.step === 3 && !fx && opts.maxStop) checks.push({ ok: sOk, text: sOk ? `Стоп за экстремумом в пределах лимита` : `Стоп за экстремумом слишком широкий — пропускаем сигнал` });
    if (main.dead) checks.push({ ok: false, text: `Последний сетап уже отработал: ${main.dead === 'цель' ? 'дошёл до цели' : 'выбит по стопу'}` });

    let trade = null;
    if (main.step === 3 && (opts.noTrend || bs.dir === d) && vwOk && pOk && sOk) {
      trade = {
        dir: d, entry: main.entry, stop: main.stop, target: main.target, rr: main.rr, i: main.i,
        targetName: NAMES[main.targetKind] ? NAMES[main.targetKind](d) : main.targetKind, inZone: main.inZone,
        score: checks.filter(c => c.ok).length,
      };
    }
    // Подсказка (не влияет на вход): RSI(2) по часовым закрытиям. Сигналы бота с откатом в сторону сделки на истории 2023–2026
    // дали +0.46R на сделку против +0.24R у всех сигналов (проверка agent/rsifilter.js)
    if (trade) {
      const rv = rsi2h(b);
      if (rv !== null) {
        const strong = d > 0 ? rv < 20 : rv > 80, agree = d > 0 ? rv < 50 : rv > 50;
        checks.push({ ok: agree, text: `RSI(2) 1ч = ${rv.toFixed(0)}: ${strong ? 'сильный откат в сторону сделки' : agree ? 'откат в сторону сделки' : 'нет отката'} (подсказка, на вход не влияет)` });
      }
    }
    const head = trade
      ? `${d > 0 ? 'LONG' : 'SHORT'} · R:R ${trade.rr.toFixed(2)} · ${trade.inZone ? 'цена в зоне входа' : 'ждём отката в зону'}`
      : bs.dir === 0 ? 'Сетапа нет · тренд неясен'
      : main.step === 3 && bs.dir === d && vwOk && pOk && !sOk ? `Сетап ${sideName}а есть, но стоп за экстремумом слишком широкий — пропускаем`
      : main.step === 3 && bs.dir === d && vwOk && !pOk ? `Сетап ${sideName}а есть, но вход ${d > 0 ? 'выше' : 'ниже'} POC — ждём цену ${d > 0 ? 'дешевле' : 'дороже'}`
      : main.step === 3 && bs.dir === d && !vwOk ? `Сетап ${sideName}а есть, но цена ${vw.v === null ? 'в начале дня' : 'не с той стороны DVWAP'} — ждём`
      : `Сетапа нет · ищем ${sideName}`;

    return {
      price: px, atr: a[last], bias: bs, killzone: kz,
      zones: trade ? [main.zone] : [...new Set(nearZones)], levels,
      events: trade ? [main.mss] : st.events.slice(-1),
      sweeps: trade ? [main.sweep] : [], range: bs.range, trade, checks, head, fmt: fmtP,
    };
  }

  const api = { analyze, dvwap, pocOf, pocs, atr, ema, swings, structure, gaps, liquidity, sweeps, bias, killzone, P };
  if (typeof module !== 'undefined') module.exports = api; else root.ICT = api;
})(this);
