// Собрано из nas-demo/cloud/src командой node nas-demo/cloud/build.js. Руками не править.
// Секретов и внешних import здесь нет. Настройка: nas-demo/cloud/README.md
const files = {
'nas-demo/cloud/src/index.js': function (module, exports, require) {
'use strict';
const { Feed } = require('nas-demo/feed.js'), { Store } = require('nas-demo/cloud/src/store.js'), { run } = require('nas-demo/cloud/src/pass.js'), { api } = require('nas-demo/cloud/src/api.js'), { Socket } = require('nas-demo/cloud/src/socket.js');
const answer = api();
module.exports = {
  fetch: (req, env) => answer(req, env.DB ? new Store(env.DB) : null),
  async scheduled(_, env) {
    if (!env.DB) throw new Error('Нет привязки D1 с именем DB');
    const r = await run({ store: new Store(env.DB), open: () => new Feed({ WS: Socket, timeout: 8e3 }), enabled: env.NAS_DEMO_ENABLED === '1' });
    console.log('nas-demo', r);
  },
};
},
'nas-demo/feed.js': function (module, exports, require) {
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
},
'nas-demo/cloud/src/store.js': function (module, exports, require) {
'use strict';
/* D1. Всё, что меняет один проход, пишется одной транзакцией и только если версия состояния не изменилась.
   Поэтому из двух одновременных запусков записывает один, а сделка, события и итог не расходятся. */
const V = '(SELECT ver FROM state WHERE id = 1) = ?';

class Store {
  constructor(db) { this.db = db; }
  // Отметка расписания ставится всегда, даже на паузе; вместе с ней читаем состояние
  async load(now, on) {
    const db = this.db, [, s, c] = await db.batch([db.prepare('UPDATE beat SET at = ?, enabled = ? WHERE id = 1').bind(now, on ? 1 : 0), db.prepare('SELECT *, (SELECT last FROM prep WHERE id = 1) AS prep FROM state WHERE id = 1'), db.prepare('SELECT tf, n, last, back, ready FROM candles')]);
    const r = s.results[0]; if (!r || c.results.length !== 3) throw new Error('setup');
    return { ...r, pos: r.pos ? JSON.parse(r.pos) : null, feeds: Object.fromEntries(c.results.map(x => [x.tf, x])) };
  }
  async candles(tfs) {
    const q = await this.db.prepare(`SELECT tf, data FROM candles WHERE tf IN (${tfs.map(() => '?').join()})`).bind(...tfs).all();
    return Object.fromEntries(q.results.map(x => [x.tf, x.data]));
  }
  async prep() { const r = (await this.db.prepare('SELECT data FROM prep WHERE id = 1').all()).results[0]; return r && r.data ? JSON.parse(r.data) : null; }
  async used(since) { return new Set((await this.db.prepare('SELECT id FROM used WHERE at > ?').bind(since).all()).results.map(x => x.id)); }

  // p: { state, candles: [{tf,data,n,last,back,ready}], events, used, trades }. Вернёт false, если состояние уже изменил другой запуск
  async commit(ver, p) {
    const db = this.db, q = [];
    for (const c of p.candles || []) q.push(db.prepare(`UPDATE candles SET data = ?, n = ?, last = ?, back = ?, ready = ? WHERE tf = ? AND ${V}`)
      .bind(c.data, c.n, c.last, c.back, c.ready ? 1 : 0, c.tf, ver));
    for (const e of p.events || []) q.push(db.prepare(`INSERT OR IGNORE INTO journal (key, type, at, data) SELECT ?, ?, ?, ? WHERE ${V}`)
      .bind(`${e.type}:${e.id}${e.type === 'skip' ? ':' + e.at : ''}`, e.type, e.at, JSON.stringify(e), ver));
    if (p.prep) q.push(db.prepare(`UPDATE prep SET last = ?, data = ? WHERE id = 1 AND ${V}`).bind(p.prep.last, JSON.stringify(p.prep), ver));
    if (p.used) q.push(db.prepare(`INSERT OR IGNORE INTO used (id, at) SELECT ?, ? WHERE ${V}`).bind(p.used.id, p.used.at, ver));
    for (const t of p.trades || []) {
      // Сначала итог, пока этой сделки ещё нет в таблице: повтор не посчитает её второй раз
      const done = t.status === 'closed', r = done ? t.r : 0;
      q.push(db.prepare(`UPDATE totals SET n = n + ?1, win = win + ?2, cancelled = cancelled + ?3, gain = gain + ?4, loss = loss + ?5,
        eq = eq + ?6, top = max(top, eq + ?6), dd = max(dd, max(top, eq + ?6) - (eq + ?6)) WHERE id = 1 AND NOT EXISTS (SELECT 1 FROM trades WHERE id = ?7) AND (SELECT ver FROM state WHERE id = 1) = ?8`)
        .bind(done ? 1 : 0, r > 0 ? 1 : 0, done ? 0 : 1, Math.max(r, 0), Math.max(-r, 0), r, t.id, ver));
      q.push(db.prepare(`INSERT OR IGNORE INTO trades (id, data) SELECT ?, ? WHERE ${V}`).bind(t.id, JSON.stringify(t), ver));
    }
    const s = { ...p.state }; if ('pos' in s) s.pos = s.pos ? JSON.stringify(s.pos) : null;
    const k = Object.keys(s); q.push(db.prepare(`UPDATE state SET ${k.map(x => x + ' = ?, ').join('')}ver = ver + 1 WHERE id = 1 AND ver = ?`).bind(...k.map(x => s[x]), ver));
    return (await db.batch(q)).at(-1).meta.changes === 1;
  }
  async report(before, limit) {
    const db = this.db, [s, b, t, c, l] = await db.batch([db.prepare('SELECT * FROM state WHERE id = 1'), db.prepare('SELECT * FROM beat WHERE id = 1'), db.prepare('SELECT * FROM totals WHERE id = 1'),
      db.prepare('SELECT tf, n, last, ready FROM candles'), db.prepare('SELECT seq, data FROM trades WHERE seq < ? ORDER BY seq DESC LIMIT ?').bind(before, limit + 1)]);
    return { state: s.results[0], beat: b.results[0], totals: t.results[0], feeds: c.results, trades: l.results };
  }
}
module.exports = { Store };
},
'nas-demo/cloud/src/pass.js': function (module, exports, require) {
'use strict';
/* Один короткий проход: сначала сопровождение позиции по M1, потом история, потом решение по новой M15.
   Хранилище и связь передаются снаружи, поэтому тот же код проверяется без Cloudflare. */
const C = require('nas-demo/config.js'), K = require('nas-demo/core.js'), { clean, SYMBOL } = require('nas-demo/feed.js'), { analyze, prepare, trend } = require('nas-demo/cloud/src/light.js');
const M1 = 6e4, DAY = 864e5;
// need: окно анализа из config.js с запасом, span: глубина как у локального запуска, page: сколько времени берём за один проход
const TF = { [C.tf]: { need: C.bars + 100, span: 40 * DAY, page: 4 * DAY }, [C.htf]: { need: C.htfBars + 20, span: 200 * DAY, page: 64 * DAY }, [C.day]: { need: C.dayBars + 10, span: 90 * DAY, page: 90 * DAY } };
const LIST = [C.tf, C.htf, C.day], CATCH = 480 * M1;

const fail = code => Object.assign(new Error(code), { code });
async function ask(f, q) {
  let j; try { j = await f.ask(q); } catch (e) { throw fail(/не ответил/.test(e.message) ? 'timeout' : 'offline'); }
  if (j.error) throw fail(/rate.?limit/i.test(`${j.error.code} ${j.error.message}`) ? 'limit' : 'refused');
  return j;
}
const same = j => { if (!j.echo_req || j.echo_req.ticks_history !== SYMBOL) throw fail('symbol'); return j; };
// Только закрытые свечи внутри запрошенного отрезка
async function candles(f, tf, from, to) {
  const j = same(await ask(f, { ticks_history: SYMBOL, style: 'candles', granularity: tf / 1000, start: Math.floor(from / 1000), end: Math.floor(to / 1000), count: 1000, adjust_start_time: 1 }));
  return clean(j.candles, tf).filter(x => x.t >= from && x.t + tf <= to);
}
async function tick(f) {
  const h = same(await ask(f, { ticks_history: SYMBOL, style: 'ticks', end: 'latest', count: 1 })).history || {}, t = +(h.times || []).at(-1) * 1000, p = +(h.prices || []).at(-1);
  return t > 0 && p > 0 ? { t, p } : null;
}
// Закрыт ли рынок, говорит сам Deriv. Тишина в тиках этого не доказывает
async function market(f) {
  const s = ((await ask(f, { active_symbols: 'brief' })).active_symbols || []).find(x => (x.underlying_symbol || x.symbol) === SYMBOL);
  if (!s) throw fail('symbol');
  return s.exchange_is_open === 1 && !s.is_trading_suspended ? 'open' : 'closed';
}
/* Свечи лежат в базе строкой JSON. Новые дописываются к строке: разбирать и собирать заново
   всю историю каждый раз слишком дорого для 10 мс CPU. m это строка таблицы candles без самих данных. */
const pack = l => JSON.stringify(l.map(x => ({ t: x.t, open: x.open, high: x.high, low: x.low, close: x.close }))), KEY = t => `{"t":${t},`;
const row = (m, data, n, last, more) => ({ tf: m.tf, data, n, last, back: m.back, ready: m.ready, ...more });
function after(m, text, l) {                                                   // l перекрывает конец истории и заменяет его
  if (!l.length) return row(m, text, m.n, m.last);
  const old = l.filter(x => x.t <= m.last).length, at = old ? text.lastIndexOf(KEY(l[0].t)) : -1, last = Math.max(m.last, l.at(-1).t);
  if (!m.n) return row(m, pack(l), l.length, last);
  if (at > 0) return row(m, text.slice(0, at) + pack(l).slice(1), m.n - JSON.parse('[' + text.slice(at)).length + l.length, last);
  const add = l.filter(x => x.t > m.last); return add.length ? row(m, text.slice(0, -1) + ',' + pack(add).slice(1), m.n + add.length, last) : row(m, text, m.n, m.last);
}
function before(m, text, l) {                                                  // страница прогрева, старше уже собранного
  if (!m.n) return row(m, pack(l), l.length, l.length ? l.at(-1).t : 0);
  const first = parseInt(text.slice(6), 10), add = l.filter(x => x.t < first); return add.length ? row(m, pack(add).slice(0, -1) + ',' + text.slice(1), m.n + add.length, m.last) : row(m, text, m.n, m.last);
}
function trim(r, list, keep) { const k = list.length - keep; return k < 1 ? r : { ...r, data: '[' + r.data.slice(r.data.indexOf(KEY(list[k].t))), n: keep }; }
function cutHead(r, keep) { let i = 0; for (let k = r.n - keep; k > 0; k--) i = r.data.indexOf('{"t":', i + 1); return { ...r, data: '[' + r.data.slice(i), n: keep }; }
const COLD = m => ({ tf: m.tf, data: '[]', n: 0, last: 0, back: 0, ready: 0 });

async function run({ store, open, enabled, clock = Date.now }) {
  const now = clock(), s = await store.load(now, enabled);
  if (!enabled) return 'paused';
  if (s.next_at > now) return 'wait';
  const p = { state: { started_at: s.started_at || now }, candles: [], events: [], trades: [] }, f = open();
  const save = async (status, ok = clock()) => { Object.assign(p.state, { status, ok_at: ok, fails: 0, next_at: 0 }); return await store.commit(s.ver, p) ? status : 'busy'; };
  const apply = r => {
    p.events.push(...r.events); if (r.managed) p.state.managed = r.managed; if (r.candle) p.state.candle = r.candle;
    if (!('pos' in r)) return;
    const live = r.pos.status === 'open' || r.pos.status === 'pending';
    s.pos = p.state.pos = live ? r.pos : null; if (!live) p.trades.push(K.outcome(r.pos));
    if (r.candle) p.used = { id: r.pos.id, at: r.at };
  };
  try {
    // 1. Позиция: пропущенные M1 по порядку, кусками
    if (s.pos) {
      const from = Math.max(s.managed, s.pos.at) - M1, end = Math.min(now, from + CATCH), r = K.manage(s, await candles(f, M1, from, end), now);
      if (r) apply(r);
      if (s.pos && end < now - 10 * M1) p.state.managed = Math.max(p.state.managed || s.managed, Math.floor(end / M1) * M1);   // пустой отрезок, рынок не работал
      if (end < now) { p.state.why = null; return await save('catchup'); }
    }
    // 2. Прогрев: одна страница одного периода за проход, вглубь
    const cold = LIST.find(tf => !s.feeds[tf].ready);
    if (cold) {
      const m = s.feeds[cold], T = TF[cold], low = now - T.span, to = m.back || now, from = Math.max(low, to - T.page);
      const r = before(m, (await store.candles([cold]))[cold], await candles(f, cold, Math.floor(from / cold) * cold, to)), ready = r.n >= T.need || from <= low;
      p.candles.push({ ...r, back: from, ready }); p.state.why = null; if (cold === C.htf) p.state.dir = null;
      return await save('warmup');
    }
    /* 3. Новая M15. Первая минута: догружаем свечи и тренд H4. Вторая: решение по уже сохранённому.
       Вместе они не укладываются в 10 мс CPU. Если первая минута пропала, делаем всё сразу: свеча годна 2 минуты.
       Опоздавшую свечу закрываем без расчёта, поэтому оборванный проход не может повторяться бесконечно. */
    const senior = async () => {                                               // H4 и D1: догрузить, пересчитать тренд. true: история устарела, прогрев заново
      for (const tf of [C.htf, C.day]) {
        const q = s.feeds[tf], first = tf === C.htf && dir === null; if (now - q.last > TF[tf].page) { p.candles.push(COLD(q)); p.state.why = null; return true; }
        const l = q.last + 2 * tf > now ? [] : await candles(f, tf, q.last, now); if (!(l.length && l.at(-1).t > q.last) && !first) continue;
        const r = after(q, (await store.candles([tf]))[tf], l); if (tf === C.htf) { const list = JSON.parse(r.data); dir = p.state.dir = trend(list.slice(-C.htfBars)); p.candles.push(trim(r, list, TF[tf].need)); } else p.candles.push(r);
      }
      return false;
    };
    const slot = Math.floor(now / C.tf) * C.tf - C.tf, m = s.feeds[C.tf]; let has = false, text = null, dir = s.dir, last = m.last;
    if (slot > s.candle) {
      if (last < slot) {
        const from = last - 3 * C.tf, to = Math.min(now, from + TF[C.tf].page), fresh = await candles(f, C.tf, from, to);
        if (to < now) {                                                        // долгая пауза: догоняем историю, решений нет
          // Пустой отрезок: сдвинуть нечего, начинаем прогрев заново с текущего момента
          p.candles.push(fresh.length && fresh.at(-1).t > last ? after(m, (await store.candles([C.tf]))[C.tf], fresh) : COLD(m));
          p.state.why = null; return await save('warmup');
        }
        if (fresh.length && fresh.at(-1).t > last) { const r = after(m, (await store.candles([C.tf]))[C.tf], fresh); text = r.data; last = r.last; p.candles.push(r); has = true; }
      }
      const at = last + C.tf; if (now - at <= C.candleAge && (has || dir === null)) { if (await senior()) return await save('warmup'); }
      if (last > s.candle && s.pos) { p.state.candle = last; p.state.why = null; p.state.market = has ? 'open' : s.market; has = true; }
      else if (last > s.candle && now - at > C.candleAge) { p.state.candle = last; p.state.why = 'late'; has = has || null; }
      else if (last > s.candle && (p.candles.length === 0 || now - at > 55e3)) {
        has = true;
        const d = p.candles.find(x => x.tf === C.day), t = await store.candles([...(text ? [] : [C.tf]), ...(d ? [] : [C.day])]), m15 = JSON.parse(text || t[C.tf]), d1 = JSON.parse(d ? d.data : t[C.day]);
        s.used = await store.used(now - 60 * DAY); const prep = await store.prep();
        // Тренд H4 уже посчитан, поэтому вместо свечей H4 передаём только их количество
        const h4 = Array.from({ length: Math.min(s.feeds[C.htf].n, C.htfBars) }, () => ({ t: 0 }));
        let head = null; const look = (b, h, d) => { const a = analyze(b, h, d, dir, prep); head = a ? a.head : 'few'; return a; };
        const done = K.onCandle(s, { m15, h4, d1 }, await tick(f), clock(), look);
        apply(done); p.state.why = done.events.some(e => e.type === 'skip') ? 'tick' : head === 'signal' && !done.pos ? 'used' : head; p.state.market = 'open';
      } else if (p.candles.length) { has = true; p.state.market = 'open'; }
      // Лишний хвост истории отрезаем изредка, сотней свечей сразу
      const big = p.candles.find(x => x.tf === C.tf); if (big && big.n > TF[C.tf].need + 100) Object.assign(big, cutHead(big, TF[C.tf].need));
    }
    /* 4. Свободная минута. Если оборванный проход оставил H4 или D1 без новой свечи, догоняем; иначе готовим расчёт к следующей M15.
       Источник в эту минуту не спрашиваем, поэтому время последней проверки не меняем */
    if (has === false && !s.pos) {
      if (dir === null || [C.htf, C.day].some(tf => s.feeds[tf].last + 2 * tf <= m.last)) { if (await senior()) return await save('warmup'); }
      else if (s.status === 'watch' && s.prep !== m.last && m.n >= C.bars) { p.prep = prepare(JSON.parse((await store.candles([C.tf]))[C.tf]).slice(1 - C.bars)); return await save('watch', s.ok_at); }
    }
    // 5. Ничего нового: проверяем, что источник жив, и отличаем закрытый рынок от запоздавших данных
    if (!has) {
      const t = await tick(f), age = t ? clock() - t.t : Infinity;
      if (age < M1) p.state.market = 'open';
      else { p.state.market = await market(f); if (p.state.market === 'open' && age > 3 * M1) return await save('stale'); }
    }
    return await save(p.state.market === 'closed' ? 'closed' : 'watch');
  } catch (e) {
    if (!e.code) throw e;
    const fails = s.fails + 1;                                                 // журнал и свечи не трогаем, пауза растёт: 1, 2, 4… до 30 минут
    await store.commit(s.ver, { state: { started_at: p.state.started_at, status: 'offline', why: e.code, fails, next_at: now + Math.min(30, 2 ** (fails - 1)) * M1 - 5e3 } });
    return 'offline';
  } finally { f.close(); }
}
module.exports = { run, TF };
},
'nas-demo/config.js': function (module, exports, require) {
'use strict';
// Параметры опыта NAS100. Все расстояния в пунктах индекса, результаты в R. Долларов, лотов и цены пункта здесь нет.
module.exports = {
  symbol: 'OTC_NDX',
  tf: 9e5, htf: 144e5, day: 864e5,
  bars: 1000, htfBars: 500, dayBars: 60,   // сколько закрытых свечей видит анализ (как у золота)
  minHtf: 200,                             // без 200 свечей H4 нет EMA 200, решений не принимаем
  wait: 6 * 36e5,                          // лимитный ордер ждёт 6 часов (как у золота)
  maxStopAtr: 0,                           // 0: предела стопа нет. Из 2, 3 и 0 выбрано только на участке разработки, см. README
  spread: 2, slip: 1,                      // допущения теста, не условия брокера
  split: '2026-09-01',                     // до даты разработка, с даты контроль; назначено до первого прогона
  tickAge: 15e3, candleAge: 12e4,          // бумажный режим: старше значит устарело, входа нет
};
},
'nas-demo/core.js': function (module, exports, require) {
'use strict';
// Чистая логика бумажного режима: без файлов, процессов и сети. Один код для локального запуска и для облака.
const C = require('nas-demo/config.js'), E = require('nas-demo/engine.js');

const ev = (type, p, at, more) => ({ type, id: p.id, at, side: p.dir > 0 ? 'BUY' : 'SELL', entry: p.entry, stop: p.stop, target: p.target, ...more });

// Прогоняем открытую позицию по закрытым M1. Если в одной M1 задето два уровня, считается стоп.
function manage(st, m1, now) {
  if (!st.pos) return null;
  const pos = { ...st.pos }, events = []; let managed = st.managed;
  for (const x of m1) {
    if (x.t < Math.max(st.managed, pos.at) || x.t + 6e4 > now) continue;
    const was = pos.status; E.step(pos, x, 6e4, C, null); managed = x.t + 6e4;
    if (was === 'pending' && pos.status !== 'pending' && pos.status !== 'cancel') events.push(ev('open', pos, pos.openAt, { fill: pos.fill }));
    if (pos.status === 'cancel') events.push(ev('cancel', pos, pos.closeAt, { why: pos.why }));
    if (pos.status === 'closed') events.push(ev('close', pos, pos.closeAt, { res: pos.res, exit: pos.exit, r: +pos.r.toFixed(3) }));
    if (pos.status === 'cancel' || pos.status === 'closed') break;
  }
  return managed > st.managed ? { at: now, managed, events, pos } : null;
}

// Новая закрытая M15. Каждая свеча обрабатывается один раз; устаревшие данные дают запись о пропуске, но не вход.
function onCandle(st, D, tick, now, analyze) {
  const b = D.m15.at(-1); if (!b || b.t <= st.candle) return null;
  const at = b.t + C.tf, row = { at: now, candle: b.t, events: [] };
  if (st.pos) return row;
  const why = now - at > C.candleAge ? 'свеча устарела' : !tick || now - tick.t > C.tickAge || tick.t < at ? 'нет свежего тика' : '';
  const { signal } = E.decide(D.m15, D.h4, D.d1, at, C, analyze);
  if (!signal || st.used.has(signal.id)) return row;
  if (why) { row.events.push(ev('skip', signal, now, { why })); return row; }
  const pos = E.place(signal, tick.p, now, C);
  row.events.push(ev('signal', signal, now, { rr: signal.rr }));
  if (pos.status === 'open') row.events.push(ev('open', pos, now, { fill: pos.fill }));
  if (pos.status === 'cancel') row.events.push(ev('cancel', pos, now, { why: pos.why }));
  row.pos = pos; row.managed = Math.ceil(now / 6e4) * 6e4;   // текущую минуту не разбираем: её начало было до входа
  return row;
}

// Что из сделки попадает в отчёт
const outcome = ({ id, dir, at, entry, stop, target, status, why, res, fill, exit, openAt, closeAt, r }) => ({ id, dir, at, entry, stop, target, status, why, res, fill, exit, openAt, closeAt, r });
module.exports = { manage, onCandle, outcome };
},
'nas-demo/engine.js': function (module, exports, require) {
'use strict';
// Правила опыта NAS100. Один и тот же код решает и в бэктесте, и в бумажном режиме.
const ICT = require('site/ict.js');

const closedBy = (list, tf, at) => { let lo = 0, hi = list.length; while (lo < hi) { const m = lo + hi >> 1; if (list[m].t + tf <= at) lo = m + 1; else hi = m; } return lo; };

// Решение на закрытии последней свечи M15. bars, htf, daily могут быть длиннее: берём только закрытое к моменту at.
// analyze: облако подставляет облегчённый расчёт с тем же ответом (cloud/src/light.js)
function decide(bars, htf, daily, at, C, analyze = ICT.analyze) {
  const n = closedBy(bars, C.tf, at), b = bars.slice(Math.max(0, n - C.bars), n);
  const hn = closedBy(htf, C.htf, at), h = htf.slice(Math.max(0, hn - C.htfBars), hn);
  if (b.length < 50 || h.length < C.minHtf) return { why: 'мало истории' };
  const today = Math.floor(b.at(-1).t / C.day) * C.day, cur = b.filter(x => x.t >= today);
  const dn = closedBy(daily, C.day, today), d = daily.slice(Math.max(0, dn - C.dayBars), dn);
  // Текущий день собираем из уже закрытых M15: PDH/PDL тогда берутся с вчерашнего закрытого дня
  d.push({ t: today, open: cur[0].open, high: Math.max(...cur.map(x => x.high)), low: Math.min(...cur.map(x => x.low)), close: cur.at(-1).close });
  const r = analyze(b, h, d, { htfName: 'H4', now: new Date(at), maxStop: C.maxStopAtr ? C.maxStopAtr * ICT.atr(b).at(-1) : 0 });
  if (!r || !r.trade) return { why: r ? r.head : 'мало истории' };
  const t = r.trade;
  return { signal: { id: `${t.dir > 0 ? 'B' : 'S'}${b[t.i].t}`, at, dir: t.dir, entry: t.entry, stop: t.stop, target: t.target, rr: t.rr, market: !!t.inZone, atr: r.atr } };
}

// Цена в свечах считается серединой. Покупаем по середине + спред/2, продаём по середине − спред/2.
// Проскальзывание добавляем к входу по рынку и к стопу. Лимит и тейк исполняем ровно по уровню, без улучшения.
function place(s, open, at, C) {
  const p = { ...s, status: s.market ? 'open' : 'pending', risk: Math.abs(s.entry - s.stop) };
  if (!s.market) return p;
  p.fill = open + s.dir * (C.spread / 2 + C.slip); p.openAt = at;
  // Рынок успел уйти за стоп или тейк до входа: сделки нет
  if ((open - s.stop) * s.dir <= C.spread / 2 || (s.target - open) * s.dir <= C.spread / 2) { p.status = 'cancel'; p.why = 'цена ушла до входа'; p.closeAt = at; }
  return p;
}

const R = (p, exit) => (exit - p.fill) * p.dir / p.risk;
const end = (p, res, exit, at) => Object.assign(p, { status: 'closed', res, exit, closeAt: at, r: R(p, exit) });

/* Одна закрытая свеча x длительностью ms. fine(x) отдаёт более мелкие свечи внутри x.
   Если внутри свечи задето больше одного уровня, порядок смотрим по мелким свечам;
   если и там неясно, считаем худший вариант: сначала вход, потом стоп. */
function step(p, x, ms, C, fine) {
  if (p.status !== 'pending' && p.status !== 'open') return p;
  const d = p.dir, half = C.spread / 2, bid = v => v - d * half;              // цена закрытия позиции
  const worst = d > 0 ? x.low : x.high, best = d > 0 ? x.high : x.low;
  if (p.status === 'pending' && x.t - p.at >= C.wait) return Object.assign(p, { status: 'cancel', why: 'ордер ждал 6 часов', closeAt: x.t });
  const hitE = p.status === 'pending' && (p.entry - (worst + d * half)) * d >= 0;
  const hitS = (bid(worst) - p.stop) * d <= 0, hitT = (bid(best) - p.target) * d >= 0;
  const many = p.status === 'pending' ? (hitE && (hitS || hitT)) : hitS && hitT;
  if (many && fine) {
    const f = fine(x);
    if (f && f.length) { for (const y of f) step(p, y, 6e4, C, null); p.fine = true; return p; }
  }
  if (many) p.guess = true;
  const at = x.t + ms;
  if (p.status === 'pending') {
    if (!hitE) return hitT ? Object.assign(p, { status: 'cancel', why: 'цель достигнута без входа', closeAt: at }) : p;
    Object.assign(p, { status: 'open', fill: p.entry, openAt: at });
    if (hitS) return end(p, 'sl', gap(p, x, d, half, C), at);
    return p;                                                                 // тейк в свече входа не засчитываем: порядок неизвестен
  }
  if (hitS) return end(p, 'sl', gap(p, x, d, half, C), at);
  if (hitT) return end(p, 'tp', p.target, at);
  return p;
}
// Стоп исполняется по уровню, а если свеча открылась уже за ним, то по цене открытия. Плюс проскальзывание.
const gap = (p, x, d, half, C) => (d > 0 ? Math.min(p.stop, x.open - half) : Math.max(p.stop, x.open + half)) - d * C.slip;

function stats(list) {
  const c = list.filter(x => x.status === 'closed'), w = c.filter(x => x.r > 0), l = c.filter(x => x.r <= 0);
  const sum = a => a.reduce((s, x) => s + x.r, 0), f = (v, k = 2) => +v.toFixed(k);
  let eq = 0, top = 0, dd = 0; c.forEach(x => { eq += x.r; top = Math.max(top, eq); dd = Math.max(dd, top - eq); });
  return { n: c.length, win: w.length, winPct: c.length ? f(100 * w.length / c.length, 1) : null, avgR: c.length ? f(sum(c) / c.length, 3) : null,
    totalR: f(sum(c)), maxDD: f(dd), pf: l.length && sum(l) ? f(sum(w) / -sum(l)) : null };
}
module.exports = { decide, place, step, stats, closedBy };
},
'site/ict.js': function (module, exports, require) {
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
},
'nas-demo/cloud/src/light.js': function (module, exports, require) {
'use strict';
/* Тот же ответ, что у ICT.analyze без объёма, но в пределах 10 мс CPU бесплатного Worker.
   Правила не свои: окна, пороги и порядок взяты из site/ict.js. Там каждая зона и каждый уровень заново
   проходят всю историю; здесь лишние отсекаются заранее по накопленным минимумам и максимумам.
   Считается только сторона тренда H4: против него опыт не входит. Совпадение с исходником проверяет тест. */
const ICT = require('site/ict.js'), P = ICT.P;
const week = t => Math.floor((t / 864e5 + 3) / 7);

// ext[k]: худшая для уровня цена на свечах k..to
function ahead(b, to, side) {
  const e = new Array(to + 2).fill(-side * Infinity);
  for (let k = to; k >= 0; k--) e[k] = side > 0 ? Math.max(e[k + 1], b[k].high) : Math.min(e[k + 1], b[k].low);
  return e;
}
const hit = (x, p, side) => side > 0 ? x.high > p : x.low < p;
// Первая свеча, где уровень снят, но только если это случилось не раньше from; −1 не снят, −2 снят раньше
function swept(b, p, start, from, side, e) {
  if (start < from && (side > 0 ? e[start] > p : e[start] < p)) return -2;
  for (let j = Math.max(start, from); j < b.length; j++) if (hit(b[j], p, side)) return j;
  return -1;
}
// Максимумы и минимумы прошлого дня и прошлой недели
function dayLevels(b, daily, side) {
  if (!daily || daily.length <= 2) return [];
  const last = b.length - 1, start = daily.at(-1).t, pd = daily.at(-2), cw = week(start), pw = daily.filter(x => week(x.t) === cw - 1);
  const at = f => { const i = b.findIndex(f); return i < 0 ? last : i; }, out = [[side > 0 ? pd.high : pd.low, at(x => x.t >= start)]];
  if (pw.length) out.push([side > 0 ? Math.max(...pw.map(x => x.high)) : Math.min(...pw.map(x => x.low)), at(x => week(x.t) === cw)]);
  return out;
}

/* Заготовка для следующей свечи. Уровни, ATR и структура идут слева направо, поэтому для окна,
   к которому добавится одна свеча, их можно посчитать заранее, в свободную минуту, и потом сделать один шаг. */
const start = () => ({ n: 0, hi: [], lo: [], a: [], s: 0, ev: [], sh: null, sl: null, tr: 0 });
function steps(p, b) {
  for (let j = p.n; j < b.length; j++) {
    const x = b[j], y = b[j - 1], tr = j ? Math.max(x.high - x.low, Math.abs(x.high - y.close), Math.abs(x.low - y.close)) : x.high - x.low, n = P.atrLen;
    if (j < n) { p.s += tr; p.a.push(p.s / (j + 1)); } else p.a.push((p.a[j - 1] * (n - 1) + tr) / n);
    const i = j - 2; if (i >= 2) { const q = b[i].high, w = b[i].low, h1 = b[i - 1], h2 = b[i - 2]; if (q > h1.high && q > h2.high && q >= y.high && q >= x.high) p.hi.push({ i, p: q, conf: j }); if (w < h1.low && w < h2.low && w <= y.low && w <= x.low) p.lo.push({ i, p: w, conf: j }); }
    if (j >= 2) { const o = b[j - 2]; if (y.high > o.high && y.high >= x.high) p.sh = y.high; if (y.low < o.low && y.low <= x.low) p.sl = y.low; }
    if (p.sh !== null && x.close > p.sh) { p.ev.push({ dir: 1, i: j }); p.sh = null; } else if (p.sl !== null && x.close < p.sl) { p.ev.push({ dir: -1, i: j }); p.sl = null; }
  }
  p.n = b.length; return p;
}
// b: окно без самой старой свечи. first и last проверяют, что заготовка именно для этого окна
const prepare = b => ({ ...steps(start(), b), first: b[0].t, last: b.at(-1).t });
const ready = (p, b) => p && p.n === b.length - 1 && p.first === b[0].t && p.last === b.at(-2).t ? p : start();

// dir: готовое направление H4, prep: заготовка. Без них всё считается на месте
function analyze(b, htf, daily, dir, prep) {
  if (!b || b.length < 50) return null;
  const d = typeof dir === 'number' ? dir : ICT.bias(htf).dir, last = b.length - 1, px = b[last].close;
  if (!d) return { head: 'trend', trade: null };
  const none = { head: 'setup', trade: null }, sw = steps(ready(prep, b), b), a = sw.a;

  // 1. Последнее снятие ликвидности против тренда за lookback свечей
  const from = Math.max(0, b.length - P.lookback), s = -d, e = ahead(b, from - 1, s); let si = -1;
  const see = (p, start) => { const j = swept(b, p, start, from, s, e); if (j > si && (s > 0 ? b[j].close < p : b[j].close > p)) si = j; };
  (s > 0 ? sw.hi : sw.lo).forEach(x => see(x.p, x.conf + 1)); dayLevels(b, daily, s).forEach(([p, i]) => see(p, i));
  if (si < 0) return none;

  // 2. Слом структуры
  const mss = sw.ev.find(x => x.dir === d && x.i >= si && x.i - si <= P.mssWithin);
  if (!mss) return none;

  // 3. Самая новая рабочая зона: FVG после снятия или IFVG, перевёрнутая после снятия
  const before = new Array(si + 2).fill(d * Infinity);                       // лучшее для d закрытие до снятия; зона не должна перевернуться раньше
  for (let k = si - 1; k >= 0; k--) before[k] = d > 0 ? Math.max(before[k + 1] === Infinity ? -Infinity : before[k + 1], b[k].close) : Math.min(before[k + 1] === -Infinity ? Infinity : before[k + 1], b[k].close);
  let zone = null;
  for (let i = last; i >= 2 && !zone; i--) {
    const x = b[i - 2], z = b[i], min = P.fvgMin * a[i];
    const g = z.low > x.high && z.low - x.high >= min ? { dir: 1, lo: x.high, hi: z.low } : z.high < x.low && x.low - z.high >= min ? { dir: -1, lo: z.high, hi: x.low } : null;
    if (!g) continue;
    if (g.dir === d) {                                                       // своя FVG: родилась после снятия и не пробита за середину
      if (i < si) continue;
      const ce = (g.lo + g.hi) / 2; let ok = true;
      for (let j = i + 1; j <= last && ok; j++) if (d > 0 ? b[j].close < ce : b[j].close > ce) ok = false;
      if (ok) zone = { ...g, since: i };
    } else {                                                                 // чужая FVG: пробита телом насквозь после снятия
      if (i + 1 < si && (d > 0 ? before[i + 1] > g.hi : before[i + 1] < g.lo)) continue;
      let inv = -1, end = false;
      for (let j = Math.max(i + 1, si); j <= last && !end; j++) { if (d > 0 ? b[j].close > g.hi : b[j].close < g.lo) { if (inv < 0) inv = j; else end = true; } }   // второе такое закрытие снимает зону, как в ict.js
      if (inv >= 0 && !end) zone = { ...g, since: inv };
    }
  }
  if (!zone) return none;

  // 4. Вход, стоп и цель
  const since = zone.since; let ext = d > 0 ? b[si].low : b[si].high;
  for (let j = si; j <= Math.max(mss.i, since); j++) ext = d > 0 ? Math.min(ext, b[j].low) : Math.max(ext, b[j].high);
  const inZone = px <= zone.hi && px >= zone.lo, entry = inZone ? px : d > 0 ? zone.hi : zone.lo;
  const stop = ext - d * P.stopPad * a[last], risk = (entry - stop) * d;
  if (risk <= 0) return none;
  const e2 = ahead(b, since, d), lv = [];
  (d > 0 ? sw.hi : sw.lo).forEach(x => { const j = swept(b, x.p, x.conf + 1, since + 1, d, e2); if (j !== -2) lv.push({ p: x.p, free: j < 0 }); });
  const free = lv.filter(x => x.free);                                       // равные вершины и донья: остаётся одна из пары
  free.forEach((l, k) => { const twin = free.slice(k + 1).find(o => Math.abs(o.p - l.p) <= P.eqTol * a[last]); if (twin) { l.dup = false; twin.dup = true; } });
  dayLevels(b, daily, d).forEach(([p, i]) => { if (swept(b, p, i, since + 1, d, e2) !== -2) lv.push({ p }); });
  let target = entry + d * 2 * risk, near = Infinity;
  for (const l of lv) { const far = (l.p - entry) * d; if (!l.dup && far > 0 && far >= P.minRR * risk && far < near) { near = far; target = l.p; } }
  for (let j = since + 1; j <= last; j++) if (d > 0 ? b[j].low <= stop || b[j].high >= target : b[j].high >= stop || b[j].low <= target) return none;
  return { head: 'signal', atr: a[last], trade: { dir: d, entry, stop, target, rr: Math.abs(target - entry) / risk, i: since, inZone } };
}
module.exports = { analyze, prepare, trend: h => ICT.bias(h).dir };
},
'nas-demo/cloud/src/api.js': function (module, exports, require) {
'use strict';
// Публичный отчёт: только чтение, только обезличенное демо. Записи, журнала событий и свечей здесь нет
const C = require('nas-demo/config.js');
const ORIGIN = 'https://diyorismatullayev51-creator.github.io', PAGE = 50, FRESH = 18e4;
const NEED = { [C.tf]: C.bars, [C.htf]: C.htfBars, [C.day]: C.dayBars }, NAME = { [C.tf]: 'm15', [C.htf]: 'h4', [C.day]: 'd1' };

function build(r, now) {
  const s = r.state, b = r.beat, t = r.totals, list = r.trades.slice(0, PAGE), pos = s.pos ? JSON.parse(s.pos) : null, on = b.enabled === 1;
  return {
    kind: 'monvy-nas-demo', version: 1, symbol: C.symbol, exportedAt: now, startedAt: s.started_at, running: on && !!b.at && now - b.at < FRESH, lastCandle: s.candle || null,
    costs: { spread: C.spread, slip: C.slip },
    position: pos && { dir: pos.dir, at: pos.at, entry: pos.entry, stop: pos.stop, target: pos.target, status: pos.status },
    trades: list.map(x => JSON.parse(x.data)),
    cloud: { enabled: on, beatAt: b.at, checkedAt: s.ok_at, status: s.status, why: s.why, market: s.market, nextAt: s.next_at > now ? s.next_at : null,
      history: Object.fromEntries(r.feeds.map(x => [NAME[x.tf], { have: Math.min(x.n, NEED[x.tf]), need: NEED[x.tf], ready: x.ready === 1 }])) },
    total: { n: t.n, win: t.win, cancelled: t.cancelled, gain: t.gain, loss: t.loss, total: t.eq, dd: t.dd },
    next: r.trades.length > PAGE ? list.at(-1).seq : null,
  };
}

// Короткий кэш и предел частоты живут в памяти экземпляра: это защита бесплатного лимита, а не авторизация
function api({ ttl = 15e3, perMinute = 120 } = {}) {
  const cache = new Map(); let win = 0, hits = 0;
  return async (req, store, now = Date.now()) => {
    const url = new URL(req.url), from = req.headers.get('Origin'), h = { 'Cache-Control': 'public, max-age=15', 'X-Content-Type-Options': 'nosniff', Vary: 'Origin' };
    if (from === ORIGIN) h['Access-Control-Allow-Origin'] = ORIGIN;
    const say = (code, body, more) => new Response(body === null ? null : JSON.stringify(body), { status: code, headers: { ...h, ...(body === null ? {} : { 'Content-Type': 'application/json; charset=utf-8' }), ...(code > 299 ? { 'Cache-Control': 'no-store' } : {}), ...more } });
    if (url.pathname !== '/v1/nas-demo') return say(404, { error: 'not_found' });
    if (req.method === 'OPTIONS') return say(204, null, { 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Max-Age': '86400' });
    if (req.method !== 'GET') return say(405, { error: 'read_only' }, { Allow: 'GET, OPTIONS' });
    const q = [...url.searchParams], v = q.length ? q[0][1] : '';
    if (q.length > 1 || (q.length && (q[0][0] !== 'before' || !/^[1-9]\d{0,14}$/.test(v)))) return say(400, { error: 'bad_request' });
    if (now - win >= 6e4) { win = now; hits = 0; }
    if (++hits > perMinute) return say(429, { error: 'slow_down' }, { 'Retry-After': '60' });
    const old = cache.get(v); if (old && now - old.at < ttl) return say(200, old.body);
    try {
      if (!store) throw new Error('setup');
      const body = build(await store.report(v ? +v : Number.MAX_SAFE_INTEGER, PAGE), now);
      if (cache.size > 20) cache.clear(); cache.set(v, { at: now, body });
      return say(200, body);
    } catch (e) { return say(503, { error: !store || /no such table|setup|undefined/.test(e.message) ? 'setup' : 'unavailable' }); }   // подробности только в журнале Cloudflare
  };
}
module.exports = { api, build, ORIGIN };
},
'nas-demo/cloud/src/socket.js': function (module, exports, require) {
'use strict';
// Исходящий WebSocket в Workers открывается через fetch. Снаружи тот же вид, который ждёт nas-demo/feed.js
class Socket {
  constructor(url, wait = 8e3) {
    this.dead = false;
    const late = setTimeout(() => { if (!this.ws) { this.dead = true; this.onerror && this.onerror(); } }, wait);
    fetch(url.replace(/^wss:/, 'https:'), { headers: { Upgrade: 'websocket' } }).then(r => {
      const ws = r.webSocket; if (!ws) throw new Error('нет WebSocket');
      ws.accept(); if (this.dead) return ws.close();
      this.ws = ws; clearTimeout(late);
      ws.addEventListener('message', m => this.onmessage && this.onmessage({ data: m.data }));
      ws.addEventListener('close', () => this.onclose && this.onclose());
      ws.addEventListener('error', () => this.onerror && this.onerror());
      this.onopen && this.onopen();
    }).catch(() => { clearTimeout(late); this.onerror && this.onerror(); });
  }
  send(x) { this.ws.send(x); }
  close() { this.dead = true; if (this.ws) try { this.ws.close(); } catch { /* уже закрыт */ } }
}
module.exports = { Socket };
},
};
const cache = {};
const require = id => { if (!cache[id]) { cache[id] = { exports: {} }; files[id].call(cache[id].exports, cache[id], cache[id].exports, require); } return cache[id].exports; };
export default require('nas-demo/cloud/src/index.js');
