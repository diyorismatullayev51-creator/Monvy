'use strict';
/* Один короткий проход: сначала сопровождение позиции по M1, потом история, потом решение по новой M15.
   Хранилище и связь передаются снаружи, поэтому тот же код проверяется без Cloudflare. */
const C = require('../../config.js'), K = require('../../core.js'), { clean, SYMBOL } = require('../../feed.js'), { analyze, prepare, trend } = require('./light.js');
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
