/* Monvy — страница «Бот»: связь с ботом на сервере через его API. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const LS = 'monvy.bot';
  let cfg = null, timer = null, on = false, busy = false, last = null;

  try { cfg = JSON.parse(localStorage.getItem(LS) || 'null'); } catch (e) { cfg = null; }

  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v, d = 2) => (v == null || isNaN(v)) ? '—' : Number(v).toLocaleString('ru-RU', { minimumFractionDigits: d, maximumFractionDigits: d });
  const px = v => (v == null || isNaN(v)) ? '—' : Number(v).toLocaleString('ru-RU', { maximumFractionDigits: 5 });
  const sign = v => v > 0 ? 'up' : v < 0 ? 'down' : '';
  const money = (v, cur) => (v > 0 ? '+' : '') + num(v) + (cur ? ' ' + esc(cur) : '');
  const time = s => {
    if (!s) return '—';
    const d = new Date(s * 1000), now = new Date();
    const hm = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    return d.toDateString() === now.toDateString() ? hm : d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' }) + ' ' + hm;
  };
  const side = s => s === 'buy' ? '<span class="up">Покупка</span>' : '<span class="down">Продажа</span>';

  async function call(path, method) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 10000);
    try {
      const r = await fetch(cfg.url + path, { method: method || 'GET', headers: { 'X-Key': cfg.key }, signal: ctl.signal, cache: 'no-store' });
      let body = null;
      try { body = await r.json(); } catch (e) { /* пусто */ }
      if (r.status === 401) throw new Error('Неверный ключ бота');
      if (!r.ok) throw new Error((body && body.error) || 'Ошибка ' + r.status);
      return body;
    } catch (e) {
      if (e.name === 'AbortError') throw new Error('Бот не отвечает');
      if (e instanceof TypeError) throw new Error('Нет связи с ботом: проверьте адрес и что сервер работает');
      throw e;
    } finally { clearTimeout(t); }
  }

  /* ── подключение ── */
  function showForm(msg) {
    $('b-conn').hidden = false;
    $('b-dash').hidden = !last;
    $('b-cancel').hidden = !cfg;
    $('b-url').value = cfg ? cfg.url : '';
    $('b-key').value = cfg ? cfg.key : '';
    $('b-formmsg').textContent = msg || '';
  }
  function hideForm() { $('b-conn').hidden = true; $('b-dash').hidden = false; }

  $('b-form').addEventListener('submit', async e => {
    e.preventDefault();
    let url = $('b-url').value.trim().replace(/\/+$/, '');
    if (!/^https?:\/\//.test(url)) url = 'https://' + url;
    const key = $('b-key').value.trim();
    const old = cfg;
    cfg = { url, key };
    $('b-formmsg').textContent = 'Проверяю…';
    try {
      const s = await call('/api/status');
      localStorage.setItem(LS, JSON.stringify(cfg));
      render(s);
      hideForm();
      schedule();
    } catch (err) {
      cfg = old;
      $('b-formmsg').textContent = err.message;
    }
  });
  $('b-cancel').addEventListener('click', () => { if (cfg) hideForm(); });
  $('b-edit').addEventListener('click', () => showForm());

  /* ── кнопки ── */
  $('b-toggle').addEventListener('click', () => act(last && last.bot.paused ? 'resume' : 'pause'));
  $('b-closeall').addEventListener('click', () => { $('b-confirm').hidden = false; });
  $('b-no').addEventListener('click', () => { $('b-confirm').hidden = true; });
  $('b-yes').addEventListener('click', () => { $('b-confirm').hidden = true; act('close_all'); });

  async function act(action) {
    if (busy) return;
    busy = true;
    ['b-toggle', 'b-closeall'].forEach(id => $(id).disabled = true);
    try { await call('/api/' + action, 'POST'); await refresh(); }
    catch (e) { setState('err', 'Ошибка', e.message); }
    finally { busy = false; ['b-toggle', 'b-closeall'].forEach(id => $(id).disabled = false); }
  }

  /* ── опрос ── */
  async function refresh() {
    if (!cfg) return;
    try { render(await call('/api/status')); }
    catch (e) { setState('err', 'Нет связи', e.message); }
  }
  function schedule() {
    clearInterval(timer);
    timer = null;
    if (on && cfg && !document.hidden) timer = setInterval(refresh, 5000);
  }
  document.addEventListener('visibilitychange', () => { schedule(); if (on && !document.hidden) refresh(); });

  function setState(cls, title, sub) {
    $('b-dot').className = 'bdot ' + cls;
    $('b-state').textContent = title;
    $('b-where').textContent = sub;
  }

  /* ── отрисовка ── */
  function render(s) {
    last = s;
    const a = s.account || {}, b = s.bot || {}, cur = a.currency || '';
    const where = a.mode === 'paper' ? 'Бумажная торговля (без брокера)'
      : a.login ? `MT5 ${a.mode === 'demo' ? 'демо' : a.mode === 'real' ? 'РЕАЛЬНЫЙ' : ''} · ${a.login} · ${a.server || ''}` : 'MT5';
    const stale = b.last_loop && b.now - b.last_loop > 60;
    if (b.error) setState('err', 'Ошибка', b.error);
    else if (stale) setState('err', 'Завис', 'Бот давно не обновлялся · ' + where);
    else if (b.paused) setState('pause', 'Пауза', where + ' · новые сделки не открываются');
    else setState('ok', 'Работает', where + ' · стратегии: ' + ((b.strategies || []).join(', ') || 'нет включённых'));
    $('b-toggle').textContent = b.paused ? 'Продолжить' : 'Пауза';

    const st = s.stats || {}, pos = s.positions || [];
    const k = [
      ['Баланс', num(a.balance) + ' ' + cur, ''],
      ['Средства', num(a.equity) + ' ' + cur, ''],
      ['Открытая прибыль', money(a.profit || 0, cur), sign(a.profit)],
      ['Сделок бота', st.trades ? `${st.trades} · ${st.winrate}% побед` : '0', ''],
      ['Итог бота', money(st.pnl || 0, cur), sign(st.pnl)],
    ];
    $('b-kpi').innerHTML = k.map(([t, v, c]) => `<div><small>${t}</small><b class="${c}">${esc(v)}</b></div>`).join('');

    $('b-npos').textContent = pos.length ? pos.length : '';
    $('b-pos').innerHTML = pos.length
      ? '<tr><th>Рынок</th><th>Сторона</th><th>Лот</th><th>Вход</th><th>Цена</th><th>Стоп</th><th>Тейк</th><th>Прибыль</th><th>Время</th><th>Кто</th></tr>' +
        pos.map(p => `<tr><td><b>${esc(p.symbol)}</b></td><td>${side(p.side)}</td><td>${esc(p.volume)}</td><td>${px(p.open_price)}</td><td>${px(p.price)}</td>
          <td>${p.sl ? px(p.sl) : '—'}</td><td>${p.tp ? px(p.tp) : '—'}</td><td class="${sign(p.profit)}">${money(p.profit)}</td><td>${time(p.time)}</td><td>${p.bot ? 'бот' : 'вы'}</td></tr>`).join('')
      : '<tr><td class="bempty">Открытых сделок нет</td></tr>';

    const hist = s.history || [];
    $('b-hist').innerHTML = hist.length
      ? '<tr><th>Закрыта</th><th>Рынок</th><th>Сторона</th><th>Лот</th><th>Вход</th><th>Выход</th><th>Причина</th><th>Прибыль</th><th>Кто</th></tr>' +
        hist.map(t => `<tr><td>${time(t.close_time)}</td><td><b>${esc(t.symbol)}</b></td><td>${side(t.side)}</td><td>${esc(t.volume)}</td><td>${px(t.open_price)}</td>
          <td>${px(t.close_price)}</td><td>${esc(t.reason)}</td><td class="${sign(t.profit)}">${money(t.profit)}</td><td>${t.bot ? 'бот' : 'вы'}</td></tr>`).join('')
      : '<tr><td class="bempty">Закрытых сделок пока нет</td></tr>';

    const sig = s.signals || [];
    $('b-sig').innerHTML = sig.length
      ? sig.map(g => {
          const tag = g.status === 'открыт' ? 'ok' : g.status === 'ошибка' ? 'bad' : 'skip';
          return `<div><time>${time(g.at)}</time><span><span class="tag ${tag}">${esc(g.status)}</span> <b>${esc(g.symbol)}</b> ${side(g.side)} · ${esc(g.strategy)}
            <br><small style="color:var(--dim)">стоп ${px(g.sl)} · тейк ${px(g.tp)}${g.reason ? ' · ' + esc(g.reason) : ''}${g.note ? ' · ' + esc(g.note) : ''}</small></span></div>`;
        }).join('')
      : '<p class="bempty">Сигналов пока не было. Они появятся, когда включим стратегии.</p>';

    const ev = s.events || [];
    $('b-ev').innerHTML = ev.length
      ? ev.map(x => `<div><time>${time(x.at)}</time><span class="${x.level === 'error' ? 'err' : ''}">${esc(x.text)}</span></div>`).join('')
      : '<p class="bempty">Пусто</p>';
  }

  window.MonvyBot = {
    active(v) {
      on = v;
      if (!v) return schedule();
      if (!cfg) showForm();
      else { if (!last) { hideForm(); setState('', 'Подключаюсь…', cfg.url); } refresh(); }
      schedule();
    },
  };
})();
