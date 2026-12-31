/* Monvy · Volume — чистый график AMT + поток ордеров на canvas.
   Данные: Deriv XAUUSD (тики), Deriv OTC_NDX (NAS100, свечи и тики) и Binance BTCUSDT / ETHUSDT (свечи 1m с объёмом покупок по рынку + каждая сделка aggTrade).
   Рисуем: свечи, растущую зону стоимости дня (VAH/VAL) и POC, профиль покупок/продаж,
   пузыри крупных сделок, поглощение, футпринт (цифры) при приближении. */
(() => {
  'use strict';
  // embed — Volume внизу страницы «Графики»: шапки нет, оповещения и цены ведёт сама страница
  const embed = new URLSearchParams(location.search).has('embed');
  const desk = embed ? { tick() {}, init() {}, route() {} } : MonvyDesk;
  if (embed) { document.documentElement.classList.add('embed'); document.querySelector('.bar').append(document.getElementById('help'));
    // Кнопка размера: растягивает Volume сама страница (index.html, volBig)
    const z = document.createElement('button'); z.id = 'vsize'; z.type = 'button'; z.setAttribute('aria-label', 'График на весь экран');
    z.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="out" d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/><path class="in" d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>';
    z.onclick = () => parent.document.dispatchEvent(new Event('vol-size'));
    document.getElementById('stage').append(z);
    document.documentElement.classList.toggle('only', parent.document.body.classList.contains('vol-on'));
  }
  let pair = new URLSearchParams(location.search).get('s');
  try { pair ||= localStorage.getItem('monvy-pair') || localStorage.getItem('monvy-vol-sym'); } catch {}
  if (!['btc','eth','xau','nas'].includes(pair)) pair = 'xau';
  // Три вида данных: крипта — настоящий объём Binance, золото — оценка по GoldFeed, NAS100 — только движение своей цены (NasFeed)
  const nasPair = pair === 'nas', cryptoPair = pair === 'btc' || pair === 'eth';
  try { localStorage.setItem('monvy-vol-sym', pair); localStorage.setItem('monvy-pair', pair); } catch {}
  const MKT_CLOSED = (() => { const d = new Date(), w = d.getUTCDay(), h = d.getUTCHours(); return !cryptoPair && ((w === 5 && h >= 22) || w === 6 || (w === 0 && h < 23)); })();
  const SYM = cryptoPair ? pair.toUpperCase()+'USDT' : 'PAXGUSDT', REST = 'https://data-api.binance.vision/api/v3', WS = 'wss://data-stream.binance.vision/stream?streams=';
  const C = { bg: '#0b0c10', grid: 'rgba(255,255,255,.045)', txt: '#6b6d77', ink: '#eceef2', up: '#c9ccd3', dn: '#6d717c',
    buy: '#4cc3e6', sell: '#ec4d82', buyM: 'rgba(76,195,230,.32)', sellM: 'rgba(236,77,130,.32)', poc: '#e8c547', abs: '#8b6cff',
    va: 'rgba(255,255,255,.055)', vaEdge: 'rgba(220,222,228,.55)' };
  const $ = id => document.getElementById(id);
  const cv = $('cv'), ctx = MonvyTheme.canvas(cv.getContext('2d')), stage = $('stage');
  const DAY = 864e5, M1 = 6e4;

  // ---------- состояние ----------
  let m1 = [];            // свечи 1m {t,o,h,l,c,v,b}
  let trades = [];        // сделки {T,p,q,buy}
  let tradesFrom = Infinity;
  let bubbles = [];       // крупные рыночные заявки {T,p,q,buy,born}
  let bubThr = Infinity;
  let tf = 5, bars = [], dev = [];    // свечи выбранного ТФ и развитие зоны стоимости по ним
  const show = { va: true, vp: true, vw: true, bub: true, abs: true, fp: false, imb: false };
  let W = 0, H = 0, dpr = 1;
  const L = { axis: 58, prof: 0, time: 20 };       // ширины колонок (пересчёт в resize)
  const view = { right: 0, bw: 8 };                // правый край (индекс свечи, дробный) и ширина свечи в px
  let fly = null;                                  // анимация «пролёта» камеры
  let yMin = 0, yMax = 1, yInit = false;
  let dirty = true, lastPx = null, prevPx = null;
  const key='monvy.ui.volume.'+pair+'.';
  const read=k=>{try{return JSON.parse(localStorage.getItem(key+k));}catch{return null;}};
  const store=(k,v)=>{try{localStorage.setItem(key+k,JSON.stringify(v));}catch{}};
  const savedTf=read('tf');
  if([1,5,15].includes(savedTf))tf=savedTf;
  $('tfs').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.tf===tf)));
  function restoreWidth(){
    const n=read('width.'+tf);
    if(Number.isFinite(n)&&n>=3&&n<=220)view.bw=n;
  }
  let widthTimer;
  function persistWidth(){
    const k='width.'+tf,n=view.bw;
    clearTimeout(widthTimer);widthTimer=setTimeout(()=>store(k,n),180);
  }
  const profDisp = new Map(); let profStep = 0;

  // ---------- утилиты ----------
  const nice = x => { const p = Math.pow(10, Math.floor(Math.log10(x))), n = x / p; return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * p; };
  const fmt = (p, d = 2) => p.toFixed(d);
  const fmtQ = q => q <= 0 ? '·' : q >= 100 ? q.toFixed(0) : q >= 10 ? q.toFixed(1) : q >= 1 ? q.toFixed(2) : q.toFixed(3).replace(/^0/, '');
  const hm = t => { const d = new Date(t); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  const ease = t => 1 - Math.pow(1 - t, 3);
  const plotW = () => W - L.axis - L.prof;
  const plotH = () => H - L.time;
  const X = i => plotW() - (view.right - i) * view.bw - view.bw / 2;      // центр свечи i
  const Y = p => 6 + (yMax - p) / (yMax - yMin) * (plotH() - 12);
  const P = y => yMax - (y - 6) / (plotH() - 12) * (yMax - yMin);
  const req = () => { dirty = true; };

  async function getJSON(u) { const r = await fetch(u,{signal:AbortSignal.timeout(12000)}); if (!r.ok) throw new Error(r.status + ''); return r.json(); }

  // ---------- данные ----------
  const kbar = k => ({ t: +k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5], b: +k[9] });
  async function loadM1() {
    const startBar = m1.at(-1), startTime = lastLive;
    const end = Date.now(), a = await getJSON(`${REST}/klines?symbol=${SYM}&interval=1m&limit=1000&endTime=${end - 1000 * M1}`);
    const b = await getJSON(`${REST}/klines?symbol=${SYM}&interval=1m&limit=1000`);
    const map = new Map(); [...a, ...b].forEach(k => map.set(+k[0], kbar(k)));
    // Keep ticks received while the REST requests were in flight.
    for (const x of m1) {
      if (!startBar || x.t > startBar.t || (x.t === startBar.t && lastLive !== startTime)) {
        if (x.v >= (map.get(x.t)?.v ?? 0)) map.set(x.t, x);
      }
    }
    m1 = [...map.values()].sort((x, y) => x.t - y.t);
  }
  const noteFp = () => { if (show.imb || show.fp) imbNote(); };
  function imbNote() {
    if (!show.imb && !show.fp) return;
    const h = $('hint'); clearTimeout(hintT); h.style.opacity = 1;
    h.textContent = !tradesReady ? 'Загружаю сделки для футпринта… (до 30 сек)' : fpStepNow() > 0 ? (show.imb ? 'Дисбаланс' : 'Цифры') + ' · за последние 2 часа · приблизьте, чтобы увидеть числа' : 'Цифры не помещаются по высоте: растяните цену (тянуть шкалу цен справа)';
    hintT = setTimeout(hideHint, 6000);
  }
  // История сделок за 2 часа. Идём от последней сделки назад пачками по 1000, по 6 запросов одновременно:
  // так свежие свечи (нужные футпринту) приходят первыми и грузится в несколько раз быстрее, чем по одной пачке.
  let tradesReady = false;
  async function loadTrades() {
    const from = Date.now() - 2 * 36e5;
    const map = new Map();
    const add = j => j.forEach(x => map.set(x.a, { T: x.T, p: +x.p, q: +x.q, buy: !x.m, a: x.a }));
    const latest = await getJSON(`${REST}/aggTrades?symbol=${SYM}&limit=1000`);
    if (!latest.length) return;
    add(latest);
    let firstId = latest[0].a, oldest = latest[0].T;
    for (let n = 0; n < 12 && oldest > from && firstId > 0; n++) {
      const ids = [1, 2, 3, 4, 5, 6].map(k => Math.max(0, firstId - 1000 * k));
      const res = await Promise.all(ids.map(id => getJSON(`${REST}/aggTrades?symbol=${SYM}&fromId=${id}&limit=1000`).catch(() => [])));
      res.forEach(add);
      const got = res.filter(r => r.length).map(r => r[0].T);
      if (!got.length) break;
      oldest = Math.min(...got); firstId = Math.max(0, firstId - 6000);
    }
    const out = [...map.values()].filter(x => x.T >= from).sort((m, n) => m.a - n.a);
    const live = trades; trades = out; const lastA = out.length ? out[out.length - 1].a : 0;
    live.forEach(x => { if (x.a > lastA) trades.push(x); });
    tradesFrom = trades.length ? trades[0].T : Infinity;
    tradesReady = true; buildBubbles(); fpCache.clear(); req(); imbNote();
  }
  // Крупные заявки: сделки одного тейкера в одну миллисекунду склеиваем в одну (рыночный ордер, прошедший несколько цен)
  function buildBubbles() {
    const g = [];
    for (const x of trades) {
      const l = g[g.length - 1];
      if (l && l.T === x.T && l.buy === x.buy) { l.pq += x.p * x.q; l.q += x.q; l.p = l.pq / l.q; }
      else g.push({ T: x.T, p: x.p, q: x.q, pq: x.p * x.q, buy: x.buy, born: 0 });
    }
    const qs = g.map(x => x.q).sort((a, b) => a - b);
    bubThr = qs.length > 50 ? Math.max(qs[Math.floor(qs.length * (cryptoPair ? 0.997 : 0.985))], 0.05) : Infinity;
    bubbles = g.filter(x => x.q >= bubThr);
  }
  function addTrade(x) {
    trades.push(x);
    // живой пузырь: склейка по той же мс
    const bl = bubbles[bubbles.length - 1];
    if (bl && bl.T === x.T && bl.buy === x.buy) { bl.pq += x.p * x.q; bl.q += x.q; bl.p = bl.pq / bl.q; }
    else if (x.q >= bubThr * 0.6) {
      // накопим склейку: если предыдущая сделка той же мс — объединим их
      let q = x.q, pq = x.p * x.q;
      for (let k = trades.length - 2; k >= 0 && trades[k].T === x.T && trades[k].buy === x.buy; k--) { q += trades[k].q; pq += trades[k].p * trades[k].q; }
      if (q >= bubThr) bubbles.push({ T: x.T, p: pq / q, q, pq, buy: x.buy, born: performance.now() });
    }
    // живая свеча 1m
    const t = Math.floor(x.T / M1) * M1; let b = m1[m1.length - 1];
    if (b && t < b.t) return;
    if (b && t > b.t + M1) { gapFrom ??= b.t; recover(); }
    if (!b || t > b.t) { b = { t, o: x.p, h: x.p, l: x.p, c: x.p, v: 0, b: 0 }; m1.push(b); }
    if (t === b.t) { b.h = Math.max(b.h, x.p); b.l = Math.min(b.l, x.p); b.c = x.p; b.v += x.q; if (x.buy) b.b += x.q; }
    // последняя свеча ТФ обновляется сразу (для плавной анимации), полный пересчёт зоны — раз в 0.4 с
    const tb = bars[bars.length - 1], ms = tf * M1;
    if (tb && Math.floor(x.T / ms) * ms === tb.t) { tb.h = Math.max(tb.h, x.p); tb.l = Math.min(tb.l, x.p); tb.c = x.p; tb.v += x.q; if (x.buy) tb.b += x.q; }
    for (const k of [...fpCache.keys()]) if (k.startsWith(barIndexAt(x.T) + '|')) fpCache.delete(k);
    setPx(x.p); scheduleRebuild();
  }
  function onKline(k) {
    const b = { t: k.t, o: +k.o, h: +k.h, l: +k.l, c: +k.c, v: +k.v, b: +k.V };
    const last = m1[m1.length - 1];
    if (last && b.t > last.t + M1) { gapFrom ??= last.t; recover(); }
    if (last && (b.t < last.t || (b.t === last.t && b.v < last.v))) return;
    if (last && last.t === b.t) Object.assign(last, b); else if (!last || b.t > last.t) m1.push(b);
    setPx(b.c); scheduleRebuild();
  }

  // ---------- свечи ТФ и развитие зоны стоимости ----------
  let rebuildT = 0;
  function scheduleRebuild() { if (rebuildT) return; rebuildT = setTimeout(() => { rebuildT = 0; rebuild(true); }, 400); }
  function rebuild(keep) {
    const ms = tf * M1, atEnd = view.right >= bars.length - 1 - 0.5;
    const nb = [];
    for (const x of m1) {
      const t = Math.floor(x.t / ms) * ms, l = nb[nb.length - 1];
      if (l && l.t === t) { l.h = Math.max(l.h, x.h); l.l = Math.min(l.l, x.l); l.c = x.c; l.v += x.v; l.b += x.b; l.n++; }
      else nb.push({ t, o: x.o, h: x.h, l: x.l, c: x.c, v: x.v, b: x.b, n: 1 });
    }
    const grew = nb.length - bars.length;
    bars = nb; buildDev(); buildVW(); markAbs();
    if (!keep) view.right = bars.length - 1 + 3;
    else if (atEnd && grew > 0) view.right += grew;          // следим за последней свечой, если пользователь у правого края
    if (lastPx === null && m1.length) setPx(m1[m1.length - 1].c);
    $('st').textContent = bars.length ? '' : 'Нет данных';
    req();
  }
  // Зона стоимости по 1m-свечам дня, накопительно на конец каждой свечи ТФ. Шаг сетки — по диапазону данных.
  let vaStep = 0.5;
  function buildDev() {
    dev = new Array(bars.length);
    if (!m1.length) return;
    let lo = Infinity, hi = -Infinity; m1.forEach(x => { lo = Math.min(lo, x.l); hi = Math.max(hi, x.h); });
    vaStep = Math.max(0.1, nice((hi - lo) / 220));
    const base = Math.floor(lo / vaStep) * vaStep, R = Math.ceil((hi - base) / vaStep) + 1;
    let rows = new Float64Array(R), day = -1, j = 0, tot = 0;
    const ms = tf * M1;
    for (let i = 0; i < bars.length; i++) {
      const end = bars[i].t + ms;
      for (; j < m1.length && m1[j].t < end; j++) {
        const x = m1[j], d = Math.floor(x.t / DAY);
        if (d !== day) { day = d; rows = new Float64Array(R); tot = 0; }
        const a = Math.max(0, Math.floor((x.l - base) / vaStep)), z = Math.min(R - 1, Math.floor((x.h - base) / vaStep)), n = z - a + 1;
        for (let r = a; r <= z; r++) rows[r] += x.v / n; tot += x.v;
      }
      if (!tot) { dev[i] = null; continue; }
      let pk = 0; for (let r = 1; r < R; r++) if (rows[r] > rows[pk]) pk = r;
      let acc = rows[pk], up = pk, dn = pk;
      while (acc < 0.7 * tot && (up < R - 1 || dn > 0)) {
        const u = up < R - 1 ? rows[up + 1] : -1, d = dn > 0 ? rows[dn - 1] : -1;
        if (u >= d) { up++; acc += u; } else { dn--; acc += d; }
      }
      dev[i] = { day, poc: base + (pk + .5) * vaStep, vah: base + (up + 1) * vaStep, val: base + dn * vaStep };
    }
  }
  // VWAP дня и полосы ±σ по 1m-свечам (типичная цена × объём), накопительно на конец каждой свечи ТФ
  let vw = [];
  function buildVW() {
    vw = new Array(bars.length);
    const ms = tf * M1; let day = -1, sv = 0, spv = 0, sp2 = 0, j = 0;
    for (let i = 0; i < bars.length; i++) {
      const end = bars[i].t + ms;
      for (; j < m1.length && m1[j].t < end; j++) {
        const x = m1[j], d = Math.floor(x.t / DAY);
        if (d !== day) { day = d; sv = spv = sp2 = 0; }
        const tp = (x.h + x.l + x.c) / 3; sv += x.v; spv += tp * x.v; sp2 += tp * tp * x.v;
      }
      if (!sv) { vw[i] = null; continue; }
      const m = spv / sv; vw[i] = { day, m, sd: Math.sqrt(Math.max(0, sp2 / sv - m * m)) };
    }
  }
  // Поглощение: сильная дельта (≥ 2.2× средней) против направления закрытия свечи
  // Золото: сторон сделок нет, поэтому большой объём (оценка) и почти нет хода — GoldFeed.absorbed
  let absMarks = [];
  function markAbs() {
    if (nasPair) { absMarks = []; return; }   // без сделок поглощение не подтвердить
    if (!cryptoPair) { absMarks = GoldFeed.absorbed(bars).map(m => ({ ...m, p: m.buy ? bars[m.i].l : bars[m.i].h })); return; }
    absMarks = []; let s = 0; const q = [];
    for (let i = 0; i < bars.length; i++) {
      const x = bars[i], d = 2 * x.b - x.v, avg = q.length ? s / q.length : 0;
      if (q.length >= 10 && Math.abs(d) >= 2.2 * avg && x.v > 0) {
        if (d < 0 && x.c > x.o) absMarks.push({ i, p: x.l, buy: true });      // продавали агрессивно, а свеча вверх — покупатель всё съел внизу
        if (d > 0 && x.c < x.o) absMarks.push({ i, p: x.h, buy: false });
      }
      q.push(Math.abs(d)); s += Math.abs(d); if (q.length > 20) s -= q.shift();
    }
  }
  function barIndexAt(T) { const ms = tf * M1, t = Math.floor(T / ms) * ms; for (let i = bars.length - 1; i >= 0 && i >= bars.length - 400; i--) if (bars[i].t === t) return i; return -1; }

  // ---------- футпринт (по сделкам) ----------
  const fpCache = new Map();
  function footprint(i, step) {
    const key = i + '|' + step; if (fpCache.has(key)) return fpCache.get(key);
    const b = bars[i]; if (!b || b.t < tradesFrom) return null;
    const ms = tf * M1, rows = new Map();
    let lo = 0, hi = trades.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (trades[m].T < b.t) lo = m + 1; else hi = m; }
    for (let k = lo; k < trades.length && trades[k].T < b.t + ms; k++) {
      const x = trades[k], r = Math.floor(x.p / step); let o = rows.get(r); if (!o) rows.set(r, o = { b: 0, s: 0 });
      if (x.buy) o.b += x.q; else o.s += x.q;
    }
    fpCache.set(key, rows); if (fpCache.size > 600) fpCache.delete(fpCache.keys().next().value);
    return rows;
  }

  // Сводка по свече как в терминалах: Trades, Vol, Ask (покупки), Bid (продажи), Max Δ, Min Δ, Δ — по бегущей дельте сделок
  const stCache = new Map();
  function barStats(i) {
    const b = bars[i]; if (!b || b.t < tradesFrom) return null;
    const live = i === bars.length - 1, key = i + '|' + (live ? trades.length : 0);
    if (stCache.has(key)) return stCache.get(key);
    const ms = tf * M1; let lo = 0, hi = trades.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (trades[m].T < b.t) lo = m + 1; else hi = m; }
    let n = 0, ask = 0, bid = 0, d = 0, mx = 0, mn = 0;
    for (let k = lo; k < trades.length && trades[k].T < b.t + ms; k++) {
      const x = trades[k]; n++; if (x.buy) { ask += x.q; d += x.q; } else { bid += x.q; d -= x.q; }
      if (d > mx) mx = d; if (d < mn) mn = d;
    }
    const r = { n, vol: ask + bid, ask, bid, mx, mn, d };
    stCache.set(key, r); if (stCache.size > 800) stCache.delete(stCache.keys().next().value);
    return r;
  }
  const fmtK = v => { const a = Math.abs(v); return a >= 1e4 ? (v / 1e3).toFixed(1) + 'K' : a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : v.toFixed(2); };
  function drawStats(x, b, i, w) {
    const st = barStats(i); if (!st || !st.n) return;
    const lines = [['Trades', fmtK(st.n), '#fff'], ['Vol', fmtK(st.vol), '#fff'], ['Ask', fmtK(st.ask), '#fff'], ['Bid', fmtK(st.bid), C.sell],
      ['Max \u0394', (st.mx >= 0 ? '+' : '') + fmtK(st.mx), '#fff'], ['Min \u0394', fmtK(st.mn), st.mn < 0 ? C.sell : '#fff'], ['\u0394', (st.d >= 0 ? '+' : '') + fmtK(st.d), st.d >= 0 ? '#fff' : C.sell]];
    const lh = 11, h = lines.length * lh, x0 = x - w / 2;
    const y0 = Math.max(2, Y(b.h) - 6 - h);
    ctx.save(); ctx.font = '600 9.5px ui-monospace,Menlo,monospace'; ctx.textBaseline = 'middle';
    lines.forEach(([k, v, col], j) => {
      const y = y0 + j * lh + lh / 2;
      ctx.fillStyle = '#7d8190'; ctx.textAlign = 'left'; ctx.fillText(k, x0 + 1, y);
      ctx.fillStyle = col; ctx.textAlign = 'right'; ctx.fillText(v, x0 + w - 1, y);
    });
    ctx.restore();
  }

  // ---------- профиль сессии ----------
  let spMemo = {};
  function sessionProfile(step) {
    if (!bars.length) return null;
    const ri = Math.max(0, Math.min(bars.length - 1, Math.floor(view.right - 3)));
    const day = Math.floor(bars[ri].t / DAY), end = bars[ri].t + tf * M1;
    const lm = m1[m1.length - 1], key = `${ri}|${step}|${tf}|${m1.length}|${lm ? lm.v + '|' + lm.c : ''}`;
    if (spMemo.key === key) return spMemo.val;
    const rows = new Map(); let mx = 0;
    for (const x of m1) {
      if (Math.floor(x.t / DAY) !== day || x.t >= end) continue;
      const a = Math.floor(x.l / step), z = Math.floor(x.h / step), n = z - a + 1, bs = x.v ? x.b / x.v : .5;
      for (let r = a; r <= z; r++) { let o = rows.get(r); if (!o) rows.set(r, o = { b: 0, s: 0 }); o.b += x.v * bs / n; o.s += x.v * (1 - bs) / n; }
    }
    rows.forEach(o => { mx = Math.max(mx, o.b, o.s); });
    const val = { rows, mx, dev: dev[ri], ri, day };
    spMemo = { key, val }; return val;
  }

  // ---------- рисование ----------
  function resize() {
    dpr = Math.min(3, window.devicePixelRatio || 1);
    const r = stage.getBoundingClientRect(); W = r.width; H = r.height;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    L.prof = show.vp ? Math.round(Math.min(130, Math.max(52, W * 0.17))) : 0;
    req();
  }
  function autoY(target) {
    if (!bars.length || (!yAuto && !target)) return;
    const a = Math.max(0, Math.floor(view.right - plotW() / view.bw)), z = Math.min(bars.length - 1, Math.ceil(view.right));
    let lo = Infinity, hi = -Infinity;
    for (let i = a; i <= z; i++) { lo = Math.min(lo, bars[i].l); hi = Math.max(hi, bars[i].h); }
    if (!isFinite(lo)) return;
    const pad = Math.max((hi - lo) * 0.08, 0.5); lo -= pad; hi += pad;
    if (!yInit || target) { yMin = lo; yMax = hi; yInit = true; return; }
    const k = 0.22; const nmn = yMin + (lo - yMin) * k, nmx = yMax + (hi - yMax) * k;
    if (Math.abs(nmn - yMin) > 1e-4 || Math.abs(nmx - yMax) > 1e-4) dirty = true;
    yMin = nmn; yMax = nmx;
  }

  function draw(now) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
    if (!bars.length) return;
    const pw = plotW(), ph = plotH();
    const a = Math.max(0, Math.floor(view.right - pw / view.bw) - 1), z = Math.min(bars.length - 1, Math.ceil(view.right) + 1);

    // сетка и ось цен
    const stepY = nice((yMax - yMin) / Math.max(3, ph / 70));
    ctx.font = '500 10.5px Inter,system-ui,sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    for (let p = Math.ceil(yMin / stepY) * stepY; p < yMax; p += stepY) {
      const y = Math.round(Y(p)) + .5; ctx.strokeStyle = C.grid; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(pw, y); ctx.stroke();
      ctx.fillStyle = C.txt; ctx.fillText(fmt(p, stepY < 1 ? 1 : 0), W - L.axis + 8, y);
    }
    // время
    const pxPerMin = view.bw / tf, tStep = [1, 5, 15, 30, 60, 120, 240, 360, 720].find(m => m * pxPerMin >= 70) || 1440;
    ctx.textAlign = 'center'; ctx.fillStyle = C.txt;
    for (let i = a; i <= z; i++) {
      const t = bars[i].t; if ((t / M1) % tStep) continue;
      const x = X(i); if (x < 15 || x > pw - 15) continue;
      ctx.fillText(hm(t), x, H - 9);
    }

    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip();

    // зона стоимости дня (ступеньки) и POC
    if (show.va) {
      let i = a;
      while (i <= z) {
        if (!dev[i]) { i++; continue; }
        const day = dev[i].day; let j = i; while (j + 1 <= z && dev[j + 1] && dev[j + 1].day === day) j++;
        const xl = k => X(k) - view.bw / 2, xr = k => X(k) + view.bw / 2;
        ctx.beginPath();
        for (let k = i; k <= j; k++) { const y = Y(dev[k].vah); if (k === i) ctx.moveTo(xl(k), y); else ctx.lineTo(xl(k), y); ctx.lineTo(xr(k), y); }
        for (let k = j; k >= i; k--) { const y = Y(dev[k].val); ctx.lineTo(xr(k), y); ctx.lineTo(xl(k), y); }
        ctx.closePath(); ctx.fillStyle = C.va; ctx.fill();
        ctx.lineWidth = 1; ctx.strokeStyle = C.vaEdge;
        for (const key of ['vah', 'val']) { ctx.beginPath(); for (let k = i; k <= j; k++) { const y = Math.round(Y(dev[k][key])) + .5; if (k === i) ctx.moveTo(xl(k), y); else ctx.lineTo(xl(k), y); ctx.lineTo(xr(k), y); } ctx.stroke(); }
        ctx.strokeStyle = C.poc; ctx.lineWidth = 1.4; ctx.beginPath();
        for (let k = i; k <= j; k++) { const y = Math.round(Y(dev[k].poc)) + .5; if (k === i) ctx.moveTo(xl(k), y); else ctx.lineTo(xl(k), y); ctx.lineTo(xr(k), y); }
        ctx.stroke();
        i = j + 1;
      }
    }

    // профиль объёма дня за свечами: горизонтальные полосы от начала сессии вправо, POC — жёлтая
    if (show.vp) {
      const step = Math.max(0.1, nice((yMax - yMin) / Math.max(20, ph / 4))), pr = sessionProfile(step);
      if (pr && pr.rows.size) {
        let i0 = pr.ri; while (i0 > 0 && Math.floor(bars[i0 - 1].t / DAY) === pr.day) i0--;
        const xl = Math.max(0, X(i0) - view.bw / 2), maxW = Math.max(40, Math.min(pw * 0.45, (X(pr.ri) - xl) * 0.9 + 30));
        let tm = 0; pr.rows.forEach(o => { tm = Math.max(tm, o.b + o.s); });
        const rh = (ph - 12) / (yMax - yMin) * step, pocR = pr.dev ? Math.floor(pr.dev.poc / step) : -1;
        pr.rows.forEach((o, r) => {
          const y = Y((r + 1) * step); if (y > ph || y + rh < 0) return;
          ctx.fillStyle = r === pocR ? 'rgba(232,197,71,.42)' : 'rgba(170,176,190,.2)';
          ctx.fillRect(xl, y, maxW * (o.b + o.s) / tm, Math.max(1, rh - (rh > 3 ? 1 : 0)));
        });
      }
    }
    // VWAP дня и полосы ±1σ, ±2σ
    if (show.vw) {
      for (const [k, lw, al] of [[2, .8, .22], [-2, .8, .22], [1, 1, .5], [-1, 1, .5], [0, 1.8, .95]]) {
        ctx.strokeStyle = `rgba(255,255,255,${al})`; ctx.lineWidth = lw; ctx.beginPath();
        let pd = null;
        for (let i = a; i <= z; i++) {
          const v = vw[i]; if (!v) { pd = null; continue; }
          const y = Y(v.m + k * v.sd), x = X(i);
          if (pd !== v.day) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          pd = v.day;
        }
        ctx.stroke();
      }
    }

    // поглощение: фиолетовая полоса от свечи вправо
    if (show.abs) {
      for (const m of absMarks) {
        if (m.i < a - 40 || m.i > z) continue;
        const x = X(m.i), y = Y(m.p), h = Math.max(3, Math.min(8, view.bw * 0.5));
        const g = ctx.createLinearGradient(x, 0, Math.min(pw, x + 160), 0);
        g.addColorStop(0, 'rgba(139,108,255,.55)'); g.addColorStop(1, 'rgba(139,108,255,0)');
        ctx.fillStyle = g; ctx.fillRect(x, y - h / 2, 160, h);
        ctx.fillStyle = C.abs; ctx.beginPath(); ctx.arc(x, y, Math.max(2.5, h / 2), 0, 7); ctx.fill();
      }
    }

    // свечи или футпринт
    const fpStep = fpStepNow();
    const fpOn = show.fp && fpStep > 0 && view.bw >= 4;   // ячейки видны на любом масштабе, числа — когда хватает места
    for (let i = a; i <= z; i++) {
      let b = bars[i];
      if (i === bars.length - 1 && la && la.t === b.t) b = { ...b, c: la.c, h: Math.max(la.h, la.c, b.o), l: Math.min(la.l, la.c, b.o) };
      const x = X(i), up = b.c >= b.o;
      const rows = fpOn ? footprint(i, fpStep) : null;
      if (rows && rows.size) { drawFP(x, { ...b, i }, rows, fpStep); continue; }
      const w = Math.max(1, Math.min(view.bw * 0.62, 26)), yo = Y(b.o), yc = Y(b.c);
      ctx.strokeStyle = up ? C.up : C.dn; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(Math.round(x) + .5, Y(b.h)); ctx.lineTo(Math.round(x) + .5, Y(b.l)); ctx.stroke();
      const top = Math.min(yo, yc), hh = Math.max(1, Math.abs(yc - yo));
      const width = Math.max(2, Math.round(w));
      const left = Math.round(x - width / 2), y = Math.round(top), height = Math.round(hh);
      // Classic hollow up candles. Keep thin bodies visible on small screens.
      if (up && width >= 3 && height >= 3) {
        ctx.fillStyle = C.bg;
        ctx.fillRect(left, y, width, height);
        ctx.strokeRect(left + .5, y + .5, width - 1, height - 1);
      } else {
        ctx.fillStyle = up ? C.up : C.dn;
        ctx.fillRect(left, y, width, Math.max(1, height));
      }
    }

    // пузыри крупных сделок
    if (show.bub && bubbles.length && bars.length) {
      const ms = tf * M1, t0 = bars[0].t;
      const zoomK = Math.max(0.7, Math.min(1.8, Math.sqrt(view.bw / 8)));
      for (const u of bubbles) {
        const fi = (u.T - t0) / ms; if (fi < a - 1 || fi > z + 1) continue;
        const i = Math.floor(fi); if (!bars[i] || bars[i].t > u.T) continue;
        const x = X(i) - view.bw / 2 + (fi - i) * view.bw, y = Y(u.p);
        let r = Math.max(2.5, Math.min(22, Math.sqrt(u.q / bubThr) * 4.2 * zoomK));
        if (u.born) { const k = Math.min(1, (now - u.born) / 450); r *= 0.4 + 0.6 * ease(k) + (k < 1 ? 0.25 * Math.sin(k * Math.PI) : 0); if (k < 1) dirty = true; }
        ctx.globalAlpha = fpOn ? 0.45 : 0.78; ctx.fillStyle = u.buy ? C.buy : C.sell;
        ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
        if (r > 7) { ctx.globalAlpha = 0.95; ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x, y, r * 0.55, 0, 7); ctx.stroke(); }
        ctx.globalAlpha = 1;
      }
    }
    ctx.restore();

    if (show.vp) drawProfile(now);

    // последняя цена
    if (lastPx !== null) {
      const close = la && bars.length && la.t === bars[bars.length - 1].t ? la.c : lastPx;
      const lp = close;
      const y = Math.round(Y(lp)) + .5;
      ctx.setLineDash([3, 3]); ctx.strokeStyle = 'rgba(236,238,242,.35)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W - L.axis, y); ctx.stroke(); ctx.setLineDash([]);
      ctx.font = '600 11px Inter,system-ui,sans-serif'; const s = fmt(lp, 2), tw = ctx.measureText(s).width + 10;
      ctx.fillStyle = '#eceef2'; ctx.fillRect(W - tw - 1, y - 9, tw, 18);
      ctx.fillStyle = '#0b0c10'; ctx.textAlign = 'left'; ctx.fillText(s, W - tw + 4, y + 0.5);
    }
  }

  function fpStepNow() {
    const pxPerUnit = (plotH() - 12) / (yMax - yMin);
    const raw = 13 / pxPerUnit;                      // строка ≥ 13 px
    const s = Math.max(0.1, nice(raw));
    return s * pxPerUnit >= 11 ? s : 0;
  }
  function drawFP(x, b, rows, step) {
    const w = view.bw * 0.86, x0 = x - w / 2, rh = (plotH() - 12) / (yMax - yMin) * step;
    let mx = 0, pocR = null, pv = -1;
    rows.forEach((o, r) => { mx = Math.max(mx, o.b, o.s); if (o.b + o.s > pv) { pv = o.b + o.s; pocR = r; } });
    ctx.font = `600 ${Math.min(11, Math.max(8, rh * 0.62))}px Inter,system-ui,sans-serif`; ctx.textBaseline = 'middle';
    // рамка свечи
    ctx.strokeStyle = b.c >= b.o ? 'rgba(201,204,211,.5)' : 'rgba(109,113,124,.7)'; ctx.lineWidth = 1;
    const yt = Y(Math.max(b.o, b.c)), yb = Y(Math.min(b.o, b.c));
    ctx.strokeRect(Math.round(x0) + .5, Math.round(yt) + .5, Math.round(w) - 1, Math.max(1, Math.round(yb - yt)));
    // Режим «Дисбаланс» (как в футпринте ATAS/Sierra): диагональный дисбаланс 3:1, сплошные ячейки, стеки, кольца на крупных объёмах
    const OF = show.imb, IMB = OF ? 3 : 2.5;
    let sum = 0; rows.forEach(o => { sum += o.b + o.s; }); const avg = rows.size ? sum / rows.size : 0;
    const imb = new Map();
    rows.forEach((o, r) => {
      const lo = rows.get(r - 1), up = rows.get(r + 1);
      imb.set(r, OF
        ? { b: !!lo && o.b >= avg * 0.5 && o.b >= IMB * Math.max(lo.s, 1e-9), s: !!up && o.s >= avg * 0.5 && o.s >= IMB * Math.max(up.b, 1e-9) }
        : { b: o.b >= IMB * Math.max(o.s, 1e-9) && o.b > mx * 0.15, s: o.s >= IMB * Math.max(o.b, 1e-9) && o.s > mx * 0.15 });
    });
    rows.forEach((o, r) => {
      const pTop = (r + 1) * step, y = Y(pTop), yc = y + rh / 2;
      if (yc < -rh || yc > plotH() + rh) return;
      const half = w / 2 - 2, im = imb.get(r), imbB = im.b, imbS = im.s;
      if (w < 56) {                                   // узкая свеча: числа не влезают — строка целиком цветом сильной стороны, насыщенность = объём
        const a = 0.25 + 0.65 * Math.min(1, (o.b + o.s) / mx / 1.6), buyWins = o.b >= o.s;
        ctx.fillStyle = (OF && (buyWins ? imbB : imbS)) ? (buyWins ? 'rgba(76,195,230,1)' : 'rgba(236,77,130,1)') : `rgba(${buyWins ? '76,195,230' : '236,77,130'},${a})`;
        ctx.fillRect(x0, y + 0.5, w, Math.max(1, rh - 1));
        if (rh >= 9 && w >= 20) {                     // одно число — сильная сторона строки (розовая — продажи, голубая — покупки)
          const t = fmtQ(buyWins ? o.b : o.s);
          if (ctx.measureText(t).width <= w - 2) { ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.fillText(t, x, yc); }
        }
      } else if (OF) {
        ctx.fillStyle = imbS ? 'rgba(236,77,130,.85)' : 'rgba(236,77,130,.12)'; ctx.fillRect(x - 1 - half, y + 1, half, rh - 2);
        ctx.fillStyle = imbB ? 'rgba(76,195,230,.85)' : 'rgba(76,195,230,.12)'; ctx.fillRect(x + 1, y + 1, half, rh - 2);
        [[o.s, x - 1 - half / 2, '236,77,130'], [o.b, x + 1 + half / 2, '76,195,230']].forEach(([v, cx, col]) => {
          if (avg && v >= avg * 3.5 && rh >= 8) {
            const rad = Math.min(half * 0.9, rh * (0.6 + Math.min(1, v / (avg * 12))));
            ctx.fillStyle = `rgba(${col},.25)`; ctx.beginPath(); ctx.arc(cx, y + rh / 2, rad, 0, 7); ctx.fill();
            ctx.strokeStyle = `rgba(${col},.95)`; ctx.lineWidth = 1; ctx.stroke();
          }
        });
      } else {
        ctx.fillStyle = imbS ? 'rgba(236,77,130,.55)' : 'rgba(236,77,130,.16)'; ctx.fillRect(x - 1 - half * (o.s / mx), y + 1, half * (o.s / mx), rh - 2);
        ctx.fillStyle = imbB ? 'rgba(76,195,230,.55)' : 'rgba(76,195,230,.16)'; ctx.fillRect(x + 1, y + 1, half * (o.b / mx), rh - 2);
      }
      if (r === pocR) { ctx.strokeStyle = OF ? '#facc15' : C.poc; ctx.lineWidth = OF ? 1.6 : 1; ctx.strokeRect(Math.round(x0) + 1.5, Math.round(y) + 1.5, Math.round(w) - 3, Math.max(1, Math.round(rh) - 3)); }
      if (rh >= 11 && w >= 56) {
        ctx.fillStyle = imbS ? (OF ? '#fff' : '#ffd2e0') : '#b9bcc6'; ctx.textAlign = 'right'; ctx.fillText(fmtQ(o.s), x - 4, yc);
        ctx.fillStyle = imbB ? (OF ? '#fff' : '#d3f3ff') : '#b9bcc6'; ctx.textAlign = 'left'; ctx.fillText(fmtQ(o.b), x + 4, yc);
      }
    });
    if (w >= 54 && rh >= 11 && b.i != null && Y(b.h) > 7 * 11 + 8) drawStats(x, b, b.i, w);
    // Рамки на стеках: 3 и больше дисбаланса одной стороны подряд
    if (OF) {
      const ks = [...rows.keys()].sort((m, n) => m - n), half = w / 2 - 2;
      [['s', x - 1 - half], ['b', x + 1]].forEach(([side, sx]) => {
        let run = [];
        const flush = () => {
          if (run.length >= 3) { const yt = Y((run[run.length - 1] + 1) * step), yb = Y(run[0] * step); ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 1.3; ctx.strokeRect(Math.round(sx) + .5, Math.round(yt) + .5, Math.round(half) - 1, Math.round(yb - yt) - 1); }
          run = [];
        };
        ks.forEach(k => { const hit = imb.get(k)[side]; if (hit && (!run.length || run[run.length - 1] === k - 1)) run.push(k); else { flush(); if (hit) run.push(k); } });
        flush();
      });
    }
  }

  function drawProfile(now) {
    const x0 = W - L.axis - L.prof, pw = L.prof, cx = x0 + pw / 2, ph = plotH();
    const step = Math.max(0.1, nice((yMax - yMin) / Math.max(20, ph / 5)));
    const pr = sessionProfile(step); if (!pr || !pr.mx) return;
    if (step !== profStep) { profDisp.clear(); profStep = step; }
    ctx.save(); ctx.beginPath(); ctx.rect(x0, 0, pw, ph); ctx.clip();
    ctx.strokeStyle = 'rgba(255,255,255,.12)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(Math.round(cx) + .5, 0); ctx.lineTo(Math.round(cx) + .5, ph); ctx.stroke();
    const half = pw / 2 - 4, rh = (ph - 12) / (yMax - yMin) * step, d = pr.dev;
    let anim = false;
    pr.rows.forEach((o, r) => {
      const y = Y((r + 1) * step); if (y > ph || y + rh < 0) return;
      let s = profDisp.get(r);
      if (!s) { s = { b: o.b, s: o.s }; profDisp.set(r, s); }
      s.b += (o.b - s.b) * 0.18; s.s += (o.s - s.s) * 0.18;
      if (Math.abs(o.b - s.b) + Math.abs(o.s - s.s) > pr.mx * 0.002) anim = true;
      const inVA = d && (r + .5) * step <= d.vah && (r + .5) * step >= d.val;
      const strongB = o.b >= 1.8 * o.s && o.b > pr.mx * 0.25, strongS = o.s >= 1.8 * o.b && o.s > pr.mx * 0.25;
      const hgt = Math.max(1, rh - (rh > 3 ? 1 : 0));
      if (!cryptoPair) {
        ctx.fillStyle = inVA ? '#aab0be' : '#626875';
        ctx.fillRect(x0+2, y, (pw-4)*s.s/pr.mx, hgt);
        return;
      }
      ctx.fillStyle = strongS ? C.sell : inVA ? 'rgba(236,77,130,.45)' : 'rgba(236,77,130,.25)';
      ctx.fillRect(cx - half * (s.s / pr.mx), y, half * (s.s / pr.mx), hgt);
      ctx.fillStyle = strongB ? C.buy : inVA ? 'rgba(76,195,230,.45)' : 'rgba(76,195,230,.25)';
      ctx.fillRect(cx, y, half * (s.b / pr.mx), hgt);
    });
    if (anim) dirty = true;
    if (d) {
      ctx.setLineDash([3, 3]); ctx.strokeStyle = 'rgba(220,222,228,.6)';
      for (const p of [d.vah, d.val]) { const y = Math.round(Y(p)) + .5; ctx.beginPath(); ctx.moveTo(x0 + 2, y); ctx.lineTo(x0 + pw - 2, y); ctx.stroke(); }
      ctx.setLineDash([]); ctx.strokeStyle = C.poc; ctx.lineWidth = 1.5;
      const y = Math.round(Y(d.poc)) + .5; ctx.beginPath(); ctx.moveTo(x0 + 2, y); ctx.lineTo(x0 + pw - 2, y); ctx.stroke();
    }
    if (show.abs) for (const m of absMarks) {
      if (!bars[m.i] || Math.floor(bars[m.i].t / DAY) !== (d ? d.day : -1)) continue;
      const y = Y(m.p); ctx.fillStyle = 'rgba(139,108,255,.4)'; ctx.fillRect(x0 + 2, y - 3, pw - 4, 6);
    }
    ctx.restore();
    // легенда
    if (d) $('lg').innerHTML = `VAH <b>${fmt(d.vah)}</b> · <span class="poc">POC <b>${fmt(d.poc)}</b></span> · VAL <b>${fmt(d.val)}</b>`;
  }

  function setPx(p) {
    prevPx = lastPx; lastPx = p;
    const el = $('px'); el.textContent = fmt(p);
    if (cryptoPair && prevPx !== null && p !== prevPx) { el.style.color = p > prevPx ? C.buy : C.sell; clearTimeout(setPx.t); setPx.t = setTimeout(() => { el.style.color = ''; }, 350); }
    const d = m1.length ? m1.filter(x => Math.floor(x.t / DAY) === Math.floor(m1[m1.length - 1].t / DAY)) : [];
    if (!cryptoPair) $('dl').textContent = '';
    else if (d.length) { const dl = d.reduce((s, x) => s + 2 * x.b - x.v, 0); $('dl').textContent = `Дельта дня ${dl >= 0 ? '+' : ''}${dl.toFixed(1)}`; $('dl').style.color = dl >= 0 ? C.buy : C.sell; }
    req();
  }

  // ---------- цикл ----------
  let vel = 0, lastFrame = 0, la = null, seen = true;
  function frame(now) {
    const dt = Math.min(50, now - (lastFrame || now)); lastFrame = now;
    if (fly) {
      const k = Math.min(1, (now - fly.t0) / fly.dur), e = ease(k);
      view.bw = fly.bw0 * Math.pow(fly.bw1 / fly.bw0, e);persistWidth();
      // якорь: свеча fly.i остаётся под x = fly.x → переходит к центру
      const xTarget = fly.x + (fly.xc - fly.x) * e;
      view.right = fly.i + (plotW() - view.bw / 2 - xTarget) / view.bw;
      if (k >= 1) fly = null; dirty = true;
    } else if (Math.abs(vel) > 0.02 && !g) {
      view.right -= vel * (dt / 16) / view.bw; vel *= Math.pow(0.9, dt / 16); clampView(); dirty = true;   // vel — px за кадр 16 мс
    }
    // плавная живая свеча: последняя свеча доезжает до новой цены, а не прыгает
    const lb = bars[bars.length - 1];
    if (lb) {
      if (!cryptoPair || !la || la.t !== lb.t) la = { t: lb.t, c: lb.c, h: lb.h, l: lb.l };
      else {
        const k = 1 - Math.pow(0.7, dt / 16), eps = Math.abs(lb.c) * 1e-6;
        la.c += (lb.c - la.c) * k; la.h += (lb.h - la.h) * k; la.l += (lb.l - la.l) * k;
        if (Math.abs(lb.c - la.c) + Math.abs(lb.h - la.h) + Math.abs(lb.l - la.l) > eps) dirty = true;
        else { la.c = lb.c; la.h = lb.h; la.l = lb.l; }
      }
    }
    if (bars.length) autoY(false);
    if (dirty && seen) { dirty = false; draw(now); }
    requestAnimationFrame(frame);
  }
  function clampView() {
    const n = bars.length; if (!n) return;
    const vis = plotW() / view.bw;
    view.right = Math.max(Math.min(vis * 0.3, n - 1), Math.min(n - 1 + vis * 0.5, view.right));
  }

  // ---------- жесты ----------
  // На iPhone — родные события касаний (touchstart/touchmove), они в Safari надёжнее pointer-событий.
  // Мышь на компьютере — pointer-события. Два пальца: по горизонтали — масштаб времени, по вертикали — масштаб цены.
  let g = null, lastTap = 0, lastMove = null, yAuto = true;
  const rect = () => cv.getBoundingClientRect();
  const pt = t => { const r = rect(); return { x: t.clientX - r.left, y: t.clientY - r.top }; };
  ['gesturestart', 'gesturechange', 'gestureend'].forEach(n => document.addEventListener(n, e => e.preventDefault(), { passive: false }));
  function startPinch(p, q) {
    g = { mode: 'pinch', dx0: Math.abs(p.x - q.x), dy0: Math.abs(p.y - q.y), bw: view.bw, right: view.right, mid: (p.x + q.x) / 2,
      midY: (p.y + q.y) / 2, yMin, yMax };
    vel = 0; fly = null;
  }
  function movePinch(p, q) {
    // Как на основном графике: два пальца меняют только масштаб времени (расстояние между пальцами по диагонали),
    // цена подстраивается сама. Сжать/растянуть цену — тянуть шкалу цен справа.
    const d0 = Math.max(30, Math.hypot(g.dx0, g.dy0)), d = Math.max(30, Math.hypot(p.x - q.x, p.y - q.y));
    const mid = (p.x + q.x) / 2;
    const bw = Math.max(3, Math.min(160, g.bw * d / d0));
    const i = g.right - (plotW() - g.bw / 2 - g.mid) / g.bw;
    view.bw = bw; persistWidth(); view.right = i + (plotW() - bw / 2 - mid) / bw;
    clampView(); req();
  }
  function startPan(p) { g = { mode: 'pan', x: p.x, y: p.y, moved: false, axis: p.x > W - L.axis }; vel = 0; fly = null; lastMove = { x: p.x, t: performance.now() }; }
  function movePan(p) {
    const dx = p.x - g.x, dy = p.y - g.y; g.x = p.x; g.y = p.y;
    if (Math.abs(dx) + Math.abs(dy) > 1.5) g.moved = true;
    if (g.axis) {   // тянем шкалу цен: вниз — сжать, вверх — растянуть
      yAuto = false; showAuto();
      const c = (yMax + yMin) / 2, r = Math.max(0.5, Math.min(2000, (yMax - yMin) * Math.exp(dy * 0.006)));
      yMin = c - r / 2; yMax = c + r / 2; req(); return;
    }
    view.right -= dx / view.bw;
    if (!yAuto) { const k = (yMax - yMin) / (plotH() - 12); yMin += dy * k; yMax += dy * k; }
    clampView(); req();
    const now = performance.now(), v = dx / Math.max(8, now - lastMove.t) * 16;
    vel = Math.max(-25, Math.min(25, vel * 0.5 + 0.5 * v)); lastMove = { x: p.x, t: now };
  }
  $('md-full').onclick=()=>{
    const full=document.body.classList.toggle('md-focus');
    $('md-full').textContent=full?'Свернуть':'Развернуть';
    $('md-full').setAttribute('aria-pressed',String(full));
    document.querySelector('.md-vol').scrollLeft=0;
    resize();
  };
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!document.querySelector('dialog[open]')){
      if(document.body.classList.contains('md-focus'))$('md-full').click();
    }
  });
  function endPan(p) {
    if (!g || g.mode !== 'pan') { g = null; return; }
    if (performance.now() - lastMove.t > 60 || Math.abs(vel) < 3) vel = 0;   // медленное движение — без инерции
    if (!g.moved) {
      const now = performance.now();
      if (now - lastTap < 320) { lastTap = 0; vel = 0; if (p.x > plotW()) resetY(); else zoomAt(p.x); } else lastTap = now;
    }
    g = null;
  }
  cv.addEventListener('touchstart', e => {
    e.preventDefault(); hideHint();
    const t = e.touches;
    if (t.length >= 2) startPinch(pt(t[0]), pt(t[1])); else if (t.length === 1) startPan(pt(t[0]));
  }, { passive: false });
  cv.addEventListener('touchmove', e => {
    e.preventDefault(); const t = e.touches; if (!g) return;
    if (t.length >= 2) { if (g.mode !== 'pinch') startPinch(pt(t[0]), pt(t[1])); movePinch(pt(t[0]), pt(t[1])); }
    else if (t.length === 1) { if (g.mode !== 'pan') { startPan(pt(t[0])); g.moved = true; } movePan(pt(t[0])); }
  }, { passive: false });
  const tEnd = e => {
    e.preventDefault(); const t = e.touches;
    if (t.length === 1) { startPan(pt(t[0])); g.moved = true; return; }   // убрали один палец из двух — продолжаем двигать
    if (!t.length) endPan(e.changedTouches[0] ? pt(e.changedTouches[0]) : { x: 0, y: 0 });
  };
  cv.addEventListener('touchend', tEnd, { passive: false });
  cv.addEventListener('touchcancel', tEnd, { passive: false });
  // мышь (компьютер)
  cv.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') return; try { cv.setPointerCapture(e.pointerId); } catch (_) {} startPan(pt(e)); hideHint(); });
  cv.addEventListener('pointermove', e => { if (e.pointerType !== 'mouse' || !g) return; movePan(pt(e)); });
  cv.addEventListener('pointerup', e => { if (e.pointerType !== 'mouse') return; endPan(pt(e)); });
  // кнопка «Авто» — вернуть автомасштаб цены
  const autoBtn = document.createElement('button');
  autoBtn.className = 'autob'; autoBtn.textContent = 'Авто'; autoBtn.hidden = true; stage.appendChild(autoBtn);
  autoBtn.addEventListener('click', resetY);
  function showAuto() { autoBtn.hidden = false; }
  function resetY() { yAuto = true; autoBtn.hidden = true; req(); }
  cv.addEventListener('wheel', e => {
    e.preventDefault(); fly = null;
    if (e.ctrlKey || Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      const k = Math.exp(-e.deltaY * 0.0022), x = e.offsetX, i = view.right - (plotW() - view.bw / 2 - x) / view.bw;
      view.bw = Math.max(3, Math.min(220, view.bw * k)); persistWidth(); view.right = i + (plotW() - view.bw / 2 - x) / view.bw;
    } else view.right += e.deltaX / view.bw;
    clampView(); req();
  }, { passive: false });
  // Двойной тап: плавный «пролёт» к свече и приближение до цифр; повторно — отдаление
  let zoomAtT = 0;
  function zoomAt(x) {
    if (x > plotW()) return;
    const nowT = performance.now();
    if (fly || nowT - zoomAtT < 1200) return;      // быстрые повторные тапы не должны «открывать» и «закрывать» экран по несколько раз
    zoomAtT = nowT;
    const i = Math.round(view.right - (plotW() - view.bw / 2 - x) / view.bw);
    const bw1 = view.bw >= 60 ? 8 : Math.max(90, view.bw * 4);
    fly = { t0: performance.now(), dur: 650, bw0: view.bw, bw1, i, x: X(i), xc: view.bw >= 60 ? X(i) : plotW() * 0.55 };
  }
  let hintT = setTimeout(hideHint, 6000);
  function hideHint() { clearTimeout(hintT); $('hint').style.opacity = 0; }

  // ---------- кнопки ----------
  $('tfs').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    $('tfs').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b));
    store('width.'+tf,view.bw);
    tf = +b.dataset.tf;store('tf',tf);fpCache.clear();profDisp.clear();
    view.bw = cryptoPair ? Math.max(5, Math.min(14, plotW() / 55)) : Math.max(7, plotW() / 45);
    restoreWidth();rebuild(false); yInit = false; resetY();
  });
  document.querySelectorAll('.tg').forEach(b => b.addEventListener('click', () => {
    const k = b.dataset.k;
    // «Цифры» уже включены, но на мелком масштабе их не видно: нажатие тогда приближает и показывает цифры, а не выключает
    show[k] = !show[k]; b.setAttribute('aria-pressed', show[k]);
    if (k === 'vp') { resize(); yInit = false; $('lg').hidden = !show.vp; }
    if (k === 'imb' && show.imb) {                    // «Дисбаланс» нужны цифры по ценам: включаем их и приближаем к последним свечам
      show.fp = true; document.querySelector('.tg[data-k=fp]').setAttribute('aria-pressed', 'true');
    }
    if (k === 'imb' || k === 'fp') noteFp();
    req();
  }));
  $('help').onclick = () => $('sheet').classList.add('on');
  $('sym').textContent = (cryptoPair ? pair.toUpperCase()+'USDT' : nasPair ? 'NAS100' : 'XAUUSD') + ' \u00b7 Volume';
  const nextPair = {xau:'nas',nas:'btc',btc:'eth',eth:'xau'}[pair];
  $('symsw').textContent = nextPair.toUpperCase();
  $('symsw').onclick = () => { const u = new URL(location.href); u.searchParams.set('s',nextPair); location.href = u; };
  if (cryptoPair) {
    $('flow-src').textContent = 'Binance · USDT';
    $('mt-help').textContent = SYM+' · Binance';
  } else if (nasPair) {
    $('flow-src').textContent = 'Deriv';
    $('mt-volume').hidden = false;
    $('st').textContent = 'NAS100 · Deriv…';
    document.querySelectorAll('#sheet p:not(#mt-help)').forEach(p=>p.hidden=true);
    $('mt-help').textContent = 'NAS100 по котировкам Deriv OTC_NDX. Сделок и биржевого объёма Nasdaq в этом потоке нет. Показана расчётная активность по цене: путь цены внутри каждой минуты в пунктах. Зона, профиль и VWAP построены по ней, это оценки. Дельты, футпринта и поглощения нет. Стратегии эти оценки не используют.';
    const tag = document.createElement('b');
    tag.textContent = 'Расчётная активность по цене. Зона, профиль и VWAP — оценки'; tag.id = 'est';
    $('stage').append(tag);
    for (const k of ['va','vp','vw']) document.querySelector('[data-k="'+k+'"]').title = 'Оценка по движению цены';
    for (const k of ['bub','imb','fp','abs']) {
      show[k] = false;
      document.querySelector('[data-k="'+k+'"]').style.display='none';
    }
  } else {
    $('flow-src').textContent = 'Deriv · USD';
    $('mt-volume').hidden = false;
    $('st').textContent = 'XAUUSD · Deriv…';
    document.querySelectorAll('#sheet p:not(#mt-help)').forEach(p=>p.hidden=true);
    $('mt-help').textContent = 'Deriv XAUUSD. Объём — оценка по движению цены внутри минуты: настоящий объём по золоту Deriv не передаёт. По этой оценке построены зона, профиль и VWAP. Поглощение (фиолетовая полоса) — объём от 1.5 среднего, а цена почти не сдвинулась. Полоса снизу свечи — сдержали продавцов, сверху — покупателей.';
    for (const k of ['bub','imb','fp']) {
      show[k] = false;
      document.querySelector('[data-k="'+k+'"]').style.display='none';
    }
  }
  $('sx').onclick = () => $('sheet').classList.remove('on');
  $('sheet').addEventListener('click', e => { if (e.target === $('sheet')) $('sheet').classList.remove('on'); });

  // ---------- старт ----------
  let ws = null, wsBack = 1000, lastLive = 0, recovering = false, gapFrom = null;
  async function recover() {
    if (!cryptoPair || recovering || document.hidden || !m1.length) return;
    recovering = true;
    try {
      const before = m1.at(-1), pending = gapFrom, age = Date.now() - (pending ?? before.t);
      if (age >= 998 * M1) await loadM1();
      else {
        const limit = Math.max(3, Math.ceil(age / M1) + 2);
        const tail = await getJSON(`${REST}/klines?symbol=${SYM}&interval=1m&limit=${limit}`);
        if (!Array.isArray(tail) || !tail.length) return;
        const byTime = new Map(m1.map(x => [x.t, x]));
        for (const k of tail) {
          const b = kbar(k), live = byTime.get(b.t);
          if (!live || b.v > live.v || b.t < before.t) byTime.set(b.t, b);
        }
        m1 = [...byTime.values()].sort((a,b) => a.t-b.t);
      }
      if (pending === gapFrom) gapFrom = null;
      fpCache.clear(); profDisp.clear();
      rebuild(true);
      setPx(m1.at(-1).c);
    } catch { /* Retry after reconnect or when the stream goes quiet. */ }
    finally { recovering = false; }
  }
  let reconnect, connectedAt=0;
  function schedule(){
    clearTimeout(reconnect);reconnect=setTimeout(connect,wsBack);wsBack=Math.min(30000,wsBack*2);
  }
  function connect() {
    if(!cryptoPair || document.hidden || ws && ws.readyState<2)return;
    connectedAt=Date.now();
    try { ws = new WebSocket(`${WS}${SYM.toLowerCase()}@aggTrade/${SYM.toLowerCase()}@kline_1m`); } catch (e) { schedule();return; }
    const sock=ws;
    ws.onmessage = ev => {
      if(sock!==ws)return;
      let m;try{m=JSON.parse(ev.data).data||{};}catch{return;}
      if(m.s && m.s!==SYM)return;
      if(m.e==='aggTrade'||m.e==='kline')desk.tick(pair,+(m.p??m.k?.c),m.T??m.E);
      if (m.e === 'aggTrade' || m.e === 'kline') lastLive = Date.now();
      if (m.e === 'aggTrade') addTrade({ T: m.T, p: +m.p, q: +m.q, buy: !m.m, a: m.a });
      else if (m.e === 'kline') onKline(m.k);
    };
    ws.onopen = () => { wsBack = 1000; if (m1.length) recover(); };
    ws.onclose = () => { if(sock===ws){ws=null;schedule();} };
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {connect();recover();}
  });
  setInterval(() => {
    if(!cryptoPair||document.hidden)return;
    if(ws && Date.now()-Math.max(connectedAt,lastLive)>30000)ws.close();
    if (gapFrom !== null || Date.now() - lastLive > 15000) recover();
  }, 15000);
  // Объём дня к норме: сумма 1h-объёмов с 00:00 UTC до начала текущего часа / среднее то же за 20 прошлых дней
  async function relVol() {
    try {
      const k = await getJSON(`${REST}/klines?symbol=${SYM}&interval=1h&limit=500`);
      const now = Date.now(), h = new Date(now).getUTCHours(); if (h < 2) { $('rv').textContent = ''; return; }
      const day0 = Math.floor(now / DAY) * DAY, by = new Map();
      for (const x of k) {
        const t = +x[0], d = Math.floor(t / DAY) * DAY, hh = new Date(t).getUTCHours(); if (hh >= h) continue;
        by.set(d, (by.get(d) || 0) + +x[5]);
      }
      const today = by.get(day0) || 0, prev = [...by.entries()].filter(e => e[0] < day0 && e[0] >= day0 - 20 * DAY).map(e => e[1]);
      if (prev.length < 5 || !today) return;
      const r = Math.round(100 * today / (prev.reduce((a, b) => a + b, 0) / prev.length));
      const el = $('rv'); el.textContent = `Объём ${r}%`; el.style.color = r < 70 ? '#ff9f43' : r > 130 ? '#4cc9f0' : '';
      el.title = 'Объём дня с 00:00 UTC к среднему за 20 дней на то же время. Меньше 70% — тонкий рынок: уровни реагируют слабее, лучше меньше сделок.';
    } catch (e) {}
  }
  async function init(again) {
    if (nasPair) {
      let loaded = false;
      NasFeed.subscribe(q => {
        if (q.kind === 'live') desk.tick('nas', +q.value, q.last*1000, q.generation);
        $('mt-volume').textContent = q.status || 'Deriv';
        $('mt-volume').dataset.feed = q.kind;
        const rows = NasFeed.minutes().map(x => { const v = NasFeed.path(x); return {...x, v, b:v/2}; });
        if (!rows.length) { $('st').textContent = q.kind === 'waiting' ? 'NAS100 · Deriv…' : q.status; return; }
        const keep = loaded, at = Math.floor(view.right), anchor = keep && bars[at]?.t, first = m1[0]?.t;
        m1 = rows;
        rebuild(keep);
        if (!keep || rows[0].t < first) {               // пришла история: показываем последние свечи
          loaded = true; view.bw = Math.max(7, plotW() / 45); restoreWidth(); view.right = bars.length + 2; yInit = false;
        } else if (anchor) {
          const i = bars.findIndex(x => x.t === anchor);
          if (i >= 0) view.right = i + view.right % 1;
        }
        setPx(m1.at(-1).c);
      }, true);
      return;
    }
    if (!cryptoPair) {
      let hist = [], gen = -1;                          // минутные свечи Deriv: больше суток, тики дают только последние 2 часа
      const loadHist = () => GoldFeed.candles('1m',5000).then(k => { hist = k.map(x => ({t:x[0],o:x[1],h:x[2],l:x[3],c:x[4]})); }).catch(() => {});
      GoldFeed.subscribe(q=>{
        if (q.generation !== gen) { gen = q.generation; loadHist(); }
        if(q.kind==='live')desk.tick('xau',+q.value,q.last*1000);
        $('mt-volume').textContent = q.status;
        $('mt-volume').dataset.feed = q.kind;
        const live = GoldFeed.minutes(), from = live.length ? live[0].t : Infinity;
        const rows = [...hist.filter(x=>x.t<from), ...live].map(x=>{ const v=GoldFeed.path(x); return {...x,v,b:v/2}; });
        if (!rows.length) { $('st').textContent = q.status; return; }
        const keep = m1.length > 0 && rows[0].t <= m1.at(-1).t, anchor = bars[Math.floor(view.right)]?.t;
        m1 = rows;
        profDisp.clear();
        rebuild(keep);
        if (!keep) { view.bw = Math.max(7, plotW() / 45); restoreWidth();yInit=false; }
        else if (anchor) {
          const index = bars.findIndex(x=>x.t===anchor);
          if (index>=0) view.right=index+view.right%1;
        }
        setPx(m1.at(-1).c);
      });
      return;
    }
    if(again && document.hidden){setTimeout(()=>init(true),12000);return;}
    try {
      if (!again) { connect(); relVol(); setInterval(relVol, 600000); }
      loadTrades().catch(() => {});                   // сделки грузим сразу, не дожидаясь свечей
      await loadM1(); rebuild(false);
      view.bw = Math.max(5, Math.min(12, plotW() / 60)); restoreWidth();view.right = bars.length - 1 + 3; yInit = false;
      if(m1.length)setPx(m1.at(-1).c);
      req();
    } catch (e) { $('st').textContent = 'Нет истории Binance · повтор через 12 с';setTimeout(()=>init(true),12000); }
  }
  // Новый размер сразу с картинкой: без пустого кадра и без догоняющего масштаба цены
  function fit() {
    const r = stage.getBoundingClientRect(); if (!r.width || !r.height || (r.width === W && r.height === H)) return;
    resize(); if (bars.length) { autoY(yAuto); dirty = false; draw(performance.now()); }
  }
  window.addEventListener('resize', fit);
  if (embed) new IntersectionObserver(e => { seen = e.at(-1).isIntersecting; }).observe(stage);   // не видно — не рисуем
  desk.init({clock:()=>[bars.at(-1)?.t,tf*M1]});desk.route('volume',pair);
  resize(); init(false); requestAnimationFrame(frame);   // поток сделок подключаем в init
  window.__vol = { fit, get bars() { return bars; }, get dev() { return dev; }, get bubbles() { return bubbles; }, get trades() { return trades; }, view, show, get abs() { return absMarks; }, zoomAt };
})();
