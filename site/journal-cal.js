/* Календарь журнала: каждый день месяца — итог закрытых сделок. Только показ, сделки и деньги считает index.html.
   День — по времени закрытия, Ташкент. Доли в смешанном дне — по деньгам: заработано / (заработано + потеряно). */
(root => {
  'use strict';
  const D = 864e5, TZ = 5 * 36e5, dayOf = ms => Math.floor((ms + TZ) / D);
  // rows = [{ end: мс, pnl: $, t }]; t — готовые подписи сделки для списка дня (ev, go, side, name, time, path) → Map(день → { win, loss, zero, up, down, net, pct, rows })
  function days(rows) {
    const m = new Map();
    for (const r of rows) {
      if (!(r.end > 0) || !Number.isFinite(r.pnl)) continue;
      const k = dayOf(r.end), x = m.get(k) || { win: 0, loss: 0, zero: 0, up: 0, down: 0, rows: [] };
      const v = Math.abs(r.pnl) < .005 ? 0 : r.pnl;
      if (v > 0) { x.win++; x.up += v; } else if (v < 0) { x.loss++; x.down -= v; } else x.zero++;
      x.rows.push(r); m.set(k, x);
    }
    for (const x of m.values()) {
      x.net = x.up - x.down; if (Math.abs(x.net) < .005) x.net = 0;
      // Есть и плюс, и минус — каждая доля видна: не меньше 1%
      x.pct = !x.win && !x.loss ? null : !x.loss ? 100 : !x.win ? 0 : Math.min(99, Math.max(1, Math.round(100 * x.up / (x.up + x.down))));
    }
    return m;
  }
  // Клетки месяца с понедельника: null — пустая
  function grid(y, mo) {
    const first = Date.UTC(y, mo, 1), n = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
    return [...Array((new Date(first).getUTCDay() + 6) % 7).fill(null), ...Array.from({ length: n }, (_, i) => first / D + i)];
  }
  if (typeof module !== 'undefined') { module.exports = { days, grid, dayOf }; return; }

  const box = document.getElementById('jcal'); if (!box) return;
  const lang = (root.MonvyLang && MonvyLang.lang) || 'ru', say = s => root.MonvyLang ? MonvyLang.t(s) : s;
  const date = (k, o) => new Date(k * D).toLocaleDateString(lang, { timeZone: 'UTC', ...o });
  const usd = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(2) + ' $';
  const short = v => { const a = Math.abs(v); return (v > 0 ? '+' : v < 0 ? '−' : '') + (a >= 9.95 ? Math.round(a) : +a.toFixed(1)); };
  const now = dayOf(Date.now()), t0 = new Date(now * D);
  let y = t0.getUTCFullYear(), mo = t0.getUTCMonth(), pick = null, first = true, data = new Map(), last = '';
  const ym = k => { const d = new Date(k * D); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };
  function cell(k) {
    if (k === null) return '<i></i>';
    const x = data.get(k), n = new Date(k * D).getUTCDate(), today = k === dayOf(Date.now()) ? ' now' : '';
    if (!x) return `<span class="jd${today}"><b>${n}</b></span>`;
    const mix = x.win && x.loss, cls = mix ? 'mix' : x.net > 0 ? 'p' : x.net < 0 ? 'm' : 'z';
    return `<button type="button" class="jd ${cls}${today}" data-day="${k}" aria-pressed="${k === pick}" aria-label="${date(k, { day: 'numeric', month: 'long' })}: ${usd(x.net)}"${mix ? ` style="--g:${x.pct}%"` : ''}>` +
      `<b>${n}</b><em class="${x.net > 0 ? 'up' : x.net < 0 ? 'down' : ''}">${short(x.net)}</em>${mix ? `<small><u>${x.pct}<q>%</q></u><s>${100 - x.pct}<q>%</q></s></small>` : ''}</button>`;
  }
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  // Сделки выбранного дня, свежие сверху. Нажатие открывает сделку на графике (обработчик в index.html)
  const deals = x => x.rows.filter(r => r.t).sort((a, b) => b.end - a.end).map(({ t, pnl }) => { const v = Math.abs(pnl) < .005 ? 0 : pnl;
    return `<a class="jt" href="#chart" data-go="${esc(t.go)}" data-ev="${esc(t.ev)}"><span class="sbadge ${t.side === 'BUY' ? 'buy' : 'sell'}">${t.side === 'BUY' ? 'BUY' : 'SELL'}</span><span class="jtm"><b>${say(esc(t.name))}</b><small>${esc(t.time)}</small><small>${esc(t.path)}</small></span><em class="${v > 0 ? 'up' : v < 0 ? 'down' : ''}">${v ? usd(v) : say('Б/У')}</em></a>`; }).join('');
  function draw() {
    const cells = grid(y, mo), cur = cells.find(k => k !== null), mine = [...data].filter(([k]) => ym(k) === ym(cur)).map(([, x]) => x);
    const min = Math.min(ym(dayOf(Date.now())), ...[...data.keys()].map(ym)), net = mine.reduce((a, x) => a + x.net, 0);
    if (pick !== null && !data.has(pick)) pick = null;
    const x = pick === null ? null : data.get(pick), row = (cls, name, n, v, p) => n ? `<p class="${cls}"><span>${say(name)}: ${n}</span><span>${usd(v)}</span><b>${p}%</b></p>` : '';
    const html = `<div class="jch"><button type="button" data-go="-1" aria-label="${say('Прошлый месяц')}"${ym(cur) <= min ? ' disabled' : ''}>‹</button><b>${date(cur, { month: 'long', year: 'numeric' })}</b><button type="button" data-go="1" aria-label="${say('Следующий месяц')}"${ym(cur) >= ym(dayOf(Date.now())) ? ' disabled' : ''}>›</button></div>` +
      `<div class="jcs"><b class="${net > 0 ? 'up' : net < 0 ? 'down' : ''}">${usd(net)}</b><span>${say('Дней в плюс')}: ${mine.filter(x => x.net > 0).length}</span><span>${say('Дней в минус')}: ${mine.filter(x => x.net < 0).length}</span></div>` +
      `<div class="jcg">${Array.from({ length: 7 }, (_, i) => `<small>${date(4 + i, { weekday: 'short' })}</small>`).join('')}${cells.map(cell).join('')}</div>` +
      (x ? `<div class="jcd"><h4>${date(pick, { day: 'numeric', month: 'long' })}<b class="${x.net > 0 ? 'up' : x.net < 0 ? 'down' : ''}">${usd(x.net)}</b></h4>${x.pct === null ? '' : `<div class="jbar"><i style="width:${x.pct}%"></i></div>`}` +
        row('up', 'В плюс', x.win, x.up, x.pct) + row('down', 'В минус', x.loss, -x.down, 100 - x.pct) + (x.zero ? `<p><span>${say('Б/У')}: ${x.zero}</span><span>0.00 $</span></p>` : '') + `<div class="jts">${deals(x)}</div></div>`
        : `<p class="jhint">${say(mine.length ? 'Нажми на день, чтобы увидеть сделки' : 'В этом месяце закрытых сделок нет')}</p>`);
    if (html === last) return;
    last = html;
    box.querySelector('.jcal').innerHTML = html;
  }
  box.addEventListener('click', e => {
    const g = e.target.closest('.jch [data-go]'), d = e.target.closest('[data-day]');
    if (g) { const m = y * 12 + mo + +g.dataset.go; y = Math.floor(m / 12); mo = m % 12; pick = null; draw(); }
    else if (d) { const k = +d.dataset.day; pick = pick === k ? null : k; draw(); }
  });
  root.JournalCal = { render(rows) {
    data = days(rows);
    // Первый показ: в начале месяца сделок ещё нет — открываем последний месяц со сделками
    if (first && data.size) { first = false; const m = Math.max(...[...data.keys()].map(ym)); y = Math.floor(m / 12); mo = m % 12; }
    draw(); } };
})(typeof window === 'undefined' ? globalThis : window);
