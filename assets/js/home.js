(() => {
'use strict';
const $ = s => document.querySelector(s);
const css = Site.css;

/* ---------- Headline: a small network learns the sentence while you watch ---------- */
(() => {
  const TEXT = 'I read papers and build them from scratch.', V = [...new Set(TEXT)].sort(), N = TEXT.length, K = V.length, H = 24;
  const box = $('#learn'), STEPS = 125, LENGTH = 3600;   // the whole lesson, in ms
  if (!Site.moving) return;                                       // the finished sentence is already in the page
  const plain = box.querySelector('.plain'); plain.className = 'plain vh';
  const slots = [], line = document.createElement('span'); line.setAttribute('aria-hidden', 'true');
  TEXT.split(' ').forEach((word, i) => {
    if (i) { slots.push(null); line.append(' '); }
    const w = document.createElement('span'); w.className = 'w';
    for (const ch of word) { const c = document.createElement('span'), size = document.createElement('i'), b = document.createElement('b'); c.className = 'c'; size.textContent = ch; c.append(size, b); w.append(c); slots.push({ c, b }); }
    line.append(w);
  });
  box.append(line);

  // One learned vector per position, a tanh, then a score for each letter. Trained with Adam.
  const W = Float32Array.from({ length: N * H + H * K + K }, (_, i) => (Math.random() - .5) * (i < N * H ? 1.6 : .5));
  const m = new Float32Array(W.length), v = new Float32Array(W.length), g = new Float32Array(W.length), oh = N * H, ob = oh + H * K;
  const target = [...TEXT].map(c => V.indexOf(c)); let t = 0;
  function train(lr) {
    t++; g.fill(0); const guess = [];
    for (let n = 0; n < N; n++) {
      const h = new Float32Array(H), z = new Float32Array(K), dh = new Float32Array(H); let sum = 0, r = Math.random(), pick = K - 1, found = false;
      for (let j = 0; j < H; j++) h[j] = Math.tanh(W[n * H + j]);
      for (let k = 0; k < K; k++) { let s = W[ob + k]; for (let j = 0; j < H; j++) s += W[oh + j * K + k] * h[j]; sum += z[k] = Math.exp(s); }
      for (let k = 0; k < K; k++) {
        const p = z[k] / sum, hit = k === target[n], e = (p - hit) / N;
        r -= p; if (!found && r <= 0) { pick = k; found = true; }
        g[ob + k] += e; for (let j = 0; j < H; j++) { g[oh + j * K + k] += e * h[j]; dh[j] += e * W[oh + j * K + k]; }
      }
      for (let j = 0; j < H; j++) g[n * H + j] += dh[j] * (1 - h[j] * h[j]);
      guess.push(V[pick]);
    }
    for (let i = 0; i < W.length; i++) { m[i] = .9 * m[i] + .1 * g[i]; v[i] = .999 * v[i] + .001 * g[i] * g[i]; W[i] -= lr * (m[i] / (1 - .9 ** t)) / (Math.sqrt(v[i] / (1 - .999 ** t)) + 1e-8); }
    return { guess };
  }
  const show = (n, ch) => { const s = slots[n]; if (!s) return; s.b.textContent = ch; s.c.classList.toggle('off', ch !== TEXT[n]); };
  const finish = () => { clearInterval(timer); [...TEXT].forEach((c, n) => show(n, c)); };
  const began = performance.now();
  const tick = () => {
    if (!Site.moving) return finish();
    const due = Math.min(STEPS, Math.ceil((performance.now() - began) / LENGTH * STEPS)); let guess = null;
    while (t < due) guess = train(.0048).guess;                   // keeps to the clock on slow phones too
    if (guess) guess.forEach((c, n) => show(n, c));
    if (t >= STEPS) finish();
  };
  const timer = setInterval(tick, 58); tick();
})();

/* ---------- Latent space: the decoder, in plain JavaScript ---------- */
const decode = (() => {
  if (!window.LATENT) return null;
  const { scale, bias, data } = window.LATENT;
  const raw = atob(data), bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  const ints = new Int16Array(bytes.buffer), N = 32 * 14 * 14;
  const part = (k, n) => Float32Array.from(ints.subarray(k * N, k * N + n), v => v * scale[k]);
  const A = part(0, N), B = part(1, N), C = part(2, N), K = part(3, 32 * 9);

  // Bilinear 14 -> 28 with aligned corners, as in the PyTorch model.
  const at = new Int32Array(28), mix = new Float32Array(28);
  for (let i = 0; i < 28; i++) { const p = i * 13 / 27; at[i] = Math.min(p | 0, 12); mix[i] = p - at[i]; }
  const W = 30, h = new Float32Array(196), up = new Float32Array(W * W), out = new Float32Array(784);

  return (x, y) => {
    out.fill(bias);
    for (let c = 0; c < 32; c++) {
      const o = c * 196; let on = false;
      for (let i = 0; i < 196; i++) { const v = A[o + i] * x + B[o + i] * y + C[o + i]; if (v > 0) { h[i] = v; on = true; } else h[i] = 0; }
      if (!on) continue;
      for (let r = 0; r < 28; r++) {
        const a = at[r] * 14, f = mix[r], w = (r + 1) * W + 1;
        for (let q = 0; q < 28; q++) {
          const j = a + at[q], g = mix[q];
          up[w + q] = (h[j] * (1 - g) + h[j + 1] * g) * (1 - f) + (h[j + 14] * (1 - g) + h[j + 15] * g) * f;
        }
      }
      const k = c * 9;
      for (let r = 0; r < 28; r++) for (let q = 0, w = r * W; q < 28; q++, w++)
        out[r * 28 + q] += up[w] * K[k] + up[w + 1] * K[k + 1] + up[w + 2] * K[k + 2]
          + up[w + W] * K[k + 3] + up[w + W + 1] * K[k + 4] + up[w + W + 2] * K[k + 5]
          + up[w + 2 * W] * K[k + 6] + up[w + 2 * W + 1] * K[k + 7] + up[w + 2 * W + 2] * K[k + 8];
    }
    for (let i = 0; i < 784; i++) out[i] = Math.tanh(out[i]);
    return out;
  };
})();
window.decodeDigit = decode;

/* ---------- Latent space: the picture ---------- */
(() => {
  const cv = $('#latent');
  if (!cv || !decode) return;
  const ctx = cv.getContext('2d'), sheet = document.createElement('canvas'), sctx = sheet.getContext('2d');
  const tile = document.createElement('canvas'); tile.width = tile.height = 28;
  const tctx = tile.getContext('2d'), px = tctx.createImageData(28, 28);
  const X0 = -3, X1 = 2, Y0 = -2.3, Y1 = 1.5;             // the part of the space worth seeing
  const FINE = 84, big = document.createElement('canvas'); big.width = big.height = FINE;
  const bctx = big.getContext('2d'), bpx = bctx.createImageData(FINE, FINE), wide = new Float32Array(28 * FINE);
  // Catmull-Rom weights for enlarging 28 pixels to 84.
  const taps = Array.from({ length: FINE }, (_, i) => { const p = (i + .5) / 3 - .5, k = Math.floor(p), f = p - k; return { at: [-1, 0, 1, 2].map(d => Math.max(0, Math.min(27, k + d))), w: [((2 - f) * f - 1) * f / 2, (f * f * (3 * f - 5) + 2) / 2, ((4 - 3 * f) * f + 1) * f / 2, (f - 1) * f * f / 2] }; });
  const small = $('#aeout').getContext('2d'), zx = $('#zx'), zy = $('#zy');
  let w = 0, h = 0, dpr = 1, cols, rows, cell, ink, queue = [], pos = { x: .55, y: .5 }, goal = { ...pos };
  let auto = Site.moving, visible = true, frame = 0, t0 = 0, idle = 0;

  const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  // The network's raw 28 x 28 drawing goes to the small tile. The large one is the same drawing, enlarged with its edges sharpened.
  const paint = (x, y) => {
    const o = decode(x, y);
    for (let i = 0; i < 784; i++) { const v = o[i] = (o[i] + 1) / 2, j = i * 4; px.data[j] = ink[0]; px.data[j + 1] = ink[1]; px.data[j + 2] = ink[2]; px.data[j + 3] = Math.max(0, v * 255); }
    tctx.putImageData(px, 0, 0);
    for (let r = 0; r < 28; r++) for (let c = 0; c < FINE; c++) { const { at, w } = taps[c], q = r * 28; wide[r * FINE + c] = o[q + at[0]] * w[0] + o[q + at[1]] * w[1] + o[q + at[2]] * w[2] + o[q + at[3]] * w[3]; }
    for (let r = 0; r < FINE; r++) { const { at, w } = taps[r]; for (let c = 0; c < FINE; c++) {
      const v = wide[at[0] * FINE + c] * w[0] + wide[at[1] * FINE + c] * w[1] + wide[at[2] * FINE + c] * w[2] + wide[at[3] * FINE + c] * w[3], j = (r * FINE + c) * 4, e = Math.max(0, Math.min(1, (v - .06) / .82));
      bpx.data[j] = ink[0]; bpx.data[j + 1] = ink[1]; bpx.data[j + 2] = ink[2]; bpx.data[j + 3] = 255 * (.45 * e + .55 * e * e * (3 - 2 * e));
    } }
    bctx.putImageData(bpx, 0, 0);
  };
  const zAt = (u, v) => [X0 + (X1 - X0) * u, Y1 - (Y1 - Y0) * v];

  function layout() {
    const b = cv.getBoundingClientRect(); if (!b.width) return;
    w = b.width; h = b.height; dpr = Math.min(devicePixelRatio || 1, 2);
    cv.width = sheet.width = w * dpr; cv.height = sheet.height = h * dpr;
    ink = rgb(css('--ink'));
    cell = w < 700 ? 38 : 54; cols = Math.round(w / cell); rows = Math.round(h / cell);
    queue = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) queue.push([c, r]);
    const cx = pos.x * cols, cy = pos.y * rows;            // resolve outwards from the magnifier
    queue.sort((a, b) => Math.hypot(b[0] - cx, b[1] - cy) - Math.hypot(a[0] - cx, a[1] - cy));
    wake();
  }
  function fill(budget) {
    const end = performance.now() + budget, cw = w / cols, ch = h / rows, s = Math.min(cw, ch) * .86;
    sctx.globalAlpha = .84;                                 // soft, so the magnifier stands out
    while (queue.length && performance.now() < end) {
      const [c, r] = queue.pop();
      paint(...zAt((c + .5) / cols, (r + .5) / rows));
      sctx.drawImage(big, ((c + .5) * cw - s / 2) * dpr, ((r + .5) * ch - s / 2) * dpr, s * dpr, s * dpr);
    }
  }
  function draw(now) {
    frame = 0;
    if (queue.length) fill(Site.moving ? 7 : 1e4);
    if (auto) {
      t0 = t0 || now; const t = (now - t0) / 1000;
      goal.x = .52 + .34 * Math.sin(t * .23 + .2); goal.y = .5 + .33 * Math.sin(t * .37);
    }
    const k = !Site.moving ? 1 : auto ? .05 : .22;
    pos.x += (goal.x - pos.x) * k; pos.y += (goal.y - pos.y) * k;
    const size = Math.min(w < 700 ? 118 : 172, h * .5), mx = pos.x * w, my = pos.y * h;
    const lx = Math.max(0, Math.min(w - size, mx - size / 2)), ly = Math.max(0, Math.min(h - size, my - size / 2));
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height); ctx.drawImage(sheet, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const [a, b] = zAt(pos.x, pos.y); paint(a, b);
    ctx.fillStyle = css('--page'); ctx.fillRect(lx, ly, size, size);
    ctx.globalAlpha = .95; ctx.drawImage(big, lx + 8, ly + 8, size - 16, size - 16); ctx.globalAlpha = 1;
    ctx.strokeStyle = css('--blue'); ctx.lineWidth = 3; ctx.strokeRect(lx + 1.5, ly + 1.5, size - 3, size - 3);
    small.clearRect(0, 0, 28, 28); small.drawImage(tile, 0, 0);
    zx.textContent = a.toFixed(2); zy.textContent = b.toFixed(2);
    const moving = Math.abs(goal.x - pos.x) + Math.abs(goal.y - pos.y) > .0005;
    if (visible && (queue.length || auto || moving)) wake();
  }
  function wake() { if (!frame) frame = requestAnimationFrame(draw); }
  function take(x, y) {
    auto = false; goal.x = Math.max(0, Math.min(1, x)); goal.y = Math.max(0, Math.min(1, y)); wake();
    clearTimeout(idle);
    if (Site.moving) idle = setTimeout(() => { t0 = 0; auto = true; wake(); }, 6000);
  }
  const point = e => { const b = cv.getBoundingClientRect(); take((e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height); };
  cv.addEventListener('pointermove', point);
  cv.addEventListener('pointerdown', point);
  cv.addEventListener('keydown', e => {
    const d = { ArrowLeft: [-.02, 0], ArrowRight: [.02, 0], ArrowUp: [0, -.03], ArrowDown: [0, .03] }[e.key];
    if (d) { e.preventDefault(); take(goal.x + d[0], goal.y + d[1]); }
  });
  let lastW = 0;
  new ResizeObserver(() => { const n = cv.clientWidth + 'x' + cv.clientHeight; if (n !== lastW) { lastW = n; layout(); } }).observe(cv);
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) wake(); }).observe(cv);
  Site.onTheme.push(layout);
  Site.onMotion.push(() => { t0 = 0; auto = Site.moving; if (!auto) goal = { ...pos }; wake(); });
})();

/* ---------- GPT-2: word by word ---------- */
(() => {
  const S = window.STORIES, root = $('#writer'), story = $('#story'), list = $('#topk');
  if (!S) return;
  const rows = Array.from({ length: 5 }, () => { const li = document.createElement('li'), b = document.createElement('b'), i = document.createElement('i'), s = document.createElement('span'); li.append(b, i, s); list.append(li); return { li, b, i, s }; });
  const text = document.createElement('span'), caret = document.createElement('span'); text.className = 'new'; caret.className = 'caret';
  let s = 0, n = 0, chosen = false;
  const guesses = () => { const [top, k] = S[s].s[n]; rows.forEach((r, j) => { r.b.textContent = top[j][0].trim(); r.s.textContent = Math.max(1, Math.round(top[j][1])) + '%'; r.i.style.setProperty('--p', Math.max(.012, top[j][1] / 100)); r.li.classList.toggle('pick', chosen && j === k); }); };
  const start = k => { s = k; n = 0; chosen = false; text.textContent = ''; story.replaceChildren(S[s].p, text, caret); guesses(); };
  const whole = () => { start(0); for (const [top, k] of S[0].s) text.textContent += top[k][0]; n = S[0].s.length - 1; chosen = true; guesses(); };
  // Two beats a word, about 270 ms in all: show the guesses, then take one.
  Site.player(root, () => {
    if (n >= S[s].s.length) { start((s + 1) % S.length); return 500; }
    if (!chosen) { chosen = true; const [top, k] = S[s].s[n]; guesses(); text.textContent += top[k][0]; return 150; }
    chosen = false; n++;
    if (n >= S[s].s.length) return 2200;
    guesses(); return 105;
  });
  Site.moving ? start(0) : whole();
  Site.onMotion.push(() => { if (!Site.moving) whole(); });
})();

/* ---------- GPT-2: parameters, computed from its config ---------- */
(() => {
  const d = 768, L = 12, V = 50257, T = 1024;
  const rows = [
    ['Vocabulary', 'what each word piece means', '50,257 tokens × 768, shared with the output layer', V * d, '--voc'],
    ['Attention', 'which earlier words matter', '12 blocks × 12 heads', L * ((d * 3 * d + 3 * d) + (d * d + d)), '--att'],
    ['Thinking', 'what to make of them', 'MLP in each of the 12 blocks, 768 to 3,072 and back', L * ((4 * d * d + 4 * d) + (4 * d * d + d)), '--mlp'],
    ['Word order', 'who came first', '1,024 learned positions and 25 layer norms', T * d + (2 * L + 1) * 2 * d, '--pos'],
  ];
  const total = rows.reduce((s, r) => s + r[3], 0);
  $('#paramtable').innerHTML = '<table>' + rows.map(r => `<tr><td><i style="--c:var(${r[4]});--s:${(r[3] / total).toFixed(3)}"></i>${r[0]}</td><td>${r[3].toLocaleString('en')}</td><td>${r[2]}</td></tr>`).join('') + `<tr><td>Total</td><td>${total.toLocaleString('en')}</td><td></td></tr></table>` +
    '<p>The writing above was recorded from the repository’s GPT-2 code with the released 124M weights. The model first read three short sample sentences about itself, so it knew what to write about. The words and percentages are its own, and I kept the runs that read best.</p>';
})();

/* ---------- Diffusion: loops until you take the slider ---------- */
(() => {
  const faces = document.querySelectorAll('.face'), denoise = $('#denoise');
  const showFrame = i => faces.forEach(f => {
    // Each sheet is 6 x 4 frames; the extra 7% hides the rounded border in the source GIFs.
    const col = i % 6, row = i / 6 | 0, sx = 6.42, sy = 4.28, off = .035;
    f.style.backgroundPosition = `${(col * 1.07 + off) / (sx - 1) * 100}% ${(row * 1.07 + off) / (sy - 1) * 100}%`;
  });
  let i = 23; showFrame(i);
  const player = Site.player($('#facesfig'), () => {
    i = i >= 23 ? 0 : i + 1; showFrame(i); denoise.value = i;
    return i >= 23 ? 3200 : i === 0 ? 500 : 110;
  });
  denoise.addEventListener('input', () => { i = +denoise.value; showFrame(i); player.hold(5000); });
})();

/* ---------- CharGPT: what saved copies of the model wrote during training, from assets/js/model.js in its repository ---------- */
(() => {
  const SAMPLES = [
    { e: 0, loss: "Untrained", s: "ZVVX!(neyVq)r?nVbc\"LO.O!pfOhuqnKR3pKc\"VCQ.;Q.UG(oi;GAQcV.aoPTPOnOefm-aLq1,ff!'X\"V&qpa~,t;,hY5mwaNObow!)reYpRDLlLf2fmmk2bNwXKbgt,8lk3ri.&qPl2vZrSUDZaKOsPNpUQSkEC!c\"dhtZL;?" },
    { e: 100, loss: "Test loss 2.43", s: "an off iyongron bul hour f hathagepaclure. t he an isongerofry hamam an wime h he whan, thif mpang owh re pandllyofomat le whethelld ing hat nd dinan s gpondkuthe dtt" },
    { e: 400, loss: "Test loss 1.99", s: "se havery hiren but hour fom to gopace the to soor ist the fror he moan with have whan the furwal bow treaped lof ight the whe achad in shaven thingers gron knet wothing" },
    { e: 2000, loss: "Test loss 1.36", s: "said he, \"thronged the man against acture. What was to see you have can the outher of the had way to street in the man which were serious liver time that once the duties" },
    { e: 6064, loss: "Test loss 1.21", s: "said he, \"but not me over the extraordinary of the Grace.\" \"This is a boot-house. I am to have a trouble to the floor of the gentleman.\" \"Yes, then, is it not a cast" },
  ];
  const epoch = $('#epoch'), el = $('#sample'); let i = 4, n = 1e4;
  const label = () => { const { e, loss } = SAMPLES[i]; $('#epochlabel').textContent = 'Step ' + e.toLocaleString('en'); $('#losslabel').textContent = loss; epoch.value = i; epoch.setAttribute('aria-valuetext', `Step ${e}, ${loss}`); };
  const player = Site.player(el, () => {
    const { s } = SAMPLES[i];
    if (n >= s.length) { i = (i + 1) % SAMPLES.length; n = 0; label(); el.textContent = ''; el.classList.add('typing'); return 250; }
    n += 1; el.textContent = s.slice(0, n);
    if (n >= s.length) { el.classList.remove('typing'); return i === SAMPLES.length - 1 ? 4500 : 1900; }
    return 24;
  });
  epoch.addEventListener('input', () => { i = +epoch.value; n = 1e4; label(); el.textContent = SAMPLES[i].s; el.classList.remove('typing'); player.hold(7000); });
})();

/* ---------- English to Hindi: six designs, one sentence ---------- */
(() => {
  const SRC = ['I', 'like', 'this', 'book'], TGT = ['मुझे', 'यह', 'किताब', 'पसंद', 'है'];
  const ALIGN = [[.9, .1, 0, 0], [0, 0, .9, .1], [0, 0, .15, .85], [.05, .9, 0, .05], [.05, .8, 0, .15]];       // which English word each Hindi word needs
  const GENS = [
    { n: 'RNN', y: 1986, p: 'Networks saw one word at a time, with no memory of the sentence.', i: 'Pass a memory along from word to word. But it fades: by the last word, the first is nearly gone.', keep: [.12, .3, .6, 1] },
    { n: 'LSTM', y: 1997, p: 'The RNN’s memory fades, so long sentences fall apart.', i: 'Add a separate memory lane, with three gates that decide what to forget, store and use.', keep: [.65, .75, .88, 1] },
    { n: 'GRU', y: 2014, p: 'The LSTM works, but it is heavy and slow to train.', i: 'Fold the memory lane back in and use two gates instead of three. Similar results with fewer numbers to learn.', keep: [.62, .74, .87, 1] },
    { n: 'Bahdanau attention', y: 2014, p: 'Everything still has to squeeze through one summary of the sentence.', i: 'Before writing each word, look back at all the English words and focus on the ones that matter. A small network scores them.', keep: [1, 1, 1, 1], look: 1 },
    { n: 'Luong attention', y: 2015, p: 'Scoring every word with an extra network costs time.', i: 'Compare the two memories directly with a simple multiplication. Same idea, less work.', keep: [1, 1, 1, 1], look: 1 },
    { n: 'Transformer', y: 2017, p: 'Reading one word after another is slow, and far-apart words struggle to connect.', i: 'Drop the chain. Every word looks at every other word at once, and attention does all the work.', keep: [1, 1, 1, 1], look: 1, all: 1 },
  ];
  // The inside of each design, as the textbooks draw it.
  const T = (x, y, t, a = 'middle') => `<text x="${x}" y="${y}" text-anchor="${a}">${t}</text>`, R = (x, y, w, t) => `<rect x="${x}" y="${y}" width="${w}" height="22" rx="4"/>` + T(x + w / 2, y + 16, t), O = (x, y, t) => `<circle cx="${x}" cy="${y}" r="8"/>` + T(x, y + 5, t), L = d => `<path d="${d}"/>`, A = d => `<path class="tip" d="${d}"/>`;
  const sub = t => `<tspan class="sub" dy="4">${t}</tspan><tspan dy="-4">&#8203;</tspan>`;
  const CELLS = [
    `<rect x="105" y="48" width="90" height="52" rx="10"/>` + R(124, 63, 52, 'tanh') + A('M150 132V102') + A('M150 48V24') + A('M195 74H226V14H74V74H103') + T(162, 141, 'x' + sub('t'), 'start') + T(162, 34, 'h' + sub('t'), 'start') + T(66, 50, 'h' + sub('t−1'), 'end'),
    `<rect x="36" y="16" width="228" height="116" rx="14"/>` + A('M8 34H292') + O(70, 34, '×') + O(155, 34, '+') + R(58, 84, 24, 'σ') + R(98, 84, 24, 'σ') + R(134, 84, 42, 'tanh') + R(190, 84, 24, 'σ') + L('M8 118H202M70 118V106M110 118V106M155 118V106M202 118V106') + A('M70 84V44') + L('M155 84V70M110 84V62H147') + O(155, 62, '×') + A('M155 54V44') + O(232, 95, '×') + A('M232 34V85') + A('M214 95H222') + A('M232 103V118H292') + T(4, 26, 'C', 'start') + T(4, 110, 'h', 'start') + T(26, 148, 'x' + sub('t'), 'start') + L('M20 150V118'),
    `<rect x="36" y="16" width="228" height="112" rx="14"/>` + A('M8 36H292') + O(172, 36, '×') + O(232, 36, '+') + R(72, 84, 24, 'σ') + R(136, 84, 24, 'σ') + R(200, 84, 46, 'tanh') + L('M8 118H223M84 118V106M148 118V106M223 118V106') + O(110, 60, '×') + L('M84 84V60H101M110 36V51M119 60H128V112H214V106') + L('M148 84V64H172') + A('M172 64V47') + T(184, 60, '1−', 'start') + L('M223 84V72H232') + A('M232 72V47') + T(4, 28, 'h', 'start') + T(20, 146, 'x' + sub('t'), 'start') + L('M14 148V118'),
    R(8, 22, 60, 'W s') + R(8, 72, 60, 'U h') + L('M68 33H88V52M68 83H88V62') + O(88, 57, '+') + A('M97 57H112') + R(114, 46, 46, 'tanh') + A('M160 57H176') + R(178, 46, 26, 'v') + A('M204 57H220') + R(222, 46, 70, 'softmax') + T(150, 128, 'score = vᵀ tanh(W s + U h)'),
    R(40, 22, 50, 's') + R(40, 72, 50, 'h') + L('M90 33H122V48M90 83H122V66') + O(122, 57, '·') + A('M131 57H164') + R(166, 46, 84, 'softmax') + T(150, 128, 'score = sᵀ h'),
    R(8, 14, 26, 'Q') + R(8, 46, 26, 'K') + R(8, 82, 26, 'V') + L('M34 25H46V36M34 57H46V48') + O(46, 41, '·') + A('M55 41H68') + R(70, 30, 58, '÷ √d') + A('M128 41H142') + R(144, 30, 72, 'softmax') + L('M216 41H242V58M34 93H242V76') + O(242, 67, '·') + A('M251 67H290') + T(150, 136, 'softmax(QKᵀ / √d) V'),
  ];
  const REPO = 'https://github.com/raj-neelam/Language-Translation-with-Transformers/', BOOKS = ['1_RNN', '2_LSTM', '3_GRU', '4_Bahdanau_Attention', '5_Luong_attention', 'Transformers'];
  const tabs = $('#gens'), svg = $('#gen-svg'), sx = i => 85 + i * 130, tx = i => 60 + i * 110, SY = 235, TY = 70;
  let g = 0, beat = -1;
  GENS.forEach((G, i) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'gen'; b.setAttribute('role', 'tab'); b.innerHTML = `<b>${G.n}</b>${G.y}`;
    b.addEventListener('click', () => { build(i); beat = Site.moving ? -1 : 99; light(); player.hold(1); });
    b.addEventListener('keydown', e => { const k = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!k) return; const n = (i + k + 6) % 6; tabs.children[n].click(); tabs.children[n].focus(); });
    tabs.append(b);
  });
  function build(i) {
    g = i; const G = GENS[i]; let o = '';
    [...tabs.children].forEach((b, k) => { b.setAttribute('aria-selected', String(k === i)); b.tabIndex = k === i ? 0 : -1; b.classList.toggle('past', k < i); });
    $('#gen-name').textContent = G.n; $('#gen-problem').textContent = G.p; $('#gen-idea').textContent = G.i;
    $('#gen-code').href = REPO + 'tree/main/Architectures/' + BOOKS[i]; $('#gen-code span').textContent = G.n + ' notebooks';
    if (G.look) TGT.forEach((_, t) => SRC.forEach((_, s) => { const a = ALIGN[t][s]; if (a) o += `<line class="beam" data-t="${t}" x1="${tx(t)}" y1="${TY + 40}" x2="${sx(s)}" y2="${SY}" stroke-width="${1 + a * 6}" style="--a:${.25 + a * .6}" opacity="0"/>`; }));
    if (G.all) {
      for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) o += `<path class="self" d="M${sx(a)} ${SY + 40}Q${(sx(a) + sx(b)) / 2} ${SY + 40 + 22 * (b - a)} ${sx(b)} ${SY + 40}"/>`;
      for (let a = 0; a < 5; a++) for (let b = a + 1; b < 5; b++) o += `<path class="self" d="M${tx(a)} ${TY}Q${(tx(a) + tx(b)) / 2} ${TY - 15 * (b - a)} ${tx(b)} ${TY}"/>`;
    } else {
      for (let a = 0; a < 3; a++) o += `<path class="wire tip" d="M${sx(a) + 30} ${SY + 20}H${sx(a + 1) - 33}"/>`;
      for (let a = 0; a < 4; a++) o += `<path class="wire tip" d="M${tx(a) + 30} ${TY + 20}H${tx(a + 1) - 33}"/>`;
      const bus = `M${sx(3) + 30} ${SY + 20}H532Q546 ${SY + 20} 546 ${SY + 6}V182Q546 168 532 168H22Q8 168 8 154V${TY + 34}Q8 ${TY + 20} 18 ${TY + 20}H${tx(0) - 33}`;
      o += `<path class="wire tip${G.look ? ' faint' : ''}" d="${bus}"/>` + (G.look ? '' : `<path class="pulse-line" d="${bus}" pathLength="100"/>`);
    }
    SRC.forEach((w, s) => { o += `<rect class="cell src" x="${sx(s) - 30}" y="${SY}" width="60" height="40" rx="8"/><rect class="mem" data-s="${s}" x="${sx(s) - 26}" y="${SY + 4}" width="52" height="32" rx="5" opacity="0"/><text class="word" x="${sx(s)}" y="${G.all ? 325 : 303}" text-anchor="middle">${w}</text>`; });
    TGT.forEach((w, t) => { o += `<rect class="cell tgt" x="${tx(t) - 30}" y="${TY}" width="60" height="40" rx="8"/><rect class="out" data-o="${t}" x="${tx(t) - 26}" y="${TY + 4}" width="52" height="32" rx="5" opacity="0"/><text class="word hi" data-w="${t}" x="${tx(t)}" y="${G.all ? 18 : 50}" text-anchor="middle" opacity="0">${w}</text>`; });
    svg.innerHTML = '<defs><marker id="tip" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0 8 4 0 8z"/></marker></defs>' + o;
    svg.classList.toggle('sending', false); $('#cellfig').innerHTML = CELLS[i];
  }
  // Beats: read the English (all at once for the transformer), then write one Hindi word per beat.
  const readFor = () => GENS[g].all ? 1 : 4;
  function light() {
    const G = GENS[g], R = readFor(), out = beat - R; svg.classList.toggle('sending', beat === R - 1);
    svg.querySelectorAll('.mem').forEach((m, s) => { const on = G.all ? beat >= 0 : beat >= s; m.setAttribute('opacity', on ? (beat >= 3 || G.all ? G.keep[s] : 1 - (1 - G.keep[s]) * Math.max(0, beat - s) / 3) : 0); });
    svg.querySelectorAll('.src').forEach((c, s) => c.classList.toggle('on', G.all ? beat >= 0 : beat >= s));
    svg.querySelectorAll('.tgt').forEach((c, t) => c.classList.toggle('on', out >= t));
    svg.querySelectorAll('.out').forEach((c, t) => c.setAttribute('opacity', out >= t ? .9 : 0));
    svg.querySelectorAll('.hi').forEach((c, t) => c.setAttribute('opacity', out >= t ? 1 : 0));
    svg.querySelectorAll('.beam').forEach(b => { const t = +b.dataset.t, a = +b.style.getPropertyValue('--a'); b.setAttribute('opacity', t === out ? a : out > t && out >= 5 ? a * .55 : 0); });
  }
  const player = Site.player($('#stage'), () => {
    const end = readFor() + 5;
    if (beat >= end) { build((g + 1) % GENS.length); beat = -1; light(); return 200; }
    beat++; light(); return beat >= end ? 450 : beat === end - 1 ? 350 : beat < readFor() ? 330 : 430;
  });
  build(5); beat = 99; light();
  if (Site.moving) { build(0); beat = -1; light(); }
  Site.onMotion.push(() => { if (!Site.moving) { beat = 99; light(); } });
})();

/* ---------- About: a full lecture hall, with hands going up ---------- */
(() => {
  const cv = $('#crowd'), out = $('#crowdcount'), ctx = cv.getContext('2d'), ALL = 600, seats = [];
  for (let r = 0; r < 6; r++) for (let k = 0, n = 17 - r * 2; k < n; k++) seats.push({ r, x: (k + .5 + (r % 2) * .5 - .25) / n, wob: Math.random() * 7, in: Math.random() * .5 + r * .1, hand: 0 });
  let clock = Site.moving ? 0 : 9, next = 2.4;
  function draw() {
    const w = cv.clientWidth, h = cv.clientHeight, d = Math.min(devicePixelRatio || 1, 2); if (!w) return;
    if (cv.width !== Math.round(w * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); }
    ctx.setTransform(d, 0, 0, d, 0, 0); ctx.clearRect(0, 0, w, h);
    const blue = css('--blue'), page = css('--page'), soft = css('--soft'), line = css('--line'), cx = w / 2, sw = Math.min(w * .5, h * .95), sh = h * .34;
    ctx.fillStyle = blue; ctx.globalAlpha = .09; ctx.beginPath(); ctx.moveTo(cx - sw / 2, h * .06 + sh); ctx.lineTo(cx + sw / 2, h * .06 + sh); ctx.lineTo(w * 1.02, h); ctx.lineTo(-w * .02, h); ctx.fill(); ctx.globalAlpha = 1;   // light from the screen
    ctx.fillStyle = page; ctx.strokeStyle = line; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.roundRect(cx - sw / 2, h * .06, sw, sh, 5); ctx.fill(); ctx.stroke();
    const N = [[.18, [.3, .7]], [.36, [.2, .5, .8]], [.54, [.3, .7]]], at = (x, y) => [cx - sw / 2 + sw * x, h * .06 + sh * y];                       // the slide: a small network and two lines of text
    ctx.strokeStyle = blue; ctx.globalAlpha = .4; ctx.lineWidth = 1; ctx.beginPath(); for (const i of [0, 1]) for (const a of N[i][1]) for (const b of N[i + 1][1]) { ctx.moveTo(...at(N[i][0], a)); ctx.lineTo(...at(N[i + 1][0], b)); } ctx.stroke(); ctx.globalAlpha = 1;
    ctx.fillStyle = blue; for (const [x, ys] of N) for (const y of ys) { ctx.beginPath(); ctx.arc(...at(x, y), h * .017, 0, 7); ctx.fill(); }
    ctx.strokeStyle = line; ctx.lineWidth = h * .022; ctx.lineCap = 'round'; ctx.beginPath(); for (const [y, x] of [[.34, .9], [.52, .84], [.7, .88]]) { ctx.moveTo(...at(.66, y)); ctx.lineTo(...at(x, y)); } ctx.stroke();
    const person = (x, y, s, up) => {
      const body = () => { ctx.beginPath(); ctx.ellipse(x, y + s * 2.75, s * 1.6, s * 1.5, 0, Math.PI, 0); ctx.lineTo(x + s * 1.6, y + s * 6); ctx.lineTo(x - s * 1.6, y + s * 6); ctx.closePath(); }, head = () => { ctx.beginPath(); ctx.arc(x, y, s, 0, 7); };
      ctx.strokeStyle = css('--panel'); ctx.lineWidth = Math.max(1.6, s * .5); body(); ctx.stroke(); ctx.fill(); head(); ctx.stroke(); ctx.fill();
      if (up > 0) { ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = s * .75; ctx.beginPath(); ctx.moveTo(x + s * 1.35, y + s * 2.4); ctx.lineTo(x + s * 1.7, y + s * (2.4 - 4.4 * up)); ctx.stroke(); }
    };
    ctx.fillStyle = css('--orange'); person(cx + sw * .62, h * .22 + Math.sin(clock * 2) * .6, h * .036, .55 + .3 * Math.sin(clock * 1.6));                 // the teacher
    for (const s of seats) {
      const t = Math.min(1, Math.max(0, (clock - s.in) / .45)), e = 1 - (1 - t) ** 3; if (!e) continue; const z = s.r / 5, size = h * (.024 + .03 * z);
      ctx.globalAlpha = e; ctx.fillStyle = `color-mix(in srgb, ${blue} ${Math.round(38 + 62 * z)}%, ${css('--panel')})`;
      const up = s.hand ? Math.sin(Math.min(1, (clock - s.hand) / 2.4) * Math.PI) : 0; if (s.hand && clock - s.hand > 2.4) s.hand = 0;
      person(w * .5 + (s.x - .5) * w * (.86 + .24 * z), h * (.5 + .4 * z ** 1.1) + (1 - e) * 16 + Math.sin(clock * 1.3 + s.wob) * .5, size, Math.min(1, up * 1.6));
    }
    ctx.globalAlpha = 1; out.textContent = Math.round(ALL * Math.min(1, clock / 1.6));
  }
  Site.player(cv, () => { clock += .04; if (clock > next) { next = clock + .5; const s = seats[Math.random() * seats.length | 0]; if (!s.hand) s.hand = clock; } draw(); return 40; });
  Site.onTheme.push(draw); Site.onMotion.push(() => { clock = Math.max(clock, 9); draw(); }); new ResizeObserver(draw).observe(cv);
  out.textContent = ALL;
})();

/* ---------- Learning: one small drawing per guide ---------- */
(() => {
  const CAT = (() => {      // points on a cat's face
    const p = [], arc = (x, y, a, b, f, t, n) => { for (let i = 0; i < n; i++) { const q = f + (t - f) * i / (n - 1); p.push([x + a * Math.cos(q), y + b * Math.sin(q)]); } }, line = (a, b, n) => { for (let i = 0; i < n; i++) p.push([a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n]); };
    arc(0, .12, .78, .66, -.95, Math.PI + .95, 120); arc(0, .12, .78, .66, -Math.PI / 2 - .42, -Math.PI / 2 + .42, 22);
    for (const s of [-1, 1]) { line([s * .45, -.42], [s * .66, -.98], 24); line([s * .66, -.98], [s * .3, -.52], 24); arc(s * .3, .02, .1, .13, 0, 6.28, 22); arc(s * .13, .42, .13, .1, s > 0 ? 0 : 0, Math.PI, 14); for (const y of [.26, .36, .46]) line([s * .34, .33 + (y - .36) * .5], [s * 1.02, y], 15); }
    line([-.07, .27], [.07, .27], 7); line([-.07, .27], [0, .35], 6); line([.07, .27], [0, .35], 6); return p; })();
  const rnd = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(6.2832 * Math.random()), clamp = v => Math.max(0, Math.min(1, v)), ease = v => { v = clamp(v); return v * v * (3 - 2 * v); };
  const start = CAT.map(() => [rnd() * 1.1, rnd() * .62]), grain = Float32Array.from({ length: 784 }, rnd), tile = document.createElement('canvas'); tile.width = tile.height = 28; const tx = tile.getContext('2d'), px = tx.createImageData(28, 28);
  const DIGITS = [[-1.9, 1.1], [1.1, -1.7], [.1, -.5], [-.6, -1.9], [-1.9, -.7]];
  const ART = {
    // one neuron grows into a network, then into attention, where every word looks at every other
    evolution(g, w, h, t, c) {
      const L = [[1], [2, 1], [3, 4, 2], [5, 5]], cx = [.1, .28, .53, .84], bw = [0, .07, .16, .13], T = t / 7.5, y0 = h * .47, R = h * .034;
      g.strokeStyle = c.line; g.lineWidth = 2; g.beginPath(); g.moveTo(w * .06, h * .9); g.lineTo(w * .94, h * .9); g.stroke();
      g.strokeStyle = c.blue; g.lineWidth = 3; g.beginPath(); g.moveTo(w * .06, h * .9); g.lineTo(w * (.06 + .88 * clamp(T * 1.25)), h * .9); g.stroke();
      L.forEach((layers, k) => { const a = ease((T * 1.25 - cx[k] + .06) * 7); if (!a) return; g.globalAlpha = a; g.fillStyle = c.blue; g.beginPath(); g.arc(w * cx[k], h * .9, 5, 0, 7); g.fill();
        const n = layers.map((m, i) => Array.from({ length: m }, (_, j) => [w * (cx[k] + (layers.length > 1 ? (i / (layers.length - 1) - .5) * bw[k] : 0)), y0 + (j - (m - 1) / 2) * h * .15 * a]));
        for (let i = 0; i + 1 < n.length; i++) n[i].forEach((p, u) => n[i + 1].forEach((q, v) => { const on = k === 3 && u === (t * 1.6 | 0) % 5; g.strokeStyle = on ? c.orange : c.blue; g.lineWidth = on ? 2.2 : 1.2; g.globalAlpha = a * (on ? 1 : .4); g.beginPath(); g.moveTo(...p); g.lineTo(...q); g.stroke(); }));
        g.globalAlpha = a; g.fillStyle = c.ink; n.flat().forEach(p => { g.beginPath(); g.arc(p[0], p[1], R, 0, 7); g.fill(); }); }); g.globalAlpha = 1; },
    // blocks land one by one, then a word travels up through them
    llm(g, w, h, t, c) {
      const N = 5, bw = Math.min(w * .42, h * 1.05), bh = h * .092, gap = h * .036, x = w / 2 - bw / 2, y = i => h * .82 - (i + 1) * (bh + gap);
      for (let i = 0; i < N; i++) { const a = ease((t - .3 - i * .45) / .5); if (!a) continue; g.globalAlpha = a; const yy = y(i) - (1 - a) * h * .3, glow = clamp(1 - Math.abs((t - 3.1) / .42 - i) * 1.1); g.fillStyle = c.page; g.strokeStyle = glow > 0 ? c.orange : c.blue; g.lineWidth = 2 + glow; g.beginPath(); g.roundRect(x, yy, bw, bh, 7); g.fill(); g.stroke();
        for (let k = 0; k < 9; k++) { g.fillStyle = glow > .2 ? c.orange : c.blue; g.globalAlpha = a * (.25 + .75 * Math.abs(Math.sin(k * 2.3 + i * 1.7))); const s = bh * .42; g.fillRect(x + bw * (k + .5) / 9 - s / 2, yy + bh / 2 - s / 2, s, s); } }
      g.globalAlpha = 1; g.font = `600 ${Math.round(h * .085)}px Archivo`; g.textAlign = 'center'; g.fillStyle = c.ink; g.fillText('The cat sat on the', w / 2, h * .93);
      const o = ease((t - 5.4) / .4); if (o) { g.globalAlpha = o; g.fillStyle = c.orange; g.fillText('mat', w / 2, h * .125 + (1 - o) * 8); g.globalAlpha = 1; } },
    // static clears into a digit drawn by the autoencoder on this page
    images(g, w, h, t, c) {
      const k = Math.floor(t / 3.75), u = t / 3.75 - k, m = u < .62 ? ease(u / .55) : 1 - ease((u - .88) / .12), o = decode && decode(...DIGITS[(k + (ART.n || 0)) % DIGITS.length]), ink = c.rgb, S = h * .8, x = w / 2 - S / 2;
      for (let i = 0; i < 784; i++) { const v = clamp((o ? (o[i] + 1) / 2 : 0) * m * 1.15 + (.42 + grain[(i * 7 + (m < 1 ? (t * 14 | 0) * 131 : 0)) % 784] * .3) * (1 - m)); px.data[i * 4] = ink[0]; px.data[i * 4 + 1] = ink[1]; px.data[i * 4 + 2] = ink[2]; px.data[i * 4 + 3] = v * 255; }
      tx.putImageData(px, 0, 0); g.fillStyle = c.page; g.strokeStyle = c.line; g.lineWidth = 2; g.beginPath(); g.roundRect(x - 8, h * .1 - 8, S + 16, S + 16, 12); g.fill(); g.stroke(); g.imageSmoothingEnabled = false; g.drawImage(tile, x, h * .1, S, S); },
    // scattered points find their places
    diffusion(g, w, h, t, c) {
      const a = t < 4.2 ? clamp((t - .5) / 3) : 1 - clamp((t - 6.7) / .8), r = h * .43, move = 1 - (1 - a) ** 2;
      CAT.forEach((p, i) => { const s = start[i], j = (1 - move) * .05, x = s[0] * (1 - move) + p[0] * move + Math.sin(t * 5 + i) * j, y = s[1] * (1 - move) + p[1] * move + Math.cos(t * 4 + i * 2) * j; g.fillStyle = i % 5 ? c.blue : c.orange; g.globalAlpha = .45 + .55 * move; g.beginPath(); g.arc(w / 2 + x * r * 1.05, h * .53 + y * r, h * .0125 + 1, 0, 7); g.fill(); }); g.globalAlpha = 1; },
  };
  const REST = { evolution: 7.4, llm: 7, images: 2.8, diffusion: 5 };
  document.querySelectorAll('[data-art]').forEach(cv => {
    const g = cv.getContext('2d'), kind = cv.dataset.art; let t = Site.moving ? 0 : REST[kind];
    const draw = () => { const w = cv.clientWidth, h = cv.clientHeight, d = Math.min(devicePixelRatio || 1, 2); if (!w) return; if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); }
      g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h); const n = parseInt(css('--ink').slice(1), 16); ART[kind](g, w, h, t, { ink: css('--ink'), page: css('--page'), line: css('--line'), blue: css('--blue'), orange: css('--orange'), rgb: [n >> 16, n >> 8 & 255, n & 255] }); };
    Site.player(cv, () => { t += .04; if (t > 7.5) { t = 0; if (kind === 'images') ART.n = (ART.n || 0) + 2; } draw(); return 40; });
    Site.onTheme.push(draw); Site.onMotion.push(() => { if (!Site.moving) t = REST[kind]; draw(); }); new ResizeObserver(draw).observe(cv); document.fonts.ready.then(draw);
  });
})();

/* ---------- Contact: a globe with a pin on Chandigarh ---------- */
(() => {
  const cv = $('#globe'), ctx = cv.getContext('2d'), P = window.LAND || [], RAD = Math.PI / 180, HOME = [30.73, 76.78];
  const CITIES = [[51.5, -.1], [40.7, -74], [37.8, -122.4], [35.7, 139.7], [-33.9, 151.2], [1.35, 103.8], [25.2, 55.3], [-1.3, 36.8], [-23.5, -46.6], [52.5, 13.4]];
  const vec = (la, lo) => [Math.cos(la * RAD) * Math.sin(lo * RAD), Math.sin(la * RAD), Math.cos(la * RAD) * Math.cos(lo * RAD)];
  const land = []; for (let i = 0; i < P.length; i += 2) land.push(vec(P[i], P[i + 1]));
  const home = vec(...HOME), arcs = CITIES.map(c => {                     // great circles, lifted off the surface
    const b = vec(...c), a = Math.acos(home[0] * b[0] + home[1] * b[1] + home[2] * b[2]), s = Math.sin(a), pts = [];
    for (let k = 0; k <= 40; k++) { const t = k / 40, u = Math.sin((1 - t) * a) / s, v = Math.sin(t * a) / s, lift = 1 + .32 * Math.min(1, a / 1.6) * Math.sin(Math.PI * t); pts.push(home.map((x, n) => (x * u + b[n] * v) * lift)); }
    return pts;
  });
  let w = 0, d = 1, turn = -HOME[1] * RAD, tilt = 20 * RAD, vel = 0, drag = null, seen = false, frame = 0, last = 0, clock = 0, col = [];
  function size() { d = Math.min(devicePixelRatio || 1, 2); w = cv.clientWidth; if (!w) return; cv.width = cv.height = w * d; col = ['--ink', '--blue', '--orange', '--panel', '--line'].map(css); draw(); }
  function draw() {
    const R = w * .4, c = w / 2, ct = Math.cos(turn), st = Math.sin(turn), cp = Math.cos(tilt), sp = Math.sin(tilt);
    const at = v => { const x = v[0] * ct + v[2] * st, z = v[2] * ct - v[0] * st; return [c + x * R, c - (v[1] * cp - z * sp) * R, v[1] * sp + z * cp]; };
    ctx.setTransform(d, 0, 0, d, 0, 0); ctx.clearRect(0, 0, w, w);
    const g = ctx.createRadialGradient(c - R * .35, c - R * .4, R * .1, c, c, R); g.addColorStop(0, col[3]); g.addColorStop(1, col[4]);
    ctx.globalAlpha = .75; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c, c, R, 0, 7); ctx.fill();
    ctx.fillStyle = col[0]; const r = w * .0042;
    for (const v of land) { const [x, y, z] = at(v); if (z < .02) continue; ctx.globalAlpha = .18 + .62 * z; ctx.beginPath(); ctx.arc(x, y, r * (.55 + .45 * z), 0, 7); ctx.fill(); }
    ctx.lineCap = 'round';
    arcs.forEach((A, n) => {
      const t = Site.moving ? (clock / 3.4 + n * .37) % 1.7 : 1, a = Math.max(0, t - .55) * 40, b = Math.min(1, t) * 40; ctx.strokeStyle = col[1]; ctx.lineWidth = w * .004;
      for (let k = 0; k < 40; k++) { const p = at(A[k]), q = at(A[k + 1]), hid = v => v[2] < 0 && Math.hypot(v[0] - c, v[1] - c) < R; if (hid(p) || hid(q)) continue; const lit = k >= a && k <= b; ctx.globalAlpha = lit ? .85 * (Site.moving ? (k - a) / Math.max(1, b - a) : .6) : .09; ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); ctx.stroke(); }
      const e = at(A[40]); if (e[2] > 0) { ctx.globalAlpha = .9; ctx.fillStyle = col[1]; ctx.beginPath(); ctx.arc(e[0], e[1], w * .007, 0, 7); ctx.fill(); }
    });
    const h = at(home), tag = $('#pin');
    tag.style.opacity = h[2] > .1 ? 1 : 0; tag.style.transform = `translate(${h[0]}px,${h[1] - w * .085}px) translate(-50%,-100%)`;
    if (h[2] > 0) {
      const p = Site.moving ? (clock * .55) % 1 : .5; ctx.fillStyle = col[2];
      ctx.globalAlpha = .4 * (1 - p); ctx.beginPath(); ctx.arc(h[0], h[1], w * (.012 + .05 * p), 0, 7); ctx.fill();
      ctx.globalAlpha = 1; const s = w * .021; ctx.beginPath(); ctx.arc(h[0], h[1] - s * 2.4, s, Math.PI * .85, Math.PI * .15); ctx.lineTo(h[0], h[1]); ctx.closePath(); ctx.fill();
      ctx.fillStyle = css('--page'); ctx.beginPath(); ctx.arc(h[0], h[1] - s * 2.4, s * .4, 0, 7); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  function loop(now) {
    frame = 0; if (!seen || document.hidden) return; frame = requestAnimationFrame(loop);
    if (now - last < 30) return; const dt = Math.min(.1, (now - last) / 1000); last = now; clock += dt;
    if (!drag) {                                                          // sways around India, and drifts back after a drag
      vel *= .94; turn += vel;
      if (Math.abs(vel) < .002) { let gap = -HOME[1] * RAD + .5 * Math.sin(clock * .22) - turn; gap -= Math.round(gap / (2 * Math.PI)) * 2 * Math.PI; turn += gap * .02; }
    }
    draw();
  }
  const wake = () => { if (!frame && seen && Site.moving) { last = performance.now(); frame = requestAnimationFrame(loop); } };
  cv.addEventListener('pointerdown', e => { drag = e.clientX; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointermove', e => { if (drag === null) return; vel = (e.clientX - drag) / (w * .4); turn += vel; drag = e.clientX; if (!Site.moving) draw(); });
  for (const k of ['pointerup', 'pointercancel']) cv.addEventListener(k, () => { drag = null; });
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) wake(); else { cancelAnimationFrame(frame); frame = 0; } }).observe(cv);
  document.addEventListener('visibilitychange', wake); new ResizeObserver(size).observe(cv);
  Site.onTheme.push(size); Site.onMotion.push(() => { if (!Site.moving) { cancelAnimationFrame(frame); frame = 0; draw(); } else wake(); });
  const tell = () => { $('#clock').textContent = new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }).format(new Date()) + ' here now'; };
  tell(); setInterval(tell, 20000);
})();

/* ---------- Tool strips ---------- */
(() => {
  const belts = document.querySelectorAll('.belt');
  belts.forEach(b => { const u = b.querySelector('ul'); for (let k = 0; k < 2; k++) { const c = u.cloneNode(true); c.setAttribute('aria-hidden', 'true'); b.append(c); } });
  const set = () => belts.forEach(b => { b.style.setProperty('--t', b.querySelector('ul').scrollWidth / 32 + 's'); b.classList.toggle('run', Site.moving); });
  set(); Site.onMotion.push(set);
})();

/* ---------- Scroll-linked details, with GSAP ---------- */
if (window.gsap && window.ScrollTrigger) {
  gsap.registerPlugin(ScrollTrigger);
  const line = $('#timeline'), fill = document.createElement('li'); fill.className = 'fill'; fill.setAttribute('aria-hidden', 'true'); fill.setAttribute('role', 'presentation');
  let ctx = null;
  const set = () => {
    if (ctx) ctx.revert(); ctx = null; fill.remove();
    if (!Site.moving) return;
    line.prepend(fill);
    ctx = gsap.context(() => {
      gsap.fromTo(fill, { scaleY: 0 }, { scaleY: 1, ease: 'none', scrollTrigger: { trigger: line, start: 'top 65%', end: 'bottom 60%', scrub: .4 } });
      line.querySelectorAll('li:not(.fill)').forEach(li => ScrollTrigger.create({ trigger: li, start: 'top 64%', toggleClass: { targets: li, className: 'lit' }, end: 'max' }));
      gsap.from('.facts li', { y: 36, opacity: 0, duration: .7, ease: 'power3.out', stagger: .1, scrollTrigger: { trigger: '.facts', start: 'top 85%' } });
      gsap.from('.cut img', { yPercent: 14, duration: 1.1, ease: 'power3.out' });
      gsap.from('.disc', { scale: .8, duration: 1.1, ease: 'back.out(1.6)' });
      gsap.to('.portrait', { yPercent: 7, ease: 'none', scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true } });
    });
  };
  set(); Site.onMotion.push(set); addEventListener('load', () => ScrollTrigger.refresh());
}
})();
