/* Shared by every page: theme, reduced motion and the moving background. */
window.Site = (() => {
'use strict';
const root = document.documentElement;
const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } } };
const css = n => getComputedStyle(root).getPropertyValue(n).trim();
const site = { moving: !matchMedia('(prefers-reduced-motion: reduce)').matches, css, onTheme: [], onMotion: [] };

/* Run step() whenever its element is on screen and animation is on. step() returns the wait in ms before the next one. */
site.player = (el, step) => {
  let timer = 0, seen = false, held = false, release = 0;
  const run = () => { clearTimeout(timer); if (seen && site.moving && !held) timer = setTimeout(() => { const wait = step(); if (wait != null) { clearTimeout(timer); timer = setTimeout(run, wait); } }, 0); };
  new IntersectionObserver(([e]) => { if (e.isIntersecting === seen) return; seen = e.isIntersecting; seen ? run() : clearTimeout(timer); }, { threshold: .25 }).observe(el);
  site.onMotion.push(run);
  return { hold(ms) { held = true; clearTimeout(timer); clearTimeout(release); if (ms) release = setTimeout(() => { held = false; run(); }, ms); }, resume() { clearTimeout(release); held = false; run(); } };
};

// Follows the visitor's own reduced-motion setting, even if it changes while the page is open.
root.classList.toggle('calm', !site.moving);
matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', e => { site.moving = !e.matches; root.classList.toggle('calm', e.matches); site.onMotion.forEach(f => f()); });

document.querySelector('.theme').addEventListener('click', () => {
  const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  root.dataset.theme = dark ? 'light' : 'dark'; store.set('theme', root.dataset.theme);
  site.onTheme.forEach(f => f());
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => site.onTheme.forEach(f => f()));

/* ---------- Background: gradient descent on a small loss surface ---------- */
(() => {
  const cv = document.getElementById('ambient'), ctx = cv.getContext('2d'), map = document.createElement('canvas');
  const HILLS = [[.12, .2, .2, 1], [.86, .16, .22, -1.1], [.5, .55, .26, .9], [.14, .82, .24, -1.2], [.9, .8, .2, .8], [.62, .98, .2, -.7], [.42, .08, .18, -.6]];
  let w = 0, h = 0, balls = [], frame = 0, last = 0;
  const loss = (x, y) => HILLS.reduce((s, [a, b, r, k]) => s + k * Math.exp(-((x - a) ** 2 + (y - b) ** 2) / (2 * r * r)), 0);
  const slope = (x, y) => { let gx = 0, gy = 0; for (const [a, b, r, k] of HILLS) { const e = k * Math.exp(-((x - a) ** 2 + (y - b) ** 2) / (2 * r * r)) / (r * r); gx -= (x - a) * e; gy -= (y - b) * e; } return [gx, gy]; };
  const spawn = () => { let x, y; do { x = Math.random(); y = Math.random(); } while (loss(x, y) < .15); return { x, y, vx: 0, vy: 0, trail: [], fade: 1 }; };

  function layout() {
    w = innerWidth; h = innerHeight; const d = Math.min(devicePixelRatio || 1, 1.5);
    cv.width = map.width = w * d; cv.height = map.height = h * d;
    const m = map.getContext('2d'); m.scale(d, d); m.strokeStyle = css('--ink'); m.globalAlpha = .075; m.lineWidth = 1;
    const G = 26, nx = Math.ceil(w / G) + 1, ny = Math.ceil(h / G) + 1, v = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) v.push(loss(i * G / w, j * G / h));
    m.beginPath();
    for (let L = -1.1; L < 1.05; L += .13) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {   // marching squares
      const a = v[j * nx + i], b = v[j * nx + i + 1], c = v[(j + 1) * nx + i + 1], e = v[(j + 1) * nx + i], p = [];
      if ((a < L) !== (b < L)) p.push([i + (L - a) / (b - a), j]);
      if ((b < L) !== (c < L)) p.push([i + 1, j + (L - b) / (c - b)]);
      if ((e < L) !== (c < L)) p.push([i + (L - e) / (c - e), j + 1]);
      if ((a < L) !== (e < L)) p.push([i, j + (L - a) / (e - a)]);
      for (let k = 0; k + 1 < p.length; k += 2) { m.moveTo(p[k][0] * G, p[k][1] * G); m.lineTo(p[k + 1][0] * G, p[k + 1][1] * G); }
    }
    m.stroke();
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height); ctx.drawImage(map, 0, 0);
    if (!balls.length) balls = w < 760 ? [spawn()] : [spawn(), spawn()];
    wake();
  }
  function draw(now) {
    frame = 0; if (!site.moving || document.hidden) return; wake();
    if (now - last < 32) return; last = now;                       // about 30 frames a second is plenty
    const d = cv.width / w; ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height); ctx.drawImage(map, 0, 0); ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.strokeStyle = ctx.fillStyle = css('--blue'); ctx.lineWidth = 2; ctx.lineCap = 'round';
    balls.forEach((b, n) => {
      const [gx, gy] = slope(b.x, b.y);
      b.vx = b.vx * .94 - gx * .000014; b.vy = b.vy * .94 - gy * .000014; b.x += b.vx; b.y += b.vy;
      b.trail.push([b.x * w, b.y * h]); if (b.trail.length > 90) b.trail.shift();
      const speed = Math.hypot(b.vx, b.vy);
      if (b.trail.length > 60 && speed < .00012) b.fade -= .02;
      if (b.fade <= 0 || b.x < -.05 || b.x > 1.05 || b.y < -.05 || b.y > 1.05) { balls[n] = spawn(); return; }
      const t = b.trail;
      for (let i = 1; i < t.length; i++) { ctx.globalAlpha = .42 * b.fade * (i / t.length) ** 2; ctx.beginPath(); ctx.moveTo(...t[i - 1]); ctx.lineTo(...t[i]); ctx.stroke(); }
      const [px, py] = t[t.length - 1];
      ctx.globalAlpha = .14 * b.fade; ctx.beginPath(); ctx.arc(px, py, 9, 0, 7); ctx.fill();
      ctx.globalAlpha = .6 * b.fade; ctx.beginPath(); ctx.arc(px, py, 3, 0, 7); ctx.fill();
    });
    ctx.globalAlpha = 1;
  }
  const wake = () => { if (!frame && site.moving) frame = requestAnimationFrame(draw); };
  let size = ''; const fit = () => { const n = innerWidth + 'x' + Math.round(innerHeight / 120); if (n !== size) { size = n; layout(); } };
  addEventListener('resize', fit); document.addEventListener('visibilitychange', wake);
  site.onTheme.push(layout); site.onMotion.push(wake); fit();
})();
return site;
})();
