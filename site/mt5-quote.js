// One read-only XAUUSD quote for Overview, ICT and Volume. Independent of candles and orders.
window.MonvyQuote = (() => {
  'use strict';
  const labels = {
    ru: ['Нет данных', 'Снимок', 'Устарело', 'Нет связи', 'Символ MT5', 'Ожидание'],
    en: ['No data', 'Snapshot', 'Stale', 'Offline', 'MT5 symbol', 'Waiting'],
    tr: ['Veri yok', 'Kayıt', 'Eski veri', 'Bağlantı yok', 'MT5 simgesi', 'Bekleniyor'],
  }[window.MonvyLang?.lang || 'ru'];
  const listeners = new Set();
  let enabled = false, epoch = 0, pending, retry, expiry, fails = 0, quote = null;
  let state = { src: 'MT5 Bid', kind: 'missing', value: '—', status: labels[5], title: '', symbol: 'XAUUSD', live: null, ask: null };

  // Only observed quotes. No Binance prices, volume or invented pre-session ticks.
  const series = new Map([1,5,15,60,240,1440].map(n => [n*60000,new Map()]));
  function observe(q) {
    const source = q.src || 'MT5 Bid';
    for (const [ms, rows] of series) {
      const t = Math.floor(q.tickAt/ms)*ms, prev = rows.get(t);
      if (prev && prev.source === source && q.tickAt < prev.at) continue;
      const p = +q.bid.toFixed(q.digits);
      const b = prev && prev.source === source && prev.symbol === q.symbol
        ? prev : {open:p, high:p, low:p, symbol:q.symbol, source};
      b.close = p; b.high = Math.max(b.high,p); b.low = Math.min(b.low,p);
      b.at = q.tickAt; b.digits = q.digits;
      rows.set(t,b);
      if (rows.size > 1000) rows.delete(rows.keys().next().value);
    }
  }
  function bar(t,ms) {
    const b = series.get(ms)?.get(t);
    if (!b || (!state.live && t + ms > Date.now())) return null;
    return b;
  }

  function publish(kind, message) {
    const q = quote;
    if (kind === "live") observe(q);
    const clock = q ? new Date(q.tickAt).toISOString().slice(11,19) + ' UTC' : '';
    const value = q && kind === 'live' ? q.bid.toFixed(q.digits) : '—';
    const title = q?.src ? [q.src, value, clock].join(' · ') : q ? [q.symbol, (q.src || 'MT5 Bid').replace(' Bid', ''), 'Bid ' + q.bid, 'Ask ' + q.ask, new Date(q.tickAt).toLocaleString()].join(' · ') : message;
    state = { src: q?.src || (q ? 'MT5 Bid' : 'XAUUSD'), kind, value, status: message || (kind === 'live' ? clock : labels[1] + ' ' + clock),
      title, symbol: q?.symbol || 'XAUUSD', live: kind === 'live' ? q : null, ask: !q?.src && value !== '—' ? q.ask.toFixed(q.digits) : null };
    for (const fn of listeners) {
      try { fn(state); } catch (err) { console.error('MT5 view update', err); }
    }
  }

  function validate(q) {
    if (!q || q.source !== 'mt5' || typeof q.symbol !== 'string' || !/^XAUUSD[\w.-]{0,12}$/.test(q.symbol)) return null;
    if (!Number.isFinite(q.bid) || !Number.isFinite(q.ask) || !(q.bid > 0 && q.ask >= q.bid)) return null;
    if (!Number.isSafeInteger(q.tickAt) || q.tickAt <= 0 || q.tickAt > Date.now() + 5000) return null;
    const decimals = n => (String(n).split('.')[1] || '').length;
    const digits = Math.max(2, decimals(q.bid), decimals(q.ask), Number.isInteger(q.digits) ? q.digits : 0);
    if (digits > 6) return null;
    return { symbol: q.symbol, bid: q.bid, ask: q.ask, tickAt: q.tickAt, digits };
  }

  function showTick() {
    clearTimeout(expiry);
    const remaining = quote.tickAt + 10000 - Date.now();
    if (remaining <= 0) return publish('stale', labels[2]);
    expiry = setTimeout(() => publish('stale', labels[2]), remaining);
    publish('live');
  }

  // Запасные живые источники форекс-золота, когда сервера MT5 нет: Deriv (WebSocket, frxXAUUSD), затем gold-api.com.
  // Подписаны своим именем — под MT5 не маскируются. Объёмы и сигналы остаются отдельными.
  let ws = null, wsAt = 0, wsRetry;
  const fresh = () => Date.now() - wsAt < 10000;
  function fromPrice(src, price, at) {
    const decimals = (String(price).split('.')[1] || '').length;
    return { src, symbol: 'XAUUSD', bid: price, ask: price, tickAt: at, digits: Math.min(Math.max(2, decimals), 3) };
  }
  function derivStop() { clearTimeout(wsRetry); if (ws) { ws.onclose = ws.onerror = ws.onmessage = null; try { ws.close(); } catch {} ws = null; } wsAt = 0; }
  function derivStart(id) {
    if (typeof WebSocket === 'undefined' || ws) return;
    try { ws = new WebSocket('wss://api.derivws.com/trading/v1/options/ws/public'); } catch { ws = null; return; }
    const sock = ws;
    sock.onopen = () => sock === ws && sock.send(JSON.stringify({ ticks: 'frxXAUUSD', subscribe: 1 }));
    sock.onmessage = m => {
      if (id !== epoch) return;
      let j; try { j = JSON.parse(m.data); } catch { return; }
      if (j?.error) { sock.close(); return; }
      if (!j?.tick || (j.tick.symbol && j.tick.symbol !== 'frxXAUUSD')) return;
      const price = +(j.tick && j.tick.quote), at = +(j.tick && j.tick.epoch) * 1000;
      if (sock !== ws || !Number.isFinite(price) || !(price > 0) || !(at > Date.now()-10000) || at > Date.now()+5000 || (quote?.src === 'Deriv' && at < quote.tickAt)) return;
      wsAt = Date.now();
      quote = fromPrice('Deriv', price, Math.min(at, Date.now()));
      clearTimeout(expiry);
      expiry = setTimeout(() => {                      // Deriv замолчал: убираем устаревшую цену
        wsAt = 0;
        publish('stale', labels[2]);
      }, Math.max(1, quote.tickAt + 10000 - Date.now()));
      publish('live');
    };
    const lost = () => { if (ws === sock) { ws = null; wsAt = 0; wsRetry = setTimeout(() => { if (id === epoch) derivStart(id); }, 5000); } };
    sock.onclose = sock.onerror = lost;
  }
  async function goldApi(id) {
    try {
      const r = await fetch('https://api.gold-api.com/price/XAU', { cache: 'no-store', redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(6000) });
      const j = r.ok ? await r.json() : null, price = +(j && j.price);
      if ((j?.symbol && j.symbol !== 'XAU') || (j?.currency && j.currency !== 'USD')) return;
      const at = Date.parse(j?.updatedAt);
      if (id !== epoch || fresh() || !Number.isFinite(price) || !(price > 0) ||
          !Number.isFinite(at) || at > Date.now()+5000 || Date.now()-at >= 45000 ||
          (quote && at < quote.tickAt)) return;
      quote = fromPrice('Gold API', price, at);
      clearTimeout(expiry);
      expiry = setTimeout(() => publish('stale', labels[2]), at+45000-Date.now());
      publish('live');
    } catch { /* предыдущее значение истекает по таймеру */ }
  }

  // Connection saved earlier in localStorage (monvy.bot). Never send X-Key to the public feed or follow redirects.
  function connection() {
    const c = JSON.parse(localStorage.getItem('monvy.bot') || 'null');
    if (c === null) return null;
    const u = new URL(c.url);
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) && u.protocol === 'http:';
    if ((!local && u.protocol !== 'https:') || u.username || u.password || u.search || u.hash ||
        !c.key || typeof c.key !== 'string') throw new Error('Invalid MT5 connection');
    return { url: u.href.replace(/\/+$/, '') + '/api/quote', key: c.key };
  }

  async function poll(id, bot) {
    if (id !== epoch) return;
    const ctl = pending = new AbortController();
    const timeout = setTimeout(() => ctl.abort(), 4000);
    let next = 1000;
    const start = Date.now();
    try {
      const url = bot.url;
      const r = await fetch(url, { headers: { 'X-Key': bot.key }, cache: 'no-store',
        redirect: 'error', referrerPolicy: 'no-referrer', credentials: 'omit', signal: ctl.signal });
      if (!r.ok) throw Object.assign(new Error('Quote unavailable'), { status: r.status });
      const data = await r.json();
      if (id !== epoch) return;
      const q = validate(data);
      if (!q) {
        quote = null;
        clearTimeout(expiry);
        publish('missing', labels[0]);
        next = 5000;
      } else if (!quote || q.symbol !== quote.symbol || q.tickAt >= quote.tickAt) {
        quote = q;
        showTick();
      }
      fails = 0;
    } catch (err) {
      if (id !== epoch) return;
      fails++;
      // A brief busy response must not extend the lifetime of the last tick.
      if (!quote || err.status !== 503 || fails > 1) {
        clearTimeout(expiry);
        publish('offline', err.status === 422 ? labels[4] : labels[3]);
      }
      next = [401, 403, 404, 422].includes(err.status) ? 30000 : Math.min(15000, 1000 * 2 ** fails);
    } finally {
      clearTimeout(timeout);
      if (id === epoch) {
        pending = null;
        retry = setTimeout(() => poll(id, bot), Math.max(200, next - (Date.now() - start)));
      }
    }
  }

  function restart() {
    epoch++;
    pending?.abort();
    clearTimeout(retry);
    clearTimeout(expiry);
    fails = 0;
    quote = null; derivStop();

    if (!enabled || document.hidden || navigator.onLine === false) {
      publish('offline', labels[3]);
      return;
    }
    publish('waiting', labels[5]);
    let bot;
    try { bot = connection(); } catch { publish('offline', labels[3]); return; }
    if (!bot) {
      derivStart(epoch);
      const id = epoch;
      let nextGold = 0;
      async function fallback() {
        if (id !== epoch) return;
        if (!fresh() && Date.now() >= nextGold) {
          nextGold = Date.now() + 30000;
          await goldApi(id);
        }
        if (id === epoch && !quote && !fresh() && state.kind === 'waiting') publish('missing', labels[0]);
        if (id === epoch) retry = setTimeout(fallback, 2000);
      }
      fallback();
      return;
    }
    poll(epoch, bot);
  }
  document.addEventListener('visibilitychange', restart);
  window.addEventListener('online', restart);
  window.addEventListener('offline', restart);
  window.addEventListener('storage', e => { if (!e.key || e.key === 'monvy.bot') { for (const rows of series.values()) rows.clear(); restart(); } });
  window.addEventListener('pageshow', e => { if (e.persisted) restart(); });
  window.addEventListener('pagehide', () => {
    epoch++;
    pending?.abort();
    clearTimeout(retry);
    clearTimeout(expiry);
    derivStop();
  });
  return {
    bar,
    history(ms) { return [...(series.get(ms) || [])].map(([t,b]) => ({...b,t})); },
    active(on) { if (enabled !== on) { enabled = on; restart(); } },
    subscribe(fn) { listeners.add(fn); fn(state); return () => listeners.delete(fn); },
    get state() { return state; },
  };
})();
