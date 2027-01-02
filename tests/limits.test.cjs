// Общие лимиты, праздники, ручные закрытия, стопы при разрыве, повторные заявки, состояние стратегий
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const SENT = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'monvy-')), 'sent.json'); process.env.MONVY_SENT_FILE = SENT;
const L = require('../agent/limits.js'), C = require('../agent/closes.js'), { health } = require('../agent/health.js'), { judge, netOf, dayPnl } = require('../agent/outcome.js');
const { execute, cfg } = require('../agent/run.js'), { protect } = require('../agent/guard.js');
const M5 = 3e5, H = 36e5, NOW = Date.UTC(2027, 0, 5, 10, 0, 15), iso = t => new Date(t).toISOString();
const bars = (from, to, px = 3500) => { const a = []; for (let t = Math.ceil(from / M5) * M5; t <= to; t += M5) a.push({ t, open: px, high: px + 1, low: px - 1, close: px }); return a; };
const open = (risk, x = {}) => ({ at: iso(NOW - 9e5), sym: 'XAUUSD', src: 'deriv', h4: true, trade: { side: 'BUY', entry: 3500, stop: 3500 - risk, target: 3600, lot: .01, inZone: true }, result: { res: 'open', fillAt: NOW - 9e5 }, ...x });
const gold = { open: true, at: () => true };

test('рынок открыт только со свежими свечами золота: праздник, перерыв, нет связи', async () => {
  const get = (a, b) => async (ms, from, now) => bars(Math.max(a, from), Math.min(b, now));
  let g = await L.goldState(NOW, get(0, NOW)); assert.equal(g.open, true); assert.equal(g.at(NOW - 2 * H), true);
  const xmas = Date.UTC(2026, 11, 25, 12); g = await L.goldState(xmas, get(0, Date.UTC(2026, 11, 24, 18, 45))); assert.equal(g.open, false); assert.equal(g.at(xmas), false);
  const back = Date.UTC(2027, 0, 5, 23, 20); g = await L.goldState(back, async (ms, f, n) => [...bars(f, Date.UTC(2027, 0, 5, 21, 55)), ...bars(Date.UTC(2027, 0, 5, 23), n)]);
  assert.equal(g.open, true); assert.equal(g.at(Date.UTC(2027, 0, 5, 22, 30)), false, 'вход был в перерыве'); assert.equal(g.at(Date.UTC(2027, 0, 5, 23)), true);
  g = await L.goldState(NOW, async () => { throw new Error('нет'); }); assert.equal(g.open, null);
  for (const [s, why] of [[g, 'feed'], [{ open: false, at: () => false }, 'shut'], [{ open: true, at: () => false }, 'shut']]) { const e = open(5), J = { events: [e] }; L.gate(J, [e], NOW, s); assert.equal(e.result.why, why); assert.equal(e.result.res, 'cancel'); }
});
test('общий риск: 30 $ можно, больше нельзя; стоп на входе и в плюсе риска не несёт', () => {
  const J = { events: [open(10), open(12), open(40, { result: { res: 'open', lock: 3510 } }), open(40, { result: { res: 'open', be: true } })] }, a = open(8), b = open(.5);
  J.events.push(a, b); assert.deepEqual(L.gate(J, [a, b], NOW, gold), [b]); assert.equal(a.result.res, 'open'); assert.equal(b.result.why, 'risk'); assert.equal(L.openRisk(J), 30);
  const dup = open(99, { result: { res: 'dup' } }); J.events.push(dup); assert.deepEqual(L.gate(J, [dup], NOW, gold), []); assert.equal(L.openRisk(J), 30);
});
test('дневной убыток 10 $ считает все стратегии и расходы, в новый день по Ташкенту входы снова открыты', () => {
  const lost = (m, at) => ({ ...open(9), result: { res: 'sl', closedAt: at, move: -m } }); const a = lost(4.9, NOW - H), b = lost(4.9, NOW - 2 * H); a.trade.cost = b.trade.cost = L.COST;
  const run = (ev, now = NOW) => { const e = open(5), J = { events: [...ev, e] }; L.gate(J, [e], now, gold); return e.result.why; };
  assert.equal(run([a]), undefined); assert.equal(run([a, b]), 'dayloss'); assert.equal(run([lost(50, NOW - 30 * H)]), undefined); assert.equal(run([a, b], Date.UTC(2027, 0, 5, 19, 1)), undefined);
  const w = { ...open(5), h4: undefined, result: { res: 'wait' } }; L.gate({ events: [a, b, w] }, [], NOW, gold); assert.equal(w.result.why, 'dayloss');
  assert.equal(+netOf(a).toFixed(2), -5.3); assert.equal(netOf(lost(4.9, NOW)), -4.9, 'у старых сделок расхода нет'); assert.equal(dayPnl({ events: [a] }, NOW), 0);
});
test('стоп при разрыве — по цене открытия, без разрыва — как раньше', () => {
  const at = Date.UTC(2027, 0, 5, 9), t = { side: 'BUY', entry: 3500, stop: 3495, target: 3520, stopPips: 50, targetPips: 200, rr: 4, inZone: true }, bar = (i, o, h, l) => ({ t: at + i * M5, open: o, high: h, low: l });
  const J = (bs, x = {}) => judge({ at: iso(at), trade: { ...t, ...x } }, bs, at + H);
  let r = J([bar(0, 3500, 3501, 3499), bar(1, 3487, 3489, 3485)]); assert.equal(r.move, -13); assert.equal(r.px, 3487); assert.equal(r.r, -2.6);
  r = J([bar(0, 3500, 3501, 3494)]); assert.deepEqual([r.res, r.move, r.r, r.pips, r.px], ['sl', -5, -1, -50, undefined]);
  r = J([bar(0, 3513, 3514, 3513)], { side: 'SELL', stop: 3505, target: 3480, entry: 3500 }); assert.equal(r.move, -5, 'в свече входа порядок цен неизвестен');
  const mid = lo => judge({ at: iso(at + 1e5), trade: t }, [bar(0, 3500, 3501, lo), bar(1, 3490, 3491, 3489)], at + H).move; assert.equal(mid(3492), -5, 'стоп пройден ещё в свече входа'); assert.equal(mid(3498), -10);
  r = J([bar(0, 3500, 3509, 3500), bar(1, 3497, 3498, 3496)]); assert.deepEqual([r.res, r.move], ['sl', -3], 'Б/У с разрывом — небольшой минус');
  r = J([bar(0, 3500, 3509, 3500), bar(1, 3501, 3502, 3499)]); assert.deepEqual([r.res, r.move], ['be', 0]);
});
test('ручное закрытие: только владелец, цена в пределах свечи, ранний итог бота важнее', async () => {
  const is = (title, o = {}) => ({ title, user: { login: 'diyorismatullayev51-creator' }, created_at: iso(NOW - H), ...o });
  const l = C.parse([is('Закрыть сделку a по 3510.5'), is('Закрыть сделку a по 1', { user: { login: 'чужой' } }), is('Закрыть сделку a по 1', { pull_request: {} }), is('Ошибка на сайте'), is('Отменить сделку 2027-01-05T08:00:00.000Z|XAUUSD')]);
  assert.deepEqual(l.map(x => [x.key, x.px]), [['a', 3510.5], ['2027-01-05T08:00:00.000Z|XAUUSD', null]]);
  const get = async () => ({ bars: bars(NOW - 2 * H, NOW, 3510) }), mk = (o = {}) => ({ ...open(20, { id: 'a', at: iso(NOW - 5 * H), result: { res: 'open', fillAt: NOW - 5 * H } }), ...o });
  let e = mk(); await C.apply({ events: [e] }, [l[0]], NOW, get); assert.deepEqual([e.result.res, e.result.move, e.result.manual, e.result.closedAt], ['tp', 10.5, true, NOW - H]);
  assert.equal((await C.apply({ events: [e] }, [{ ...l[0], px: 9 }], NOW, get)).length, 0, 'второй раз не закрывается');
  e = mk(); await C.apply({ events: [e] }, [{ ...l[0], px: 9999 }], NOW, get); assert.equal(e.result.px, 3511);
  const early = { res: 'sl', closedAt: NOW - 2 * H, move: -20 }; e = mk({ result: early }); await C.apply({ events: [e] }, [l[0]], NOW, get); assert.equal(e.result, early);
  const was = mk({ result: { res: 'sl', closedAt: NOW - 6e4, fillAt: NOW - 5 * H, move: -20 } }), old = { events: [JSON.parse(JSON.stringify(was))] }, J = { events: [was] };
  await C.apply(J, [l[0]], NOW, get); assert.equal(was.fixes.length, 1); assert.deepEqual(protect(old, J, NOW), []); assert.equal(J.events[0].result.manual, true);
  e = { ...open(5), at: '2027-01-05T08:00:00.000Z', result: { res: 'wait' } }; await C.apply({ events: [e] }, [l[1]], NOW, get); assert.equal(e.result.res, 'cancel');
});
test('три закрытия владельца из closed.json дают прежние +207.06 $', async () => {
  const E = [['h4-ema-1798423200000', 3595.19], ['h4-cvd-1798459200000', 3577.71], ['h4-brk-1798560000000', 3546.01]].map(([id, entry]) => ({ id, at: iso(+id.split('-')[2]), trade: { side: 'SELL', entry, stop: entry + 40, lot: .01 }, result: { res: 'open', fillAt: +id.split('-')[2] } }));
  await C.apply({ events: E }, require('../agent/closed.json'), NOW); assert.equal(+E.reduce((a, e) => a + netOf(e), 0).toFixed(2), 207.06);
});
test('состояние стратегий: ошибка, с какого времени, пропущенная свеча, восстановление', () => {
  const J = { liq: { bar: 0 }, mss: { bar: Math.floor(NOW / 9e5) * 9e5 } }, later = NOW + 11 * 6e4;
  let h = health({}, { bank: new Error('нет связи с Deriv'), liq: null, mss: null, ict: null }, J, later, gold);
  assert.deepEqual([h.bank.ok, h.bank.err, h.liq.ok, h.liq.err, h.mss.ok, h.ict.ok], [false, 'нет связи с Deriv', false, 'не проверена свеча 15:00', true, true]);
  const h2 = health(h, { bank: new Error('снова') }, J, later + H, gold); assert.equal(h2.bank.since, h.bank.since);
  assert.equal(health(h2, { bank: null }, J, later, { open: false, at: () => false }).bank.ok, true);
});
test('одна заявка на сигнал: конфликт записи, быстрое закрытие, нет ответа, нет истории', async () => {
  Object.assign(cfg, { account: 'a', host: 'h', lot: .01, dry: false });
  const real = globalThis.fetch, B = { posts: [], hist: [], mode: 'ok' }, sig = (entry = 3500, side = 'BUY') => ({ trade: { side, entry, entryFromPrice: 0, inZone: true, stopPips: 50, targetPips: 100 } });
  globalThis.fetch = async (u, o) => { const p = new URL(u).pathname; let j = [];
    if (/account-information/.test(p)) j = { type: 'ACCOUNT_TRADE_MODE_DEMO', equity: 1000 }; else if (/current-price/.test(p)) j = { bid: 3500, ask: 3500.2 };
    else if (/history-orders/.test(p)) { if (B.mode === 'nohist') return new Response('{}', { status: 500 }); j = B.hist; }
    else if (/\/trade$/.test(p)) { const q = JSON.parse(o.body); B.posts.push(q); if (B.mode === 'lost') throw new Error('timeout'); B.hist.push({ clientId: q.clientId, comment: q.comment, time: new Date().toISOString() }); j = { numericCode: 0 }; }
    return new Response(JSON.stringify(j), { status: 200 }); };
  const go = (s, keep) => { if (!keep) fs.rmSync(SENT, { force: true }); return execute(s, { days: {} }); };
  try {
    assert.equal((await go(sig())).done, true); assert.match(B.posts[0].clientId, /^monvy_B3500_/); assert.ok((B.posts[0].clientId + B.posts[0].comment).length <= 26);
    assert.equal((await go(sig(), true)).done, false, 'та же машина'); assert.equal((await go(sig(3500.4))).done, false, 'другая машина, позиция уже закрыта'); assert.equal(B.posts.length, 1);
    B.mode = 'nohist'; await assert.rejects(go(sig(3600))); assert.equal(B.posts.length, 1);
    B.mode = 'lost'; await assert.rejects(go(sig(3600))); B.mode = 'ok'; assert.equal((await go(sig(3600), true)).done, false); assert.equal(B.posts.length, 2);
    assert.equal((await go(sig(3700, 'SELL'))).done, true); assert.match((await go(sig(3800))).why, /лимит/); assert.equal(B.posts.length, 3);
  } finally { globalThis.fetch = real; }
});
