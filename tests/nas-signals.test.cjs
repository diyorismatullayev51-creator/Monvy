const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), os = require('os'), path = require('path');
const N = require('../agent/nassig.js');
const M = 9e5, H1 = 36e5, D1 = 864e5, T0 = Date.UTC(2026, 0, 5);
// Непрерывный ряд M15 с волной; h4 и d1 собираются из него
function world(days, seed = 5) { let s = seed, p = 20000; const r = () => (s = s * 16807 % 2147483647) / 2147483647, m = []; for (let i = 0; i < days * 96; i++) { const o = p; p += (r() - .5) * 60 + Math.sin(i / 400) * 6; m.push({ t: T0 + i * M, open: o, high: Math.max(o, p) + r() * 15, low: Math.min(o, p) - r() * 15, close: p }); } return m; }
const W = world(75), view = now => { const k = Math.floor((now - T0) / M), x = W[k], m = [...W.slice(0, k), { t: x.t, open: x.open, high: x.open, low: x.open, close: x.open }]; return { m15: m.slice(-2600), h1: N.agg(m, H1), h4: N.agg(m.slice(0, -1), 4 * H1), d1: N.agg(m.slice(0, -1), D1) }; };
const START = T0 + 50 * D1, play = (st, from, n) => { const out = []; for (let i = 0; i < n; i++) out.push(...N.scan(st, view(from + i * M + 15e3), from + i * M + 15e3)); return out; };
const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nassig-'));

test('сигналы: уровни с правильной стороны, по одному живому на стратегию, без повторов', () => {
  const st = { signals: [] }, got = play(st, START, 900); assert.ok(got.length > 8, String(got.length)); assert.equal(new Set(got.map(s => s.id)).size, got.length);
  for (const s of got) { const d = s.side === 'BUY' ? 1 : -1; assert.ok((s.entry - s.stop) * d > 0); if (s.target !== null) assert.ok((s.target - s.entry) * d > 0); assert.ok(['ict', 'brk', 'ema', 'bank'].includes(s.strat)); }
  for (const k of ['ict', 'brk', 'ema', 'bank']) { const l = got.filter(s => s.strat === k); l.slice(1).forEach((s, i) => assert.ok(l[i].endAt <= s.at, k)); assert.ok(l.filter(s => !s.endAt).length <= 1); }
  assert.ok(got.some(s => s.res === 'sl') && got.some(s => s.res === 'tp'));
});
test('повторная проверка той же минуты и опоздание новых сигналов не дают', () => {
  const st = { signals: [] }; let now; for (let i = 0; i < 400; i++) { now = START + i * M + 15e3; if (N.scan(st, view(now), now).length) break; }
  const n = st.signals.length; assert.ok(n); assert.equal(N.scan(st, view(now), now).length, 0); assert.equal(st.signals.length, n);
  assert.equal(N.scan({ signals: [] }, view(now), now + 14.9 * 6e4).length, 0);
});
test('стоп раньше тейка в одной свече, лимит отменяется через 6 часов', () => {
  const b = (t, l, h) => ({ t, open: 100, high: h, low: l, close: 100 }), s = o => ({ strat: 'ict', side: 'BUY', at: T0, entry: 100, stop: 90, target: 120, res: 'open', upTo: T0, ...o });
  let x = s(); N.follow(x, [b(T0, 80, 130)], null, 0, T0 + M); assert.equal(x.res, 'sl');
  x = s(); N.follow(x, [b(T0, 95, 121)], null, 0, T0 + M); assert.equal(x.res, 'tp');
  x = s({ res: 'wait' }); N.follow(x, [b(T0, 105, 121)], null, 0, T0 + M); assert.equal(x.res, 'cancel');
  x = s({ res: 'wait' }); N.follow(x, [b(T0, 105, 110)], null, 0, T0 + 6.1 * H1); assert.equal(x.res, 'cancel');
  x = s({ res: 'wait' }); N.follow(x, [b(T0, 105, 110)], null, 0, T0 + H1); assert.equal(x.res, 'wait');
});
test('пишется только nas.json; сбой связи не меняет файл; в один отрезок 15 минут один запрос', async () => {
  const d = dir(), feed = { close() {} }; let n = 0; const get = async now => { n++; return view(now); }, now = START + 15e3;
  await N.nasRun(d, now, get, feed); assert.deepEqual(fs.readdirSync(d), ['nas.json']); await N.nasRun(d, now + 3e5, get, feed); assert.equal(n, 1);
  const was = fs.readFileSync(path.join(d, 'nas.json'), 'utf8'); await assert.rejects(N.nasRun(d, now + M, async () => { throw new Error('нет связи'); }, feed)); assert.equal(fs.readFileSync(path.join(d, 'nas.json'), 'utf8'), was);
  await N.nasRun(d, now + M, get, feed); assert.equal(n, 2);
});
test('сигналы NAS100 не касаются журнала, сделок и заявок', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'agent', 'nassig.js'), 'utf8').replace(/^\s*\/\/.*$/gm, ''); assert.doesNotMatch(src, /journal|metaapi|\btrade\b|\blot\b/i);
  const run = fs.readFileSync(path.join(__dirname, '..', 'agent', 'run.js'), 'utf8'); assert.match(run, /try \{ \(await nasRun\(DATA\)\)/); assert.ok(run.indexOf('nasRun(DATA)') > run.indexOf("'journal.json'), journal)"));
});
