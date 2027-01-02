// «Перенести всё»: память приложения одним кодом — идеи графика, ручные закрытия, имя, настройки.
// В код попадают только ключи из списка. Подключение MT5 (monvy.bot) — секрет, его здесь нет намеренно.
(() => {
  const ALLOW = /^(monvy-(?!fut-bad$|ver$|intro$)[\w-]+|monvy\.ui\.[\w.-]+|mp\.[\w.-]+)$/, HEAD = 'MONVY2.', MAX = 200;
  const fine = (k, v) => typeof k === 'string' && typeof v === 'string' && k.length < 80 && v.length < 50000 && ALLOW.test(k) && !v.includes('<');
  const json = v => { try { return JSON.parse(v); } catch (e) { return null; } };
  const num = Number.isFinite;

  // «Моя ссылка»: только то, что нужно для такого же баланса и вида. Имени и идей в ней нет, чтобы ссылка была короткой.
  const LINK = new Set(['monvy-closed', 'monvy-theme', 'monvy-lang', 'monvy-ict-off', 'monvy-cvd-off', 'monvy-cvd4h-off', 'monvy-brk-off', 'monvy-ema-off', 'monvy-bank-off', 'monvy-liq-off', 'monvy-mss-off', 'monvy-em-off']);
  const link = (store, base) => { const c = pack(store, k => LINK.has(k)); return c && base + '#my=' + encodeURIComponent(c); };
  function pack(store, only = () => true) {
    const o = {};
    for (let i = 0; i < store.length; i++) { const k = store.key(i), v = store.getItem(k); if (fine(k, v) && only(k)) o[k] = v; }
    if (!Object.keys(o).length) return null;
    return HEAD + btoa(Array.from(new TextEncoder().encode(JSON.stringify(o)), c => String.fromCharCode(c)).join(''));
  }
  // Зафиксированная идея: кривая запись сломала бы расчёт на графике
  const idea = v => { const L = json(v), t = L && L.trade;
    return !!t && Math.abs(t.dir) === 1 && [t.entry, t.stop, t.target, t.rr, L.at, L.seen, L.t0].every(num) && (!L.zone || [L.zone.lo, L.zone.hi, L.zone.ce, L.zone.t].every(num)); };
  // Закрытия складываем: свои на этом телефоне важнее
  function closes(here, code) {
    const a = json(here) || {}, b = json(code); if (!b || typeof b !== 'object' || Array.isArray(b)) return null;
    const ok = Object.entries(b).filter(([, m]) => m && num(m.at) && (m.wait === true || m.px > 0)).map(([k, m]) => [k, m.wait ? { at: m.at, wait: true } : { at: m.at, px: +m.px }]);
    return JSON.stringify({ ...Object.fromEntries(ok), ...a });
  }
  // null — код не подходит, иначе число записей
  function unpack(code, store, only = () => true) {
    let o;
    try {
      const s = String(code).replace(/\s+/g, ''); if (!s.startsWith(HEAD)) return null;
      o = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(s.slice(HEAD.length)), c => c.charCodeAt(0))));
    } catch (e) { return null; }
    if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
    let n = 0;
    for (const [k, raw] of Object.entries(o).slice(0, MAX)) {
      if (!fine(k, raw) || !only(k) || (k.startsWith('monvy-lock-') && !idea(raw))) continue;
      const v = k === 'monvy-closed' ? closes(store.getItem(k), raw) : raw;
      if (v === null) continue;
      store.setItem(k, v); n++;
    }
    return n || null;
  }
  if (typeof module !== 'undefined') { module.exports = { pack, unpack, link, LINK }; return; }

  // Открыли «мою ссылку»: код из адреса уже снят в шапке страницы (MonvyLink). Спрашиваем, потому что ссылка меняет память этого окна.
  window.MonvyLinkApply = () => {
    if (!window.MonvyLink) return;
    const code = window.MonvyLink; window.MonvyLink = '';
    const say = window.MonvyLang ? t => MonvyLang.t(t) : t => t;
    if (confirm(say('Добавить сюда твои закрытия сделок и вид?'))) {
      let n = null; try { n = unpack(code, localStorage, k => LINK.has(k)); } catch (e) { /* память недоступна */ }
      if (n) return location.reload();
      alert(say('Ссылка не подошла. Скопируй её заново.'));
    }
  };
  MonvyLinkApply();

  const $ = id => document.getElementById(id), msg = t => { $('mall-msg').textContent = t; };
  if (!$('mall-copy')) return;
  $('mall-copy').onclick = async () => {
    let code = null; try { code = pack(localStorage); } catch (e) { /* память недоступна */ }
    if (!code) return msg('Переносить пока нечего.');
    try { await navigator.clipboard.writeText(code); msg('Код скопирован. Сохрани его в Заметки.'); }
    catch (e) { $('mall-code').value = code; $('mall-code').select(); msg('Скопируй код из поля.'); }
  };
  $('mall-link').onclick = async () => {
    let url = null; try { url = link(localStorage, location.origin + location.pathname); } catch (e) { /* память недоступна */ }
    if (!url) return msg('Переносить пока нечего.');
    try { await navigator.clipboard.writeText(url); msg('Ссылка скопирована. Открой её там, где нужен твой баланс.'); }
    catch (e) { $('mall-code').value = url; $('mall-code').select(); msg('Скопируй ссылку из поля.'); }
  };
  $('mall-add').onclick = () => {
    let n = null; try { n = unpack($('mall-code').value, localStorage); } catch (e) { return msg('Память телефона недоступна или заполнена.'); }
    if (!n) return msg('Код не подходит. Скопируй его целиком.');
    try { sessionStorage.setItem('monvy-moved', '1'); } catch (e) {}
    location.reload();                                    // всё перечитывается с начала
  };
  try { if (sessionStorage.getItem('monvy-moved')) { sessionStorage.removeItem('monvy-moved'); msg('Готово, всё перенесено.'); } } catch (e) {}
})();
