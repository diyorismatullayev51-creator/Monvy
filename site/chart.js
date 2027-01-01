// Собственный график Monvy: свечи + индикаторы объёма на бесплатных данных Binance.
// Библиотека: TradingView Lightweight Charts (открытый код, Apache 2.0).
window.MyChart = (() => {
  const REST = 'https://data-api.binance.vision/api/v3';
  const WS = 'wss://data-stream.binance.vision/stream?streams=';
  // Фьючерсы Binance: XAUUSDT следует за спотовым золотом (как XAUUSD у брокера). Если недоступны — запасной спот-символ.
  const FUT = { rest: 'https://fapi.binance.com/fapi/v1', ws: 'wss://fstream.binance.com/stream?streams=' };
  const FUTURES = new Set(['XAUUSDT']);
  const FALLBACK = { XAUUSDT: 'PAXGUSDT' };
  const rest = s => FUTURES.has(s) ? FUT.rest : REST;
  // Запрос с таймаутом: если сервер молчит (например, заблокирован провайдером), не ждём вечно.
  const getJson = (url, ms = 15000) => {
    const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
    return fetch(url, { signal: c.signal }).then(r => r.json()).finally(() => clearTimeout(t));
  };
  // Фьючерсы не открылись — на час запоминаем и сразу идём на запасной символ.
  const BAD_KEY = 'monvy-fut-bad';
  const futBad = () => { try { return Date.now() - (+localStorage.getItem(BAD_KEY) || 0) < 900e3; } catch (e) { return false; } };
  const markBad = () => { try { localStorage.setItem(BAD_KEY, String(Date.now())); } catch (e) {} };
  const wsUrl = s => FUTURES.has(s) ? FUT.ws : WS;
  const TZ = -new Date().getTimezoneOffset() * 60;   // время в часовом поясе зрителя
  const tint = window.MonvyTheme ? MonvyTheme.color : x => x;   // белый фон: theme.js
  const C = {
    // Цвета как в TradingView (тёмная тема)
    bg: tint('#000000'), grid: tint('#141417'), text: tint('#b2b5be'), border: tint('#2a2e39'),
    up: '#089981', down: '#f23645', ma: '#ffb300',
    buy: [8, 153, 129], sell: [242, 54, 69], vol: [245, 158, 11],
  };
  const MA_LEN = 20;

  // Футпринт: цифры покупок/продаж по ценам внутри свечи.
  // Строится из мелких свечей Binance (1 секунда / 1 минута) с реальным делением на покупки и продажи.
  const TF_MS = { '1m': 6e4, '5m': 3e5, '15m': 9e5, '1h': 36e5, '4h': 144e5, '1d': 864e5 };
  const SUB = { '1m': '1s', '5m': '1s', '15m': '1s', '1h': '1m', '4h': '1m', '1d': '15m' };
  // У фьючерсов Binance нет секундных свечей: футпринт строим по минутным, а на 1m его нет.
  const FSUB = { '1m': null, '5m': '1m', '15m': '1m', '1h': '1m', '4h': '1m', '1d': '15m' };
  const subOf = () => FUTURES.has(sym) ? FSUB[tf] : SUB[tf];
  const SUB_MS = { '1s': 1e3, '1m': 6e4, '15m': 9e5 };
  const FP_SPACING = 32;          // с какой ширины свечи (px) включается футпринт
  const fp = new Map();           // открытие свечи (мс) → Map(открытие мелкой свечи → {h,l,v,b})
  const fpLoaded = new Set(), fpPending = new Set();
  let fpMode = false;

  let vwap = [], daySrc = null, dayBusy = false, dayTry = 0;
  let host, strip, sctx, legend, chart, candles, volume, volBuy, volMa, canvas, ctx, vchart, vlegend, dchart, dlegend, dHist, cvdLine, ema1, ema2;
  let vmode = 'total';
  let wsFails = 0, data = [], sym = '', tf = '15m', ws = null, retry = null, token = 0, raf = 0, hover = -1, day24 = 0;
  const show = { vol: true, vp: true, day: true, delta: true, ict: false };
  let onSource = () => {}, onTick = () => {}, onStatus = () => {}, onStats = () => {}, onIdea = () => {};
  let ict = null, ictBusy = false, ictAgain = false, planOpts = () => ({}), onScale = () => {}, autoWas = true;
  const htfCache = new Map();             // символ|интервал → {at, bars}
  const HTF = { '1m': '1h', '5m': '4h', '15m': '4h', '1h': '1d', '4h': '1d', '1d': '1w' };
  const HTF_NAME = { '1h': '1ч', '4h': '4ч', '1d': 'дневки', '1w': 'недели' };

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
  const count = v => v >= 1e4 ? num(v) : Math.round(v).toString();   // сделки — целые
  const signed = v => (v > 0 ? '+' : '') + num(v);

  // ── Создание графика ───────────────────────
  const TFN = { '1m': '1', '5m': '5', '15m': '15', '1h': '60', '4h': '240', '1d': '1D' };
  let opt = {}, fitPanes = () => {};
  // График виден (свои свечи или панели объёма под TradingView). На других страницах — не тратим батарею.
  const onScreen = () => !!(host && (host.clientWidth || (opt.volHost && opt.volHost.clientWidth)));
  function mount(el, opts = {}) {
    host = el; opt = opts;
    strip = opts.strip; sctx = strip.getContext('2d');
    legend = opts.legend;
    onTick = opts.onTick || onTick;
    onSource = opts.onSource || onSource;
    onStatus = opts.onStatus || onStatus;
    onStats = opts.onStats || onStats;
    onIdea = opts.onIdea || onIdea;
    onScale = opts.onScale || onScale;
    planOpts = opts.planOpts || planOpts;

    chart = LightweightCharts.createChart(host, {
      autoSize: true,
      layout: { background: { type: 'solid', color: C.bg }, textColor: C.text, fontFamily: 'Inter, system-ui, sans-serif' },
      grid: { vertLines: { color: C.grid }, horzLines: { color: C.grid } },
      rightPriceScale: { borderColor: C.border, minimumWidth: 78, scaleMargins: { top: 0.08, bottom: 0.08 } },
      timeScale: { borderColor: C.border, timeVisible: true, secondsVisible: false, rightOffset: 4 },
      crosshair: { mode: 0 },
      // Двигать можно в любую сторону; если шкала цены ушла с автомасштаба — появляется кнопка «Авто»
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: true },
      handleScale: { axisPressedMouseMove: { time: true, price: true }, axisDoubleClickReset: true, mouseWheel: true, pinch: true },
    });
    candles = chart.addCandlestickSeries({
      upColor: C.up, downColor: C.down, borderVisible: false, wickUpColor: C.up, wickDownColor: C.down,
      priceLineColor: LIVE, priceLineStyle: 1,   // линия цены — синие точки, плашку рисует countdown()
      // Автомасштаб захватывает стоп и тейк идеи — сделка сразу видна целиком, как позиция в TradingView.
      // И открытую сделку бота (вход / стоп / тейк), иначе её линии могут оказаться за краем экрана.
      autoscaleInfoProvider: base => {
        const r = base(), t = show.ict && ict && ict.trade;
        if (!r) return r;
        const lv = [];
        if (t) lv.push(t.stop, t.target);
        // У сделок 4h стоп далеко: на мелких ТФ шкалу под них не растягиваем, иначе свечи сплющит
        if (pos && isGold() && (pos.full || !(pos.h4 && ['1m', '5m', '15m'].includes(tf)))) lv.push(...[pos.entry, pos.stop, pos.target].filter(v => v > 0).map(v => v + posOff));
        if (!lv.length) return r;
        r.priceRange.minValue = Math.min(r.priceRange.minValue, ...lv);
        r.priceRange.maxValue = Math.max(r.priceRange.maxValue, ...lv);
        return r;
      },
    });
    ema1 = chart.addLineSeries({ autoscaleInfoProvider: () => null, color: '#b26bff', lineWidth: 2, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false });
    ema2 = chart.addLineSeries({ autoscaleInfoProvider: () => null, color: tint('rgba(240,240,245,.9)'), lineWidth: 2, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false });
    // ── Второй график: объём отдельно, под свечами (время двигается вместе) ──
    vlegend = opts.volLegend;
    vchart = LightweightCharts.createChart(opts.volHost, {
      autoSize: true,
      layout: { background: { type: 'solid', color: C.bg }, textColor: C.text, fontFamily: 'Inter, system-ui, sans-serif', attributionLogo: false },
      grid: { vertLines: { color: C.grid }, horzLines: { color: C.grid } },
      rightPriceScale: { borderColor: C.border, minimumWidth: 78, scaleMargins: { top: 0.22, bottom: 0 } },
      timeScale: { borderColor: C.border, timeVisible: true, secondsVisible: false, rightOffset: 4 },
      crosshair: { mode: 0, horzLine: { visible: false, labelVisible: false } },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      handleScale: { axisPressedMouseMove: { time: true, price: false }, mouseWheel: true, pinch: true },
    });
    // Столбик = весь объём свечи; зелёная часть снизу — покупки, красная сверху — продажи (данные Binance)
    volume = vchart.addHistogramSeries({ priceFormat: { type: 'volume' }, lastValueVisible: true, priceLineVisible: false });
    volBuy = vchart.addHistogramSeries({ priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false });
    vchart.priceScale('right').applyOptions({ scaleMargins: { top: 0.18, bottom: 0.04 } });
    volMa = vchart.addLineSeries({ color: C.ma, lineWidth: 1, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false, priceFormat: { type: 'volume' } });
    chart.timeScale().applyOptions({ visible: false });
    // ── Третий график: дельта (покупки − продажи) и накопленная дельта (CVD) ──
    if (opts.deltaHost) {
      dlegend = opts.deltaLegend;
      dchart = LightweightCharts.createChart(opts.deltaHost, {
        autoSize: true,
        layout: { background: { type: 'solid', color: C.bg }, textColor: C.text, fontFamily: 'Inter, system-ui, sans-serif', attributionLogo: false },
        grid: { vertLines: { color: C.grid }, horzLines: { color: C.grid } },
        rightPriceScale: { borderColor: C.border, minimumWidth: 78, scaleMargins: { top: 0.2, bottom: 0.06 } },
        timeScale: { borderColor: C.border, timeVisible: true, secondsVisible: false, rightOffset: 4 },
        crosshair: { mode: 0, horzLine: { visible: false, labelVisible: false } },
        handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
        handleScale: { axisPressedMouseMove: { time: true, price: false }, mouseWheel: true, pinch: true },
      });
      dHist = dchart.addHistogramSeries({ priceFormat: { type: 'volume' }, lastValueVisible: true, priceLineVisible: false });
      cvdLine = dchart.addLineSeries({ priceScaleId: 'cvd', color: '#a78bfa', lineWidth: 2, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false, priceFormat: { type: 'volume' } });
      dchart.priceScale('cvd').applyOptions({ scaleMargins: { top: 0.2, bottom: 0.06 } });
      dchart.subscribeCrosshairMove(p => { hover = p && p.logical !== undefined && p.point ? Math.round(p.logical) : -1; redraw(); });
      vchart.timeScale().applyOptions({ visible: false });
    }
    // Все графики двигаются вместе (скрытый — не в счёт)
    const panes = [[chart, host], [vchart, opts.volHost], [dchart, opts.deltaHost]].filter(x => x[0]);
    let syncing = false;
    panes.forEach(([a, ha]) => a.timeScale().subscribeVisibleLogicalRangeChange(r => {
      if (syncing || !r || !ha.clientWidth || (a !== chart && deriv() && !gvol.size)) return;   // пустая панель объёма не сдвигает свечи
      syncing = true;
      panes.forEach(([b, hb]) => { if (b !== a && hb.clientWidth) b.timeScale().setVisibleLogicalRange(r); });
      syncing = false;
    }));
    fitPanes = () => {
      if (host.clientWidth || !data.length) return;
      const w = (opts.volHost && opts.volHost.clientWidth) || (opts.deltaHost && opts.deltaHost.clientWidth) || 300;
      const n = Math.max(20, Math.floor((w - 80) / 7));
      const r = { from: data.length - n, to: data.length + 2 };
      panes.forEach(([b, hb]) => { if (b !== chart && hb.clientWidth) b.timeScale().setVisibleLogicalRange(r); });
    };
    vchart.subscribeCrosshairMove(p => {
      hover = p && p.logical !== undefined && p.point ? Math.round(p.logical) : -1;
      redraw();
    });

    canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:3';
    host.appendChild(canvas);
    ctx = canvas.getContext('2d'); if (window.MonvyTheme) MonvyTheme.canvas(ctx);

    chart.timeScale().subscribeVisibleLogicalRangeChange(redraw);
    chart.timeScale().subscribeVisibleLogicalRangeChange(rememberZoom);
    chart.subscribeCrosshairMove(p => {
      hover = p && p.logical !== undefined && p.point ? Math.round(p.logical) : -1;
      redraw();
    });
    new ResizeObserver(redraw).observe(host);
    // Свободное движение как в TradingView: потянули вверх-вниз — выключаем автомасштаб, и график едет за пальцем
    let p0 = null;
    host.addEventListener('pointerdown', e => { p0 = { x: e.clientX, y: e.clientY }; });
    host.addEventListener('pointermove', e => {
      if (!p0 || (e.pointerType === 'mouse' && !e.buttons)) return;
      const dx = Math.abs(e.clientX - p0.x), dy = Math.abs(e.clientY - p0.y);
      if (dy > 10 && dy > dx && chart.priceScale('right').options().autoScale) chart.priceScale('right').applyOptions({ autoScale: false });
    });
    window.addEventListener('pointerup', () => { p0 = null; });
    window.addEventListener('pointercancel', () => { p0 = null; });
    // Оверлеи (зоны, сделка, футпринт) перерисовываем и когда меняется только шкала цены
    let sig = '';
    (function watch() {
      requestAnimationFrame(watch);
      if (!data.length || !onScreen()) return;
      const c = data[data.length - 1].close;
      const s = `${candles.priceToCoordinate(c)}|${candles.priceToCoordinate(c * 1.01)}|${host.clientWidth}|${host.clientHeight}`;
      if (s !== sig) {
        sig = s; redraw();
        const auto = chart.priceScale('right').options().autoScale;
        if (auto !== autoWas) { autoWas = auto; onScale(auto); }
      }
    })();
  }

  // ── Данные ─────────────────────────────────
  // Binance kline: [время, open, high, low, close, объём, …, сделки(8), объём покупок(9), …]
  const toBar = k => ({ t: k[0], time: k[0] / 1000 + TZ, open: +k[1], high: +k[2], low: +k[3], close: +k[4], vol: +k[5], buy: +k[9], n: +k[8] });

  // Only the chart viewport is persisted. Never write back to quotes or trading settings.
  let unsubscribeGold, retries=0, viewportReady=false, saveZoom;
  const zoomKey=()=> 'monvy.ui.ict.zoom.'+sym+'.'+tf;
  function readZoom(){
    try {const n=Number(localStorage.getItem(zoomKey()));if(n>=1&&n<=220)return n;} catch {}
    return 0;
  }
  function rememberZoom(){
    if(!viewportReady||!data.length||!onScreen())return;
    const k=zoomKey(), n=chart.timeScale().options().barSpacing;
    clearTimeout(saveZoom);
    saveZoom=setTimeout(()=>{try {if(n>=1&&n<=220)localStorage.setItem(k,String(n));} catch {}},200);
  }
  function recoverLoad(my) {
    if (my!==token) return;
    if (!onScreen() || document.hidden || navigator.onLine===false) {
      retry=setTimeout(()=>recoverLoad(my),5000);return;
    }
    load(sym,tf);
  }
  // Свечи Deriv: золото идёт из GoldFeed, NAS100 — из своего NasFeed. Binance для них не запрашивается.
  const nas = () => sym === 'NAS100';
  const deriv = () => sym === 'XAUUSD' || nas();
  const feed = () => nas() ? NasFeed : GoldFeed;
  // Оценка объёма золота и расчётная активность NAS100: путь цены по мелким свечам Deriv. Только для панели объёма — сигналы её не используют.
  const GSUB = { '1m': '1m', '5m': '1m', '15m': '1m', '1h': '5m', '4h': '15m', '1d': '1h' };
  let gsub = [], gvol = new Map(), gabs = new Set();
  const vol = i => deriv() ? gvol.get(data[i].t) ?? null : data[i].vol;
  function goldVol() {
    const ms = TF_MS[tf], rows = [];
    for (const x of gsub) {
      const t = Math.floor(x.t / ms) * ms, b = rows[rows.length - 1], v = feed().path(x);
      if (b && b.t === t) { b.h = Math.max(b.h, x.h); b.l = Math.min(b.l, x.l); b.c = x.c; b.v += v; } else rows.push({ t, o: x.o, h: x.h, l: x.l, c: x.c, v });
    }
    if (GSUB[tf] !== tf) rows.shift();                  // первая свеча собрана не целиком
    gvol = new Map(rows.map(b => [b.t, b.v])); gabs = new Set(nas() ? [] : GoldFeed.absorbed(rows).map(m => rows[m.i].t));   // по NAS100 поглощение подтвердить нечем
  }
  async function loadGoldVol(my) {
    try {
      const k = await feed().candles(GSUB[tf], 5000);
      if (my !== token || !deriv()) return;
      gsub = k.map(x => ({ t: x[0], o: +x[1], h: +x[2], l: +x[3], c: +x[4] })); goldVol();
      const view = chart.timeScale().getVisibleLogicalRange(); setVolume();
      if (view && vchart && opt.volHost.clientWidth) vchart.timeScale().setVisibleLogicalRange(view); redraw();
    } catch (e) { /* панель останется пустой до следующей загрузки */ }
  }
  function goldVolTick(ms, p) {
    if (!gsub.length) return;
    const t = Math.floor(ms / TF_MS[GSUB[tf]]) * TF_MS[GSUB[tf]], b = gsub[gsub.length - 1];
    if (t < b.t) return;
    if (t === b.t) { b.h = Math.max(b.h, p); b.l = Math.min(b.l, p); b.c = p; } else gsub.push({ t, o: p, h: p, l: p, c: p });
    goldVol();
  }
  function streamGold(my) {
    let generation = feed().state.generation, seen = 0, prior = null;
    unsubscribeGold = feed().subscribe(q => {
      if (my !== token || !deriv()) return;
      onStatus(q.kind);
      if (generation !== q.generation) {
        const wasLoaded = generation > 0;
        generation = q.generation;
        if (nas()) { backfill(my); return; }
        if (wasLoaded && q.last && q.last*1000 >= data.at(-1).t + TF_MS[tf]) { load(sym, tf); return; }
        if (wasLoaded) loadGoldVol(my);
      }
      if (!q.last || q.last < seen || (q.last === seen && prior === q.value) || !data.length || q.kind !== 'live') return;
      prior = q.value;
      seen = q.last;
      const t = Math.floor(seen*1000 / TF_MS[tf])*TF_MS[tf], p = Number(q.value), old = data.at(-1);
      if (t < old.t) return;
      const bar = t === old.t ? {...old, close:p, high:Math.max(old.high,p), low:Math.min(old.low,p)}
        : toBar([t,p,p,p,p,0,0,0,0,0]);
      goldVolTick(seen*1000, p);
      if (applyBar(bar)) { if (t > old.t) setVolume(); emit(); redraw(); }
    });
  }
  // NAS100 после обрыва: догружаем пропущенные свечи и объединяем по времени, масштаб и место на графике не трогаем
  async function backfill(my) {
    const last = data.at(-1), n = last ? Math.ceil((Date.now() - last.t) / TF_MS[tf]) + 3 : 0;
    if (n > 1000) { load(sym, tf); return; }
    try {
      const got = await NasFeed.candles(tf, Math.max(5, n), true);
      if (my !== token || !data.length) return;
      const old = data, first = old[0].t;
      const next = NasFeed.merge(old.map(b => [b.t, b.open, b.high, b.low, b.close, 0, 0, 0, 0, 0]), got.filter(k => k[0] >= first)).map(toBar);
      loadGoldVol(my);
      if (next.length === old.length && next.every((b, i) => ['t', 'open', 'high', 'low', 'close'].every(k => b[k] === old[i][k]))) return;
      const ts = chart.timeScale(), view = ts.getVisibleLogicalRange(), grew = next.length - old.length;
      data = next; candles.setData(data.map(candle)); setVolume(); setEma(); setVwap();
      if (view && grew) { const d = view.to >= old.length - 1 ? grew : 0; ts.setVisibleLogicalRange({ from: view.from + d, to: view.to + d }); }
      emit(); if (show.ict) analyze(); redraw();
    } catch (e) { /* следующая попытка — при новом подключении или загрузке графика */ }
  }
  async function load(symbol, interval) {
    if (FALLBACK[symbol] && futBad()) { onSource(FALLBACK[symbol]); symbol = FALLBACK[symbol]; }
    if(symbol!==sym || interval!==tf)retries=0;
    sym = symbol; tf = interval; wsFails = 0;
    const my = ++token;
    const ms = FUTURES.has(sym) ? 10000 : 15000;
    stop();
    clearAll();
    onStatus('load');
    try {
      const [kl, day] = deriv() ? [await feed().candles(tf,1000),{}] : await Promise.all([
        getJson(`${rest(sym)}/klines?symbol=${sym}&interval=${tf}&limit=1000`, ms),
        getJson(`${rest(sym)}/ticker/24hr?symbol=${sym}`, ms),
      ]);
      if (my !== token) return;
      if (!Array.isArray(kl) || !kl.length) throw new Error('bad data');
      data = kl.map(toBar);
      retries=0;
      fp.clear(); fpLoaded.clear(); fpPending.clear();
      day24 = +day.openPrice ? +day.openPrice : data[0].open;
      smooth = null; if (smoothRaf) { cancelAnimationFrame(smoothRaf); smoothRaf = 0; } candles.setData(data.map(candle));
      setVolume(); setEma(); setVwap();
      chart.priceScale('right').applyOptions({ autoScale: true });
      setTimeout(fitPanes, 0);
      const fitBars = Math.max(10, Math.floor((host.clientWidth - 80) / 24));   // ~24px на свечу: цифры под свечами видны, футпринт — при приближении
      const spacing=readZoom();
      if (spacing) chart.timeScale().applyOptions({barSpacing:spacing,rightOffset:2});
      else chart.timeScale().setVisibleLogicalRange({ from: data.length - fitBars, to: data.length + 1 });
      viewportReady=true;
      countdown();
      emit();
      onStatus('ready');
      if (show.ict) analyze();
      if (deriv()) { streamGold(my); loadGoldVol(my); } else connect(my);
    } catch (e) {
      if (my !== token) return;
      if (FALLBACK[sym]) { markBad(); onSource(FALLBACK[sym]); return load(FALLBACK[sym], interval); }
      onStatus('error');
      clearTimeout(retry);
      retry=setTimeout(()=>recoverLoad(my),Math.min(60000,3000*2**Math.min(retries++,5)));
    }
  }

  // Новая или обновлённая свеча (из живого потока или из опроса). true — график изменился.
  function applyBar(b) {
    const last = data[data.length - 1];
    const same = last && b.time === last.time;
    if (same) data[data.length - 1] = b;
    else if (!last || b.time > last.time) { smoothFlush(); data.push(b); if (show.ict) analyze(); }
    else return false;
    const i = data.length - 1;
    if (show.ict) lockTick(b.close);
    if (same) smoothTo(b); else { smooth = { t: b.t, c: b.close, h: b.high, l: b.low, b }; candles.update(candle(b)); }
    volume.update(volBar(i));
    volBuy.update(buyBar(i));
    updDelta(i);
    updEma(i);
    updVwap(i);
    const m = maPoint(i);
    if (m) volMa.update(m);
    return true;
  }

  // Подстраховка живого потока: iPhone рвёт WebSocket при сворачивании Safari, а у некоторых провайдеров
  // поток не открывается совсем. Тогда раз в 3 с догружаем последние свечи обычным запросом.
  let lastMsg = 0, lastPoll = 0, polling = false;
  async function poll() {
    if (deriv()) return;
    const last = data[data.length - 1];
    if (polling || !last || !sym || document.hidden) return;
    polling = true;
    const my = token;
    try {
      const count = Math.ceil((Date.now() - last.t) / TF_MS[tf]) + 2;
      if (count > 1000) { await load(sym, tf); return; }
      const limit = Math.max(2, count);
      const kl = await getJson(`${rest(sym)}/klines?symbol=${sym}&interval=${tf}&limit=${limit}`, 8000);
      if (my !== token || !Array.isArray(kl)) return;
      let changed = false;
      const newest = data[data.length - 1];
      kl.map(toBar).forEach(b => {
        if (b.t === newest.t && (b.vol < newest.vol || b.n < newest.n)) return;
        changed = applyBar(b) || changed;
      });
      if (changed) { emit(); redraw(); }
      lastPoll = Date.now();
      if (!ws || ws.readyState !== 1) onStatus('poll');
    } catch (e) { /* попробуем через 3 с */ }
    finally { polling = false; }
  }

  // ── Плавная живая свеча: тело и тени последней свечи доезжают до новой цены за ~0.2 с, а не прыгают ──
  let smooth = null, smoothRaf = 0;
  function smoothTo(b) {
    if (isGold() || nas()) { candles.update(candle(b)); return; }
    if (!smooth || smooth.t !== b.t) smooth = { t: b.t, c: b.close, h: b.high, l: b.low };
    smooth.b = b;
    if (!smoothRaf) smoothRaf = requestAnimationFrame(smoothStep);
  }
  function smoothStep() {
    smoothRaf = 0;
    const s = smooth, b = s && s.b;
    if (!b || data[data.length - 1] !== b) return;
    const k = 0.3, eps = Math.max(1e-9, Math.abs(b.close) * 1e-6);
    s.c += (b.close - s.c) * k; s.h += (b.high - s.h) * k; s.l += (b.low - s.l) * k;
    const done = Math.abs(b.close - s.c) < eps && Math.abs(b.high - s.h) < eps && Math.abs(b.low - s.l) < eps;
    if (done) { s.c = b.close; s.h = b.high; s.l = b.low; }
    candles.update({ ...candle(b), close: s.c, high: Math.max(s.h, s.c, b.open), low: Math.min(s.l, s.c, b.open) });
    if (!done) smoothRaf = requestAnimationFrame(smoothStep);
  }
  // Перед новой свечой докручиваем прошлую до её настоящих значений (обновлять можно только последнюю свечу)
  function smoothFlush() {
    if (smoothRaf) { cancelAnimationFrame(smoothRaf); smoothRaf = 0; }
    const b = data[data.length - 1];
    if (smooth && smooth.b === b && b) candles.update(candle(b));
  }

  // ── Живая цена по каждой сделке (как в TradingView) и таймер до закрытия свечи ──
  let tickRaf = 0;
  function tick(p, at) {
    const b = data[data.length - 1];
    if (!b || !(p > 0) || at < b.t || at >= b.t + TF_MS[tf]) return;   // новую свечу создаст поток свечей
    if (p === b.close) return;
    b.close = p; if (p > b.high) b.high = p; if (p < b.low) b.low = p;
    smoothTo(b);
    if (show.ict) lockTick(p);
    if (!tickRaf) tickRaf = requestAnimationFrame(() => { tickRaf = 0; emit(); redraw(); countdown(); });
  }
  // Плашка цены: цена и под ней время до конца свечи. Лежит поверх метки библиотеки, та по-прежнему раздвигает соседние.
  const LIVE = '#3762f4';
  let cdEl = null;
  function countdown() {
    if (!cdEl) {
      cdEl = document.createElement('div'); cdEl.className = 'px-now';
      cdEl.style.cssText = `position:absolute;z-index:5;pointer-events:none;box-sizing:border-box;padding:2px 0 3px 7px;border-radius:4px;background:${LIVE};color:#fff;font:500 13px/18px Inter,system-ui,sans-serif;white-space:nowrap;font-variant-numeric:tabular-nums`;
      cdEl.innerHTML = '<div></div><div style="font-size:12px;line-height:14px;opacity:.75"></div>';
      host.appendChild(cdEl);
    }
    const b = data[data.length - 1];
    const y = b && candles ? candles.priceToCoordinate(b.close) : null;
    const pane = host.clientHeight - (chart ? chart.timeScale().height() : 0);
    if (!b || y === null || !host.clientWidth || y < 0 || y > pane) { cdEl.hidden = true; return; }
    const live = Date.now() >= b.t && Date.now() < b.t + TF_MS[tf] && !(deriv() && feed().state.kind !== 'live');
    const left = Math.ceil((b.t + TF_MS[tf] - Date.now()) / 1000);
    const h = Math.floor(left / 3600), m = Math.floor(left % 3600 / 60), sec = left % 60, z = n => String(n).padStart(2, '0');
    const [whole, frac] = candles.priceFormatter().format(b.close).split('.');
    cdEl.children[0].textContent = whole.replace(/\B(?=(\d{3})+$)/g, '\u202f') + (frac ? ',' + frac : '');
    cdEl.children[1].textContent = h ? `${h}:${z(m)}:${z(sec)}` : `${z(m)}:${z(sec)}`;
    cdEl.children[1].hidden = !live || y + 26 > pane;
    const w = chart.priceScale('right').width();
    cdEl.style.left = host.clientWidth - w + 'px'; cdEl.style.width = w - 5 + 'px';
    cdEl.style.top = Math.round(y - 11) + 'px';
    cdEl.hidden = false;
  }
  setInterval(() => { if (!document.hidden && data.length && onScreen()) countdown(); }, 1000);

  function pulse() {
    if (document.hidden || !data.length || !onScreen()) return;
    const quiet = Date.now() - lastMsg;
    if (ws && ws.readyState === 1 && quiet > 30000) ws.close();   // «живой» поток молчит — переподключаемся
    if (!ws || ws.readyState !== 1 || quiet > 10000) poll();
  }
  setInterval(pulse, 3000);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !data.length) return;
    poll();                                                         // догоняем то, что пропустили в фоне
    if (!ws || ws.readyState > 1) { clearTimeout(retry); connect(token); }
  });

  function connect(my) {
    if (deriv()) return;
    if (my !== token) return;
    const s = sym.toLowerCase();
    let opened = false;
    const sub = subOf();
    let sock;
    try { sock = new WebSocket(`${wsUrl(sym)}${s}@kline_${tf}/${s}@aggTrade` + (sub ? `/${s}@kline_${sub}` : '')); }
    catch { onStatus('poll');clearTimeout(retry);retry=setTimeout(()=>connect(my),10000);return; }
    ws = sock;
    sock.onopen = () => { opened = true; wsFails = 0; lastMsg = Date.now(); if (my === token) onStatus('live'); };
    const wait = setTimeout(() => { if (!opened) sock.close(); }, 8000);   // молчит — закрываем и пробуем снова
    sock.onmessage = e => {
      if (my !== token || ws!==sock) return;
      let m;
      try {m=JSON.parse(e.data).data;}catch{return;}
      if(!m || (m.s && m.s!==sym) || (m.e!=='aggTrade' && !m.k))return;
      lastMsg = Date.now();
      if (sym==='BTCUSDT'||sym==='ETHUSDT')
        window.MonvyDesk?.tick(sym==='BTCUSDT'?'btc':'eth',+(m.p??m.k?.c),m.T??m.E);
      if (m.e === 'aggTrade') { tick(+m.p, m.T); return; }
      const k = m.k;
      if (k.i !== tf) { addSub(k.t, +k.h, +k.l, +k.v, +k.V); return; }
      // Recover missed intervals from this instrument before appending a later bar.
      const last = data[data.length - 1];
      if (last && k.t > last.t + TF_MS[tf]) { poll(); return; }
      if (applyBar({ t: k.t, time: k.t / 1000 + TZ, open: +k.o, high: +k.h, low: +k.l, close: +k.c, vol: +k.v, buy: +k.V, n: +k.n })) { emit(); redraw(); }
    };
    sock.onclose = () => {
      clearTimeout(wait);
      if (my !== token || sock!==ws) return;
      // Поток не открылся — не уходим на запасной символ: цены догружает опрос раз в 3 с.
      if (!opened) wsFails++;
      if (ws === sock) ws = null;
      onStatus(Date.now() - lastPoll < 10000 ? 'poll' : 'off');
      clearTimeout(retry);
      retry = setTimeout(() => connect(my), Math.min(60000, 3000 * Math.max(1, wsFails)));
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
    if (deriv()) return;
    const need = [];
    for (let i = Math.max(from, to - 40); i <= to; i++) {
      const t = data[i].t;
      if (!fpLoaded.has(t) && !fpPending.has(t)) need.push(t);
    }
    if (!need.length) return;
    need.forEach(t => fpPending.add(t));
    const my = token, sub = subOf();
    if (!sub) return;
    const chunk = 1000 * SUB_MS[sub];
    const start = Math.min(...need), end = Math.max(...need) + TF_MS[tf] - 1;
    try {
      for (let a = start; a <= end; a += chunk) {
        const kl = await getJson(`${rest(sym)}/klines?symbol=${sym}&interval=${sub}&startTime=${a}&endTime=${Math.min(end, a + chunk - 1)}&limit=1000`);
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
    if (opt && opt.onFootprint) opt.onFootprint(on);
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
      let max = 0, poc = null, sum = 0;
      rows.forEach((r, k) => { const t = r.b + r.s; sum += t; if (t > max) { max = t; poc = k; } });
      const avg = rows.size ? sum / rows.size : 0;
      // Дисбаланс по диагонали, как в футпринте ATAS/Sierra: покупки на цене ≥ 3× продаж ступенью ниже, продажи ≥ 3× покупок ступенью выше
      const IMB = 3, half = cw / 2, ks = [...rows.keys()].sort((m, n) => m - n), imb = new Map();
      ks.forEach(k => {
        const r = rows.get(k), lo = rows.get(k - 1), up = rows.get(k + 1), mn = avg * 0.5;
        imb.set(k, { buy: !!lo && r.b >= mn && r.b >= IMB * Math.max(lo.s, 1e-9), sell: !!up && r.s >= mn && r.s >= IMB * Math.max(up.b, 1e-9) });
      });
      ks.forEach(k => {
        const r = rows.get(k), im = imb.get(k);
        const yTop = y((k + 1) * step), yBot = y(k * step);
        if (yTop === null || yBot === null) return;
        const hh = yBot - yTop, tot = r.b + r.s, w = max ? tot / max : 0;
        ctx.fillStyle = `rgba(${C.sell},${im.sell ? 0.8 : 0.07 + 0.2 * w})`; ctx.fillRect(x0, yTop + 0.5, half, hh - 1);
        ctx.fillStyle = `rgba(${im.buy ? '34,184,230' : C.buy},${im.buy ? 0.8 : 0.07 + 0.2 * w})`; ctx.fillRect(x0 + half, yTop + 0.5, half, hh - 1);
        // кольцо на крупном объёме (≥ 3.5× среднего по строкам свечи)
        [[r.s, x0 + half / 2, C.sell], [r.b, x0 + half * 1.5, '34,184,230']].forEach(([v, cx, col]) => {
          if (avg && v >= avg * 3.5 && hh >= 8) {
            const rad = Math.min(half * 0.9, hh * (0.6 + Math.min(1, v / (avg * 12))));
            ctx.fillStyle = `rgba(${col},.22)`; ctx.beginPath(); ctx.arc(cx, yTop + hh / 2, rad, 0, 6.2832); ctx.fill();
            ctx.strokeStyle = `rgba(${col},.9)`; ctx.lineWidth = 1; ctx.stroke();
          }
        });
        const ts_ = short(r.s), tb_ = short(r.b);
        if (hh >= 10 && ctx.measureText(ts_).width < half - 4 && ctx.measureText(tb_).width < half - 4) {   // цифры — только если помещаются
          ctx.fillStyle = im.sell ? '#fff' : '#ffc2cc'; ctx.textAlign = 'right';
          ctx.fillText(ts_, x0 + half - 3, yTop + hh / 2);       // продавцы — слева
          ctx.fillStyle = im.buy ? '#fff' : '#b6f5df'; ctx.textAlign = 'left';
          ctx.fillText(tb_, x0 + half + 3, yTop + hh / 2);       // покупатели — справа
        }
        if (k === poc) { ctx.strokeStyle = '#facc15'; ctx.lineWidth = 1.5; ctx.strokeRect(x0 + 0.5, yTop + 0.5, cw - 1, Math.max(2, hh - 1)); }
      });
      // рамки на стеках: ≥ 3 дисбаланса одной стороны подряд
      [['sell', 0], ['buy', half]].forEach(([side, dx]) => {
        let run = [];
        const flush = () => {
          if (run.length >= 3) {
            const yt = y((run[run.length - 1] + 1) * step), yb = y(run[0] * step);
            if (yt !== null && yb !== null) { ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 1.2; ctx.strokeRect(x0 + dx + 0.5, yt, half - 1, yb - yt); }
          }
          run = [];
        };
        ks.forEach(k => { if (imb.get(k)[side] && (!run.length || run[run.length - 1] === k - 1)) run.push(k); else { flush(); if (imb.get(k)[side]) run.push(k); } });
        flush();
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
    unsubscribeGold?.(); unsubscribeGold = null; clearTimeout(vpTimer);
    viewportReady=false;
    if(cdEl)cdEl.hidden=true;
    clearTimeout(retry);
    if (ws) { ws.onclose = null; ws.close(); ws = null; }
  }

  function emit() {
    const last = data[data.length - 1];
    if (last) onTick({ symbol: sym, price: last.close, change: day24 ? (last.close - day24) / day24 * 100 : 0 });
  }

  // ── Объём под свечами ──────────────────────
  const candle = b => ({ time: b.time, open: b.open, high: b.high, low: b.low, close: b.close });
  function ma(i) {
    if (i < MA_LEN - 1) return null;
    let s = 0;
    for (let j = i - MA_LEN + 1; j <= i; j++) { const v = vol(j); if (v === null) return null; s += v; }
    return s / MA_LEN;
  }
  const volA = i => { const m = ma(i), rel = m ? vol(i) / m : 1; return rel >= 2 ? 1 : rel <= 0.5 ? 0.45 : 0.72; };   // всплеск — ярко
  // split — покупки вверх (зелёные), продажи вниз (красные); delta — покупки минус продажи; total — весь объём
  function volBar(i) {
    const b = data[i], a = volA(i);
    if (deriv()) return vol(i) === null ? { time: b.time } : { time: b.time, value: vol(i), color: gabs.has(b.t) ? '#8b6cff' : `rgba(${b.close >= b.open ? C.buy : C.sell},${a})` };
    if (vmode === 'split') return { time: b.time, value: -(b.vol - b.buy), color: `rgba(${C.sell},${a})` };
    if (vmode === 'delta') { const d = 2 * b.buy - b.vol; return { time: b.time, value: d, color: `rgba(${d >= 0 ? C.buy : C.sell},${a})` }; }
    return { time: b.time, value: b.vol, color: `rgba(${b.close >= b.open ? C.buy : C.sell},${a})` };
  }
  function buyBar(i) {
    const b = data[i];
    return vmode === 'split' && !deriv() ? { time: b.time, value: b.buy, color: `rgba(${C.buy},${volA(i)})` } : { time: b.time };
  }
  function maPoint(i) {
    const m = ma(i);
    return (vmode === 'total' || deriv()) && m !== null ? { time: data[i].time, value: m } : null;
  }
  // EMA 50 (фиолетовая) и EMA 200 (белая)
  let e1 = [], e2 = [];
  function emaAt(arr, i, n) {
    const k = 2 / (n + 1), c = data[i].close;
    arr[i] = i === 0 ? c : c * k + arr[i - 1] * (1 - k);
    return arr[i];
  }
  // ── Дневной VWAP и дневной профиль ─────────
  // Сутки по UTC (00:00) — как дневные свечи Exness MT5 (время сервера GMT+0) и Binance.
  const DAY = 864e5;
  const dayOf = t => Math.floor(t / DAY) * DAY;
  const VWAP_TF = new Set(['1m', '5m', '15m', '1h']);    // на 4h и 1d дневной VWAP не имеет смысла
  function vwapAt(i) {
    const b = data[i], d = dayOf(b.t);
    let sv = 0, spv = 0, spv2 = 0;
    for (let k = i; k >= 0 && dayOf(data[k].t) === d; k--) {
      const x = data[k], tp = (x.high + x.low + x.close) / 3;
      sv += x.vol; spv += tp * x.vol; spv2 += tp * tp * x.vol;
    }
    if (!sv) return null;
    const v = spv / sv, sd = Math.sqrt(Math.max(0, spv2 / sv - v * v));
    return [v, v + sd, v - sd, v + 2 * sd, v - 2 * sd];
  }
  function setVwap() {
    vwap = [];
    if (!VWAP_TF.has(tf)) return;
    let d = -1, sv = 0, spv = 0, spv2 = 0;
    data.forEach((b, i) => {
      const day = dayOf(b.t);
      if (day !== d) { d = day; sv = spv = spv2 = 0; }
      const tp = (b.high + b.low + b.close) / 3;
      sv += b.vol; spv += tp * b.vol; spv2 += tp * tp * b.vol;
      if (!sv) { vwap[i] = null; return; }
      const v = spv / sv, sd = Math.sqrt(Math.max(0, spv2 / sv - v * v));
      vwap[i] = [v, v + sd, v - sd, v + 2 * sd, v - 2 * sd];
    });
  }
  function updVwap(i) { if (VWAP_TF.has(tf)) vwap[i] = vwapAt(i); }
  // Зона стоимости набора свечей: POC и 70% объёма (VAH/VAL)
  function vaOf(bars) {
    if (!bars.length) return null;
    let top = -Infinity, bot = Infinity;
    bars.forEach(b => { top = Math.max(top, b.high); bot = Math.min(bot, b.low); });
    if (!(top > bot)) return null;
    const rows = 120, step = (top - bot) / rows, tot = new Float64Array(rows);
    bars.forEach(b => {
      const range = b.high - b.low;
      const k0 = Math.min(rows - 1, Math.floor((b.low - bot) / step)), k1 = Math.min(rows - 1, Math.floor((b.high - bot) / step));
      if (!range) { tot[k0] += b.vol; return; }
      for (let k = k0; k <= k1; k++) {
        const part = (Math.min(b.high, bot + step * (k + 1)) - Math.max(b.low, bot + step * k)) / range;
        if (part > 0) tot[k] += b.vol * part;
      }
    });
    let max = 0, poc = 0, all = 0;
    tot.forEach((v, k) => { all += v; if (v > max) { max = v; poc = k; } });
    if (!max) return null;
    let lo = poc, hi = poc, acc = max;
    while (acc < all * 0.7 && (lo > 0 || hi < rows - 1)) {
      const up = hi < rows - 1 ? tot[hi + 1] : -1, dn = lo > 0 ? tot[lo - 1] : -1;
      if (up >= dn) acc += tot[++hi]; else acc += tot[--lo];
    }
    return { poc: bot + step * (poc + 0.5), vah: bot + step * (hi + 1), val: bot + step * lo, tot, max, bot, step, rows, lo, hi, pk: poc };
  }
  // Свечи 5m за вчера и сегодня — для точного дневного профиля (обновляем раз в 30 с)
  async function ensureDay() {
    if (dayBusy || !sym) return;
    if (daySrc && daySrc.sym === sym && Date.now() - daySrc.at < 30e3) return;
    if (Date.now() - dayTry < 30e3 && !(daySrc && daySrc.sym !== sym)) return;
    dayBusy = true; dayTry = Date.now();
    const my = token, s = sym;
    try {
      const st = dayOf(Date.now()) - DAY;
      const kl = await getJson(`${rest(s)}/klines?symbol=${s}&interval=5m&startTime=${st}&limit=1000`, 10000);
      if (my !== token || !Array.isArray(kl)) return;
      daySrc = { sym: s, at: Date.now(), bars: kl.map(toBar) };
      redraw();
    } catch (e) { /* попробуем через 30 с */ }
    finally { dayBusy = false; }
  }
  function drawDay(right, from, to) {
    if (deriv()) return;
    if (!show.day || !data.length) return;
    ensureDay();
    const last = data[data.length - 1], today = dayOf(last.t);
    let tb = [], yb = [];
    if (daySrc && daySrc.sym === sym && daySrc.bars.length) {
      const src = daySrc.bars, end = src[src.length - 1].t + 3e5;
      yb = src.filter(b => b.t >= today - DAY && b.t < today);
      tb = src.filter(b => b.t >= today);
      if (TF_MS[tf] <= 3e5) data.forEach(b => { if (b.t >= end) tb.push(b); });   // свежие свечи после загрузки
    } else {
      data.forEach(b => { if (b.t >= today) tb.push(b); else if (b.t >= today - DAY) yb.push(b); });
    }
    const prev = vaOf(yb), cur = vaOf(tb);
    const ts = chart.timeScale(), h = host.clientHeight, Y = p => candles.priceToCoordinate(p);
    const xOf = t => { const i = data.findIndex(b => b.t >= t); if (i < 0) return null; const x = ts.logicalToCoordinate(i); return x === null ? null : Math.max(0, x); };
    const dec = last.close >= 100 ? 2 : 4;
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, right, plotH()); ctx.clip();
    ctx.font = '600 10px Inter, sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    const line = (p, x0, color, dash, name) => {
      const y = Y(p);
      if (y === null || y < 0 || y > h || x0 >= right) return;
      ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.setLineDash(dash);
      ctx.beginPath(); ctx.moveTo(x0, Math.round(y) + .5); ctx.lineTo(right, Math.round(y) + .5); ctx.stroke();
      ctx.setLineDash([]);
      const txt = `${name} ${p.toFixed(dec)}`, tw = ctx.measureText(txt).width + 8;
      ctx.fillStyle = 'rgba(19,23,34,.85)'; ctx.fillRect(x0 + 2, y - 7, tw, 14);
      ctx.fillStyle = color; ctx.fillText(txt, x0 + 6, y);
    };
    // DVWAP и полосы ±1σ / ±2σ: каждый день — своя линия, без перемычек между днями
    if (vwap.length) {
      const X = i => ts.logicalToCoordinate(i);
      [[0, 2, [], .95], [1, 1, [5, 4], .5], [2, 1, [5, 4], .5], [3, 1, [1, 3], .35], [4, 1, [1, 3], .35]].forEach(([k, w, dash, a]) => {
        ctx.strokeStyle = `rgba(79,195,247,${a})`; ctx.lineWidth = w; ctx.setLineDash(dash);
        ctx.beginPath();
        let pen = false;
        for (let i = Math.max(0, from - 1); i <= Math.min(data.length - 1, to + 1); i++) {
          const r = vwap[i], x = X(i), y = r && Y(r[k]);
          const fresh = i > 0 && dayOf(data[i].t) !== dayOf(data[i - 1].t);
          if (!r || x === null || y === null || fresh) { pen = false; if (!r || x === null || y === null) continue; }
          if (pen) ctx.lineTo(x, y); else { ctx.moveTo(x, y); pen = true; }
        }
        ctx.stroke();
      });
      ctx.setLineDash([]);
      const lv = vwap[data.length - 1];
      if (lv) {   // подпись последнего значения
        const y = Y(lv[0]);
        if (y !== null && y > 0 && y < h) {
          const txt = `DVWAP ${lv[0].toFixed(dec)}`, tw = ctx.measureText(txt).width + 8;
          ctx.fillStyle = 'rgba(19,23,34,.85)'; ctx.fillRect(right - tw - 2, y - 7, tw, 14);
          ctx.textAlign = 'right'; ctx.fillStyle = '#4fc3f7'; ctx.fillText(txt, right - 6, y); ctx.textAlign = 'left';
        }
      }
    }
    // Вчерашний день: уровни тянутся вправо — цели и «магниты» (правило 6 урока)
    if (prev) {
      const x0 = xOf(today - DAY) ?? 0;
      line(prev.vah, x0, 'rgba(178,181,190,.55)', [2, 4], 'pVAH');
      line(prev.poc, x0, 'rgba(178,181,190,.75)', [6, 3], 'pPOC');
      line(prev.val, x0, 'rgba(178,181,190,.55)', [2, 4], 'pVAL');
    }
    // Сегодня: профиль дня растёт от начала дня, DVAH / DPOC / DVAL двигаются вместе с ценой
    if (cur) {
      const x0 = xOf(today);
      if (x0 !== null && x0 < right) {
        const width = Math.min((right - x0) * 0.6, 150);
        for (let k = 0; k < cur.rows; k++) {
          if (!cur.tot[k]) continue;
          const yTop = Y(cur.bot + cur.step * (k + 1)), yBot = Y(cur.bot + cur.step * k);
          if (yTop === null || yBot === null || yBot < 0 || yTop > h) continue;
          const len = cur.tot[k] / cur.max * width;
          ctx.fillStyle = k === cur.pk ? 'rgba(79,195,247,.6)' : k >= cur.lo && k <= cur.hi ? 'rgba(178,181,190,.24)' : 'rgba(178,181,190,.1)';
          ctx.fillRect(x0, yTop, len, Math.max(1, yBot - yTop - 1));
        }
        line(cur.vah, x0, 'rgba(79,195,247,.9)', [5, 4], 'DVAH');
        line(cur.poc, x0, '#4fc3f7', [], 'DPOC');
        line(cur.val, x0, 'rgba(79,195,247,.9)', [5, 4], 'DVAL');
      }
    }
    ctx.restore();
  }

  function setEma() {
    e1 = []; e2 = [];
    const a = [], b = [];
    data.forEach((d, i) => { const x = emaAt(e1, i, 50), y = emaAt(e2, i, 200); if (i >= 49) a.push({ time: d.time, value: x }); if (i >= 199) b.push({ time: d.time, value: y }); });
    ema1.setData(a); ema2.setData(b);
  }
  function updEma(i) {
    if (i < 1) return;
    const x = emaAt(e1, i, 50), y = emaAt(e2, i, 200);
    if (i >= 49) ema1.update({ time: data[i].time, value: x });
    if (i >= 199) ema2.update({ time: data[i].time, value: y });
  }
  let cvd = [];
  const dBar = i => { const b = data[i], d = 2 * b.buy - b.vol; return { time: b.time, value: d, color: `rgba(${d >= 0 ? C.buy : C.sell},.85)` }; };
  function setDelta() {
    if (!dHist || !data.length) return;
    cvd = []; let c = 0;
    data.forEach((b, i) => { c += 2 * b.buy - b.vol; cvd[i] = c; });
    dHist.setData(data.map((_, i) => dBar(i)));
    cvdLine.setData(data.map((b, i) => ({ time: b.time, value: cvd[i] })));
    markDiv();
  }
  // Дивергенции CVD: подтверждённый свинг (фрактал 3 свечи), прошлый свинг не дальше 60 свечей.
  // «Поглощение» — CVD новый экстремум, цена нет (по нему торгует бот на 1h); «истощение» — цена новый экстремум, CVD нет.
  let markLen = 0;
  // Чистая функция (d — свечи, cv — накопленная дельта): подтверждённые метки + предварительные.
  // Предварительная метка: после вершины прошла 1 закрытая свеча, расхождение CVD уже видно, но фрактал ещё не подтверждён.
  // Бот на 1h входит по подтверждению (3 свечи), метка появляется на 2 свечи раньше. Может исчезнуть, если цена обновит экстремум.
  function divMarks(d, cv) {
    const F = 3, out = []; let lastH = null, lastL = null;
    const mk = (p, up, abs, pre) => ({ time: d[p].time, position: up ? 'aboveBar' : 'belowBar', shape: up ? 'arrowDown' : 'arrowUp',
      color: pre ? (abs ? (up ? 'rgba(239,68,68,.45)' : 'rgba(34,197,94,.45)') : 'rgba(245,158,11,.4)') : (abs ? (up ? '#ef4444' : '#22c55e') : '#f59e0b'),
      text: (pre ? 'возм. ' : '') + (abs ? 'CVD погл.' : 'CVD истощ.') });
    const cmp = (cur, prev, up) => ({
      abs: up ? (cur.c > prev.c && cur.v < prev.v) : (cur.c < prev.c && cur.v > prev.v),
      exh: up ? (cur.v > prev.v && cur.c < prev.c) : (cur.v < prev.v && cur.c > prev.c) });
    for (let p = F; p < d.length - F; p++) {
      for (const up of [true, false]) {
        const v = up ? d[p].high : d[p].low;
        let ok = true;
        for (let j = 1; j <= F && ok; j++) if (up ? (d[p - j].high >= v || d[p + j].high >= v) : (d[p - j].low <= v || d[p + j].low <= v)) ok = false;
        if (!ok) continue;
        const cur = { p, v, c: cv[p] }, prev = up ? lastH : lastL;
        if (up) lastH = cur; else lastL = cur;
        if (!prev || p - prev.p > 60) continue;
        const r = cmp(cur, prev, up);
        if (r.abs || r.exh) out.push(mk(p, up, r.abs, false));
      }
    }
    // предварительные: вершина p, после неё ≥ 1 закрытая свеча (p ≤ n−3), фрактал ещё не подтверждён (p ≥ n−F)
    for (let p = Math.max(F, d.length - F); p <= d.length - 3; p++) {
      for (const up of [true, false]) {
        const v = up ? d[p].high : d[p].low;
        let ok = true;
        for (let j = 1; j <= F && ok; j++) if (up ? d[p - j].high >= v : d[p - j].low <= v) ok = false;
        for (let j = p + 1; j < d.length && ok; j++) if (up ? d[j].high >= v : d[j].low <= v) ok = false;
        const prev = up ? lastH : lastL;
        if (!ok || !prev || p <= prev.p || p - prev.p > 60) continue;
        const r = cmp({ p, v, c: cv[p] }, prev, up);
        if (r.abs || r.exh) out.push(mk(p, up, r.abs, true));
      }
    }
    return out.sort((x, y) => x.time - y.time);
  }
  function markDiv() {
    markLen = data.length;
    if (!candles || !candles.setMarkers) return;
    const snap = ms => {            // ближайшая свеча не позже момента сделки
      const t = ms / 1000 + TZ; let lo = 0, hi = data.length - 1, r = -1;   // data.time — в поясе зрителя
      while (lo <= hi) { const m = (lo + hi) >> 1; if (data[m].time <= t) { r = m; lo = m + 1; } else hi = m - 1; }
      return r < 0 || t - data[r].time > 86400 ? null : data[r].time;
    };
    const tm = [];
    if (isGold()) trMarks.forEach(x => {   // сделки золотого бота — только на графике золота
      const a = x.fill && snap(x.fill), z = x.closed && snap(x.closed);
      if (a) tm.push({ time: a, position: 'inBar', shape: 'circle', color: '#22c55e', text: 'Вход', size: 2 });
      // выход: красный только при стопе; тейк и «50/50» (безубыток) — зелёные
      if (z) tm.push({ time: z, position: 'inBar', shape: 'circle', color: x.res === 'sl' ? '#ef4444' : '#22c55e', text: x.res === 'sl' ? 'SL' : x.res === 'tp' ? 'TP' : 'BE', size: 2 });
    });
    candles.setMarkers(bare ? [] : divMarks(data, cvd).slice(-80).concat(tm).sort((p, q) => p.time - q.time));
  }
  let trMarks = [];
  function setTrades(l) { trMarks = l || []; markDiv(); }
  function updDelta(i) {
    if (!dHist) return;
    cvd[i] = (i ? cvd[i - 1] : 0) + 2 * data[i].buy - data[i].vol;
    dHist.update(dBar(i)); cvdLine.update({ time: data[i].time, value: cvd[i] });
    if (markLen !== data.length) markDiv();
  }
  function setVolume() {
    if (!data.length) return;
    setDelta();
    if (pos) syncPos();
    if (team) drawTeamLines();
    volume.setData(data.map((_, i) => volBar(i)));
    volBuy.setData(data.map((_, i) => buyBar(i)));
    volMa.setData(data.map((_, i) => maPoint(i)).filter(Boolean));
  }

  // ── Перерисовка оверлеев ───────────────────
  function redraw() {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0; countdown();
      if (!data.length) return;
      paneLegend();
      if (!host.clientWidth) { emitLast(); return; }   // главный график скрыт (сверху TradingView)
      const r = chart.timeScale().getVisibleLogicalRange();
      if (!r) return;
      const from = Math.max(0, Math.floor(r.from)), to = Math.min(data.length - 1, Math.ceil(r.to));
      // Футпринт на этом графике выключен (20.12, пользователь: он есть на странице Volume) — ни в ICT, ни в Monvy агенте
      const on = FP_ON && !bare && !!subOf() && chart.timeScale().options().barSpacing >= FP_SPACING;
      setFpMode(on);
      fit(canvas, ctx, host.clientWidth, host.clientHeight);
      if (on) { drawFootprint(from, to, host.clientWidth - chart.priceScale('right').width()); ensureFootprint(from, to); }
      if (!on) drawDay(host.clientWidth - chart.priceScale('right').width(), from, to);
      if (!on) drawProfile(from, to, host.clientWidth - chart.priceScale('right').width());   // при футпринте профиль не нужен — цифры и так по ценам
      drawAnalysis(host.clientWidth - chart.priceScale('right').width());
      drawTeam(host.clientWidth - chart.priceScale('right').width());
      drawPosBox(host.clientWidth - chart.priceScale('right').width());
      drawStrip(from, to);
      drawLegend();
      stats(from, to);
    });
  }

  // Высота поля цен без шкалы времени: зоны не должны залезать на часы
  const plotH = () => host.clientHeight - chart.timeScale().height();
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
    onStats({ vol: num(v), delta: signed(2 * b - v), deltaUp: 2 * b >= v, trades: count(n), buyPct: v ? Math.round(b / v * 100) : 0 });
  }

  // ── Подпись свечи под курсором (или последней) ─
  function drawLegend() {
    const i = hover >= 0 && hover < data.length ? hover : data.length - 1;
    const b = data[i];
    const dec = b.close >= 100 ? 2 : 4;
    legend.innerHTML =
      `<span class="lgt">${isGold() ? sym : (opt.name ? opt.name() : sym)} · ${TFN[tf] || tf} · ${deriv() ? "Deriv" : "Binance"} <i class="lgdot"></i>${!deriv() && /^(XAU|PAXG)/.test(sym || '') && (() => { const d = new Date(), w = d.getUTCDay(), h = d.getUTCHours(); return (w === 5 && h >= 22) || w === 6 || (w === 0 && h < 23); })() ? ' · рынок золота закрыт' : ''}</span><span>O <b>${b.open.toFixed(dec)}</b> H <b>${b.high.toFixed(dec)}</b> L <b>${b.low.toFixed(dec)}</b> C <b>${b.close.toFixed(dec)}</b></span>`;
  }
  function emitLast() { /* место для сводки, когда главный график скрыт */ }
  function paneLegend() {
    if (!data.length) return;
    const i = hover >= 0 && hover < data.length ? hover : data.length - 1;
    const b = data[i];
    if (dlegend) {
      const d = 2 * b.buy - b.vol, ex = v => v.toLocaleString('ru-RU', { maximumFractionDigits: Math.abs(v) >= 100 ? 0 : 2 });
      dlegend.innerHTML = `Дельта <b class="${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '+' : ''}${ex(d)}</b> <span style="color:#a78bfa">CVD ${ex(cvd[i] || 0)}</span>`;
    }
    if (vlegend && deriv()) {
      const k = hover >= 0 && hover < data.length ? i : Math.max(0, i - 1), v = vol(k), m = ma(k);   // без наведения — последняя закрытая свеча
      vlegend.innerHTML = v === null ? '' : gabs.has(data[k].t) ? '<b style="color:#8b6cff">Поглощение</b>' : m ? `<b>${(v / m).toFixed(1)}×</b> <span>к среднему</span>` : '';
    } else if (vlegend) {
      const sell = b.vol - b.buy, d = b.buy - sell, m = ma(i);
      const ex = v => v.toLocaleString('ru-RU', { maximumFractionDigits: Math.abs(v) >= 100 ? 0 : 2 });
      vlegend.innerHTML = vmode === 'delta' ? `Δ <b class="${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '+' : ''}${ex(d)}</b> <span class="up">Пок ${ex(b.buy)}</span> <span class="down">Прод ${ex(sell)}</span>` : `V <b>${ex(b.vol)}</b> <span class="up">Пок ${ex(b.buy)}</span> <span class="down">Прод ${ex(sell)}</span> ` +
        `Δ <b class="${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '+' : ''}${ex(d)}</b>${m !== null ? ` MA20 <b>${ex(m)}</b>` : ''}`;
    }
  }

  // ── Профиль объёма видимой части с цифрами ──
  // Покупки/продажи — реальные данные Binance (taker buy volume), распределённые по ценам свечи.
  // ── Профиль объёма видимой части (как Volume Profile Visible Range в TradingView) ──
  // Точность: объём берём с мелких свечей (1m/5m/…) — так видно, на какой цене реально торговали,
  // а не размазываем всю свечу 15m по её диапазону. Пока мелкие свечи грузятся — считаем по текущим.
  const LTFS = ['1m', '5m', '15m', '1h', '4h'];
  let vpSrc = null, vpWant = '', vpTimer = 0;
  function vpLtf(from, to) {
    const span = data[to].t - data[from].t + TF_MS[tf];
    return LTFS.find(l => TF_MS[l] < TF_MS[tf] && span / TF_MS[l] <= 1000) || null;
  }
  function ensureVp(from, to) {
    const l = vpLtf(from, to);
    if (!l) { vpSrc = null; return; }
    const t0 = data[from].t, t1 = data[to].t + TF_MS[tf] - 1;
    const key = `${sym}|${l}|${t0}|${t1}`;
    const fresh = vpSrc && vpSrc.key === key && Date.now() - vpSrc.at < 60e3;
    if (fresh || vpWant === key) return;
    clearTimeout(vpTimer);
    vpTimer = setTimeout(async () => {          // ждём, пока перестанут двигать график
      vpWant = key;
      const my = token;
      try {
        const kl = await getJson(`${rest(sym)}/klines?symbol=${sym}&interval=${l}&startTime=${t0}&endTime=${t1}&limit=1000`, 10000);
        if (my !== token || !Array.isArray(kl)) return;
        vpSrc = { key, l, t0, at: Date.now(), bars: kl.map(toBar) };
        redraw();
      } catch (e) { /* остаёмся на текущих свечах */ }
      finally { if (vpWant === key) vpWant = ''; }
    }, 300);
  }
  function drawProfile(from, to, right) {
    if (deriv()) return;
    const h = host.clientHeight;
    if (!show.vp || to <= from) return;
    ensureVp(from, to);
    let top = -Infinity, bot = Infinity;
    for (let i = from; i <= to; i++) { top = Math.max(top, data[i].high); bot = Math.min(bot, data[i].low); }
    if (!(top > bot)) return;

    // Строки ~5 px: тонкие полоски, как на профиле TradingView
    const rows = Math.max(30, Math.min(140, Math.round(h / 5)));
    const step = (top - bot) / rows;
    const buy = new Float64Array(rows), sell = new Float64Array(rows);
    // Объём свечи делим по строкам пропорционально тому, какую часть её диапазона занимает строка
    const add = b => {
      const lo = Math.max(bot, b.low), hi = Math.min(top, b.high);
      if (hi < lo) return;
      const range = b.high - b.low;
      if (!range) { const k = Math.min(rows - 1, Math.floor((lo - bot) / step)); buy[k] += b.buy; sell[k] += b.vol - b.buy; return; }
      const k0 = Math.min(rows - 1, Math.floor((lo - bot) / step)), k1 = Math.min(rows - 1, Math.floor((hi - bot) / step));
      for (let k = k0; k <= k1; k++) {
        const part = (Math.min(hi, bot + step * (k + 1)) - Math.max(lo, bot + step * k)) / range;
        if (part > 0) { buy[k] += b.buy * part; sell[k] += (b.vol - b.buy) * part; }
      }
    };
    const t0 = data[from].t, tEnd = data[to].t + TF_MS[tf];
    let done = t0;                                  // до этого времени объём уже взят с мелких свечей
    const src = vpSrc && vpSrc.key.startsWith(`${sym}|${vpSrc.l}|${t0}|`) ? vpSrc : null;
    if (src) src.bars.forEach(b => { if (b.t >= t0 && b.t < tEnd) { add(b); done = Math.max(done, b.t + TF_MS[src.l]); } });
    for (let i = from; i <= to; i++) {
      const b = data[i];
      if (b.t >= done) add(b);                      // свежие свечи (живой поток) — пока целиком
      else if (b.t + TF_MS[tf] > done && i === data.length - 1) {
        // текущая свеча: мелкие свечи взяли её начало, остаток объёма добавляем по её диапазону
        let got = 0, gotB = 0;
        src.bars.forEach(x => { if (x.t >= b.t) { got += x.vol; gotB += x.buy; } });
        if (b.vol > got) add({ low: b.low, high: b.high, vol: b.vol - got, buy: Math.max(0, b.buy - gotB) });
      }
    }
    const tot = Array.from(buy, (v, k) => v + sell[k]);
    let max = 0, poc = 0, all = 0;
    tot.forEach((v, k) => { all += v; if (v > max) { max = v; poc = k; } });
    if (!max) return;
    // Зона стоимости (Value Area) — 70% объёма вокруг POC
    let lo = poc, hi = poc, acc = max;
    while (acc < all * 0.7 && (lo > 0 || hi < rows - 1)) {
      const up = hi < rows - 1 ? tot[hi + 1] : -1, dn = lo > 0 ? tot[lo - 1] : -1;
      if (up >= dn) acc += tot[++hi]; else acc += tot[--lo];
    }

    const width = Math.min(right * (right < 500 ? 0.4 : 0.3), 240);
    const y = p => candles.priceToCoordinate(p);
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, right, plotH()); ctx.clip();
    for (let k = 0; k < rows; k++) {
      if (!tot[k]) continue;
      const yTop = y(bot + step * (k + 1)), yBot = y(bot + step * k);
      if (yTop === null || yBot === null || yBot < 0 || yTop > h) continue;
      const hh = Math.max(1, yBot - yTop - 1);
      const len = tot[k] / max * width, lb = buy[k] / max * width;
      const inVa = k >= lo && k <= hi;
      const x0 = right - len;
      if (k === poc) { ctx.fillStyle = 'rgba(255,179,0,.85)'; ctx.fillRect(x0, yTop, len, hh); continue; }
      ctx.fillStyle = `rgba(${C.buy},${inVa ? 0.55 : 0.22})`;
      ctx.fillRect(x0, yTop, lb, hh);
      ctx.fillStyle = `rgba(${C.sell},${inVa ? 0.55 : 0.22})`;
      ctx.fillRect(x0 + lb, yTop, len - lb, hh);
    }
    const dec = top >= 100 ? 2 : 4;
    ctx.font = '600 10px Inter, sans-serif';
    ctx.textBaseline = 'middle';
    const line = (price, color, dash, label, full) => {
      const yy = y(price);
      if (yy === null || yy < 0 || yy > h) return;
      ctx.strokeStyle = color; ctx.lineWidth = full ? 1.5 : 1; ctx.setLineDash(dash);
      ctx.beginPath(); ctx.moveTo(full ? 0 : right - width, Math.round(yy) + 0.5); ctx.lineTo(right, Math.round(yy) + 0.5); ctx.stroke();
      ctx.setLineDash([]);
      const txt = `${label} ${price.toFixed(dec)}`;
      ctx.textAlign = 'right';
      const tw = ctx.measureText(txt).width + 8;
      ctx.fillStyle = 'rgba(19,23,34,.85)'; ctx.fillRect(right - width - tw - 2, yy - 7, tw, 14);
      ctx.fillStyle = color; ctx.fillText(txt, right - width - 6, yy);
    };
    line(bot + step * (poc + 0.5), '#ffb300', [], 'POC', true);
    line(bot + step * (hi + 1), 'rgba(178,181,190,.8)', [4, 4], 'VAH');
    line(bot + step * lo, 'rgba(178,181,190,.8)', [4, 4], 'VAL');
    ctx.restore();
  }

  // ── Дельта-панель под графиком (как Deep Delta) ─
  // Для каждой свечи: объём, дельта (покупки − продажи), число сделок.
  const ROWS = [['Объём', 'vol'], ['Дельта', 'delta'], ['Сделки', 'n']];
  function drawStrip(from, to) {
    const w = strip.clientWidth, h = strip.clientHeight;
    if (!w || !h) return;                       // полоса скрыта (полный экран в альбомной ориентации)
    fit(strip, sctx, w, h);
    strip.style.width = strip.style.height = '';   // размер полосы задаёт CSS, иначе она «застревает» в старой высоте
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
        { v: b.n, a: mn ? b.n / mn : 0, rgb: [160, 160, 170], t: count(b.n) },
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
  // Полный экран: панели объёма скрыты — время показываем под свечами.
  // Время рисуем под самой нижней видимой панелью.
  let isFull = false, pv = { vol: true, delta: true };
  function axes() {
    const v = pv.vol && show.vol, d = pv.delta && !!dchart;
    chart.timeScale().applyOptions({ visible: isFull || (!v && !d) });
    if (vchart) vchart.timeScale().applyOptions({ visible: v && !d });
    if (dchart) dchart.timeScale().applyOptions({ visible: d });
  }
  function fullAxis(on) { isFull = on; axes(); }
  // Панели объёма/дельты закрыты или открыты (из страницы)
  function panes(vol, delta) {
    const opened = (vol && !pv.vol) || (delta && !pv.delta);
    pv = { vol, delta }; axes();
    if (!opened) return;
    requestAnimationFrame(() => {
      if (!host.clientWidth) { fitPanes(); return; }
      const r = chart.timeScale().getVisibleLogicalRange();
      if (r) [vchart, dchart].forEach(b => b && b.timeScale().setVisibleLogicalRange(r));
      redraw();
    });
  }
  function toggle(name, on) {
    show[name] = on;
    if (name === 'vol') axes();
    if (name === 'ict') { if (on && data.length) analyze(); if (!on) { ict = null; tradeLines(); onIdea(null); } }
    redraw();
  }

  // ── Авто-анализ ICT ────────────────────────
  async function bars(symbol, interval, limit) {
    const key = symbol + '|' + interval, c = htfCache.get(key);
    if (c && Date.now() - c.at < 60e3) return c.bars;
    const kl = symbol === "XAUUSD" ? await GoldFeed.candles(interval,limit) : symbol === "NAS100" ? await NasFeed.candles(interval,limit) : await getJson(`${rest(symbol)}/klines?symbol=${symbol}&interval=${interval}&limit=${limit}`);
    if (!Array.isArray(kl)) throw new Error('bad data');
    const out = kl.map(toBar);
    htfCache.set(key, { at: Date.now(), bars: out });
    return out;
  }

  // ── Фиксация сигнала ───────────────────────
  // Сигнал «замораживается»: вход, стоп и тейк не меняются при новых свечах и при смене ТФ,
  // новый сигнал появляется только когда старый закрылся по SL или TP (или вход не случился).
  const LOCK_WAIT = 6 * 36e5;                     // сколько ждём вход по лимиту
  const lkey = () => 'monvy-lock-' + sym, rkey = () => 'monvy-lockres-' + sym;
  const getL = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
  const setL = (k, v) => { try { v ? localStorage.setItem(k, JSON.stringify(v)) : localStorage.removeItem(k); } catch (e) { /* нет памяти */ } };
  const idxAt = t => { const i = data.findIndex(x => x.t >= t); return i < 0 ? data.length - 1 : i; };
  // Прогнать цену (минимум/максимум) через сделку. Возвращает true, если сделка закрылась.
  function lockStep(L, lo, hi) {
    const t = L.trade, d = t.dir;
    if (!L.filled) {
      if (d > 0 ? hi >= t.target : lo <= t.target) { L.res = 'cancel'; return true; }
      if (d > 0 ? lo <= t.entry : hi >= t.entry) L.filled = true; else return false;
    }
    if (d > 0 ? lo <= t.stop : hi >= t.stop) { L.res = 'sl'; return true; }
    if (d > 0 ? hi >= t.target : lo <= t.target) { L.res = 'tp'; return true; }
    return false;
  }
  function lockDone(L) {
    setL(lkey(), null);
    setL(rkey(), { dir: L.trade.dir, res: L.res, at: Date.now() });
  }
  function lockCheck(L) {                          // свечи, открывшиеся после фиксации
    for (const x of data) {
      if (x.t < L.seen) continue;
      if (lockStep(L, x.low, x.high)) return true;
    }
    if (!L.filled && Date.now() - L.at > LOCK_WAIT) { L.res = 'cancel'; return true; }
    return false;
  }
  function lockIdea(r) {
    if (!r) return r;
    let L = getL(lkey());
    if (L && lockCheck(L)) { lockDone(L); L = null; }
    if (!L && r.trade) {
      const t = r.trade, z = r.zones[0];
      L = { at: Date.now(), seen: Date.now(), filled: !!t.inZone, t0: data[t.i] ? data[t.i].t : Date.now(),
        trade: { ...t }, zone: z ? { dir: z.dir, lo: z.lo, hi: z.hi, ce: z.ce, state: z.state, t: data[z.state === 'ifvg' ? z.inv : z.i].t } : null };
      setL(lkey(), L);
    }
    const res = getL(rkey());
    if (res && Date.now() - res.at < 4 * 36e5) {
      const side = res.dir > 0 ? 'LONG' : 'SHORT';
      r.checks.push(res.res === 'tp' ? { ok: true, text: `Прошлый сигнал ${side}: закрыт по тейку` }
        : res.res === 'sl' ? { ok: false, text: `Прошлый сигнал ${side}: закрыт по стопу` }
        : { ok: false, text: `Прошлый сигнал ${side}: отменён — цена не дошла до входа` });
    }
    if (!L) return r;
    setL(lkey(), L);
    const t = { ...L.trade, i: idxAt(L.t0), locked: true, filled: L.filled, since: L.at };
    const zs = L.zone ? [{ ...L.zone, i: idxAt(L.zone.t), inv: idxAt(L.zone.t), end: -1 }] : [];
    const tm = new Date(L.at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    return { ...r, trade: t, zones: zs, events: [], sweeps: [],
      head: `${t.dir > 0 ? 'LONG' : 'SHORT'} · R:R ${t.rr.toFixed(2)} · ${L.filled ? 'вход сработал — ждём SL или TP' : 'ждём вход'} · с ${tm}` };
  }
  // Живая цена: закрылась ли зафиксированная сделка
  function lockTick(price) {
    const L = getL(lkey());
    if (!L) return;
    if (lockStep(L, price, price)) { lockDone(L); if (show.ict) analyze(); return; }
    setL(lkey(), L);
    if (ict && ict.trade && ict.trade.locked && ict.trade.filled !== L.filled) { ict.trade.filled = L.filled; analyze(); }
  }

  // CVD к ICT-идее: куда шла дельта последних закрытых свечей — в сторону сделки или против. Только подсказка, на сигнал бота не влияет.
  function addCvdCheck(r) {
    if (deriv()) return r;
    const dir = r && (r.trade ? r.trade.dir : (r.bias && r.bias.dir));
    if (!r || !dir || !cvd.length || data.length < 12) return r;
    const N = tf === '1m' ? 5 : tf === '5m' ? 3 : 2, i = data.length - 2;     // data[n−1] ещё не закрыта
    if (i < N || cvd[i] === undefined || cvd[i - N] === undefined) return r;
    const d = cvd[i] - cvd[i - N], agree = Math.sign(d) === (dir > 0 ? 1 : -1);
    r.checks = [...r.checks, { ok: agree, text: `CVD за ${N} св.: ${agree ? 'в сторону сделки' : 'против сделки'} (только подсказка)` }];
    return r;
  }

  // NAS100: только разметка по правилам ICT. Считаем по закрытым свечам обоих таймфреймов, поэтому метки задним числом не появляются.
  // Вход, стоп и тейк не предлагаем: на этом инструменте правила не проверены, сделок бота по нему нет.
  function nasAnalysis(h, d, htf) {
    const now = Date.now(), done = (a, f) => a.filter(b => b.t + (TF_MS[f] || 7 * 864e5) <= now);
    const b = done(data, tf), big = done(h, htf);
    if (b.length < 50) return { checks: [{ ok: false, text: `Закрытых свечей ${b.length}, для разметки нужно 50` }], head: 'NAS100: мало истории для анализа', trade: null, zones: [], levels: [], events: [], sweeps: [], price: b.length ? b[b.length - 1].close : 0, fmt: v => v.toFixed(1) };
    const r = ICT.analyze(b, big, d, { htfName: HTF_NAME[htf] });
    const a = ICT.atr(b), st = ICT.structure(b, a), sw = ICT.sweeps(b, ICT.liquidity(b, a, d));
    return { ...r, trade: null, checks: r.checks.filter(c => !c.text.startsWith('RSI(2)')), events: st.events.slice(-3), sweeps: sw.slice(-3),
      head: `NAS100 · структура ${st.trend > 0 ? 'вверх' : st.trend < 0 ? 'вниз' : 'не определена'} · только анализ` };
  }

  async function analyze() {
    if (!window.ICT) return;
    if (ictBusy) { ictAgain = true; return; }
    ictBusy = true;
    const my = token, htf = HTF[tf];
    try {
      const [h, d] = await Promise.all([bars(sym, htf, 500), bars(sym, '1d', 60)]);
      if (my !== token || !show.ict) return;
      ict = nas() ? nasAnalysis(h, d, htf) : addCvdCheck(lockIdea(ICT.analyze(data, h, d, { htfName: HTF_NAME[htf], ...planOpts(sym) })));
      tradeLines();
      onIdea(ict);
      redraw();
    } catch (e) {
      if (my === token && show.ict) { ict = null; tradeLines(); redraw(); onIdea({ error: true }); }
    } finally {
      ictBusy = false;
      if (ictAgain) { ictAgain = false; analyze(); }
    }
  }

  function drawAnalysis(right) {
    if (!show.ict || !ict || ict.error) return;
    const ts = chart.timeScale(), h = host.clientHeight;
    const X = i => ts.logicalToCoordinate(i), Y = p => candles.priceToCoordinate(p);
    const f = ict.fmt;
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, right, plotH()); ctx.clip();
    ctx.font = '600 10px Inter, system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    const label = (text, x, y, color, align = 'right') => {
      ctx.textAlign = align;
      ctx.fillStyle = 'rgba(10,10,11,.75)';
      const w = ctx.measureText(text).width + 8;
      ctx.fillRect(align === 'right' ? x - w : align === 'center' ? x - w / 2 : x, y - 7, w, 14);
      ctx.fillStyle = color;
      ctx.fillText(text, align === 'right' ? x - 4 : align === 'center' ? x : x + 4, y);
    };
    const GREEN = [79, 209, 165], RED = [255, 107, 127], BLUE = '#7c9cff', GOLD = '#f5b041';

    // FVG / IFVG
    ict.zones.forEach(z => {
      const x = Math.max(0, X(z.state === 'ifvg' ? z.inv : z.i) ?? 0), y1 = Y(z.hi), y2 = Y(z.lo);
      if (y1 === null || y2 === null || x >= right) return;
      const c = z.dir > 0 ? GREEN : RED;
      ctx.fillStyle = `rgba(${c},.14)`;
      ctx.fillRect(x, y1, right - x, Math.max(2, y2 - y1));
      ctx.strokeStyle = `rgba(${c},.55)`; ctx.lineWidth = 1;
      if (z.state === 'ifvg') ctx.setLineDash([4, 3]);
      ctx.strokeRect(x + .5, y1 + .5, right - x - 1, Math.max(1, y2 - y1 - 1));
      ctx.setLineDash([1, 3]);
      const yc = Y(z.ce);
      ctx.beginPath(); ctx.moveTo(x, yc); ctx.lineTo(right, yc); ctx.stroke();
      ctx.setLineDash([]);
      label(z.state === 'ifvg' ? 'IFVG' : 'FVG', right - 4, Math.min(y1, y2) + 8, `rgb(${c})`);
    });
    // Ликвидность
    ict.levels.forEach(l => {
      const y = Y(l.p);
      if (y === null || y < 0 || y > h) return;
      const key = ['PDH', 'PDL', 'PWH', 'PWL'].includes(l.kind);
      const x = key ? 0 : Math.max(0, X(l.i) ?? 0);
      const swept = l.sweptAt >= 0;
      ctx.strokeStyle = key ? GOLD : BLUE; ctx.globalAlpha = swept ? .35 : .9; ctx.lineWidth = 1;
      if (key || swept) ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(right, y); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
      const name = key ? l.kind : l.kind === 'eq' ? (l.side > 0 ? 'EQH' : 'EQL') : (l.side > 0 ? 'BSL' : 'SSL');
      label(name, right - 4, y - 9, key ? GOLD : BLUE);
    });
    // BOS / MSS
    ict.events.forEach(e => {
      const x1 = X(e.from), x2 = X(e.i), y = Y(e.level);
      if (x1 === null || x2 === null || y === null || x2 < 0) return;
      ctx.strokeStyle = 'rgba(242,242,243,.5)'; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(x1, y); ctx.lineTo(x2, y); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#e4e4e7'; ctx.textAlign = 'center';
      ctx.fillText(e.type, (x1 + x2) / 2, y + (e.dir > 0 ? -7 : 8));
    });
    // Сбор ликвидности
    ict.sweeps.forEach(s => {
      const x = X(s.i), y = Y(s.ext);
      if (x === null || y === null || x < 0 || x > right) return;
      ctx.fillStyle = GOLD; ctx.textAlign = 'center';
      ctx.fillText('$', x, y + (s.dir > 0 ? 12 : -10));
    });
    // Идея сделки — как «Позиция» в TradingView: зона риска и цели, справа плашки SL / Entry / TP
    const t = ict.trade;
    if (t) {
      // Рамка привязана к свечам: от сигнала до 6 свечей правее последней — двигается вместе с графиком
      const xa = X(t.i), xb = X(Math.max(t.i + 8, data.length + 5));
      if (xa === null || xb === null) { ctx.restore(); return; }
      const x1 = xa, x2 = Math.max(x1 + 20, xb);
      const ye = Y(t.entry), yt = Y(t.target), ys = Y(t.stop);
      if (ye !== null && yt !== null && ys !== null) {
        ctx.globalAlpha = t.filled ? 1 : .45;                  // вход ещё не сработал — бокс бледный
        ctx.fillStyle = 'rgba(34,197,94,.22)'; ctx.fillRect(x1, Math.min(ye, yt), x2 - x1, Math.abs(yt - ye));
        ctx.fillStyle = 'rgba(239,68,68,.28)'; ctx.fillRect(x1, Math.min(ye, ys), x2 - x1, Math.abs(ys - ye));
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = '#22c55e'; ctx.beginPath(); ctx.moveTo(x1, yt); ctx.lineTo(x2, yt); ctx.stroke();
        ctx.strokeStyle = '#ef4444'; ctx.strokeRect(x1 + .5, Math.min(ye, ys) + .5, x2 - x1 - 1, Math.abs(ys - ye) - 1);
        ctx.setLineDash([5, 4]); ctx.beginPath(); ctx.moveTo(x1, ye); ctx.lineTo(x2 + 4, ye); ctx.stroke(); ctx.setLineDash([]);
        ctx.lineWidth = 1;
        const pill = (txt, y, bd, bg) => {
          ctx.font = '600 12px Inter, system-ui, sans-serif'; ctx.textAlign = 'left';
          const w = ctx.measureText(txt).width + 14, x = Math.max(4, Math.min(x2 + 6, right - w - 4));
          ctx.fillStyle = bg; ctx.strokeStyle = bd;
          ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y - 11, w, 22, 6) : ctx.rect(x, y - 11, w, 22); ctx.fill(); ctx.stroke();
          ctx.fillStyle = '#f4f4f5'; ctx.fillText(txt, x + 7, y + 1);
        };
        const near = (a, b) => Math.abs(a - b) < 24;
        pill(`SL ${f(t.stop)}`, near(ys, ye) ? ye + (ys < ye ? -24 : 24) : ys, '#ef4444', 'rgba(60,12,16,.95)');
        pill(`Entry ${f(t.entry)}`, ye, '#52525b', 'rgba(39,39,42,.95)');
        pill(`TP ${f(t.target)}`, yt, '#22c55e', 'rgba(8,48,24,.95)');
        // Подпись под боксом: это разметка графика, а не сделка бота
        ctx.globalAlpha = 1; ctx.font = '600 11px Inter, system-ui, sans-serif'; ctx.textAlign = 'left';
        const tag = `Идея ${tf} · ${t.filled ? 'вход сработал · не сделка бота' : 'не сделка'}`, tw = ctx.measureText(tag).width + 12;
        const tx = Math.max(4, Math.min(x1, right - tw - 4)), ty = Math.max(12, Math.min(plotH() - 12, Math.max(yt, ys) + 26));
        ctx.fillStyle = 'rgba(20,16,32,.92)'; ctx.fillRect(tx, ty - 10, tw, 20); ctx.fillStyle = '#c4b5fd'; ctx.fillText(tag, tx + 6, ty + 1);
      }
    }
    ctx.restore();
  }
  
  // Цены сделки на правой шкале (вход, стоп, тейк) — как у позиции в TradingView.
  let lines = [];
  function tradeLines() {
    lines.forEach(l => candles.removePriceLine(l)); lines = [];
    const t = show.ict && ict && ict.trade;
    if (!t) return;
    const add = (price, color) => lines.push(candles.createPriceLine({ price, color, lineVisible: false, axisLabelVisible: true, title: '' }));
    add(t.target, '#2f9e7a'); add(t.stop, '#d9475d'); add(t.entry, '#6b6b73');
  }

  // ── Место времени на графике ──
  const barSec = () => (TF_MS[tf]||60000)/1000;
  function logicalOf(t) {
    const n = data.length;
    if (t >= data[n - 1].time) return n - 1 + (t - data[n - 1].time) / barSec();
    if (t <= data[0].time) return (t - data[0].time) / barSec();
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (data[m].time <= t) lo = m; else hi = m; }
    return lo + (t - data[lo].time) / (data[hi].time - data[lo].time);
  }
  function volMode(m) { vmode = m; setVolume(); redraw(); }
  function barTime(i) { return data[i] ? data[i].t : null; }

  // Переход на пару TradingView: останавливаем свой график, чтобы старые цены и идеи не всплывали.
  function pause() { ++token; stop(); clearAll(); }
  // Убираем всё от прошлой пары/таймфрейма, чтобы старые свечи и старая сделка не висели под новым именем.
  function clearAll() {
    data = []; gsub = []; gvol = new Map(); gabs = new Set(); ict = null; hover = -1; vpSrc = null; daySrc = null; dayTry = 0; tradeLines(); drawPos(); drawTeamLines();
    vwap = [];
    [candles, volume, volBuy, volMa, ema1, ema2, dHist, cvdLine].forEach(x => x && x.setData([]));
    if (canvas) fit(canvas, ctx, host.clientWidth, host.clientHeight);
    if (legend) legend.innerHTML = '';
    if (vlegend) vlegend.innerHTML = '';
    if (dlegend) dlegend.innerHTML = '';
  }

  function resetScale() {
    chart.priceScale('right').applyOptions({ autoScale: true });
    if (data.length) chart.timeScale().scrollToRealTime();
  }

  // ── Monvy агент (вид «Monvy агент»): его последний сигнал по этой паре — зона стопа и тейка, как у ICT ──
  // t = { decision, confidence, entry, stop, target, time (сек, закрытие 4H-свечи), status }.
  // Агент считает по форексу/Twelve Data; уровни сдвигаются на разницу цен с графиком в момент сигнала.
  let team = null, teamLines = [];
  function teamShift() {
    if (!team || !data.length) return 0;
    let k = -1; for (let i = data.length - 1; i >= 0; i--) if (data[i].time < team.time) { k = i; break; }
    if (k < 0) return 0;
    const d = data[k].close - team.entry;
    return Math.abs(d) < team.entry * 0.03 ? d : 0;
  }
  function drawTeamLines() {
    teamLines.forEach(l => { try { candles.removePriceLine(l); } catch (e) {} }); teamLines = [];
    if (!team || !candles || !data.length || team.stop == null || team.status !== 'OPEN') return;
    const o = teamShift();
    [[team.entry, '#a066ff'], [team.stop, '#ef4444'], [team.target, '#22c55e']].forEach(([v, color]) =>
      teamLines.push(candles.createPriceLine({ price: v + o, color, lineWidth: 1, lineStyle: 2, lineVisible: false, axisLabelVisible: true, title: '' })));
  }
  function drawTeam(right) {
    if (!team || !data.length) return;
    const ts = chart.timeScale(), o = teamShift();
    const X = i => ts.logicalToCoordinate(i), Y = p => candles.priceToCoordinate(p + o);
    const dp = team.entry >= 1000 ? 1 : 2, f = v => (+v + o).toFixed(dp);
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, right, plotH()); ctx.clip();
    ctx.textBaseline = 'middle';
    const pill = (txt, x, y, bd, bg) => {
      ctx.font = '600 12px Inter, system-ui, sans-serif'; ctx.textAlign = 'left';
      const w = ctx.measureText(txt).width + 14; x = Math.max(4, Math.min(x, right - w - 4));
      ctx.fillStyle = bg; ctx.strokeStyle = bd;
      ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y - 11, w, 22, 6) : ctx.rect(x, y - 11, w, 22); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#f4f4f5'; ctx.fillText(txt, x + 7, y + 1);
    };
    const name = { BUY: 'ПОКУПКА', SELL: 'ПРОДАЖА', WAIT: 'ЖДАТЬ' }[team.decision] || team.decision;
    const st = { OPEN: 'открыт', WIN: 'тейк ✓', LOSS: 'стоп ✗', NONE: '' }[team.status] || '';
    pill(`Monvy агент · ${name} ${team.confidence}%${st ? ' · ' + st : ''}`, 8, 66, '#a066ff', 'rgba(30,16,52,.95)');
    if (team.stop != null) {
      const xa = X(logicalOf(team.time)), xb = X(Math.max(logicalOf(team.time) + 8, data.length + 5));
      const ye = Y(team.entry), yt = Y(team.target), ys = Y(team.stop);
      if (xa !== null && xb !== null && ye !== null && yt !== null && ys !== null) {
        const x1 = xa, x2 = Math.max(x1 + 20, xb);
        ctx.fillStyle = 'rgba(34,197,94,.18)'; ctx.fillRect(x1, Math.min(ye, yt), x2 - x1, Math.abs(yt - ye));
        ctx.fillStyle = 'rgba(239,68,68,.22)'; ctx.fillRect(x1, Math.min(ye, ys), x2 - x1, Math.abs(ys - ye));
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = '#22c55e'; ctx.beginPath(); ctx.moveTo(x1, yt); ctx.lineTo(x2, yt); ctx.stroke();
        ctx.strokeStyle = '#ef4444'; ctx.beginPath(); ctx.moveTo(x1, ys); ctx.lineTo(x2, ys); ctx.stroke();
        ctx.strokeStyle = '#a066ff'; ctx.setLineDash([5, 4]); ctx.beginPath(); ctx.moveTo(x1, ye); ctx.lineTo(x2 + 4, ye); ctx.stroke(); ctx.setLineDash([]);
        const near = (a, b) => Math.abs(a - b) < 24;
        pill(`SL ${f(team.stop)}`, x2 + 6, near(ys, ye) ? ye + (ys < ye ? -24 : 24) : ys, '#ef4444', 'rgba(60,12,16,.95)');
        pill(`Entry ${f(team.entry)}`, x2 + 6, ye, '#a066ff', 'rgba(39,24,64,.95)');
        pill(`TP ${f(team.target)}`, x2 + 6, near(yt, ye) ? ye + (yt < ye ? -24 : 24) : yt, '#22c55e', 'rgba(8,48,24,.95)');
      }
    }
    ctx.restore();
  }
  function setTeam(t) { team = t; drawTeamLines(); redraw(); }
  // Чистый вид для Monvy агента: только свечи и его сигнал — без EMA, объёмов, профиля, дня, дельты, футпринта и меток CVD
  let bare = false;
  const FP_ON = false;
  function setBare(on) {
    bare = !!on;
    if (ema1) ema1.applyOptions({ visible: !bare }); if (ema2) ema2.applyOptions({ visible: !bare });
    if (bare) { show.vp = false; show.day = false; panes(false, false); }
    markDiv(); redraw();
  }

  // ── Открытая позиция бота: вход / стоп / тейк линиями на графике ──
  // Бот считает по PAXG; если график идёт по фьючерсу (≈ на 20 $ выше), уровни сдвигаются на текущую разницу цен.
  let pos = null, posLines = [], posOff = 0, posReady = false;   // posReady — сдвиг цен уже известен, бокс не соврёт
  const isGold = () => /^(XAU|PAXG)/.test(sym || '');
  function drawPos() {
    posLines.forEach(l => { try { candles.removePriceLine(l); } catch (e) {} }); posLines = [];
    if (!pos || !candles || !data.length || !isGold()) return;
    const tag = `Бот${pos.h4 ? ' ' + (pos.tf || '4h') : ''} ${pos.side}${pos.wait ? ' · ждёт' : ''}`, sh = Math.abs(posOff) >= 1 ? ` ${posOff > 0 ? '+' : '−'}${Math.abs(posOff).toFixed(0)}$` : '';
    [[pos.entry, '#60a5fa', `${tag} вход${sh}`], [pos.stop, '#ef4444', `${tag} SL`], [pos.target, '#22c55e', `${tag} TP`]].filter(([v]) => v > 0).forEach(([v, color, title]) =>
      posLines.push(candles.createPriceLine({ price: v + posOff, color, lineWidth: 2, lineStyle: 2, lineVisible: true, axisLabelVisible: true, title })));
  }
  // Боксы открытой сделки: красный вход → стоп, зелёный вход → тейк. Нет фиксированного тейка — зелёным текущая прибыль.
  function drawPosBox(right) {
    if (!pos || !posReady || pos.wait || !pos.fill || !data.length || !isGold()) return;
    const ts = chart.timeScale(), Y = p => candles.priceToCoordinate(p + posOff), dir = pos.side === 'BUY' ? 1 : -1;
    const now = data[data.length - 1].close - posOff, goal = pos.target > 0 ? pos.target : (now - pos.entry) * dir > 0 ? now : 0;
    const x1 = Math.max(0, ts.logicalToCoordinate(Math.max(0, logicalOf(pos.fill + TZ))) ?? 0), x2 = Math.min(right, ts.logicalToCoordinate(data.length + 3) ?? right), ye = Y(pos.entry);
    if (x2 <= x1 || ye === null) return;
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, right, plotH()); ctx.clip();
    const box = (p, c) => { const y = p > 0 ? Y(p) : null; if (y === null) return;
      ctx.fillStyle = `rgba(${c},.16)`; ctx.fillRect(x1, Math.min(ye, y), x2 - x1, Math.abs(y - ye)); };   // края рисуют линии входа, SL и TP
    box(pos.stop, (pos.stop - pos.entry) * dir > 0 ? '34,197,94' : '239,68,68'); box(goal, '34,197,94');   // стоп уже в плюсе — тоже зелёный
    ctx.restore();
  }
  async function syncPos() {
    if (!pos || !candles || !data.length || !isGold()) { posOff = 0; posReady = false; return drawPos(); }
    // Сделка BANK ENTRY записана в ценах Deriv: на графике Deriv сдвиг не нужен, на запасном PAXG берём разницу с живой ценой Deriv
    if (pos.src === 'deriv') { const q = +GoldFeed.state.value; if (sym === 'XAUUSD') { posOff = 0; posReady = true; } else if (q > 0) { posOff = data[data.length - 1].close - q; posReady = true; } }
    else if (sym === 'PAXGUSDT') { posOff = 0; posReady = true; }
    else try { const r = await getJson(`${REST}/ticker/price?symbol=PAXGUSDT`, 8000); posOff = data[data.length - 1].close - +r.price; posReady = true; } catch (e) { /* оставляем прошлый сдвиг */ }
    drawPos(); redraw();
  }
  function setPosition(p) {
    const changed = JSON.stringify(p || null) !== JSON.stringify(pos || null);
    pos = p; syncPos();
    if (changed && pos && chart) chart.priceScale('right').applyOptions({ autoScale: true });   // новая сделка — показать её целиком
  }
  setInterval(() => { if (pos) syncPos(); }, 15000);

  // Кнопка «Футпринт»: приблизить график так, чтобы цифры по ценам стали видны; повторное нажатие — вернуть обзор.
  let fpPrev = 0;
  function footprint() {
    if (!chart || !data.length) return 'none';
    if (!subOf()) return 'no';                        // на этом ТФ мелких свечей для футпринта нет
    const ts = chart.timeScale();
    if (fpMode) { ts.applyOptions({ barSpacing: fpPrev && fpPrev < FP_SPACING ? fpPrev : 8 }); ts.scrollToRealTime(); }
    else { fpPrev = ts.options().barSpacing; ts.applyOptions({ barSpacing: Math.max(FP_SPACING + 24, Math.min(90, (host.clientWidth - 80) / 4)) }); ts.scrollToRealTime(); }
    redraw();
    return fpMode ? 'off' : 'on';
  }

  return { mount, load, stop, pause, toggle, show, resetScale, volMode, barTime, fullAxis, panes, setPosition, setTrades, footprint, divMarks, setTeam, setBare };
})();
