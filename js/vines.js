// Thorny rose vines, drawn in ASCII, that grow around the edges of the letter.
//
// Four vines start at the two bottom corners of the card. Two climb the sides
// and run along the top toward the middle; two run along the bottom toward the
// middle. Thorns, leaves and roses appear as each vine reaches them, and the
// roses open in three steps (. -> o -> full bloom).
// They grow every time the letter is opened. In the "white" mood the roses are white.
(() => {
  'use strict';

  const card = document.querySelector('#view-letter .letter');
  const view = document.getElementById('view-letter');
  if (!card || !view) return;

  const canvas = document.createElement('canvas');
  canvas.className = 'vines';
  canvas.setAttribute('aria-hidden', 'true');
  card.prepend(canvas);
  const ctx = canvas.getContext('2d');

  const FONT = '"Cascadia Mono", "SF Mono", Menlo, Consolas, "Courier New", monospace';
  const FS = 13; // font size, px
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const COLORS = {
    red: { vine: '#3d7434', vineDark: '#2a5226', thorn: '#9a5040', leaf: '#62ad4c', petal: '#b3122f', heart: '#ff3352', glow: 'rgba(255,40,70,0.75)' },
    white: { vine: '#3d7434', vineDark: '#2a5226', thorn: '#8c7f74', leaf: '#62ad4c', petal: '#a8a499', heart: '#f6f2ea', glow: 'rgba(240,236,228,0.6)' },
  };

  function mulberry32(a) {
    return () => {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // little ASCII roses: [rows], where '@' is the bright heart of the flower
  const ROSE_BIG = [' .-. ', '(@@@)', " '-' "];
  const ROSE_MED = ['(@)'];

  let narrow = false;
  let W = 0, H = 0, OUT = 18, cw = 8, ch = 14, dpr = 1;
  let cells = new Map(); // "c,r" -> { ch, kind, t }
  let roses = []; // { c, r, rows, t }
  let total = 4; // seconds the growth takes
  let startAt = null, raf = 0, mood = document.body.dataset.mood === 'white' ? 'white' : 'red';

  function build() {
    const rect = card.getBoundingClientRect();
    if (!rect.width) return false;
    OUT = window.innerWidth < 500 ? 14 : 20;
    W = rect.width + OUT * 2;
    H = rect.height + OUT * 2;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    canvas.style.left = canvas.style.top = -OUT + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.font = `${FS}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    cw = ctx.measureText('M').width;
    ch = Math.round(FS * 1.12);

    const rand = mulberry32(1105);
    cells = new Map();
    roses = [];

    // the card's edge, in canvas pixels
    // on narrow screens the vines run a little inside the edge, so nothing falls off the screen
    narrow = window.innerWidth < 500;
    const inset = narrow ? 8 : 0;
    const x0 = OUT + inset, y0 = OUT, x1 = W - OUT - inset, y1 = H - OUT, xm = W / 2, R = 22;

    // a vine is a list of base points with an outward normal, sampled every 3px
    function line(pts, ax, ay, bx, by, nx, ny) {
      const n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / 3));
      for (let i = pts.length ? 1 : 0; i <= n; i++) pts.push([ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n, nx, ny]);
    }
    function arc(pts, cx, cy, a0, a1) {
      const n = Math.max(2, Math.round((Math.abs(a1 - a0) * R) / 3));
      for (let i = 1; i <= n; i++) {
        const a = a0 + ((a1 - a0) * i) / n;
        pts.push([cx + Math.cos(a) * R, cy + Math.sin(a) * R, Math.cos(a), Math.sin(a)]);
      }
    }
    const gapTop = Math.min(70, (x1 - x0) * 0.14), gapBottom = Math.min(36, (x1 - x0) * 0.08);
    const vines = [];
    for (const side of [-1, 1]) {
      const X = side < 0 ? x0 : x1; // this side's edge
      const sx = -side; // direction toward the middle
      // up the side, round the corner, along the top
      const up = [];
      line(up, X, y1 - 4, X, y0 + R, side, 0);
      arc(up, X + sx * R, y0 + R, side < 0 ? Math.PI : 0, side < 0 ? Math.PI * 1.5 : -Math.PI / 2);
      line(up, X + sx * R, y0, xm + side * gapTop, y0, 0, -1);
      vines.push({ pts: up, delay: side < 0 ? 0 : 0.15, dur: 3.6 });
      // along the bottom
      const low = [];
      line(low, X + sx * 6, y1, xm + (side < 0 ? -gapBottom : gapBottom), y1, 0, 1);
      vines.push({ pts: low, delay: side < 0 ? 0.35 : 0.5, dur: 2.6 });
    }

    for (const v of vines) grow(v, rand);
    total = Math.max(...vines.map((v) => v.delay + v.dur)) + 0.9;
    return true;
  }

  function put(c, r, chr, kind, t) {
    const k = c + ',' + r;
    if (!cells.has(k)) cells.set(k, { c, r, ch: chr, kind, t });
  }

  function grow(v, rand) {
    const { pts, delay, dur } = v;
    // total length, so arrival times can follow distance along the vine
    let len = 0;
    const dist = [0];
    for (let i = 1; i < pts.length; i++) { len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); dist.push(len); }
    const ph = rand() * 6.28, period = 70 + rand() * 30, amp = 6 + rand() * 2;
    const at = (d) => delay + dur * Math.pow(d / len, 1.25); // quick at first, slowing toward the end
    let prev = null, nextThorn = 18 + rand() * 10, nextLeaf = 34 + rand() * 14, thornSide = 1;
    // a rose every 140-210px along the vine, but not right at the start or the end
    let nextRose = 110 + rand() * 60;
    for (let i = 0; i < pts.length; i++) {
      const [bx, by, nx, ny] = pts[i];
      const d = dist[i];
      const env = Math.min(1, d / 40); // starts straight out of the corner
      const off = Math.sin((d / period) * Math.PI * 2 + ph) * amp * env;
      const x = bx + nx * off, y = by + ny * off;
      if (prev) {
        const dx = x - prev[0], dy = y - prev[1];
        let deg = (Math.atan2(-dy, dx) * 180) / Math.PI; // screen y points down
        deg = ((deg % 180) + 180) % 180;
        const chr = deg < 22.5 || deg >= 157.5 ? '-' : deg < 67.5 ? '/' : deg < 112.5 ? '|' : '\\';
        put(Math.round(x / cw), Math.round(y / ch), chr, i % 7 < 4 ? 'vine' : 'vineDark', at(d));
      }
      prev = [x, y];

      // thorns, alternating sides, pointing away from the stem
      if (d >= nextThorn && d < len - 20) {
        nextThorn = d + 20 + rand() * 16;
        thornSide = -thornSide;
        const tx = x + nx * thornSide * cw * 1.1, ty = y + ny * thornSide * ch * 0.9;
        const px = nx * thornSide, py = ny * thornSide;
        const chr = Math.abs(px) > Math.abs(py) ? (px > 0 ? '>' : '<') : py > 0 ? 'v' : '^';
        put(Math.round(tx / cw), Math.round(ty / ch), chr, 'thorn', at(d) + 0.08);
      }
      // leaves, on the other side
      if (d >= nextLeaf && d < len - 30) {
        nextLeaf = d + 38 + rand() * 24;
        const s = -thornSide;
        put(Math.round((x + nx * s * cw * 1.2) / cw), Math.round((y + ny * s * ch) / ch), rand() < 0.5 ? '&' : '%', 'leaf', at(d) + 0.15);
      }
      // roses along the way, and a big one where the vine ends
      if (d >= nextRose && d < len - 70) {
        nextRose = d + 140 + rand() * 70;
        const s = narrow ? 0 : rand() < 0.5 ? -1 : 1; // narrow: right on the vine
        const big = !narrow && rand() < 0.3 && len > 500;
        roses.push({ c: Math.round((x + nx * s * cw * 1.3) / cw), r: Math.round((y + ny * s * ch * 1.1) / ch), rows: big ? ROSE_BIG : ROSE_MED, t: at(d) + 0.1 });
      }
    }
    const [ex, ey] = prev;
    roses.push({ c: Math.round(ex / cw), r: Math.round(ey / ch), rows: ROSE_BIG, t: delay + dur + 0.05 });
  }

  function draw(now) {
    const T = startAt === null ? Infinity : (now - startAt) / 1000;
    const C = COLORS[mood];
    ctx.clearRect(0, 0, W, H);
    ctx.font = `${FS}px ${FONT}`;
    ctx.shadowBlur = 0;
    for (const cell of cells.values()) {
      const age = T - cell.t;
      if (age < 0) continue;
      ctx.globalAlpha = reduceMotion ? 1 : Math.min(1, 0.25 + age * 4); // the growing tip fades in
      ctx.fillStyle = C[cell.kind];
      ctx.fillText(cell.ch, cell.c * cw, cell.r * ch);
    }
    ctx.globalAlpha = 1;
    for (const rose of roses) {
      const age = reduceMotion ? 9 : T - rose.t;
      if (age < 0) continue;
      const rows = rose.rows, h = rows.length, w = rows[0].length;
      ctx.shadowColor = C.glow;
      if (age < 0.35) { // a closed bud
        ctx.shadowBlur = 6;
        ctx.fillStyle = C.petal;
        ctx.fillText(age < 0.15 ? '.' : 'o', rose.c * cw, rose.r * ch);
        continue;
      }
      const open = age < 0.8 ? 0 : 1; // half open, then full
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const chr = rows[y][x];
          if (chr === ' ') continue;
          const heart = chr === '@';
          if (!open && !heart && h > 1) continue; // big roses show their heart first
          ctx.shadowBlur = heart ? 8 : 0;
          ctx.fillStyle = heart ? C.heart : C.petal;
          ctx.fillText(chr, (rose.c + x - (w >> 1)) * cw, (rose.r + y - (h >> 1)) * ch);
        }
      }
    }
    ctx.shadowBlur = 0;
    if (T < total) raf = requestAnimationFrame(draw);
    else raf = 0;
  }

  function play() {
    if (!build()) return;
    cancelAnimationFrame(raf);
    startAt = reduceMotion ? null : performance.now() + 250; // just after the letter starts appearing
    raf = requestAnimationFrame(draw);
  }
  function redraw() {
    // keep whatever is grown; if growing, the running loop picks it up
    if (raf) return;
    if (build()) draw(performance.now());
  }

  // grow each time the letter is opened (app.js adds "reveal" to the view)
  new MutationObserver(() => {
    if (view.classList.contains('reveal')) play();
  }).observe(view, { attributes: true, attributeFilter: ['class'] });

  let rt;
  new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(() => { if (!raf) { startAt = null; redraw(); } }, 120); }).observe(card);

  window.addEventListener('mood', (e) => {
    mood = e.detail === 'white' ? 'white' : 'red';
    if (!raf && cells.size) draw(performance.now());
  });
})();
