/* Экраны приложения: Рынки, выбор рынков, новости, Стратегии, Профиль. Только показ:
   цены, календарь и готовые итоги журнала приходят снаружи, бот и сделки отсюда не меняются. */
window.MonvyApp = (() => {
  'use strict';
  const $ = id => document.getElementById(id), now = () => Date.now();
  const get = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
  const put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* приватный режим */ } };
  const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const svg = p => `<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
  const CHEV = svg('<path d="M9 6l6 6-6 6"/>').replace('<svg', '<svg class="chv"');

  // s — символ Deriv (нет — цена с Binance), d — знаков после точки, c — раздел, cur — валюты для новостей
  const M = {
    xau: { t: 'XAUUSD', n: 'Золото', s: 'frxXAUUSD', d: 2, c: 'metal', cur: ['USD'] },
    xag: { t: 'XAGUSD', n: 'Серебро', s: 'frxXAGUSD', d: 3, c: 'metal', cur: ['USD'] },
    eur: { t: 'EURUSD', n: 'Евро / доллар', s: 'frxEURUSD', d: 5, c: 'fx', cur: ['EUR', 'USD'] },
    gbp: { t: 'GBPUSD', n: 'Фунт / доллар', s: 'frxGBPUSD', d: 5, c: 'fx', cur: ['GBP', 'USD'] },
    jpy: { t: 'USDJPY', n: 'Доллар / иена', s: 'frxUSDJPY', d: 3, c: 'fx', cur: ['USD', 'JPY'] },
    aud: { t: 'AUDUSD', n: 'Австралиец / доллар', s: 'frxAUDUSD', d: 5, c: 'fx', cur: ['AUD', 'USD'] },
    cad: { t: 'USDCAD', n: 'Доллар / канадец', s: 'frxUSDCAD', d: 5, c: 'fx', cur: ['USD', 'CAD'] },
    chf: { t: 'USDCHF', n: 'Доллар / франк', s: 'frxUSDCHF', d: 5, c: 'fx', cur: ['USD', 'CHF'] },
    btc: { t: 'BTCUSDT', n: 'Биткоин', d: 2, c: 'crypto', cur: ['USD'] },
    eth: { t: 'ETHUSDT', n: 'Эфириум', d: 2, c: 'crypto', cur: ['USD'] },
    nas: { t: 'NAS100', n: 'Насдак 100', s: 'OTC_NDX', d: 1, c: 'index', cur: ['USD'] },
  };
  const CATS = { all: 'Все', metal: 'Металлы', fx: 'Форекс', crypto: 'Крипто', index: 'Индексы' };
  const bar = (a, b, c) => `<svg viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="22" fill="${a}"/><path d="M13 16h18l4 12H9z" fill="${b}"/><path d="M16 19.5h12l1.8 5.5H14.2z" fill="${c}"/></svg>`;
  const FL = {
    US: '<path fill="#fff" d="M0 0h20v20H0z"/><path stroke="#d22f3d" stroke-width="2.2" d="M0 1.5h20M0 6h20M0 10.5h20M0 15h20M0 19.5h20"/><path fill="#2b4a9b" d="M0 0h10.5v9H0z"/>',
    EU: '<path fill="#1f4aa8" d="M0 0h20v20H0z"/><circle cx="10" cy="10" r="5.6" fill="none" stroke="#ffd23f" stroke-width="1.8" stroke-dasharray="1.5 1.43"/>',
    GB: '<path fill="#24408e" d="M0 0h20v20H0z"/><path stroke="#fff" stroke-width="4" d="M0 0l20 20M20 0L0 20"/><path stroke="#d22f3d" stroke-width="1.6" d="M0 0l20 20M20 0L0 20"/><path stroke="#fff" stroke-width="6.4" d="M10 0v20M0 10h20"/><path stroke="#d22f3d" stroke-width="3.6" d="M10 0v20M0 10h20"/>',
    JP: '<path fill="#f3f3f5" d="M0 0h20v20H0z"/><circle cx="10" cy="10" r="4.8" fill="#d22f3d"/>',
    AU: '<path fill="#1f3f8f" d="M0 0h20v20H0z"/><path stroke="#fff" stroke-width="2.4" d="M5 1v8M1 5h8"/><circle cx="14.5" cy="6" r="1.3" fill="#fff"/><circle cx="12" cy="11" r="1.3" fill="#fff"/><circle cx="16.5" cy="12" r="1.3" fill="#fff"/><circle cx="6" cy="14.5" r="2" fill="#fff"/>',
    CA: '<path fill="#fff" d="M0 0h20v20H0z"/><path fill="#d22f3d" d="M0 0h5v20H0zM15 0h5v20h-5zM10 5l1.6 3 2.6-.5-1.4 3.4L10 13.4 7.2 10.9 5.8 7.5l2.6.5z"/>',
    CH: '<path fill="#d22f3d" d="M0 0h20v20H0z"/><path stroke="#fff" stroke-width="3.6" d="M10 4.5v11M4.5 10h11"/>',
  };
  const two = (a, b) => `<i class="fl">${[a, b].map(k => `<svg viewBox="0 0 20 20" aria-hidden="true">${FL[k]}</svg>`).join('')}</i>`;
  const coin = (bg, t) => `<i class="mic" style="background:${bg}">${t}</i>`;
  const ICON = { xau: bar('#f8eecb', '#c1932d', '#efcd6a'), xag: bar('#e6e8ee', '#8d93a3', '#cfd3dd'), btc: coin('#f7931a', '₿'), eth: coin('#8c9eff', 'Ξ'), nas: coin('#2b8fb8', '<span>100</span>'), dxy: coin('#2f7d62', '$'),
    eur: two('EU', 'US'), gbp: two('GB', 'US'), jpy: two('US', 'JP'), aud: two('AU', 'US'), cad: two('US', 'CA'), chf: two('US', 'CH') };

  let H = {}, page = '', chartId = 'xau', items = null, event = null, rep = null;
  let picked = get('monvy-mkts', null);
  picked = Array.isArray(picked) ? picked.filter((k, i, a) => Object.hasOwn(M, k) && a.indexOf(k) === i) : [];
  if (!picked.length) picked = ['xau', 'btc', 'xag'];

  // ── Цены ──
  const Q = {};
  const num = (v, d) => v.toLocaleString('ru-RU', { minimumFractionDigits: d, maximumFractionDigits: d });
  const price = id => Q[id] && Q[id].p > 0 ? num(Q[id].p, M[id].d) : '—';
  const chg = id => { const q = Q[id]; if (!q) return NaN; return Number.isFinite(q.ch) ? q.ch : q.from > 0 && q.p > 0 ? (q.p / q.from - 1) * 100 : NaN; };
  const side = c => c >= 0 ? 'up' : 'down';
  const pct = (c, arrow) => Number.isFinite(c) ? `${arrow ? (c >= 0 ? '↑ ' : '↓ ') : ''}${c >= 0 ? '+' : '−'}${Math.abs(c).toFixed(2)}%` : '';
  let painting = 0;
  function quote(id, q) {
    if (!Object.hasOwn(M, id)) return;
    Q[id] = { ...Q[id], ...q };
    if (!painting) painting = setTimeout(() => { painting = 0; paint(); }, 120);
  }
  let ws = null, wsKey = '', wsWait = 1000, wsTimer = 0, histAt = 0;
  function wanted() {
    if (document.hidden) return [];
    const ids = page === 'home' ? picked : page === 'markets' ? Object.keys(M) : page === 'chart' ? innerWidth <= 800 ? Object.keys(M) : [chartId] : [];
    return ids.filter(k => M[k] && M[k].s);
  }
  function feed(force) {
    const ids = wanted(), key = ids.join();
    if (!force && key === wsKey && (ws || !key)) return;
    clearTimeout(wsTimer); wsKey = key; const old = ws; ws = null; if (old) old.close();
    if (!key) return;
    let s; try { s = ws = new WebSocket('wss://api.derivws.com/trading/v1/options/ws/public'); } catch (e) { return again(); }
    s.onopen = () => { histAt = now(); for (const id of ids) {
      s.send(JSON.stringify({ ticks_history: M[id].s, style: 'candles', end: 'latest', adjust_start_time: 1, count: 96, granularity: 900 }));
      s.send(JSON.stringify({ ticks: M[id].s, subscribe: 1 })); } };
    s.onmessage = e => {
      if (s !== ws) return;
      let j; try { j = JSON.parse(e.data); } catch (x) { return; }
      const sym = j.tick ? j.tick.symbol || j.echo_req?.ticks : j.echo_req?.ticks_history, id = ids.find(k => M[k].s === sym);
      if (!id) return;
      if (Array.isArray(j.candles)) {
        const v = j.candles.map(c => +c.close).filter(x => x > 0), from = +j.candles[0]?.open;
        if (v.length > 5 && from > 0) { wsWait = 1000; quote(id, { v, from, p: Q[id]?.live ? Q[id].p : v[v.length - 1], at: Q[id]?.at || 0 }); }
      } else if (j.tick && +j.tick.quote > 0) quote(id, { p: +j.tick.quote, at: +j.tick.epoch * 1000, live: true });
    };
    s.onclose = () => { if (s === ws) { ws = null; again(); } };
  }
  function again() { clearTimeout(wsTimer); wsTimer = setTimeout(() => feed(true), wsWait); wsWait = Math.min(30000, wsWait * 2); }

  // ── Линия ──
  function line(v, p) {
    if (!v || v.length < 6) return '';
    v = p > 0 ? [...v, p] : v;
    const lo = Math.min(...v), hi = Math.max(...v), y = q => 8 + (hi - q) / (hi - lo || 1) * 84;
    return { lo, hi, y: y(v[v.length - 1]), pts: v.map((q, i) => `${(i / (v.length - 1) * 94).toFixed(2)},${y(q).toFixed(2)}`).join(' ') };
  }
  let gid = 0;
  function big(el, v, p, d, up) {
    const L = line(v, p); if (!L) return;
    const g = el.dataset.g || (el.dataset.g = 'gf' + ++gid);
    el.className = 'gline ' + (up ? 'up' : 'down');
    el.innerHTML = `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="${g}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity=".28"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs><path class="gd" d="M0 8H100M0 92H100"/><polygon points="0,100 ${L.pts} 94,100" fill="url(#${g})"/><polyline points="${L.pts}"/></svg><i style="top:${L.y.toFixed(1)}%"></i><em class="hi">${num(L.hi, d)}</em><em class="lo">${num(L.lo, d)}</em>`;
  }
  function small(v, p) {
    const L = line(v, p); if (!L) return '';
    const pts = L.pts.split(' ').map(a => { const [x, y] = a.split(','); return (x / 94 * 100).toFixed(1) + ',' + y; }).join(' ');
    return `<svg class="spk" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polygon points="0,100 ${pts} 100,100" fill="currentColor" opacity=".12"/><polyline points="${pts}"/></svg>`;
  }

  // ── Карусели: листаются пальцем, точки показывают место ──
  function dots(track, box, onmove) {
    const kids = () => [...track.children].filter(x => !x.hidden);
    const at = () => { const w = track.clientWidth || 1; return Math.max(0, Math.min(kids().length - 1, Math.round(track.scrollLeft / w))); };
    let last = -1;
    const draw = () => { const n = kids().length, i = at();
      if (box.children.length !== n) { box.innerHTML = Array.from({ length: n }, (_, k) => `<button type="button" aria-label="${k + 1}"></button>`).join(''); last = -1; }
      box.hidden = n < 2;
      if (i !== last) { last = i; [...box.children].forEach((b, k) => b.classList.toggle('on', k === i)); if (onmove) onmove(i); } };
    track.addEventListener('scroll', () => requestAnimationFrame(draw), { passive: true });
    box.addEventListener('click', e => { const i = [...box.children].indexOf(e.target.closest('button')); if (i >= 0) track.scrollTo({ left: i * track.clientWidth, behavior: 'smooth' }); });
    return draw;
  }

  // ── Рынки ──
  const card = id => `<div class="card gcard" data-big="${id}"><button type="button" class="gbtn" data-go="${id}"><span class="ghead"><span class="gico">${ICON[id]}</span><span class="gname"><b>${M[id].n}</b><small>${M[id].t}</small></span><svg class="gfs" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9V5h4M19 9V5h-4M5 15v4h4M19 15v4h-4"/></svg></span>` +
    `<span class="gprice"><span class="pr">—</span><span class="gch" hidden></span></span><span class="gline"></span></button><div class="gsay" data-say="${id}"></div></div>`;
  let drawBig = null, drawHero = null, drawDeck = null, slide = 0;
  function layout() {
    const t = $('bigs'), gold = $('gold-slide');
    t.querySelectorAll('[data-big]:not(#gold-slide)').forEach(x => x.remove());
    gold.hidden = !picked.includes('xau');
    for (const id of picked) { if (id === 'xau') t.append(gold); else t.insertAdjacentHTML('beforeend', card(id)); }
    if (gold.hidden) t.append(gold);
    $('mkts').innerHTML = picked.map(id => `<button class="mcard" data-go="${id}"><span class="mh"><span class="mi">${ICON[id]}</span><b>${M[id].t}</b></span><span class="mr"><span class="pr">—</span><span class="ch"></span></span><span class="ms"></span></button>`).join('');
    t.scrollLeft = 0; slide = 0; drawBig(); others(); says(); paint();
  }
  // Маленькие карточки показывают то, чего нет на большой
  function others() { [...$('mkts').children].forEach((c, i) => { c.hidden = i === slide; }); }
  const until = t => { const m = Math.round((t - now()) / 6e4), a = Math.abs(m), s = a < 60 ? a + ' мин' : a < 1440 ? Math.floor(a / 60) + ' ч' + (a % 60 && a < 360 ? ' ' + a % 60 + ' мин' : '') : Math.round(a / 1440) + ' дн'; return m >= 0 ? 'через ' + s : s + ' назад'; };
  const clock = t => new Date(t).toLocaleString('ru-RU', { timeZone: 'Asia/Tashkent', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const key = x => x.t + '|' + x.cur + '|' + x.title;
  const link = x => `data-ev="${esc(key(x))}"`;
  const IMP = { High: ['Сильное', 3], Medium: ['Среднее', 2], Low: ['Слабое', 1], Holiday: ['Выходной', 0] };
  const nextFor = id => (items || []).find(x => x.t > now() && (x.imp === 'High' || x.imp === 'Medium') && M[id].cur.includes(x.cur));
  function says() {
    document.querySelectorAll('[data-say]').forEach(el => {
      const id = el.dataset.say, q = Q[id], c = chg(id), x = nextFor(id);
      let body = '<p>Жду цены</p>';
      if (q && q.v && Number.isFinite(c)) {
        const all = [...q.v, q.p], lo = Math.min(...all), hi = Math.max(...all), k = (q.p - lo) / (hi - lo || 1);
        body = `<p>За сутки торгов ${c >= 0 ? 'рост' : 'снижение'} на ${Math.abs(c).toFixed(2)}%. Цена ${k > .7 ? 'в верхней части' : k < .3 ? 'в нижней части' : 'в середине'} диапазона.</p><span class="rng"><i style="left:${(k * 96 + 2).toFixed(1)}%"></i></span>`;
      }
      const html = `<div class="sayh">${svg('<path d="M11 3l1.9 5.6L18.5 10.500l-5.6 1.900L11 18l-1.9-5.600L3.5 10.500l5.6-1.900z"/><path d="M19 15v5M16.5 17.500h5"/>')}<b>Что произошло?</b></div>${body}` +
        (x ? `<button type="button" class="rel" ${link(x)}><span><small><span>Ближайшая новость</span> · ${esc(x.cur)} · <span>${until(x.t)}</span></small><b>${esc(x.title)}</b></span>${CHEV}</button>` : '');
      if (el._h !== html) { el._h = html; el.innerHTML = html; }
    });
  }
  function paint() {
    if (page === 'home') {
      for (const id of picked) {
        const q = Q[id], c = chg(id), ok = Number.isFinite(c), sm = $('mkts').querySelector(`[data-go="${id}"]`), bg = id === 'xau' ? null : document.querySelector(`[data-big="${id}"]`);
        if (!q || !sm) continue;
        sm.querySelector('.pr').textContent = price(id);
        const h = sm.querySelector('.ch'); h.textContent = pct(c); h.className = 'ch ' + (ok ? side(c) : '');
        sm.classList.toggle('old', q.live === false);
        const s = sm.querySelector('.ms'); s.className = 'ms ' + (ok ? side(c) : ''); s.innerHTML = small(q.v, q.p);
        if (!bg) continue;
        bg.querySelector('.pr').textContent = price(id);
        const g = bg.querySelector('.gch'); g.hidden = !ok; g.textContent = pct(c, true); g.className = 'gch ' + side(c);
        big(bg.querySelector('.gline'), q.v, q.p, M[id].d, c >= 0);
      }
      says(); if (Q.xau?.v && !newsKey.startsWith((items ? 1 : 0) + ',1')) drawNews();
    }
    if (page === 'markets') document.querySelectorAll('#pk-list [data-pick]').forEach(b => { const id = b.dataset.pick, c = chg(id), h = b.querySelector('.ch'); b.querySelector('.pr').textContent = price(id); h.textContent = pct(c, true); h.className = 'ch ' + (Number.isFinite(c) ? side(c) : ''); });
    if (page === 'chart') head();
  }

  // ── Новости: календарь Forex Factory ──
  // Рисунок карточки — настоящие свечи золота, если они уже пришли
  function art(i) {
    const v = Q.xau?.v, L = v && line(v.slice(-48));
    return `<span class="art a${i % 4}" aria-hidden="true">${L ? `<svg viewBox="0 0 94 100" preserveAspectRatio="none"><polygon points="0,100 ${L.pts} 94,100"/><polyline points="${L.pts}"/></svg>` : ''}</span>`;
  }
  const slideNews = (x, i, tag) => `<button type="button" class="nsl" ${link(x)}>${art(i)}${tag ? `<span class="ntag i${esc(x.imp)}">${svg('<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>')}<span>${IMP[x.imp][0]}</span></span>` : ''}<span class="ntx"><small>${esc(x.cur)} · <span data-t="${x.t}">${until(x.t)}</span></small><b>${esc(x.title)}</b></span></button>`;
  let newsKey = '';
  function drawNews() {
    if (!$('hero')) return;
    const up = (items || []).filter(x => x.t > now() - 36e5);
    // Сильных впереди нет (праздники, выходные) — наверху ближайшие средние, нет и их — последние сильные
    let top = up.filter(x => x.imp === 'High').slice(0, 4); if (!top.length) top = up.filter(x => x.imp === 'Medium').slice(0, 3);
    if (!top.length) top = (items || []).filter(x => x.imp === 'High' && x.t <= now()).slice(-3).reverse();
    const rest = up.filter(x => !top.includes(x) && x.imp !== 'Holiday').slice(0, 6), k = [items ? 1 : 0, Q.xau?.v ? 1 : 0, ...top.map(key), '#', ...rest.map(key)].join();
    if (k === newsKey) { document.querySelectorAll('#page-home [data-t]').forEach(e => { e.textContent = until(+e.dataset.t); }); return; }
    newsKey = k;
    const none = t => `<a class="nsl" href="#news">${art(0)}<span class="ntx"><small>Forex Factory</small><b>${t}</b></span></a>`;
    $('hero').innerHTML = top.map((x, i) => slideNews(x, i, true)).join('') || none(items ? 'На этой неделе важных новостей больше нет' : 'Календарь новостей');
    $('deck').innerHTML = rest.map((x, i) => slideNews(x, i + 1)).join('');
    $('deck-box').hidden = !rest.length;
    drawHero(); drawDeck();
  }
  function news(j) { items = j && Array.isArray(j.items) ? j.items : null; drawNews(); if (page === 'home') says(); if (page === 'event') drawEvent(); }
  function drawEvent() {
    const x = event && (items || []).find(y => key(y) === event), box = $('ev-box');
    if (!x) { box.innerHTML = `<p class="sig-empty">${items ? 'Событие не найдено' : 'Загружаю…'}</p>`; return; }
    const [name, n] = IMP[x.imp], ok = svg('<circle cx="12" cy="12" r="9"/><path d="M8.5 12.200l2.4 2.4 4.6-5"/>');
    const row = (a, b) => `<li>${ok}<span><span>${a}</span>${b ? ' <b>' + esc(b) + '</b>' : ''}</span></li>`;
    box.innerHTML = `<div class="nsl solo">${art(0)}</div><div class="evm"><span class="pill">${esc(x.cur)}</span><small>${until(x.t)}</small></div><h1 class="evt">${esc(x.title)}</h1><p class="hsub">Forex Factory · ${clock(x.t)}</p>` +
      `<div class="card evc"><div class="evh"><span><small class="cap">Влияние на рынок</small><b class="i${esc(x.imp)}">${name}</b></span><span class="lvl i${esc(x.imp)}">${[1, 2, 3].map(i => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</span></div><ul>` +
      row('Время выхода, Ташкент', clock(x.t)) + (x.fc ? row('Прогноз', x.fc) : '') + (x.prev ? row('Прошлое значение', x.prev) : '') + row('Бот новости не учитывает: решение о входе за вами') + '</ul></div>';
  }

  // ── Выбор рынков ──
  let cat = 'all';
  function drawPick() {
    const n = picked.length, all = Object.keys(M).length, find = $('pk-q').value.trim().toLowerCase(), T = s => window.MonvyLang?.t(s) ?? s;
    $('pk-ring').style.setProperty('--p', n / all); $('pk-n').textContent = n; $('pk-sub').textContent = `${n} / ${all}`;
    $('pk-cats').innerHTML = Object.entries(CATS).map(([k, t]) => `<button type="button" data-cat="${k}" aria-pressed="${k === cat}">${t}</button>`).join('');
    const ids = Object.keys(M).filter(id => (cat === 'all' || M[id].c === cat) && (!find || [M[id].t, M[id].n, T(M[id].n)].join(' ').toLowerCase().includes(find)));
    $('pk-list').innerHTML = ids.map(id => { const on = picked.includes(id);
      return `<button type="button" class="pk" data-pick="${id}" aria-pressed="${on}"><span class="gico">${ICON[id]}</span><span class="pkn"><b>${M[id].n}</b><small><i class="${M[id].c}"></i>${M[id].t} · <span>${CATS[M[id].c]}</span></small></span><span class="pkp"><span class="pr">—</span><span class="ch"></span></span><span class="pkb">${svg(on ? '<path d="M6 12.500l4 4 8-9"/>' : '<path d="M12 6v12M6 12h12"/>')}</span></button>`; }).join('') || '<p class="sig-empty">Ничего не найдено</p>';
    paint();
  }
  function toggle(id) {
    if (picked.includes(id)) { if (picked.length === 1) return; picked = picked.filter(k => k !== id); } else picked.push(id);
    put('monvy-mkts', picked); layoutDirty = true;
  }
  let layoutDirty = true;

  // ── График: шапка ──
  function head() {
    const m = M[chartId], q = Q[chartId], c = chg(chartId), own = ['xau', 'btc', 'eth'].includes(chartId);
    $('ch-ic').innerHTML !== undefined && $('ch-ic').dataset.id !== chartId && ($('ch-ic').dataset.id = chartId, $('ch-ic').innerHTML = ICON[chartId]);
    if (!own) $('q-px').textContent = m ? price(chartId) : '—';
    const diff = q && q.p > 0 && Number.isFinite(c) ? q.p - q.p / (1 + c / 100) : NaN;
    $('ch-chg').textContent = Number.isFinite(diff) ? q.p >= 10000 ? pct(c) : `${diff >= 0 ? '+' : '−'}${num(Math.abs(diff), Math.min(M[chartId].d, 5))} (${pct(c)})` : '';
    $('ch-chg').className = side(c);
    $('ch-dot').className = q && q.live && now() - q.at < 30000 ? 'on' : '';
    $('ch-star').setAttribute('aria-pressed', picked.includes(chartId)); $('ch-star').hidden = !m; cards();
  }
  // Карточки пар в шапке телефона: своя цена у каждой, чтобы при листании было видно соседнюю
  function cards() {
    document.querySelectorAll('#whl-p [data-w]').forEach(b => {
      const id = b.dataset.w, c = M[id] ? chg(id) : NaN, q = Q[id], set = (e, t) => { if (e.textContent !== t) e.textContent = t; };
      set(b.querySelector('.wp'), M[id] ? price(id) : 'TradingView'); set(b.querySelector('em'), pct(c)); b.querySelector('em').className = side(c);
      b.querySelector('i:not(.mic,.fl)').className = q && q.live && now() - q.at < 30000 ? 'on' : '';
    });
  }
  function chart(id) { chartId = id; if (page === 'chart') { feed(); head(); } }

  // ── Журнал бота: готовые итоги ──
  function report(r) {
    rep = r; if (!$('st-n')) return;
    const b = $('bell-n'); b.hidden = !r.open; b.textContent = r.open;
    document.querySelectorAll('[data-st]').forEach(e => { const s = r.by[e.dataset.st]; e.innerHTML = s ? `<span>Сделок: ${s.n} · винрейт ${s.win}</span> · <b class="${s.dol > 0 ? 'up' : s.dol < 0 ? 'down' : ''}">${s.usd}</b>` : ''; });
    $('st-open').textContent = 'В сделке: ' + r.open; $('st-head').textContent = r.head || 'Агент ещё не присылал данных.';
    $('st-days').innerHTML = r.days.map(d => `<i class="${d.v > 0 ? 'p' : d.v < 0 ? 'm' : ''}" title="${esc(d.d)} · ${d.v.toFixed(2)} $"></i>`).join('');
    $('st-n').textContent = r.n; $('st-w').textContent = r.win; $('st-u').textContent = r.usd;
    $('pf-j').textContent = r.n; $('pf-bal').textContent = r.bal.toFixed(2) + ' $';
    $('pf-day').textContent = (r.day < 0 ? '−' : '') + Math.abs(r.day).toFixed(2) + ' / 40 $'; $('pf-dayb').style.width = Math.max(0, Math.min(100, r.day / 40 * 100)) + '%';
    $('pf-win').textContent = r.win; $('pf-winb').style.width = (parseInt(r.win, 10) || 0) + '%';
  }

  // ── Профиль ──
  const name = () => String(get('monvy-name', '') || '').slice(0, 30);
  function person() {
    const n = name(), h = +new Date().toLocaleString('en-GB', { timeZone: 'Asia/Tashkent', hour: '2-digit', hour12: false });
    $('hi-t').textContent = h < 5 || h >= 23 ? 'Доброй ночи' : h < 12 ? 'Доброе утро' : h < 18 ? 'Добрый день' : 'Добрый вечер';
    $('hi-n').textContent = n ? ', ' + n.split(/\s+/)[0] : '';
    $('pf-name').textContent = n || 'Трейдер'; $('pf-ava').textContent = n ? n.split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase() : 'M';
    $('pf-a').textContent = (get('monvy.ui.alerts', []) || []).filter(a => a && !a.done).length;
  }
  function chips() { $('set-mkts').innerHTML = picked.map(id => `<span class="mchip"><span class="mi">${ICON[id]}</span>${M[id].t}</span>`).join(''); }

  // ── Разделы ──
  const PARENT = { ideas: 'chart', signals: 'profile', stats: 'profile', settings: 'profile', tools: 'profile', markets: 'home', news: 'home', event: 'news' };
  const trail = [];
  function route(id) {
    if (id !== page) { if (trail[trail.length - 2] === id) trail.pop(); else trail.push(id); if (trail.length > 30) trail.shift(); }
    page = id; document.body.dataset.page = id; $('bback').hidden = !PARENT[id];
    if (id === 'home') { person(); if (layoutDirty) { layoutDirty = false; layout(); } drawNews(); paint(); }
    if (id === 'markets') drawPick();
    if (id === 'event') { if (!event) { location.hash = '#news'; return; } drawEvent(); }
    if (id === 'profile') person();
    if (id === 'settings') chips();
    if (id === 'chart') head();
    feed();
  }
  function init(h) {
    H = h;
    drawBig = dots($('bigs'), $('bigs-d'), i => { slide = i; others(); });
    drawHero = dots($('hero'), $('hero-d')); drawDeck = dots($('deck'), $('deck-d'), i => $('deck-box').classList.toggle('last', i === $('deck').children.length - 1));
    addEventListener('scroll', () => document.body.classList.toggle('scrolled', scrollY > 44), { passive: true });
    $('bback').onclick = () => { if (trail.length > 1) history.back(); else location.hash = '#' + PARENT[page]; };
    document.addEventListener('click', e => {
      const ev = e.target.closest('[data-ev]'); if (ev) { event = ev.dataset.ev; location.hash = '#event'; return; }
      const v = e.target.closest('[data-view]'); if (v) { $('ch-more').open && $('ch-more').close(); $('view').querySelector(`[data-v="${v.dataset.view}"]`).click(); return; }
      const px = e.target.closest('[data-press]'); if (px) { if (px.dataset.press === 'fs') { $('ch-more').close(); $('fs').click(); return; } $(px.dataset.press).click(); px.setAttribute('aria-pressed', $(px.dataset.press).getAttribute('aria-pressed')); return; }
      if (e.target.closest('#ch-more a, #ch-more [data-md-tools]')) $('ch-more').close();
    });
    $('pk-cats').onclick = e => { const b = e.target.closest('button'); if (b) { cat = b.dataset.cat; drawPick(); } };
    $('pk-list').onclick = e => { const b = e.target.closest('[data-pick]'); if (b) { toggle(b.dataset.pick); drawPick(); } };
    $('pk-q').oninput = drawPick;
    $('ch-star').onclick = () => { toggle(chartId); head(); };
    $('ch-dots').onclick = () => { document.querySelectorAll('#ch-more [data-press]:not([data-press=fs])').forEach(b => { const s = $(b.dataset.press); b.hidden = s.hidden; b.setAttribute('aria-pressed', s.getAttribute('aria-pressed')); }); $('ch-more').showModal(); };
    $('ch-more').onclick = e => { if (e.target === $('ch-more') || e.target.closest('.shx')) $('ch-more').close(); };
    $('pf-edit').onclick = () => { const f = $('pf-form'); f.hidden = !f.hidden; if (!f.hidden) { f.elements.n.value = name(); f.elements.n.focus(); } };
    $('pf-form').onsubmit = e => { e.preventDefault(); put('monvy-name', e.target.elements.n.value.trim().slice(0, 30)); e.target.hidden = true; person(); };
    document.querySelectorAll('[data-lang]').forEach(b => { b.setAttribute('aria-pressed', b.dataset.lang === ((window.MonvyLang && MonvyLang.lang) || 'ru')); b.onclick = () => window.MonvyLang && MonvyLang.set(b.dataset.lang); });
    document.addEventListener('visibilitychange', () => feed());
    addEventListener('online', () => { wsWait = 1000; feed(true); });
    setInterval(() => { if (document.hidden) return; if (page === 'home') { drawNews(); says(); } if (page === 'chart') head(); if (ws && now() - histAt > 3e5) feed(true); }, 30e3);
  }
  return { cards, init, route, quote, news, report, chart, big, has: id => Object.hasOwn(M, id), picked: () => picked, page: () => page, icon: id => ICON[id] };
})();
