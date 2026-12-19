/*!
 * Farmer's Life — 3D farm overview.
 * The scene is pure presentation: every number comes from farm-core.js,
 * which works it out from the clock (see that file's header).
 */
import * as THREE from 'three';
import { OrbitControls } from './vendor/three/OrbitControls.js';
import * as Core from './farm-core.js';

const { DAY, CROPS, CROP_KEYS, WILT_AT } = Core;
const clamp = Core.clamp;
const lerp = Core.lerp;
const smooth = Core.smooth;

const FAST = location.hash.startsWith('#fast');
if (FAST) document.body.classList.add('fast');

/* ============================== persistence ============================= */

const LS_KEY = 'farm.v1';

function freshFarm() {
  const now = Date.now();
  return {
    founding: now,
    plots: Array.from({ length: 12 }, () => null),
    bushels: 0,
    planted: 0,
    harvested: 0,
    wateredAt: now,
    mode: FAST ? 'fast' : 'normal'
  };
}

function loadFarm() {
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch (e) {}
  if (!raw || typeof raw.founding !== 'number' ||
      raw.founding > Date.now() + 60000 || raw.founding < 0) {
    const f = freshFarm();
    try { localStorage.setItem(LS_KEY, JSON.stringify(f)); } catch (e) {}
    return f;
  }
  const plots = Array.from({ length: 12 }, (_, i) => {
    const p = Array.isArray(raw.plots) ? raw.plots[i] : null;
    if (!p || !CROPS[p.crop] || typeof p.plantedAt !== 'number') return null;
    return {
      crop: p.crop,
      plantedAt: p.plantedAt,
      wateredAt: typeof p.wateredAt === 'number' ? p.wateredAt : p.plantedAt
    };
  });
  return {
    founding: raw.founding,
    plots,
    bushels: Number(raw.bushels) || 0,
    planted: Number(raw.planted) || 0,
    harvested: Number(raw.harvested) || 0,
    wateredAt: typeof raw.wateredAt === 'number' ? raw.wateredAt : raw.founding,
    mode: raw.mode || 'normal'
  };
}

let farm = loadFarm();
function saveFarm() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(farm)); } catch (e) {}
}

/* ================================= clock ================================ */

let offsetMs = 0; // time travel (Farm.seekTo) — used by the screenshot rig

function worldAt(now) {
  return Core.computeWorld({ founding: farm.founding, fast: FAST, offsetMs, now });
}

/* ================================ renderer ============================== */

const canvas = document.getElementById('scene');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
} catch (e) {
  const toast = document.getElementById('toast');
  toast.textContent = '😢 Your browser could not start WebGL, so the farm cannot be drawn.';
  toast.classList.add('show');
  throw e;
}
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#8ecaf7');
scene.fog = new THREE.Fog('#8ecaf7', 45, 120);

const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 300);
camera.position.set(16.5, 15.5, 19);

const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 0.6, 0);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.enablePan = false;
controls.minDistance = 12;
controls.maxDistance = 46;
controls.minPolarAngle = 0.35;
controls.maxPolarAngle = 1.32;
controls.update();

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  // canvas is a replaced element: `inset:0` alone would keep its intrinsic
  // (buffer) size and overflow the viewport on HiDPI — pin the CSS box.
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

/* ================================= lights =============================== */

const sun = new THREE.DirectionalLight('#fff2d8', 1.0);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -18;
sun.shadow.camera.right = 18;
sun.shadow.camera.top = 15;
sun.shadow.camera.bottom = -15;
sun.shadow.camera.near = 5;
sun.shadow.camera.far = 140;
sun.shadow.bias = -0.0004;
sun.shadow.camera.updateProjectionMatrix();
scene.add(sun, sun.target);

const hemi = new THREE.HemisphereLight('#bfe3ff', '#6a8f5a', 0.75);
scene.add(hemi);

/* ================================ palette =============================== */

function hex(c) {
  const s = c.replace('#', '');
  return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
}
function mix(a, b, t) {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}
function css(c) {
  return `rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})`;
}

/* Vertical gradient sky, repainted whenever the light changes. */
const skyCanvas = document.createElement('canvas');
skyCanvas.width = 2;
skyCanvas.height = 128;
const skyCtx = skyCanvas.getContext('2d');
const skyTex = new THREE.CanvasTexture(skyCanvas);
skyTex.colorSpace = THREE.SRGBColorSpace;
function paintSky(cols) {
  const g = skyCtx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, css(cols[0]));
  g.addColorStop(0.55, css(cols[1]));
  g.addColorStop(1, css(cols[2]));
  skyCtx.fillStyle = g;
  skyCtx.fillRect(0, 0, 2, 128);
  skyTex.needsUpdate = true;
}
scene.background = skyTex;

const SKY_STOPS = [
  { e: -1.00, c: ['#05081a', '#0d1430', '#1a2348'].map(hex) },
  { e: -0.30, c: ['#242a58', '#5c4a88', '#dd8a5c'].map(hex) },
  { e:  0.02, c: ['#3c4f90', '#de8068', '#ffd9a2'].map(hex) },
  { e:  0.45, c: ['#4a9fe8', '#8ecaf7', '#dcefff'].map(hex) },
  { e:  1.00, c: ['#3f92e0', '#7fc0f5', '#cfeaff'].map(hex) }
];
function skyAt(e) {
  if (e <= SKY_STOPS[0].e) return SKY_STOPS[0].c;
  for (let i = 0; i < SKY_STOPS.length - 1; i++) {
    const a = SKY_STOPS[i], b = SKY_STOPS[i + 1];
    if (e <= b.e) {
      const t = (e - a.e) / (b.e - a.e);
      return [0, 1, 2].map(k => [
        lerp(a.c[k][0], b.c[k][0], t),
        lerp(a.c[k][1], b.c[k][1], t),
        lerp(a.c[k][2], b.c[k][2], t)
      ]);
    }
  }
  return SKY_STOPS[SKY_STOPS.length - 1].c;
}

const SEASON_GROUND = {
  winter: hex('#e9eef3'), spring: hex('#7ec850'),
  summer: hex('#58a83c'), autumn: hex('#b99a4a')
};
const SEASON_FOLIAGE = {
  winter: hex('#cfdce4'), spring: hex('#5fb85a'),
  summer: hex('#3f9e4d'), autumn: hex('#c98f3e')
};
const SOIL_WET = new THREE.Color('#4a3220');
const SOIL_DRY = new THREE.Color('#8a6a44');
const WILT_COLOR = new THREE.Color('#9a7a3a');

/* ================================= ground =============================== */

const groundMat = new THREE.MeshStandardMaterial({ color: '#7ec850', roughness: 1, flatShading: true });
const ground = new THREE.Mesh(new THREE.PlaneGeometry(260, 200), groundMat);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

const pathMesh = new THREE.Mesh(
  new THREE.BoxGeometry(9.5, 0.06, 1.6),
  new THREE.MeshStandardMaterial({ color: '#cfb78c', roughness: 1 })
);
pathMesh.position.set(-6.5, 0.03, -6.0);
pathMesh.receiveShadow = true;
scene.add(pathMesh);

/* ================================== plots =============================== */

const PLOT_W = 3.4, PLOT_D = 2.9;
const plotDefs = [];
for (let j = 0; j < 3; j++) {
  for (let i = 0; i < 4; i++) {
    plotDefs.push({ x: (i - 1.5) * 4.3, z: (j - 1) * 3.4 });
  }
}

const SOIL_TOP = 0.24;
const plots = [];
const hitMeshes = [];

const hitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
const hoverMat = new THREE.MeshBasicMaterial({
  color: '#ffffff', transparent: true, opacity: 0, depthWrite: false
});

for (let idx = 0; idx < plotDefs.length; idx++) {
  const def = plotDefs[idx];
  const g = new THREE.Group();
  g.position.set(def.x, 0, def.z);

  const soilMat = new THREE.MeshStandardMaterial({ color: '#6b4a2e', roughness: 1, flatShading: true });
  const soil = new THREE.Mesh(new THREE.BoxGeometry(PLOT_W, 0.24, PLOT_D), soilMat);
  soil.position.y = 0.12;
  soil.receiveShadow = true;
  g.add(soil);

  // furrow ridges
  const ridgeMat = new THREE.MeshStandardMaterial({ color: '#7a5636', roughness: 1, flatShading: true });
  for (let r = 0; r < 4; r++) {
    const ridge = new THREE.Mesh(new THREE.BoxGeometry(PLOT_W - 0.35, 0.08, 0.42), ridgeMat);
    ridge.position.set(0, 0.27, -PLOT_D / 2 + 0.5 + r * 0.63);
    ridge.receiveShadow = true;
    g.add(ridge);
  }

  const hover = new THREE.Mesh(new THREE.PlaneGeometry(PLOT_W + 0.15, PLOT_D + 0.15), hoverMat.clone());
  hover.rotation.x = -Math.PI / 2;
  hover.position.y = 0.33;
  g.add(hover);

  const hit = new THREE.Mesh(new THREE.BoxGeometry(PLOT_W, 1.6, PLOT_D), hitMat);
  hit.position.y = 0.8;
  hit.userData.plotIdx = idx;
  g.add(hit);
  hitMeshes.push(hit);

  scene.add(g);
  plots.push({ def, group: g, soilMat, hover, idx, cropGroup: null, sparkle: null });
}

/* =========================== scenery: house etc ========================= */

const windowMats = [];
function buildHouse() {
  const h = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: '#f2e7d0', roughness: 0.95, flatShading: true });
  const body = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.6, 3.4), bodyMat);
  body.position.y = 1.3;
  body.castShadow = body.receiveShadow = true;
  h.add(body);

  const roof = new THREE.Mesh(
    new THREE.ConeGeometry(3.1, 1.9, 4),
    new THREE.MeshStandardMaterial({ color: '#c0554f', roughness: 0.9, flatShading: true })
  );
  roof.rotation.y = Math.PI / 4;
  roof.position.y = 2.6 + 0.95;
  roof.castShadow = true;
  h.add(roof);

  const door = new THREE.Mesh(
    new THREE.BoxGeometry(0.1, 1.9, 0.95),
    new THREE.MeshStandardMaterial({ color: '#7a5133', roughness: 1 })
  );
  door.position.set(2.12, 0.95, 0.35);
  h.add(door);

  for (const [x, y, z, ry] of [[2.12, 1.7, -0.9, 0], [0.7, 1.7, 1.72, Math.PI / 2], [-1.2, 1.7, 1.72, Math.PI / 2]]) {
    const wm = new THREE.MeshStandardMaterial({
      color: '#cfe9ff', emissive: '#ffcf6e', emissiveIntensity: 0, roughness: 0.4
    });
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.7, 0.1), wm);
    win.position.set(x, y, z);
    win.rotation.y = ry;
    h.add(win);
    windowMats.push(wm);
  }

  const chimney = new THREE.Mesh(
    new THREE.BoxGeometry(0.5, 1.3, 0.5),
    new THREE.MeshStandardMaterial({ color: '#a08a74', roughness: 1 })
  );
  chimney.position.set(-1.1, 3.5, -0.6);
  chimney.castShadow = true;
  h.add(chimney);

  h.position.set(-11.5, 0, -6.5);
  h.rotation.y = -0.12;
  return h;
}
scene.add(buildHouse());

function buildFence() {
  const f = new THREE.Group();
  const x0 = -15, x1 = 15, z0 = -12, z1 = 12;
  const postMat = new THREE.MeshStandardMaterial({ color: '#d9c9a8', roughness: 1 });
  const postGeo = new THREE.BoxGeometry(0.16, 1.1, 0.16);
  const railMat = new THREE.MeshStandardMaterial({ color: '#c9b58c', roughness: 1 });

  const posts = [];
  for (let x = x0; x <= x1 + 0.01; x += 2.5) {
    if (Math.abs(x) > 1.6) posts.push([x, z1]);           // front, with a gate gap
    posts.push([x, z0]);
  }
  for (let z = z0 + 2.5; z < z1; z += 2.5) { posts.push([x0, z], [x1, z]); }
  for (const [x, z] of posts) {
    const p = new THREE.Mesh(postGeo, postMat);
    p.position.set(x, 0.55, z);
    p.castShadow = true;
    f.add(p);
  }
  const rails = [
    { axis: 'x', at: z1 }, { axis: 'x', at: z0 },
    { axis: 'z', at: x0 }, { axis: 'z', at: x1 }
  ];
  for (const r of rails) {
    for (const y of [0.5, 0.92]) {
      const len = r.axis === 'x' ? x1 - x0 : z1 - z0;
      const rail = new THREE.Mesh(
        new THREE.BoxGeometry(r.axis === 'x' ? len : 0.1, 0.1, r.axis === 'x' ? 0.1 : len),
        railMat
      );
      rail.position.set(r.axis === 'x' ? 0 : r.at, y, r.axis === 'x' ? r.at : 0);
      rail.castShadow = true;
      f.add(rail);
    }
  }
  return f;
}
scene.add(buildFence());

const treeFoliage = []; // { mats: [material], jitter }
function buildTree(x, z, scale = 1) {
  const t = new THREE.Group();
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.26, 1.4, 6),
    new THREE.MeshStandardMaterial({ color: '#7a5a3a', roughness: 1, flatShading: true })
  );
  trunk.position.y = 0.7;
  trunk.castShadow = true;
  t.add(trunk);

  const mat = new THREE.MeshStandardMaterial({ color: '#3f9e4d', roughness: 1, flatShading: true });
  const blobs = [
    [0, 1.9, 0, 1.15], [0.55, 1.55, 0.3, 0.8], [-0.5, 1.6, -0.25, 0.75], [0.1, 2.5, -0.15, 0.7]
  ];
  for (const [bx, by, bz, br] of blobs) {
    const b = new THREE.Mesh(new THREE.IcosahedronGeometry(br, 0), mat);
    b.position.set(bx, by, bz);
    b.castShadow = true;
    t.add(b);
  }
  t.position.set(x, 0, z);
  t.scale.setScalar(scale);
  treeFoliage.push({ mats: [mat], jitter: (x * 13 + z * 7) % 7 / 7 });
  return t;
}
scene.add(buildTree(-13.2, 4.5, 1.15));
scene.add(buildTree(-13.8, 9.5, 0.95));
scene.add(buildTree(12.6, -8.5, 1.1));
scene.add(buildTree(13.4, 1.5, 1.25));
scene.add(buildTree(12.2, 8.6, 0.9));
scene.add(buildTree(5.5, -10.6, 1.05));
scene.add(buildTree(18.5, -3, 1.4));
scene.add(buildTree(-19, 7, 1.3));

function buildScarecrow() {
  const s = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: '#8a6a44', roughness: 1 });
  const pole = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.4, 0.12), wood);
  pole.position.y = 1.2; pole.castShadow = true; s.add(pole);
  const arms = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.12, 0.12), wood);
  arms.position.y = 1.9; arms.castShadow = true; s.add(arms);
  const shirt = new THREE.Mesh(
    new THREE.BoxGeometry(0.55, 0.75, 0.3),
    new THREE.MeshStandardMaterial({ color: '#c0554f', roughness: 1, flatShading: true })
  );
  shirt.position.y = 1.62; shirt.castShadow = true; s.add(shirt);
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.27, 12, 10),
    new THREE.MeshStandardMaterial({ color: '#d9c48a', roughness: 1, flatShading: true })
  );
  head.position.y = 2.28; head.castShadow = true; s.add(head);
  const hat = new THREE.Mesh(
    new THREE.ConeGeometry(0.45, 0.42, 10),
    new THREE.MeshStandardMaterial({ color: '#e0c070', roughness: 1, flatShading: true })
  );
  hat.position.y = 2.62; hat.castShadow = true; s.add(hat);
  s.position.set(10.8, 0, -4.6);
  s.rotation.y = -0.4;
  return s;
}
scene.add(buildScarecrow());

/* ============================== sky objects ============================= */

const sunMesh = new THREE.Mesh(
  new THREE.SphereGeometry(2.1, 20, 16),
  new THREE.MeshBasicMaterial({ color: '#fff6d8' })
);
scene.add(sunMesh);
const moonMesh = new THREE.Mesh(
  new THREE.SphereGeometry(1.5, 18, 14),
  new THREE.MeshBasicMaterial({ color: '#f5f2de' })
);
scene.add(moonMesh);

const starGeo = new THREE.BufferGeometry();
{
  const rand = Core.mulberry32(0xc0ffee);
  const pos = new Float32Array(380 * 3);
  for (let i = 0; i < 380; i++) {
    const th = rand() * Math.PI * 2;
    const ph = Math.acos(lerp(0.05, 1, rand()));
    const r = 110;
    pos[i * 3] = Math.sin(ph) * Math.cos(th) * r;
    pos[i * 3 + 1] = Math.cos(ph) * r;
    pos[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * r;
  }
  starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
}
const starMat = new THREE.PointsMaterial({
  color: '#eef4ff', size: 0.9, transparent: true, opacity: 0, depthWrite: false,
  sizeAttenuation: true
});
const stars = new THREE.Points(starGeo, starMat);
scene.add(stars);

const clouds = [];
{
  const cloudMat = new THREE.MeshStandardMaterial({
    color: '#ffffff', roughness: 1, flatShading: true, transparent: true, opacity: 0.92
  });
  const rand = Core.mulberry32(1717);
  for (let i = 0; i < 7; i++) {
    const c = new THREE.Group();
    const n = 3 + Math.floor(rand() * 2);
    for (let k = 0; k < n; k++) {
      const b = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 0), cloudMat);
      b.position.set((k - n / 2) * 1.5 + rand(), rand() * 0.5, rand() * 0.8);
      b.scale.set(1.6 + rand(), 0.75 + rand() * 0.3, 1.1 + rand() * 0.5);
      c.add(b);
    }
    c.position.set(lerp(-40, 40, rand()), 15 + rand() * 6, lerp(-30, 25, rand()));
    c.userData = {
      baseX: c.position.x,
      baseY: c.position.y,
      speed: 0.6 + rand() * 0.8,
      mat: cloudMat
    };
    scene.add(c);
    clouds.push(c);
  }
}
const CLOUD_T0 = Date.now();
function wrap(x, lo, hi) {
  const span = hi - lo;
  return ((x - lo) % span + span) % span + lo;
}

/* =============================== weather ================================ */

const RAIN_N = 320;
const rainPos = new Float32Array(RAIN_N * 6);
const rainGeo = new THREE.BufferGeometry();
rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
const rain = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({
  color: '#a8cbe8', transparent: true, opacity: 0.55
}));
rain.frustumCulled = false;
rain.visible = false;
scene.add(rain);
{
  const rand = Core.mulberry32(4242);
  for (let i = 0; i < RAIN_N; i++) {
    rainPos[i * 6] = rainPos[i * 6 + 3] = lerp(-24, 24, rand());
    rainPos[i * 6 + 1] = lerp(0, 18, rand());
    rainPos[i * 6 + 4] = rainPos[i * 6 + 1] - 0.9;
    rainPos[i * 6 + 2] = rainPos[i * 6 + 5] = lerp(-18, 18, rand());
  }
}

const SNOW_N = 340;
const snowPos = new Float32Array(SNOW_N * 3);
const snowGeo = new THREE.BufferGeometry();
snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
const snow = new THREE.Points(snowGeo, new THREE.PointsMaterial({
  color: '#ffffff', size: 0.22, transparent: true, opacity: 0.9, depthWrite: false
}));
snow.frustumCulled = false;
snow.visible = false;
scene.add(snow);
{
  const rand = Core.mulberry32(4343);
  for (let i = 0; i < SNOW_N; i++) {
    snowPos[i * 3] = lerp(-26, 26, rand());
    snowPos[i * 3 + 1] = lerp(0, 20, rand());
    snowPos[i * 3 + 2] = lerp(-20, 20, rand());
  }
}

/* ============================ particle bursts =========================== */

class Burst {
  constructor(n = 120) {
    this.n = n;
    this.pos = new Float32Array(n * 3);
    this.col = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.life = new Float32Array(n);
    this.head = 0;
    for (let i = 0; i < n; i++) this.pos[i * 3 + 1] = -999;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({
      size: 0.2, vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false
    }));
    this.points.frustumCulled = false;
    scene.add(this.points);
  }
  spawn(x, y, z, color, count = 16, speed = 3.2, up = 4.6) {
    const c = new THREE.Color(color);
    for (let k = 0; k < count; k++) {
      const i = this.head = (this.head + 1) % this.n;
      this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.4 + Math.random() * 0.8);
      this.vel[i * 3] = Math.cos(a) * s;
      this.vel[i * 3 + 1] = up * (0.5 + Math.random() * 0.8);
      this.vel[i * 3 + 2] = Math.sin(a) * s;
      this.col[i * 3] = c.r; this.col[i * 3 + 1] = c.g; this.col[i * 3 + 2] = c.b;
      this.life[i] = 0.7 + Math.random() * 0.5;
    }
    this.points.geometry.attributes.color.needsUpdate = true;
  }
  update(dt) {
    let any = false;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue;
      any = true;
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.pos[i * 3 + 1] = -999; continue; }
      this.vel[i * 3 + 1] -= 9.5 * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      if (this.pos[i * 3 + 1] < 0.1) this.pos[i * 3 + 1] = 0.1;
    }
    if (any) this.points.geometry.attributes.position.needsUpdate = true;
  }
}
const burst = new Burst();

/* =============================== the crops ============================== */

function mat(color) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.9, flatShading: true });
}

/** Builders return { group, update({g, wilt, ripe, t}) } */
const cropBuilders = {
  potato() {
    const group = new THREE.Group();
    const leafMats = [mat('#4f9e4d'), mat('#5cb357'), mat('#479045')];
    const blobs = [[0, 0.34, 0, 0.3], [0.28, 0.26, 0.2, 0.24], [-0.26, 0.28, -0.18, 0.25], [0.05, 0.3, -0.3, 0.22], [-0.1, 0.32, 0.28, 0.22]];
    blobs.forEach(([x, y, z, r], i) => {
      const b = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), leafMats[i % 3]);
      b.position.set(x, y, z);
      b.castShadow = true;
      group.add(b);
    });
    const flowerMat = mat('#ffe27a');
    const flowers = [];
    for (let i = 0; i < 3; i++) {
      const f = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), flowerMat);
      f.position.set(Math.cos(i * 2.1) * 0.22, 0.55, Math.sin(i * 2.1) * 0.22);
      f.visible = false;
      group.add(f);
      flowers.push(f);
    }
    const tuberMat = mat('#c99a5e');
    const tubers = [];
    for (let i = 0; i < 3; i++) {
      const tb = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), tuberMat);
      tb.scale.y = 0.8;
      tb.position.set(Math.cos(i * 2.4 + 1) * 0.42, 0.1, Math.sin(i * 2.4 + 1) * 0.38);
      tb.visible = false;
      group.add(tb);
      tubers.push(tb);
    }
    return {
      group,
      update({ ripe }) {
        flowers.forEach(f => (f.visible = ripe));
        tubers.forEach(tb => (tb.visible = ripe));
      }
    };
  },

  wheat() {
    const group = new THREE.Group();
    const stalkMat = mat('#7cb342');
    const headMat = mat('#e8c54a');
    const stalks = [];
    const rand = Core.mulberry32(99);
    for (let i = 0; i < 16; i++) {
      const s = new THREE.Group();
      const h = 0.9 + rand() * 0.35;
      const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.05, h, 0.05), stalkMat);
      stalk.position.y = h / 2;
      stalk.castShadow = true;
      s.add(stalk);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.26, 0.1), headMat);
      head.position.y = h + 0.1;
      head.visible = false;
      s.add(head);
      s.position.set(lerp(-1.2, 1.2, rand()), 0, lerp(-0.9, 0.9, rand()));
      s.userData = { phase: rand() * Math.PI * 2, head };
      group.add(s);
      stalks.push(s);
    }
    return {
      group,
      update({ g, ripe, t }) {
        for (const s of stalks) {
          s.rotation.z = Math.sin(t * 1.8 + s.userData.phase) * 0.07 * (0.4 + g);
          s.userData.head.visible = ripe;
        }
      }
    };
  },

  carrot() {
    const group = new THREE.Group();
    const frondMats = [mat('#3f9e4d'), mat('#52b05c'), mat('#358f45')];
    const rand = Core.mulberry32(77);
    for (let i = 0; i < 10; i++) {
      const f = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.95, 6), frondMats[i % 3]);
      f.position.set(lerp(-0.45, 0.45, rand()), 0.46, lerp(-0.4, 0.4, rand()));
      f.rotation.z = lerp(-0.4, 0.4, rand());
      f.rotation.x = lerp(-0.3, 0.3, rand());
      f.castShadow = true;
      group.add(f);
    }
    const shoulder = new THREE.Mesh(
      new THREE.CylinderGeometry(0.2, 0.13, 0.24, 10),
      mat('#f08a1d')
    );
    shoulder.position.y = 0.11;
    shoulder.visible = false;
    group.add(shoulder);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.3, 8), mat('#e07f16'));
    tip.rotation.x = Math.PI;
    tip.position.y = -0.02;
    tip.visible = false;
    group.add(tip);
    return {
      group,
      update({ ripe }) { shoulder.visible = ripe; tip.visible = ripe; }
    };
  },

  corn() {
    const group = new THREE.Group();
    const stalkMat = mat('#63a83e');
    const leafMat = mat('#55a03a');
    const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.9, 0.14), stalkMat);
    stalk.position.y = 0.95;
    stalk.castShadow = true;
    group.add(stalk);
    const leaves = [];
    for (let i = 0; i < 5; i++) {
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.06, 0.18), leafMat);
      const side = i % 2 ? 1 : -1;
      leaf.position.set(side * 0.3, 0.45 + i * 0.3, 0);
      leaf.rotation.z = side * -0.5;
      leaf.castShadow = true;
      group.add(leaf);
      leaves.push(leaf);
    }
    const earMat = mat('#f4d03f');
    const ears = [];
    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.3, 8), earMat);
      ear.position.set(side * 0.16, 1.05, 0.05);
      ear.rotation.z = side * 0.35;
      ear.visible = false;
      group.add(ear);
      ears.push(ear);
    }
    const tassel = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.3, 6), mat('#d9b96a'));
    tassel.position.y = 2.0;
    tassel.visible = false;
    group.add(tassel);
    return {
      group,
      update({ ripe }) {
        ears.forEach(e => (e.visible = ripe));
        tassel.visible = ripe;
      }
    };
  }
};

function buildSparkle(idx) {
  const n = 7;
  const pos = new Float32Array(n * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({
    color: '#ffd66b', size: 0.17, transparent: true, opacity: 0.95, depthWrite: false
  }));
  pts.frustumCulled = false;
  pts.visible = false;
  scene.add(pts);
  return { pts, pos, n, idx };
}

function setCropVisual(plotIdx, cropKey) {
  const p = plots[plotIdx];
  if (p.cropGroup) {
    p.group.remove(p.cropGroup.group);
    p.cropGroup = null;
  }
  if (p.sparkle) p.sparkle.pts.visible = false;
  if (!cropKey) return;
  p.cropGroup = cropBuilders[cropKey]();
  p.cropGroup.group.position.y = SOIL_TOP + 0.05;
  // collect materials once so we can tint them when the plot wilts
  const mats = new Set();
  p.cropGroup.group.traverse(o => {
    if (o.isMesh && o.material) {
      if (!o.material.userData.baseColor) o.material.userData.baseColor = o.material.color.clone();
      mats.add(o.material);
    }
  });
  p.cropGroup.mats = [...mats];
  p.group.add(p.cropGroup.group);
  if (!p.sparkle) p.sparkle = buildSparkle(plotIdx);
}

// initialise crops from saved state
farm.plots.forEach((plot, i) => setCropVisual(i, plot ? plot.crop : null));

/* ================================ the farmer ============================ */

const RING = { x0: -9, x1: 9, z0: -6, z1: 6.4 };
const RING_W = RING.x1 - RING.x0, RING_D = RING.z1 - RING.z0;
const RING_PERIM = 2 * (RING_W + RING_D);

function sOf(x, z) {
  // project onto nearest edge, CCW starting at front-left corner
  const dF = Math.abs(z - RING.z1), dB = Math.abs(z - RING.z0);
  const dL = Math.abs(x - RING.x0), dR = Math.abs(x - RING.x1);
  const m = Math.min(dF, dB, dL, dR);
  if (m === dF) return clamp(x - RING.x0, 0, RING_W);
  if (m === dR) return RING_W + clamp(RING.z1 - z, 0, RING_D);
  if (m === dB) return RING_W + RING_D + clamp(RING.x1 - x, 0, RING_W);
  return 2 * RING_W + RING_D + clamp(z - RING.z0, 0, RING_D);
}
function posOf(s) {
  s = ((s % RING_PERIM) + RING_PERIM) % RING_PERIM;
  if (s <= RING_W) return { x: RING.x0 + s, z: RING.z1, dir: 0 };
  s -= RING_W;
  if (s <= RING_D) return { x: RING.x1, z: RING.z1 - s, dir: -Math.PI / 2 };
  s -= RING_D;
  if (s <= RING_W) return { x: RING.x1 - s, z: RING.z0, dir: Math.PI };
  s -= RING_W;
  return { x: RING.x0, z: RING.z0 + s, dir: Math.PI / 2 };
}

function buildFarmer() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const overallMat = mat('#3f6fb5');
  const shirtMat = mat('#e06a4f');
  const skinMat = mat('#e8b98a');
  const strawMat = mat('#e6c87a');

  const legs = [];
  for (const side of [-1, 1]) {
    const leg = new THREE.Group();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.72, 0.24), overallMat);
    mesh.position.y = -0.36;
    mesh.castShadow = true;
    leg.add(mesh);
    leg.position.set(side * 0.15, 0.74, 0);
    body.add(leg);
    legs.push(leg);
  }
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.7, 0.36), overallMat);
  torso.position.y = 1.1;
  torso.castShadow = true;
  body.add(torso);
  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.3, 0.38), shirtMat);
  chest.position.y = 1.5;
  chest.castShadow = true;
  body.add(chest);

  const arms = [];
  for (const side of [-1, 1]) {
    const arm = new THREE.Group();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.58, 0.18), shirtMat);
    mesh.position.y = -0.29;
    mesh.castShadow = true;
    arm.add(mesh);
    arm.position.set(side * 0.4, 1.58, 0);
    body.add(arm);
    arms.push(arm);
  }
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.21, 14, 12), skinMat);
  head.position.y = 1.8;
  head.castShadow = true;
  body.add(head);
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.05, 14), strawMat);
  brim.position.y = 1.93;
  brim.castShadow = true;
  body.add(brim);
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 0.22, 12), strawMat);
  crown.position.y = 2.04;
  crown.castShadow = true;
  body.add(crown);

  return { root, body, legs, arms };
}

const farmer = {
  ...buildFarmer(),
  s: sOf(-9.5, RING.z1),       // starts near the front gate
  targetS: null,
  state: 'idle',               // idle | walking | acting
  actType: null,
  actT: 0,
  idleT: 2.5,
  walkPhase: 0,
  queue: []
};
farmer.root.position.set(...(() => { const p = posOf(farmer.s); return [p.x, 0, p.z]; })());
scene.add(farmer.root);

function nearestRingS(x, z) { return sOf(x, z); }

function farmerGoToPlot(plotIdx) {
  const def = plotDefs[plotIdx];
  farmer.targetS = nearestRingS(def.x, def.z);
  farmer.state = 'walking';
}
function enqueueFarmer(type, plotIdx) {
  farmer.queue.push({ type, plotIdx });
}

function updateFarmer(dt, t) {
  const f = farmer;
  if (f.state === 'idle') {
    f.idleT -= dt;
    // gentle idle sway
    f.body.rotation.x = Math.sin(t * 1.6) * 0.02;
    if (f.idleT <= 0) {
      f.targetS = Math.random() * RING_PERIM;
      f.state = 'walking';
      f.idleT = 3 + Math.random() * 5;
    }
    if (f.queue.length) startNextAction();
    return;
  }

  if (f.state === 'walking') {
    const cur = posOf(f.s);
    let delta = ((f.targetS - f.s) % RING_PERIM + RING_PERIM) % RING_PERIM;
    if (delta > RING_PERIM / 2) delta -= RING_PERIM;
    const step = 3.4 * dt;
    if (Math.abs(delta) <= step) {
      f.s = f.targetS;
      const p = posOf(f.s);
      f.root.position.set(p.x, 0, p.z);
      if (f.queue.length && f.pendingAction) {
        f.state = 'acting';
        f.actType = f.pendingAction.type;
        f.pendingAction = null;
        f.actT = 0;
      } else if (f.queue.length) {
        startNextAction();
      } else {
        f.state = 'idle';
      }
    } else {
      f.s = ((f.s + Math.sign(delta) * step) % RING_PERIM + RING_PERIM) % RING_PERIM;
      const p = posOf(f.s);
      f.root.position.set(p.x, 0, p.z);
      // face travel direction
      const ahead = posOf(f.s + Math.sign(delta) * 0.4);
      f.root.rotation.y = Math.atan2(ahead.x - p.x, ahead.z - p.z);
      f.walkPhase += dt * 9;
      const sw = Math.sin(f.walkPhase) * 0.55;
      f.legs[0].rotation.x = sw;
      f.legs[1].rotation.x = -sw;
      f.arms[0].rotation.x = -sw * 0.8;
      f.arms[1].rotation.x = sw * 0.8;
      f.body.position.y = Math.abs(Math.sin(f.walkPhase)) * 0.05;
      f.body.rotation.x = 0.06;
    }
    return;
  }

  if (f.state === 'acting') {
    f.actT += dt;
    const k = f.actT;
    if (f.actType === 'plant') {
      f.body.rotation.x = -0.5 + Math.sin(k * 10) * 0.18;
      f.arms[0].rotation.x = f.arms[1].rotation.x = -1.4;
    } else if (f.actType === 'water') {
      f.arms[1].rotation.x = -2.3 + Math.sin(k * 9) * 0.3;
      f.body.rotation.x = Math.sin(k * 4) * 0.08;
    } else if (f.actType === 'harvest') {
      f.arms[0].rotation.x = f.arms[1].rotation.x = -2.05;
      f.body.rotation.x = -0.15;
      f.root.position.y = Math.abs(Math.sin(k * Math.PI / 1.1)) * 0.22;
    }
    if (f.actT >= 1.1) {
      f.root.position.y = 0;
      f.body.rotation.x = 0;
      f.arms[0].rotation.x = f.arms[1].rotation.x = 0;
      f.legs[0].rotation.x = f.legs[1].rotation.x = 0;
      f.state = 'idle';
      f.actType = null;
      f.idleT = 1.2;
      if (f.queue.length) startNextAction();
    }
  }
}

function startNextAction() {
  const a = farmer.queue.shift();
  if (!a) return;
  if (a.plotIdx >= 0) {
    const def = plotDefs[a.plotIdx];
    farmer.targetS = nearestRingS(def.x, def.z);
    farmer.pendingAction = a;
    farmer.state = 'walking';
  } else {
    farmer.targetS = Math.random() * RING_PERIM;
    farmer.state = 'walking';
  }
}

/* ============================== interaction ============================= */

const raycaster = new THREE.Raycaster();
const pointerNdc = new THREE.Vector2();
let hoverIdx = -1;
let selectedCrop = 'potato';
let downPos = null;

const tip = document.getElementById('tip');

function pickPlot(clientX, clientY) {
  pointerNdc.x = (clientX / window.innerWidth) * 2 - 1;
  pointerNdc.y = -(clientY / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(pointerNdc, camera);
  const hits = raycaster.intersectObjects(hitMeshes, false);
  return hits.length ? hits[0].object.userData.plotIdx : -1;
}

canvas.addEventListener('pointermove', (e) => {
  const idx = pickPlot(e.clientX, e.clientY);
  if (idx !== hoverIdx) {
    if (hoverIdx >= 0) plots[hoverIdx].hover.material.opacity = 0;
    hoverIdx = idx;
    if (hoverIdx >= 0) plots[hoverIdx].hover.material.opacity = 0.32;
    canvas.style.cursor = idx >= 0 ? 'pointer' : 'default';
  }
  if (idx >= 0) {
    tip.style.display = 'block';
    tip.style.left = e.clientX + 'px';
    tip.style.top = e.clientY + 'px';
    tip.innerHTML = tipText(idx);
  } else {
    tip.style.display = 'none';
  }
});
canvas.addEventListener('pointerleave', () => {
  if (hoverIdx >= 0) plots[hoverIdx].hover.material.opacity = 0;
  hoverIdx = -1;
  tip.style.display = 'none';
  canvas.style.cursor = 'default';
});

canvas.addEventListener('pointerdown', (e) => { downPos = [e.clientX, e.clientY]; });
canvas.addEventListener('pointerup', (e) => {
  if (!downPos) return;
  const moved = Math.hypot(e.clientX - downPos[0], e.clientY - downPos[1]);
  downPos = null;
  if (moved > 6) return; // that was an orbit drag, not a click
  const idx = pickPlot(e.clientX, e.clientY);
  if (idx >= 0) handlePlotClick(idx);
});

function tipText(idx) {
  const plot = farm.plots[idx];
  const w = worldAt(Date.now());
  if (!plot) {
    const c = CROPS[selectedCrop];
    return `Empty plot — tap to plant <b>${c.emoji} ${c.name}</b> (${(c.grownMs / DAY).toFixed(1)} days)`;
  }
  const growth = Core.cropGrowth(plot, w);
  const m = Core.moistureAt(w, plot.wateredAt);
  const c = CROPS[plot.crop];
  const soil = `${Math.round(m * 100)}% soil`;
  if (growth.ripe) return `<b>${c.emoji} ${c.name}</b> — ripe! tap to harvest 🌾 (${soil})`;
  const pct = Math.round(growth.g * 100);
  return `<b>${c.emoji} ${c.name}</b> — ${Core.stageName(growth.g)} (${pct}%) · ${soil}`;
}

/* ================================= actions ============================== */

function handlePlotClick(idx) {
  const plot = farm.plots[idx];
  const w = worldAt(Date.now());
  const def = plotDefs[idx];

  if (!plot) {
    farm.plots[idx] = {
      crop: selectedCrop,
      plantedAt: Date.now(),
      wateredAt: Date.now()
    };
    farm.planted += 1;
    saveFarm();
    setCropVisual(idx, selectedCrop);
    burst.spawn(def.x, SOIL_TOP + 0.4, def.z, '#8fd14f', 14, 2.6, 3.6);
    enqueueFarmer('plant', idx);
    setHint(`planted ${CROPS[selectedCrop].name.toLowerCase()} — come back later, or add #fast`);
    return;
  }

  const growth = Core.cropGrowth(plot, w);
  if (growth.ripe) {
    const yieldN = Core.yieldOf(plot.crop);
    farm.bushels += yieldN;
    farm.harvested += 1;
    farm.plots[idx] = null;
    saveFarm();
    setCropVisual(idx, null);
    burst.spawn(def.x, SOIL_TOP + 0.7, def.z, '#ffd66b', 26, 4.2, 5.5);
    enqueueFarmer('harvest', idx);
    popBushels();
    setHint(`harvested ${yieldN} ${CROPS[plot.crop].name.toLowerCase()} ${yieldN > 1 ? 'bushels' : 'bushel'} 🌾`);
    if (farm.harvested === 1) showToast('🎉 First harvest! The barn is filling up. Plant again — the soil is ready.');
    return;
  }

  plot.wateredAt = Date.now();
  saveFarm();
  burst.spawn(def.x, SOIL_TOP + 0.5, def.z, '#6fc3ff', 14, 2.2, 3.2);
  enqueueFarmer('water', idx);
  setHint(`watered plot ${idx + 1} 💧`);
}

function waterAll() {
  const now = Date.now();
  let target = -1;
  farm.plots.forEach((p, i) => {
    if (!p) return;
    p.wateredAt = now;
    if (target < 0) target = i;
  });
  farm.wateredAt = now;
  saveFarm();
  farm.plots.forEach((p, i) => {
    if (!p) return;
    const def = plotDefs[i];
    burst.spawn(def.x, SOIL_TOP + 0.5, def.z, '#6fc3ff', 8, 1.8, 2.8);
  });
  enqueueFarmer('water', target);
  setHint('the whole farm is watered 💧');
}

function popBushels() {
  const tick = document.querySelector('#bushels .tick');
  tick.classList.add('pop');
  setTimeout(() => tick.classList.remove('pop'), 260);
}

/* ================================== UI ================================== */

const dock = document.getElementById('dock');
const sep = dock.querySelector('.dock-sep');
for (const key of CROP_KEYS) {
  const c = CROPS[key];
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'crop-btn' + (key === selectedCrop ? ' selected' : '');
  b.dataset.crop = key;
  b.title = `${c.name} — ready in ${(c.grownMs / DAY).toFixed(1)} days`;
  b.setAttribute('aria-label', `${c.name}, ready in ${(c.grownMs / DAY).toFixed(1)} days`);
  b.setAttribute('aria-pressed', String(key === selectedCrop));
  b.innerHTML = `${c.emoji}<small>${c.name}</small><span class="days">${(c.grownMs / DAY).toFixed(1)}d</span>`;
  b.addEventListener('click', () => selectCrop(key));
  dock.insertBefore(b, sep);
}
function selectCrop(key) {
  selectedCrop = key;
  document.querySelectorAll('.crop-btn').forEach(b => {
    const selected = b.dataset.crop === key;
    b.classList.toggle('selected', selected);
    b.setAttribute('aria-pressed', String(selected));
  });
  setHint(`${CROPS[key].name} selected — tap an empty plot to plant`);
}

document.getElementById('water-btn').addEventListener('click', waterAll);
document.getElementById('reset-btn').addEventListener('click', () => {
  if (!confirm('Leave this farm behind and start a brand-new one?')) return;
  try { localStorage.removeItem(LS_KEY); } catch (e) {}
  location.reload();
});
const about = document.getElementById('about');
const aboutBtn = document.getElementById('about-btn');
aboutBtn.addEventListener('click', () => {
  const isOpen = about.classList.toggle('show');
  aboutBtn.setAttribute('aria-expanded', String(isOpen));
});

window.addEventListener('keydown', (e) => {
  const n = parseInt(e.key, 10);
  if (n >= 1 && n <= CROP_KEYS.length) selectCrop(CROP_KEYS[n - 1]);
});

const hintEl = document.getElementById('hint');
let hintTimer = 0;
function setHint(text) {
  hintEl.textContent = text;
  hintEl.style.opacity = '1';
  hintTimer = 3.5;
}

const toastEl = document.getElementById('toast');
let toastTimer = 0;
function showToast(text, ms = 6500) {
  toastEl.innerHTML = text;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms);
}

if (Date.now() - farm.founding < 8000) {
  setTimeout(() => showToast(
    FAST
      ? '⚡ <b>Fast mode</b> — choose a crop and tap an empty plot. Crops ripen in seconds!'
      : '🌾 <b>Your farm is ready.</b> Choose a crop, tap an empty plot, then water growing crops and harvest when they sparkle.',
    8000
  ), 500);
}

window.addEventListener('hashchange', () => location.reload());

/* HUD refresh */
const dayLine = document.getElementById('day-line');
const clockLine = document.getElementById('clock-line');
const bushelCount = document.getElementById('bushel-count');
const farmStats = document.getElementById('farm-stats');
const waterBtn = document.getElementById('water-btn');
let lastHud = 0;

function refreshHUD(w, t) {
  const growing = farm.plots.filter(Boolean).length;
  dayLine.innerHTML = `<b>${Core.formatDay(w.age)}</b> · ${Core.SEASON_EMOJI[w.season]} ${w.season[0].toUpperCase() + w.season.slice(1)} · ${growing}/12 plots growing`;
  const hh = String(Math.floor(w.hourFrac)).padStart(2, '0');
  const mm = String(Math.floor((w.hourFrac % 1) * 60)).padStart(2, '0');
  clockLine.innerHTML = `${hh}:${mm} · ${Core.weatherEmoji(w)} ${Core.weatherName(w)}`;
  bushelCount.textContent = String(farm.bushels);
  farmStats.textContent = `${farm.planted} planted · ${farm.harvested} harvested`;

  let minM = 1;
  if (growing > 0) {
    minM = Math.min(...farm.plots.map(p => (p ? Core.moistureAt(w, p.wateredAt) : 1)));
  } else {
    minM = Core.moistureAt(w, farm.wateredAt);
  }
  const thirsty = minM < WILT_AT;
  waterBtn.classList.toggle('thirsty', thirsty);
  waterBtn.querySelector('.lbl').textContent = thirsty ? 'Thirsty!' : 'Water all';
}

/* =============================== the loop =============================== */

const tmpColor = new THREE.Color();
const targetColor = new THREE.Color();

function frame(dt, tSec) {
  const now = Date.now();
  const w = worldAt(now);

  // sky
  let cols = skyAt(w.sunElev);
  if (w.rainy) cols = cols.map(c => mix(c, [140, 150, 168], 0.55));
  paintSky(cols);
  scene.fog.color.setRGB(cols[1][0] / 255, cols[1][1] / 255, cols[1][2] / 255);

  // sun / moon
  const th = Math.PI * (w.hourFrac - 6) / 12;
  const sunPos = new THREE.Vector3(-Math.cos(th) * 55, Math.sin(th) * 48, -20);
  const moonPos = new THREE.Vector3(Math.cos(th) * 55, -Math.sin(th) * 48, -20);
  sunMesh.position.copy(sunPos);
  moonMesh.position.copy(moonPos);
  sunMesh.visible = w.sunElev > -0.12;
  moonMesh.visible = w.sunElev < 0.18;
  starMat.opacity = w.nightAmt;

  if (w.sunElev > -0.05) {
    sun.position.copy(sunPos);
    sun.intensity = 0.2 + 1.05 * Math.pow(Math.max(0, w.sunElev), 0.7);
    sun.color.set(w.sunElev < 0.3 ? '#ffd0a0' : '#fff4e0');
  } else {
    sun.position.copy(moonPos);
    sun.intensity = 0.5;
    sun.color.set('#aebff2');
  }
  sun.target.position.set(0, 0, 0);
  const day = Math.max(0, w.sunElev);
  hemi.intensity = 0.42 + 0.45 * day;
  const hemiCol = mix(cols[0], [130, 150, 205], w.nightAmt * 0.9);
  hemi.color.setRGB(hemiCol[0] / 255, hemiCol[1] / 255, hemiCol[2] / 255);
  renderer.toneMappingExposure = 1.15 + w.nightAmt * 0.55;

  // window glow at night
  for (const wm of windowMats) wm.emissiveIntensity = w.nightAmt * 1.1;

  // seasonal ground + foliage
  targetColor.setRGB(...SEASON_GROUND[w.season].map(v => v / 255));
  groundMat.color.lerp(targetColor, 1 - Math.exp(-dt * 2));
  for (const tf of treeFoliage) {
    const base = mix(SEASON_FOLIAGE[w.season], [255, 255, 255],
      w.season === 'winter' ? 0.35 + tf.jitter * 0.15 : 0);
    const jittered = mix(base, SEASON_FOLIAGE[w.season], tf.jitter * 0.35);
    tmpColor.setRGB(jittered[0] / 255, jittered[1] / 255, jittered[2] / 255);
    tf.mats[0].color.lerp(tmpColor, 1 - Math.exp(-dt * 2));
  }

  // clouds drift on real time (calm even in #fast)
  const elapsed = (now - CLOUD_T0) / 1000;
  for (let i = 0; i < clouds.length; i++) {
    const c = clouds[i];
    c.position.x = wrap(c.userData.baseX + elapsed * 0.55 * c.userData.speed, -60, 60);
    c.position.y = c.userData.baseY + Math.sin(tSec * 0.3 + i) * 0.25;
  }

  // weather
  rain.visible = w.rainy && w.season !== 'winter';
  snow.visible = w.season === 'winter';
  if (rain.visible) {
    for (let i = 0; i < RAIN_N; i++) {
      let y = rainPos[i * 6 + 1] - dt * 24;
      if (y < 0) y = 16 + Math.random() * 4;
      rainPos[i * 6 + 1] = y;
      rainPos[i * 6 + 4] = y - 0.9;
    }
    rainGeo.attributes.position.needsUpdate = true;
  }
  if (snow.visible) {
    for (let i = 0; i < SNOW_N; i++) {
      let y = snowPos[i * 3 + 1] - dt * (1.4 + (i % 5) * 0.25);
      if (y < 0) y = 18 + Math.random() * 4;
      snowPos[i * 3 + 1] = y;
      snowPos[i * 3] += Math.sin(tSec * 0.8 + i) * dt * 0.6;
      if (snowPos[i * 3] > 26) snowPos[i * 3] = -26;
      if (snowPos[i * 3] < -26) snowPos[i * 3] = 26;
    }
    snowGeo.attributes.position.needsUpdate = true;
  }

  // plots + crops
  for (let i = 0; i < plots.length; i++) {
    const p = plots[i];
    const plot = farm.plots[i];
    if (!plot) {
      if (p.cropGroup) setCropVisual(i, null);
      continue;
    }
    if (!p.cropGroup) setCropVisual(i, plot.crop);

    const growth = Core.cropGrowth(plot, w);
    const m = Core.moistureAt(w, plot.wateredAt);
    const wilt = Core.wiltOf(m);

    // soil colour follows moisture
    p.soilMat.color.copy(SOIL_WET).lerp(SOIL_DRY, 1 - m);

    const cg = p.cropGroup;
    const s = 0.06 + 0.94 * smooth(growth.g) * (1 + (growth.ripe ? Math.sin(tSec * 3 + i) * 0.02 : 0));
    const B = 1.3; // crops read better a touch larger than life
    cg.group.scale.set((0.55 + 0.45 * s) * B, s * B, (0.55 + 0.45 * s) * B);
    cg.group.rotation.z = wilt * 0.16;
    cg.group.rotation.x = wilt * 0.1;
    cg.update({ g: growth.g, wilt, ripe: growth.ripe, t: tSec + i });

    // wilt tint: leaves brown out as the soil dries
    for (const mt of cg.mats) {
      mt.color.copy(mt.userData.baseColor).lerp(WILT_COLOR, wilt * 0.85);
    }

    // sparkles above ripe crops
    if (p.sparkle) {
      p.sparkle.pts.visible = growth.ripe;
      if (growth.ripe) {
        const def = plotDefs[i];
        for (let k = 0; k < p.sparkle.n; k++) {
          const a = tSec * 1.5 + k * (Math.PI * 2 / p.sparkle.n);
          p.sparkle.pos[k * 3] = def.x + Math.cos(a) * 0.7;
          p.sparkle.pos[k * 3 + 1] = 1.1 + (k / p.sparkle.n) * 0.9 + Math.sin(tSec * 2 + k) * 0.12;
          p.sparkle.pos[k * 3 + 2] = def.z + Math.sin(a) * 0.7;
        }
        p.sparkle.pts.geometry.attributes.position.needsUpdate = true;
      }
    }
  }

  updateFarmer(dt, tSec);
  burst.update(dt);

  if (hintTimer > 0) {
    hintTimer -= dt;
    if (hintTimer <= 0) hintEl.style.opacity = '0.55';
  }

  if (tSec - lastHud > 0.25) {
    lastHud = tSec;
    refreshHUD(w, tSec);
  }

  controls.update();
  renderer.render(scene, camera);
}

/* ============================ run & test hooks ========================== */

let lastT = performance.now();
function loop(tms) {
  const dt = Math.min(0.05, (tms - lastT) / 1000);
  lastT = tms;
  frame(dt, tms / 1000);
}
renderer.setAnimationLoop(loop);

window.Farm = {
  seekTo(ms) {
    const speed = FAST ? Core.SPEED_FAST : 1;
    const base = farm.founding + (Date.now() - farm.founding) * speed;
    offsetMs = clamp(ms - base, -200 * DAY, 400 * DAY);
  },
  setOffsetDays(d) {
    offsetMs = clamp(d * DAY, -200 * DAY, 400 * DAY);
  },
  pause() { renderer.setAnimationLoop(null); },
  resume() { lastT = performance.now(); renderer.setAnimationLoop(loop); },
  renderNow() {
    const t = performance.now();
    frame(0.016, t / 1000);
  },
  state() {
    const w = worldAt(Date.now());
    return {
      camera: camera.position.toArray().map(v => +v.toFixed(2)),
      target: controls.target.toArray().map(v => +v.toFixed(2)),
      aspect: +camera.aspect.toFixed(3),
      fov: camera.fov,
      world: w,
      plots: farm.plots.map(p => (p ? {
        crop: p.crop,
        growth: Core.cropGrowth(p, w),
        moisture: Core.moistureAt(w, p.wateredAt)
      } : null)),
      bushels: farm.bushels
    };
  },
  // test/shoot helpers. ages are final ages minus the current time offset,
  // so they stay correct after Farm.setOffsetDays.
  plant(idx, crop, ageMs, waterMs) {
    const now = Date.now();
    farm.plots[idx] = {
      crop,
      plantedAt: now - (ageMs || 0),
      wateredAt: now - (waterMs != null ? waterMs : Math.max(0, (ageMs || 0) - 6 * 3600e3))
    };
    farm.planted += 1;
    saveFarm();
    setCropVisual(idx, crop);
  },
  water() { waterAll(); },
  /** park the farmer at a plot, mid-action (screenshot helper) */
  setFarmer(plotIdx, pose = 'harvest') {
    const def = plotDefs[clamp(plotIdx, 0, plotDefs.length - 1)];
    farmer.s = sOf(def.x, def.z);
    farmer.targetS = farmer.s;
    farmer.state = 'acting';
    farmer.actType = pose;
    farmer.actT = 0.55;
    farmer.queue.length = 0;
    farmer.pendingAction = null;
    const p = posOf(farmer.s);
    farmer.root.position.set(p.x, 0, p.z);
    farmer.root.rotation.y = Math.atan2(def.x - p.x, def.z - p.z);
  },
  setFarm(partial) {
    farm = { ...farm, ...partial };
    saveFarm();
    farm.plots.forEach((p, i) => setCropVisual(i, p ? p.crop : null));
  },
  clearPlots() {
    farm.plots = Array.from({ length: 12 }, () => null);
    saveFarm();
    farm.plots.forEach((_, i) => setCropVisual(i, null));
  },
  /** project a world point to CSS pixels (screenshot framing helper) */
  project(x, y, z) {
    const v = new THREE.Vector3(x, y, z).project(camera);
    return {
      x: Math.round((v.x * 0.5 + 0.5) * window.innerWidth),
      y: Math.round((-v.y * 0.5 + 0.5) * window.innerHeight),
      z: +v.z.toFixed(3)
    };
  },
  plotScreen(idx) {
    const d = plotDefs[clamp(idx, 0, 11)];
    return this.project(d.x, 0.3, d.z);
  }
};
