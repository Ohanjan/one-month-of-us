// The red spider lily (Lycoris radiata) as a real 3D flower, rendered with
// WebGL (three.js). It is the same flower as the ASCII version in lily.js —
// same shape, same staged bloom, same interactions — drawn with lit surfaces
// instead of characters. If WebGL or three.js can't load, the ASCII lily is
// used instead.
//
//   drag            turn it around
//   move pointer    the light follows you
//   tap / click     it trembles and lets a few petals go
//   scroll          lean in (never further away than the close-up)

// calls app.js made before this module loaded (see the stub in index.html)
// (the stub's own array, so calls made while three.js is still loading land here too)
const calls = (window.Field && window.Field._queue) || [];

function fallbackToAscii(err) {
  console.warn('3D flower unavailable, using the ASCII lily instead:', err);
  // a canvas that already has a WebGL context can't give a 2D one: swap in a fresh one
  const old = document.getElementById('field');
  const fresh = old.cloneNode(false);
  old.replaceWith(fresh);
  const s = document.createElement('script');
  s.src = 'js/lily.js';
  s.onload = () => calls.forEach((c) => window.Field[c] && window.Field[c]());
  document.body.appendChild(s);
}

async function main() {
  const THREE = await import('three');
  const [{ EffectComposer }, { RenderPass }, { UnrealBloomPass }, { OutputPass }] = await Promise.all([
    import('three/addons/postprocessing/EffectComposer.js'),
    import('three/addons/postprocessing/RenderPass.js'),
    import('three/addons/postprocessing/UnrealBloomPass.js'),
    import('three/addons/postprocessing/OutputPass.js'),
  ]);

  const canvas = document.getElementById('field');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- helpers (same as lily.js) ----------
  function mulberry32(a) {
    return () => {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const seeded = mulberry32(20261101); // the same flower as the ASCII one
  const rr = (a, b) => a + seeded() * (b - a);
  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => { x = clamp01((x - a) / (b - a)); return x * x * (3 - 2 * x); };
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
  const EASE_OUT = bezier(0.23, 1, 0.32, 1);
  const EASE_IN_OUT = bezier(0.77, 0, 0.175, 1);
  function spring(t, dur, bounce) {
    if (t <= 0) return 0;
    const w = (2 * Math.PI) / dur, z = 1 - bounce, wd = w * Math.sqrt(1 - z * z);
    return 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + ((z * w) / wd) * Math.sin(wd * t));
  }

  // ---------- the flower's parameters (identical to lily.js) ----------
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
      const style = k === 6;
      stamens.push({
        psi: (k / 7) * Math.PI * 2 + rr(-0.2, 0.2) + 0.25,
        len: rr(2.0, 2.5) * (style ? 1.08 : 1), spread: rr(0.15, 0.38),
        lift: rr(0.4, 0.72), style, ph: rr(0, 6.28),
      });
    }
    FLORETS.push({
      phi: firstPhi + (i / NF) * Math.PI * 2 + rr(-0.2, 0.2),
      elev: rr(-0.25, 0.25), ped: rr(0.3, 0.42), t0: 0, tepals, stamens,
    });
  }
  const GROW = 3.2, BRACTS_AT = 2.7, BRACTS_DUR = 1.6, FLORETS_AT = 3.5, FLORET_STAGGER = 0.2;
  FLORETS.forEach((f, i) => { f.t0 = FLORETS_AT + i * FLORET_STAGGER + rr(0, 0.08); });
  const DONE_AT = FLORETS_AT + NF * FLORET_STAGGER + 4.0;

  // ---------- scene ----------
  const scene = new THREE.Scene();
  const D = 7; // camera distance, as in lily.js
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  camera.position.set(0, 0, D);

  {
    const c = document.createElement('canvas');
    c.width = 2; c.height = 256;
    const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, '#05030a');
    gr.addColorStop(0.6, '#0d0711');
    gr.addColorStop(1, '#0a0508');
    g.fillStyle = gr;
    g.fillRect(0, 0, 2, 256);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    scene.background = tex;
  }

  // soft round dot, used for pollen, stars, out-of-focus lights and the halo
  const dotTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.35, 'rgba(255,255,255,0.75)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  })();
  const discTex = (() => {
    // bokeh: a flat disc with a soft edge, like an out-of-focus light
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,0.9)');
    gr.addColorStop(0.72, 'rgba(255,255,255,0.75)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  })();

  // lights: a key light that follows her pointer, a pink moonlight from behind
  // that makes the petal edges glow, and a dim night-sky fill
  scene.add(new THREE.HemisphereLight(0x3a1a34, 0x0a0406, 0.9));
  const key = new THREE.DirectionalLight(0xfff1ea, 2.6);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xff6a82, 2.2);
  rim.position.set(0.2, 0.9, -1);
  scene.add(rim);

  // the flower lives in `flower` (turned by drag), its head in `head` (scaled while it grows)
  const flower = new THREE.Group();
  flower.rotation.order = 'XZY'; // yaw, then sway, then tilt — like lily.js
  scene.add(flower);
  const head = new THREE.Group();
  flower.add(head);
  flower.visible = false;

  // ---------- materials ----------
  const petalMat = new THREE.MeshPhysicalMaterial({
    vertexColors: true, side: THREE.DoubleSide, roughness: 0.48, metalness: 0,
    sheen: 1, sheenRoughness: 0.38, sheenColor: new THREE.Color(0xff3a55),
    emissive: new THREE.Color(0x2a0006),
  });
  const stamenMat = new THREE.MeshStandardMaterial({ color: 0xd8183a, roughness: 0.35, emissive: 0x30000a });
  const antherMat = new THREE.MeshStandardMaterial({ color: 0xd99a3a, roughness: 0.55, emissive: 0x3a1e04 });
  const stigmaMat = new THREE.MeshStandardMaterial({ color: 0xffb0bc, roughness: 0.4, emissive: 0x401018 });
  const greenMat = new THREE.MeshStandardMaterial({ color: 0x3f6d2c, roughness: 0.5 });
  const bractMat = new THREE.MeshStandardMaterial({ color: 0x7a5232, roughness: 0.8, side: THREE.DoubleSide });

  // ---------- geometry buffers, rewritten each frame ----------
  function dynamicMesh(nVerts, indices, mat, withColor) {
    const g = new THREE.BufferGeometry();
    const pos = new THREE.BufferAttribute(new Float32Array(nVerts * 3), 3);
    const nrm = new THREE.BufferAttribute(new Float32Array(nVerts * 3), 3);
    pos.setUsage(THREE.DynamicDrawUsage);
    nrm.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', pos);
    g.setAttribute('normal', nrm);
    if (withColor) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(nVerts * 3), 3));
    g.setIndex(indices);
    const m = new THREE.Mesh(g, mat);
    m.frustumCulled = false;
    return { mesh: m, pos: pos.array, nrm: nrm.array, posAttr: pos, nrmAttr: nrm, geo: g };
  }
  function ribbonIndices(count, along, across) {
    const idx = [], per = (along + 1) * across;
    for (let k = 0; k < count; k++) {
      const off = k * per;
      for (let i = 0; i < along; i++) {
        for (let j = 0; j < across - 1; j++) {
          const a = off + i * across + j, b = a + across, c = a + 1, d = b + 1;
          idx.push(a, b, c, b, d, c);
        }
      }
    }
    return idx;
  }
  function tubeIndices(count, along, sides) {
    const idx = [], per = (along + 1) * sides;
    for (let k = 0; k < count; k++) {
      const off = k * per;
      for (let i = 0; i < along; i++) {
        for (let j = 0; j < sides; j++) {
          const a = off + i * sides + j, b = a + sides;
          const c = off + i * sides + ((j + 1) % sides), d = c + sides;
          idx.push(a, c, b, b, c, d);
        }
      }
    }
    return idx;
  }

  // petals: 36 ribbons
  const NA = 40, NC = 7, VT = (NA + 1) * NC, NTEP = NF * 6;
  const petals = dynamicMesh(NTEP * VT, ribbonIndices(NTEP, NA, NC), petalMat, true);
  head.add(petals.mesh);
  {
    // colour is painted once: deep crimson in the throat, bright scarlet at the tips,
    // a little lighter along the thin crinkled edges
    const col = petals.geo.getAttribute('color').array;
    const c = new THREE.Color();
    for (let k = 0; k < NTEP; k++) {
      for (let i = 0; i <= NA; i++) {
        const s = i / NA;
        const throat = 0.5 + 0.5 * smooth(0, 0.45, s);
        for (let j = 0; j < NC; j++) {
          const q = (j / (NC - 1)) * 2 - 1;
          const edge = q * q * q * q;
          c.setHSL(lerp(0.972, 0.99, s), lerp(0.82, 0.92, s), (lerp(0.2, 0.42, smooth(0, 0.75, s)) + 0.05 * edge) * throat);
          const v = (k * VT + i * NC + j) * 3;
          col[v] = c.r; col[v + 1] = c.g; col[v + 2] = c.b;
        }
      }
    }
  }

  // stamens + pistils: 42 thin tubes
  const NSA = 32, RS = 5, VS = (NSA + 1) * RS, NSTAM = NF * 7;
  const stamens = dynamicMesh(NSTAM * VS, tubeIndices(NSTAM, NSA, RS), stamenMat, false);
  head.add(stamens.mesh);

  // pedicels: 6 short green stalks
  const NPA = 4, VP = (NPA + 1) * RS;
  const pedicels = dynamicMesh(NF * VP, tubeIndices(NF, NPA, RS), greenMat, false);
  head.add(pedicels.mesh);

  // bracts: 2 papery leaves at the base of the umbel
  const BA = 14, BC = 5, VB = (BA + 1) * BC;
  const bracts = dynamicMesh(2 * VB, ribbonIndices(2, BA, BC), bractMat, false);
  head.add(bracts.mesh);

  // anthers (gold, lying across each stamen tip) and stigmas (pistil tips)
  const anthers = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.017, 0.06, 4, 8), antherMat, NF * 6);
  anthers.frustumCulled = false;
  head.add(anthers);
  const stigmas = new THREE.InstancedMesh(new THREE.SphereGeometry(0.014, 8, 6), stigmaMat, NF);
  stigmas.frustumCulled = false;
  head.add(stigmas);
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 8), greenMat);
  head.add(knot);

  // stem (rebuilt on resize, since its length depends on the screen)
  let stem = null;
  function buildStem(len) {
    if (stem) { flower.remove(stem); stem.geometry.dispose(); }
    const pts = [];
    for (let i = 0; i <= 24; i++) {
      const y = -0.05 - (len * i) / 24;
      pts.push(new THREE.Vector3(0.12 * Math.sin(-y * 0.42) * (-y / len), y, 0));
    }
    stem = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 96, 0.05, 12), greenMat);
    flower.add(stem);
  }

  // gold pollen floating around the flower (in the flower's own space, so it turns with it)
  const MAX_MOTES = 180;
  const moteGeo = new THREE.BufferGeometry();
  const motePos = new Float32Array(MAX_MOTES * 3), moteCol = new Float32Array(MAX_MOTES * 3);
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3).setUsage(THREE.DynamicDrawUsage));
  moteGeo.setAttribute('color', new THREE.BufferAttribute(moteCol, 3).setUsage(THREE.DynamicDrawUsage));
  const motePoints = new THREE.Points(moteGeo, new THREE.PointsMaterial({
    size: 0.045, map: dotTex, vertexColors: true, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, sizeAttenuation: true,
  }));
  motePoints.frustumCulled = false;
  flower.add(motePoints);
  const motes = [];
  function resetMote(m, anywhere) {
    const a = Math.random() * Math.PI * 2, r = 0.6 + Math.random() * 2.4;
    m.x = Math.cos(a) * r; m.z = Math.sin(a) * r;
    m.y = anywhere ? rand(-0.6, 3.0) : -0.6;
    m.vx = rand(-0.04, 0.04); m.vy = rand(0.03, 0.09); m.vz = rand(-0.04, 0.04);
    m.ph = rand(0, 6.28); m.life = Infinity; m.burst = false;
  }
  for (let i = 0; i < 44; i++) { const m = {}; resetMote(m, true); motes.push(m); }

  // petals she shakes loose with a tap (in world space, so they fall straight down)
  const MAX_DRIFT = 40;
  const driftGeo = new THREE.PlaneGeometry(0.12, 0.03, 4, 1);
  {
    const p = driftGeo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, 0.02 * Math.sin((p.getX(i) / 0.12 + 0.5) * Math.PI));
    driftGeo.computeVertexNormals();
  }
  const drifts = new THREE.InstancedMesh(driftGeo, new THREE.MeshStandardMaterial({
    color: 0xc8102e, roughness: 0.5, side: THREE.DoubleSide, emissive: 0x200004,
  }), MAX_DRIFT);
  drifts.frustumCulled = false;
  drifts.count = 0;
  scene.add(drifts);
  const drift = [];

  // out-of-focus lights behind the flower, a red halo, and stars
  const bokeh = [];
  for (let i = 0; i < 18; i++) {
    const gold = Math.random() < 0.18;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: discTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      color: new THREE.Color().setHSL(gold ? rand(0.085, 0.115) : (rand(348, 362) % 360) / 360, gold ? 0.8 : 0.75, 0.5),
    }));
    sp.renderOrder = -2;
    scene.add(sp);
    bokeh.push({ sp, x: Math.random(), y: rand(0.12, 0.98), r: rand(18, 90), a: rand(0.025, 0.07), depth: rand(0.25, 1), ph: rand(0, 6.28) });
  }
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: dotTex, color: 0xe3263c, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0,
  }));
  halo.renderOrder = -1;
  scene.add(halo);
  const STARS = 170;
  const starGeo = new THREE.BufferGeometry();
  const starPos = new Float32Array(STARS * 3), starCol = new Float32Array(STARS * 3);
  const starPh = Array.from({ length: STARS }, () => [rand(0, 6.28), rand(0.4, 1.8)]);
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(starCol, 3).setUsage(THREE.DynamicDrawUsage));
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({
    size: 2.2, map: dotTex, vertexColors: true, transparent: true, depthWrite: false, sizeAttenuation: false,
    blending: THREE.AdditiveBlending,
  }));
  stars.frustumCulled = false;
  scene.add(stars);

  // ---------- post: glow ----------
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
  composer.addPass(new RenderPass(scene, camera));
  const bloomPass = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.45, 0.8);
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());

  // quality steps, used only if her device can't keep up
  const LEVELS = [
    { pr: 1.5, bloom: true }, { pr: 1.25, bloom: true }, { pr: 1, bloom: true },
    { pr: 1, bloom: false }, { pr: 0.8, bloom: false },
  ];
  let level = 0;

  // ---------- state ----------
  let W = 1, H = 1, baseS = 100, cy = 0, shiftY = 0, stemLen = 6;
  let zoom = 1, zoomTarget = 1, yaw = 0.6, pitch = 0.3, yawVel = 0;
  let dragging = false, dragMoved = 0, lastPX = 0, lastPY = 0, lastPT = 0;
  let pointer = { x: 0, y: 0 };
  let tapAt = -10, tremble = 0;
  let startTime = null, lastFrame = 0, bloomFired = false, burstFired = false, burstAt = -100;
  let interacted = false, paused = false;
  let frameEMA = 16.7, slowFor = 0;

  function applyLevel() {
    const pr = Math.min(window.devicePixelRatio || 1, LEVELS[level].pr);
    renderer.setPixelRatio(pr);
    renderer.setSize(W, H, false);
    composer.setPixelRatio(pr);
    composer.setSize(W, H);
    bloomPass.resolution.set((W * pr) / 2, (H * pr) / 2);
  }

  function resize() {
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    // the same close-up framing as the ASCII version
    baseS = Math.min(H * 0.215, W * 0.3);
    cy = H * 0.67;
    shiftY = -(cy - H / 2) / baseS;
    stemLen = (H - cy) / baseS + 1;
    camera.aspect = W / H;
    camera.fov = (2 * Math.atan(H / (2 * baseS * D)) * 180) / Math.PI;
    camera.updateProjectionMatrix();
    buildStem(stemLen * 1.6);
    if (!pointer.x) pointer = { x: W * 0.25, y: H * 0.15 };
    // stars spread over the view, far behind
    const u = (2 * Math.tan((camera.fov * Math.PI) / 360) * (D + 40)) / H;
    for (let i = 0; i < STARS; i++) {
      starPos[i * 3] = (Math.random() - 0.5) * W * u;
      starPos[i * 3 + 1] = (0.5 - Math.random() * 0.85) * H * u;
      starPos[i * 3 + 2] = -40;
    }
    starGeo.attributes.position.needsUpdate = true;
    applyLevel();
  }
  const unitsPerPx = (z) => (2 * Math.tan((camera.fov * Math.PI) / 360) * (D - z)) / H;

  // ---------- per-frame geometry ----------
  const P = petals.pos, PN = petals.nrm, SP = stamens.pos, SN = stamens.nrm;
  const dummy = new THREE.Object3D();
  const Yaxis = new THREE.Vector3(0, 1, 0), tmpV = new THREE.Vector3();
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);

  // write one tube ring per centre point, with a parallel-transported frame
  function writeTube(arr, nrm, vOff, pts, radiusAt, n) {
    let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i <= n; i++) {
      const i0 = Math.max(0, i - 1), i1 = Math.min(n, i + 1);
      let tx = pts[i1 * 3] - pts[i0 * 3], ty = pts[i1 * 3 + 1] - pts[i0 * 3 + 1], tz = pts[i1 * 3 + 2] - pts[i0 * 3 + 2];
      const tl = Math.hypot(tx, ty, tz) || 1;
      tx /= tl; ty /= tl; tz /= tl;
      if (i === 0) {
        // any vector not parallel to the tangent starts the frame
        const hx = Math.abs(ty) < 0.9 ? 0 : 1, hy = Math.abs(ty) < 0.9 ? 1 : 0;
        nx = ty * 0 - tz * hy; ny = tz * hx - tx * 0; nz = tx * hy - ty * hx;
      } else {
        const d = nx * tx + ny * ty + nz * tz;
        nx -= tx * d; ny -= ty * d; nz -= tz * d;
      }
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;
      const bx = ty * nz - tz * ny, by = tz * nx - tx * nz, bz = tx * ny - ty * nx; // T x N
      const r = radiusAt(i / n);
      for (let k = 0; k < RS; k++) {
        const a = (k / RS) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        const ox = ca * nx + sa * bx, oy = ca * ny + sa * by, oz = ca * nz + sa * bz;
        const v = (vOff + i * RS + k) * 3;
        arr[v] = pts[i * 3] + ox * r; arr[v + 1] = pts[i * 3 + 1] + oy * r; arr[v + 2] = pts[i * 3 + 2] + oz * r;
        nrm[v] = ox; nrm[v + 1] = oy; nrm[v + 2] = oz;
      }
    }
  }
  const linePts = new Float32Array((NSA + 1) * 3);
  const pedPts = new Float32Array((NPA + 1) * 3);
  const stamenRadius = (s) => 0.0105 - 0.004 * s;
  const pedRadius = () => 0.018;

  function updateFlower(T, t) {
    const breathe = reduceMotion ? 0 : 1;
    let ai = 0; // anther index
    for (let fi = 0; fi < NF; fi++) {
      const f = FLORETS[fi];
      const tt = reduceMotion ? 99 : T - f.t0;
      const spread = EASE_IN_OUT(clamp01(tt / 1.7));
      const open = EASE_OUT(clamp01((tt - 0.45) / 2.6));
      const grow = reduceMotion ? 1 : spring(tt - 1.2, 1.6, 0.25);
      const lift = EASE_IN_OUT(clamp01((tt - 1.5) / 2.2));
      const ripe = EASE_OUT(clamp01((tt - 2.7) / 0.9));

      const cph = Math.cos(f.phi), sph = Math.sin(f.phi);
      const e = lerp(1.32, f.elev, spread);
      const ped = f.ped * lerp(0.4, 1, spread);
      const ox = Math.cos(e) * cph, oy = Math.sin(e), oz = Math.cos(e) * sph;
      const bx = ox * ped, by = oy * ped, bz = oz * ped;
      const ae = lerp(1.42, f.elev + 0.1, spread);
      const ax = Math.cos(ae) * cph, ay = Math.sin(ae), az = Math.cos(ae) * sph;
      let ux = -ax * ay, uy = 1 - ay * ay, uz = -az * ay;
      const ul = Math.hypot(ux, uy, uz) || 1;
      ux /= ul; uy /= ul; uz /= ul;
      const vx = ay * uz - az * uy, vy = az * ux - ax * uz, vz = ax * uy - ay * ux;

      // pedicel
      for (let i = 0; i <= NPA; i++) {
        const s = i / NPA;
        pedPts[i * 3] = ox * ped * s; pedPts[i * 3 + 1] = oy * ped * s - 0.02; pedPts[i * 3 + 2] = oz * ped * s;
      }
      writeTube(pedicels.pos, pedicels.nrm, fi * VP, pedPts, pedRadius, NPA);

      // petals
      for (let ti = 0; ti < 6; ti++) {
        const tp = f.tepals[ti];
        const cp = Math.cos(tp.psi), sp = Math.sin(tp.psi);
        const rx = ux * cp + vx * sp, ry = uy * cp + vy * sp, rz = uz * cp + vz * sp;
        const qx = -ux * sp + vx * cp, qy = -uy * sp + vy * cp, qz = -uz * sp + vz * cp;
        const L = tp.len * lerp(0.36, 1, open);
        const Wd = tp.w * lerp(0.55, 1, open);
        const th0 = lerp(0.04, tp.open0, open);
        let px = bx, py = by, pz = bz;
        const vBase = (fi * 6 + ti) * VT;
        for (let i = 0; i <= NA; i++) {
          const s = i / NA;
          const roll = clamp01(open * 1.45 - s * 0.45);
          const th = th0 + tp.curl * Math.pow(s, 1.25) * roll;
          const ct = Math.cos(th), st = Math.sin(th);
          const tx = ax * ct + rx * st, ty = ay * ct + ry * st, tz = az * ct + rz * st;
          if (i > 0) { px += (tx * L) / NA; py += (ty * L) / NA; pz += (tz * L) / NA; }
          const n0x = ty * qz - tz * qy, n0y = tz * qx - tx * qz, n0z = tx * qy - ty * qx;
          const tw = tp.twist * s * open, ctw = Math.cos(tw), stw = Math.sin(tw);
          const wx = qx * ctw + n0x * stw, wy = qy * ctw + n0y * stw, wz = qz * ctw + n0z * stw;
          const nx = n0x * ctw - qx * stw, ny = n0y * ctw - qy * stw, nz = n0z * ctw - qz * stw;
          const wid = Wd * (0.22 * (1 - s) + Math.pow(Math.sin(Math.PI * Math.pow(s, 0.85)), 0.75)) * (1 - Math.pow(s, 8));
          const flutter = breathe * 0.006 * Math.sin(t * 1.7 + tp.ph + s * 5) * s;
          const trem = tremble * 0.03 * Math.sin(t * 40 + tp.ph + s * 7);
          for (let j = 0; j < NC; j++) {
            const q = (j / (NC - 1)) * 2 - 1, q2 = q * q;
            const crinkle = open * 0.02 * q2 * q2 * Math.sin(s * 38 + tp.ph + q * 2 + t * 0.6 * breathe);
            const cup = -0.28 * wid * q2;
            const off = crinkle + cup + flutter + trem;
            const v = (vBase + i * NC + j) * 3;
            P[v] = px + wx * wid * q + nx * off;
            P[v + 1] = py + wy * wid * q + ny * off;
            P[v + 2] = pz + wz * wid * q + nz * off;
            let cnx = nx + wx * q * 0.56, cny = ny + wy * q * 0.56, cnz = nz + wz * q * 0.56;
            const cl = Math.hypot(cnx, cny, cnz) || 1;
            PN[v] = cnx / cl; PN[v + 1] = cny / cl; PN[v + 2] = cnz / cl;
          }
        }
      }

      // stamens + pistil
      for (let si = 0; si < 7; si++) {
        const sm = f.stamens[si];
        const cp = Math.cos(sm.psi), sp = Math.sin(sm.psi);
        const rx = ux * cp + vx * sp, ry = uy * cp + vy * sp, rz = uz * cp + vz * sp;
        let d0x = ax + rx * sm.spread, d0y = ay + ry * sm.spread, d0z = az + rz * sm.spread;
        const dl0 = Math.hypot(d0x, d0y, d0z);
        d0x /= dl0; d0y /= dl0; d0z /= dl0;
        const L = sm.len * (0.16 + 0.84 * grow);
        let px = bx + ax * 0.06, py = by + ay * 0.06, pz = bz + az * 0.06;
        let dx = d0x, dy = d0y, dz = d0z;
        const sway = breathe * Math.sin(t * 1.1 + sm.ph) * 0.03;
        const shiver = tremble * 0.12 * Math.sin(t * 34 + sm.ph);
        linePts[0] = px; linePts[1] = py; linePts[2] = pz;
        for (let i = 1; i <= NSA; i++) {
          const s = i / NSA;
          const w = (Math.pow(s, 1.6) * sm.lift + smooth(0.8, 1, s) * 0.18) * lift;
          dx = d0x * (1 - w) + rx * (sway + shiver) * s;
          dy = d0y * (1 - w) + w + ry * (sway + shiver) * s;
          dz = d0z * (1 - w) + rz * (sway + shiver) * s;
          const dl = Math.hypot(dx, dy, dz) || 1;
          dx /= dl; dy /= dl; dz /= dl;
          px += (dx * L) / NSA; py += (dy * L) / NSA; pz += (dz * L) / NSA;
          linePts[i * 3] = px; linePts[i * 3 + 1] = py; linePts[i * 3 + 2] = pz;
        }
        writeTube(SP, SN, (fi * 7 + si) * VS, linePts, sm.style ? (s) => 0.0085 - 0.002 * s : stamenRadius, NSA);

        if (!sm.style) {
          if (ripe > 0.02) {
            // anther lies across the filament tip
            tmpV.set(dz, 0, -dx); // d x up
            if (tmpV.lengthSq() < 1e-6) tmpV.set(1, 0, 0);
            tmpV.normalize();
            dummy.position.set(px + dx * 0.012, py + dy * 0.012, pz + dz * 0.012);
            dummy.quaternion.setFromUnitVectors(Yaxis, tmpV);
            const sc = 0.35 + 0.65 * ripe;
            dummy.scale.set(sc, sc, sc);
            dummy.updateMatrix();
            anthers.setMatrixAt(ai, dummy.matrix);
          } else anthers.setMatrixAt(ai, hidden);
          ai++;
        } else {
          dummy.position.set(px, py, pz);
          dummy.quaternion.identity();
          const sc = grow > 0.5 ? 1 : 0;
          dummy.scale.set(sc, sc, sc);
          dummy.updateMatrix();
          stigmas.setMatrixAt(fi, dummy.matrix);
        }
      }
    }

    // bracts: hug the bud, then part and hang down, spent
    const bopen = reduceMotion ? 1 : EASE_IN_OUT(clamp01((T - BRACTS_AT) / BRACTS_DUR));
    for (let b = 0; b < 2; b++) {
      const phi = firstPhi + 0.5 + b * Math.PI;
      const cph = Math.cos(phi), sph = Math.sin(phi);
      const elev0 = lerp(1.45, -0.7, bopen);
      const L = 0.34, Wd = 0.065;
      let x = 0, y = -0.04, z = 0;
      const qx = -sph, qz = cph;
      for (let i = 0; i <= BA; i++) {
        const s = i / BA;
        const el = elev0 - 0.9 * bopen * s * s;
        const tx = Math.cos(el) * cph, ty = Math.sin(el), tz = Math.cos(el) * sph;
        if (i > 0) { x += (tx * L) / BA; y += (ty * L) / BA; z += (tz * L) / BA; }
        let nx = ty * qz, ny = tz * qx - tx * qz, nz = -ty * qx;
        const nl = Math.hypot(nx, ny, nz) || 1;
        nx /= nl; ny /= nl; nz /= nl;
        const wid = Wd * Math.sin(Math.PI * Math.min(1, s * 0.95 + 0.05));
        for (let j = 0; j < BC; j++) {
          const q = (j / (BC - 1)) * 2 - 1;
          const v = (b * VB + i * BC + j) * 3;
          bracts.pos[v] = x + qx * wid * q; bracts.pos[v + 1] = y; bracts.pos[v + 2] = z + qz * wid * q;
          bracts.nrm[v] = nx; bracts.nrm[v + 1] = ny; bracts.nrm[v + 2] = nz;
        }
      }
    }

    for (const m of [petals, stamens, pedicels, bracts]) { m.posAttr.needsUpdate = true; m.nrmAttr.needsUpdate = true; }
    anthers.instanceMatrix.needsUpdate = true;
    stigmas.instanceMatrix.needsUpdate = true;
  }

  // ---------- frame ----------
  function frame(now) {
    requestAnimationFrame(frame);
    if (paused) return;
    if (now - lastFrame < 15.5) return; // 60fps is plenty, even on 120Hz+ screens
    const dt = Math.min(0.1, (now - (lastFrame || now)) / 1000);
    lastFrame = now;
    const workStart = performance.now();
    const t = now / 1000;
    const T = startTime === null ? -1 : reduceMotion ? 1e6 : (now - startTime) / 1000;

    if (!dragging) {
      yaw += yawVel * dt + (reduceMotion ? 0 : 0.09 * dt);
      yawVel *= Math.pow(0.06, dt);
    }
    const since = t - tapAt;
    tremble = reduceMotion ? 0 : Math.exp(-since * 3.2) * (since < 3 ? 1 : 0);
    zoom += (zoomTarget - zoom) * (1 - Math.exp(-dt * 7));

    // key light comes from where her pointer is
    const S = baseS * zoom;
    key.position.set((pointer.x - W / 2) / (S * 2.2), -(pointer.y - (cy - S)) / (S * 2.2), 1.1);

    let bloom = 0, headY = 0;
    if (T >= 0) {
      flower.visible = true;
      const g = reduceMotion ? 1 : EASE_OUT(clamp01(T / GROW));
      const hs = smooth(0.5, 1, g);
      headY = -(1 - g) * stemLen * 1.15;
      const sway = reduceMotion ? 0 : Math.sin(t * 0.55) * 0.025 + Math.sin(t * 1.3) * 0.008 + tremble * 0.02 * Math.sin(since * 22);
      flower.rotation.set(pitch, yaw, sway);
      flower.position.set(0, shiftY + headY, 0);
      flower.scale.setScalar(zoom);
      head.visible = hs > 0.01;
      head.scale.setScalar(Math.max(hs, 0.001));
      if (head.visible) updateFlower(T, t);
      bloom = reduceMotion ? 1 : clamp01((T - FLORETS_AT) / (DONE_AT - FLORETS_AT));

      if (!burstFired && T >= DONE_AT - 0.8) {
        burstFired = true;
        burstAt = t;
        if (!reduceMotion) {
          for (let i = 0; i < 70; i++) {
            const a = Math.random() * Math.PI * 2, el = rand(-0.2, 1.2), sp = rand(0.5, 1.6);
            motes.push({
              x: Math.cos(a) * 0.3, y: 0.9 + rand(0, 0.8), z: Math.sin(a) * 0.3,
              vx: Math.cos(a) * Math.cos(el) * sp, vy: Math.sin(el) * sp, vz: Math.sin(a) * Math.cos(el) * sp,
              ph: rand(0, 6.28), life: rand(2.5, 5.5), burst: true,
            });
          }
        }
      }
    }
    const burst = reduceMotion ? 0 : Math.exp(-Math.max(0, t - burstAt) * 1.4) * (t >= burstAt ? 1 : 0);

    // pollen
    const appear = smooth(0.3, 1, bloom);
    let mc = 0;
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
      if (mc >= MAX_MOTES || appear <= 0) continue;
      const tw = 0.5 + 0.5 * Math.sin(t * 2.3 + m.ph * 3);
      const life = m.burst ? Math.min(1, m.life / 1.5) : 1;
      const l = (0.35 + 0.65 * tw) * appear * life;
      motePos[mc * 3] = m.x; motePos[mc * 3 + 1] = m.y; motePos[mc * 3 + 2] = m.z;
      moteCol[mc * 3] = 1.0 * l; moteCol[mc * 3 + 1] = 0.72 * l; moteCol[mc * 3 + 2] = 0.3 * l;
      mc++;
    }
    moteGeo.setDrawRange(0, mc);
    moteGeo.attributes.position.needsUpdate = true;
    moteGeo.attributes.color.needsUpdate = true;

    // tapped-loose petals
    for (let i = drift.length - 1; i >= 0; i--) {
      const p = drift[i];
      p.vy -= 0.35 * dt;
      p.vx *= Math.pow(0.6, dt); p.vz *= Math.pow(0.6, dt);
      p.x += (p.vx + Math.sin(t * 1.6 + p.ph) * 0.12) * dt;
      p.y += Math.max(p.vy, -0.55) * dt;
      p.z += p.vz * dt;
      p.rx += p.sx * dt; p.ry += p.sy * dt;
      p.life -= dt;
      if (p.life <= 0) drift.splice(i, 1);
    }
    drifts.count = Math.min(drift.length, MAX_DRIFT);
    for (let i = 0; i < drifts.count; i++) {
      const p = drift[i];
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(p.rx, p.ry, 0);
      const sc = Math.min(1, p.life) * zoom;
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      drifts.setMatrixAt(i, dummy.matrix);
    }
    drifts.instanceMatrix.needsUpdate = true;

    // background: out-of-focus lights slide as the flower turns, like real depth
    const zB = -12, uB = unitsPerPx(zB);
    for (const b of bokeh) {
      const span = W + b.r * 2;
      const xpx = ((((b.x * W + yaw * b.depth * 140) % span) + span) % span) - b.r;
      const ypx = b.y * H + (reduceMotion ? 0 : Math.sin(t * 0.2 + b.ph) * 12 * b.depth);
      b.sp.position.set((xpx - W / 2) * uB, -(ypx - H / 2) * uB, zB);
      b.sp.scale.setScalar(b.r * 2 * uB);
      b.sp.material.opacity = b.a * (0.45 + 0.55 * bloom) * (reduceMotion ? 1 : 0.85 + 0.15 * Math.sin(t * 0.5 + b.ph));
    }
    const zH = -2.5, kH = (D - zH) / D;
    halo.position.set(0, (shiftY + headY + 0.6) * kH, zH);
    halo.scale.setScalar(5.5 * zoom * kH);
    halo.material.opacity = 0.09 * bloom + 0.06 * tremble + 0.14 * burst;
    for (let i = 0; i < STARS; i++) {
      const a = reduceMotion ? 0.6 : 0.5 + 0.5 * Math.sin(t * starPh[i][1] + starPh[i][0]);
      const l = 0.15 + 0.7 * a;
      starCol[i * 3] = 0.94 * l; starCol[i * 3 + 1] = 0.87 * l; starCol[i * 3 + 2] = 0.91 * l;
    }
    starGeo.attributes.color.needsUpdate = true;

    bloomPass.strength = 0.5 + 0.4 * burst;
    if (LEVELS[level].bloom) composer.render();
    else renderer.render(scene, camera);

    // adaptive quality: if frames come too slowly for a while, step down once
    frameEMA = frameEMA * 0.92 + dt * 1000 * 0.08;
    slowFor = frameEMA > 24 ? slowFor + dt : 0;
    if (slowFor > 1.5 && level < LEVELS.length - 1) {
      level++;
      applyLevel();
      slowFor = 0;
      frameEMA = 16.7;
    }
    workMs = workMs * 0.9 + (performance.now() - workStart) * 0.1;

    if (T >= DONE_AT && !bloomFired) {
      bloomFired = true;
      window.dispatchEvent(new Event('field:bloomed'));
    }
  }
  let workMs = 4;

  // ---------- interaction (same as lily.js) ----------
  function noteInteraction() {
    if (interacted) return;
    interacted = true;
    window.dispatchEvent(new Event('field:interact'));
  }
  function tap() {
    tapAt = performance.now() / 1000;
    if (!reduceMotion) {
      const hy = shiftY + 0.4;
      for (let i = 0; i < 10 && drift.length < MAX_DRIFT; i++) {
        drift.push({
          x: rand(-1.3, 1.3) * zoom, y: hy + rand(-0.6, 0.9) * zoom, z: rand(-0.4, 0.8),
          vx: rand(-0.2, 0.3), vy: rand(0.1, 0.4), vz: rand(-0.1, 0.2),
          rx: rand(0, 6.28), ry: rand(0, 6.28), sx: rand(-3, 3), sy: rand(-2.5, 2.5),
          ph: rand(0, 6.28), life: rand(3, 6),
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
    if (performance.now() - lastPT > 80) yawVel = 0;
    yawVel = Math.max(-4, Math.min(4, yawVel));
    if (dragMoved < 6) tap();
  });
  canvas.addEventListener('pointercancel', () => { dragging = false; });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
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

  const api = {
    start() { if (startTime === null) startTime = performance.now(); },
    pause() { paused = true; },
    resume() { paused = false; lastFrame = 0; },
    stats() {
      return {
        renderer: 'webgl', level, pixelRatio: renderer.getPixelRatio(), bloom: LEVELS[level].bloom,
        frameMs: +frameEMA.toFixed(1), cpuMs: +workMs.toFixed(1),
      };
    },
  };
  const queued = calls.splice(0);
  window.Field = api;
  queued.forEach((c) => api[c]());
}

main().catch(fallbackToAscii);
