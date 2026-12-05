// One large, interactive red rose drawn in ASCII.
//
// The rose is real 3D geometry: a stem with thorns and leaves, a green hip
// with five sepals, and a spiral of velvety petals set at the golden angle
// (137.5° apart), the way real rose petals grow. Every frame it is rotated,
// lit (diffuse, light shining through the petals, a soft velvet rim, small
// highlights), depth-sorted and turned into characters.
//
// The bloom is staged the way a real rose opens:
//   stem rises, leaves unfold -> sepals peel back from the bud ->
//   petals loosen from the outside in, each cupping open and rolling its edge.
//
//   drag            turn it around
//   move pointer    the light follows you
//   tap / click     it trembles and lets a few petals go
//   scroll          look closer
(() => {
  'use strict';

  const canvas = document.getElementById('field');
  const ctx = canvas.getContext('2d');
  const FONT = '"Cascadia Mono", "SF Mono", Menlo, Consolas, "Courier New", monospace';
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- helpers ----------
  function mulberry32(a) {
    return () => {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const seeded = mulberry32(20261105); // the same rose every visit
  const rr = (a, b) => a + seeded() * (b - a);
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[(Math.random() * arr.length) | 0];
  const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => { x = clamp01((x - a) / (b - a)); return x * x * (3 - 2 * x); };
  const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

  // cubic-bezier easing (same maths as CSS)
  function bezier(x1, y1, x2, y2) {
    const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
    const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
    const sx = (t) => ((ax * t + bx) * t + cx) * t;
    const sy = (t) => ((ay * t + by) * t + cy) * t;
    const dx = (t) => (3 * ax * t + 2 * bx) * t + cx;
    return (x) => {
      if (x <= 0) return 0;
      if (x >= 1) return 1;
      let t = x;
      for (let i = 0; i < 8; i++) {
        const e = sx(t) - x;
        if (Math.abs(e) < 1e-5) break;
        const d = dx(t);
        if (Math.abs(d) < 1e-6) break;
        t -= e / d;
      }
      return sy(clamp01(t));
    };
  }
  const EASE_OUT = bezier(0.23, 1, 0.32, 1); // strong ease-out: arrivals
  const EASE_IN_OUT = bezier(0.77, 0, 0.175, 1); // strong ease-in-out: on-screen movement

  // ---------- colours (one shared table, so drawing can batch by colour) ----------
  // each colour has a second version for the "white" mood (white rose, black sky)
  const COLORS = [], COLORS_W = [];
  function pal(n, fn, fnW = fn) {
    const base = COLORS.length;
    for (let i = 0; i < n; i++) { COLORS.push(fn(i / (n - 1))); COLORS_W.push(fnW(i / (n - 1))); }
    return { base, n };
  }
  const PETAL = pal(60, (l) => `hsl(${350 - 4 * l},${70 + 22 * l}%,${2 + 48 * l}%)`,
    (l) => `hsl(${40 - 6 * l},${8 + 12 * l}%,${3 + 74 * l}%)`); // ivory white
  const GLIMMER = pal(28, (l) => `hsl(${28 + 16 * l},${62 + 30 * l}%,${10 + 60 * l}%)`,
    (l) => `hsl(215,${12 + 10 * l}%,${12 + 74 * l}%)`); // silver
  const STEM = pal(40, (l) => `hsl(${100 + 22 * l},${28 + 22 * l}%,${4 + 34 * l}%)`);
  const LEAF = pal(40, (l) => `hsl(${112 + 18 * l},${30 + 22 * l}%,${3 + 36 * l}%)`);
  const THORN = pal(16, (l) => `hsl(${8 + 14 * l},${30 + 20 * l}%,${8 + 36 * l}%)`);
  const STAR = pal(12, (l) => `rgba(240,222,232,${(0.12 + 0.8 * l).toFixed(2)})`);
  const GRASS = pal(12, (l) => `hsl(128,${20 + 16 * l}%,${4 + 13 * l}%)`);
  // the castle on the hill behind the rose, its lit windows, its flag, and the moon
  const CASTLE = pal(24, (l) => `hsl(${338 - 8 * l},${18 + 16 * l}%,${6 + 32 * l}%)`,
    (l) => `hsl(222,${6 + 6 * l}%,${7 + 46 * l}%)`);
  const WINDOW = pal(16, (l) => `hsl(${34 + 8 * l},${80 + 15 * l}%,${14 + 56 * l}%)`,
    (l) => `hsl(46,${25 + 20 * l}%,${18 + 70 * l}%)`);
  const MOON = pal(24, (l) => `hsl(${(352 + 22 * l) % 360},${34 + 18 * l}%,${5 + 50 * l}%)`,
    (l) => `hsl(215,${6 + 8 * l}%,${8 + 82 * l}%)`);
  const FLAG = pal(8, (l) => `hsl(350,${70 + 20 * l}%,${18 + 42 * l}%)`,
    (l) => `hsl(40,10%,${30 + 62 * l}%)`);
  const RAMP = '.,-~:;=!*#$@';

  // ---------- glyph blitter ----------
  // Drawing ~10k characters with fillText every frame is far too slow, so each
  // character is rasterised once into a small alpha mask, and every frame the
  // masks are copied straight into one pixel buffer that is put on screen in a
  // single call.
  const CHARSET = RAMP + "-/|\\.'\"`,·+*°~()<>_n^3 &%v";
  const GI = {};
  for (let i = CHARSET.length - 1; i >= 0; i--) GI[CHARSET[i]] = i;
  const NC = COLORS.length;
  const COL_RGB = new Uint32Array(NC); // what is drawn now (a blend of the two moods)
  const COL_A = new Float32Array(NC);
  const RGB_R = new Uint8Array(NC * 3), RGB_W = new Uint8Array(NC * 3);
  {
    const pc = document.createElement('canvas');
    pc.width = pc.height = 1;
    const px = pc.getContext('2d', { willReadFrequently: true });
    const read = (c) => {
      px.clearRect(0, 0, 1, 1);
      px.fillStyle = c;
      px.fillRect(0, 0, 1, 1);
      return px.getImageData(0, 0, 1, 1).data;
    };
    for (let i = 0; i < NC; i++) {
      const d = read(COLORS[i]), w = read(COLORS_W[i]);
      RGB_R.set([d[0], d[1], d[2]], i * 3);
      RGB_W.set([w[0], w[1], w[2]], i * 3);
      COL_A[i] = d[3] / 255;
    }
  }
  let mood = 0, moodTarget = 0, moodFrom = 0, moodAt = -10, moodShown = -1;
  const MOOD_DUR = 1.8;
  function blendColors(m) {
    for (let i = 0; i < NC; i++) {
      const k = i * 3;
      const r = (RGB_R[k] + (RGB_W[k] - RGB_R[k]) * m) | 0;
      const g = (RGB_R[k + 1] + (RGB_W[k + 1] - RGB_R[k + 1]) * m) | 0;
      const b = (RGB_R[k + 2] + (RGB_W[k + 2] - RGB_R[k + 2]) * m) | 0;
      COL_RGB[i] = (r | (g << 8) | (b << 16)) >>> 0;
    }
    moodShown = m;
  }
  const colStr = (i) => { const c = COL_RGB[i]; return `rgb(${c & 255},${(c >> 8) & 255},${(c >> 16) & 255})`; };
  blendColors(0);
  let glyphs = [], gw = 0, gh = 0, img = null, buf32 = null, bw = 0, bh = 0;
  function buildGlyphs(fs, dpr) {
    gw = Math.ceil(cw * dpr) + 4;
    gh = Math.ceil(chH * dpr) + 4;
    const gc = document.createElement('canvas');
    gc.width = gw; gc.height = gh;
    const g = gc.getContext('2d', { willReadFrequently: true });
    g.font = `${fs * dpr}px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#fff';
    glyphs = [];
    for (const ch of CHARSET) {
      g.clearRect(0, 0, gw, gh);
      g.fillText(ch, gw / 2, gh / 2);
      const d = g.getImageData(0, 0, gw, gh).data;
      const dx = [], dy = [], al = [];
      for (let y = 0; y < gh; y++) {
        for (let x = 0; x < gw; x++) {
          const a = d[(y * gw + x) * 4 + 3];
          if (a > 10) { dx.push(x); dy.push(y); al.push(a); }
        }
      }
      glyphs.push({ dx: Int16Array.from(dx), dy: Int16Array.from(dy), a: Uint8Array.from(al) });
    }
  }

  // ---------- the rose ----------
  const HS = 1.35; // the head's size relative to the stem
  const NP = 30; // petals
  const GOLDEN = Math.PI * (3 - Math.sqrt(5)); // 137.5°
  const PETALS = [];
  for (let k = 0; k < NP; k++) {
    const u = k / (NP - 1); // 0 = innermost, 1 = outermost
    PETALS.push({
      u,
      phi: k * GOLDEN + rr(-0.08, 0.08),
      rb: lerp(0.04, 0.18, u), y0: lerp(0.02, -0.07, u),
      // closed bud: upright, bulging, tips curving in
      budL: lerp(0.5, 0.74, u), budTh: lerp(0.04, 0.32, u), budCurl: -lerp(0.12, 0.5, u), budHw: lerp(1.5, 1.05, u),
      // open: inner petals stay a cupped heart, outer ones open wide and roll back
      // (the inner petals lean in over a tight heart, the middle ones make the cup,
      //  the outer ones flare and roll back)
      L: lerp(0.45, 0.8, u) * rr(0.95, 1.05),
      th: lerp(0.18, 0.42, Math.pow(u, 1.5)) + rr(-0.04, 0.04),
      curl: lerp(-0.35, 0.68, Math.pow(u, 1.6)) * rr(0.92, 1.05),
      hw: lerp(1.35, 0.92, u) * rr(0.95, 1.05),
      roll: lerp(0.02, 0.1, u),
      tone: rr(0.84, 1.08), // each petal a slightly different red, so they read apart
      ph: rr(0, 6.28), t0: 0,
    });
  }
  const SEPALS = [];
  for (let k = 0; k < 5; k++) SEPALS.push({ phi: (k / 5) * Math.PI * 2 + rr(-0.15, 0.15) + 0.3, len: rr(0.3, 0.38), ph: rr(0, 6.28) });
  const LEAVES = [
    { y: -1.05, phi: rr(-0.4, 0.2), size: 1.0, at: 1.0 },
    { y: -1.85, phi: Math.PI + rr(-0.3, 0.3), size: 1.12, at: 0.6 },
  ];
  const THORNS = [];
  for (let i = 0; i < 7; i++) THORNS.push({ y: -0.55 - i * 0.42 + rr(-0.1, 0.1), phi: rr(0, Math.PI * 2), len: rr(0.07, 0.1) });

  // timeline (seconds after she clicks)
  const GROW = 3.2; // the stem rises
  const SEPALS_AT = 2.5, SEPALS_DUR = 1.9; // the green sepals peel back from the bud
  const PETALS_AT = 3.3, PETAL_SPREAD = 2.7, PETAL_DUR = 2.9; // outer petals loosen first, inner ones last
  PETALS.forEach((p) => { p.t0 = PETALS_AT + Math.pow(1 - p.u, 1.1) * PETAL_SPREAD + rr(0, 0.12); });
  const DONE_AT = PETALS_AT + PETAL_SPREAD + PETAL_DUR;

  // ---------- state ----------
  let W, H, cw, chH, cols, rows;
  let chars, cidx, zbuf;
  let stars = [], grass = [], drift = [], castle = [], moonCells = [];
  let baseS = 100, S = 100, cx = 0, cy = 0, stemLen = 6, headY = 0;
  const D = 7; // camera distance
  let zoom = 1, zoomTarget = 1, yaw = 0.6, pitch = 0.6, yawVel = 0;
  let dragging = false, dragMoved = 0, lastPX = 0, lastPY = 0, lastPT = 0;
  let pointer = null;
  let tapAt = -10; // time of the last tap, drives the tremble
  let tremble = 0;
  let Lx = 0, Ly = 0, Lz = -1, Hx = 0, Hy = 0, Hz = -1;
  let startTime = null, lastFrame = 0, bloomFired = false, interacted = false;
  let bokeh = [], glow1, glow2, g1ctx, g2ctx, bgCanvas, dpr = 1, cellX, cellY;
  // adaptive quality: fewer samples per petal if a frame takes too long
  let Q = 1, workEMA = 8, minFrameMs = 1000 / 45, paused = false;
  let burstAt = -100, burstFired = false;

  // golden glimmers drifting in the air around the rose (in its own 3D space)
  const motes = [];
  function resetMote(m, anywhere) {
    const a = Math.random() * Math.PI * 2, r = 0.8 + Math.random() * 2.2;
    m.x = Math.cos(a) * r; m.z = Math.sin(a) * r;
    m.y = anywhere ? rand(-0.6, 3.0) : -0.6;
    m.vx = rand(-0.04, 0.04); m.vy = rand(0.03, 0.09); m.vz = rand(-0.04, 0.04);
    m.ph = rand(0, 6.28); m.life = Infinity; m.burst = false;
  }
  for (let i = 0; i < 40; i++) { const m = {}; resetMote(m, true); motes.push(m); }

  // ---------- rotation (yaw, then a little sway, then tilt) ----------
  let M00, M01, M02, M10, M11, M12, M20, M21, M22;
  function setRot(yw, pt, rl) {
    const ca = Math.cos(yw), sa = Math.sin(yw), cb = Math.cos(pt), sb = Math.sin(pt), cc = Math.cos(rl), sc = Math.sin(rl);
    const R = (x, y, z) => {
      const x1 = x * ca + z * sa, z1 = -x * sa + z * ca;
      const x2 = x1 * cc - y * sc, y2 = x1 * sc + y * cc;
      return [x2, y2 * cb + z1 * sb, -y2 * sb + z1 * cb];
    };
    const ex = R(1, 0, 0), ey = R(0, 1, 0), ez = R(0, 0, 1);
    M00 = ex[0]; M10 = ex[1]; M20 = ex[2];
    M01 = ey[0]; M11 = ey[1]; M21 = ey[2];
    M02 = ez[0]; M12 = ez[1]; M22 = ez[2];
  }
  const fog = (z) => (z < -2 ? 1 : Math.max(0.4, Math.min(1, 0.86 - z * 0.15)));

  // ---------- rasterising ----------
  function put(sx, sy, z, ch, ci) {
    if (sx < -cw || sy < -chH) return;
    const c = (sx / cw + 0.5) | 0, r = (sy / chH + 0.5) | 0;
    if (c >= cols || r >= rows) return;
    const i = r * cols + c;
    if (z < zbuf[i]) { zbuf[i] = z; chars[i] = GI[ch]; cidx[i] = ci; }
  }

  // a lit point on a surface (petal, sepal, leaf, stem)
  function surf(px, py, pz, nx, ny, nz, p, gain, velvet) {
    const vx = M00 * px + M01 * py + M02 * pz;
    const vy = M10 * px + M11 * py + M12 * pz + headY;
    const vz = M20 * px + M21 * py + M22 * pz;
    let wx = M00 * nx + M01 * ny + M02 * nz;
    let wy = M10 * nx + M11 * ny + M12 * nz;
    let wz = M20 * nx + M21 * ny + M22 * nz;
    const wl = Math.hypot(wx, wy, wz) || 1;
    wx /= wl; wy /= wl; wz /= wl;
    if (wz > 0) { wx = -wx; wy = -wy; wz = -wz; } // the side facing us
    const ndl = wx * Lx + wy * Ly + wz * Lz;
    const diff = ndl > 0 ? ndl : 0;
    const through = ndl < 0 ? -ndl * 0.3 : 0; // light shining through the thin petal
    const nh = wx * Hx + wy * Hy + wz * Hz;
    let spec = 0;
    if (nh > 0) { const h2 = nh * nh, h4 = h2 * h2, h8 = h4 * h4; spec = h8 * h8 * 0.28; } // nh^16, soft: petals are velvet
    const edge = 1 + wz; // 0 facing us, 1 edge-on
    const rim = edge * edge * (velvet || 0.12); // velvet glows at grazing angles
    const fg = fog(vz);
    const l = clamp01((0.14 + diff * 0.86 + through) * gain * fg + (spec * gain + rim) * fg);
    const k = D / (D + vz);
    put(cx + vx * S * k, cy - vy * S * k, vz, RAMP[(l * (RAMP.length - 1) + 0.5) | 0], p.base + ((l * (p.n - 1) + 0.5) | 0));
  }

  // a point on a thin strand (thorn, petiole): character follows its direction
  function strand(px, py, pz, dx, dy, dz, p, gain, bias) {
    const vx = M00 * px + M01 * py + M02 * pz;
    const vy = M10 * px + M11 * py + M12 * pz + headY;
    const vz = M20 * px + M21 * py + M22 * pz;
    const tx = M00 * dx + M01 * dy + M02 * dz;
    const ty = M10 * dx + M11 * dy + M12 * dz;
    const tl = tx * Lx + ty * Ly + (M20 * dx + M21 * dy + M22 * dz) * Lz;
    const fg = fog(vz);
    const l = clamp01((0.3 + 0.6 * Math.sqrt(Math.max(0, 1 - tl * tl))) * gain * fg);
    let ch;
    if (tx * tx + ty * ty < 0.05) ch = '.';
    else {
      let deg = (Math.atan2(ty, tx) * 180) / Math.PI;
      deg = ((deg % 180) + 180) % 180;
      ch = deg < 22.5 || deg >= 157.5 ? '-' : deg < 67.5 ? '/' : deg < 112.5 ? '|' : '\\';
    }
    const k = D / (D + vz);
    put(cx + vx * S * k, cy - vy * S * k, vz - bias, ch, p.base + ((l * (p.n - 1) + 0.5) | 0));
  }

  // ---------- the parts ----------
  const stemBend = (y) => 0.1 * Math.sin(-y * 0.42) * Math.min(1, -y / 3);

  function drawStem() {
    const len = stemLen * 1.6;
    const n = Math.ceil((len * S * Q) / (chH * 0.45));
    const ringN = Q < 0.75 ? 6 : 8;
    for (let i = 0; i <= n; i++) {
      const y = -0.1 - (len * i) / n;
      const bend = stemBend(y);
      const rad = 0.05 + 0.012 * Math.min(1, -y / len);
      for (let k = 0; k < ringN; k++) {
        const a = (k / ringN) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        surf(bend + ca * rad, y, sa * rad, ca, 0, sa, STEM, 0.9);
      }
    }
    // thorns: short, hooked a little downward
    for (const th of THORNS) {
      if (th.y < -len) continue;
      const ca = Math.cos(th.phi), sa = Math.sin(th.phi);
      const bx = stemBend(th.y) + ca * 0.055, bz = sa * 0.055;
      const n2 = 5;
      for (let i = 0; i <= n2; i++) {
        const s = i / n2;
        const d = norm([ca, -0.35 - 0.5 * s, sa]);
        strand(bx + ca * th.len * s, th.y - th.len * (0.2 * s + 0.35 * s * s), bz + sa * th.len * s, d[0], d[1], d[2], THORN, 0.9 - 0.3 * s, 0.01);
      }
    }
  }

  // a flat-ish blade (sepal or leaflet) along a curving midrib
  function blade(x0, y0, z0, dir, side, L, Wd, bendDown, fold, serr, p, gain, sc) {
    const n = Math.max(6, Math.ceil((L * S * sc * Q) / (chH * 0.5)));
    let [dx, dy, dz] = dir;
    let x = x0, y = y0, z = z0;
    for (let i = 1; i <= n; i++) {
      const s = i / n;
      // the midrib droops as it goes
      const d = norm([dx, dy - bendDown * s, dz]);
      x += (d[0] * L) / n; y += (d[1] * L) / n; z += (d[2] * L) / n;
      const nrm = norm(cross(d, side));
      let wid = Wd * Math.pow(Math.sin(Math.PI * Math.min(1, s * 0.92 + 0.08)), 0.8);
      if (serr) wid *= 1 + 0.12 * (((s * 9) % 1) - 0.5); // saw-toothed edge
      const m = Math.max(1, Math.ceil((wid * S * sc * Q) / (cw * 0.55)));
      for (let j = -m; j <= m; j++) {
        const q = j / m;
        const up = fold * wid * Math.abs(q); // a soft V along the midrib
        const ex = x + side[0] * wid * q + nrm[0] * up, ey = y + side[1] * wid * q + nrm[1] * up, ez = z + side[2] * wid * q + nrm[2] * up;
        const nn = norm([nrm[0] - side[0] * fold * Math.sign(q), nrm[1] - side[1] * fold * Math.sign(q), nrm[2] - side[2] * fold * Math.sign(q)]);
        surf(ex * sc, ey * sc, ez * sc, nn[0], nn[1], nn[2], p, gain * (0.85 + 0.25 * s), 0.1);
      }
    }
  }

  function drawLeaves(T) {
    for (const lf of LEAVES) {
      const open = reduceMotion ? 1 : EASE_OUT(clamp01((T - lf.at) / 2.2));
      if (open <= 0.01) continue;
      const ca = Math.cos(lf.phi), sa = Math.sin(lf.phi);
      const sz = lf.size * (0.3 + 0.7 * open);
      // petiole
      const pd = norm([ca, lerp(1.6, 0.55, open), sa]);
      const pl = 0.42 * sz;
      const bx = stemBend(lf.y) + ca * 0.05, bz = sa * 0.05;
      const pn = Math.max(4, Math.ceil((pl * S) / 2));
      for (let i = 1; i <= pn; i++) {
        const s = i / pn;
        strand(bx + pd[0] * pl * s, lf.y + pd[1] * pl * s, bz + pd[2] * pl * s, pd[0], pd[1], pd[2], STEM, 0.8, 0);
      }
      // three leaflets: one at the tip, a pair halfway along
      const tip = [bx + pd[0] * pl, lf.y + pd[1] * pl, bz + pd[2] * pl];
      const mid = [bx + pd[0] * pl * 0.55, lf.y + pd[1] * pl * 0.55, bz + pd[2] * pl * 0.55];
      const side0 = norm(cross(pd, [0, 1, 0]));
      const flat = lerp(0.9, 0.2, open); // folded up while young, then spread
      blade(tip[0], tip[1], tip[2], pd, side0, 0.5 * sz, 0.17 * sz, 0.5 * open, flat, true, LEAF, 0.95, 1);
      for (const sg of [-1, 1]) {
        const a = lf.phi + sg * lerp(0.4, 1.05, open);
        const d = norm([Math.cos(a), 0.25, Math.sin(a)]);
        const sd = norm(cross(d, [0, 1, 0]));
        blade(mid[0], mid[1], mid[2], d, sd, 0.38 * sz, 0.13 * sz, 0.6 * open, flat, true, LEAF, 0.9, 1);
      }
    }
  }

  // the green hip under the petals, and its five sepals
  function drawCalyx(T, hs) {
    const sc = hs * HS;
    const rings = Math.max(5, Math.ceil((0.3 * S * sc) / (chH * 0.5)));
    const ringN = Math.max(8, Math.ceil((0.9 * S * sc * Q) / cw));
    for (let i = 0; i <= rings; i++) {
      const s = i / rings; // bottom -> top
      const y = -0.3 + 0.28 * s;
      const r = 0.035 + 0.11 * Math.sin(Math.PI * (0.15 + 0.7 * s));
      const slope = 0.11 * Math.PI * 0.7 * Math.cos(Math.PI * (0.15 + 0.7 * s)) / 0.28;
      for (let k = 0; k < ringN; k++) {
        const a = (k / ringN) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        surf(ca * r * sc, y * sc, sa * r * sc, ca, -slope, sa, STEM, 0.85);
      }
    }
    const open = reduceMotion ? 1 : EASE_IN_OUT(clamp01((T - SEPALS_AT) / SEPALS_DUR));
    for (const sp of SEPALS) {
      const ca = Math.cos(sp.phi), sa = Math.sin(sp.phi);
      const el = lerp(1.32, -0.55, open); // hugging the bud -> folded back
      const dir = [Math.cos(el) * ca, Math.sin(el), Math.cos(el) * sa];
      const side = [-sa, 0, ca];
      blade(ca * 0.12, -0.03, sa * 0.12, dir, side, sp.len, 0.055, 0.9 * open, 0.15, false, STEM, 0.8, sc);
    }
  }

  const GRID = new Float32Array(64 * 64 * 3);
  const SV = new Float32Array(64); // shade per row
  function drawPetal(p, T, t, hs) {
    const o = reduceMotion ? 1 : EASE_OUT(clamp01((T - p.t0) / PETAL_DUR));
    const sc = hs * HS;
    const L = lerp(p.budL, p.L, o), th0 = lerp(p.budTh, p.th, o), curl = lerp(p.budCurl, p.curl, o);
    const hwMax = lerp(p.budHw, p.hw, o), roll = p.roll * o;
    const breathe = reduceMotion ? 0 : 1;

    const reach = (p.rb + L * 0.9) * sc;
    const ns = Math.min(46, Math.max(6, Math.ceil((L * S * sc * Q) / (chH * 0.5))));
    const nq = Math.min(60, Math.max(4, Math.ceil((reach * 2 * hwMax * S * Q) / (cw * 0.6))));
    const nq1 = nq + 1;

    // build the petal as a grid: walk up its profile, sweep across it around the axis
    let R = p.rb, Y = p.y0;
    for (let i = 0; i <= ns; i++) {
      const s = i / ns;
      if (i > 0) {
        const th = th0 + curl * Math.pow(s, 2.2);
        R += (Math.sin(th) * L) / ns;
        Y += (Math.cos(th) * L) / ns;
        if (R < 0.012) R = 0.012;
      }
      // broad, rounded petal: narrow at the base, widest high up, softly rounded top
      const hw = hwMax * (0.32 + 0.68 * Math.sin(Math.min(1, s / 0.7) * Math.PI / 2)) * Math.sqrt(1 - 0.55 * smooth(0.82, 1, s));
      const flutter = breathe * 0.006 * Math.sin(t * 1.5 + p.ph + s * 4) * s + tremble * 0.025 * Math.sin(t * 38 + p.ph + s * 6) * s;
      SV[i] = (0.72 + 0.28 * smooth(0, 0.4, s)); // deep shadow down in the heart of the rose
      for (let j = 0; j <= nq; j++) {
        const q = (j / nq) * 2 - 1, q2 = q * q, q4 = q2 * q2;
        const a = p.phi + q * hw;
        // the edges roll outward and down, more toward the top
        const dR = roll * q4 * smooth(0.25, 1, s) * (1 + 0.6 * s) + flutter;
        const wav = o * 0.008 * q2 * Math.sin(q * 9 + p.ph + s * 5); // a slight ripple
        const rr_ = R + dR + wav;
        const v = (i * nq1 + j) * 3;
        GRID[v] = Math.cos(a) * rr_ * sc;
        GRID[v + 1] = (Y - 0.45 * dR) * sc;
        GRID[v + 2] = Math.sin(a) * rr_ * sc;
      }
    }

    // shade every grid point with a normal taken from its neighbours
    const gainBase = lerp(0.6, 0.66, p.u) * (0.6 + 0.4 * o) * p.tone;
    for (let i = 0; i <= ns; i++) {
      const i0 = i > 0 ? i - 1 : i, i1 = i < ns ? i + 1 : i;
      const s = i / ns;
      for (let j = 0; j <= nq; j++) {
        const j0 = j > 0 ? j - 1 : j, j1 = j < nq ? j + 1 : j;
        const a0 = (i0 * nq1 + j) * 3, a1 = (i1 * nq1 + j) * 3;
        const b0 = (i * nq1 + j0) * 3, b1 = (i * nq1 + j1) * 3;
        const ux = GRID[a1] - GRID[a0], uy = GRID[a1 + 1] - GRID[a0 + 1], uz = GRID[a1 + 2] - GRID[a0 + 2];
        const vx = GRID[b1] - GRID[b0], vy = GRID[b1 + 1] - GRID[b0 + 1], vz = GRID[b1 + 2] - GRID[b0 + 2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const q = (j / nq) * 2 - 1, q2 = q * q;
        // edges and the rolled lip are thinner and catch more light
        // and the curled lip of every petal glows, so the spiral reads like a drawn rose
        const tone = SV[i] * (0.86 + 0.3 * s) * (1 + 0.18 * q2 * q2 * s) * (1 + 0.75 * smooth(0.86, 1, s));
        const v = (i * nq1 + j) * 3;
        surf(GRID[v], GRID[v + 1], GRID[v + 2], nx, ny, nz, PETAL, gainBase * tone, 0.1 + 0.06 * p.u);
      }
    }
  }

  // ---------- scene ----------
  function resize() {
    // 1.5x is plenty for 8px characters and keeps the pixel work down on retina screens
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const fs = W < 600 ? 7 : W < 1100 ? 7.5 : 8;
    ctx.font = `${fs}px ${FONT}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    cw = ctx.measureText('M').width;
    chH = Math.round(fs * 1.16 * 10) / 10;
    cols = Math.ceil(W / cw) + 1;
    rows = Math.ceil(H / chH) + 1;
    chars = new Uint8Array(cols * rows);
    cidx = new Uint16Array(cols * rows);
    zbuf = new Float32Array(cols * rows);
    // where each cell's glyph lands in device pixels
    cellX = new Int32Array(cols);
    cellY = new Int32Array(rows);
    buildGlyphs(fs, dpr);
    for (let c = 0; c < cols; c++) cellX[c] = Math.round(c * cw * dpr) - (gw >> 1);
    for (let r = 0; r < rows; r++) cellY[r] = Math.round(r * chH * dpr) - (gh >> 1);
    bw = canvas.width; bh = canvas.height;
    img = ctx.createImageData(bw, bh);
    buf32 = new Uint32Array(img.data.buffer);

    // close-up framing: the rose fills the middle of the screen
    baseS = Math.min(H * 0.2, W * 0.24);
    cx = W / 2;
    cy = H * 0.6;
    stemLen = (H - cy) / baseS + 1;
    if (!pointer) pointer = { x: W * 0.25, y: H * 0.15 };

    // out-of-focus lights: other roses far behind, like a macro photo
    bokeh = [];
    const scale = Math.max(0.6, Math.min(1.4, W / 1000));
    for (let i = 0; i < 18; i++) {
      const gold = Math.random() < 0.18;
      const b = {
        x: rand(0, W), y: rand(H * 0.12, H * 0.98), r: rand(22, 120) * scale,
        a: rand(0.035, 0.1) / 0.1, depth: rand(0.25, 1), ph: rand(0, 6.28),
      };
      // pre-render each soft light once; per frame it is just a drawImage
      const hue = gold ? rand(30, 42) : rand(346, 360) % 360, sat = gold ? 80 : 75;
      const sz = Math.ceil(b.r * 2);
      const sprite = (h, s, l) => {
        const c = document.createElement('canvas');
        c.width = c.height = sz;
        const sx = c.getContext('2d');
        const gr = sx.createRadialGradient(sz / 2, sz / 2, 0, sz / 2, sz / 2, sz / 2);
        gr.addColorStop(0, `hsla(${h},${s}%,${l + 5}%,0.1)`);
        gr.addColorStop(0.7, `hsla(${h},${s}%,${l}%,0.075)`);
        gr.addColorStop(1, `hsla(${h},${s}%,${l - 5}%,0)`);
        sx.fillStyle = gr;
        sx.fillRect(0, 0, sz, sz);
        return c;
      };
      b.sprite = sprite(hue, sat, 50);
      b.spriteW = sprite(215, 10, gold ? 60 : 45); // the white mood: pale silver lights
      bokeh.push(b);
    }

    // the night sky gradient, pre-rendered
    bgCanvas = document.createElement('canvas');
    bgCanvas.width = canvas.width;
    bgCanvas.height = canvas.height;
    const bx = bgCanvas.getContext('2d');
    const bgG = bx.createLinearGradient(0, 0, 0, bgCanvas.height);
    bgG.addColorStop(0, '#05030a');
    bgG.addColorStop(0.6, '#0d0711');
    bgG.addColorStop(1, '#0a0508');
    bx.fillStyle = bgG;
    bx.fillRect(0, 0, bgCanvas.width, bgCanvas.height);

    // glow buffers (downscaled copies of the frame, blurred by scaling)
    glow1 = document.createElement('canvas');
    glow1.width = Math.max(1, Math.ceil(canvas.width / 5));
    glow1.height = Math.max(1, Math.ceil(canvas.height / 5));
    glow2 = document.createElement('canvas');
    glow2.width = Math.max(1, Math.ceil(canvas.width / 14));
    glow2.height = Math.max(1, Math.ceil(canvas.height / 14));
    g1ctx = glow1.getContext('2d');
    g2ctx = glow2.getContext('2d');
    g1ctx.imageSmoothingQuality = g2ctx.imageSmoothingQuality = 'high';

    stars = [];
    const nStars = Math.floor(cols * rows * 0.0035);
    for (let i = 0; i < nStars; i++) {
      stars.push({
        c: (Math.random() * cols) | 0, r: (Math.random() * rows * 0.85) | 0,
        ch: pick(['.', '.', '.', '·', '+', '*', "'"]), ph: rand(0, 6.28), sp: rand(0.4, 1.8),
      });
    }
    grass = [];
    const top = Math.floor(rows * 0.88);
    for (let r = top; r < rows; r++) {
      const depth = (r - top) / (rows - top);
      for (let c = 0; c < cols; c++) {
        if (Math.random() > 0.08 + 0.4 * depth) continue;
        const bl = Math.random() < 0.55;
        grass.push({ c, r, depth, blade: bl, ch: bl ? pick(['|', "'", '"', ',']) : pick(['.', ',', '`', "'"]) });
      }
    }
    buildCastle(top);
  }

  // ---------- the castle and the moon ----------
  // A castle on a hill, far behind the rose: the home we're building. Every
  // window is lit, and the highest one, at the top of the tallest tower, never
  // flickers - the light that's always kept on for her. Built once per resize.
  function buildCastle(grassTop) {
    const rnd = mulberry32(1105);
    const narrow = W < 700;
    const w = Math.round(narrow ? Math.min(cols * 0.66, 110) : Math.min(cols * 0.34, 130));
    const x0 = narrow ? cols - w - 1 : Math.round(cols * 0.6);
    const B = Math.min(grassTop - 2, Math.floor(rows * 0.83)); // the castle stands on this row
    const map = new Map();
    const set = (c, r, ch, kind, lv, ph = 0) => {
      if (c < 0 || r < 0 || c >= cols || r >= rows) return;
      map.set(r * cols + c, { i: r * cols + c, ch, kind, lv, ph });
    };
    const odd = (n) => (n | 1);
    const snap6 = (n) => Math.max(10, Math.round((n - 4) / 6) * 6 + 4); // crenellations close neatly

    // a block of stone: brick courses, lit from the moon on the left
    // (dim < 1 for the towers further back)
    function block(left, wd, top, bottom, crenel, dim = 1) {
      for (let r = top; r <= bottom; r++) {
        for (let c = left; c < left + wd; c++) {
          const k = c - left, rr = r - top;
          const lit = 1 - 0.55 * (k / Math.max(1, wd - 1));
          if (k === 0) set(c, r, '|', 'stone', 0.62 * dim);
          else if (k === wd - 1) set(c, r, '|', 'stone', 0.3 * dim);
          else set(c, r, (k + ((rr & 1) ? 3 : 0)) % 6 === 0 ? '|' : '_', 'stone', (0.16 + 0.2 * lit) * (0.8 + 0.2 * rnd()) * dim);
        }
      }
      if (crenel) {
        for (let k = 0; k < wd; k++) {
          const c = left + k, m = k % 6, lit = (0.65 - 0.3 * (k / wd)) * dim;
          if (m === 1 || m === 2) set(c, top - 2, '_', 'stone', lit);
          if (m === 0 || m === 3) set(c, top - 1, '|', 'stone', lit);
          else if (m === 4 || m === 5) set(c, top - 1, '_', 'stone', lit * 0.8);
          else set(c, top - 1, ' ', 'stone', 0);
        }
      }
    }
    // a pointed roof of tiles; flag: 'heart' (the tallest spire) or 'pennant'
    function roof(xc, half, base, flag, dim = 1) {
      let r = base;
      for (let h = half + 1; h > 0; h--, r--) {
        set(xc - h, r, '/', 'stone', 0.62 * dim);
        set(xc + h, r, '\\', 'stone', 0.32 * dim);
        for (let c = xc - h + 1; c < xc + h; c++) {
          set(c, r, (c + r) % 2 ? ':' : '.', 'stone', (0.12 + 0.16 * (1 - (c - xc + h) / (2 * h))) * dim);
        }
      }
      set(xc, r, '^', 'stone', 0.6 * dim);
      if (flag === 'heart') {
        for (let k = 1; k <= 3; k++) set(xc, r - k, '|', 'stone', 0.5);
        set(xc + 1, r - 3, '~', 'flag', 0.8, 1);
        set(xc + 2, r - 3, '<', 'flag', 1);
        set(xc + 3, r - 3, '3', 'flag', 1);
      } else if (flag === 'pennant') {
        for (let k = 1; k <= 2; k++) set(xc, r - k, '|', 'stone', 0.45 * dim);
        set(xc + 1, r - 2, '>', 'flag', 0.55 * dim, 2);
      }
      return r;
    }
    // a jutting parapet of corbels under a roof: |v v v v|
    function corbels(xc, half, row, dim = 1) {
      set(xc - half - 1, row, '\\', 'stone', 0.55 * dim);
      set(xc + half + 1, row, '/', 'stone', 0.3 * dim);
      for (let c = xc - half; c <= xc + half; c++) set(c, row, (c - xc) % 2 ? 'v' : '_', 'stone', 0.32 * dim);
      set(xc - half - 1, row - 1, '|', 'stone', 0.6 * dim);
      set(xc + half + 1, row - 1, '|', 'stone', 0.3 * dim);
      for (let c = xc - half; c <= xc + half; c++) set(c, row - 1, (c - xc) % 3 ? '_' : '|', 'stone', 0.3 * dim);
    }
    const win = (c, r, light) => set(c, r, 'n', light ? 'light' : 'win', 1, rnd() * 6.28);
    const slit = (c, r) => set(c, r, '+', 'stone', 0.1); // arrow slits, dark

    const u = w / 120; // 1 at full size
    const wallL = x0 + Math.round(w * 0.1), wallW = snap6(w * 0.8);
    const wallTop = B - Math.round(13 * u);
    const kw = snap6(w * 0.3), kL = x0 + Math.round(w * 0.5 - kw / 2), sc = kL + (kw >> 1);

    // two towers further back, dimmer, peeking over the wall
    const bw = odd(Math.round(9 * u)), bh = bw >> 1;
    for (const [fx, ft] of [[0.29, 30], [0.71, 28]]) {
      const xc = x0 + Math.round(w * fx), top = B - Math.round(ft * u);
      block(xc - bh, bw, top, wallTop - 1, false, 0.5);
      roof(xc, bh, top - 1, 'pennant', 0.55);
      win(xc, top + Math.max(2, Math.round(3 * u)), false);
    }

    // the curtain wall, with a row of small windows and arrow slits
    block(wallL, wallW, wallTop, B, true);
    const step = Math.max(6, Math.round(9 * u));
    for (let c = wallL + step; c < wallL + wallW - 4; c += step) {
      win(c, wallTop + Math.max(3, Math.round(4 * u)), false);
      if (wallTop + Math.round(9 * u) < B - 1) slit(c + (step >> 1), wallTop + Math.round(8 * u));
    }

    // side towers: corbelled tops, pointed roofs, pennants, windows and slits
    const tw = odd(Math.round(13 * u)), half = tw >> 1;
    const towers = [
      { xc: wallL, top: B - Math.round(24 * u) },
      { xc: wallL + wallW - 1, top: B - Math.round(27 * u) },
    ];
    for (const t of towers) {
      block(t.xc - half, tw, t.top, B, false);
      corbels(t.xc, half, t.top, 1);
      roof(t.xc, half + 1, t.top - 2, 'pennant');
      let k = 0;
      for (let r = t.top + 3; r < B - 3; r += Math.max(4, Math.round(6 * u)), k++) {
        if (k % 2 === 0) win(t.xc, r, false);
        else slit(t.xc, r);
      }
    }

    // the keep in the middle, with little turrets on its corners
    const kTop = B - Math.round(33 * u);
    block(kL, kw, kTop, B, true);
    const kWinRow = kTop + Math.max(3, Math.round(5 * u));
    for (let k = 1; k <= 3; k++) win(kL + Math.round((kw * k) / 4), kWinRow, false);
    for (const xc of [kL, kL + kw - 1]) {
      const tH = Math.max(3, Math.round(5 * u));
      block(xc - 2, 5, kTop - 1, kTop - 1 + tH, false);
      set(xc - 1, kTop + tH, '\\', 'stone', 0.5); set(xc, kTop + tH, 'v', 'stone', 0.35); set(xc + 1, kTop + tH, '/', 'stone', 0.3);
      roof(xc, 2, kTop - 2, null);
      slit(xc, kTop + 1);
    }

    // the gate, with a torch either side and a path down the hill
    const gw2 = Math.max(2, Math.round(3 * u)), gTop = B - Math.max(4, Math.round(7 * u));
    for (let c = sc - gw2 + 1; c < sc + gw2; c++) set(c, gTop, '_', 'stone', 0.5);
    for (let r = gTop + 1; r <= B; r++) {
      const arch = r === gTop + 1;
      set(sc - gw2, r, arch ? '/' : '|', 'stone', 0.55);
      set(sc + gw2, r, arch ? '\\' : '|', 'stone', 0.3);
      for (let c = sc - gw2 + 1; c < sc + gw2; c++) set(c, r, (c + r) % 2 ? '#' : ' ', 'stone', 0.1);
    }
    set(sc - gw2 - 2, gTop + 1, '*', 'torch', 1, rnd() * 6.28);
    set(sc + gw2 + 2, gTop + 1, '*', 'torch', 1, rnd() * 6.28);
    set(sc - gw2 - 2, gTop + 2, '|', 'stone', 0.4);
    set(sc + gw2 + 2, gTop + 2, '|', 'stone', 0.3);

    // a rose window above the gate - the castle's heart is a rose too
    const rwRow = Math.round((kWinRow + gTop) / 2);
    if (kw >= 10 && gTop - kWinRow >= 6) {
      const RW = [' .-. ', '(@@@)', " '-' "];
      for (let y = 0; y < 3; y++) {
        for (let x = 0; x < 5; x++) {
          const chr = RW[y][x];
          if (chr === ' ') continue;
          set(sc - 2 + x, rwRow - 1 + y, chr, chr === '@' ? 'rose' : 'stone', chr === '@' ? 1 : 0.6, x * 0.7);
        }
      }
    }

    // the tallest spire, with a balcony and the light that's always on
    const sw = odd(Math.round(9 * u)), sh = sw >> 1;
    const sTop = kTop - 2 - Math.round(10 * u);
    block(sc - sh, sw, sTop, kTop - 3, false);
    corbels(sc, sh, sTop, 1);
    roof(sc, sh + 1, sTop - 2, 'heart');
    const lRow = sTop + Math.max(2, Math.round(3 * u));
    win(sc, lRow, true);
    for (let c = sc - 2; c <= sc + 2; c++) set(c, lRow + 1, c === sc - 2 || c === sc + 2 ? '|' : '=', 'stone', 0.55);

    // ivy with tiny roses, climbing the walls from the ground
    const vines = narrow ? 3 : 6;
    for (let v = 0; v < vines; v++) {
      let c = Math.round(wallL - half + rnd() * (wallW + tw));
      if (Math.abs(c - sc) <= gw2 + 3) c += gw2 + 5; // not over the gate
      const height = Math.round((5 + rnd() * 9) * Math.max(0.6, u));
      for (let r = B; r > B - height; r--) {
        c += rnd() < 0.3 ? -1 : rnd() < 0.43 ? 1 : 0;
        if (!map.has(r * cols + c)) continue; // only on the stone
        const top = r === B - height + 1;
        if ((top && rnd() < 0.7) || rnd() < 0.08) set(c, r, '@', 'rose', 0.85, rnd() * 6.28);
        else set(c, r, rnd() < 0.5 ? '&' : '%', 'ivy', 0.35 + 0.3 * rnd());
        if (rnd() < 0.35 && map.has(r * cols + c + 1)) set(c + 1, r, rnd() < 0.5 ? '&' : '%', 'ivy', 0.25 + 0.2 * rnd());
      }
    }
    // the hill, falling away from the castle down into the grass
    const hc = x0 + w / 2, hw = w * 0.75;
    const ridgeAt = (c) => B + 1 + Math.round((grassTop - B) * smooth(0.45, 1, Math.abs((c - hc) / hw)));
    for (let c = Math.floor(hc - hw); c <= Math.ceil(hc + hw); c++) {
      const ridge = ridgeAt(c), slope = ridgeAt(c + 1) - ridgeAt(c - 1);
      if (!map.has(ridge * cols + c)) set(c, ridge, slope > 0 ? '\\' : slope < 0 ? '/' : '_', 'hill', 0.55);
      for (let r = ridge + 1; r < rows; r++) set(c, r, rnd() < 0.12 ? pick(['.', ',', "'"]) : ' ', 'hill', 0.25);
    }
    // a winding path from the gate down into the grass
    for (let r = B + 1, k = 0; r < Math.min(rows, grassTop + 4); r++, k++) {
      const pc = sc + Math.round(Math.sin(k * 0.55) * (1 + k * 0.6));
      const pw = gw2 - 1 + (k >> 1);
      set(pc - pw - 1, r, '/', 'hill', 0.5);
      set(pc + pw + 1, r, '\\', 'hill', 0.4);
      for (let c = pc - pw; c <= pc + pw; c++) set(c, r, (c + r) % 3 ? '.' : ':', 'path', 0.5);
    }
    castle = [...map.values()];

    // the moon, up on the left, lit from the side, with a few soft craters
    moonCells = [];
    // (high in the corner, clear of the title and the hint)
    const Rr = narrow ? 4 : Math.max(5, Math.min(8, Math.round(rows * 0.06)));
    const Rc = (Rr * chH) / cw;
    // (on a phone the title fills the top, so the moon sits in the right corner, over the castle)
    const mc = narrow ? Math.round(cols - Rc - 4) : Math.round(Math.max(Rc + 3, cols * 0.14));
    const mr = narrow ? Rr + 1 : Math.max(Rr + 2, Math.round(rows * 0.1));
    const craters = [];
    for (let k = 0; k < 7; k++) {
      const a = rnd() * 6.28, d = Math.sqrt(rnd()) * 0.7;
      craters.push([Math.cos(a) * d, Math.sin(a) * d, 0.1 + rnd() * 0.16]);
    }
    for (let r = mr - Rr - 1; r <= mr + Rr + 1; r++) {
      for (let c = Math.floor(mc - Rc - 1); c <= Math.ceil(mc + Rc + 1); c++) {
        if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
        const dx = (c - mc) / Rc, dy = (r - mr) / Rr, d2 = dx * dx + dy * dy;
        if (d2 > 1) continue;
        const nz = Math.sqrt(1 - d2);
        let l = clamp01(0.12 + 0.95 * (-dx * 0.5 - dy * 0.2 + nz * 0.84));
        for (const [qx, qy, qr] of craters) {
          const e = Math.hypot(dx - qx, dy - qy) / qr;
          if (e < 1) l *= 0.72 + 0.28 * e;
        }
        if (d2 > 0.82) l *= 0.85; // a soft limb
        moonCells.push({ i: r * cols + c, ch: RAMP[Math.min(RAMP.length - 1, (l * RAMP.length) | 0)], lv: l });
      }
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    if (paused) return;
    if (now - lastFrame < minFrameMs - 1) return;
    const dt = Math.min(0.1, (now - (lastFrame || now)) / 1000);
    lastFrame = now;
    const workStart = performance.now();
    const t = now / 1000;
    const T = startTime === null ? -1 : reduceMotion ? 1e6 : (now - startTime) / 1000;

    // motion
    if (!dragging) {
      yaw += yawVel * dt + (reduceMotion ? 0 : 0.09 * dt);
      yawVel *= Math.pow(0.06, dt);
    }
    const since = t - tapAt;
    tremble = reduceMotion ? 0 : Math.exp(-since * 3.2) * (since < 3 ? 1 : 0);
    zoom += (zoomTarget - zoom) * (1 - Math.exp(-dt * 7)); // lean in smoothly, not in steps
    S = baseS * zoom;

    // the mood (red rose / white rose) cross-fades over a couple of seconds
    mood = reduceMotion ? moodTarget : lerp(moodFrom, moodTarget, EASE_IN_OUT(clamp01((t - moodAt) / MOOD_DUR)));
    if (Math.abs(mood - moodShown) > 0.002 || (mood !== moodShown && (mood === 0 || mood === 1))) blendColors(mood);

    // light follows the pointer
    // (always partly from above, so the inside of the open cup catches light)
    const L = norm([(pointer.x - cx) / (S * 2.2), 0.55 - (pointer.y - (cy - S)) / (S * 3), -1.1]);
    Lx = L[0]; Ly = L[1]; Lz = L[2];
    const Hn = norm([Lx, Ly, Lz - 1]);
    Hx = Hn[0]; Hy = Hn[1]; Hz = Hn[2];

    zbuf.fill(Infinity);

    for (const s of stars) {
      const a = reduceMotion ? 0.6 : 0.5 + 0.5 * Math.sin(t * s.sp + s.ph);
      const i = s.r * cols + s.c;
      if (i < zbuf.length) { chars[i] = GI[s.ch]; cidx[i] = STAR.base + ((a * (STAR.n - 1)) | 0); zbuf[i] = 1e9; }
    }
    for (const g of grass) {
      const w = reduceMotion ? 0 : Math.sin(t * 0.9 + g.c * 0.12 + g.r * 0.05);
      const i = g.r * cols + g.c;
      chars[i] = GI[g.blade ? (w > 0.5 ? '/' : w < -0.5 ? '\\' : g.ch) : g.ch];
      cidx[i] = GRASS.base + ((g.depth * (GRASS.n - 1)) | 0);
      zbuf[i] = 1e8;
    }
    // the moon and the castle rise out of the dark once the rose starts growing
    if (T >= 0) {
      const vis = reduceMotion ? 1 : smooth(0.3, 3.6, T);
      for (const m of moonCells) {
        if (5e8 >= zbuf[m.i]) continue;
        chars[m.i] = GI[m.ch]; cidx[m.i] = MOON.base + ((m.lv * vis * (MOON.n - 1)) | 0); zbuf[m.i] = 5e8;
      }
      for (const k of castle) {
        if (2e8 >= zbuf[k.i]) continue;
        let ch = k.ch, ci;
        if (k.kind === 'win') {
          const f = reduceMotion ? 0.7 : 0.66 + 0.16 * Math.sin(t * 1.3 + k.ph) + 0.08 * Math.sin(t * 4.1 + k.ph * 2);
          ci = WINDOW.base + ((f * vis * (WINDOW.n - 1)) | 0);
        } else if (k.kind === 'light') {
          ci = WINDOW.base + ((vis * (WINDOW.n - 1)) | 0); // never flickers
        } else if (k.kind === 'flag') {
          if (k.ph === 1 && !reduceMotion) ch = Math.sin(t * 3) > 0 ? '~' : '-';
          ci = FLAG.base + ((k.lv * vis * (FLAG.n - 1)) | 0);
        } else if (k.kind === 'torch') {
          const f = reduceMotion ? 0.85 : 0.7 + 0.18 * Math.sin(t * 7 + k.ph) + 0.12 * Math.sin(t * 13.3 + k.ph * 3);
          if (!reduceMotion && Math.sin(t * 5.1 + k.ph) > 0.6) ch = '+';
          ci = WINDOW.base + ((clamp01(f) * vis * (WINDOW.n - 1)) | 0);
        } else if (k.kind === 'rose') {
          const f = reduceMotion ? 0.9 : 0.8 + 0.2 * Math.sin(t * 0.9 + k.ph);
          ci = FLAG.base + ((k.lv * f * vis * (FLAG.n - 1)) | 0);
        } else if (k.kind === 'ivy') {
          ci = LEAF.base + ((k.lv * vis * (LEAF.n - 1)) | 0);
        } else if (k.kind === 'path') {
          ci = CASTLE.base + ((k.lv * vis * (CASTLE.n - 1)) | 0);
        } else if (k.kind === 'hill') {
          if (ch === ' ' && vis < 0.5) continue;
          ci = GRASS.base + ((k.lv * vis * (GRASS.n - 1)) | 0);
        } else {
          if (ch === ' ' && vis < 0.5) continue;
          ci = CASTLE.base + ((k.lv * vis * (CASTLE.n - 1)) | 0);
        }
        chars[k.i] = GI[ch]; cidx[k.i] = ci; zbuf[k.i] = 2e8;
      }
    }

    let bloom = 0;
    if (T >= 0) {
      const g = reduceMotion ? 1 : EASE_OUT(clamp01(T / GROW));
      const hs = smooth(0.45, 1, g);
      headY = -(1 - g) * stemLen * 1.15;
      const sway = reduceMotion ? 0 : Math.sin(t * 0.55) * 0.025 + Math.sin(t * 1.3) * 0.008 + tremble * 0.02 * Math.sin(since * 22);
      setRot(yaw, pitch, sway);
      drawStem();
      drawLeaves(T);
      if (hs > 0.01) {
        drawCalyx(T, hs);
        for (const p of PETALS) drawPetal(p, T, t, hs);
      }
      bloom = reduceMotion ? 1 : clamp01((T - PETALS_AT) / (DONE_AT - PETALS_AT));

      // the moment it is fully open: a breath of light and a swirl of glimmers
      if (!burstFired && T >= DONE_AT - 0.8) {
        burstFired = true;
        burstAt = t;
        if (!reduceMotion) {
          for (let i = 0; i < 70; i++) {
            const m = {};
            const a = Math.random() * Math.PI * 2, el = rand(-0.2, 1.2), sp = rand(0.5, 1.6);
            m.x = Math.cos(a) * 0.3; m.y = 0.5 * HS + rand(0, 0.4); m.z = Math.sin(a) * 0.3;
            m.vx = Math.cos(a) * Math.cos(el) * sp; m.vy = Math.sin(el) * sp; m.vz = Math.sin(a) * Math.cos(el) * sp;
            m.ph = rand(0, 6.28); m.life = rand(2.5, 5.5); m.burst = true;
            motes.push(m);
          }
        }
      }

      // glimmers
      const appear = smooth(0.3, 1, bloom);
      if (appear > 0) {
        for (let i = motes.length - 1; i >= 0; i--) {
          const m = motes[i];
          if (!reduceMotion) {
            if (m.burst) {
              const drag = Math.pow(0.35, dt);
              m.vx *= drag; m.vy = m.vy * drag + 0.02 * dt; m.vz *= drag;
              m.life -= dt;
              if (m.life <= 0) { motes.splice(i, 1); continue; }
            }
            m.x += (m.vx + Math.sin(t * 0.7 + m.ph) * 0.03) * dt;
            m.y += m.vy * dt;
            m.z += (m.vz + Math.cos(t * 0.6 + m.ph) * 0.03) * dt;
            if (!m.burst && m.y > 3.2) resetMote(m, false);
          }
          const vx = M00 * m.x + M01 * m.y + M02 * m.z;
          const vy = M10 * m.x + M11 * m.y + M12 * m.z + headY;
          const vz = M20 * m.x + M21 * m.y + M22 * m.z;
          if (vz < -D + 0.5) continue;
          const tw = 0.5 + 0.5 * Math.sin(t * 2.3 + m.ph * 3);
          const life = m.burst ? Math.min(1, m.life / 1.5) : 1;
          const l = clamp01((0.35 + 0.65 * tw) * appear * life * fog(vz));
          if (l < 0.05) continue;
          const k = D / (D + vz);
          put(cx + vx * S * k, cy - vy * S * k, vz, tw > 0.85 ? '*' : tw > 0.45 ? '·' : '.', GLIMMER.base + ((l * (GLIMMER.n - 1)) | 0));
        }
      }
    }
    const burst = reduceMotion ? 0 : Math.exp(-Math.max(0, t - burstAt) * 1.4) * (t >= burstAt ? 1 : 0);

    // paint: characters first, then their glow, then the background slid in behind
    ctx.globalCompositeOperation = 'source-over';
    buf32.fill(0);
    for (let r = 0, i = 0; r < rows; r++) {
      const y0 = cellY[r];
      for (let c = 0; c < cols; c++, i++) {
        if (zbuf[i] === Infinity) continue;
        const gl = glyphs[chars[i]];
        const ci = cidx[i], rgb = COL_RGB[ci], ca = COL_A[ci];
        const x0 = cellX[c];
        const gdx = gl.dx, gdy = gl.dy, ga = gl.a;
        // cells fully inside the buffer skip the per-pixel bounds check
        const inside = x0 >= 0 && y0 >= 0 && x0 + gw <= bw && y0 + gh <= bh;
        for (let k = 0; k < ga.length; k++) {
          const x = x0 + gdx[k], y = y0 + gdy[k];
          if (!inside && (x < 0 || y < 0 || x >= bw || y >= bh)) continue;
          const a = (ga[k] * ca) | 0;
          const p = y * bw + x;
          if (a > buf32[p] >>> 24) buf32[p] = ((a << 24) | rgb) >>> 0;
        }
      }
    }
    ctx.putImageData(img, 0, 0);

    // petals let go by a tap
    for (let i = drift.length - 1; i >= 0; i--) {
      const p = drift[i];
      p.vy += 16 * dt;
      p.x += (p.vx + Math.sin(t * 1.6 + p.ph) * 18) * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0 || p.y > H) { drift.splice(i, 1); continue; }
      ctx.globalAlpha = Math.min(1, p.life);
      ctx.fillStyle = colStr(p.ci);
      ctx.fillText(p.ch, Math.round(p.x / cw) * cw, Math.round(p.y / chH) * chH);
      ctx.globalAlpha = 1;
    }

    // glow: blurred copies of just the characters
    g1ctx.globalCompositeOperation = 'copy';
    g1ctx.drawImage(canvas, 0, 0, glow1.width, glow1.height);
    g2ctx.globalCompositeOperation = 'copy';
    g2ctx.drawImage(glow1, 0, 0, glow2.width, glow2.height);

    // background, drawn behind what is already there
    ctx.globalCompositeOperation = 'destination-over';
    if (bloom > 0) {
      const gy = cy - (headY + 0.4 * HS) * S;
      const halo = ctx.createRadialGradient(cx, gy, 0, cx, gy, S * 3.4);
      const hr = (214 + 6 * mood) | 0, hg = (30 + 195 * mood) | 0, hb = (58 + 180 * mood) | 0;
      const ha = (0.16 * bloom + 0.08 * tremble + 0.18 * burst) * (1 - 0.45 * mood); // white glows softer
      halo.addColorStop(0, `rgba(${hr},${hg},${hb},${ha.toFixed(3)})`);
      halo.addColorStop(1, `rgba(${hr},${hg},${hb},0)`);
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, W, H);
    }
    for (const b of bokeh) {
      const span = W + b.r * 2;
      const x = ((((b.x + yaw * b.depth * 140) % span) + span) % span) - b.r;
      const y = b.y + (reduceMotion ? 0 : Math.sin(t * 0.2 + b.ph) * 12 * b.depth);
      const ba = Math.min(1, b.a * (0.45 + 0.55 * bloom) * (reduceMotion ? 1 : 0.85 + 0.15 * Math.sin(t * 0.5 + b.ph)));
      if (mood < 1) { ctx.globalAlpha = ba * (1 - mood); ctx.drawImage(b.sprite, x - b.r, y - b.r, b.r * 2, b.r * 2); }
      if (mood > 0) { ctx.globalAlpha = ba * mood * 0.8; ctx.drawImage(b.spriteW, x - b.r, y - b.r, b.r * 2, b.r * 2); }
    }
    // night sky, fading to pure black in the white mood
    ctx.globalAlpha = 1 - mood;
    if (mood < 1) ctx.drawImage(bgCanvas, 0, 0, W, H);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);

    // glow on top, added as light
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.3 + 0.3 * burst;
    ctx.drawImage(glow1, 0, 0, canvas.width, canvas.height);
    ctx.globalAlpha = 0.45 + 0.5 * burst;
    ctx.drawImage(glow2, 0, 0, canvas.width, canvas.height);
    ctx.restore();
    ctx.globalCompositeOperation = 'source-over';

    // adaptive quality: keep the work per frame comfortably under budget
    const work = performance.now() - workStart;
    workEMA = workEMA * 0.9 + work * 0.1;
    if (workEMA > 15 && Q > 0.5) Q = Math.max(0.5, Q - 0.04);
    else if (workEMA < 9 && Q < 1) Q = Math.min(1, Q + 0.01);
    // a really slow device gets a steady 30fps instead of an uneven 45
    minFrameMs = Q <= 0.5 && workEMA > 20 ? 1000 / 30 : 1000 / 45;

    if (T >= DONE_AT && !bloomFired) {
      bloomFired = true;
      window.dispatchEvent(new Event('field:bloomed'));
    }
  }

  // ---------- interaction ----------
  function noteInteraction() {
    if (interacted) return;
    interacted = true;
    window.dispatchEvent(new Event('field:interact'));
  }

  function tap() {
    tapAt = performance.now() / 1000;
    if (!reduceMotion) {
      const hy = cy - (headY + 0.45 * HS) * S;
      for (let i = 0; i < 10; i++) {
        drift.push({
          x: cx + rand(-1.2, 1.2) * S, y: hy + rand(-0.4, 0.5) * S,
          vx: rand(-25, 35), vy: rand(-40, -8), ph: rand(0, 6.28), life: rand(3, 6),
          ch: pick(['(', ')', '~', '@', 'o', ',']), ci: PETAL.base + ((PETAL.n * rand(0.4, 0.75)) | 0),
        });
      }
    }
    noteInteraction();
  }

  canvas.style.touchAction = 'none';
  canvas.addEventListener('pointerdown', (e) => {
    if (startTime === null) return;
    dragging = true;
    dragMoved = 0;
    lastPX = e.clientX; lastPY = e.clientY; lastPT = performance.now();
    yawVel = 0;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    pointer = { x: e.clientX, y: e.clientY };
    if (!dragging) return;
    const dx = e.clientX - lastPX, dy = e.clientY - lastPY;
    const nowT = performance.now();
    yaw += dx * 0.008;
    pitch = Math.max(-0.25, Math.min(1.1, pitch + dy * 0.005));
    yawVel = (dx * 0.008) / Math.max(0.008, (nowT - lastPT) / 1000);
    dragMoved += Math.abs(dx) + Math.abs(dy);
    lastPX = e.clientX; lastPY = e.clientY; lastPT = nowT;
    if (dragMoved > 6) noteInteraction();
  });
  canvas.addEventListener('pointerup', () => {
    if (!dragging) return;
    dragging = false;
    if (performance.now() - lastPT > 80) yawVel = 0; // she stopped before letting go
    yawVel = Math.max(-4, Math.min(4, yawVel));
    if (dragMoved < 6) tap();
  });
  canvas.addEventListener('pointercancel', () => { dragging = false; });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    // close-up is the furthest away it goes; she can only lean in
    zoomTarget = Math.max(1, Math.min(1.7, zoomTarget * Math.exp(-e.deltaY * 0.001)));
    noteInteraction();
  }, { passive: false });

  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(resize, 150);
  });

  // the music player says when a song with another mood starts
  function setMood(name) {
    const target = name === 'white' ? 1 : 0;
    if (target === moodTarget) return;
    moodFrom = mood;
    moodTarget = target;
    moodAt = performance.now() / 1000;
  }
  window.addEventListener('mood', (e) => setMood(e.detail));
  if (document.body.dataset.mood) { const m = document.body.dataset.mood === 'white' ? 1 : 0; mood = moodTarget = moodFrom = m; blendColors(m); }

  resize();
  requestAnimationFrame(frame);

  window.Field = {
    start() { if (startTime === null) startTime = performance.now(); },
    // stop drawing while another page covers the rose (the last frame stays on screen)
    pause() { paused = true; },
    resume() { paused = false; lastFrame = 0; },
    stats() { return { workMs: +workEMA.toFixed(1), quality: +Q.toFixed(2), fpsCap: Math.round(1000 / minFrameMs) }; },
  };
})();
