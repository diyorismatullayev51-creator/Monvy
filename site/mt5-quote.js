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
  let state = { kind: 'missing', value: '—', status: labels[5], title: '', symbol: 'XAUUSD', live: null, ask: null };

  function publish(kind, message) {
    const q = quote;
    const clock = q ? new Date(q.tickAt).toTimeString().slice(0, 8) : '';
    const value = q && ['live', 'snapshot'].includes(kind) ? q.bid.toFixed(q.digits) : '—';
    const title = q ? [q.symbol, 'MT5', 'Bid ' + q.bid, 'Ask ' + q.ask, new Date(q.tickAt).toLocaleString()].join(' · ') : message;
    state = { kind, value, status: message || (kind === 'live' ? clock : labels[1] + ' ' + clock),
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
      } else if (!quote || q.symbol !== quote.symbol || q.tickAt >= quote.tickAt) {
        quote = q;
        showTick(!!bot);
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
    quote = null;
    if (!enabled || document.hidden || navigator.onLine === false) {
      publish('offline', labels[3]);
      return;
    }
    publish('waiting', labels[5]);
    let bot;
    try { bot = connection(); } catch { publish('offline', labels[3]); return; }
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
  });
  return {
    active(on) { if (enabled !== on) { enabled = on; restart(); } },
    subscribe(fn) { listeners.add(fn); fn(state); return () => listeners.delete(fn); },
    get state() { return state; },
  };
})();
