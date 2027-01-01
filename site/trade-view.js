/* Разбор одной сделки: свечи Binance, по которым считал бот, вход, боксы стопа и тейка, лучшая цена и выход.
   Показывает прошлое: в торговлю, журнал и живой график не вмешивается. */
window.TradeView = (() => {
  'use strict';
  const REST = 'https://data-api.binance.vision/api/v3', TZ = 5 * 3600;   // Ташкент
  const STEP = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400 };
  const $ = id => document.getElementById(id);
  // Самый мелкий таймфрейм, на котором сделка помещается на экран телефона
  const pickTf = sec => Object.keys(STEP).find(k => sec / STEP[k] <= 80) || '4h';
  // Лучшая цена строго между свечой входа и свечой выхода: их крайние цены могли быть до входа и после выхода
  function best(bars, from, to, dir) {
    let b = null;
    for (const c of bars) if (c.time > from && c.time < to) { const p = dir > 0 ? c.high : c.low; if (!b || (p - b.price) * dir > 0) b = { time: c.time, price: p }; }
    return b;
  }
  // Журнал пишет время с точностью до 5 минут. Берём ближайшую свечу в этих пределах, где цена действительно была
  function snap(bars, sec, price) {
    let i = 0; bars.forEach((c, k) => { if (c.time <= sec) i = k; });
    const near = bars.filter(c => Math.abs(c.time - sec) <= 300 && c.low <= price && price <= c.high).sort((a, b) => Math.abs(a.time - sec) - Math.abs(b.time - sec))[0];
    const own = bars[i]; return own.low <= price && price <= own.high ? own.time : near ? near.time : own.time;
  }
  let chart = null, turn = 0;
  function close() { turn++; if (chart) { chart.remove(); chart = null; } if ($('tv-trade').open) $('tv-trade').close(); }

  const tint = c => window.MonvyTheme ? MonvyTheme.color(c) : c;
  function build() {
    chart = LightweightCharts.createChart($('tvt-chart'), {
      autoSize: true, crosshair: { mode: 0 },
      layout: { background: { type: 'solid', color: tint('#000000') }, textColor: tint('#a1a1aa'), fontFamily: 'Inter, system-ui, sans-serif', attributionLogo: true },
      grid: { vertLines: { color: tint('#141418') }, horzLines: { color: tint('#141418') } },
      rightPriceScale: { borderColor: tint('#26262b'), scaleMargins: { top: .12, bottom: .12 } },
      timeScale: { borderColor: tint('#26262b'), timeVisible: true, secondsVisible: false },
    });
  }
  const CANDLES = { upColor: '#089981', downColor: '#f23645', borderVisible: false, wickUpColor: '#089981', wickDownColor: '#f23645', lastValueVisible: false, priceLineVisible: false };
  const zone = (base, line, fill) => chart.addBaselineSeries({ baseValue: { type: 'price', price: base }, lineWidth: 1, topLineColor: line, bottomLineColor: line,
    topFillColor1: fill, topFillColor2: fill, bottomFillColor1: fill, bottomFillColor2: fill, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false });
  // Основа для входа: текст ставим через textContent, в HTML ничего из журнала не попадает
  function showBasis(title, lines, note) {
    const el = $('tvt-basis'), b = document.createElement('b'), ul = document.createElement('ul'), p = document.createElement('small');
    b.textContent = title; ul.className = 'why'; p.textContent = note || '';
    (lines || []).forEach(x => { const li = document.createElement('li'); li.className = x.ok === true ? 'y' : x.ok === false ? 'n' : ''; li.textContent = x.text; ul.append(li); });
    el.replaceChildren(b, ul, ...(note ? [p] : [])); el.hidden = false;
  }

  // t = { bn, side, entry, stop, target, fill, end (мс, 0 — ещё открыта), exit, res, manual, title, fmt, money(ход цены) }
  async function open(t) {
    close();
    const my = turn, dir = t.side === 'BUY' ? 1 : -1, end = t.end || Date.now(), tf = pickTf((end - t.fill) / 1000), step = STEP[tf];
    const day = x => new Date(x).toLocaleString('ru-RU', { timeZone: 'Asia/Tashkent', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    const f = t.fmt, out = t.manual ? 'Закрыл ты' : { be: 'Выход Б/У', tp: 'Выход в плюс', sl: 'Стоп' }[t.res] || 'Сейчас';
    $('tvt-title').textContent = t.title;
    $('tvt-sum').textContent = `Вход ${f(t.entry)} · ${day(t.fill)}`; $('tvt-out').textContent = t.end ? `${out} · ${day(t.end)}` : 'Сделка ещё открыта';
    $('tvt-why').textContent = ''; $('tvt-src').textContent = '';
    $('tvt-msg').hidden = false; $('tvt-msg').textContent = 'Загружаю график…';
    $('tv-trade').showModal();
    $('tvt-basis').hidden = true;
    if (t.basis) {
      showBasis('Основа для входа', [], 'Считаю по свечам…');
      t.basis().then(L => { if (my !== turn) return;
        if (L) showBasis('Основа для входа', L, `Восстановлено по свечам ${t.src === 'deriv' ? 'Deriv' : 'Binance'}: по правилам бота вход получается тот же.`);
        else showBasis('Основа для входа', [{ ok: null, text: t.note }], 'Точную причину восстановить не вышло: пересчёт не совпал со сделкой. Это запись из журнала.');
      }).catch(() => { if (my === turn) showBasis('Основа для входа', [{ ok: null, text: t.note }], 'Не удалось загрузить свечи для пересчёта. Это запись из журнала.'); });
    }
    let bars;
    try {
      if (t.src === 'deriv') bars = (await GoldFeed.candles(tf, 1000, 'frxXAUUSD', { start: Math.floor(t.fill / 1000) - 30 * step, end: Math.min(Math.floor(Date.now() / 1000), Math.floor(end / 1000) + 20 * step) })).map(k => ({ time: k[0] / 1000 + TZ, open: +k[1], high: +k[2], low: +k[3], close: +k[4] }));
      else {
      const r = await fetch(`${REST}/klines?symbol=${t.bn}&interval=${tf}&startTime=${t.fill - 30 * step * 1000}&endTime=${end + 20 * step * 1000}&limit=1000`);
      if (!r.ok) throw new Error(r.status);
      bars = (await r.json()).map(k => ({ time: k[0] / 1000 + TZ, open: +k[1], high: +k[2], low: +k[3], close: +k[4] }));
      }
      if (!bars.length || !window.LightweightCharts) throw new Error('пусто');
    } catch (e) { if (my === turn) $('tvt-msg').textContent = 'Не удалось загрузить свечи. Закрой и открой ещё раз.'; return; }
    if (my !== turn) return;
    $('tvt-msg').hidden = true;
    const last0 = bars[bars.length - 1].time, from = snap(bars, t.fill / 1000 + TZ, t.entry);
    const to = t.end ? Math.max(from, snap(bars, t.end / 1000 + TZ, t.exit)) : last0;
    const last = bars[bars.length - 1].close, exit = t.end ? t.exit : last;
    build();
    const box = (price, line, fill) => {
      const s = zone(t.entry, line, fill);
      const pts = bars.filter(c => c.time >= from && c.time <= to).map(c => ({ time: c.time, value: price }));
      s.setData(pts);
    };
    box(t.stop, '#ef4444', 'rgba(239,68,68,.22)');
    const goal = t.target || ((exit - t.entry) * dir > 0 ? exit : 0);   // нет фиксированного тейка — зелёное до выхода
    if (goal) box(goal, '#22c55e', 'rgba(34,197,94,.20)');
    const s = chart.addCandlestickSeries(CANDLES);
    s.setData(bars);
    const line = (price, color, title) => s.createPriceLine({ price, color, lineWidth: 1, lineStyle: 2, lineVisible: title === '', axisLabelVisible: true, title });
    line(t.entry, '#60a5fa', ''); line(t.stop, '#ef4444', 'SL'); if (t.target) line(t.target, '#22c55e', 'TP');
    const b = best(bars, from, to, dir), good = b && (b.price - t.entry) * dir > 0, up = dir > 0;
    const marks = [{ time: from, position: up ? 'belowBar' : 'aboveBar', shape: up ? 'arrowUp' : 'arrowDown', color: '#60a5fa', text: 'Вход' }];
    if (good && t.res !== 'tp') marks.push({ time: b.time, position: up ? 'aboveBar' : 'belowBar', shape: 'circle', color: '#22c55e', text: 'Лучшая цена' });
    if (t.end) marks.push({ time: to, position: up === (t.res === 'tp') ? 'aboveBar' : 'belowBar', shape: 'square', color: t.res === 'sl' ? '#ef4444' : t.res === 'be' ? '#f5b041' : '#22c55e', text: out });
    s.setMarkers(marks.sort((x, y) => x.time - y.time));
    chart.timeScale().fitContent();
    const g = good ? t.money(b.price - t.entry) : '';
    $('tvt-why').textContent = t.manual ? '' : t.res === 'be' ? (g ? `Сделка была в плюсе до ${g} (${f(b.price)}), потом цена вернулась ко входу. Стоп уже стоял на входе, поэтому 0 $.` : 'Цена вернулась ко входу. Стоп уже стоял на входе, поэтому 0 $.')
      : t.res === 'sl' && g ? `До стопа сделка была в плюсе до ${g} (${f(b.price)}).` : !t.target ? 'Фиксированного тейка нет, выход по сигналу.' : '';
    $('tvt-src').textContent = t.src === 'deriv' ? `Свечи бота ${tf} · Deriv XAUUSD · время Ташкента. В MT5 цены немного другие.` : `Свечи бота ${tf} · Binance ${t.bn} · время Ташкента. На Deriv и в MT5 цены немного другие.`;
  }
  // Идея: чего ждёт стратегия. Бокс бледный и стоит справа от последней свечи, потому что сделки ещё нет
  function idea(t) {
    close();
    $('tvt-title').textContent = `${t.title} · идея, не сделка`; $('tvt-sum').textContent = 'Стратегия ждёт условия для входа'; $('tvt-out').textContent = ''; $('tvt-why').textContent = '';
    $('tvt-msg').hidden = !!window.LightweightCharts; $('tvt-msg').textContent = 'Не удалось загрузить график. Проверьте интернет.';
    $('tv-trade').showModal(); showBasis('Чего ждёт бот', t.lines);
    $('tvt-src').textContent = (t.src === 'deriv' ? `Свечи бота ${t.tf} · Deriv XAUUSD · время Ташкента. В MT5 цены немного другие.` : `Свечи бота ${t.tf} · Binance PAXGUSDT · время Ташкента. На Deriv и в MT5 цены немного другие.`) + (t.plan ? ' Вход и стоп примерные: точные будут после закрытия свечи.' : '');
    if (!window.LightweightCharts) return;
    build();
    const bars = t.bars.map(c => ({ time: c.t / 1000 + TZ, open: c.open, high: c.high, low: c.low, close: c.close })), last = bars[bars.length - 1].time, p = t.plan;
    if (p) { const s = zone(p.entry, 'rgba(239,68,68,.6)', 'rgba(239,68,68,.13)'); s.setData(Array.from({ length: 14 }, (_, i) => ({ time: last + i * STEP[t.tf], value: p.stop }))); }
    const s = chart.addCandlestickSeries(CANDLES); s.setData(bars);
    const line = (price, color, title) => s.createPriceLine({ price, color, lineWidth: 1, lineStyle: 2, lineVisible: true, axisLabelVisible: true, title });
    if (p) { line(p.entry, '#60a5fa', `${p.side} ≈`); line(p.stop, '#ef4444', 'SL ≈'); } else t.levels.forEach(v => line(v, '#60a5fa', ''));
    chart.timeScale().fitContent();
  }
  return { open, idea, close, pickTf, best, snap };
})();
