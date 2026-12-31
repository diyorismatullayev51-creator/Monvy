/* Светлое или тёмное оформление. Все цвета сайта написаны под чёрный: для белого они пересчитываются здесь —
   и в стилях, и на холстах графиков. Подключать последним в <head>. Выбор хранится в браузере. */
window.MonvyTheme = (() => {
  'use strict';
  // Режим: light, dark или system (как в телефоне). Пока человек не выбрал сам — светлый.
  let mode = 'light';
  try { const m = localStorage.getItem('monvy-theme'); if (m === 'dark' || m === 'system') mode = m; } catch (e) { /* приватный режим */ }
  const isLight = m => m === 'system' ? !(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) : m === 'light';
  const light = isLight(mode);
  const RE = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*(?:,\s*[\d.]+\s*)?\)|\bwhite\b/gi;
  const parse = s => {
    if (/^white$/i.test(s)) s = '#fff';
    if (s[0] !== '#') { const n = s.match(/[\d.]+/g).map(Number); return [n[0], n[1], n[2], n[3] === undefined ? 1 : n[3]]; }
    let h = s.slice(1); if (h.length < 5) h = [...h].map(x => x + x).join('');
    const n = h.match(/../g).map(x => parseInt(x, 16)); return [n[0], n[1], n[2], n.length > 3 ? n[3] / 255 : 1];
  };
  const lum = c => { const f = c.map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * f[0] + .7152 * f[1] + .0722 * f[2]; };
  // Та же краска с другой светлотой (0–1)
  const tone = (c, L) => {
    const max = Math.max(...c), min = Math.min(...c), l = (max + min) / 510, d = (max - min) / 255;
    const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0, a = Math.min(1, s) * Math.min(L, 1 - L), m = (max + min) / 2, k = max - min;
    return c.map(v => Math.round(255 * Math.min(1, Math.max(0, L + (k ? (v - m) / (k / 2) * a : 0)))));
  };
  function one(s) {
    const p = parse(s), c = p.slice(0, 3), al = p[3], max = Math.max(...c), min = Math.min(...c), L = (max + min) / 510;
    if (max < 6 && al < .75) return s;                                 // тени и затемнение под окнами
    let r = c;
    if (L < .25) r = tone(c, 1 - L * .6);                              // тёмные подложки, сетка и рамки → почти белые
    else if ((max - min) / 255 < .2) r = tone(c, 1 - L);               // белый и серый текст → чёрный и серый
    else for (let l = L; lum(r) > .24 && l > .2; l -= .03) r = tone(c, l);   // яркие цвета темнее, чтобы читались на белом
    return al < 1 ? `rgba(${r.join(',')},${+al.toFixed(3)})` : `rgb(${r.join(',')})`;
  }
  const memo = new Map();
  function color(s) {
    if (!light || typeof s !== 'string') return s;
    let r = memo.get(s);
    if (r === undefined) { if (memo.size > 4000) memo.clear(); memo.set(s, r = s.replace(RE, one)); }
    return r;
  }
  const solid = s => { const p = parse(s), c = p.slice(0, 3), max = Math.max(...c), min = Math.min(...c), L = (max + min) / 510; return p[3] > .9 && (max - min) / 255 >= .2 && L >= .25; };
  // Тени под белым фоном слабее, иначе карточки выглядят грязными
  const soft = s => { const p = parse(s); return Math.max(p[0], p[1], p[2]) < 6 ? `rgba(0,0,0,${+(p[3] * .15).toFixed(3)})` : one(s); };
  function css(text) {
    return text.replace(/\{[^{}]*\}/g, block => {
      const bg = (block.match(/background(?:-color)?:[^;}]*/g) || []).join(' ');
      const filled = /var\(--grad\)/.test(bg) || (bg.match(RE) || []).some(solid);   // белая надпись на цветной кнопке остаётся белой
      return block.replace(/([\w-]+)(\s*:)([^;{}]*)/g, (m, k, sep, v) =>
        k === '--on' || (filled && (k === 'color' || /^background/.test(k))) ? m : k === 'color-scheme' ? k + sep + 'light' : k === 'box-shadow' ? k + sep + v.replace(RE, soft) : k + sep + v.replace(RE, one));
    });
  }
  function canvas(ctx) {
    if (!light) return ctx;
    const P = Object.getPrototypeOf(ctx);
    for (const k of ['fillStyle', 'strokeStyle', 'shadowColor']) {
      const d = Object.getOwnPropertyDescriptor(P, k);
      if (d) Object.defineProperty(ctx, k, { configurable: true, get() { return d.get.call(this); }, set(v) { d.set.call(this, color(v)); } });
    }
    for (const k of ['createLinearGradient', 'createRadialGradient']) ctx[k] = (...a) => {
      const g = P[k].apply(ctx, a), add = g.addColorStop;
      g.addColorStop = (o, c) => add.call(g, o, color(c));
      return g;
    };
    return ctx;
  }
  function set(name) {
    if (name === mode) return;
    try { localStorage.setItem('monvy-theme', name); } catch (e) { return; }
    mode = name;
    if (isLight(name) !== light) location.reload(); else mark();
  }
  if (light) {
    document.documentElement.classList.add('light');
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', '#f4f4f6');
    document.querySelector('meta[name=apple-mobile-web-app-status-bar-style]')?.setAttribute('content', 'default');
    for (const n of document.head.querySelectorAll('style, link[rel=stylesheet]')) {
      if (n.nodeName === 'STYLE') { n.textContent = css(n.textContent); continue; }
      let text; try { text = [...n.sheet.cssRules].map(r => r.cssText).join('\n'); } catch (e) { continue; }   // чужие стили (шрифты)
      const s = document.createElement('style'); s.textContent = css(text); n.after(s); n.disabled = true;
    }
    const fix = document.createElement('style'); fix.textContent = '.tgl.on::after{background:#fff}'; document.head.append(fix);
  }
  document.addEventListener('click', e => {
    const b = e.target.closest?.('[data-theme-set]');
    if (b) set(b.dataset.themeSet);
  });
  function mark() { document.querySelectorAll('[data-theme-set]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.themeSet === mode))); }
  document.addEventListener('DOMContentLoaded', mark);
  return { light, color, css, canvas, set };
})();
