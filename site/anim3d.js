// 3D-анимации для карточек сайта (без библиотек): сфера из точек, узел, тор, галактика, волна, ДНК.
// MonvyAnim.mount(canvas, 'sphere' | 'knot' | 'torus' | 'galaxy' | 'wave' | 'dna') — крутится само медленно; пальцем/мышью можно повернуть (с инерцией),
// тап по сфере — точки разлетаются и собираются. Рисует с частотой экрана (60/120 Гц), не рисует, когда карточку не видно.
(() => {
  'use strict';
  const knotLines = (() => {
    const n = 360, strands = 22, r = .2, C = [];
    const P = t => [Math.sin(t) + 2 * Math.sin(2 * t), Math.cos(t) - 2 * Math.cos(2 * t), -Math.sin(3 * t)].map(v => v / 3);
    for (let i = 0; i <= n; i++) C.push(P(i / n * Math.PI * 2));
    const sub = (a, b) => a.map((v, i) => v - b[i]);
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const norm = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); };
    let N = [0, 0, 1]; const F = [];                      // рамка вдоль кривой без перекручиваний
    for (let i = 0; i <= n; i++) {
      const T = norm(sub(C[(i + 1) % n], C[(i - 1 + n) % n]));
      N = norm(sub(N, T.map(v => v * (N[0] * T[0] + N[1] * T[1] + N[2] * T[2]))));
      F.push([N, cross(T, N)]);
    }
    const out = [];
    for (let s = 0; s < strands; s++) {
      const a = s / strands * Math.PI * 2, c = Math.cos(a) * r, si = Math.sin(a) * r, pts = new Float32Array((n + 1) * 3);
      for (let i = 0; i <= n; i++) for (let j = 0; j < 3; j++) pts[i * 3 + j] = C[i][j] + F[i][0][j] * c + F[i][1][j] * si;
      out.push(pts);
    }
    return out;
  })();
  const spherePts = Array.from({ length: 520 }, () => {
    const y = Math.random() * 2 - 1, r = Math.sqrt(1 - y * y), th = Math.random() * Math.PI * 2;
    return { x: Math.cos(th) * r, y, z: Math.sin(th) * r, j: Math.random() * 6.3, s: .6 + Math.random() * 1.2 };
  });

  // Тор из линий: кольца вдоль и поперёк
  const torusLines = (() => {
    const out = [], R = .62, r = .3, ring = (fn, n) => { const a = new Float32Array((n + 1) * 3); for (let i = 0; i <= n; i++) a.set(fn(i / n * Math.PI * 2), i * 3); return a; };
    const P = (u, v) => [(R + r * Math.cos(v)) * Math.cos(u), r * Math.sin(v), (R + r * Math.cos(v)) * Math.sin(u)];
    for (let k = 0; k < 36; k++) { const u = k / 36 * Math.PI * 2; out.push(ring(v => P(u, v), 48)); }
    for (let k = 0; k < 14; k++) { const v = k / 14 * Math.PI * 2; out.push(ring(u => P(u, v), 120)); }
    return out;
  })();
  // Галактика: спиральные рукава из частиц
  const galaxyPts = Array.from({ length: 900 }, (_, i) => {
    const arm = i % 3, d = Math.pow(Math.random(), .7), a = arm / 3 * Math.PI * 2 + d * 5.2 + (Math.random() - .5) * .5 * (1 - d * .5);
    return { d, a, y: (Math.random() - .5) * .12 * (1 - d), s: .5 + Math.random() * 1.1, hot: d < .25 || Math.random() < .12 };
  });

  function mount(cv, kind) {
    const cx = cv.getContext('2d');
    let W = 0, H = 0, vis = true, raf = 0;
    const size = () => {
      const D = Math.min(3, devicePixelRatio || 1), r = cv.getBoundingClientRect();
      W = r.width; H = r.height; cv.width = Math.round(W * D); cv.height = Math.round(H * D); cx.setTransform(D, 0, 0, D, 0, 0);
    };
    new ResizeObserver(size).observe(cv); size();
    const V = { ay: Math.random() * 6, ax: .45, vy: 0, vx: 0, boom: 0, kick: 0 };
    const AUTO = { sphere: .32, knot: .24, torus: .26, galaxy: .2, wave: .12, dna: .35 }[kind] || .25;   // рад/с — медленно
    if (kind === 'galaxy') V.ax = .9; if (kind === 'wave') V.ax = .75;
    V.vy = AUTO;
    const proj = (x, y, z, R, out) => {
      let c = Math.cos(V.ay), s = Math.sin(V.ay); const x1 = x * c + z * s, z1 = -x * s + z * c;
      c = Math.cos(V.ax); s = Math.sin(V.ax); const y1 = y * c - z1 * s, z2 = y * s + z1 * c;
      const k = 3.2 / Math.max(.4, 3.2 + z2);
      out[0] = W / 2 + x1 * R * k; out[1] = H / 2 + y1 * R * k; out[2] = z2; out[3] = k; return out;
    };
    const tmp = [0, 0, 0, 0];
    function knot() {
      const R = Math.min(W, H) * .42;
      cx.globalCompositeOperation = 'lighter'; cx.lineWidth = 1; cx.strokeStyle = 'rgba(255,140,90,.42)';
      for (const p of knotLines) {
        cx.beginPath();
        for (let i = 0; i < p.length; i += 3) { proj(p[i], p[i + 1], p[i + 2], R, tmp); i ? cx.lineTo(tmp[0], tmp[1]) : cx.moveTo(tmp[0], tmp[1]); }
        cx.stroke();
      }
      cx.globalCompositeOperation = 'source-over';
    }
    function sphere(t) {
      const R = Math.min(W, H) * .36;
      const pts = spherePts.map(p => { const b = 1 + .035 * Math.sin(t * 2.2 + p.j) + V.boom * (.25 + p.s * .45); return [...proj(p.x * b, p.y * b, p.z * b, R, [0, 0, 0, 0]), p.s]; })
        .sort((a, b) => b[2] - a[2]);
      for (const [x, y, z, k, ps] of pts) {
        const f = (1 - z) / 2;
        cx.globalAlpha = .25 + .75 * f; cx.fillStyle = f > .55 ? '#ffffff' : '#e9b8ff';
        cx.beginPath(); cx.arc(x, y, Math.max(.3, (.5 + 1.9 * f) * Math.min(k, 3) * ps), 0, 7); cx.fill();
      }
      cx.globalAlpha = 1;
    }

    function lines(set, color, scale) {
      const R = Math.min(W, H) * scale;
      cx.globalCompositeOperation = 'lighter'; cx.lineWidth = 1; cx.strokeStyle = color;
      for (const p of set) { cx.beginPath(); for (let i = 0; i < p.length; i += 3) { proj(p[i], p[i + 1], p[i + 2], R, tmp); i ? cx.lineTo(tmp[0], tmp[1]) : cx.moveTo(tmp[0], tmp[1]); } cx.stroke(); }
      cx.globalCompositeOperation = 'source-over';
    }
    const dot = (x, y, r, a, c) => { cx.globalAlpha = a; cx.fillStyle = c; cx.beginPath(); cx.arc(x, y, Math.max(.3, r), 0, 7); cx.fill(); };
    function galaxy(t) {
      const R = Math.min(W, H) * .46; cx.globalCompositeOperation = 'lighter';
      for (const p of galaxyPts) {
        const a = p.a - t * (.25 / (.3 + p.d)), b = 1 + V.boom * (.3 + p.s * .4);       // внутри крутится быстрее
        proj(Math.cos(a) * p.d * b, p.y * b, Math.sin(a) * p.d * b, R, tmp);
        dot(tmp[0], tmp[1], (.5 + .9 * p.s) * Math.min(tmp[3], 2), p.hot ? .9 : .55, p.hot ? '#ffd27a' : p.d > .6 ? '#7c5cff' : '#c084fc');
      }
      cx.globalCompositeOperation = 'source-over'; cx.globalAlpha = 1;
    }
    function wave(t) {
      const R = Math.min(W, H) * .4, n = 30;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const x = i / (n - 1) * 2 - 1, z = j / (n - 1) * 2 - 1, d = Math.hypot(x, z);
        const y = .16 * Math.sin(d * 7 - t * 2.2) * (1 - d * .45) + V.boom * .25 * Math.sin(d * 12 - t * 6);
        proj(x * .85, -y, z * .85, R, tmp); const f = (1 - tmp[2]) / 2, h = (y + .16) / .32;
        dot(tmp[0], tmp[1], (.6 + 1.2 * f) * Math.min(tmp[3], 2), .3 + .7 * f, h > .6 ? '#5eead4' : h > .35 ? '#38bdf8' : '#6366f1');
      }
      cx.globalAlpha = 1;
    }
    function dna(t) {
      const R = Math.min(W, H) * .44, n = 26, pts = [];
      for (let i = 0; i < n; i++) {
        const y = i / (n - 1) * 1.9 - .95, a = y * 5.5 + t * .6, b = 1 + V.boom * .5;
        const A = proj(Math.cos(a) * .34 * b, y, Math.sin(a) * .34 * b, R, [0, 0, 0, 0]), B = proj(-Math.cos(a) * .34 * b, y, -Math.sin(a) * .34 * b, R, [0, 0, 0, 0]);
        cx.globalAlpha = .35; cx.strokeStyle = '#94a3b8'; cx.lineWidth = 1; cx.beginPath(); cx.moveTo(A[0], A[1]); cx.lineTo(B[0], B[1]); cx.stroke();
        pts.push([...A, '#f472b6'], [...B, '#60a5fa']);
      }
      pts.sort((a, b) => b[2] - a[2]);
      for (const [x, y, z, k, c] of pts) { const f = (1 - z) / 2; dot(x, y, (2 + 3.5 * f) * Math.min(k, 2), .4 + .6 * f, c); }
      cx.globalAlpha = 1;
    }
    const DRAW = { sphere, knot, torus: () => lines(torusLines, 'rgba(90,200,255,.38)', .5), galaxy, wave, dna };

    // Палец/мышь: тянуть — крутить (вертикальная прокрутка страницы остаётся), тап по сфере — взрыв
    let drag = null, moved = 0;
    cv.style.touchAction = 'pan-y'; cv.style.cursor = 'grab';
    cv.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, t: performance.now() }; moved = 0; V.vy = V.vx = 0; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener('pointermove', e => {
      if (!drag) return; const now = performance.now(), dt = Math.max(1, now - drag.t) / 1000, dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      moved += Math.abs(dx) + Math.abs(dy);
      V.ay += dx * .012; V.ax = Math.max(-1.4, Math.min(1.4, V.ax + dy * .012)); V.vy = dx * .012 / dt; V.vx = dy * .012 / dt;
      drag = { x: e.clientX, y: e.clientY, t: now };
    });
    const up = () => { if (drag && moved < 6 && kind !== 'knot' && kind !== 'torus') V.kick = 1; drag = null; };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', () => { drag = null; });

    const t0 = performance.now(); let last = t0;
    function frame(now) {
      raf = 0; if (!vis || document.hidden) return;
      const t = (now - t0) / 1000, dt = Math.min(.05, (now - last) / 1000); last = now;
      if (!drag) {                                       // инерция → снова медленное автовращение
        V.ay += V.vy * dt; V.ax = Math.max(-1.4, Math.min(1.4, V.ax + V.vx * dt));
        V.vy += (AUTO - V.vy) * Math.min(1, dt * 1.2); V.vx *= Math.pow(.2, dt); V.ax += (.45 - V.ax) * Math.min(1, dt * .3);
      }
      if (V.kick) { V.boom += (1.4 - V.boom) * Math.min(1, dt * 9); if (V.boom > 1.3) V.kick = 0; } else V.boom *= Math.pow(.08, dt);
      cx.clearRect(0, 0, W, H);
      if (W && H) (DRAW[kind] || knot)(t);
      raf = requestAnimationFrame(frame);
    }
    const go = () => { if (!raf && vis && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); } };
    new IntersectionObserver(es => { vis = es[0].isIntersecting; go(); }).observe(cv);
    document.addEventListener('visibilitychange', go);
    go();
  }
  window.MonvyAnim = { mount };
})();
