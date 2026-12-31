/* Шапка графика на телефоне: карточка пары и таймфрейм рядом листаются пальцем. */
window.SwipePick = function (box, items, onPick, haptic) {
  'use strict';
  box.innerHTML = '<div class="whs">' + items.map(x => `<button type="button" data-w="${x.id}">${x.html}</button>`).join('') + '</div>';
  const line = box.firstChild, btns = [...line.children];
  let cur = 0, aim = -1, touch = false, moved = false, timer = 0;
  const step = () => btns[0].getBoundingClientRect().width;
  const near = () => Math.max(0, Math.min(btns.length - 1, Math.round(line.scrollLeft / step())));
  const mark = i => btns.forEach((b, k) => b.classList.toggle('on', k === i));
  const go = (i, smooth) => { aim = i; if (!smooth) line.style.scrollSnapType = ''; line.scrollTo({ left: i * step(), behavior: smooth && !matchMedia('(prefers-reduced-motion:reduce)').matches ? 'smooth' : 'instant' }); };
  const press = () => btns.forEach((b, k) => b.setAttribute('aria-pressed', k === cur));
  function settle() {
    // Меняем пару только после жеста человека, когда палец отпущен и лента встала на место.
    if (!moved || touch || !step()) return;
    const i = near();
    if (Math.abs(line.scrollLeft - i * step()) > 2) { timer = setTimeout(settle, 100); return; }
    moved = false; aim = i; mark(i); line.style.scrollSnapType = '';
    if (i !== cur) { cur = i; press(); onPick(items[i].id); }
  }
  const wait = () => { clearTimeout(timer); timer = setTimeout(settle, 140); };
  line.addEventListener('scroll', () => { if (!step()) return; if (moved) { mark(near()); wait(); } }, { passive: true });
  line.addEventListener('touchstart', () => { touch = moved = true; clearTimeout(timer); }, { passive: true });
  ['touchend', 'touchcancel'].forEach(e => line.addEventListener(e, () => { touch = false; wait(); }, { passive: true }));
  line.addEventListener('wheel', () => { moved = true; wait(); }, { passive: true });
  line.addEventListener('click', e => {
    const i = btns.indexOf(e.target.closest('button')); if (i < 0) return;
    clearTimeout(timer); moved = false; mark(i); go(i, true);
    if (i !== cur) { cur = i; press(); onPick(items[i].id); }
  });
  // Щелчок под пальцем на каждом шаге. iPhone: сайту вибрировать нельзя, щёлкает родной переключатель,
  // он лежит поверх ленты и забирает касание, поэтому ленту здесь двигаем сами. Android: обычная вибрация.
  if (haptic) {
    let x0 = 0, l0 = 0, last = 0, drag = false, lx = 0, lt = 0, v = 0;
    const h = window.hapticDrag ? hapticDrag(box, true) : null, ios = !!box.querySelector('[data-haptic-drag]');
    const tick = () => { const i = near(); if (i === last) return; last = i; if (ios) h.trigger(); else if (touch && navigator.vibrate) navigator.vibrate(8); };
    if (!ios) { line.addEventListener('touchstart', () => { last = near(); }, { passive: true }); line.addEventListener('scroll', () => { if (touch && step()) tick(); }, { passive: true }); }
    else {
      const free = () => { line.style.scrollSnapType = 'none'; };
      box.addEventListener('touchstart', e => {
        if (e.touches.length !== 1) return;
        const t = e.touches[0]; x0 = lx = t.clientX; lt = e.timeStamp; v = 0; drag = false; clearTimeout(timer);
        if (moved) { free(); line.scrollTo({ left: line.scrollLeft, behavior: 'instant' }); }       // поймали ленту на ходу
        touch = true; l0 = line.scrollLeft; last = near();
      }, { passive: true });
      box.addEventListener('touchmove', e => {
        if (!touch) return;
        const x = e.touches[0].clientX, dt = e.timeStamp - lt;
        if (!drag) { if (Math.abs(x - x0) < 6) return; drag = moved = true; free(); }
        if (dt > 0) { v = .6 * v + .4 * (lx - x) / dt; lx = x; lt = e.timeStamp; }
        line.scrollLeft = l0 + x0 - x; tick();
      }, { passive: true });
      const end = e => {
        if (!touch || e.touches.length) return;
        touch = false;
        if (drag || moved) {
          const fling = e.timeStamp - lt < 80 ? v * 160 : 0, i = Math.max(0, Math.min(btns.length - 1, Math.round((line.scrollLeft + fling) / step())));
          free(); go(i, true); wait();
        } else if (e.type === 'touchend') {                                                          // касание без сдвига — выбор кнопки
          const b = btns.find(k => { const q = k.getBoundingClientRect(); return x0 >= q.left && x0 < q.right; }); if (b) b.click();
        }
        drag = false;
      };
      box.addEventListener('touchend', end); box.addEventListener('touchcancel', end);
    }
  }
  function set(id) {
    const i = items.findIndex(x => x.id === id); if (i < 0) return;
    const same = i === cur; cur = i; press();
    if (moved) { if (same) return; moved = false; clearTimeout(timer); }
    mark(i); if (step() && (i !== aim || Math.abs(line.scrollLeft - i * step()) > 2) && !(same && i === aim)) go(i, false);
  }
  addEventListener('resize', () => { if (step() && !touch) { moved = false; go(cur, false); } });
  press();
  return { set, show: () => { if (step()) { moved = false; mark(cur); go(cur, false); } } };
};
