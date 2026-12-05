// One large, interactive red spider lily (Lycoris radiata) drawn in ASCII.
//
// The flower is real 3D geometry: a stem, two papery bracts, and an umbel of
// six florets. Each floret has six narrow, cupped, crinkle-edged petals that
// roll backward, six long stamens with gold anthers and one longer pistil.
// Every frame it is rotated, lit (diffuse, light shining through the petals,
// highlights, rim light and a sheen on the stamens), depth-sorted and turned
// into characters.
//
// The bloom is staged the way the real flower opens:
//   stem rises -> bracts part -> florets swing out in a spiral, one by one ->
//   petals roll back from base to tip -> stamens spring out, then arch up ->
//   anthers ripen.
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
  const seeded = mulberry32(20261101); // the same flower every visit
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
  const ease = (fn, t0, dur, T) => fn(clamp01((T - t0) / dur));

  // Apple-style spring (duration + bounce), returns 0 -> 1 with a gentle overshoot
  function spring(t, dur, bounce) {
    if (t <= 0) return 0;
    const w = (2 * Math.PI) / dur, z = 1 - bounce, wd = w * Math.sqrt(1 - z * z);
    return 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + ((z * w) / wd) * Math.sin(wd * t));
  }

  // ---------- colours (one shared table, so drawing can batch by colour) ----------
  const COLORS = [];
  function pal(n, fn) {
    const base = COLORS.length;
    for (let i = 0; i < n; i++) COLORS.push(fn(i / (n - 1)));
    return { base, n };
  }
  const PETAL = pal(56, (l) => `hsl(${355 - 6 * l},${72 + 22 * l}%,${3 + 61 * l}%)`);
  const STAMEN = pal(40, (l) => `hsl(${352 - 4 * l},88%,${7 + 63 * l}%)`);
  const ANTHER = pal(28, (l) => `hsl(${28 + 16 * l},${62 + 30 * l}%,${10 + 60 * l}%)`);
  const STEM = pal(40, (l) => `hsl(${98 + 20 * l},${30 + 20 * l}%,${4 + 34 * l}%)`);
  const BRACT = pal(20, (l) => `hsl(${24 + 10 * l},${28 + 22 * l}%,${7 + 40 * l}%)`);
  const STAR = pal(12, (l) => `rgba(240,222,232,${(0.12 + 0.8 * l).toFixed(2)})`);
  const GRASS = pal(12, (l) => `hsl(128,${20 + 16 * l}%,${4 + 13 * l}%)`);
  const RAMP = '.,-~:;=!*#$@';

  // ---------- glyph blitter ----------
  // Drawing ~10k characters with fillText every frame is far too slow, so each
  // character is rasterised once into a small alpha mask, and every frame the
  // masks are copied straight into one pixel buffer that is put on screen in a
  // single call.
  const CHARSET = RAMP + "-/|\\.'\"`,·+*°~()";
  const GI = {};
  for (let i = CHARSET.length - 1; i >= 0; i--) GI[CHARSET[i]] = i;
  const COL_RGB = new Uint32Array(COLORS.length);
  const COL_A = new Float32Array(COLORS.length);
  {
    const pc = document.createElement('canvas');
    pc.width = pc.height = 1;
    const px = pc.getContext('2d', { willReadFrequently: true });
    COLORS.forEach((c, i) => {
      px.clearRect(0, 0, 1, 1);
      px.fillStyle = c;
      px.fillRect(0, 0, 1, 1);
      const d = px.getImageData(0, 0, 1, 1).data;
      COL_RGB[i] = (d[0] | (d[1] << 8) | (d[2] << 16)) >>> 0;
      COL_A[i] = d[3] / 255;
    });
  }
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

  // ---------- the flower ----------
  const NF = 6;
  const firstPhi = rr(0, Math.PI * 2);
  const FLORETS = [];
  for (let i = 0; i < NF; i++) {
    const tepals = [];
    for (let k = 0; k < 6; k++) {
      tepals.push({
        psi: (k / 6) * Math.PI * 2 + rr(-0.15, 0.15),
        len: rr(1.15, 1.4), curl: rr(2.5, 3.1), open0: rr(0.55, 0.8),
        w: rr(0.085, 0.105), twist: rr(-0.6, 0.6), ph: rr(0, 6.28),
      });
    }
    const stamens = [];
    for (let k = 0; k < 7; k++) {
      const style = k === 6; // the pistil
      stamens.push({
        psi: (k / 7) * Math.PI * 2 + rr(-0.2, 0.2) + 0.25,
        len: rr(2.0, 2.5) * (style ? 1.08 : 1), spread: rr(0.15, 0.38),
        lift: rr(0.4, 0.72), style, ph: rr(0, 6.28),
      });
    }
    FLORETS.push({
      phi: firstPhi + (i / NF) * Math.PI * 2 + rr(-0.2, 0.2),
      elev: rr(-0.25, 0.25), ped: rr(0.3, 0.42),
      t0: 0, // set below
      tepals, stamens,
    });
  }

  // timeline (seconds after she clicks)
  const GROW = 3.2; // the stem rises
  const BRACTS_AT = 2.7, BRACTS_DUR = 1.6; // the bud's sheath parts
  const FLORETS_AT = 3.5, FLORET_STAGGER = 0.2; // florets open one after another, around the ring
  FLORETS.forEach((f, i) => { f.t0 = FLORETS_AT + i * FLORET_STAGGER + rr(0, 0.08); });
  const DONE_AT = FLORETS_AT + NF * FLORET_STAGGER + 4.0;

  // ---------- state ----------
  let W, H, cw, chH, cols, rows;
  let chars, cidx, zbuf;
  let stars = [], grass = [], drift = [];
  let baseS = 100, S = 100, cx = 0, cy = 0, stemLen = 6, headY = 0;
  const D = 7; // camera distance
  let zoom = 1, zoomTarget = 1, yaw = 0.6, pitch = 0.3, yawVel = 0;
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

  // gold pollen drifting in the air around the flower (in the flower's own 3D space)
  const motes = [];
  function resetMote(m, anywhere) {
    const a = Math.random() * Math.PI * 2, r = 0.6 + Math.random() * 2.4;
    m.x = Math.cos(a) * r; m.z = Math.sin(a) * r;
    m.y = anywhere ? rand(-0.6, 3.0) : -0.6;
    m.vx = rand(-0.04, 0.04); m.vy = rand(0.03, 0.09); m.vz = rand(-0.04, 0.04);
    m.ph = rand(0, 6.28); m.life = Infinity; m.burst = false;
  }
  for (let i = 0; i < 44; i++) { const m = {}; resetMote(m, true); motes.push(m); }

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

  // a lit point on a surface (petal, bract, stem)
  function surf(px, py, pz, nx, ny, nz, p, gain) {
    const vx = M00 * px + M01 * py + M02 * pz;
    const vy = M10 * px + M11 * py + M12 * pz + headY;
    const vz = M20 * px + M21 * py + M22 * pz;
    let wx = M00 * nx + M01 * ny + M02 * nz;
    let wy = M10 * nx + M11 * ny + M12 * nz;
    let wz = M20 * nx + M21 * ny + M22 * nz;
    if (wz > 0) { wx = -wx; wy = -wy; wz = -wz; } // the side facing us
    const ndl = wx * Lx + wy * Ly + wz * Lz;
    const diff = ndl > 0 ? ndl : 0;
    const through = ndl < 0 ? -ndl * 0.38 : 0; // light shining through the thin petal
    const nh = wx * Hx + wy * Hy + wz * Hz;
    let spec = 0;
    if (nh > 0) { const h2 = nh * nh, h4 = h2 * h2, h8 = h4 * h4; spec = h8 * h8 * h8 * h4 * 0.5; } // nh^28
    const edge = 1 + wz; // 0 facing us, 1 edge-on
    const rim = edge * edge * edge * 0.22;
    const fg = fog(vz);
    const l = clamp01((0.1 + diff * 0.85 + through) * gain * fg + (spec * gain + rim) * fg);
    const k = D / (D + vz);
    put(cx + vx * S * k, cy - vy * S * k, vz, RAMP[(l * (RAMP.length - 1) + 0.5) | 0], p.base + ((l * (p.n - 1) + 0.5) | 0));
  }

  // a point on a thin strand (stamen, pedicel): character follows its direction
  function strand(px, py, pz, dx, dy, dz, p, gain, bias) {
    const vx = M00 * px + M01 * py + M02 * pz;
    const vy = M10 * px + M11 * py + M12 * pz + headY;
    const vz = M20 * px + M21 * py + M22 * pz;
    const tx = M00 * dx + M01 * dy + M02 * dz;
    const ty = M10 * dx + M11 * dy + M12 * dz;
    const tz = M20 * dx + M21 * dy + M22 * dz;
    const tl = tx * Lx + ty * Ly + tz * Lz;
    const th = tx * Hx + ty * Hy + tz * Hz;
    const b1 = Math.max(0, 1 - th * th), b4 = b1 * b1 * b1 * b1, b16 = b4 * b4 * b4 * b4;
    const sheen = b16 * b4 * 0.45; // hair-like highlight, (1 - th^2)^20
    const fg = fog(vz);
    const l = clamp01(((0.3 + 0.6 * Math.sqrt(Math.max(0, 1 - tl * tl))) * gain + sheen * gain) * fg);
    let ch;
    const sl = tx * tx + ty * ty;
    if (sl < 0.05) ch = '.';
    else {
      let deg = (Math.atan2(ty, tx) * 180) / Math.PI;
      deg = ((deg % 180) + 180) % 180;
      ch = deg < 22.5 || deg >= 157.5 ? '-' : deg < 67.5 ? '/' : deg < 112.5 ? '|' : '\\';
    }
    const k = D / (D + vz);
    put(cx + vx * S * k, cy - vy * S * k, vz - bias, ch, p.base + ((l * (p.n - 1) + 0.5) | 0));
  }

  // ---------- the parts ----------
  function drawStem() {
    const len = stemLen * 1.6;
    const n = Math.ceil((len * S * Q) / (chH * 0.45));
    const ringN = Q < 0.75 ? 6 : 8;
    for (let i = 0; i <= n; i++) {
      const y = -0.05 - (len * i) / n;
      const bend = 0.12 * Math.sin(-y * 0.42) * (-y / len);
      const rad = 0.045 + 0.012 * (-y / len);
      for (let k = 0; k < ringN; k++) {
        const a = (k / ringN) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        surf(bend + ca * rad, y, sa * rad, ca, 0, sa, STEM, 0.9);
      }
    }
  }

  function drawBracts(T, hs) {
    const open = reduceMotion ? 1 : ease(EASE_IN_OUT, BRACTS_AT, BRACTS_DUR, T);
    for (let b = 0; b < 2; b++) {
      const phi = firstPhi + 0.5 + b * Math.PI;
      const cph = Math.cos(phi), sph = Math.sin(phi);
      const elev0 = lerp(1.45, -0.7, open); // hugging the bud -> hanging down, spent
      const L = 0.34, Wd = 0.065, n = Math.max(6, Math.ceil((L * S * hs) / 1.2));
      let x = 0, y = -0.04, z = 0;
      const cx_ = -sph, cz_ = cph; // across the bract
      for (let i = 1; i <= n; i++) {
        const s = i / n;
        const e = elev0 - 0.9 * open * s * s; // the tip curls further down
        const tx = Math.cos(e) * cph, ty = Math.sin(e), tz = Math.cos(e) * sph;
        x += (tx * L) / n; y += (ty * L) / n; z += (tz * L) / n;
        const nrm = norm(cross([tx, ty, tz], [cx_, 0, cz_]));
        const wid = Wd * Math.sin(Math.PI * Math.min(1, s * 0.95 + 0.05));
        const m = Math.max(1, Math.ceil((wid * S * hs) / (cw * 0.5)));
        for (let j = -m; j <= m; j++) {
          const q = j / m;
          surf((x + cx_ * wid * q) * hs, y * hs, (z + cz_ * wid * q) * hs, nrm[0], nrm[1], nrm[2], BRACT, 0.85);
        }
      }
    }
  }

  function drawFloret(f, T, t, hs) {
    const tt = reduceMotion ? 99 : T - f.t0;
    // each part has its own clock, overlapping like a real flower opening
    const spread = EASE_IN_OUT(clamp01(tt / 1.7)); // swing out on its stalk
    const open = EASE_OUT(clamp01((tt - 0.45) / 2.6)); // petals open and roll back
    const grow = reduceMotion ? 1 : spring(tt - 1.2, 1.6, 0.25); // stamens spring out
    const lift = EASE_IN_OUT(clamp01((tt - 1.5) / 2.2)); // ...then arch upward
    const ripe = EASE_OUT(clamp01((tt - 2.7) / 0.9)); // anthers colour in
    const glow = 0.5 + 0.5 * open;
    const breathe = reduceMotion ? 0 : 1;

    // floret position on its pedicel, and its facing
    const cph = Math.cos(f.phi), sph = Math.sin(f.phi);
    const e = lerp(1.32, f.elev, spread);
    const ped = f.ped * lerp(0.4, 1, spread);
    const ox = Math.cos(e) * cph, oy = Math.sin(e), oz = Math.cos(e) * sph;
    const bx = ox * ped, by = oy * ped, bz = oz * ped;
    const ae = lerp(1.42, f.elev + 0.1, spread);
    const ax = Math.cos(ae) * cph, ay = Math.sin(ae), az = Math.cos(ae) * sph;
    const u = norm([-ax * ay, 1 - ay * ay, -az * ay]); // "up" across the floret
    const v = cross([ax, ay, az], u);

    // pedicel
    const pn = Math.max(4, Math.ceil((ped * S * hs) / 1.5));
    for (let i = 1; i <= pn; i++) {
      const s = i / pn;
      strand(ox * ped * s * hs, (oy * ped * s - 0.02) * hs, oz * ped * s * hs, ox, oy, oz, STEM, 0.75, 0);
    }

    // petals
    for (const tp of f.tepals) {
      const cp = Math.cos(tp.psi), sp = Math.sin(tp.psi);
      const rx = u[0] * cp + v[0] * sp, ry = u[1] * cp + v[1] * sp, rz = u[2] * cp + v[2] * sp;
      const qx = -u[0] * sp + v[0] * cp, qy = -u[1] * sp + v[1] * cp, qz = -u[2] * sp + v[2] * cp;
      const L = tp.len * lerp(0.36, 1, open);
      const Wd = tp.w * lerp(0.55, 1, open);
      const th0 = lerp(0.04, tp.open0, open);
      const n = Math.max(10, Math.ceil((L * S * hs * Q) / Math.min(1.8, chH * 0.3)));
      let px = bx, py = by, pz = bz;
      for (let i = 1; i <= n; i++) {
        const s = i / n;
        const roll = clamp01(open * 1.45 - s * 0.45); // the base rolls back first, the tip last
        const th = th0 + tp.curl * Math.pow(s, 1.25) * roll;
        const ct = Math.cos(th), st = Math.sin(th);
        const tx = ax * ct + rx * st, ty = ay * ct + ry * st, tz = az * ct + rz * st;
        px += (tx * L) / n; py += (ty * L) / n; pz += (tz * L) / n;
        // normal = tangent x across; then twist the ribbon a little along its length
        const n0x = ty * qz - tz * qy, n0y = tz * qx - tx * qz, n0z = tx * qy - ty * qx;
        const tw = tp.twist * s * open, ctw = Math.cos(tw), stw = Math.sin(tw);
        const wx = qx * ctw + n0x * stw, wy = qy * ctw + n0y * stw, wz = qz * ctw + n0z * stw;
        const nx = n0x * ctw - qx * stw, ny = n0y * ctw - qy * stw, nz = n0z * ctw - qz * stw;
        const wid = Wd * (0.22 * (1 - s) + Math.pow(Math.sin(Math.PI * Math.pow(s, 0.85)), 0.75)) * (1 - Math.pow(s, 8));
        const m = Math.max(1, Math.ceil((wid * S * hs * Q) / (cw * 0.7)));
        const throat = 0.55 + 0.45 * smooth(0, 0.45, s); // shadowed where petals meet
        const flutter = breathe * 0.006 * Math.sin(t * 1.7 + tp.ph + s * 5) * s;
        for (let j = -m; j <= m; j++) {
          const q = j / m, q2 = q * q;
          // crinkled edges, cupped cross-section, midrib crease
          const crinkle = open * 0.032 * q2 * q2 * Math.sin(s * 38 + tp.ph + q * 2 + t * 0.6 * breathe);
          const cup = -0.28 * wid * q2;
          const off = crinkle + cup + flutter + tremble * 0.03 * Math.sin(t * 40 + tp.ph + s * 7);
          const ex = px + wx * wid * q + nx * off, ey = py + wy * wid * q + ny * off, ez = pz + wz * wid * q + nz * off;
          const cnx = nx + wx * q * 0.9, cny = ny + wy * q * 0.9, cnz = nz + wz * q * 0.9;
          const cl = Math.hypot(cnx, cny, cnz) || 1;
          const crease = 0.8 + 0.2 * Math.min(1, Math.abs(q) * 4);
          // deep crimson at the base to bright scarlet at the tip; thin edges catch light
          const tone = (0.78 + 0.4 * s) * (1 + 0.3 * q2 * q2);
          surf(ex * hs, ey * hs, ez * hs, cnx / cl, cny / cl, cnz / cl, PETAL, 1.1 * glow * throat * crease * tone);
        }
      }
    }

    // stamens + pistil
    for (const sm of f.stamens) {
      const cp = Math.cos(sm.psi), sp = Math.sin(sm.psi);
      const rx = u[0] * cp + v[0] * sp, ry = u[1] * cp + v[1] * sp, rz = u[2] * cp + v[2] * sp;
      const d0 = norm([ax + rx * sm.spread, ay + ry * sm.spread, az + rz * sm.spread]);
      const L = sm.len * (0.16 + 0.84 * grow);
      const n = Math.max(10, Math.ceil((L * S * hs * Math.max(0.7, Q)) / Math.min(1.8, chH * 0.3)));
      let px = bx + ax * 0.06, py = by + ay * 0.06, pz = bz + az * 0.06;
      let dx = 0, dy = 1, dz = 0;
      const sway = breathe * Math.sin(t * 1.1 + sm.ph) * 0.03;
      const shiver = tremble * 0.12 * Math.sin(t * 34 + sm.ph);
      for (let i = 1; i <= n; i++) {
        const s = i / n;
        // out first, then a steady arc up, like an eyelash
        const w = (Math.pow(s, 1.6) * sm.lift + smooth(0.8, 1, s) * 0.18) * lift;
        dx = d0[0] * (1 - w) + rx * (sway + shiver) * s;
        dy = d0[1] * (1 - w) + w + ry * (sway + shiver) * s;
        dz = d0[2] * (1 - w) + rz * (sway + shiver) * s;
        const dl = Math.hypot(dx, dy, dz) || 1;
        dx /= dl; dy /= dl; dz /= dl;
        px += (dx * L) / n; py += (dy * L) / n; pz += (dz * L) / n;
        strand(px * hs, py * hs, pz * hs, dx, dy, dz, STAMEN, (1.05 - 0.2 * s) * glow * (sm.style ? 0.85 : 1), 0.03);
      }
      if (!sm.style && ripe > 0.02) {
        // small oblong anther lying across the filament tip
        const ac = norm(cross([dx, dy, dz], [0, 1, 0.001]));
        const al = 0.055 * (0.6 + 0.4 * ripe);
        const am = Math.max(2, Math.ceil((al * S * hs) / (cw * 0.5)));
        for (let j = -am; j <= am; j++) {
          const q = j / am;
          for (let h = 0; h <= 1; h++) {
            const lift_ = 0.008 + h * 0.012;
            const ex = px + ac[0] * q * al + dx * lift_, ey = py + ac[1] * q * al + dy * lift_, ez = pz + ac[2] * q * al + dz * lift_;
            const nn = norm([dx + ac[0] * q, dy + ac[1] * q + 0.5, dz + ac[2] * q]);
            surf(ex * hs, ey * hs, ez * hs, nn[0], nn[1], nn[2], ANTHER, (0.5 + 0.7 * ripe) * (1 - 0.35 * q * q));
          }
        }
      } else if (sm.style && grow > 0.5) {
        const vz = M20 * px * hs + M21 * py * hs + M22 * pz * hs;
        const vx = M00 * px * hs + M01 * py * hs + M02 * pz * hs;
        const vy = M10 * px * hs + M11 * py * hs + M12 * pz * hs + headY;
        const k = D / (D + vz);
        put(cx + vx * S * k, cy - vy * S * k, vz - 0.05, '°', STAMEN.base + STAMEN.n - 6);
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

    // close-up framing: the crown fills the screen and runs off the edges
    baseS = Math.min(H * 0.215, W * 0.3);
    cx = W / 2;
    cy = H * 0.67;
    stemLen = (H - cy) / baseS + 1;
    if (!pointer) pointer = { x: W * 0.25, y: H * 0.15 };

    // out-of-focus lights: other lilies far behind, like a macro photo
    bokeh = [];
    const scale = Math.max(0.6, Math.min(1.4, W / 1000));
    for (let i = 0; i < 18; i++) {
      const gold = Math.random() < 0.18;
      const b = {
        x: rand(0, W), y: rand(H * 0.12, H * 0.98), r: rand(22, 120) * scale,
        a: rand(0.035, 0.1) / 0.1, depth: rand(0.25, 1), ph: rand(0, 6.28),
      };
      // pre-render each soft light once; per frame it is just a drawImage
      const hue = gold ? rand(30, 42) : rand(348, 362) % 360, sat = gold ? 80 : 75;
      const sz = Math.ceil(b.r * 2);
      b.sprite = document.createElement('canvas');
      b.sprite.width = b.sprite.height = sz;
      const sx = b.sprite.getContext('2d');
      const gr = sx.createRadialGradient(sz / 2, sz / 2, 0, sz / 2, sz / 2, sz / 2);
      gr.addColorStop(0, `hsla(${hue},${sat}%,55%,0.1)`);
      gr.addColorStop(0.7, `hsla(${hue},${sat}%,50%,0.075)`);
      gr.addColorStop(1, `hsla(${hue},${sat}%,45%,0)`);
      sx.fillStyle = gr;
      sx.fillRect(0, 0, sz, sz);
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
        const blade = Math.random() < 0.55;
        grass.push({ c, r, depth, blade, ch: blade ? pick(['|', "'", '"', ',']) : pick(['.', ',', '`', "'"]) });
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

    // light follows the pointer
    const L = norm([(pointer.x - cx) / (S * 2.2), -(pointer.y - (cy - S)) / (S * 2.2), -1.1]);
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

    let bloom = 0;
    if (T >= 0) {
      const g = reduceMotion ? 1 : EASE_OUT(clamp01(T / GROW));
      const hs = smooth(0.5, 1, g);
      headY = -(1 - g) * stemLen * 1.15;
      const sway = reduceMotion ? 0 : Math.sin(t * 0.55) * 0.025 + Math.sin(t * 1.3) * 0.008 + tremble * 0.02 * Math.sin(since * 22);
      setRot(yaw, pitch, sway);
      drawStem();
      if (hs > 0.01) {
        drawBracts(T, hs);
        for (const f of FLORETS) drawFloret(f, T, t, hs);
      }
      bloom = reduceMotion ? 1 : clamp01((T - FLORETS_AT) / (DONE_AT - FLORETS_AT));

      // the moment it is fully open: a breath of light and a puff of pollen
      if (!burstFired && T >= DONE_AT - 0.8) {
        burstFired = true;
        burstAt = t;
        if (!reduceMotion) {
          for (let i = 0; i < 70; i++) {
            const m = {};
            const a = Math.random() * Math.PI * 2, el = rand(-0.2, 1.2), sp = rand(0.5, 1.6);
            m.x = Math.cos(a) * 0.3; m.y = 0.9 + rand(0, 0.8); m.z = Math.sin(a) * 0.3;
            m.vx = Math.cos(a) * Math.cos(el) * sp; m.vy = Math.sin(el) * sp; m.vz = Math.sin(a) * Math.cos(el) * sp;
            m.ph = rand(0, 6.28); m.life = rand(2.5, 5.5); m.burst = true;
            motes.push(m);
          }
        }
      }

      // pollen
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
          put(cx + vx * S * k, cy - vy * S * k, vz, tw > 0.85 ? '*' : tw > 0.45 ? '·' : '.', ANTHER.base + ((l * (ANTHER.n - 1)) | 0));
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
      ctx.fillStyle = COLORS[p.ci];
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
      const gy = cy + headY * S - S * 0.5;
      const halo = ctx.createRadialGradient(cx, gy, 0, cx, gy, S * 3.6);
      halo.addColorStop(0, `rgba(227,38,60,${(0.16 * bloom + 0.08 * tremble + 0.18 * burst).toFixed(3)})`);
      halo.addColorStop(1, 'rgba(227,38,60,0)');
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, W, H);
    }
    for (const b of bokeh) {
      const span = W + b.r * 2;
      const x = ((((b.x + yaw * b.depth * 140) % span) + span) % span) - b.r;
      const y = b.y + (reduceMotion ? 0 : Math.sin(t * 0.2 + b.ph) * 12 * b.depth);
      ctx.globalAlpha = Math.min(1, b.a * (0.45 + 0.55 * bloom) * (reduceMotion ? 1 : 0.85 + 0.15 * Math.sin(t * 0.5 + b.ph)));
      ctx.drawImage(b.sprite, x - b.r, y - b.r, b.r * 2, b.r * 2);
    }
    ctx.globalAlpha = 1;
    ctx.drawImage(bgCanvas, 0, 0, W, H);

    // glow on top, added as light
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.32 + 0.3 * burst;
    ctx.drawImage(glow1, 0, 0, canvas.width, canvas.height);
    ctx.globalAlpha = 0.5 + 0.5 * burst;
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
      const hy = cy + headY * S - S * 0.4;
      for (let i = 0; i < 10; i++) {
        drift.push({
          x: cx + rand(-1.6, 1.6) * S, y: hy + rand(-1.1, 0.6) * S,
          vx: rand(-25, 35), vy: rand(-40, -8), ph: rand(0, 6.28), life: rand(3, 6),
          ch: pick(['~', ',', '`', "'", '(', ')']), ci: PETAL.base + ((PETAL.n * rand(0.45, 0.8)) | 0),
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
    pitch = Math.max(-0.25, Math.min(1.0, pitch + dy * 0.005));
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

  resize();
  requestAnimationFrame(frame);

  window.Field = {
    start() { if (startTime === null) startTime = performance.now(); },
    // stop drawing while another page covers the lily (the last frame stays on screen)
    pause() { paused = true; },
    resume() { paused = false; lastFrame = 0; },
    stats() { return { workMs: +workEMA.toFixed(1), quality: +Q.toFixed(2), fpsCap: Math.round(1000 / minFrameMs) }; },
  };
})();
