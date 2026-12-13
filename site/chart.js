// Собственный график Monvy: свечи + индикаторы объёма на бесплатных данных Binance.
// Библиотека: TradingView Lightweight Charts (открытый код, Apache 2.0).
window.MyChart = (() => {
  const REST = 'https://data-api.binance.vision/api/v3';
  const WS = 'wss://data-stream.binance.vision/stream?streams=';
  const TZ = -new Date().getTimezoneOffset() * 60;   // время в часовом поясе зрителя
  const C = {
    bg: '#131315', grid: '#1b1b1e', text: '#a1a1aa', border: '#232327',
    up: '#4fd1a5', down: '#ff6b7f', ma: '#ffb300',
    buy: [79, 209, 165], sell: [255, 107, 127], vol: [245, 158, 11],
  };
  const MA_LEN = 20;

  // Футпринт: цифры покупок/продаж по ценам внутри свечи.
  // Строится из мелких свечей Binance (1 секунда / 1 минута) с реальным делением на покупки и продажи.
  const TF_MS = { '1m': 6e4, '5m': 3e5, '15m': 9e5, '1h': 36e5, '4h': 144e5, '1d': 864e5 };
  const SUB = { '1m': '1s', '5m': '1s', '15m': '1s', '1h': '1m', '4h': '1m', '1d': '15m' };
  const SUB_MS = { '1s': 1e3, '1m': 6e4, '15m': 9e5 };
  const FP_SPACING = 32;          // с какой ширины свечи (px) включается футпринт
  const fp = new Map();           // открытие свечи (мс) → Map(открытие мелкой свечи → {h,l,v,b})
  const fpLoaded = new Set(), fpPending = new Set();
  let fpMode = false;

  let host, strip, sctx, legend, chart, candles, volume, volMa, canvas, ctx;
  let data = [], sym = '', tf = '15m', ws = null, retry = null, token = 0, raf = 0, hover = -1, day24 = 0;
  const show = { vol: true, vp: true, delta: true };
  let onTick = () => {}, onStatus = () => {}, onStats = () => {};

  // ── Формат чисел: 0.84 · 12.5 · 3.4K · 1.2M ──
  function num(v) {
    const a = Math.abs(v);
    if (a >= 1e6) return (v / 1e6).toFixed(a >= 1e7 ? 1 : 2) + 'M';
    if (a >= 1e4) return (v / 1e3).toFixed(1) + 'K';
    if (a >= 100) return Math.round(v).toString();
    if (a >= 10) return v.toFixed(1);
    return v.toFixed(2);
  }
  // короткий формат для ячеек футпринта: 12 · 4.2 · 0.08 · 1.3K
  function short(v) {
    const a = Math.abs(v);
    if (a >= 1e4) return Math.round(v / 1e3) + 'K';
    if (a >= 1e3) return (v / 1e3).toFixed(1) + 'K';
    if (a >= 10) return Math.round(v).toString();
    if (a >= 0.1) return v.toFixed(1);
    return a ? v.toFixed(2) : '0';
  }
  const signed = v => (v > 0 ? '+' : '') + num(v);

  // ── Создание графика ───────────────────────
  function mount(el, opts = {}) {
    host = el;
    strip = opts.strip; sctx = strip.getContext('2d');
    legend = opts.legend;
    onTick = opts.onTick || onTick;
    onStatus = opts.onStatus || onStatus;
    onStats = opts.onStats || onStats;

    chart = LightweightCharts.createChart(host, {
      autoSize: true,
      layout: { background: { type: 'solid', color: C.bg }, textColor: C.text, fontFamily: 'Inter, system-ui, sans-serif' },
      grid: { vertLines: { color: C.grid }, horzLines: { color: C.grid } },
      rightPriceScale: { borderColor: C.border, scaleMargins: { top: 0.1, bottom: 0.22 } },
      timeScale: { borderColor: C.border, timeVisible: true, secondsVisible: false, rightOffset: 4 },
      crosshair: { mode: 0 },
    });
    candles = chart.addCandlestickSeries({
      upColor: C.up, downColor: C.down, borderVisible: false, wickUpColor: C.up, wickDownColor: C.down,
    });
    volume = chart.addHistogramSeries({ priceScaleId: 'vol', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false });
    volMa = chart.addLineSeries({ priceScaleId: 'vol', color: C.ma, lineWidth: 1, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false });
    chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });

    canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:3';
    host.appendChild(canvas);
    ctx = canvas.getContext('2d');

    chart.timeScale().subscribeVisibleLogicalRangeChange(redraw);
    chart.subscribeCrosshairMove(p => {
      hover = p && p.logical !== undefined && p.point ? Math.round(p.logical) : -1;
      redraw();
    });
    new ResizeObserver(redraw).observe(host);
  }

  // ── Данные ─────────────────────────────────
  // Binance kline: [время, open, high, low, close, объём, …, сделки(8), объём покупок(9), …]
  const toBar = k => ({ t: k[0], time: k[0] / 1000 + TZ, open: +k[1], high: +k[2], low: +k[3], close: +k[4], vol: +k[5], buy: +k[9], n: +k[8] });

  async function load(symbol, interval) {
    sym = symbol; tf = interval;
    const my = ++token;
    stop();
    onStatus('load');
    try {
      const [kl, day] = await Promise.all([
        fetch(`${REST}/klines?symbol=${sym}&interval=${tf}&limit=1000`).then(r => r.json()),
        fetch(`${REST}/ticker/24hr?symbol=${sym}`).then(r => r.json()),
      ]);
      if (my !== token) return;
      if (!Array.isArray(kl) || !kl.length) throw new Error('bad data');
      data = kl.map(toBar);
      fp.clear(); fpLoaded.clear(); fpPending.clear();
      day24 = +day.openPrice || data[0].open;
      candles.setData(data.map(candle));
      setVolume();
      chart.priceScale('right').applyOptions({ autoScale: true });
      const fitBars = Math.max(10, Math.floor((host.clientWidth - 80) / 24));   // ~24px на свечу: цифры под свечами видны, футпринт — при приближении
      chart.timeScale().setVisibleLogicalRange({ from: data.length - fitBars, to: data.length + 1 });
      emit();
      connect(my);
    } catch (e) {
      if (my === token) onStatus('error');
    }
  }

  function connect(my) {
    if (my !== token) return;
    const s = sym.toLowerCase();
    const sock = new WebSocket(`${WS}${s}@kline_${tf}/${s}@kline_${SUB[tf]}`);
    ws = sock;
    sock.onopen = () => my === token && onStatus('live');
    sock.onmessage = e => {
      if (my !== token) return;
      const k = JSON.parse(e.data).data.k;
      if (k.i !== tf) { addSub(k.t, +k.h, +k.l, +k.v, +k.V); return; }
      const b = { t: k.t, time: k.t / 1000 + TZ, open: +k.o, high: +k.h, low: +k.l, close: +k.c, vol: +k.v, buy: +k.V, n: +k.n };
      const last = data[data.length - 1];
      if (last && b.time === last.time) data[data.length - 1] = b;
      else if (!last || b.time > last.time) data.push(b);
      else return;
      const i = data.length - 1;
      candles.update(candle(b));
      volume.update(volBar(i));
      const m = maPoint(i);
      if (m) volMa.update(m);
      emit();
      redraw();
    };
    sock.onclose = () => {
      if (my !== token) return;
      onStatus('off');
      retry = setTimeout(() => connect(my), 3000);
    };
  }

  // ── Футпринт: загрузка мелких свечей ───────
  function addSub(t, h, l, v, b, loaded) {
    const ct = Math.floor(t / TF_MS[tf]) * TF_MS[tf];
    const last = data[data.length - 1];
    if (!fp.has(ct)) {
      if (!loaded && (!last || ct < last.t)) return;   // из живого потока храним только текущую свечу
      fp.set(ct, new Map());
    }
    fp.get(ct).set(t, { h, l, v, b });
    if (fpMode) redraw();
  }

  async function ensureFootprint(from, to) {
    const need = [];
    for (let i = Math.max(from, to - 40); i <= to; i++) {
      const t = data[i].t;
      if (!fpLoaded.has(t) && !fpPending.has(t)) need.push(t);
    }
    if (!need.length) return;
    need.forEach(t => fpPending.add(t));
    const my = token, sub = SUB[tf], chunk = 1000 * SUB_MS[sub];
    const start = Math.min(...need), end = Math.max(...need) + TF_MS[tf] - 1;
    try {
      for (let a = start; a <= end; a += chunk) {
        const kl = await fetch(`${REST}/klines?symbol=${sym}&interval=${sub}&startTime=${a}&endTime=${Math.min(end, a + chunk - 1)}&limit=1000`).then(r => r.json());
        if (my !== token) return;
        if (Array.isArray(kl)) kl.forEach(k => addSub(k[0], +k[2], +k[3], +k[5], +k[9], true));
      }
      need.forEach(t => { fpLoaded.add(t); if (!fp.has(t)) fp.set(t, new Map()); });
    } catch (e) { /* попробуем снова при следующей перерисовке */ }
    need.forEach(t => fpPending.delete(t));
    if (my === token) redraw();
  }

  const nice = x => {
    const p = 10 ** Math.floor(Math.log10(x));
    for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= x) return m * p;
    return 10 * p;
  };

  function setFpMode(on) {
    if (on === fpMode) return;
    fpMode = on;
    const clear = 'rgba(0,0,0,0)';
    candles.applyOptions(on
      ? { upColor: clear, downColor: clear, wickUpColor: 'rgba(79,209,165,.6)', wickDownColor: 'rgba(255,107,127,.6)' }
      : { upColor: C.up, downColor: C.down, wickUpColor: C.up, wickDownColor: C.down });
  }

  function drawFootprint(from, to, right) {
    const ts = chart.timeScale();
    const space = ts.options().barSpacing;
    const p0 = candles.coordinateToPrice(0), p1 = candles.coordinateToPrice(15);
    if (p0 === null || p1 === null) return;
    const step = nice(Math.abs(p0 - p1));             // высота строки ~15px
    const y = p => candles.priceToCoordinate(p);
    const cw = Math.max(10, space - 4);
    const font = cw >= 70 ? 11 : cw >= 46 ? 10 : 9;
    ctx.font = `600 ${font}px Inter, sans-serif`;
    ctx.textBaseline = 'middle';

    for (let i = from; i <= to; i++) {
      const bar = data[i];
      const x = ts.logicalToCoordinate(i);
      if (x === null || x + cw / 2 < 0 || x - cw / 2 > right) continue;
      const x0 = x - cw / 2;
      const subs = fp.get(bar.t);
      const ready = fpLoaded.has(bar.t) || i === data.length - 1;
      if (!subs || !ready) {
        ctx.fillStyle = 'rgba(161,161,170,.6)'; ctx.textAlign = 'center';
        ctx.fillText('…', x, y((bar.high + bar.low) / 2));
        continue;
      }
      // объём по ценам внутри свечи
      const rows = new Map();
      subs.forEach(s => {
        const lo = Math.floor(s.l / step), hi = Math.floor(s.h / step), n = hi - lo + 1;
        for (let k = lo; k <= hi; k++) {
          const r = rows.get(k) || { b: 0, s: 0 };
          r.b += s.b / n; r.s += (s.v - s.b) / n;
          rows.set(k, r);
        }
      });
      let max = 0, poc = null;
      rows.forEach((r, k) => { if (r.b + r.s > max) { max = r.b + r.s; poc = k; } });
      rows.forEach((r, k) => {
        const yTop = y((k + 1) * step), yBot = y(k * step);
        if (yTop === null || yBot === null) return;
        const hh = yBot - yTop;
        const tot = r.b + r.s, a = 0.12 + 0.55 * (max ? tot / max : 0);
        ctx.fillStyle = `rgba(${r.b >= r.s ? C.buy : C.sell},${a})`;
        ctx.fillRect(x0, yTop + 0.5, cw, hh - 1);
        if (k === poc) { ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 1; ctx.strokeRect(x0 + 0.5, yTop + 1, cw - 1, hh - 2); }
        const ts_ = short(r.s), tb_ = short(r.b);
        if (hh >= 10 && ctx.measureText(ts_).width + ctx.measureText(tb_).width + 6 <= cw) {   // цифры — только если помещаются
          ctx.fillStyle = '#ffc2cc'; ctx.textAlign = 'left';
          ctx.fillText(ts_, x0 + 2, yTop + hh / 2);       // продавцы — слева
          ctx.fillStyle = '#b6f5df'; ctx.textAlign = 'right';
          ctx.fillText(tb_, x0 + cw - 2, yTop + hh / 2);  // покупатели — справа
        }
      });
      // контур тела свечи (открытие → закрытие)
      const yo = y(bar.open), yc = y(bar.close);
      if (yo !== null && yc !== null) {
        ctx.strokeStyle = bar.close >= bar.open ? C.up : C.down; ctx.lineWidth = 1.5;
        ctx.strokeRect(x0 - 1, Math.min(yo, yc), cw + 2, Math.max(1, Math.abs(yo - yc)));
      }
    }
  }

  function stop() {
    clearTimeout(retry);
    if (ws) { ws.onclose = null; ws.close(); ws = null; }
  }

  function emit() {
    const last = data[data.length - 1];
    if (last) onTick({ price: last.close, change: day24 ? (last.close - day24) / day24 * 100 : 0 });
  }

  // ── Объём под свечами ──────────────────────
  const candle = b => ({ time: b.time, open: b.open, high: b.high, low: b.low, close: b.close });
  function ma(i) {
    if (i < MA_LEN - 1) return null;
    let s = 0;
    for (let j = i - MA_LEN + 1; j <= i; j++) s += data[j].vol;
    return s / MA_LEN;
  }
  function volBar(i) {
    const b = data[i];
    if (!show.vol) return { time: b.time };
    const m = ma(i);
    const rel = m ? b.vol / m : 1;
    const a = rel >= 2 ? 1 : rel <= 0.5 ? 0.3 : 0.6;     // всплеск — ярко, слабый объём — бледно
    const rgb = b.close >= b.open ? C.buy : [255, 107, 127];
    return { time: b.time, value: b.vol, color: `rgba(${rgb},${a})` };
  }
  function maPoint(i) {
    const m = ma(i);
    return show.vol && m !== null ? { time: data[i].time, value: m } : null;
  }
  function setVolume() {
    volume.setData(data.map((_, i) => volBar(i)));
    volMa.setData(data.map((_, i) => maPoint(i)).filter(Boolean));
  }

  // ── Перерисовка оверлеев ───────────────────
  function redraw() {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      if (!data.length) return;
      const r = chart.timeScale().getVisibleLogicalRange();
      if (!r) return;
      const from = Math.max(0, Math.floor(r.from)), to = Math.min(data.length - 1, Math.ceil(r.to));
      const on = chart.timeScale().options().barSpacing >= FP_SPACING;
      setFpMode(on);
      fit(canvas, ctx, host.clientWidth, host.clientHeight);
      if (on) { drawFootprint(from, to, host.clientWidth - chart.priceScale('right').width()); ensureFootprint(from, to); }
      if (!on) drawProfile(from, to);   // при футпринте профиль справа не нужен — он закрыл бы свечи
      drawStrip(from, to);
      drawLegend();
      stats(from, to);
    });
  }

  function fit(cv, c, w, h) {
    const dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      cv.style.width = w + 'px'; cv.style.height = h + 'px';
    }
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, h);
  }

  // ── Сводка по видимой части: ΣV, Δ, сделки ──
  function stats(from, to) {
    let v = 0, b = 0, n = 0;
    for (let i = from; i <= to; i++) { v += data[i].vol; b += data[i].buy; n += data[i].n; }
    onStats({ vol: num(v), delta: signed(2 * b - v), deltaUp: 2 * b >= v, trades: num(n), buyPct: v ? Math.round(b / v * 100) : 0 });
  }

  // ── Подпись свечи под курсором (или последней) ─
  function drawLegend() {
    const i = hover >= 0 && hover < data.length ? hover : data.length - 1;
    const b = data[i];
    const sell = b.vol - b.buy, d = b.buy - sell;
    const dec = b.close >= 100 ? 2 : 4;
    legend.innerHTML =
      `<span>O <b>${b.open.toFixed(dec)}</b> H <b>${b.high.toFixed(dec)}</b> L <b>${b.low.toFixed(dec)}</b> C <b>${b.close.toFixed(dec)}</b></span>` +
      `<span>Объём <b>${num(b.vol)}</b> · Покупки <b class="up">${num(b.buy)}</b> · Продажи <b class="down">${num(sell)}</b> · Дельта <b class="${d >= 0 ? 'up' : 'down'}">${signed(d)}</b> · Сделок <b>${num(b.n)}</b></span>`;
  }

  // ── Профиль объёма видимой части с цифрами ──
  // Покупки/продажи — реальные данные Binance (taker buy volume), распределённые по ценам свечи.
  function drawProfile(from, to) {
    const w = host.clientWidth, h = host.clientHeight;
    if (!show.vp || to <= from) return;

    let top = -Infinity, bot = Infinity;
    for (let i = from; i <= to; i++) { top = Math.max(top, data[i].high); bot = Math.min(bot, data[i].low); }
    if (!(top > bot)) return;

    const rows = Math.max(16, Math.min(48, Math.round(h / 16)));
    const step = (top - bot) / rows;
    const buy = new Array(rows).fill(0), sell = new Array(rows).fill(0);
    for (let i = from; i <= to; i++) {
      const b = data[i];
      const i0 = Math.min(rows - 1, Math.floor((b.low - bot) / step));
      const i1 = Math.min(rows - 1, Math.floor((b.high - bot) / step));
      const n = i1 - i0 + 1;
      for (let k = i0; k <= i1; k++) { buy[k] += b.buy / n; sell[k] += (b.vol - b.buy) / n; }
    }
    const tot = buy.map((v, k) => v + sell[k]);
    const max = Math.max(...tot);
    if (!max) return;

    const poc = tot.indexOf(max);
    const all = tot.reduce((a, b) => a + b, 0);
    let lo = poc, hi = poc, acc = max;
    while (acc < all * 0.7 && (lo > 0 || hi < rows - 1)) {
      const up = hi < rows - 1 ? tot[hi + 1] : -1, dn = lo > 0 ? tot[lo - 1] : -1;
      if (up >= dn) acc += tot[++hi]; else acc += tot[--lo];
    }

    const right = w - chart.priceScale('right').width();
    const width = Math.min(right * 0.32, 300);
    const y = p => candles.priceToCoordinate(p);
    ctx.font = '600 10px Inter, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'right';

    for (let k = 0; k < rows; k++) {
      const yTop = y(bot + step * (k + 1)), yBot = y(bot + step * k);
      if (yTop === null || yBot === null) continue;
      const hh = Math.max(1, yBot - yTop - 1);
      const len = tot[k] / max * width, lb = buy[k] / max * width;
      const a = k >= lo && k <= hi ? 0.5 : 0.2;
      const x0 = right - len;
      ctx.fillStyle = `rgba(${C.buy},${a})`;
      ctx.fillRect(x0, yTop, lb, hh);
      ctx.fillStyle = `rgba(${C.sell},${a})`;
      ctx.fillRect(x0 + lb, yTop, len - lb, hh);
    }

    ctx.textAlign = 'left';
    const line = (price, color, dash, label) => {
      const yy = y(price);
      if (yy === null) return;
      ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.setLineDash(dash);
      ctx.beginPath(); ctx.moveTo(0, Math.round(yy) + 0.5); ctx.lineTo(right, Math.round(yy) + 0.5); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = color;
      ctx.fillText(label, 6, yy - 7);
    };
    line(bot + step * (poc + 0.5), 'rgba(255,255,255,.75)', [], 'POC');
    line(bot + step * (hi + 1), 'rgba(160,160,170,.6)', [4, 4], 'VAH');
    line(bot + step * lo, 'rgba(160,160,170,.6)', [4, 4], 'VAL');
  }

  // ── Дельта-панель под графиком (как Deep Delta) ─
  // Для каждой свечи: объём, дельта (покупки − продажи), число сделок.
  const ROWS = [['Объём', 'vol'], ['Дельта', 'delta'], ['Сделки', 'n']];
  function drawStrip(from, to) {
    const w = strip.clientWidth, h = strip.clientHeight;
    fit(strip, sctx, w, h);
    if (!show.delta || to < from) return;
    const right = w - chart.priceScale('right').width();
    const rh = h / ROWS.length;
    const ts = chart.timeScale();
    const space = ts.options().barSpacing;
    const cellW = Math.max(1, space - 1);
    const text = space >= 24;

    let mv = 0, md = 0, mn = 0;
    for (let i = from; i <= to; i++) {
      const b = data[i];
      mv = Math.max(mv, b.vol); md = Math.max(md, Math.abs(2 * b.buy - b.vol)); mn = Math.max(mn, b.n);
    }
    sctx.font = `600 ${space >= 34 ? 10 : 9}px Inter, sans-serif`;
    sctx.textAlign = 'center';
    sctx.textBaseline = 'middle';

    for (let i = from; i <= to; i++) {
      const b = data[i];
      const x = ts.logicalToCoordinate(i);
      if (x === null || x < -space || x > right) continue;
      const d = 2 * b.buy - b.vol;
      const cells = [
        { v: b.vol, a: mv ? b.vol / mv : 0, rgb: C.vol, t: num(b.vol) },
        { v: d, a: md ? Math.abs(d) / md : 0, rgb: d >= 0 ? C.buy : C.sell, t: signed(d) },
        { v: b.n, a: mn ? b.n / mn : 0, rgb: [160, 160, 170], t: num(b.n) },
      ];
      cells.forEach((c, r) => {
        sctx.fillStyle = `rgba(${c.rgb},${0.15 + c.a * 0.7})`;
        sctx.fillRect(x - cellW / 2, r * rh + 1, cellW, rh - 2);
        if (text) {
          sctx.fillStyle = '#fff';
          sctx.fillText(c.t, x, r * rh + rh / 2);
        }
      });
      if (i === hover) {
        sctx.strokeStyle = 'rgba(255,255,255,.6)';
        sctx.strokeRect(x - cellW / 2 + 0.5, 0.5, cellW - 1, h - 1);
      }
    }
    // подписи строк — справа, под шкалой цены
    sctx.fillStyle = C.bg;
    sctx.fillRect(right, 0, w - right, h);
    sctx.textAlign = 'left';
    sctx.fillStyle = C.text;
    ROWS.forEach(([label], r) => sctx.fillText(label, right + 8, r * rh + rh / 2));
  }

  // ── Управление ─────────────────────────────
  function toggle(name, on) {
    show[name] = on;
    if (name === 'vol' && data.length) setVolume();
    redraw();
  }
  
  return { mount, load, stop, toggle, show };
})();
