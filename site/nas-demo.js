/* Блок «NAS100 · Демо». Два независимых режима, оба только для чтения:
   облако, отчёт отдельного Worker владельца (nas-demo/cloud), и файл из nas-demo/paper.js, он никуда не отправляется.
   В журналы и статистику других агентов ничего не попадает. */
(function (root) {
  'use strict';
  const KEY = 'monvy.nas.demo', URL_KEY = 'monvy.nas.cloud.url';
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
  // Адрес Worker: только https://имя.аккаунт.workers.dev, без логина, порта, параметров и чужих путей
  function cleanUrl(text) {
    let u; try { u = new URL(String(text).trim()); } catch (e) { return null; }
    return u.protocol === 'https:' && !u.username && !u.password && !u.port && !u.search && !u.hash && /^\/?$|^\/v1\/nas-demo$/.test(u.pathname) && /^[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(u.hostname) ? u.origin : null;
  }
  const STATUS = ['new', 'warmup', 'catchup', 'watch', 'closed', 'stale', 'offline'], WHY = ['trend', 'setup', 'few', 'tick', 'late', 'used', 'signal', 'timeout', 'offline', 'limit', 'refused', 'symbol'];
  // Ответ облака недоверенный: берём только известные поля, итог сверяем со сделками, если пришли все
  function parseCloud(text, page) {
    const d = parse(text); if (!d) return null;
    const j = JSON.parse(text), c = j.cloud, t = j.total, time = v => v === null || (num(v) && v > 0), int = v => Number.isInteger(v) && v >= 0;
    if (!c || typeof c.enabled !== 'boolean' || !STATUS.includes(c.status) || !(c.why === null || WHY.includes(c.why)) || ![null, 'open', 'closed'].includes(c.market) || ![c.beatAt, c.checkedAt, c.nextAt, j.lastCandle].every(time) || !c.history) return null;
    const history = {}; for (const k of ['m15', 'h4', 'd1']) { const h = c.history[k]; if (!h || !int(h.have) || !int(h.need) || typeof h.ready !== 'boolean') return null; history[k] = { have: h.have, need: h.need, ready: h.ready }; }
    if (!t || ![t.n, t.win, t.cancelled].every(int) || t.win > t.n || ![t.gain, t.loss, t.total, t.dd].every(num) || t.gain < 0 || t.loss < 0 || t.dd < 0 || Math.abs(t.gain - t.loss - t.total) > 1e-6) return null;
    if (!(j.next === null || (int(j.next) && j.next > 0)) || d.trades.length > t.n + t.cancelled) return null;
    if (!page && j.next === null) { const s = stats(d.trades); if (s.n !== t.n || s.cancelled !== t.cancelled || Math.abs(s.total - t.total) > 1e-6) return null; }
    return { ...d, lastCandle: j.lastCandle, next: j.next, total: { n: t.n, win: t.win, cancelled: t.cancelled, gain: t.gain, loss: t.loss, total: t.total, dd: t.dd },
      cloud: { enabled: c.enabled, status: c.status, why: c.why, market: c.market, beatAt: c.beatAt, checkedAt: c.checkedAt, nextAt: c.nextAt, history } };
  }
  const WAIT = { trend: 'Тренд H4 неясен, ждём', setup: 'Ждём сигнал', few: 'Мало истории', tick: 'Сигнал пропущен: не было свежего тика', late: 'Свеча M15 пропущена: проверка не успела', used: 'По этой зоне вход уже был', signal: 'Ждём новую свечу M15' };
  const FAIL = { timeout: 'Deriv не ответил вовремя', offline: 'Нет связи с Deriv', limit: 'Deriv просит спрашивать реже', refused: 'Deriv отклонил запрос', symbol: 'Deriv не отдал NAS100' };
  // Что происходит: возраст отметок считаем по часам сервера, late это сколько ответ уже лежит у нас
  function state(d, late) {
    const c = d.cloud, age = t => t === null ? Infinity : d.exportedAt - t + late;
    if (c.beatAt === null) return { bad: true, text: 'Расписание ещё не запускалось' };
    if (age(c.beatAt) > 18e4) return { bad: true, text: late > 18e4 ? 'Данные устарели' : 'Расписание остановлено или задерживается' };
    if (!c.enabled) return { text: 'Пауза' };
    if (c.status === 'offline') return { bad: true, text: FAIL[c.why] || FAIL.offline };
    if (c.status === 'new' && c.checkedAt === null) return { text: 'Ждём первую проверку' };
    if (age(c.checkedAt) > 18e4) return { bad: true, text: 'Проверка не завершается' };
    if (c.status === 'warmup') return { text: 'Собираем историю' };
    if (c.status === 'catchup') return { text: 'Догоняем позицию по M1' };
    if (c.status === 'closed') return { text: 'Рынок закрыт' };
    if (c.status === 'stale') return { bad: true, text: 'Рынок открыт, но данные опаздывают' };
    if (d.position) return { text: d.position.status === 'open' ? 'Демо-позиция открыта' : 'Демо-ордер ждёт входа' };
    return { text: WAIT[c.why] || 'Ждём новую свечу M15' };
  }
  const api = { parse, stats, parseCloud, cleanUrl, state, KEY, URL_KEY };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  root.NasDemo = api;

  const box = document.getElementById('nas-demo'); if (!box) return;
  const $ = s => box.querySelector(s), N = k => $(`[data-n=${k}]`), set = (k, v) => { const e = N(k); if (e.textContent !== v) e.textContent = v; };
  const f = (v, d) => v === null ? '—' : (d === 2 && v > 0 ? '+' : '') + v.toFixed(d === undefined ? 1 : d);
  const time = t => new Date(t + 5 * 36e5).toISOString().slice(0, 16).replace('T', ' ') + ' UZT';
  const read = k => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
  const write = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); return true; } catch (e) { return false; } };
  const say = m => set('msg', m);

  /* ── общий вывод ── */
  function numbers(s, costs, pos, trades) {
    set('n', String(s.n)); set('win', s.winPct === null ? '—' : f(s.winPct, 0) + '%'); set('avg', s.avg === null ? '—' : f(s.avg, 2) + 'R');
    set('sum', f(s.total, 2) + 'R'); set('dd', s.n ? f(s.dd) + 'R' : '—'); set('pf', s.pf === null ? '—' : s.pf.toFixed(2)); set('cancel', String(s.cancelled));
    set('cost', costs.spread === null || costs.slip === null ? '—' : costs.spread + ' / ' + costs.slip);
    set('pos', !pos ? 'нет' : pos.status === 'open' ? 'открыта' : 'ждёт входа');
    N('lv').hidden = !pos; set('lv', pos ? `${pos.dir > 0 ? 'BUY' : 'SELL'} ${pos.entry.toFixed(2)} · SL ${pos.stop.toFixed(2)} · TP ${pos.target.toFixed(2)}` : '');
    const html = trades.map(t => `<li data-noi18n><span>${t.dir > 0 ? 'BUY' : 'SELL'} ${t.entry.toFixed(2)} · ${time(t.closeAt)}</span><b class="${t.r > 0 ? 'up' : 'dn'}">${f(t.r, 2)}R</b></li>`).join(''), list = $('.nd-list');
    if (list._h !== html) { list._h = html; list.innerHTML = html; }          // в строке только числа, собранные здесь
  }
  const closed = l => l.filter(t => t.status === 'closed').sort((a, b) => b.closeAt - a.closeAt);

  /* ── файл ── */
  function drawFile() {
    const d = parse(read(KEY));
    set('state', !d ? 'Демо не запущено' : d.running ? 'Работало на момент выгрузки' : 'Остановлено на момент выгрузки');
    set('at', d ? time(d.exportedAt) : ''); N('fileat').hidden = false; $('.nd-body').hidden = !d; N('clear').hidden = !d;
    if (d) numbers(stats(d.trades), d.costs, d.position, closed(d.trades).slice(0, 10));
  }

  /* ── облако ── */
  const EVERY = 6e4, SHOW = 10;
  let mode = 'file', url = null, data = null, got = 0, err = '', seen = new Map(), next = null, show = SHOW, ctl = null, timer = 0, visible = false, busy = false;
  const forget = () => { data = null; got = 0; err = ''; seen = new Map(); next = null; show = SHOW; };
  function drawCloud() {
    const on = !!url, late = Date.now() - got, st = data && state(data, late);
    N('state').classList.toggle('warn', !!(on && (err || (st && st.bad))));
    set('state', !on ? 'Облако не подключено' : st ? (err && !st.bad ? 'Нет связи с облаком' : st.text) : err ? 'Нет связи с облаком' : 'Подключаемся…');
    N('off').hidden = N('guide').hidden = on; N('urlrow').hidden = on; N('unlink').hidden = !on; N('reload').hidden = !on; set('host', on ? url.slice(8) : ''); N('host').hidden = !on;
    N('warn').hidden = !err; set('warn', err); N('fileat').hidden = true; $('.nd-body').hidden = !data; N('live').hidden = !data; if (!data) { N('empty').hidden = N('hist').hidden = N('more').hidden = true; return; }
    const c = data.cloud, t = data.total, warm = Object.values(c.history).some(h => !h.ready), all = closed([...seen.values()]);
    set('now', st.text); set('check', c.checkedAt ? time(c.checkedAt) : '—'); set('beat', c.beatAt ? time(c.beatAt) : '—'); set('m15', data.lastCandle ? time(data.lastCandle + 9e5) : '—');
    N('hist').hidden = !warm; if (warm) set('hist', ['m15', 'h4', 'd1'].map(k => `${k.toUpperCase()} ${c.history[k].have}/${c.history[k].need}`).join(' · '));
    numbers({ n: t.n, cancelled: t.cancelled, winPct: t.n ? 100 * t.win / t.n : null, avg: t.n ? t.total / t.n : null, total: t.total, dd: t.dd, pf: t.loss ? t.gain / t.loss : null }, data.costs, data.position, all.slice(0, show));
    N('empty').hidden = !(c.checkedAt && !warm && !t.n && !t.cancelled && !data.position && !err && !st.bad);
    N('more').hidden = all.length <= show && next === null;
  }
  const plan = () => { clearTimeout(timer); timer = 0; if (mode === 'cloud' && url && visible && !document.hidden) timer = setTimeout(load, EVERY); };
  async function load(before) {
    if (mode !== 'cloud' || !url) return;
    clearTimeout(timer); if (ctl) ctl.abort(); const my = ctl = new AbortController(), stop = setTimeout(() => my.abort(), 12e3), page = typeof before === 'number'; busy = true;
    try {
      const r = await fetch(url + '/v1/nas-demo' + (page ? '?before=' + before : ''), { signal: my.signal, mode: 'cors', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store' });
      if (!r.ok) { let e = {}; try { e = await r.json(); } catch (x) { /* не JSON */ } throw new Error(r.status === 503 && e.error === 'setup' ? 'База ещё не настроена: проверь привязку DB и таблицы.' : r.status === 429 ? 'Слишком частые запросы, подожди минуту.' : 'Облако ответило ошибкой.'); }
      const text = await r.text(), d = text.length < 1e6 ? parseCloud(text, page) : null; if (my !== ctl) return;
      if (!d) throw new Error('Ответ облака повреждён, он не показан.');
      if (!page && !d.trades.some(t => seen.has(t.id))) { seen = new Map(); next = d.next; }   // первая загрузка или разрыв больше страницы
      d.trades.forEach(t => seen.set(t.id, t)); if (page) next = d.next;
      data = d; got = Date.now(); err = '';
    } catch (e) {
      if (my !== ctl) return;
      err = e.name === 'Error' ? e.message : 'Нет ответа от облака. Показаны прошлые данные, если они были.';
    } finally { clearTimeout(stop); if (my === ctl) { ctl = null; busy = false; drawCloud(); plan(); } }
  }
  const wake = () => { if (mode === 'cloud' && url && visible && !document.hidden) { if (!busy) load(); } else { clearTimeout(timer); timer = 0; } };
  new IntersectionObserver(l => { const v = l.at(-1).isIntersecting; if (v !== visible) { visible = v; wake(); } }).observe(box);
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('pageshow', e => { if (e.persisted) wake(); });

  function open(m) {
    mode = m; if (ctl) { ctl.abort(); ctl = null; busy = false; } clearTimeout(timer); timer = 0; say('');
    box.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === m)));
    $('.nd-cloud').hidden = m !== 'cloud'; $('.nd-act').hidden = m !== 'file'; N('state').classList.remove('warn');
    if (m === 'file') { ['live', 'empty', 'more', 'warn'].forEach(k => { N(k).hidden = true; }); drawFile(); } else { drawCloud(); wake(); }
  }
  box.addEventListener('click', e => {
    const m = e.target.closest('[data-mode]'); if (m) return open(m.dataset.mode);
    const b = e.target.closest('button[data-n]'); if (!b) return;
    if (b.dataset.n === 'clear') { write(KEY, null); say(''); drawFile(); }
    if (b.dataset.n === 'reload') load();
    if (b.dataset.n === 'unlink') { write(URL_KEY, null); url = null; forget(); open('cloud'); }
    if (b.dataset.n === 'more') { show += SHOW; if (closed([...seen.values()]).length < show && next !== null) load(next); else drawCloud(); }
  });
  $('.nd-url').addEventListener('submit', e => {
    e.preventDefault(); const u = cleanUrl($('.nd-url input').value);
    if (!u) return say('Нужен адрес вида https://имя.аккаунт.workers.dev без параметров.');
    if (!write(URL_KEY, u)) return say('Браузер не дал сохранить адрес.');
    $('.nd-url input').value = ''; url = u; forget(); open('cloud');
  });
  $('input[type=file]').addEventListener('change', async e => {
    const file = e.target.files[0]; e.target.value = ''; if (!file) return;
    const d = file.size < 3e6 ? parse(await file.text()) : null;
    if (!d) return say('Это не файл демо NAS100. Прежние данные не изменены.');
    if (!write(KEY, JSON.stringify(d))) return say('Браузер не дал сохранить файл.');
    say(''); if (mode === 'file') drawFile();
  });
  url = cleanUrl(read(URL_KEY)); open(url || !parse(read(KEY)) ? 'cloud' : 'file');
})(typeof window !== 'undefined' ? window : globalThis);
