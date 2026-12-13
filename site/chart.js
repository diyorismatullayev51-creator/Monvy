// Собственный график Monvy: свечи + индикаторы объёма на бесплатных данных Binance.
// Библиотека: TradingView Lightweight Charts (открытый код, Apache 2.0).
window.MyChart = (() => {
  const REST = 'https://data-api.binance.vision/api/v3';
  const WS = 'wss://data-stream.binance.vision/ws/';
  const TZ = -new Date().getTimezoneOffset() * 60;   // показываем время в часовом поясе зрителя
  const C = {
    bg: '#131315', grid: '#1b1b1e', text: '#a1a1aa', border: '#232327',
    up: '#4fd1a5', down: '#ff6b7f', ma: '#ffb300',
    buy: [212, 194, 90], sell: [156, 39, 176], poc: '#ffffff', va: '#8a8a93',
  };
  const MA_LEN = 20;

  let host, chart, candles, volume, volMa, canvas, ctx;
  let data = [], sym = '', tf = '15m', ws = null, retry = null, token = 0, raf = 0;
  const show = { vol: true, vp: true };
  let onTick = () => {}, onStatus = () => {};

  // ── Создание графика ───────────────────────
  function mount(el, handlers = {}) {
    host = el;
    onTick = handlers.onTick || onTick;
    onStatus = handlers.onStatus || onStatus;
    chart = LightweightCharts.createChart(host, {
      autoSize: true,
      layout: { background: { type: 'solid', color: C.bg }, textColor: C.text, fontFamily: 'Inter, system-ui, sans-serif' },
      grid: { vertLines: { color: C.grid }, horzLines: { color: C.grid } },
      rightPriceScale: { borderColor: C.border, scaleMargins: { top: 0.08, bottom: 0.25 } },
      timeScale: { borderColor: C.border, timeVisible: true, secondsVisible: false, rightOffset: 6 },
      crosshair: { mode: 0 },
    });
    candles = chart.addCandlestickSeries({
      upColor: C.up, downColor: C.down, borderVisible: false, wickUpColor: C.up, wickDownColor: C.down,
    });
    volume = chart.addHistogramSeries({ priceScaleId: 'vol', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false });
    volMa = chart.addLineSeries({ priceScaleId: 'vol', color: C.ma, lineWidth: 1, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false });
    chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });

    canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:3';
    host.appendChild(canvas);
    ctx = canvas.getContext('2d');

    chart.timeScale().subscribeVisibleLogicalRangeChange(redraw);
    chart.subscribeCrosshairMove(redraw);
    const ro = new ResizeObserver(redraw);
    ro.observe(host);
  }

  // ── Данные ─────────────────────────────────
  const toBar = k => ({ time: k[0] / 1000 + TZ, open: +k[1], high: +k[2], low: +k[3], close: +k[4], vol: +k[5], buy: +k[9] });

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
      if (!Array.isArray(kl)) throw new Error('bad data');
      data = kl.map(toBar);
      day24 = +day.openPrice || data[0].open;
      candles.setData(data.map(candle));
      volume.setData(data.map((_, i) => volBar(i)));
      volMa.setData(data.map((_, i) => maPoint(i)).filter(Boolean));
      chart.timeScale().setVisibleLogicalRange({ from: data.length - 160, to: data.length + 6 });
      emit();
      connect(my);
    } catch (e) {
      if (my === token) onStatus('error');
    }
  }
  let day24 = 0;

  function connect(my) {
    if (my !== token) return;
    const sock = new WebSocket(`${WS}${sym.toLowerCase()}@kline_${tf}`);
    ws = sock;
    sock.onopen = () => my === token && onStatus('live');
    sock.onmessage = e => {
      if (my !== token) return;
      const k = JSON.parse(e.data).k;
      const b = { time: k.t / 1000 + TZ, open: +k.o, high: +k.h, low: +k.l, close: +k.c, vol: +k.v, buy: +k.V };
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

  function stop() {
    clearTimeout(retry);
    if (ws) { ws.onclose = null; ws.close(); ws = null; }
  }

  function emit() {
    const last = data[data.length - 1];
    if (last) onTick({ price: last.close, change: day24 ? (last.close - day24) / day24 * 100 : 0 });
  }

  // ── Индикатор 1: объём с подсветкой всплесков ─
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
    const rgb = b.close >= b.open ? '79,209,165' : '255,107,127';
    return { time: b.time, value: b.vol, color: `rgba(${rgb},${a})` };
  }
  function maPoint(i) {
    const m = ma(i);
    return show.vol && m !== null ? { time: data[i].time, value: m } : null;
  }

  // ── Индикатор 2: профиль объёма видимой части ─
  // Объём каждой свечи делится на покупки/продажи по реальным данным Binance
  // (taker buy volume) и распределяется по ценовым строкам, которые свеча задела.
  function redraw() {
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; drawProfile(); });
  }

  function drawProfile() {
    const dpr = window.devicePixelRatio || 1;
    const w = host.clientWidth, h = host.clientHeight;
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr; canvas.height = h * dpr;
      canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!show.vp || !data.length) return;

    const r = chart.timeScale().getVisibleLogicalRange();
    if (!r) return;
    const from = Math.max(0, Math.floor(r.from)), to = Math.min(data.length - 1, Math.ceil(r.to));
    if (to <= from) return;

    let top = -Infinity, bot = Infinity;
    for (let i = from; i <= to; i++) { top = Math.max(top, data[i].high); bot = Math.min(bot, data[i].low); }
    if (!(top > bot)) return;

    const rows = Math.max(20, Math.min(60, Math.round(h / 14)));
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

    // POC и Value Area 70%
    const poc = tot.indexOf(max);
    const all = tot.reduce((a, b) => a + b, 0);
    let lo = poc, hi = poc, acc = max;
    while (acc < all * 0.7 && (lo > 0 || hi < rows - 1)) {
      const up = hi < rows - 1 ? tot[hi + 1] : -1, dn = lo > 0 ? tot[lo - 1] : -1;
      if (up >= dn) acc += tot[++hi]; else acc += tot[--lo];
    }

    const right = w - chart.priceScale('right').width();
    const width = Math.min(right * 0.3, 320);
    const y = p => candles.priceToCoordinate(p);

    for (let k = 0; k < rows; k++) {
      const yTop = y(bot + step * (k + 1)), yBot = y(bot + step * k);
      if (yTop === null || yBot === null) continue;
      const hh = Math.max(1, yBot - yTop - 1);
      const len = tot[k] / max * width, lb = buy[k] / max * width;
      const a = k >= lo && k <= hi ? 0.55 : 0.22;
      const x0 = right - len;
      ctx.fillStyle = `rgba(${C.buy},${a})`;
      ctx.fillRect(x0, yTop, lb, hh);
      ctx.fillStyle = `rgba(${C.sell},${a})`;
      ctx.fillRect(x0 + lb, yTop, len - lb, hh);
    }

    const line = (price, color, dash, label) => {
      const yy = y(price);
      if (yy === null) return;
      ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.setLineDash(dash);
      ctx.beginPath(); ctx.moveTo(0, Math.round(yy) + 0.5); ctx.lineTo(right, Math.round(yy) + 0.5); ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = '11px Inter, sans-serif';
      ctx.fillStyle = color;
      ctx.fillText(label, 8, yy - 4);
    };
    line(bot + step * (poc + 0.5), 'rgba(255,255,255,.7)', [], 'POC');
    line(bot + step * (hi + 1), 'rgba(138,138,147,.6)', [4, 4], 'VAH');
    line(bot + step * lo, 'rgba(138,138,147,.6)', [4, 4], 'VAL');
  }

  // ── Управление ─────────────────────────────
  function toggle(name, on) {
    show[name] = on;
    if (name === 'vol' && data.length) {
      volume.setData(data.map((_, i) => volBar(i)));
      volMa.setData(data.map((_, i) => maPoint(i)).filter(Boolean));
    }
    redraw();
  }

  return { mount, load, stop, toggle, show };
})();
