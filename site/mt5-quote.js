// One read-only XAUUSD quote for Overview, ICT and Volume. Independent of candles and orders.
window.MonvyQuote = (() => {
  'use strict';
  const SNAPSHOT = 'https://raw.githubusercontent.com/diyorismatullayev51-creator/Monvy/refs/heads/agent-data/agent/data/last.json';
  const labels = {
    ru: ['Нет данных', 'Снимок', 'Устарело', 'Нет связи', 'Символ MT5', 'Ожидание'],
    en: ['No data', 'Snapshot', 'Stale', 'Offline', 'MT5 symbol', 'Waiting'],
    tr: ['Veri yok', 'Kayıt', 'Eski veri', 'Bağlantı yok', 'MT5 simgesi', 'Bekleniyor'],
  }[window.MonvyLang?.lang || 'ru'];
  const listeners = new Set();
  let enabled = false, epoch = 0, pending, retry, expiry, fails = 0, quote = null;
  let state = { src: 'MT5 Bid', kind: 'missing', value: '—', status: labels[5], title: '', symbol: 'XAUUSD', live: null, ask: null };

  function publish(kind, message) {
    const q = quote;
    const clock = q ? new Date(q.tickAt).toTimeString().slice(0, 8) : '';
    const value = q && ['live', 'snapshot'].includes(kind) ? q.bid.toFixed(q.digits) : '—';
    const title = q ? [q.symbol, (q.src || 'MT5 Bid').replace(' Bid', ''), 'Bid ' + q.bid, 'Ask ' + q.ask, new Date(q.tickAt).toLocaleString()].join(' · ') : message;
    state = { src: q?.src || 'MT5 Bid', kind, value, status: message || (kind === 'live' ? clock : labels[1] + ' ' + clock),
      title, symbol: q?.symbol || 'XAUUSD', live: kind === 'live' ? q : null, ask: value !== '—' ? q.ask.toFixed(q.digits) : null };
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

  function showTick(direct) {
    clearTimeout(expiry);
    const remaining = quote.tickAt + (direct ? 10000 : 15 * 60000) - Date.now();
    if (remaining <= 0) return publish('stale', labels[2]);
    expiry = setTimeout(() => publish('stale', labels[2]), remaining);
    publish(direct ? 'live' : 'snapshot');
  }

  // Запасные живые источники форекс-золота, когда сервера MT5 нет: Deriv (WebSocket, frxXAUUSD), затем gold-api.com.
  // Подписаны своим именем — под MT5 не маскируются. Свечи, объёмы и сигналы они не меняют.
  let ws = null, wsAt = 0, lastSnap = null, wsRetry;
  const fresh = () => Date.now() - wsAt < 10000;
  function fromPrice(src, price, at) {
    const decimals = (String(price).split('.')[1] || '').length;
    return { src, symbol: 'XAUUSD', bid: price, ask: price, tickAt: at, digits: Math.min(Math.max(2, decimals), 3) };
  }
  function derivStop() { clearTimeout(wsRetry); if (ws) { ws.onclose = ws.onerror = ws.onmessage = null; try { ws.close(); } catch {} ws = null; } wsAt = 0; }
  function derivStart(id) {
    if (typeof WebSocket === 'undefined' || ws) return;
    try { ws = new WebSocket('wss://ws.derivws.com/websockets/v3?app_id=1089'); } catch { ws = null; return; }
    const sock = ws;
    sock.onopen = () => sock.send(JSON.stringify({ ticks: 'frxXAUUSD', subscribe: 1 }));
    sock.onmessage = m => {
      if (id !== epoch) return;
      let j; try { j = JSON.parse(m.data); } catch { return; }
      const price = +(j.tick && j.tick.quote), at = +(j.tick && j.tick.epoch) * 1000;
      if (!(price > 0) || !(at > 0) || at > Date.now() + 5000) return;
      wsAt = Date.now();
      quote = fromPrice('Deriv', price, Math.min(at, Date.now()));
      clearTimeout(expiry);
      expiry = setTimeout(() => {                      // Deriv замолчал: возвращаемся к снимку, иначе «устарело»
        wsAt = 0;
        if (lastSnap && Date.now() - lastSnap.tickAt < 15 * 60000) { quote = lastSnap; showTick(false); } else publish('stale', labels[2]);
      }, 10000);
      publish('live');
    };
    const lost = () => { if (ws === sock) { ws = null; wsAt = 0; wsRetry = setTimeout(() => { if (id === epoch) derivStart(id); }, 5000); } };
    sock.onclose = sock.onerror = lost;
  }
  async function goldApi(id) {
    try {
      const r = await fetch('https://api.gold-api.com/price/XAU', { cache: 'no-store', redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(6000) });
      const j = r.ok ? await r.json() : null, price = +(j && j.price);
      if (id !== epoch || fresh() || !(price > 0)) return;
      quote = fromPrice('Gold API', price, Date.now());
      clearTimeout(expiry); expiry = setTimeout(() => publish('stale', labels[2]), 150000);
      publish('live');
    } catch { /* нет связи — останется снимок */ }
  }

  // Same connection as site/bot.js. Never send X-Key to the public feed or follow redirects.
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
    const timeout = setTimeout(() => ctl.abort(), bot ? 4000 : 9000);
    let next = bot ? 1000 : 60000;
    const start = Date.now();
    try {
      const url = bot ? bot.url : SNAPSHOT + '?t=' + Math.floor(start / 60000);
      const r = await fetch(url, { headers: bot ? { 'X-Key': bot.key } : {}, cache: 'no-store',
        redirect: 'error', referrerPolicy: 'no-referrer', credentials: 'omit', signal: ctl.signal });
      if (!r.ok) throw Object.assign(new Error('Quote unavailable'), { status: r.status });
      const data = await r.json();
      if (id !== epoch) return;
      const q = validate(bot ? data : data?.fx);
      if (!q) {
        quote = null;
        clearTimeout(expiry);
        publish('missing', labels[0]);
        next = bot ? 5000 : 60000;
      } else if (bot ? (!quote || q.symbol !== quote.symbol || q.tickAt >= quote.tickAt)
                     : (lastSnap = q, !fresh() && (!quote || quote.src === 'Deriv' || quote.src === 'Gold API' || q.symbol !== quote.symbol || q.tickAt >= quote.tickAt))) {
        quote = q;
        showTick(!!bot);
      }
      if (!bot && !fresh()) await goldApi(id);
      fails = 0;
    } catch (err) {
      if (id !== epoch) return;
      fails++;
      // A brief busy response must not extend the lifetime of the last tick.
      if (!quote || err.status !== 503 || fails > 1) {
        clearTimeout(expiry);
        publish('offline', err.status === 422 ? labels[4] : labels[3]);
      }
      if (bot) next = [401, 403, 404, 422].includes(err.status) ? 30000 : Math.min(15000, 1000 * 2 ** fails);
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
    quote = null; lastSnap = null; derivStop();
    if (!enabled || document.hidden || navigator.onLine === false) {
      publish('offline', labels[3]);
      return;
    }
    publish('waiting', labels[5]);
    let bot;
    try { bot = connection(); } catch { publish('offline', labels[3]); return; }
    if (!bot) derivStart(epoch);
    poll(epoch, bot);
  }
  document.addEventListener('visibilitychange', restart);
  window.addEventListener('online', restart);
  window.addEventListener('offline', restart);
  window.addEventListener('storage', e => { if (!e.key || e.key === 'monvy.bot') restart(); });
  window.addEventListener('pageshow', e => { if (e.persisted) restart(); });
  window.addEventListener('pagehide', () => {
    epoch++;
    pending?.abort();
    clearTimeout(retry);
    clearTimeout(expiry);
    derivStop();
  });
  return {
    active(on) { if (enabled !== on) { enabled = on; restart(); } },
    subscribe(fn) { listeners.add(fn); fn(state); return () => listeners.delete(fn); },
    get state() { return state; },
  };
})();
