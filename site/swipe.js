/* Шапка графика на телефоне: карточка пары и таймфрейм рядом листаются пальцем. */
window.SwipePick = function (box, items, onPick) {
  'use strict';
  box.innerHTML = '<div class="whs">' + items.map(x => `<button type="button" data-w="${x.id}">${x.html}</button>`).join('') + '</div>';
  const line = box.firstChild, btns = [...line.children];
  let cur = 0, aim = -1, touch = false, moved = false, timer = 0;
  const step = () => btns[0].getBoundingClientRect().width;
  const near = () => Math.max(0, Math.min(btns.length - 1, Math.round(line.scrollLeft / step())));
  const mark = i => btns.forEach((b, k) => b.classList.toggle('on', k === i));
  const go = (i, smooth) => { aim = i; line.scrollTo({ left: i * step(), behavior: smooth && !matchMedia('(prefers-reduced-motion:reduce)').matches ? 'smooth' : 'instant' }); };
  const press = () => btns.forEach((b, k) => b.setAttribute('aria-pressed', k === cur));
  function settle() {
    // Меняем пару только после жеста человека, когда палец отпущен и лента встала на место.
    if (!moved || touch || !step()) return;
    const i = near();
    if (Math.abs(line.scrollLeft - i * step()) > 2) { timer = setTimeout(settle, 100); return; }
    moved = false; aim = i; mark(i);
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
