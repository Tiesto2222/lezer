// LÉZERBONTÓ MR – WebXR mixed reality játék Meta Quest 3-ra
// Elv: a Quest által felismert falsíkok a stencil-pufferbe "1"-et írnak, a lövés lyukai ezt "2"-re emelik,
// a külső világ (űr, Föld, drónok) csak ott rajzolódik ki, ahol a stencil = 2. Így a passthrough
// szobában valódi lyukaknak tűnnek a becsapódások.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SFX } from './sfx.js';
import * as TX from './textures.js';

// ---------------------------------------------------------------- DOM
const overlay = document.getElementById('overlay');
const btnAR = document.getElementById('btn-ar');
const btnDesk = document.getElementById('btn-desktop');
const statusEl = document.getElementById('status');
const deskHud = document.getElementById('desk-hud');
const crosshair = document.getElementById('crosshair');

// ---------------------------------------------------------------- Renderer, scene
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, stencil: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.setClearColor(0x000000, 0);
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.05, 5000);
camera.position.set(0, 1.6, 1.2);
camera.rotation.order = 'YXZ';
scene.add(camera);

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;

scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x403830, 1.1));
const SUN_DIR = new THREE.Vector3(1, 0.35, 0.25).normalize();
const sunLight = new THREE.DirectionalLight(0xfff2e0, 2.4);
sunLight.position.copy(SUN_DIR).multiplyScalar(10);
scene.add(sunLight);
const flashLight = new THREE.PointLight(0xffaa55, 0, 4, 2);
scene.add(flashLight);

const sfx = new SFX();
let mode = 'menu'; // menu | ar | desktop
let elapsed = 0;
const rand = (a = 0, b = 1) => a + Math.random() * (b - a);

const TEX = {
  dot: TX.dotTexture(), dust: TX.dustTexture(), glow: TX.glowTexture(),
  plaster: TX.plasterTexture(), wood: TX.woodTexture(), panel: TX.panelTexture(), nebula: TX.nebulaTexture(),
};

// ---------------------------------------------------------------- Stencil segédek
function stencilize(mat, ref, func, zpass = THREE.KeepStencilOp) {
  mat.stencilWrite = true; // ez kapcsolja be a stencil-tesztet a three.js-ben
  mat.stencilRef = ref; mat.stencilFunc = func;
  mat.stencilFail = THREE.KeepStencilOp; mat.stencilZFail = THREE.KeepStencilOp; mat.stencilZPass = zpass;
  mat.stencilFuncMask = 0xff; mat.stencilWriteMask = 0xff;
  return mat;
}
const outside = (m) => stencilize(m, 2, THREE.EqualStencilFunc); // csak a lyukakon át látszik
const intact = (m) => stencilize(m, 1, THREE.EqualStencilFunc);  // csak az ép falon látszik

const MAT = {
  wallStencil: stencilize(new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide }),
    1, THREE.AlwaysStencilFunc, THREE.ReplaceStencilOp),
  hole: stencilize(new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide }),
    1, THREE.EqualStencilFunc, THREE.IncrementStencilOp),
  rim: intact(new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: `
      attribute float aT; attribute float aBirth; attribute float aRand;
      varying float vT; varying float vBirth; varying float vRand;
      void main(){ vT=aT; vBirth=aBirth; vRand=aRand;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      uniform float uTime; varying float vT; varying float vBirth; varying float vRand;
      void main(){
        float heat = exp(-(uTime - vBirth) * 0.45);
        float edge = 1.0 - smoothstep(0.0, 0.35, vT);
        vec3 glow = mix(vec3(1.0,0.3,0.04), vec3(1.0,0.88,0.55), edge);
        float g = clamp(edge * heat * 1.5, 0.0, 1.0);
        vec3 scorch = vec3(0.05,0.04,0.035);
        vec3 col = mix(scorch, glow, g);
        float rawEdge = (1.0 - smoothstep(0.02, 0.08, vT)) * (1.0 - heat);
        col = mix(col, vec3(0.78,0.75,0.7), rawEdge);
        float a = (1.0 - smoothstep(0.25, 1.0, vT)) * (0.72 + 0.25 * vRand);
        a = max(a, g);
        gl_FragColor = vec4(col, a);
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  })),
  grid: intact(new THREE.ShaderMaterial({
    uniforms: { uFade: { value: 1 }, uColor: { value: new THREE.Color(0x35e0ff) } },
    vertexShader: `varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      uniform float uFade; uniform vec3 uColor; varying vec2 vP;
      void main(){
        vec2 q = vP * 4.0;
        vec2 gd = abs(fract(q - 0.5) - 0.5) / fwidth(q);
        float line = 1.0 - min(min(gd.x, gd.y), 1.0);
        gl_FragColor = vec4(uColor * (line * 0.8 + 0.05) * uFade, 1.0);
      }`,
    extensions: { derivatives: true },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  })),
  plaster: intact(new THREE.MeshStandardMaterial({ map: TEX.plaster, roughness: 0.95, metalness: 0, side: THREE.DoubleSide })),
  panel: intact(new THREE.MeshStandardMaterial({ map: TEX.panel, roughness: 0.55, metalness: 0.35, side: THREE.DoubleSide })),
};

// ---------------------------------------------------------------- Fal (rombolható felület)
const CELL = 0.05; // 5 cm-es rács a lerombolt terület méréséhez
const walls = new Set();

function pointInPoly(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x, yi = pts[i].y, xj = pts[j].x, yj = pts[j].y;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

class Wall {
  constructor({ label = 'wall', visibleMat = null } = {}) {
    this.label = label;
    this.group = new THREE.Group();
    this.group.matrixAutoUpdate = false;
    scene.add(this.group);

    this.surface = new THREE.Mesh(new THREE.BufferGeometry(), MAT.wallStencil);
    this.surface.renderOrder = -100;
    this.surface.userData.wall = this;
    this.holeMesh = new THREE.Mesh(new THREE.BufferGeometry(), MAT.hole);
    this.holeMesh.renderOrder = -90;
    this.rimMesh = new THREE.Mesh(new THREE.BufferGeometry(), MAT.rim);
    this.rimMesh.renderOrder = 5;
    this.gridMat = MAT.grid.clone();
    this.gridMesh = new THREE.Mesh(this.surface.geometry, this.gridMat);
    this.gridMesh.renderOrder = 6;
    const parts = [this.surface, this.holeMesh, this.rimMesh, this.gridMesh];
    if (visibleMat) {
      this.visMesh = new THREE.Mesh(this.surface.geometry, visibleMat);
      this.visMesh.renderOrder = -60;
      parts.push(this.visMesh);
    }
    parts.forEach((p) => { p.frustumCulled = false; this.group.add(p); });

    this.poly = null;
    this.holes = [];
    this.hp = []; this.rp = []; this.rt = []; this.rb = []; this.rr = [];
    this.total = 0; this.destroyed = 0; this.flash = 1;
    this._inv = new THREE.Matrix4();
    walls.add(this);
  }

  setMatrix(m, post) {
    this.group.matrix.copy(m);
    if (post) this.group.matrix.multiply(post);
    this.group.matrixWorldNeedsUpdate = true;
  }

  setPolygon(pts) {
    this.poly = pts;
    const geo = new THREE.ShapeGeometry(new THREE.Shape(pts));
    const old = this.surface.geometry;
    this.surface.geometry = geo; this.gridMesh.geometry = geo;
    if (this.visMesh) this.visMesh.geometry = geo;
    old.dispose();
    this.buildCells();
  }

  buildCells() {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of this.poly) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
    this.minX = minX; this.minY = minY;
    this.nx = Math.max(1, Math.ceil((maxX - minX) / CELL));
    this.ny = Math.max(1, Math.ceil((maxY - minY) / CELL));
    this.cells = new Uint8Array(this.nx * this.ny);
    this.total = 0; this.destroyed = 0;
    for (let j = 0; j < this.ny; j++) for (let i = 0; i < this.nx; i++) {
      if (pointInPoly(minX + (i + 0.5) * CELL, minY + (j + 0.5) * CELL, this.poly)) { this.cells[j * this.nx + i] = 1; this.total++; }
    }
    for (const h of this.holes) this.markHole(h);
  }

  markHole(h) {
    if (!this.cells) return 0;
    const r = h.r * 0.92;
    const i0 = Math.max(0, Math.floor((h.x - r - this.minX) / CELL)), i1 = Math.min(this.nx - 1, Math.ceil((h.x + r - this.minX) / CELL));
    const j0 = Math.max(0, Math.floor((h.y - r - this.minY) / CELL)), j1 = Math.min(this.ny - 1, Math.ceil((h.y + r - this.minY) / CELL));
    let gained = 0;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * this.nx + i;
      if (this.cells[k] !== 1) continue;
      const cx = this.minX + (i + 0.5) * CELL - h.x, cy = this.minY + (j + 0.5) * CELL - h.y;
      if (cx * cx + cy * cy < r * r) { this.cells[k] = 2; gained++; }
    }
    this.destroyed += gained;
    return gained;
  }

  toLocal(p) {
    this._inv.copy(this.group.matrixWorld).invert();
    return p.clone().applyMatrix4(this._inv);
  }
  isHole(x, y) {
    for (const h of this.holes) { const dx = x - h.x, dy = y - h.y; if (dx * dx + dy * dy < (h.r * 0.8) ** 2) return true; }
    return false;
  }
  normal(out = new THREE.Vector3()) { return out.set(0, 0, 1).transformDirection(this.group.matrixWorld); }
  tangentX(out = new THREE.Vector3()) { return out.set(1, 0, 0).transformDirection(this.group.matrixWorld); }
  tangentY(out = new THREE.Vector3()) { return out.set(0, 1, 0).transformDirection(this.group.matrixWorld); }

  addHole(x, y, r, time) {
    const n = 22, inner = [], outer = [];
    for (let i = 0; i < n; i++) {
      inner.push(r * rand(0.76, 1.14));
      outer.push(inner[i] * rand(1.45, 2.05));
    }
    const zH = 0.002, zR = 0.0035, hr = Math.random();
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const a0 = (i / n) * Math.PI * 2, a1 = (j / n) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      const i0x = x + c0 * inner[i], i0y = y + s0 * inner[i], i1x = x + c1 * inner[j], i1y = y + s1 * inner[j];
      const o0x = x + c0 * outer[i], o0y = y + s0 * outer[i], o1x = x + c1 * outer[j], o1y = y + s1 * outer[j];
      this.hp.push(x, y, zH, i0x, i0y, zH, i1x, i1y, zH);
      this.rp.push(i0x, i0y, zR, o0x, o0y, zR, o1x, o1y, zR, i0x, i0y, zR, o1x, o1y, zR, i1x, i1y, zR);
      this.rt.push(0, 1, 1, 0, 1, 0);
      for (let k = 0; k < 6; k++) { this.rb.push(time); this.rr.push(hr); }
    }
    const h = { x, y, r };
    this.holes.push(h);
    const gained = this.markHole(h);
    this.rebuild();
    return gained * CELL * CELL;
  }

  rebuild() {
    const hg = new THREE.BufferGeometry();
    hg.setAttribute('position', new THREE.Float32BufferAttribute(this.hp, 3));
    this.holeMesh.geometry.dispose(); this.holeMesh.geometry = hg;
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.Float32BufferAttribute(this.rp, 3));
    rg.setAttribute('aT', new THREE.Float32BufferAttribute(this.rt, 1));
    rg.setAttribute('aBirth', new THREE.Float32BufferAttribute(this.rb, 1));
    rg.setAttribute('aRand', new THREE.Float32BufferAttribute(this.rr, 1));
    this.rimMesh.geometry.dispose(); this.rimMesh.geometry = rg;
  }

  reset() {
    this.holes = []; this.hp = []; this.rp = []; this.rt = []; this.rb = []; this.rr = [];
    this.rebuild();
    if (this.poly) this.buildCells();
    this.flash = 1;
  }

  update(dt) {
    this.flash = Math.max(0, this.flash - dt * 0.45);
    this.gridMat.uniforms.uFade.value = this.flash;
    this.gridMesh.visible = this.flash > 0.001;
  }

  dispose() {
    scene.remove(this.group);
    this.surface.geometry.dispose(); this.holeMesh.geometry.dispose(); this.rimMesh.geometry.dispose();
    this.gridMat.dispose();
    walls.delete(this);
  }
}

function rectPoly(x0, x1, y0, y1) {
  return [new THREE.Vector2(x0, y0), new THREE.Vector2(x1, y0), new THREE.Vector2(x1, y1), new THREE.Vector2(x0, y1)];
}

// ---------------------------------------------------------------- Külső világ: űr, Föld, Hold, Nap
const TEX_BASE = 'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r160/examples/textures/planets/';
const loader = new THREE.TextureLoader();
const space = new THREE.Group();
scene.add(space);
let earth, clouds;

function loadTex(file, onLoad, srgb = true) {
  loader.load(TEX_BASE + file, (t) => { if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; onLoad(t); },
    undefined, () => console.warn('Textúra nem tölthető:', file));
}

function buildSpace() {
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1800, 48, 24),
    outside(new THREE.MeshBasicMaterial({ map: TEX.nebula, side: THREE.BackSide, depthWrite: false })));
  sky.renderOrder = -85;
  space.add(sky);

  const N = 7000, pos = new Float32Array(N * 3), col = new Float32Array(N * 3), c = new THREE.Color();
  for (let i = 0; i < N; i++) {
    const v = new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize().multiplyScalar(1600);
    pos.set([v.x, v.y, v.z], i * 3);
    c.setHSL(rand(0.55, 0.68) - (Math.random() < 0.25 ? 0.5 : 0), rand(0.2, 0.6), rand(0.65, 1));
    col.set([c.r, c.g, c.b], i * 3);
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  sg.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const stars = new THREE.Points(sg, outside(new THREE.PointsMaterial({ size: 2, sizeAttenuation: false, vertexColors: true, depthWrite: false })));
  stars.renderOrder = -84;
  space.add(stars);

  const sun = new THREE.Sprite(outside(new THREE.SpriteMaterial({ map: TEX.glow, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })));
  sun.position.copy(SUN_DIR).multiplyScalar(1500);
  sun.scale.setScalar(420);
  space.add(sun);

  // Föld
  const earthMat = outside(new THREE.MeshPhongMaterial({ color: 0x2a5aa8, specular: 0x333333, shininess: 18 }));
  loadTex('earth_atmos_2048.jpg', (t) => { earthMat.map = t; earthMat.color.set(0xffffff); earthMat.needsUpdate = true; });
  loadTex('earth_specular_2048.jpg', (t) => { earthMat.specularMap = t; earthMat.needsUpdate = true; }, false);
  loadTex('earth_normal_2048.jpg', (t) => { earthMat.normalMap = t; earthMat.normalScale.set(0.85, -0.85); earthMat.needsUpdate = true; }, false);
  earth = new THREE.Mesh(new THREE.SphereGeometry(650, 96, 64), earthMat);
  earth.position.set(0.15, -0.42, -1).normalize().multiplyScalar(1500);
  earth.rotation.z = 0.41;
  earth.renderOrder = -75;
  space.add(earth);

  const cloudMat = outside(new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.0, depthWrite: false }));
  loadTex('earth_clouds_1024.png', (t) => { cloudMat.map = t; cloudMat.opacity = 0.85; cloudMat.needsUpdate = true; });
  clouds = new THREE.Mesh(new THREE.SphereGeometry(662, 96, 64), cloudMat);
  earth.add(clouds);

  const atmo = new THREE.Mesh(new THREE.SphereGeometry(700, 64, 48), outside(new THREE.ShaderMaterial({
    vertexShader: `varying vec3 vN; varying vec3 vV;
      void main(){ vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position,1.0);
        vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying vec3 vN; varying vec3 vV;
      void main(){ float f = clamp(-dot(vN, vV) / 0.38, 0.0, 1.0); float i = pow(f, 2.5);
        gl_FragColor = vec4(vec3(0.3,0.62,1.0) * i * 1.4, 1.0); }`,
    side: THREE.BackSide, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
  })));
  earth.add(atmo);

  // Hold
  const moonMat = outside(new THREE.MeshPhongMaterial({ color: 0x999999, shininess: 2 }));
  loadTex('moon_1024.jpg', (t) => { moonMat.map = t; moonMat.color.set(0xffffff); moonMat.needsUpdate = true; });
  const moon = new THREE.Mesh(new THREE.SphereGeometry(60, 48, 32), moonMat);
  moon.position.set(-900, 260, 700);
  moon.renderOrder = -75;
  space.add(moon);
}
buildSpace();

// ---------------------------------------------------------------- Ellenséges drónok (csak a lyukakon át láthatók)
const droneMats = {
  body: outside(new THREE.MeshStandardMaterial({ color: 0x22262e, metalness: 0.9, roughness: 0.35 })),
  plate: outside(new THREE.MeshStandardMaterial({ color: 0x5a6270, metalness: 0.8, roughness: 0.4 })),
  glow: outside(new THREE.MeshBasicMaterial({ color: 0xff2a2a })),
};
class Drone {
  constructor() {
    const g = (this.group = new THREE.Group());
    const body = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 18), droneMats.body); body.scale.set(1, 0.75, 1);
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(1.35, 0.09, 8, 48), droneMats.glow);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 12), droneMats.glow); eye.position.z = 0.82;
    const wing = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.12, 0.8), droneMats.plate);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.6, 0.6), droneMats.plate);
    g.add(body, this.ring, eye, wing, fin);
    g.traverse((o) => { o.renderOrder = -70; });
    this.hitR = 1.7;
    scene.add(g);
    this.spawn();
  }
  spawn() {
    this.alive = true; this.group.visible = true;
    this.angle = rand(0, Math.PI * 2); this.radius = rand(12, 26); this.height = rand(0.5, 6);
    this.speed = (Math.random() < 0.5 ? -1 : 1) * rand(0.04, 0.11); this.phase = rand(0, 10);
  }
  update(dt, head) {
    if (!this.alive) { if (elapsed > this.respawnAt) this.spawn(); return; }
    this.angle += this.speed * dt;
    const r = this.radius + Math.sin(elapsed * 0.2 + this.phase) * 4;
    this.group.position.set(Math.cos(this.angle) * r, this.height + Math.sin(elapsed * 0.8 + this.phase) * 0.7, Math.sin(this.angle) * r);
    this.group.lookAt(head);
    this.ring.rotation.z += dt * 2;
  }
}
const drones = Array.from({ length: 6 }, () => new Drone());

// ---------------------------------------------------------------- Effektek
class Sparks {
  constructor(n, size, out = false, floor = true) {
    this.n = n; this.i = 0; this.floor = floor;
    this.pos = new Float32Array(n * 3).fill(-9999);
    this.col = new Float32Array(n * 3);
    this.base = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.life = new Float32Array(n); this.max = new Float32Array(n);
    const g = new THREE.BufferGeometry();
    this.pA = new THREE.BufferAttribute(this.pos, 3); this.cA = new THREE.BufferAttribute(this.col, 3);
    g.setAttribute('position', this.pA); g.setAttribute('color', this.cA);
    const m = new THREE.PointsMaterial({ size, map: TEX.dot, vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false });
    if (out) outside(m);
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }
  burst(p, normal, count, speed, palette) {
    const d = new THREE.Vector3();
    for (let k = 0; k < count; k++) {
      const i = this.i++ % this.n;
      d.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize();
      if (normal) d.addScaledVector(normal, 1.3).normalize();
      const s = speed * rand(0.25, 1.1);
      this.pos.set([p.x, p.y, p.z], i * 3);
      this.vel.set([d.x * s, d.y * s, d.z * s], i * 3);
      const c = palette[(Math.random() * palette.length) | 0];
      this.base.set(c, i * 3);
      this.max[i] = this.life[i] = rand(0.25, 0.85);
    }
  }
  update(dt) {
    let any = false;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue;
      any = true;
      this.life[i] -= dt;
      const k = i * 3;
      if (this.life[i] <= 0) { this.pos[k + 1] = -9999; this.col[k] = this.col[k + 1] = this.col[k + 2] = 0; continue; }
      this.vel[k + 1] -= 4.5 * dt;
      this.pos[k] += this.vel[k] * dt; this.pos[k + 1] += this.vel[k + 1] * dt; this.pos[k + 2] += this.vel[k + 2] * dt;
      if (this.floor && this.pos[k + 1] < 0.005) { this.pos[k + 1] = 0.005; this.vel[k + 1] *= -0.4; this.vel[k] *= 0.6; this.vel[k + 2] *= 0.6; }
      const f = this.life[i] / this.max[i], b = f * f;
      this.col[k] = this.base[k] * b; this.col[k + 1] = this.base[k + 1] * b * f; this.col[k + 2] = this.base[k + 2] * b * f;
    }
    if (any) { this.pA.needsUpdate = true; this.cA.needsUpdate = true; }
  }
}
const HOT = [[1, 0.95, 0.8], [1, 0.75, 0.3], [1, 0.5, 0.12], [1, 1, 1]];
const sparksIn = new Sparks(1600, 0.022);
const sparksOut = new Sparks(800, 0.45, true, false);

// Törmelék
const debris = [];
const DEBRIS_MAX = 320;
const debrisGeos = [new THREE.BoxGeometry(1, 1, 1), new THREE.IcosahedronGeometry(0.62, 0), new THREE.TetrahedronGeometry(0.75, 0)];
const debrisMats = [
  new THREE.MeshStandardMaterial({ color: 0xe6e1d8, roughness: 0.95 }),
  new THREE.MeshStandardMaterial({ color: 0xe6e1d8, roughness: 0.95 }),
  new THREE.MeshStandardMaterial({ color: 0x9d9890, roughness: 0.95 }),
  new THREE.MeshStandardMaterial({ color: 0x8f4a36, roughness: 0.9 }),
  new THREE.MeshStandardMaterial({ color: 0x2a2622, roughness: 0.9 }),
];
function spawnDebris(p, n, tx, ty, r, count, power) {
  for (let k = 0; k < count; k++) {
    const m = new THREE.Mesh(debrisGeos[(Math.random() * 3) | 0], debrisMats[(Math.random() * debrisMats.length) | 0]);
    const s = rand(0.012, 0.055) * (1 + power * 0.8);
    m.scale.set(s * rand(0.6, 1.5), s * rand(0.4, 1.1), s * rand(0.6, 1.5));
    const a = rand(0, Math.PI * 2), rr = Math.sqrt(Math.random()) * r * 0.8;
    m.position.copy(p).addScaledVector(tx, Math.cos(a) * rr).addScaledVector(ty, Math.sin(a) * rr).addScaledVector(n, rand(0.02, 0.05));
    m.rotation.set(rand(0, 6), rand(0, 6), rand(0, 6));
    const v = n.clone().multiplyScalar(rand(0.6, 2.8) * (1 + power * 1.4));
    v.addScaledVector(tx, rand(-0.8, 0.8) * (1 + power)).addScaledVector(ty, rand(-0.8, 0.8) * (1 + power));
    v.y += rand(0, 1.2);
    const av = new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(16);
    scene.add(m);
    debris.push({ m, v, av, life: 0, half: s * 0.4, rest: false, s: m.scale.clone() });
  }
  while (debris.length > DEBRIS_MAX) scene.remove(debris.shift().m);
}
function updateDebris(dt) {
  for (let i = debris.length - 1; i >= 0; i--) {
    const d = debris[i];
    d.life += dt;
    if (!d.rest) {
      d.v.y -= 9.81 * dt;
      d.m.position.addScaledVector(d.v, dt);
      d.m.rotation.x += d.av.x * dt; d.m.rotation.y += d.av.y * dt; d.m.rotation.z += d.av.z * dt;
      if (d.m.position.y < d.half) {
        d.m.position.y = d.half;
        d.v.y = -d.v.y * 0.28; d.v.x *= 0.6; d.v.z *= 0.6; d.av.multiplyScalar(0.55);
        if (d.v.lengthSq() < 0.05) d.rest = true;
      }
      if (mode === 'desktop') {
        for (const ax of ['x', 'z']) if (Math.abs(d.m.position[ax]) > 2.45) { d.m.position[ax] = Math.sign(d.m.position[ax]) * 2.45; d.v[ax] *= -0.3; }
      }
    }
    if (d.life > 25) {
      const f = Math.max(0, 1 - (d.life - 25) / 2);
      d.m.scale.copy(d.s).multiplyScalar(f);
      if (f <= 0) { scene.remove(d.m); debris.splice(i, 1); }
    }
  }
}

// Por, tűzgolyó (sprite-ok)
const puffs = [];
function spawnPuff(p, v, size, life, mat, grow) {
  const s = new THREE.Sprite(mat);
  s.position.copy(p); s.scale.setScalar(size);
  mat.rotation = rand(0, 6.28);
  scene.add(s);
  puffs.push({ s, v, size, life: 0, max: life, grow, op: mat.opacity });
}
function spawnDust(p, n, size) {
  const mat = new THREE.SpriteMaterial({ map: TEX.dust, color: 0xbdb6aa, transparent: true, opacity: 0.55, depthWrite: false });
  const v = n.clone().multiplyScalar(rand(0.25, 0.55)).add(new THREE.Vector3(rand(-0.1, 0.1), rand(-0.05, 0.15), rand(-0.1, 0.1)));
  spawnPuff(p.clone().addScaledVector(n, 0.06), v, size, rand(1.6, 2.8), mat, 2.5);
}
function spawnFireball(p, size) {
  const mat = outside(new THREE.SpriteMaterial({ map: TEX.glow, color: 0xffa040, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false }));
  spawnPuff(p.clone(), new THREE.Vector3(), size, 1.2, mat, 3);
}
function updatePuffs(dt) {
  for (let i = puffs.length - 1; i >= 0; i--) {
    const p = puffs[i];
    p.life += dt;
    const f = p.life / p.max;
    if (f >= 1) { scene.remove(p.s); p.s.material.dispose(); puffs.splice(i, 1); continue; }
    p.s.position.addScaledVector(p.v, dt); p.v.multiplyScalar(0.97);
    p.s.scale.setScalar(p.size * (1 + f * p.grow));
    p.s.material.opacity = p.op * Math.pow(1 - f, 1.5);
  }
}

// Lézersugarak
const beams = [];
const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true).rotateX(Math.PI / 2);
function spawnBeam(a, b, color, width, out = false) {
  const len = a.distanceTo(b);
  if (len < 0.001) return;
  const grp = new THREE.Group();
  const coreM = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const glowM = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false });
  if (out) { outside(coreM); outside(glowM); }
  const core = new THREE.Mesh(beamGeo, coreM); core.scale.set(width * 0.35, width * 0.35, len);
  const glow = new THREE.Mesh(beamGeo, glowM); glow.scale.set(width, width, len);
  grp.add(core, glow);
  grp.position.copy(a).add(b).multiplyScalar(0.5);
  grp.lookAt(b);
  scene.add(grp);
  beams.push({ grp, core, glow, life: 0.13, max: 0.13, w: width, len });
}
function updateBeams(dt) {
  for (let i = beams.length - 1; i >= 0; i--) {
    const b = beams[i];
    b.life -= dt;
    if (b.life <= 0) { scene.remove(b.grp); b.core.material.dispose(); b.glow.material.dispose(); beams.splice(i, 1); continue; }
    const f = b.life / b.max;
    b.core.material.opacity = f; b.glow.material.opacity = 0.7 * f;
    b.glow.scale.set(b.w * (0.5 + f * 0.5), b.w * (0.5 + f * 0.5), b.len);
  }
}

let flashT = 0, flashPeak = 0;
function flashAt(p, peak) { flashLight.position.copy(p); flashPeak = peak; flashT = 0.18; }

// ---------------------------------------------------------------- Pontszám, HUD
const state = { drones: 0, toast: '', toastUntil: 0 };
function toast(t, s = 3) { state.toast = t; state.toastUntil = elapsed + s; }
function stats() {
  let d = 0, t = 0;
  walls.forEach((w) => { d += w.destroyed; t += w.total; });
  const area = d * CELL * CELL, total = t * CELL * CELL;
  return { area, total, pct: total > 0 ? (area / total) * 100 : 0, count: walls.size, score: Math.round(area * 100) + state.drones * 100 };
}

const hudCanvas = document.createElement('canvas');
hudCanvas.width = 512; hudCanvas.height = 300;
const hudCtx = hudCanvas.getContext('2d');
const hudTex = new THREE.CanvasTexture(hudCanvas);
hudTex.colorSpace = THREE.SRGBColorSpace;
const hudMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.1), new THREE.MeshBasicMaterial({ map: hudTex, transparent: true, depthWrite: false }));
hudMesh.renderOrder = 20;
hudMesh.position.set(0, 0.07, 0.06);
hudMesh.rotation.x = -0.7;
hudMesh.visible = false;
let hudParent = null, hudTimer = 0;

function hudLines() {
  const s = stats();
  return {
    s,
    lines: [
      `Pontszám: ${s.score}`,
      `Lerombolt fal: ${s.area.toFixed(2)} m²  (${s.pct.toFixed(1)}%)`,
      `Kilőtt drón: ${state.drones}`,
      `Rombolható felületek: ${s.count}`,
    ],
    toast: elapsed < state.toastUntil ? state.toast : '',
  };
}
function drawHud() {
  const { lines, toast: t } = hudLines();
  const g = hudCtx;
  g.clearRect(0, 0, 512, 300);
  g.fillStyle = 'rgba(5,15,25,0.82)';
  g.strokeStyle = '#35e0ff'; g.lineWidth = 4;
  g.beginPath(); g.roundRect(4, 4, 504, 292, 22); g.fill(); g.stroke();
  g.fillStyle = '#5fe3ff'; g.font = 'bold 38px system-ui, sans-serif';
  g.fillText('LÉZERBONTÓ MR', 24, 52);
  g.fillStyle = '#e8f1ff'; g.font = '28px system-ui, sans-serif';
  lines.forEach((l, i) => g.fillText(l, 24, 100 + i * 38));
  if (t) { g.fillStyle = '#ffd27a'; g.font = 'bold 24px system-ui, sans-serif'; g.fillText(t, 24, 278); }
  hudTex.needsUpdate = true;
  if (mode === 'desktop') deskHud.textContent = ['LÉZERBONTÓ MR – asztali előnézet', ...lines, t].join('\n');
}

// ---------------------------------------------------------------- Lövés, ütközés
const raycaster = new THREE.Raycaster();
const _ray = new THREE.Ray(), _sph = new THREE.Sphere(), _tmp = new THREE.Vector3();

function traceShot(origin, dir, sightOnly = false) {
  raycaster.set(origin, dir); raycaster.near = 0; raycaster.far = 200;
  const targets = [];
  walls.forEach((w) => { if (w.poly) targets.push(w.surface); });
  const hits = targets.length ? raycaster.intersectObjects(targets, false) : [];
  if (!hits.length) return { type: 'none' };
  const d0 = hits[0].distance;
  for (const h of hits) {
    if (h.distance > d0 + 0.15) break; // csak az egymáshoz közeli (pl. ajtó + fal) síkokat vizsgáljuk együtt
    const w = h.object.userData.wall;
    const local = w.toLocal(h.point);
    if (!w.isHole(local.x, local.y)) return { type: 'wall', wall: w, point: h.point.clone(), local, dist: h.distance };
  }
  const res = { type: 'through', point: hits[0].point.clone(), dist: d0, wall: hits[0].object.userData.wall };
  if (!sightOnly) {
    _ray.set(origin, dir);
    let best = Infinity;
    for (const d of drones) {
      if (!d.alive) continue;
      _sph.set(d.group.position, d.hitR);
      if (_ray.intersectSphere(_sph, _tmp)) {
        const dist = _tmp.distanceTo(origin);
        if (dist > d0 && dist < best) { best = dist; res.drone = d; res.dronePoint = _tmp.clone(); }
      }
    }
  }
  return res;
}

function hitWall(res, power) {
  const charged = power > 0;
  const w = res.wall;
  const r = charged ? 0.22 + 0.33 * power : rand(0.075, 0.125);
  w.addHole(res.local.x, res.local.y, r, elapsed);
  const n = w.normal(), tx = w.tangentX(), ty = w.tangentY();
  const p = res.point;
  sparksIn.burst(p.clone().addScaledVector(n, 0.01), n, charged ? 170 : 45, charged ? 5 : 3.2, HOT);
  const nPuffs = charged ? Math.round(3 + 4 * power) : 1;
  for (let i = 0; i < nPuffs; i++) {
    const a = rand(0, 6.28), rr = rand(0, r);
    spawnDust(p.clone().addScaledVector(tx, Math.cos(a) * rr).addScaledVector(ty, Math.sin(a) * rr), n, charged ? 0.35 : 0.18);
  }
  spawnDebris(p, n, tx, ty, r, charged ? Math.round(30 + 70 * power) : Math.round(rand(6, 12)), charged ? power : 0);
  flashAt(p.clone().addScaledVector(n, 0.25), charged ? 25 : 6);
  sfx.impact(p, charged, power);
}

function killDrone(d, p) {
  d.alive = false; d.group.visible = false; d.respawnAt = elapsed + 4;
  sparksOut.burst(p, null, 240, 9, HOT);
  spawnFireball(d.group.position, 5);
  sfx.boom(d.group.position, 0.7);
  state.drones++;
  toast('Drón kilőve! +100 pont', 2);
}

// ---------------------------------------------------------------- Fegyverek
const allGuns = [];
const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _m = new THREE.Vector3(), _q = new THREE.Quaternion(), _n = new THREE.Vector3();

function makeGun(color) {
  const root = new THREE.Group(), kick = new THREE.Group();
  root.add(kick);
  const dark = new THREE.MeshStandardMaterial({ color: 0x262b33, metalness: 0.85, roughness: 0.32 });
  const light = new THREE.MeshStandardMaterial({ color: 0xc7ccd4, metalness: 0.75, roughness: 0.28 });
  const glow = new THREE.MeshBasicMaterial({ color });
  const add = (geo, mat, x, y, z, rx = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.x = rx; kick.add(m); return m; };
  add(new THREE.BoxGeometry(0.042, 0.055, 0.17), dark, 0, -0.004, 0.035);
  add(new THREE.BoxGeometry(0.028, 0.014, 0.13), light, 0, 0.029, 0.03);
  add(new THREE.CylinderGeometry(0.012, 0.015, 0.13, 16).rotateX(Math.PI / 2), light, 0, 0, -0.1);
  add(new THREE.BoxGeometry(0.032, 0.1, 0.042), dark, 0, -0.066, 0.09, 0.35);
  add(new THREE.BoxGeometry(0.008, 0.03, 0.08), glow, 0.023, -0.003, 0.04);
  add(new THREE.BoxGeometry(0.008, 0.03, 0.08), glow, -0.023, -0.003, 0.04);
  for (let k = 0; k < 3; k++) add(new THREE.TorusGeometry(0.019, 0.0045, 8, 24), glow, 0, 0, -0.06 - k * 0.032);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0, -0.172);
  kick.add(muzzle);
  const orbMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
  const orb = new THREE.Mesh(new THREE.SphereGeometry(0.011, 16, 12), orbMat);
  muzzle.add(orb);
  const flashMat = new THREE.SpriteMaterial({ map: TEX.dot, color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  const flash = new THREE.Sprite(flashMat);
  flash.scale.setScalar(0.09);
  muzzle.add(flash);

  const sight = new THREE.Line(
    new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, -1], 3)),
    new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
  sight.frustumCulled = false; sight.visible = false;
  scene.add(sight);
  const reticle = new THREE.Mesh(new THREE.RingGeometry(0.012, 0.02, 24),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  reticle.visible = false;
  scene.add(reticle);

  const gun = {
    root, kick, muzzle, orb, flash, sight, reticle, color: new THREE.Color(color),
    active: false, desktop: false, controller: null, inputSource: null,
    trigger: false, nextShot: 0, charging: false, chargeStart: 0, chargeHandle: null, nextHaptic: 0,
    flashV: 0, recoil: 0, pitch: 1, prevA: false, prevB: false,
  };
  gun.setColor = (hex) => {
    gun.color.set(hex);
    [glow, orbMat, flashMat, sight.material, reticle.material].forEach((m) => m.color.set(hex));
  };
  allGuns.push(gun);
  return gun;
}

function pulse(gun, v, ms) {
  const h = gun.inputSource?.gamepad?.hapticActuators?.[0];
  if (!h?.pulse) return;
  try { const p = h.pulse(Math.min(1, v), ms); p?.catch?.(() => {}); } catch (e) { /* nem támogatott */ }
}

function gunRay(gun, o, d) {
  if (gun.desktop) { camera.getWorldPosition(o); camera.getWorldDirection(d); }
  else { gun.muzzle.getWorldPosition(o); d.set(0, 0, -1).transformDirection(gun.controller.matrixWorld); }
}

function fireGun(gun, power) {
  const charged = power > 0;
  gunRay(gun, _o, _d);
  const origin = _o.clone(), dir = _d.clone();
  const muzzle = gun.muzzle.getWorldPosition(new THREE.Vector3());
  const res = traceShot(origin, dir);
  const col = charged ? 0xffa040 : gun.color.getHex();
  const width = charged ? 0.02 + 0.03 * power : 0.008;
  sfx.laser(muzzle, charged, gun.pitch);
  gun.flashV = 1;
  gun.recoil = charged ? 0.05 : 0.018;
  pulse(gun, charged ? 1 : 0.45, charged ? 180 : 40);
  sparksIn.burst(muzzle, dir, charged ? 30 : 5, 1.2, HOT);

  if (res.type === 'wall') {
    spawnBeam(muzzle, res.point, col, width);
    hitWall(res, power);
  } else if (res.type === 'through') {
    spawnBeam(muzzle, res.point, col, width);
    const end = res.drone ? res.dronePoint : res.point.clone().addScaledVector(dir, 80);
    spawnBeam(res.point, end, col, width * 4, true);
    if (res.drone) killDrone(res.drone, res.dronePoint);
  } else {
    spawnBeam(muzzle, origin.clone().addScaledVector(dir, 6), col, width);
  }
}

function startCharge(gun) {
  if (gun.charging) return;
  gun.charging = true; gun.chargeStart = elapsed;
  gun.chargeHandle = sfx.startCharge();
}
function releaseCharge(gun, fire = true) {
  if (!gun.charging) return;
  gun.charging = false;
  sfx.stopCharge(gun.chargeHandle); gun.chargeHandle = null;
  const p = Math.min(1, (elapsed - gun.chargeStart) / 1.4);
  if (fire && p >= 0.25) fireGun(gun, p);
}

// Quest kontrollerek
const controllers = [0, 1].map((i) => {
  const controller = renderer.xr.getController(i);
  scene.add(controller);
  const gun = makeGun(0x35e0ff);
  gun.controller = controller;
  gun.root.visible = false;
  controller.add(gun.root);
  controller.addEventListener('connected', (e) => {
    gun.inputSource = e.data;
    const left = e.data.handedness === 'left';
    gun.setColor(left ? 0xff4fa0 : 0x35e0ff);
    gun.pitch = left ? 0.9 : 1;
    gun.active = mode === 'ar';
    gun.root.visible = gun.active;
    if (left || !hudParent) { controller.add(hudMesh); hudParent = controller; hudMesh.visible = true; }
  });
  controller.addEventListener('disconnected', () => {
    gun.inputSource = null; gun.active = false; gun.root.visible = false;
    gun.sight.visible = false; gun.reticle.visible = false;
    if (hudParent === controller) { controller.remove(hudMesh); hudParent = null; }
  });
  controller.addEventListener('selectstart', () => { if (mode === 'ar') gun.trigger = true; });
  controller.addEventListener('selectend', () => { gun.trigger = false; });
  controller.addEventListener('squeezestart', () => { if (mode === 'ar') startCharge(gun); });
  controller.addEventListener('squeezeend', () => releaseCharge(gun));
  return controller;
});

// Asztali fegyver (kamerán)
const deskGun = makeGun(0x35e0ff);
deskGun.desktop = true;
deskGun.root.position.set(0.17, -0.15, -0.32);
deskGun.root.visible = false;
camera.add(deskGun.root);

function updateGuns(dt) {
  for (const gun of allGuns) {
    if (!gun.active) { gun.sight.visible = false; gun.reticle.visible = false; continue; }
    gunRay(gun, _o, _d);
    const res = traceShot(_o, _d, true);
    gun.muzzle.getWorldPosition(_m);
    const end = res.type === 'none' ? _o.clone().addScaledVector(_d, 4) : res.point;
    if (!gun.desktop) {
      const arr = gun.sight.geometry.attributes.position;
      arr.setXYZ(0, _m.x, _m.y, _m.z); arr.setXYZ(1, end.x, end.y, end.z); arr.needsUpdate = true;
      gun.sight.visible = true;
    }
    if (res.type === 'wall') {
      res.wall.normal(_n);
      gun.reticle.position.copy(res.point).addScaledVector(_n, 0.005);
      res.wall.group.getWorldQuaternion(_q);
      gun.reticle.quaternion.copy(_q);
      gun.reticle.visible = true;
    } else gun.reticle.visible = false;

    if (gun.trigger && elapsed >= gun.nextShot) { fireGun(gun, 0); gun.nextShot = elapsed + 0.16; }

    if (gun.charging) {
      const p = Math.min(1, (elapsed - gun.chargeStart) / 1.4);
      gun.orb.scale.setScalar(0.6 + p * 2.6);
      gun.orb.material.color.copy(gun.color).lerp(new THREE.Color(0xffb050), p);
      sfx.updateCharge(gun.chargeHandle, p);
      if (elapsed > gun.nextHaptic) { pulse(gun, 0.1 + p * 0.5, 40); gun.nextHaptic = elapsed + 0.08; }
    } else {
      gun.orb.scale.setScalar(THREE.MathUtils.lerp(gun.orb.scale.x, 0.6, Math.min(1, dt * 10)));
      gun.orb.material.color.copy(gun.color);
    }
    gun.flashV = Math.max(0, gun.flashV - dt * 12);
    gun.flash.material.opacity = gun.flashV;
    gun.kick.position.z = gun.recoil;
    gun.recoil *= Math.exp(-dt * 16);

    const gp = gun.inputSource?.gamepad;
    if (gp) {
      const a = !!gp.buttons[4]?.pressed, b = !!gp.buttons[5]?.pressed;
      if (a && !gun.prevA) placeManualWall();
      if (b && !gun.prevB) resetAll();
      gun.prevA = a; gun.prevB = b;
    }
  }
}

// ---------------------------------------------------------------- Quest szobaadatok (plane detection)
const planeMap = new Map();
const manualWalls = [];
const RX_NEG = new THREE.Matrix4().makeRotationX(-Math.PI / 2);
const RX_POS = new THREE.Matrix4().makeRotationX(Math.PI / 2);
const _pm = new THREE.Matrix4(), _pp = new THREE.Vector3(), _pn = new THREE.Vector3(), _cam = new THREE.Vector3();
const EXCLUDED = ['table', 'couch', 'bed', 'screen', 'storage', 'lamp', 'plant', 'floor', 'ceiling'];
let arStart = 0, noWallHint = false;

function updatePlanes(frame) {
  const planes = frame.detectedPlanes;
  if (!planes) return;
  const ref = renderer.xr.getReferenceSpace();
  renderer.xr.getCamera().getWorldPosition(_cam);
  let added = 0;
  planes.forEach((plane) => {
    let e = planeMap.get(plane);
    if (e === null) return;
    const pose = frame.getPose(plane.planeSpace, ref);
    if (!pose) return;
    _pm.fromArray(pose.transform.matrix);
    if (e === undefined) {
      _pn.set(0, 1, 0).transformDirection(_pm);
      _pp.setFromMatrixPosition(_pm);
      const label = (plane.semanticLabel || '').toLowerCase();
      const vertical = plane.orientation ? plane.orientation === 'vertical' : Math.abs(_pn.y) < 0.5;
      const ok = vertical ? !EXCLUDED.includes(label) : (label === 'ceiling' || (!label && _pp.y > 1.9));
      if (!ok) { planeMap.set(plane, null); return; }
      const flip = _pn.dot(_cam.clone().sub(_pp)) < 0; // a fal "belső" oldala nézzen a játékos felé
      e = { wall: new Wall({ label: label || (vertical ? 'wall' : 'ceiling') }), flip, changed: -1 };
      planeMap.set(plane, e);
      added++;
    }
    e.wall.setMatrix(_pm, e.flip ? RX_POS : RX_NEG);
    if (plane.lastChangedTime !== e.changed) {
      e.changed = plane.lastChangedTime;
      const pts = plane.polygon.map((p) => new THREE.Vector2(p.x, e.flip ? p.z : -p.z));
      if (pts.length >= 3) e.wall.setPolygon(pts);
    }
  });
  for (const [plane, e] of planeMap) {
    if (!planes.has(plane)) { if (e) e.wall.dispose(); planeMap.delete(plane); }
  }
  if (added) toast(`${added} új rombolható felület felismerve`, 3);
}

function placeManualWall() {
  if (mode !== 'ar') return;
  const xrCam = renderer.xr.getCamera();
  const p = xrCam.getWorldPosition(new THREE.Vector3());
  const f = xrCam.getWorldDirection(new THREE.Vector3()); f.y = 0;
  if (f.lengthSq() < 1e-4) f.set(0, 0, -1);
  f.normalize();
  const o = new THREE.Object3D();
  o.position.set(p.x + f.x * 2, 0, p.z + f.z * 2);
  o.lookAt(p.x, 0, p.z);
  o.updateMatrix();
  const w = new Wall({ label: 'virtual', visibleMat: MAT.panel });
  w.setMatrix(o.matrix);
  w.setPolygon(rectPoly(-1.5, 1.5, 0, 2.4));
  manualWalls.push(w);
  toast('Virtuális fal elhelyezve', 2);
}

function clearDebris() {
  debris.forEach((d) => scene.remove(d.m));
  debris.length = 0;
}
function resetAll() {
  walls.forEach((w) => w.reset());
  clearDebris();
  state.drones = 0;
  drones.forEach((d) => d.spawn());
  toast('Falak helyreállítva – új kör!', 2.5);
}

// ---------------------------------------------------------------- Asztali előnézet
const deskRoom = new THREE.Group();
deskRoom.visible = false;
scene.add(deskRoom);
const deskWalls = [];
const keys = {};
let yaw = 0, pitch = 0, locked = false;

function buildDesktopRoom() {
  const W = 5, D = 5, H = 2.7;
  const defs = [
    { pos: [0, 0, -D / 2], ry: 0, w: W }, { pos: [0, 0, D / 2], ry: Math.PI, w: W },
    { pos: [-W / 2, 0, 0], ry: Math.PI / 2, w: D }, { pos: [W / 2, 0, 0], ry: -Math.PI / 2, w: D },
  ];
  for (const d of defs) {
    const w = new Wall({ label: 'wall', visibleMat: MAT.plaster });
    w.setMatrix(new THREE.Matrix4().makeRotationY(d.ry).setPosition(...d.pos));
    w.setPolygon(rectPoly(-d.w / 2, d.w / 2, 0, H));
    deskWalls.push(w);
  }
  const ceil = new Wall({ label: 'ceiling', visibleMat: MAT.plaster });
  ceil.setMatrix(new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, H, 0));
  ceil.setPolygon(rectPoly(-W / 2, W / 2, -D / 2, D / 2));
  deskWalls.push(ceil);

  if (!deskRoom.children.length) {
    TEX.wood.repeat.set(2, 2);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ map: TEX.wood, roughness: 0.7 }));
    floor.rotation.x = -Math.PI / 2;
    deskRoom.add(floor);
    const lamp = new THREE.PointLight(0xfff0dd, 6, 8, 2);
    lamp.position.set(0, 2.4, 0);
    deskRoom.add(lamp);
  }
}
function clearDesktop() {
  deskWalls.forEach((w) => w.dispose());
  deskWalls.length = 0;
  deskRoom.visible = false;
  deskGun.active = false; deskGun.root.visible = false;
  crosshair.style.display = 'none'; deskHud.style.display = 'none';
  if (document.pointerLockElement) document.exitPointerLock();
}

function startDesktop() {
  sfx.init();
  if (mode === 'desktop') return;
  mode = 'desktop';
  buildDesktopRoom();
  deskRoom.visible = true;
  deskGun.active = true; deskGun.root.visible = true;
  renderer.setClearColor(0x0b0f14, 1);
  overlay.style.display = 'none';
  crosshair.style.display = 'block'; deskHud.style.display = 'block';
  camera.position.set(0, 1.6, 1.2); yaw = 0; pitch = 0;
  toast('Kattints a képre az irányításhoz', 4);
}

renderer.domElement.addEventListener('mousedown', (e) => {
  if (mode !== 'desktop') return;
  if (!locked) { renderer.domElement.requestPointerLock(); return; }
  if (e.button === 0) deskGun.trigger = true;
  if (e.button === 2) startCharge(deskGun);
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 0) deskGun.trigger = false;
  if (e.button === 2) releaseCharge(deskGun);
});
renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('pointerlockchange', () => { locked = document.pointerLockElement === renderer.domElement; });
document.addEventListener('mousemove', (e) => {
  if (!locked || mode !== 'desktop') return;
  yaw -= e.movementX * 0.0022;
  pitch = THREE.MathUtils.clamp(pitch - e.movementY * 0.0022, -1.45, 1.45);
});
window.addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'KeyR' && mode === 'desktop') resetAll();
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });

function updateDesktop(dt) {
  camera.rotation.set(pitch, yaw, 0);
  const f = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)), r = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const v = new THREE.Vector3();
  if (keys.KeyW) v.add(f); if (keys.KeyS) v.sub(f); if (keys.KeyD) v.add(r); if (keys.KeyA) v.sub(r);
  if (v.lengthSq()) camera.position.addScaledVector(v.normalize(), dt * 2);
  camera.position.x = THREE.MathUtils.clamp(camera.position.x, -2.2, 2.2);
  camera.position.z = THREE.MathUtils.clamp(camera.position.z, -2.2, 2.2);
}

// ---------------------------------------------------------------- Mixed reality munkamenet
async function startAR() {
  sfx.init();
  try {
    const session = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['local-floor'],
      optionalFeatures: ['plane-detection', 'hand-tracking'],
    });
    clearDesktop();
    mode = 'ar';
    renderer.setClearColor(0x000000, 0);
    await renderer.xr.setSession(session);
    overlay.style.display = 'none';
    arStart = elapsed; noWallHint = false;
    allGuns.forEach((g) => { if (!g.desktop && g.inputSource) { g.active = true; g.root.visible = true; } });
    toast('Szobaadatok betöltése…', 3);
    session.addEventListener('end', () => {
      for (const [, e] of planeMap) if (e) e.wall.dispose();
      planeMap.clear();
      manualWalls.forEach((w) => w.dispose());
      manualWalls.length = 0;
      clearDebris();
      allGuns.forEach((g) => { g.active = false; g.root.visible = false; g.trigger = false; releaseCharge(g, false); });
      mode = 'menu';
      overlay.style.display = 'flex';
      statusEl.textContent = 'A mixed reality munkamenet véget ért.';
    });
  } catch (err) {
    statusEl.textContent = 'Nem sikerült elindítani: ' + err.message;
  }
}

btnAR.addEventListener('click', startAR);
btnDesk.addEventListener('click', startDesktop);

if (navigator.xr) {
  navigator.xr.isSessionSupported('immersive-ar').then((ok) => {
    btnAR.disabled = !ok;
    statusEl.textContent = ok
      ? 'Készen áll! Nyomd meg a „Mixed Reality indítása” gombot.'
      : 'Ez a böngésző nem támogatja a mixed reality módot – próbáld a Quest 3 böngészőjében, vagy használd az asztali előnézetet.';
  }).catch(() => { statusEl.textContent = 'WebXR hiba – használd az asztali előnézetet.'; });
} else {
  statusEl.textContent = 'Nincs WebXR (HTTPS kell, pl. GitHub Pages). Asztali előnézet elérhető.';
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---------------------------------------------------------------- Fő ciklus
let last = performance.now() / 1000;
const _head = new THREE.Vector3();

renderer.setAnimationLoop((ts, frame) => {
  const now = performance.now() / 1000;
  const dt = Math.min(0.05, now - last);
  last = now; elapsed += dt;

  if (frame && mode === 'ar') {
    updatePlanes(frame);
    if (!noWallHint && elapsed - arStart > 6 && walls.size === 0) {
      noWallHint = true;
      toast('Nincs felismert fal: A/X = virtuális fal (Space Setup!)', 8);
    }
  }
  if (mode === 'desktop') updateDesktop(dt);

  scene.updateMatrixWorld();
  MAT.rim.uniforms.uTime.value = elapsed;
  walls.forEach((w) => w.update(dt));
  updateGuns(dt);

  sparksIn.update(dt); sparksOut.update(dt);
  updateDebris(dt); updatePuffs(dt); updateBeams(dt);
  flashT = Math.max(0, flashT - dt);
  flashLight.intensity = flashPeak * (flashT / 0.18);

  const viewer = mode === 'ar' ? renderer.xr.getCamera() : camera;
  viewer.getWorldPosition(_head);
  drones.forEach((d) => d.update(dt, _head));
  if (earth) { earth.rotation.y += dt * 0.004; clouds.rotation.y += dt * 0.0015; }
  sfx.updateListener(viewer);

  hudTimer -= dt;
  if (hudTimer <= 0 && mode !== 'menu') { drawHud(); hudTimer = 0.2; }

  renderer.render(scene, camera);
});

// Fejlesztői segéd (konzolból): __lezer.fire(0.8)
window.__lezer = { fire: (p = 0) => fireGun(deskGun, p), stats, look: (y, p) => { yaw = y; pitch = p; } };
