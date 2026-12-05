// The photo album: each photo is redrawn in ASCII characters, in the same
// colours as the rose (crimson, or ivory on black while a Këkht Aräkh song plays).
//
//   a new photo "develops": scrambled characters sweep across, then settle into the picture
//   a few characters keep glinting while she looks at it
//   hold the photo (or Space) to see the real one; let go and it turns back into ASCII
//   arrows, swipe, the dots, or the ← → keys turn the pages
(() => {
  'use strict';

  const view = document.getElementById('view-album');
  const stage = document.getElementById('album-stage');
  const canvas = document.getElementById('album-ascii');
  const photo = document.getElementById('album-photo');
  const counter = document.getElementById('album-count');
  const caption = document.getElementById('album-caption');
  const dots = document.getElementById('album-dots');
  const prevBtn = document.getElementById('album-prev');
  const nextBtn = document.getElementById('album-next');
  if (!view || !canvas) return;

  const ctx = canvas.getContext('2d');
  const FONT = '"Cascadia Mono", "SF Mono", Menlo, Consolas, "Courier New", monospace';
  const RAMP = " .'`^,:;Il!i><~+_-?][}{1)(|/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$";
  const NOISE = '.:-=+*#%@/\\|()<>~';
  const LEVELS = 24;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const photos = (window.PHOTOS || []).filter((p) => p && p.file);
  if (!photos.length) return;

  // ---------- colours: a duotone per mood (dark -> deep -> bright) ----------
  function ramp(stops) {
    const out = [];
    for (let i = 0; i < LEVELS; i++) {
      const t = i / (LEVELS - 1);
      const seg = t < 0.5 ? 0 : 1, u = seg ? (t - 0.5) * 2 : t * 2;
      const a = stops[seg], b = stops[seg + 1];
      out.push([0, 1, 2].map((k) => Math.round(a[k] + (b[k] - a[k]) * u)));
    }
    return out;
  }
  const PALETTES = {
    red: ramp([[46, 6, 16], [206, 22, 52], [255, 222, 226]]),
    white: ramp([[30, 30, 32], [150, 146, 138], [248, 245, 238]]),
  };
  let mood = document.body.dataset.mood === 'white' ? 1 : 0, moodFrom = mood, moodTo = mood, moodAt = -10;
  let colors = [];
  function blend(m) {
    colors = PALETTES.red.map((r, i) => {
      const w = PALETTES.white[i];
      return `rgb(${Math.round(r[0] + (w[0] - r[0]) * m)},${Math.round(r[1] + (w[1] - r[1]) * m)},${Math.round(r[2] + (w[2] - r[2]) * m)})`;
    });
  }
  blend(mood);

  // ---------- images ----------
  const images = photos.map((p) => {
    const img = new Image();
    img.decoding = 'async';
    img.src = p.file;
    return img;
  });
  const ready = (img) => img.complete && img.naturalWidth > 0;

  // ---------- layout ----------
  let index = 0, cw = 6, ch = 7, cols = 0, rows = 0, dpr = 1, W = 0, H = 0;
  let cells = null; // per cell: { ch, lv }
  let byLevel = []; // cell indices grouped by colour level
  let delays = null; // reveal delay per cell
  let revealAt = 0, revealing = false, raf = 0, dir = 1;

  function fit() {
    const img = images[index];
    const ar = ready(img) ? img.naturalWidth / img.naturalHeight : 0.75;
    const small = window.innerWidth < 700;
    const maxW = Math.min(window.innerWidth * (small ? 0.94 : 0.8), 900);
    const maxH = window.innerHeight * (small ? 0.54 : 0.6);
    let w = maxW, h = w / ar;
    if (h > maxH) { h = maxH; w = h * ar; }
    W = Math.round(w); H = Math.round(h);
    stage.style.width = W + 'px';
    stage.style.height = H + 'px';
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // smaller characters on small screens keep the picture readable
    const fs = W < 360 ? 5 : W < 520 ? 5.5 : 6.5;
    ctx.font = `${fs}px ${FONT}`;
    ctx.textBaseline = 'top';
    cw = ctx.measureText('M').width;
    ch = fs * 1.02;
    cols = Math.floor(W / cw);
    rows = Math.floor(H / ch);
  }

  function boxBlur(src, w, h, r) {
    const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      let s = 0, c = 0;
      for (let x = -r; x < w; x++) {
        if (x + r < w) { s += src[y * w + x + r]; c++; }
        if (x - r - 1 >= 0) { s -= src[y * w + x - r - 1]; c--; }
        if (x >= 0) tmp[y * w + x] = s / c;
      }
    }
    for (let x = 0; x < w; x++) {
      let s = 0, c = 0;
      for (let y = -r; y < h; y++) {
        if (y + r < h) { s += tmp[(y + r) * w + x]; c++; }
        if (y - r - 1 >= 0) { s -= tmp[(y - r - 1) * w + x]; c--; }
        if (y >= 0) out[y * w + x] = s / c;
      }
    }
    return out;
  }

  // turn the photo into characters: sample it small, stretch its contrast, pick a character per cell
  const sampler = document.createElement('canvas');
  const sctx = sampler.getContext('2d', { willReadFrequently: true });
  function convert() {
    const img = images[index];
    cells = new Array(cols * rows);
    byLevel = Array.from({ length: LEVELS }, () => []);
    if (!ready(img)) return;
    sampler.width = cols;
    sampler.height = rows;
    sctx.imageSmoothingQuality = 'high';
    sctx.drawImage(img, 0, 0, cols, rows);
    const d = sctx.getImageData(0, 0, cols, rows).data;
    const lum = new Float32Array(cols * rows);
    const hist = new Uint32Array(256);
    for (let i = 0; i < cols * rows; i++) {
      const l = 0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2];
      lum[i] = l;
      hist[l | 0]++;
    }
    // ignore the darkest and brightest 2%, so dim selfies still come through
    const n = cols * rows;
    let acc = 0, lo = 0, hi = 255;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc > n * 0.02) { lo = v; break; } }
    acc = 0;
    for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > n * 0.02) { hi = v; break; } }
    const span = Math.max(24, hi - lo);
    // local contrast: compare each cell with its neighbourhood, so faces in
    // shadow keep their features next to bright lights
    const blur = boxBlur(lum, cols, rows, Math.max(3, Math.round(cols / 18)));
    for (let i = 0; i < n; i++) {
      const g = (lum[i] - lo) / span;
      const local = (lum[i] - blur[i]) / span;
      const t = Math.min(1, Math.max(0, g * 0.8 + local * 1.1 + 0.08));
      const v = Math.pow(t, 0.8);
      const lv = Math.min(LEVELS - 1, (v * LEVELS) | 0);
      const c = RAMP[Math.min(RAMP.length - 1, (v * (RAMP.length - 1) + 0.5) | 0)];
      cells[i] = { ch: c, lv };
      if (c !== ' ') byLevel[lv].push(i);
    }
  }

  // ---------- drawing ----------
  let version = 0;
  function drawAll(T) {
    ctx.clearRect(0, 0, W, H);
    if (!cells || !cells[0]) return;
    const noiseCol = colors[Math.round(LEVELS * 0.35)];
    // characters still developing: scrambled, dim
    if (T !== null) {
      ctx.fillStyle = noiseCol;
      for (let i = 0; i < cells.length; i++) {
        const k = T - delays[i];
        if (k < -0.3 || k >= 0) continue;
        if (cells[i].ch === ' ' && k < -0.15) continue;
        ctx.fillText(NOISE[(Math.random() * NOISE.length) | 0], (i % cols) * cw, ((i / cols) | 0) * ch);
      }
    }
    // characters that have settled, one colour at a time
    for (let lv = 0; lv < LEVELS; lv++) {
      const list = byLevel[lv];
      if (!list.length) continue;
      ctx.fillStyle = colors[lv];
      for (let j = 0; j < list.length; j++) {
        const i = list[j];
        if (T !== null && T < delays[i]) continue;
        ctx.fillText(cells[i].ch, (i % cols) * cw, ((i / cols) | 0) * ch);
      }
    }
  }

  function makeDelays() {
    delays = new Float32Array(cols * rows);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        // a soft diagonal sweep in the direction she turned the page
        const x = dir > 0 ? c / cols : 1 - c / cols;
        delays[r * cols + c] = 0.85 * (x * 0.75 + (r / rows) * 0.25) + Math.random() * 0.3;
      }
    }
  }

  function frame(now) {
    const t = now / 1000;
    let busy = false;
    // mood cross-fade
    if (moodTo !== mood || t - moodAt < 1.3) {
      const k = Math.min(1, Math.max(0, (t - moodAt) / 1.2));
      mood = moodFrom + (moodTo - moodFrom) * (k * k * (3 - 2 * k));
      blend(mood);
      busy = k < 1;
      if (!busy) mood = moodTo;
    }
    if (revealing) {
      const T = t - revealAt;
      drawAll(T);
      if (T > 1.25) { revealing = false; drawAll(null); }
      busy = true;
    } else {
      drawAll(null);
    }
    raf = busy ? requestAnimationFrame(frame) : 0;
  }
  const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };

  // a few characters glint now and then while she looks
  setInterval(() => {
    if (reduceMotion || revealing || raf || !view.classList.contains('active') || !cells || !cells[0]) return;
    for (let k = 0; k < 14; k++) {
      const i = (Math.random() * cells.length) | 0;
      const cell = cells[i];
      if (cell.lv < LEVELS * 0.45) continue;
      const x = (i % cols) * cw, y = ((i / cols) | 0) * ch;
      ctx.clearRect(x, y, cw, ch);
      ctx.fillStyle = colors[LEVELS - 1];
      ctx.fillText(Math.random() < 0.5 ? '*' : '+', x, y);
      const v = version;
      setTimeout(() => {
        if (v !== version || revealing) return; // a new photo is already there
        ctx.clearRect(x, y, cw, ch);
        ctx.fillStyle = colors[cell.lv];
        ctx.fillText(cell.ch, x, y);
      }, 260 + Math.random() * 200);
    }
  }, 700);

  // ---------- showing a photo ----------
  function show(i, animate) {
    index = (i + photos.length) % photos.length;
    const img = images[index];
    const go = () => {
      version++;
      fit();
      convert();
      photo.src = photos[index].file;
      counter.textContent = `${String(index + 1).padStart(2, '0')} / ${String(photos.length).padStart(2, '0')}`;
      caption.textContent = photos[index].caption || '';
      [...dots.children].forEach((b, k) => {
        b.textContent = k === index ? 'o' : '.';
        b.setAttribute('aria-current', k === index ? 'true' : 'false');
      });
      if (animate && !reduceMotion) {
        makeDelays();
        revealing = true;
        revealAt = performance.now() / 1000;
      } else revealing = false;
      kick();
    };
    if (ready(img)) go();
    else { img.onload = go; img.onerror = go; }
  }
  const step = (s) => { dir = s; show(index + s, true); };

  photos.forEach((p, k) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('aria-label', `photo ${k + 1}`);
    b.addEventListener('click', () => { if (k !== index) { dir = k > index ? 1 : -1; show(k, true); } });
    dots.appendChild(b);
  });
  prevBtn.addEventListener('click', () => step(-1));
  nextBtn.addEventListener('click', () => step(1));

  // hold to see the real photo; swipe to turn the page
  let downX = 0, downY = 0, holding = false;
  const clear = (on) => stage.classList.toggle('clear', on);
  stage.addEventListener('pointerdown', (e) => {
    downX = e.clientX; downY = e.clientY; holding = true;
    stage.setPointerCapture(e.pointerId);
    clear(true);
  });
  stage.addEventListener('pointerup', (e) => {
    if (!holding) return;
    holding = false;
    clear(false);
    const dx = e.clientX - downX;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(e.clientY - downY)) step(dx < 0 ? 1 : -1);
  });
  stage.addEventListener('pointercancel', () => { holding = false; clear(false); });
  stage.addEventListener('contextmenu', (e) => e.preventDefault()); // long-press on phones

  window.addEventListener('keydown', (e) => {
    if (!view.classList.contains('active')) return;
    if (e.key === 'ArrowRight') step(1);
    else if (e.key === 'ArrowLeft') step(-1);
    else if (e.key === ' ' && !e.repeat) { e.preventDefault(); clear(true); }
  });
  window.addEventListener('keyup', (e) => { if (e.key === ' ') clear(false); });

  // each time the album is opened, the current photo develops again
  let wasActive = false;
  new MutationObserver(() => {
    const on = view.classList.contains('active');
    if (on && !wasActive) { dir = 1; show(index, true); }
    wasActive = on;
  }).observe(view, { attributes: true, attributeFilter: ['class'] });

  window.addEventListener('mood', (e) => {
    moodFrom = mood;
    moodTo = e.detail === 'white' ? 1 : 0;
    moodAt = performance.now() / 1000;
    kick();
  });

  let rt;
  window.addEventListener('resize', () => {
    clearTimeout(rt);
    rt = setTimeout(() => { if (view.classList.contains('active')) show(index, false); }, 150);
  });

  // warm up: get the first photo ready before she arrives
  show(0, false);
})();
