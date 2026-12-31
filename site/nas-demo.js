/* Блок «NAS100 · Демо»: показывает файл, который владелец сам выгрузил из nas-demo/paper.js.
   Только чтение. Хранится отдельно от журналов других агентов и в их статистику не попадает. */
(function (root) {
  'use strict';
  const KEY = 'monvy.nas.demo';
  const num = v => typeof v === 'number' && Number.isFinite(v);

  // Возвращает проверенные данные или null. Итоги считаем сами по сделкам, а не берём из файла.
  function parse(text) {
    let j; try { j = JSON.parse(text); } catch (e) { return null; }
    if (!j || j.kind !== 'monvy-nas-demo' || j.version !== 1 || j.symbol !== 'OTC_NDX' || !num(j.exportedAt) || !Array.isArray(j.trades) || j.trades.length > 5000) return null;
    const seen = new Set(), trades = [];
    for (const t of j.trades) {
      if (!t || typeof t.id !== 'string' || (t.dir !== 1 && t.dir !== -1) || ![t.at, t.entry, t.stop, t.target, t.closeAt].every(num) || seen.has(t.id)) return null;
      if (t.status !== 'closed' && t.status !== 'cancel') return null;
      if (t.status === 'closed' && (!num(t.r) || Math.abs(t.r) > 1000)) return null;
      seen.add(t.id);
      trades.push({ id: t.id, dir: t.dir, at: t.at, entry: t.entry, stop: t.stop, target: t.target, closeAt: t.closeAt, status: t.status, r: t.status === 'closed' ? t.r : null });
    }
    const c = j.costs || {}, p = j.position;
    return { kind: j.kind, version: 1, symbol: j.symbol, exportedAt: j.exportedAt, startedAt: num(j.startedAt) ? j.startedAt : null, running: j.running === true,
      costs: { spread: num(c.spread) ? c.spread : null, slip: num(c.slip) ? c.slip : null },
      position: p && (p.dir === 1 || p.dir === -1) && [p.entry, p.stop, p.target].every(num) && (p.status === 'open' || p.status === 'pending') ? { dir: p.dir, entry: p.entry, stop: p.stop, target: p.target, status: p.status } : null, trades };
  }
  function stats(trades) {
    const c = trades.filter(t => t.status === 'closed').sort((a, b) => a.closeAt - b.closeAt), up = c.filter(t => t.r > 0);
    const gain = up.reduce((s, t) => s + t.r, 0), loss = -c.filter(t => t.r <= 0).reduce((s, t) => s + t.r, 0);
    let eq = 0, top = 0, dd = 0; c.forEach(t => { eq += t.r; top = Math.max(top, eq); dd = Math.max(dd, top - eq); });
    return { n: c.length, cancelled: trades.length - c.length, winPct: c.length ? 100 * up.length / c.length : null, avg: c.length ? (gain - loss) / c.length : null, total: gain - loss, dd, pf: loss ? gain / loss : null };
  }
  const api = { parse, stats, KEY };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  root.NasDemo = api;

  const box = document.getElementById('nas-demo'); if (!box) return;
  const $ = s => box.querySelector(s), T = s => root.MonvyI18n && MonvyI18n.t ? MonvyI18n.t(s) : s;
  const f = (v, d) => v === null ? '—' : (d === 2 && v > 0 ? '+' : '') + v.toFixed(d === undefined ? 1 : d);
  const time = t => new Date(t + 5 * 36e5).toISOString().slice(0, 16).replace('T', ' ') + ' UZT';
  function draw() {
    let d = null; try { d = parse(localStorage.getItem(KEY) || ''); } catch (e) { /* хранилище закрыто */ }
    $('[data-n=state]').textContent = !d ? 'Демо не запущено' : d.running ? 'Работало на момент выгрузки' : 'Остановлено на момент выгрузки';
    $('[data-n=at]').textContent = d ? time(d.exportedAt) : '';
    $('.nd-body').hidden = !d; $('[data-n=clear]').hidden = !d;
    if (!d) return;
    const s = stats(d.trades), set = (k, v) => { $(`[data-n=${k}]`).textContent = v; };
    set('n', s.n); set('win', s.winPct === null ? '—' : f(s.winPct, 0) + '%'); set('avg', s.avg === null ? '—' : f(s.avg, 2) + 'R');
    set('dd', f(s.dd) + 'R'); set('pf', s.pf === null ? '—' : s.pf.toFixed(2)); set('cancel', s.cancelled);
    set('cost', d.costs.spread === null || d.costs.slip === null ? '—' : d.costs.spread + ' / ' + d.costs.slip);
    set('pos', !d.position ? 'нет' : d.position.status === 'open' ? 'открыта' : 'ждёт входа');
    const list = $('.nd-list'); list.textContent = '';
    d.trades.filter(t => t.status === 'closed').sort((a, b) => b.closeAt - a.closeAt).slice(0, 10).forEach(t => {
      const li = document.createElement('li'), a = document.createElement('span'), b = document.createElement('b');
      li.setAttribute('data-noi18n', ''); a.textContent = `${t.dir > 0 ? 'BUY' : 'SELL'} ${t.entry.toFixed(2)} · ${time(t.closeAt)}`; b.textContent = f(t.r, 2) + 'R'; b.className = t.r > 0 ? 'up' : 'dn';
      li.append(a, b); list.append(li);
    });
  }
  const say = m => { $('[data-n=msg]').textContent = m; };
  $('input').addEventListener('change', async e => {
    const file = e.target.files[0]; e.target.value = ''; if (!file) return;
    const d = file.size < 3e6 ? parse(await file.text()) : null;
    if (!d) return say('Это не файл демо NAS100. Прежние данные не изменены.');
    try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (err) { return say('Браузер не дал сохранить файл.'); }
    say(''); draw();
  });
  $('[data-n=clear]').addEventListener('click', () => { try { localStorage.removeItem(KEY); } catch (e) { /* пусто */ } say(''); draw(); });
  draw();
})(typeof window !== 'undefined' ? window : globalThis);
