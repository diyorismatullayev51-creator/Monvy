/* Нижнее меню: стеклянная линза под пальцем. Появляется на текущей вкладке, тянется за пальцем,
   внутри та же строка меню, только крупнее и синяя. Отпустил — открылась вкладка под линзой. */
window.LiquidTab = function (bar) {
  'use strict';
  const tabs = [...bar.querySelectorAll('a')], still = matchMedia('(prefers-reduced-motion:reduce)');
  const lens = document.createElement('div'); lens.className = 'lens'; lens.setAttribute('aria-hidden', 'true');
  lens.innerHTML = '<div class="lin">' + tabs.map(a => `<span data-page="${a.dataset.page}">${a.innerHTML}</span>`).join('') + '</div>';
  bar.append(lens);
  const row = lens.firstChild, Z = 1.16;
  const h = window.hapticDrag ? hapticDrag(bar, true) : null, ios = !!bar.querySelector('[data-haptic-drag]');
  let w = 0, L = 0, left = 0, x = 0, vx = 0, tx = 0, g = 0, vg = 0, tg = 0, raf = 0, prev = 0, last = -1, touch = false;
  const mid = i => 4 + w * (i + .5), at = px => Math.max(0, Math.min(tabs.length - 1, Math.floor((px - 4) / w)));
  const tick = () => { if (ios) h.trigger(); else if (navigator.vibrate) navigator.vibrate(8); };
  function draw() {
    const k = Math.min(.16, Math.abs(vx) / 9000), s = w / L + (1 - w / L) * g;               // на скорости линза вытягивается
    lens.style.transform = `translate3d(${x - L / 2}px,0,0) scale(${s * (1 + k)},${(.86 + .14 * g) * (1 - k * .6)})`;
    lens.style.opacity = Math.max(0, Math.min(1, g * 2.5));
    row.style.transform = `translate3d(${L / 2 - x * Z}px,0,0) scale(${Z})`;
  }
  function frame(now) {
    let dt = Math.min(.04, (now - prev) / 1000 || .016); prev = now;
    if (still.matches) { x = tx; g = tg; vx = vg = 0; }
    else for (let n = Math.ceil(dt / .004), q = dt / n; n--;) {                              // пружина, малыми шагами
      vx += ((tx - x) * (touch ? 900 : 420) - vx * (touch ? 52 : 30)) * q; x += vx * q;
      vg += ((tg - g) * 520 - vg * 30) * q; g += vg * q;
    }
    if (!touch && tg && Math.abs(tx - x) < 2) tg = 0;
    draw();
    if (!touch && !tg && g < .03 && Math.abs(vg) < 2) { raf = 0; g = vg = vx = 0; lens.style.opacity = 0; bar.classList.remove('lift'); return; }
    raf = requestAnimationFrame(frame);
  }
  const run = () => { if (!raf) { prev = performance.now(); raf = requestAnimationFrame(frame); } };
  bar.addEventListener('touchstart', e => {
    if (e.touches.length !== 1) return;
    const r = bar.getBoundingClientRect(); left = r.left + bar.clientLeft; w = (bar.clientWidth - 8) / tabs.length; L = w * 1.3;
    lens.style.width = L + 'px'; row.style.width = bar.clientWidth + 'px';
    const cur = Math.max(0, tabs.findIndex(a => a.classList.contains('on')));
    if (!raf) { x = mid(cur); vx = 0; }
    const i = at(e.touches[0].clientX - left);
    last = i; touch = true; tg = 1; tx = mid(i); bar.classList.add('lift'); run();
    if (i !== cur && ios) tick();
  }, { passive: true });
  bar.addEventListener('touchmove', e => {
    if (!touch) return;
    const px = e.touches[0].clientX - left, i = at(px);
    tx = Math.max(mid(0), Math.min(mid(tabs.length - 1), px));
    if (i !== last) { last = i; tick(); }
  }, { passive: true });
  const end = e => {
    if (!touch || e.touches.length) return;
    touch = false;
    if (!ios && e.cancelable) e.preventDefault();                                            // иначе ссылка нажмётся второй раз
    if (e.type === 'touchend') { tx = mid(last); tabs[last].click(); }
    else tx = mid(Math.max(0, tabs.findIndex(a => a.classList.contains('on'))));
  };
  bar.addEventListener('touchend', end, { passive: false }); bar.addEventListener('touchcancel', end, { passive: false });
};
