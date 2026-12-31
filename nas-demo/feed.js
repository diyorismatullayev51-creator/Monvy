'use strict';
// История и последний тик OTC_NDX из публичного API Deriv. Без ключа и без торговых запросов.
const URL = 'wss://api.derivws.com/trading/v1/options/ws/public';
const SYMBOL = 'OTC_NDX';
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Оставляем только правильные свечи: время по сетке, OHLC согласованы, без повторов, по порядку
function clean(list, tf) {
  const m = new Map();
  for (const c of list || []) {
    const b = { t: +c.epoch * 1000, open: +c.open, high: +c.high, low: +c.low, close: +c.close };
    if (!Object.values(b).every(Number.isFinite) || b.t % tf || b.low <= 0) continue;
    if (b.high < Math.max(b.open, b.close) || b.low > Math.min(b.open, b.close)) continue;
    m.set(b.t, b);
  }
  return [...m.values()].sort((a, b) => a.t - b.t);
}

class Feed {
  constructor({ WS = globalThis.WebSocket, timeout = 15e3, pause = 1500, retry = 15e3 } = {}) {
    if (!WS) throw new Error('Нужен Node.js 22 или новее');
    Object.assign(this, { WS, timeout, pause, retry, id: 0, wait: new Map(), ws: null });
  }
  open() {
    if (this.ready) return this.ready;
    return this.ready = new Promise((ok, no) => {
      const ws = this.ws = new this.WS(URL);
      const fail = e => { if (this.ws === ws) { this.ready = null; this.ws = null; } no(e); this.wait.forEach(w => w.no(e)); this.wait.clear(); };
      ws.onopen = () => ok();
      ws.onerror = () => fail(new Error('нет связи с Deriv'));
      ws.onclose = () => fail(new Error('Deriv закрыл соединение'));
      ws.onmessage = m => { let j; try { j = JSON.parse(m.data); } catch { return; } const w = this.wait.get(j.req_id); if (w) { this.wait.delete(j.req_id); w.ok(j); } };
    });
  }
  async ask(q) {
    await this.open();
    return new Promise((ok, no) => {
      const id = ++this.id, t = setTimeout(() => { this.wait.delete(id); no(new Error('Deriv не ответил')); }, this.timeout);
      this.wait.set(id, { ok: j => { clearTimeout(t); ok(j); }, no: e => { clearTimeout(t); no(e); } });
      this.ws.send(JSON.stringify({ ...q, req_id: id }));
    });
  }
  async page(tf, start, end) {
    for (let n = 0; ; n++) {
      const j = await this.ask({ ticks_history: SYMBOL, style: 'candles', granularity: tf / 1000, start, end, count: 5000, adjust_start_time: 1 });
      if (!j.error) {
        if (j.echo_req && j.echo_req.ticks_history !== SYMBOL) throw new Error('Deriv ответил по другому символу');
        return clean(j.candles, tf).filter(b => b.t >= start * 1000 && b.t <= end * 1000);
      }
      if (!/rate limit/i.test(j.error.message + j.error.code) || n >= 8) throw new Error('Deriv: ' + (j.error.message || j.error.code));
      await sleep(this.retry);
    }
  }
  // Листаем назад, пока Deriv отдаёт более старые свечи. Пропуски не заполняем.
  async candles(tf, from, to = Date.now()) {
    const all = new Map(), lo = Math.floor(from / 1000); let end = Math.floor(to / 1000);
    while (end > lo) {
      const p = (await this.page(tf, Math.max(lo, end - 4900 * tf / 1000), end)).filter(b => !all.has(b.t));
      if (!p.length) break;
      p.forEach(b => all.set(b.t, b));
      end = p[0].t / 1000 - 1;
      if (end > lo) await sleep(this.pause);
    }
    return [...all.values()].sort((a, b) => a.t - b.t).filter(b => b.t + tf <= to);   // только закрытые
  }
  async tick() {
    const j = await this.ask({ ticks_history: SYMBOL, style: 'ticks', end: 'latest', count: 1 });
    if (j.error) throw new Error('Deriv: ' + j.error.message);
    if (j.echo_req && j.echo_req.ticks_history !== SYMBOL) throw new Error('Deriv ответил по другому символу');
    const h = j.history || {}, t = +(h.times || []).at(-1) * 1000, p = +(h.prices || []).at(-1);
    return t > 0 && p > 0 ? { t, p } : null;
  }
  close() { const w = this.ws; this.ws = this.ready = null; if (w) { w.onclose = w.onerror = null; w.close(); } }
}
module.exports = { Feed, clean, SYMBOL };
