// Figure 2, on the front page and the Background page: the real dependency graph of a Lean proof, worked through by a simulated swarm.
// Every dot is a lemma, seated so that lemmas which use each other are close, with the main theorem at the center.
// An agent may take a lemma only once everything that lemma uses has been checked.
(() => {
  const fig = document.querySelector('[data-swarm]');
  const data = new URL('proof-graph.json', document.currentScript.src);
  const canvas = fig && fig.querySelector('canvas');
  const ctx = canvas && canvas.getContext('2d');
  if (!ctx) return;

  const out = {};
  fig.querySelectorAll('[data-s]').forEach(e => { out[e.dataset.s] = e; });
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const TAU = Math.PI * 2, AGENTS = 48, SPEED = 0.75, HOLD = 7, FADE = 1.4, OPENING = 0.7;
  const count = v => v.toLocaleString('en-US');

  let N = 0, X, Y, D, U, names, root, pub, height;   // the graph: seats, what each lemma uses, what uses it
  let done, need, taken, open, checked = 0;          // the state of the run
  let agents = [], flashes = [], latest = -1, rest = 0, pulse = -1, ahead = false;
  let pointer = null, hover = -1;
  let cssW = 0, raf = 0, last = 0, lastText = 0, visible = true, col = null;
  const under = document.createElement('canvas'), over = document.createElement('canvas');
  const uc = under.getContext('2d'), oc = over.getContext('2d');

  function palette() {
    const cs = getComputedStyle(document.documentElement), get = k => cs.getPropertyValue(k).trim();
    col = { disc: get('--paper-2'), rim: get('--rule'), open: get('--ink-3'), dot: get('--ink-2'), edge: get('--fig-neg'), accent: get('--accent'), paper: get('--paper-2') };
  }

  // Finished work is kept on two layers, lines under dots, so each frame draws only what is moving.
  const R = () => cssW / 2 - 4, px = i => cssW / 2 + X[i] * R() * 0.965, py = i => cssW / 2 + Y[i] * R() * 0.965;
  const unit = () => Math.max(0.55, cssW / 340);
  const size = i => (i === root ? 3.4 : pub.has(i) ? 2.5 : 1.35) * unit();
  function dot(c, i, r, fill, alpha) {
    c.globalAlpha = alpha; c.fillStyle = fill;
    c.beginPath(); c.arc(px(i), py(i), r, 0, TAU); c.fill(); c.globalAlpha = 1;
  }
  function settleDot(i) {
    if (ahead) return;
    uc.globalAlpha = 0.17; uc.strokeStyle = col.edge; uc.lineWidth = 0.7;
    uc.beginPath();
    for (const j of D[i]) { uc.moveTo(px(i), py(i)); uc.lineTo(px(j), py(j)); }
    uc.stroke(); uc.globalAlpha = 1;
    dot(oc, i, size(i), pub.has(i) ? col.accent : col.dot, 1);
  }
  function layers() {
    const dpr = canvas.width / cssW;
    for (const [cv, c] of [[under, uc], [over, oc]]) { cv.width = cv.height = canvas.width; c.setTransform(dpr, 0, 0, dpr, 0, 0); }
    for (let i = 0; i < N; i++) if (done[i]) settleDot(i);
  }

  function reset(all) {
    done = new Uint8Array(N).fill(all ? 1 : 0); taken = new Uint8Array(N);
    need = Int32Array.from(D, d => d.length); checked = all ? N : 0;
    open = []; if (!all) for (let i = 0; i < N; i++) if (!need[i]) open.push(i);
    flashes = []; latest = all ? root : -1; rest = 0; pulse = -1;
    if (cssW) layers();
  }

  // The nearest lemma that is ready, leaning toward those the most work still waits on.
  function pick(a) {
    let best = -1, score = 1e9;
    for (let k = 0; k < open.length; k++) {
      const i = open[k], own = Math.hypot(X[i] - a.x, Y[i] - a.y);
      const s = (pointer ? own * 0.3 + Math.hypot(X[i] - pointer[0], Y[i] - pointer[1]) : own) - height[i] * 0.012 + Math.random() * 0.06;
      if (s < score) { score = s; best = k; }
    }
    if (best < 0) return -1;
    const i = open[best]; open[best] = open[open.length - 1]; open.pop(); taken[i] = 1;
    return i;
  }
  function send(a, x, y) {
    a.sx = a.x; a.sy = a.y; a.tx = x; a.ty = y; a.t = 0;
    const d = Math.hypot(x - a.x, y - a.y);
    a.fly = 0.16 + d / SPEED; a.bend = (Math.random() - 0.5) * Math.min(0.5, d) * 0.7;
  }
  function assign(a) {
    const i = pick(a);
    a.job = i; a.work = 0;
    if (i >= 0) { send(a, X[i], Y[i]); a.len = 0.35 + Math.random() * 0.8; return; }
    // Nothing is ready: gather round a lemma someone else is on.
    const busy = agents.filter(b => b !== a && b.job >= 0), b = busy.length ? busy[Math.random() * busy.length | 0] : null;
    const w = Math.random() * TAU, r = (b ? 0.06 : 0.1) + Math.random() * 0.13, c = b ? b.job : root;
    send(a, X[c] + r * Math.cos(w), Y[c] + r * Math.sin(w)); a.fly += 0.35;
  }
  function check(i) {
    done[i] = 1; taken[i] = 0; checked++; if (!/twin_?primes/i.test(names[i])) latest = i;
    settleDot(i); flashes.push([i, 0]);
    for (const j of U[i]) if (--need[j] === 0) open.push(j);
    if (checked === N) { rest = HOLD; pulse = 0; }
  }
  function advance(dt) {
    for (const f of flashes) f[1] += dt;
    if (flashes.length && flashes[0][1] > 0.9) flashes = flashes.filter(f => f[1] <= 0.9);
    if (pulse >= 0) pulse += dt;
    if (rest > 0 && (rest -= dt) <= 0) { reset(false); agents.forEach(assign); return; }
    for (const a of agents) {
      const px0 = a.x, py0 = a.y;
      if (a.t < 1) {
        a.t = Math.min(1, a.t + dt / a.fly);
        const e = a.t * a.t * (3 - 2 * a.t), b = Math.sin(Math.PI * e) * a.bend, dx = a.tx - a.sx, dy = a.ty - a.sy, l = Math.hypot(dx, dy) || 1;
        a.x = a.sx + dx * e - dy / l * b; a.y = a.sy + dy * e + dx / l * b;
      } else if (a.job >= 0) {
        a.work += dt / a.len;
        if (a.work >= 1) { check(a.job); a.job = -1; if (checked < N) assign(a); }
      } else assign(a);
      const k = dt ? 1 - Math.exp(-dt / 0.07) : 1;
      a.vx += ((dt ? (a.x - px0) / dt : 0) - a.vx) * k; a.vy += ((dt ? (a.y - py0) / dt : 0) - a.vy) * k;
    }
  }

  function draw() {
    if (!cssW || !col) return;
    const dpr = canvas.width / cssW, c = cssW / 2, r = R(), u = unit();
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.width);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.beginPath(); ctx.arc(c, c, r, 0, TAU); ctx.fillStyle = col.disc; ctx.fill();
    if (N) {
      ctx.fillStyle = col.open; ctx.globalAlpha = 0.42; ctx.beginPath();
      for (let i = 0; i < N; i++) if (!done[i]) { const x = px(i), y = py(i), s = (pub.has(i) ? 1.8 : 0.8) * u; ctx.moveTo(x + s, y); ctx.arc(x, y, s, 0, TAU); }
      ctx.fill();
      ctx.globalAlpha = rest > 0 && rest < FADE ? rest / FADE : 1;
      ctx.drawImage(under, 0, 0, cssW, cssW); ctx.drawImage(over, 0, 0, cssW, cssW); ctx.globalAlpha = 1;

      // Each agent at work draws in the lemmas its own lemma uses.
      ctx.strokeStyle = col.accent; ctx.lineWidth = 0.8;
      for (const a of agents) if (a.job >= 0 && a.t >= 1) {
        const x = px(a.job), y = py(a.job), k = Math.min(1, a.work * 1.6);
        ctx.globalAlpha = 0.6; ctx.beginPath();
        for (const j of D[a.job]) { const qx = px(j), qy = py(j); ctx.moveTo(qx, qy); ctx.lineTo(qx + (x - qx) * k, qy + (y - qy) * k); }
        ctx.stroke();
        ctx.globalAlpha = 0.9; ctx.beginPath(); ctx.arc(x, y, 3.6 * u, -Math.PI / 2, -Math.PI / 2 + TAU * Math.min(1, a.work)); ctx.stroke();
      }
      for (const [i, t] of flashes) dot(ctx, i, size(i) + (1 - t / 0.9) * 1.6 * u, col.accent, Math.max(0, 1 - t / 0.9));
      if (pulse >= 0 && pulse < 2.2) {
        ctx.save(); ctx.beginPath(); ctx.arc(c, c, r, 0, TAU); ctx.clip();
        const k = pulse / 2.2; ctx.globalAlpha = 0.75 * (1 - k); ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(px(root), py(root), r * (1 - Math.pow(1 - k, 2)), 0, TAU); ctx.stroke(); ctx.restore();
      }
      ctx.globalAlpha = 1;

      if (hover >= 0) {
        const x = px(hover), y = py(hover);
        ctx.lineWidth = 1;
        for (const [list, stroke] of [[U[hover], col.edge], [D[hover], col.accent]]) {
          ctx.strokeStyle = stroke; ctx.globalAlpha = 0.8; ctx.beginPath();
          for (const j of list) { ctx.moveTo(x, y); ctx.lineTo(px(j), py(j)); }
          ctx.stroke();
        }
        ctx.globalAlpha = 1; dot(ctx, hover, 3 * u, col.accent, 1);
      }

      const q = canvas.width / cssW;
      ctx.lineCap = 'round';
      for (const a of agents) {
        const x = c + a.x * r * 0.965, y = c + a.y * r * 0.965, v = Math.hypot(a.vx, a.vy), tail = Math.min(0.16, v * 0.13) * r;
        if (tail > 1) {
          const ex = x - a.vx / v * tail, ey = y - a.vy / v * tail, g = ctx.createLinearGradient(x, y, ex, ey);
          g.addColorStop(0, col.accent); g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.globalAlpha = 0.65; ctx.strokeStyle = g; ctx.lineWidth = 1.5 * u; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(ex, ey); ctx.stroke(); ctx.globalAlpha = 1;
        }
        ctx.beginPath(); ctx.arc(x, y, 2.9 * u, 0, TAU); ctx.fillStyle = col.paper; ctx.fill();
        ctx.beginPath(); ctx.arc(x, y, 2 * u, 0, TAU); ctx.fillStyle = col.accent; ctx.fill();
      }
      ctx.lineCap = 'butt';
    }
    ctx.beginPath(); ctx.arc(c, c, r, 0, TAU); ctx.strokeStyle = col.rim; ctx.lineWidth = 1; ctx.stroke();
  }

  function text() {
    if (!N) return;
    if (out.checked) out.checked.textContent = count(checked);
    const i = hover >= 0 ? hover : latest;
    if (out.lemma) out.lemma.textContent = hover < 0 && checked === N ? 'main theorem' : i >= 0 ? names[i] : '…';
  }

  function step(now) {
    raf = 0;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;
    advance(dt); draw();
    if (now - lastText > 420 || checked === N) { text(); lastText = now; }
    schedule();
  }
  function schedule() {
    if (raf || !N || reduce.matches || !visible || document.hidden) return;
    raf = requestAnimationFrame(step);
  }
  function still() { agents = []; reset(true); draw(); text(); }
  function begin() {
    reset(false);
    agents = Array.from({ length: AGENTS }, (_, k) => {
      const w = k / AGENTS * TAU; return { x: 1.02 * Math.cos(w), y: 1.02 * Math.sin(w), vx: 0, vy: 0, t: 1, job: -1, work: 0 };
    });
    agents.forEach(assign);
    // The first run opens part-way through, so there is a web to see from the first frame: the same work, done ahead without drawing.
    ahead = true;
    for (let k = 0; k < 4000 && checked < N * OPENING; k++) advance(0.05);
    ahead = false; flashes = [];
    if (cssW) layers();
  }

  function resize() {
    const w = canvas.getBoundingClientRect().width;
    if (!w || Math.abs(w - cssW) < 0.5) return;
    cssW = w;
    canvas.width = canvas.height = Math.round(w * Math.min(window.devicePixelRatio || 1, 2));
    if (N) layers();
    draw();
  }

  // Pointer: name the lemma under the cursor, show what it uses and what uses it, and call the swarm over.
  function point(e) {
    if (!N) return;
    const b = canvas.getBoundingClientRect(), r = (b.width / 2 - 4) * 0.965;
    const x = (e.clientX - b.left - b.width / 2) / r, y = (e.clientY - b.top - b.height / 2) / r;
    let near = -1, d = 0.09;
    for (let i = 0; i < N; i++) { const q = Math.hypot(X[i] - x, Y[i] - y); if (q < d) { d = q; near = i; } }
    pointer = Math.hypot(x, y) <= 1.05 ? [x, y] : null; hover = near;
    if (pointer && (e.type === 'pointerdown' || e.pointerType !== 'mouse')) {
      document.querySelectorAll('.figs .fig[data-active]').forEach(el => { if (el !== fig) delete el.dataset.active; });
      fig.dataset.active = '1';
    }
    text(); if (reduce.matches) draw();
  }
  let timer = 0;
  const release = () => { clearTimeout(timer); pointer = null; hover = -1; delete fig.dataset.active; text(); if (reduce.matches) draw(); };
  const hold = () => { clearTimeout(timer); timer = setTimeout(release, 5000); };
  canvas.addEventListener('pointermove', e => { clearTimeout(timer); point(e); });
  canvas.addEventListener('pointerdown', e => { clearTimeout(timer); point(e); });
  canvas.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') release(); else hold(); });
  canvas.addEventListener('pointerup', e => { if (e.pointerType !== 'mouse') hold(); });
  canvas.addEventListener('pointercancel', hold);

  if ('IntersectionObserver' in window) {
    new IntersectionObserver(es => { visible = es[es.length - 1].isIntersecting; last = 0; schedule(); }).observe(canvas);
  }
  document.addEventListener('visibilitychange', () => { last = 0; schedule(); });
  if (reduce.addEventListener) reduce.addEventListener('change', () => { last = 0; if (!N) return; if (reduce.matches) still(); else { begin(); schedule(); } });
  if ('ResizeObserver' in window) new ResizeObserver(resize).observe(canvas);
  window.addEventListener('resize', resize);
  new MutationObserver(() => { palette(); if (N && cssW) layers(); draw(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  palette();
  resize();
  const load = () => fetch(data).then(r => r.ok ? r.json() : Promise.reject(new Error(r.status))).then(g => {
    const n = g.d.length;
    X = new Float32Array(n); Y = new Float32Array(n); D = g.d; names = g.n; root = g.root; pub = new Set(g.t);
    U = Array.from({ length: n }, () => []); height = new Int32Array(n);
    for (let i = 0; i < n; i++) { X[i] = g.p[2 * i] / 1000; Y[i] = g.p[2 * i + 1] / 1000; for (const j of D[i]) U[j].push(i); }
    for (let i = n - 1; i >= 0; i--) for (const j of D[i]) height[j] = Math.max(height[j], height[i] + 1);
    N = n;
    if (reduce.matches) still(); else { begin(); text(); schedule(); }
  }).catch(() => { fig.hidden = true; });
  // Fetch the graph when the figure is near, or else once the page has loaded, so it is there to print without scrolling to it.
  if ('IntersectionObserver' in window && document.readyState !== 'complete') {
    let started = false;
    const start = () => { if (started) return; started = true; near.disconnect(); load(); };
    const near = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) start(); }, { rootMargin: '600px' });
    near.observe(canvas);
    window.addEventListener('load', start);
  } else load();
})();
