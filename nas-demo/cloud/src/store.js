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
