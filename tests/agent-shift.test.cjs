const test = require('node:test'), assert = require('node:assert/strict');
const { mode, nextTick, shift, decide, MAX_CHAIN } = require('../agent/shift.js');
const { dedupe, check } = require('../agent/guard.js');
const MIN = 60e3, T = s => Date.parse(s + 'Z');
// Виртуальные часы: проверка занимает dur мс, сон двигает время
function sim(start, { ok = () => true, dur = 20e3, ...o } = {}) {
  let t = T(start); const at = [];
  const p = shift({ now: () => t, sleep: async ms => { assert.ok(ms > 0); t += ms; }, check: () => { at.push(t); t += dur; return ok(at.length, t); }, log() {}, ...o });
  return p.then(r => ({ ...r, at, end: t }));
}
test('5 часов, ровно каждые 5 минут', async () => {
  const r = await sim('2026-12-22T10:02:00');
  assert.equal(r.checks, 61); assert.equal(r.at[1], T('2026-12-22T10:05:15'));
  for (let i = 2; i < r.at.length; i++) assert.equal(r.at[i] - r.at[i - 1], 5 * MIN);
  assert.ok(r.end <= T('2026-12-22T15:02:00'));
});
test('Долгая проверка пропускает такт, а не копит очередь', async () => {
  const r = await sim('2026-12-22T10:00:15', { dur: 6 * MIN });
  for (let i = 1; i < r.at.length; i++) assert.equal(r.at[i] - r.at[i - 1], 10 * MIN);
});
test('Сбой: повтор через минуту, час сбоев завершает смену', async () => {
  const one = await sim('2026-12-22T10:00:15', { ok: n => n !== 3 });
  assert.equal(one.at[3] - one.at[2], 80e3); assert.equal(one.at[4] - one.at[2], 5 * MIN); assert.equal(one.fails, 1);
  const dead = await sim('2026-12-22T10:00:15', { ok: () => false });
  assert.equal(dead.row, 12); assert.ok(dead.end - T('2026-12-22T10:00:15') < 61 * MIN);
});
test('Выходные: конец пятницы, ожидание понедельника, ручной запуск', async () => {
  assert.deepEqual(['2026-12-25T23:59:00', '2026-12-26T00:00:00', '2026-12-27T19:59:00', '2026-12-27T20:00:00', '2026-12-28T00:00:00'].map(x => mode(T(x))), ['work', 'rest', 'rest', 'wait', 'work']);
  const fri = await sim('2026-12-25T22:00:15'); assert.ok(fri.at.at(-1) < T('2026-12-26T00:00:00'));
  const sun = await sim('2026-12-27T21:00:00'); assert.equal(sun.at[0], T('2026-12-28T00:00:15'));
  assert.equal((await sim('2026-12-26T10:00:00', { manual: true })).checks, 1);
  assert.equal((await sim('2026-12-26T10:00:00')).checks, 0);
});
test('Следующая смена: очередь, пределы, стоп', () => {
  const now = T('2026-12-22T15:00:00'), run = (id, min, status = 'completed', conclusion = 'success') => ({ id, status, conclusion, created_at: new Date(now - min * MIN).toISOString() });
  const base = { chain: 1, now, runs: [run(1, 300, 'in_progress', null)], self: 1, off: false, main: true, test: false };
  assert.equal(decide(base).go, true);
  assert.equal(decide({ ...base, runs: [...base.runs, run(2, 5, 'pending', null)] }).go, false);
  assert.equal(decide({ ...base, runs: [run(1, 1, 'in_progress', null), run(2, 10, 'completed', 'failure'), run(3, 20, 'completed', 'failure')] }).go, false);
  assert.equal(decide({ ...base, runs: [...base.runs, ...[5, 10, 15, 20].map(m => run(m, m, 'completed', 'cancelled'))] }).go, true);
  assert.equal(decide({ ...base, chain: MAX_CHAIN }).go, false);
  assert.equal(decide({ ...base, off: true }).go, false);
  assert.equal(decide({ ...base, main: false }).go, false);
  assert.equal(decide({ ...base, now: T('2026-12-26T00:00:00') }).go, false);
  assert.equal(decide({ ...base, main: false, test: true }).go, true); assert.equal(decide({ ...base, test: true, chain: 2 }).go, false);
});
test('Журнал: повтор убирается, новый сигнал и потеря записей', () => {
  const e = (at, entry = 100, o = {}) => ({ at: '2026-12-22T10:' + at + ':00Z', trade: { side: 'BUY', entry }, ...o });
  assert.equal(dedupe([e('00'), e('01')]).length, 1);
  assert.equal(dedupe([e('00'), e('05'), e('01', 101), e('01', 100, { origin: 'cvd' })]).length, 4);
  assert.equal(dedupe([{ at: 'x' }, { at: 'x' }]).length, 2);
  const j = n => ({ days: {}, events: Array(n).fill({}) });
  assert.equal(check(j(286), j(287)), ''); assert.equal(check(null, j(1)), '');
  assert.match(check(j(286), j(1)), /пропали/); assert.match(check(j(286), null), /повреждён/);
});
