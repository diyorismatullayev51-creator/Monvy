const test = require('node:test'), assert = require('node:assert');
const { pack, unpack } = require('../site/move.js');
const mem = o => { const m = new Map(Object.entries(o)); return { get length() { return m.size; }, key: i => [...m.keys()][i], getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, v), m }; };
const lock = JSON.stringify({ at: 1, seen: 1, filled: true, t0: 1, trade: { dir: -1, entry: 3561.4, stop: 3574.32, target: 3509.4, rr: 4.03 }, zone: null });
const raw = o => 'MONVY2.' + Buffer.from(JSON.stringify(o)).toString('base64');

test('переносит идеи, закрытия, имя и настройки', () => {
  const a = { 'monvy-lock-XAUUSD': lock, 'monvy-closed': '{"x":{"at":5,"px":3500}}', 'monvy-name': '"Имя 👍"', 'monvy.ui.alerts': '[]' }, b = mem({});
  assert.equal(unpack(pack(mem(a)).replace(/(.{40})/g, '$1\n '), b), 4);
  assert.deepEqual(Object.fromEntries(b.m), a);
});
test('ключ MT5 не попадает в код и не принимается из кода', () => {
  assert.equal(pack(mem({ 'monvy.bot': '{"key":"secret"}', other: '1', 'monvy-fut-bad': '1' })), null);
  const b = mem({}); assert.equal(unpack(raw({ 'monvy.bot': '{"key":"x"}' }), b), null); assert.equal(b.length, 0);
});
test('свои закрытия не затираются, чужие добавляются', () => {
  const b = mem({ 'monvy-closed': '{"x":{"at":9,"px":10}}' });
  unpack(raw({ 'monvy-closed': '{"x":{"at":1,"px":1},"y":{"at":2,"px":2},"z":{"at":"bad"}}' }), b);
  assert.deepEqual(JSON.parse(b.getItem('monvy-closed')), { x: { at: 9, px: 10 }, y: { at: 2, px: 2 } });
});
test('кривой код, кривая идея и разметка отклоняются', () => {
  const b = mem({});
  for (const c of ['', 'MONVY1.abc', 'MONVY2.%%%', raw([]), raw({ 'monvy-lock-XAUUSD': '{"trade":{}}' }), raw({ 'monvy-name': '"<img src=x>"' })]) assert.equal(unpack(c, b), null);
  assert.equal(b.length, 0);
});
test('моя ссылка: закрытия и вид, без имени, идей и ключа MT5', () => {
  const { link, LINK } = require('../site/move.js');
  const a = mem({ 'monvy-lock-XAUUSD': lock, 'monvy-closed': '{"x":{"at":5,"px":3500}}', 'monvy-name': '"Имя"', 'monvy-theme': 'dark', 'monvy.bot': '{"key":"secret"}' });
  const url = link(a, 'https://x/site/'), code = decodeURIComponent(url.split('#my=')[1]), b = mem({});
  assert.equal(unpack(code, b, k => LINK.has(k)), 2);
  assert.deepEqual(Object.fromEntries(b.m), { 'monvy-closed': '{"x":{"at":5,"px":3500}}', 'monvy-theme': 'dark' });
  const c = mem({}); assert.equal(unpack(raw({ 'monvy-name': '"Чужой"', 'mp.risk': '5' }), c, k => LINK.has(k)), null); assert.equal(c.length, 0);
  assert.equal(link(mem({}), 'https://x/'), null);
});
