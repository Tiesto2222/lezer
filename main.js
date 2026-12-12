// LÉZERBONTÓ MR – DRÓNROHAM  ·  WebXR mixed reality játék Meta Quest 3-ra
// Elv: a Quest által felismert falsíkok a stencil-pufferbe 1-et írnak, a lyukak (és a nyitott ablak) ezt 2-re emelik.
// A külső világ (űr, Föld, kint lévő drónok) csak ott rajzolódik ki, ahol a stencil = 2,
// így a passthrough szobában valódi nyílásoknak tűnnek.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SFX } from './sfx.js';
import * as TX from './textures.js';

// ================================================================ DOM
const overlay = document.getElementById('overlay');
const btnAR = document.getElementById('btn-ar');
const btnDesk = document.getElementById('btn-desktop');
const statusEl = document.getElementById('status');
const deskHud = document.getElementById('desk-hud');
const crosshair = document.getElementById('crosshair');

// ================================================================ Renderer, jelenet
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, stencil: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.setClearColor(0x000000, 0);
renderer.localClippingEnabled = true;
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
const randDir = (v = new THREE.Vector3()) => v.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize();

const TEX = {
  dot: TX.dotTexture(), dust: TX.dustTexture(), glow: TX.glowTexture(), fire: TX.fireTexture(), smoke: TX.smokeTexture(),
  plaster: TX.plasterTexture(), wood: TX.woodTexture(), panel: TX.panelTexture(), nebula: TX.nebulaTexture(),
};

// ================================================================ Stencil segédek
function stencilize(mat, ref, func, zpass = THREE.KeepStencilOp) {
  mat.stencilWrite = true; // a three.js-ben ez kapcsolja be a stencil-tesztet
  mat.stencilRef = ref; mat.stencilFunc = func;
  mat.stencilFail = THREE.KeepStencilOp; mat.stencilZFail = THREE.KeepStencilOp; mat.stencilZPass = zpass;
  mat.stencilFuncMask = 0xff; mat.stencilWriteMask = 0xff;
  return mat;
}
const outside = (m) => stencilize(m, 2, THREE.EqualStencilFunc); // csak a nyílásokon át látszik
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
        vec3 col = mix(vec3(0.05,0.04,0.035), glow, g);
        float rawEdge = (1.0 - smoothstep(0.02, 0.08, vT)) * (1.0 - heat);
        col = mix(col, vec3(0.78,0.75,0.7), rawEdge);
        float a = (1.0 - smoothstep(0.25, 1.0, vT)) * (0.72 + 0.25 * vRand);
        gl_FragColor = vec4(col, max(a, g));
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

// ================================================================ Rombolható fal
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
    this.window = null; // ablaknyílás sokszöge a fal saját koordinátáiban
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
      const x = minX + (i + 0.5) * CELL, y = minY + (j + 0.5) * CELL;
      if (!pointInPoly(x, y, this.poly)) continue;
      if (this.window && pointInPoly(x, y, this.window)) { this.cells[j * this.nx + i] = 3; continue; } // az ablak nem számít
      this.cells[j * this.nx + i] = 1; this.total++;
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

  setWindow(pts) { this.window = pts; this.reset(); }

  _windowGeo() {
    const w = this.window;
    if (!w) return;
    let cx = 0, cy = 0;
    w.forEach((p) => { cx += p.x; cy += p.y; });
    cx /= w.length; cy /= w.length;
    for (let i = 0; i < w.length; i++) {
      const a = w[i], b = w[(i + 1) % w.length];
      this.hp.push(cx, cy, 0.002, a.x, a.y, 0.002, b.x, b.y, 0.002);
    }
  }

  addHole(x, y, r, time) {
    const n = 22, inner = [], outer = [];
    for (let i = 0; i < n; i++) { inner.push(r * rand(0.76, 1.14)); outer.push(inner[i] * rand(1.45, 2.05)); }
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
    this._windowGeo();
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
    if (gameWindow && gameWindow.wall === this) removeGameWindow();
    scene.remove(this.group);
    this.surface.geometry.dispose(); this.holeMesh.geometry.dispose(); this.rimMesh.geometry.dispose();
    this.gridMat.dispose();
    walls.delete(this);
  }
}

function rectPoly(x0, x1, y0, y1) {
  return [new THREE.Vector2(x0, y0), new THREE.Vector2(x1, y0), new THREE.Vector2(x1, y1), new THREE.Vector2(x0, y1)];
}

// ================================================================ Külső világ: űr, Föld, Hold, Nap
const TEX_BASE = 'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r160/examples/textures/planets/';
const loader = new THREE.TextureLoader();
let earth, clouds;

function loadTex(file, onLoad, srgb = true) {
  loader.load(TEX_BASE + file, (t) => { if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; onLoad(t); },
    undefined, () => console.warn('Textúra nem tölthető:', file));
}

(function buildSpace() {
  const space = new THREE.Group();
  scene.add(space);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1800, 48, 24),
    outside(new THREE.MeshBasicMaterial({ map: TEX.nebula, side: THREE.BackSide, depthWrite: false })));
  sky.renderOrder = -85;
  space.add(sky);

  const N = 7000, pos = new Float32Array(N * 3), col = new Float32Array(N * 3), c = new THREE.Color(), v = new THREE.Vector3();
  for (let i = 0; i < N; i++) {
    randDir(v).multiplyScalar(1600);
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
  clouds.renderOrder = -74;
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
  atmo.renderOrder = -74;
  earth.add(atmo);

  const moonMat = outside(new THREE.MeshPhongMaterial({ color: 0x999999, shininess: 2 }));
  loadTex('moon_1024.jpg', (t) => { moonMat.map = t; moonMat.color.set(0xffffff); moonMat.needsUpdate = true; });
  const moon = new THREE.Mesh(new THREE.SphereGeometry(60, 48, 32), moonMat);
  moon.position.set(-900, 260, 700);
  moon.renderOrder = -75;
  space.add(moon);
})();

// ================================================================ Effektek: szikrák, törmelék, por, sugarak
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
    if (out) this.points.renderOrder = -65;
    scene.add(this.points);
  }
  burst(p, normal, count, speed, palette, life = [0.25, 0.85]) {
    const d = new THREE.Vector3();
    for (let k = 0; k < count; k++) {
      const i = this.i++ % this.n;
      randDir(d);
      if (normal) d.addScaledVector(normal, 1.3).normalize();
      const s = speed * rand(0.25, 1.1);
      this.pos.set([p.x, p.y, p.z], i * 3);
      this.vel.set([d.x * s, d.y * s, d.z * s], i * 3);
      this.base.set(palette[(Math.random() * palette.length) | 0], i * 3);
      this.max[i] = this.life[i] = rand(life[0], life[1]);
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
const sparksIn = new Sparks(2400, 0.022);
const sparksOut = new Sparks(900, 0.3, true, false);

// Törmelék (fal és drón-szilánkok)
const debris = [];
const DEBRIS_MAX = 360;
const debrisGeos = [new THREE.BoxGeometry(1, 1, 1), new THREE.IcosahedronGeometry(0.62, 0), new THREE.TetrahedronGeometry(0.75, 0)];
const wallDebrisMats = [
  new THREE.MeshStandardMaterial({ color: 0xe6e1d8, roughness: 0.95 }),
  new THREE.MeshStandardMaterial({ color: 0xe6e1d8, roughness: 0.95 }),
  new THREE.MeshStandardMaterial({ color: 0x9d9890, roughness: 0.95 }),
  new THREE.MeshStandardMaterial({ color: 0x8f4a36, roughness: 0.9 }),
  new THREE.MeshStandardMaterial({ color: 0x2a2622, roughness: 0.9 }),
];
const shardMats = [
  new THREE.MeshStandardMaterial({ color: 0x1b1f26, metalness: 0.9, roughness: 0.3 }),
  new THREE.MeshStandardMaterial({ color: 0x1b1f26, metalness: 0.9, roughness: 0.3 }),
  new THREE.MeshStandardMaterial({ color: 0x7a1818, metalness: 0.6, roughness: 0.35 }),
  new THREE.MeshBasicMaterial({ color: 0xff8030 }), // izzó darabok
];
function addDebris(m, v, av, half) {
  scene.add(m);
  debris.push({ m, v, av, life: 0, half, rest: false, s: m.scale.clone() });
  while (debris.length > DEBRIS_MAX) scene.remove(debris.shift().m);
}
function spawnDebris(p, n, tx, ty, r, count, power) {
  for (let k = 0; k < count; k++) {
    const m = new THREE.Mesh(debrisGeos[(Math.random() * 3) | 0], wallDebrisMats[(Math.random() * wallDebrisMats.length) | 0]);
    const s = rand(0.012, 0.055) * (1 + power * 0.8);
    m.scale.set(s * rand(0.6, 1.5), s * rand(0.4, 1.1), s * rand(0.6, 1.5));
    const a = rand(0, Math.PI * 2), rr = Math.sqrt(Math.random()) * r * 0.8;
    m.position.copy(p).addScaledVector(tx, Math.cos(a) * rr).addScaledVector(ty, Math.sin(a) * rr).addScaledVector(n, rand(0.02, 0.05));
    m.rotation.set(rand(0, 6), rand(0, 6), rand(0, 6));
    const v = n.clone().multiplyScalar(rand(0.6, 2.8) * (1 + power * 1.4));
    v.addScaledVector(tx, rand(-0.8, 0.8) * (1 + power)).addScaledVector(ty, rand(-0.8, 0.8) * (1 + power));
    v.y += rand(0, 1.2);
    addDebris(m, v, randDir().multiplyScalar(16), s * 0.4);
  }
}
function spawnShards(p, count, s = 1) {
  for (let k = 0; k < count; k++) {
    const m = new THREE.Mesh(debrisGeos[(Math.random() * 3) | 0], shardMats[(Math.random() * shardMats.length) | 0]);
    const sz = rand(0.012, 0.04) * s;
    m.scale.set(sz * rand(0.5, 1.6), sz * rand(0.3, 1), sz * rand(0.5, 1.6));
    m.position.copy(p);
    m.rotation.set(rand(0, 6), rand(0, 6), rand(0, 6));
    const v = randDir().multiplyScalar(rand(1.5, 4.8) * s);
    v.y += rand(0.5, 1.8);
    addDebris(m, v, randDir().multiplyScalar(22), sz * 0.4);
  }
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

// Általános rövid életű effektek (sprite-ok, gyűrűk)
const fxList = [];
function addFx(obj, o) {
  scene.add(obj);
  fxList.push(Object.assign({ obj, t: 0, life: 1, s0: 0.1, s1: 1, a0: 1, vel: null, drag: 0, buoy: 0, delay: 0,
    billboard: false, c0: null, c1: null, smoke: false, ownGeo: false }, o));
}
const _vq = new THREE.Quaternion();
function updateFx(dt, viewer) {
  viewer.getWorldQuaternion(_vq);
  for (let i = fxList.length - 1; i >= 0; i--) {
    const e = fxList[i], o = e.obj;
    if (e.delay > 0) { e.delay -= dt; o.visible = false; continue; }
    o.visible = true;
    e.t += dt;
    const f = e.t / e.life;
    if (f >= 1) {
      scene.remove(o);
      o.material.dispose();
      if (e.ownGeo) o.geometry.dispose();
      fxList.splice(i, 1);
      continue;
    }
    const ease = 1 - (1 - f) * (1 - f);
    o.scale.setScalar(e.s0 + (e.s1 - e.s0) * ease);
    if (e.vel) {
      o.position.addScaledVector(e.vel, dt);
      e.vel.multiplyScalar(Math.exp(-e.drag * dt));
      e.vel.y += e.buoy * dt;
    }
    o.material.opacity = e.smoke
      ? e.a0 * (f < 0.15 ? f / 0.15 : Math.pow(1 - (f - 0.15) / 0.85, 1.3))
      : e.a0 * Math.pow(1 - f, 1.5);
    if (e.c0) o.material.color.copy(e.c0).lerp(e.c1, Math.min(1, f * 1.7));
    if (e.billboard) o.quaternion.copy(_vq);
  }
}
function spawnDust(p, n, size) {
  const mat = new THREE.SpriteMaterial({ map: TEX.dust, color: 0xbdb6aa, transparent: true, opacity: 0, depthWrite: false });
  mat.rotation = rand(0, 6.28);
  const s = new THREE.Sprite(mat);
  s.position.copy(p).addScaledVector(n, 0.06);
  const v = n.clone().multiplyScalar(rand(0.25, 0.55)).add(new THREE.Vector3(rand(-0.1, 0.1), rand(-0.05, 0.15), rand(-0.1, 0.1)));
  addFx(s, { life: rand(1.6, 2.8), s0: size, s1: size * 3.2, a0: 0.55, vel: v, drag: 1.2, smoke: true });
}

// Lézersugarak
const beams = [];
const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true).rotateX(Math.PI / 2);
function spawnBeam(a, b, color, width, out = false, life = 0.13) {
  const len = a.distanceTo(b);
  if (len < 0.001) return;
  const grp = new THREE.Group();
  const coreM = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const glowM = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false });
  if (out) { outside(coreM); outside(glowM); }
  const core = new THREE.Mesh(beamGeo, coreM); core.scale.set(width * 0.35, width * 0.35, len);
  const glow = new THREE.Mesh(beamGeo, glowM); glow.scale.set(width, width, len);
  if (out) { core.renderOrder = glow.renderOrder = -64; }
  grp.add(core, glow);
  grp.position.copy(a).add(b).multiplyScalar(0.5);
  grp.lookAt(b);
  scene.add(grp);
  beams.push({ grp, core, glow, life, max: life, w: width, len });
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

let flashT = 0, flashPeak = 0, flashDur = 0.18;
function flashAt(p, peak, dist = 4, dur = 0.18) {
  flashLight.position.copy(p); flashLight.distance = dist;
  flashPeak = peak; flashDur = dur; flashT = dur;
}

// ================================================================ LÁTVÁNYOS ROBBANÁS
const RING_GEO = new THREE.RingGeometry(0.82, 1, 64);
const C_HOT = new THREE.Color(1, 0.95, 0.75), C_FIRE = new THREE.Color(0.95, 0.28, 0.04);

function explosionFX(p, out = false, s = 1) {
  const fx = (m) => (out ? outside(m) : m);
  const order = out ? -63 : 10;
  const sprite = (mat) => { const o = new THREE.Sprite(fx(mat)); o.position.copy(p); o.renderOrder = order; return o; };
  const add = (m) => new THREE.SpriteMaterial(Object.assign({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }, m));

  if (!out) flashAt(p, 90 * s, 7, 0.35);

  // 1) vakító magvillanás
  addFx(sprite(add({ map: TEX.glow, color: 0xffffff })), { life: 0.2, s0: 0.15 * s, s1: 1.6 * s });
  // 2) tűzgolyók – fehérből narancsba, majd vörösbe hűlnek
  for (let i = 0; i < 16; i++) {
    const m = add({ map: TEX.fire, color: 0xffffff }); m.rotation = rand(0, 6.28);
    addFx(sprite(m), {
      life: rand(0.45, 0.95), s0: 0.12 * s, s1: rand(0.45, 0.85) * s,
      vel: randDir().multiplyScalar(rand(0.6, 2.4) * s), drag: 4, buoy: 0.6,
      c0: C_HOT, c1: C_FIRE, delay: rand(0, 0.06),
    });
  }
  // 3) sűrű, felszálló füst
  for (let i = 0; i < 11; i++) {
    const m = new THREE.SpriteMaterial({ map: TEX.smoke, color: 0x2e2824, transparent: true, depthWrite: false, opacity: 0 });
    m.rotation = rand(0, 6.28);
    const v = randDir().multiplyScalar(rand(0.25, 0.7) * s); v.y += 0.3;
    addFx(sprite(m), { life: rand(2.2, 3.8), s0: 0.2 * s, s1: rand(0.9, 1.6) * s, a0: 0.7, vel: v, drag: 1.5, buoy: 0.12, smoke: true, delay: rand(0.06, 0.22) });
  }
  // 4) lökéshullám-gyűrű (mindig a néző felé fordul) + vízszintes gyűrű
  const ringMat = (c) => fx(new THREE.MeshBasicMaterial({ color: c, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  const r1 = new THREE.Mesh(RING_GEO, ringMat(0xffd59a)); r1.position.copy(p); r1.renderOrder = order;
  addFx(r1, { life: 0.38, s0: 0.05, s1: 1.9 * s, billboard: true });
  const r2 = new THREE.Mesh(RING_GEO, ringMat(0xff7a30)); r2.position.copy(p); r2.rotation.x = -Math.PI / 2; r2.renderOrder = order;
  addFx(r2, { life: 0.55, s0: 0.05, s1: 2.8 * s, a0: 0.8 });
  // 5) sugárirányú tüskék
  for (let i = 0; i < 14; i++) spawnBeam(p, p.clone().addScaledVector(randDir(), rand(0.3, 1.0) * s), 0xffc070, 0.007, out, rand(0.1, 0.2));
  // 6) szikraeső
  (out ? sparksOut : sparksIn).burst(p, null, out ? 220 : 300, out ? 9 : 6.5, HOT, [0.4, 1.3]);
  // 7) fém szilánkok – a padlón is megmaradnak
  if (!out) spawnShards(p, 24, s);
  sfx.explosion(p, s);
  allGuns.forEach((g) => { if (g.active) pulse(g, 0.9, 160); });
}

// ================================================================ NYITOTT ABLAK
let gameWindow = null;
const clipIn = new THREE.Plane(), clipOut = new THREE.Plane();
const WMAT = {
  frame: new THREE.MeshStandardMaterial({ color: 0xf1f0ea, roughness: 0.45, metalness: 0.05 }),
  sill: new THREE.MeshStandardMaterial({ color: 0xe6e0d4, roughness: 0.55 }),
  glass: new THREE.MeshPhysicalMaterial({ color: 0xcfe4f2, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.2,
    depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.6 }),
  handle: new THREE.MeshStandardMaterial({ color: 0xc0c4ca, metalness: 0.9, roughness: 0.25 }),
  reveal: outside(new THREE.MeshStandardMaterial({ map: TEX.plaster, roughness: 0.95, side: THREE.DoubleSide })),
};

function buildWindowFrame(w, h) {
  const g = new THREE.Group();
  const t = 0.06, d = 0.07, z0 = 0.025;
  const box = (sx, sy, sz, x, y, z, m, parent = g) => {
    const me = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), m);
    me.position.set(x, y, z); parent.add(me); return me;
  };
  // tok
  box(w + 2 * t, t, d, 0, h / 2 + t / 2, z0, WMAT.frame);
  box(w + 2 * t, t, d, 0, -h / 2 - t / 2, z0, WMAT.frame);
  box(t, h, d, -(w / 2 + t / 2), 0, z0, WMAT.frame);
  box(t, h, d, w / 2 + t / 2, 0, z0, WMAT.frame);
  // kávák (falvastagság) – csak a nyíláson keresztül látszanak
  const rd = 0.3;
  const rev = (geo, x, y, z, rx, ry) => { const m = new THREE.Mesh(geo, WMAT.reveal); m.position.set(x, y, z); m.rotation.set(rx, ry, 0); m.renderOrder = -72; g.add(m); };
  rev(new THREE.PlaneGeometry(w, rd), 0, h / 2, -rd / 2, Math.PI / 2, 0);
  rev(new THREE.PlaneGeometry(w, rd), 0, -h / 2, -rd / 2, -Math.PI / 2, 0);
  rev(new THREE.PlaneGeometry(rd, h), -w / 2, 0, -rd / 2, 0, Math.PI / 2);
  rev(new THREE.PlaneGeometry(rd, h), w / 2, 0, -rd / 2, 0, -Math.PI / 2);
  // belső párkány
  box(w + 0.26, 0.03, 0.22, 0, -h / 2 - 0.015, 0.11, WMAT.sill);
  // két befelé kinyitott ablakszárny
  const sashes = [];
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(side * w / 2, 0, z0 + d / 2);
    g.add(pivot);
    const sw = w / 2, ft = 0.05, cx = -side * sw / 2;
    box(sw, ft, 0.05, cx, h / 2 - ft / 2, 0, WMAT.frame, pivot);
    box(sw, ft, 0.05, cx, -h / 2 + ft / 2, 0, WMAT.frame, pivot);
    box(ft, h, 0.05, cx - sw / 2 + ft / 2, 0, 0, WMAT.frame, pivot);
    box(ft, h, 0.05, cx + sw / 2 - ft / 2, 0, 0, WMAT.frame, pivot);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(sw - 2 * ft, h - 2 * ft), WMAT.glass);
    glass.position.set(cx, 0, 0); glass.renderOrder = 8;
    pivot.add(glass);
    box(0.018, 0.13, 0.03, -side * (sw - ft / 2), 0, 0.035, WMAT.handle, pivot);
    pivot.userData.side = side;
    sashes.push(pivot);
  }
  // figyelmeztető lámpa a tok tetején
  const lampMat = new THREE.MeshBasicMaterial({ color: 0x441010 });
  box(0.16, 0.03, 0.03, 0, h / 2 + t + 0.015, z0, lampMat);
  g.userData = { sashes, lampMat };
  return g;
}

function windowBasis(wall) {
  const N = wall.normal();
  if (Math.abs(N.y) > 0.3) return null;
  const U = new THREE.Vector3(0, 1, 0).addScaledVector(N, -N.y).normalize();
  const R = U.clone().cross(N).normalize();
  return { N, U, R };
}

// Hova fér el egy ablak ezen a falon (a játékoshoz legközelebbi pont körül)?
function fitWindowOnWall(wall, head) {
  if (!wall.poly) return null;
  wall.group.updateMatrixWorld(true);
  const B = windowBasis(wall);
  if (!B) return null;
  const { N, U, R } = B;
  const O = new THREE.Vector3().setFromMatrixPosition(wall.group.matrixWorld);
  const base = head.clone().addScaledVector(N, -head.clone().sub(O).dot(N));
  const offsets = [0];
  for (let s = 0.3; s <= 3.01; s += 0.3) offsets.push(s, -s);
  for (const [w, h, cy] of [[1.1, 1.25, 1.45], [0.9, 1.0, 1.35], [0.7, 0.8, 1.3]]) {
    for (const s of offsets) {
      const C = base.clone().addScaledVector(R, s);
      C.addScaledVector(U, (cy - C.y) / U.y);
      let ok = true;
      for (const [a, b] of [[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const p = C.clone().addScaledVector(R, a * (w / 2 + 0.12)).addScaledVector(U, b * (h / 2 + 0.12));
        const l = wall.toLocal(p);
        if (!pointInPoly(l.x, l.y, wall.poly)) { ok = false; break; }
      }
      if (ok) return { wall, C, R, U, N, w, h, offset: Math.abs(s) };
    }
  }
  return null;
}

// Ha a Quest felismert egy valódi ablakot, azt "nyitjuk ki"
function windowFromPlane(wall) {
  if (!wall.poly) return null;
  wall.group.updateMatrixWorld(true);
  const B = windowBasis(wall);
  if (!B) return null;
  const { N, U, R } = B;
  const O = new THREE.Vector3().setFromMatrixPosition(wall.group.matrixWorld);
  let s0 = Infinity, s1 = -Infinity, t0 = Infinity, t1 = -Infinity;
  for (const p of wall.poly) {
    const wp = new THREE.Vector3(p.x, p.y, 0).applyMatrix4(wall.group.matrixWorld).sub(O);
    const s = wp.dot(R), t = wp.dot(U);
    s0 = Math.min(s0, s); s1 = Math.max(s1, s); t0 = Math.min(t0, t); t1 = Math.max(t1, t);
  }
  const w = s1 - s0 - 0.04, h = t1 - t0 - 0.04;
  if (w < 0.45 || h < 0.45) return null;
  const C = O.clone().addScaledVector(R, (s0 + s1) / 2).addScaledVector(U, (t0 + t1) / 2);
  return { wall, C, R, U, N, w, h, offset: 0 };
}

function createGameWindow({ wall, C, R, U, N, w, h }) {
  wall.group.updateMatrixWorld(true);
  const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => {
    const l = wall.toLocal(C.clone().addScaledVector(R, (a * w) / 2).addScaledVector(U, (b * h) / 2));
    return new THREE.Vector2(l.x, l.y);
  });
  wall.setWindow(pts);
  const frame = buildWindowFrame(w, h);
  frame.matrixAutoUpdate = false;
  frame.matrix.copy(wall.group.matrixWorld).invert().multiply(new THREE.Matrix4().makeBasis(R, U, N).setPosition(C));
  wall.group.add(frame);
  wall.group.updateMatrixWorld(true);
  gameWindow = { wall, frame, w, h, C: C.clone(), R: R.clone(), U: U.clone(), N: N.clone() };
  updateWindowBasis();
  resetGame(4);
  toast('Kinyílt az ablak – onnan jönnek a drónok!', 4);
}

function removeGameWindow() {
  if (!gameWindow) return;
  gameWindow.frame.parent?.remove(gameWindow.frame);
  gameWindow.wall.window = null;
  gameWindow = null;
  clearInvaders();
}

function updateWindowBasis() {
  const W = gameWindow, e = W.frame.matrixWorld;
  W.R.setFromMatrixColumn(e, 0).normalize();
  W.U.setFromMatrixColumn(e, 1).normalize();
  W.N.setFromMatrixColumn(e, 2).normalize();
  W.C.setFromMatrixPosition(e);
  clipIn.setFromNormalAndCoplanarPoint(W.N, W.C);
  clipOut.copy(clipIn).negate();
}

const _ow = new THREE.Vector3();
function isOpenAt(p) {
  if (!gameWindow) return false;
  const W = gameWindow;
  _ow.copy(p).sub(W.C);
  return Math.abs(_ow.dot(W.N)) < 0.35 && Math.abs(_ow.dot(W.R)) < W.w / 2 && Math.abs(_ow.dot(W.U)) < W.h / 2;
}

function tryCreateWindow(head, fwd) {
  let best = null;
  walls.forEach((w) => {
    if (w.label !== 'window') return;
    const r = windowFromPlane(w);
    if (r && (!best || r.w * r.h > best.w * best.h)) best = r;
  });
  if (!best) {
    let bestScore = -Infinity;
    walls.forEach((w) => {
      if (!['wall', 'virtual'].includes(w.label)) return;
      const f = fitWindowOnWall(w, head);
      if (!f) return;
      const sc = -f.N.dot(fwd) - 0.15 * f.offset;
      if (sc > bestScore) { bestScore = sc; best = f; }
    });
  }
  if (best) createGameWindow(best);
  return !!best;
}

function updateWindowAnim() {
  if (!gameWindow) return;
  updateWindowBasis();
  const { sashes, lampMat } = gameWindow.frame.userData;
  for (const s of sashes) {
    const side = s.userData.side;
    s.rotation.y = side * (1.75 + 0.05 * Math.sin(elapsed * 0.7 + side * 1.3) + 0.02 * Math.sin(elapsed * 2.3 + side));
  }
  const incoming = invaders.some((i) => i.alive && i.phase !== 'hunt' && i.phase !== 'dive');
  lampMat.color.set(incoming && Math.sin(elapsed * 14) > 0 ? 0xff2020 : 0x441010);
}

// ================================================================ BETÖRŐ DRÓNOK
function partGeo(geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  geo.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz)));
  return geo;
}
const DRONE_GEO = (() => {
  const body = [partGeo(new THREE.SphereGeometry(0.07, 20, 14), 0, 0, 0, 0, 0, 0, 1, 0.55, 1.2)];
  const armor = [partGeo(new THREE.SphereGeometry(0.05, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0.02, -0.01, 0, 0, 0, 1, 0.7, 1.3)];
  const glow = [partGeo(new THREE.SphereGeometry(0.02, 12, 8), 0, 0, 0.08), partGeo(new THREE.TorusGeometry(0.075, 0.004, 6, 40), 0, 0, 0, Math.PI / 2)];
  const rotor = [];
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2, ax = Math.cos(a) * 0.13, az = Math.sin(a) * 0.13;
    body.push(partGeo(new THREE.BoxGeometry(0.14, 0.012, 0.016), ax / 2, 0, az / 2, 0, -a, 0));
    armor.push(partGeo(new THREE.CylinderGeometry(0.02, 0.018, 0.035, 12), ax, 0.005, az));
    rotor.push(partGeo(new THREE.CircleGeometry(0.06, 24), ax, 0.027, az, -Math.PI / 2));
    glow.push(partGeo(new THREE.SphereGeometry(0.007, 6, 4), ax, -0.016, az));
  }
  body.push(partGeo(new THREE.CylinderGeometry(0.008, 0.008, 0.07, 8), 0, -0.035, 0.04, Math.PI / 2));
  return { body: mergeGeometries(body), armor: mergeGeometries(armor), glow: mergeGeometries(glow), rotor: mergeGeometries(rotor) };
})();

// Két anyagkészlet: a szobában lévő rész normálisan látszik, a kint lévő csak a nyílásokon át.
// A váltás az ablak síkjánál történik (clipping), így a drón "átbújik" az ablakon.
function droneMats(out) {
  const f = (m) => { m.clippingPlanes = [out ? clipOut : clipIn]; return out ? outside(m) : m; };
  return {
    body: f(new THREE.MeshStandardMaterial({ color: 0x1b1f26, metalness: 0.85, roughness: 0.3 })),
    armor: f(new THREE.MeshStandardMaterial({ color: 0x7a1818, metalness: 0.6, roughness: 0.35, emissive: 0x200000 })),
    glow: f(new THREE.MeshBasicMaterial({ color: 0xff2a2a })),
    rotor: f(new THREE.MeshBasicMaterial({ color: 0xaab4c0, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide })),
    halo: f(new THREE.SpriteMaterial({ map: TEX.glow, color: 0xff3020, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })),
  };
}
const DMAT_IN = droneMats(false), DMAT_OUT = droneMats(true);
function droneMesh(M, order) {
  const g = new THREE.Group();
  for (const k of ['body', 'armor', 'glow', 'rotor']) g.add(new THREE.Mesh(DRONE_GEO[k], M[k]));
  const halo = new THREE.Sprite(M.halo);
  halo.position.z = 0.085; halo.scale.setScalar(0.14);
  g.add(halo);
  g.traverse((o) => { o.renderOrder = order; });
  return { g, halo };
}

const invaders = [];
const bolts = [];
const game = { shield: 5, maxShield: 5, wave: 0, toSpawn: 0, spawnT: 0, pause: 4, over: false, kills: 0, bonus: 0 };
const _w = new THREE.Vector3(), _v = new THREE.Vector3(), _d2 = new THREE.Vector3();
const roomRay = new THREE.Raycaster();

function roomDistance(origin, dir) {
  roomRay.set(origin, dir); roomRay.near = 0; roomRay.far = 50;
  const t = [];
  walls.forEach((w) => { if (w.poly) t.push(w.surface); });
  const h = t.length ? roomRay.intersectObjects(t, false) : [];
  return h.length ? h[0].distance : Infinity;
}

class Invader {
  constructor(k) {
    const W = gameWindow;
    this.k = k;
    this.root = new THREE.Group();
    const a = droneMesh(DMAT_IN, 1), b = droneMesh(DMAT_OUT, -70);
    this.halos = [a.halo, b.halo];
    this.root.add(a.g, b.g);
    scene.add(this.root);
    this.pos = W.C.clone().addScaledVector(W.N, -rand(18, 30)).addScaledVector(W.R, rand(-9, 9)).addScaledVector(W.U, rand(-2, 6));
    this.vel = new THREE.Vector3();
    this.phase = 'approach';
    this.jx = rand(-1, 1) * Math.max(0, W.w / 2 - 0.22);
    this.jy = rand(-1, 1) * Math.max(0, W.h / 2 - 0.22);
    this.target = new THREE.Vector3();
    this.retarget = 0; this.shotT = rand(2, 3.5); this.warn = 0;
    this.huntT = rand(8, 14) / k; this.t = rand(0, 10); this.alive = true;
    this.root.position.copy(this.pos);
    this.hum = sfx.droneHum(this.pos);
  }
  inside() { return gameWindow ? _v.copy(this.pos).sub(gameWindow.C).dot(gameWindow.N) > 0 : true; }
  pickTarget(head) {
    this.retarget = rand(1.5, 3);
    for (let i = 0; i < 10; i++) {
      const a = rand(0, Math.PI * 2), dist = rand(1.2, 2.3);
      const p = head.clone().add(_d2.set(Math.cos(a), 0, Math.sin(a)).multiplyScalar(dist));
      p.y = rand(1.0, 2.1);
      const dir = p.clone().sub(head); const L = dir.length(); dir.normalize();
      const hit = roomDistance(head, dir);
      if (hit > L + 0.4) { this.target.copy(p); return; }
      if (hit - 0.45 > 1.0) { this.target.copy(head).addScaledVector(dir, hit - 0.45); return; }
    }
    this.target.copy(this.pos);
  }
  update(dt, head) {
    const W = gameWindow;
    this.t += dt;
    let maxV = 1.5 * this.k;
    if (this.phase === 'approach') {
      _w.copy(W.C).addScaledVector(W.N, -1.3).addScaledVector(W.R, this.jx).addScaledVector(W.U, this.jy);
      maxV = 4.5 * this.k;
      if (this.pos.distanceTo(_w) < 0.35) this.phase = 'enter';
    } else if (this.phase === 'enter') {
      _w.copy(W.C).addScaledVector(W.N, 1.2).addScaledVector(W.R, this.jx).addScaledVector(W.U, this.jy);
      maxV = 1.7;
      if (_v.copy(this.pos).sub(W.C).dot(W.N) > 0.8) { this.phase = 'hunt'; this.pickTarget(head); }
    } else if (this.phase === 'hunt') {
      _w.copy(this.target);
      this.retarget -= dt;
      if (this.retarget <= 0 || this.pos.distanceTo(_w) < 0.15) this.pickTarget(head);
      this.shotT -= dt;
      this.warn = this.shotT < 0.5 ? 1 - this.shotT / 0.5 : 0;
      if (this.shotT <= 0) {
        fireBolt(this.pos.clone().add(_d2.copy(head).sub(this.pos).setLength(0.12)), head);
        this.shotT = rand(2.6, 4.6) / this.k; this.warn = 0;
      }
      this.huntT -= dt;
      if (this.huntT <= 0) { this.phase = 'dive'; this.warn = 1; }
    } else { // dive: rávetődik a játékosra
      _w.copy(head);
      maxV = 2.3 * this.k;
      this.warn = 0.6 + 0.4 * Math.sin(this.t * 25);
      if (this.pos.distanceTo(head) < 0.35) { this.explode(); hitPlayer(1); return; }
    }
    const desired = _d2.copy(_w).sub(this.pos);
    const d = desired.length();
    if (d > 1e-4) desired.setLength(Math.min(maxV, d * 1.8));
    this.vel.lerp(desired, 1 - Math.exp(-dt * 3.5));
    this.pos.addScaledVector(this.vel, dt);
    if (this.phase === 'hunt' || this.phase === 'dive') this.pos.y = THREE.MathUtils.clamp(this.pos.y, 0.35, 2.5);

    this.root.position.copy(this.pos);
    this.root.position.y += Math.sin(this.t * 2.7) * 0.025;
    const speed = this.vel.length();
    if (this.phase === 'hunt' || this.phase === 'dive' || speed < 0.05) this.root.lookAt(head);
    else this.root.lookAt(_w.copy(this.pos).add(this.vel));
    this.root.rotateX(Math.min(0.45, speed * 0.12));
    const hs = 0.14 + this.warn * 0.3 + Math.sin(this.t * 20) * 0.01;
    this.halos.forEach((h) => h.scale.setScalar(hs));
    sfx.updateHum(this.hum, this.pos, speed);
  }
  explode() {
    if (!this.alive) return;
    this.alive = false;
    sfx.stopHum(this.hum);
    scene.remove(this.root);
    explosionFX(this.pos.clone(), !this.inside(), 1);
  }
  remove() { if (this.alive) { this.alive = false; sfx.stopHum(this.hum); scene.remove(this.root); } }
}

// Ellenséges lövedékek
const BOLT_MAT = new THREE.SpriteMaterial({ map: TEX.glow, color: 0xff3a2a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
const BOLT_TRAIL = new THREE.MeshBasicMaterial({ color: 0xff4030, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending });
function fireBolt(from, head) {
  const s = new THREE.Sprite(BOLT_MAT); s.scale.setScalar(0.11);
  const tr = new THREE.Mesh(beamGeo, BOLT_TRAIL); tr.scale.set(0.012, 0.012, 0.26);
  scene.add(s, tr);
  const v = head.clone().sub(from).normalize().multiplyScalar(2.8);
  bolts.push({ s, tr, pos: from.clone(), v, life: 4 });
  sfx.enemyShot(from);
}
function removeBolt(b) { scene.remove(b.s, b.tr); const i = bolts.indexOf(b); if (i >= 0) bolts.splice(i, 1); }
function popBolt(b, p) {
  sparksIn.burst(p || b.pos, null, 50, 2.5, [[1, 0.4, 0.3], [1, 0.8, 0.6], [1, 1, 1]]);
  sfx.pop(b.pos);
  removeBolt(b);
  game.bonus += 10;
}
function updateBolts(dt, head) {
  for (let i = bolts.length - 1; i >= 0; i--) {
    const b = bolts[i];
    b.life -= dt;
    b.pos.addScaledVector(b.v, dt);
    b.s.position.copy(b.pos);
    b.tr.position.copy(b.pos).addScaledVector(b.v, -0.05);
    b.tr.lookAt(_v.copy(b.pos).add(b.v));
    if (b.pos.distanceTo(head) < 0.22) { removeBolt(b); hitPlayer(1); continue; }
    if (b.life <= 0 || b.pos.y < 0) removeBolt(b);
  }
}

// Sérülés-jelzés: piros vignetta a fej körül
const dmgMat = new THREE.ShaderMaterial({
  uniforms: { uA: { value: 0 } },
  vertexShader: `varying vec3 vD; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vD = normalize(mv.xyz); gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `uniform float uA; varying vec3 vD;
    void main(){ float e = smoothstep(0.08, 0.5, 1.0 + vD.z); gl_FragColor = vec4(0.9, 0.05, 0.02, uA * (0.15 + 0.85 * e)); }`,
  transparent: true, depthTest: false, depthWrite: false, side: THREE.BackSide,
});
const dmgSphere = new THREE.Mesh(new THREE.SphereGeometry(0.25, 24, 16), dmgMat);
dmgSphere.renderOrder = 999; dmgSphere.frustumCulled = false; dmgSphere.visible = false;
camera.add(dmgSphere);

function hitPlayer(n) {
  if (game.over) return;
  game.shield = Math.max(0, game.shield - n);
  dmgMat.uniforms.uA.value = 0.75;
  sfx.hurt();
  allGuns.forEach((g) => { if (g.active) pulse(g, 1, 250); });
  if (game.shield <= 0) gameOver();
  else toast(`Találat! Pajzs: ${game.shield}/${game.maxShield}`, 2);
}

function gameOver() {
  game.over = true;
  invaders.forEach((i) => i.explode());
  [...bolts].forEach(removeBolt);
  toast(mode === 'desktop' ? 'A PAJZS ELFOGYOTT! R: új játék' : 'A PAJZS ELFOGYOTT! B/Y: új játék', 600);
}

function clearInvaders() {
  invaders.forEach((i) => i.remove());
  invaders.length = 0;
  [...bolts].forEach(removeBolt);
}

function resetGame(pause = 3) {
  clearInvaders();
  Object.assign(game, { shield: game.maxShield, wave: 0, toSpawn: 0, spawnT: 0, pause, over: false, kills: 0, bonus: 0 });
}

function killInvader(inv) {
  if (!inv.alive) return;
  inv.explode();
  game.kills++;
  game.bonus += 100;
}

function startWave(n) {
  game.wave = n;
  game.toSpawn = 3 + 2 * n;
  game.spawnT = 0.5;
  sfx.alarm();
  toast(`${n}. hullám – ${game.toSpawn} drón érkezik!`, 3);
}

function updateGame(dt, head) {
  for (let i = invaders.length - 1; i >= 0; i--) {
    if (invaders[i].alive) invaders[i].update(dt, head);
    if (!invaders[i].alive) invaders.splice(i, 1);
  }
  updateBolts(dt, head);
  if (!gameWindow || game.over) return;
  if (game.pause > 0) {
    game.pause -= dt;
    if (game.pause <= 0) startWave(game.wave + 1);
    return;
  }
  const k = 1 + (game.wave - 1) * 0.1;
  if (game.toSpawn > 0 && invaders.length < 3 + game.wave) {
    game.spawnT -= dt;
    if (game.spawnT <= 0) {
      invaders.push(new Invader(k));
      game.toSpawn--;
      game.spawnT = Math.max(0.7, 2.6 - 0.2 * game.wave) * rand(0.7, 1.3);
    }
  }
  if (game.toSpawn === 0 && invaders.length === 0) {
    const bonus = 250 * game.wave;
    game.bonus += bonus;
    game.shield = Math.min(game.maxShield, game.shield + 1);
    toast(`${game.wave}. hullám teljesítve! +${bonus} pont, +1 pajzs`, 4);
    game.pause = 5;
  }
}

// ================================================================ Pontszám, HUD
const state = { toast: '', toastUntil: 0 };
function toast(t, s = 3) { state.toast = t; state.toastUntil = elapsed + s; }
function stats() {
  let d = 0, t = 0;
  walls.forEach((w) => { d += w.destroyed; t += w.total; });
  const area = d * CELL * CELL, total = t * CELL * CELL;
  return { area, total, pct: total > 0 ? (area / total) * 100 : 0, score: Math.round(area * 100) + game.bonus };
}

const hudCanvas = document.createElement('canvas');
hudCanvas.width = 512; hudCanvas.height = 320;
const hudCtx = hudCanvas.getContext('2d');
const hudTex = new THREE.CanvasTexture(hudCanvas);
hudTex.colorSpace = THREE.SRGBColorSpace;
const hudMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.106), new THREE.MeshBasicMaterial({ map: hudTex, transparent: true, depthWrite: false }));
hudMesh.renderOrder = 20;
hudMesh.position.set(0, 0.07, 0.06);
hudMesh.rotation.x = -0.7;
hudMesh.visible = false;
let hudParent = null, hudTimer = 0;

function drawHud() {
  const s = stats();
  const t = elapsed < state.toastUntil ? state.toast : '';
  const g = hudCtx;
  g.clearRect(0, 0, 512, 320);
  g.fillStyle = 'rgba(5,15,25,0.85)';
  g.strokeStyle = '#35e0ff'; g.lineWidth = 4;
  g.beginPath(); g.roundRect(4, 4, 504, 312, 22); g.fill(); g.stroke();
  g.fillStyle = '#5fe3ff'; g.font = 'bold 34px system-ui, sans-serif';
  g.fillText('DRÓNROHAM', 24, 48);
  g.fillStyle = '#e8f1ff'; g.font = '26px system-ui, sans-serif';
  g.fillText('Pajzs', 24, 92);
  for (let i = 0; i < game.maxShield; i++) {
    g.fillStyle = i < game.shield ? (game.shield <= 2 ? '#ff4a3a' : '#35e0ff') : 'rgba(255,255,255,0.15)';
    g.fillRect(110 + i * 52, 70, 44, 26);
  }
  g.fillStyle = '#e8f1ff';
  const lines = [
    gameWindow ? `Hullám: ${game.wave}     Kilőtt drón: ${game.kills}` : 'Ablak helyének keresése…',
    `Pontszám: ${s.score}`,
    `Lerombolt fal: ${s.area.toFixed(2)} m²`,
  ];
  lines.forEach((l, i) => g.fillText(l, 24, 136 + i * 38));
  if (t) { g.fillStyle = '#ffd27a'; g.font = 'bold 22px system-ui, sans-serif'; g.fillText(t, 24, 290); }
  hudTex.needsUpdate = true;
  if (mode === 'desktop') {
    deskHud.textContent = ['LÉZERBONTÓ MR – DRÓNROHAM (asztali előnézet)',
      `Pajzs: ${'■'.repeat(game.shield)}${'□'.repeat(game.maxShield - game.shield)}`, ...lines, t].join('\n');
  }
}

// ================================================================ Lövés, találat
const raycaster = new THREE.Raycaster();
const _ray = new THREE.Ray(), _sph = new THREE.Sphere(), _tmp = new THREE.Vector3();

function traceShot(origin, dir) {
  raycaster.set(origin, dir); raycaster.near = 0; raycaster.far = 200;
  const targets = [];
  walls.forEach((w) => { if (w.poly) targets.push(w.surface); });
  const hits = targets.length ? raycaster.intersectObjects(targets, false) : [];
  let res = { type: 'none', dist: Infinity };
  let exit = null, exitDist = Infinity;
  if (hits.length) {
    const d0 = hits[0].distance;
    let solid = null;
    for (const h of hits) {
      if (h.distance > d0 + 0.15) break; // csak az egymáshoz közeli (pl. ablak + fal) síkokat vizsgáljuk együtt
      const w = h.object.userData.wall;
      const local = w.toLocal(h.point);
      if (isOpenAt(h.point) || w.isHole(local.x, local.y)) continue;
      solid = { type: 'wall', wall: w, point: h.point.clone(), local, dist: h.distance };
      break;
    }
    if (solid) res = solid;
    else { exit = hits[0].point.clone(); exitDist = d0; res = { type: 'through', dist: Infinity }; }
  }
  _ray.set(origin, dir);
  const test = (center, r, type, obj) => {
    _sph.set(center, r);
    if (_ray.intersectSphere(_sph, _tmp)) {
      const d = _tmp.distanceTo(origin);
      if (d < res.dist) res = { type, obj, point: _tmp.clone(), dist: d };
    }
  };
  for (const inv of invaders) if (inv.alive) test(inv.pos, 0.22, 'drone', inv);
  for (const b of bolts) test(b.pos, 0.13, 'bolt', b);
  res.exit = exit && exitDist < res.dist ? exit : null;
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

// ================================================================ Fegyverek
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

  const end = Number.isFinite(res.dist) ? res.point : origin.clone().addScaledVector(dir, res.exit ? 60 : 8);
  if (res.exit) {
    spawnBeam(muzzle, res.exit, col, width);
    spawnBeam(res.exit, end, col, width * 3, true);
  } else spawnBeam(muzzle, end, col, width);

  if (res.type === 'wall') hitWall(res, power);
  else if (res.type === 'drone') killInvader(res.obj);
  else if (res.type === 'bolt') popBolt(res.obj, res.point);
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
[0, 1].forEach((i) => {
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
});

// Asztali fegyver (a kamerán)
const deskGun = makeGun(0x35e0ff);
deskGun.desktop = true;
deskGun.root.position.set(0.17, -0.15, -0.32);
deskGun.root.visible = false;
camera.add(deskGun.root);

function updateGuns(dt) {
  for (const gun of allGuns) {
    if (!gun.active) { gun.sight.visible = false; gun.reticle.visible = false; continue; }
    gunRay(gun, _o, _d);
    const res = traceShot(_o, _d);
    gun.muzzle.getWorldPosition(_m);
    const end = Number.isFinite(res.dist) ? res.point : (res.exit || _o.clone().addScaledVector(_d, 4));
    if (!gun.desktop) {
      const arr = gun.sight.geometry.attributes.position;
      arr.setXYZ(0, _m.x, _m.y, _m.z); arr.setXYZ(1, end.x, end.y, end.z); arr.needsUpdate = true;
      gun.sight.material.opacity = res.type === 'drone' ? 0.9 : 0.35;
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

// ================================================================ Quest szobaadatok (plane detection)
const planeMap = new Map();
const manualWalls = [];
const RX_NEG = new THREE.Matrix4().makeRotationX(-Math.PI / 2);
const RX_POS = new THREE.Matrix4().makeRotationX(Math.PI / 2);
const _pm = new THREE.Matrix4(), _pp = new THREE.Vector3(), _pn = new THREE.Vector3(), _cam = new THREE.Vector3();
const EXCLUDED = ['table', 'couch', 'bed', 'screen', 'storage', 'lamp', 'plant', 'floor', 'ceiling', 'other'];
let arStart = 0, noWallHint = false, windowTry = 0;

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
      const flip = _pn.dot(_cam.clone().sub(_pp)) < 0; // a fal belső oldala nézzen a játékos felé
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
  if (added && !gameWindow) toast(`${added} rombolható felület felismerve`, 3);
}

function placeManualWall() {
  if (mode !== 'ar') return;
  const xrCam = renderer.xr.getCamera();
  const p = xrCam.getWorldPosition(new THREE.Vector3());
  const f = xrCam.getWorldDirection(new THREE.Vector3()); f.y = 0;
  if (f.lengthSq() < 1e-4) f.set(0, 0, -1);
  f.normalize();
  const o = new THREE.Object3D();
  o.position.set(p.x + f.x * 2.2, 0, p.z + f.z * 2.2);
  o.lookAt(p.x, 0, p.z);
  o.updateMatrix();
  const w = new Wall({ label: 'virtual', visibleMat: MAT.panel });
  w.setMatrix(o.matrix);
  w.setPolygon(rectPoly(-1.6, 1.6, 0, 2.5));
  manualWalls.push(w);
  if (!gameWindow) {
    scene.updateMatrixWorld();
    const fit = fitWindowOnWall(w, p);
    if (fit) createGameWindow(fit);
  } else toast('Virtuális fal elhelyezve', 2);
}

function clearDebris() {
  debris.forEach((d) => scene.remove(d.m));
  debris.length = 0;
}
function resetAll() {
  walls.forEach((w) => w.reset());
  clearDebris();
  resetGame(3);
  toast('Új játék! Falak helyreállítva.', 2.5);
}

// ================================================================ Asztali előnézet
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
  scene.updateMatrixWorld();
  const fit = fitWindowOnWall(deskWalls[0], new THREE.Vector3(0, 1.6, 0));
  if (fit) createGameWindow(fit);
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
  camera.position.set(0, 1.6, 1.2); yaw = 0; pitch = 0;
  buildDesktopRoom();
  deskRoom.visible = true;
  deskGun.active = true; deskGun.root.visible = true;
  renderer.setClearColor(0x0b0f14, 1);
  overlay.style.display = 'none';
  crosshair.style.display = 'block'; deskHud.style.display = 'block';
  toast('Kattints a képre az irányításhoz!', 4);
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
  if (keys.KeyW) v.add(f);
  if (keys.KeyS) v.sub(f);
  if (keys.KeyD) v.add(r);
  if (keys.KeyA) v.sub(r);
  if (v.lengthSq()) camera.position.addScaledVector(v.normalize(), dt * 2);
  camera.position.x = THREE.MathUtils.clamp(camera.position.x, -2.2, 2.2);
  camera.position.z = THREE.MathUtils.clamp(camera.position.z, -2.2, 2.2);
}

// ================================================================ Mixed reality munkamenet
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
    arStart = elapsed; noWallHint = false; windowTry = 0;
    resetGame(4);
    allGuns.forEach((g) => { if (!g.desktop && g.inputSource) { g.active = true; g.root.visible = true; } });
    toast('Szobaadatok betöltése…', 3);
    session.addEventListener('end', () => {
      for (const [, e] of planeMap) if (e) e.wall.dispose();
      planeMap.clear();
      manualWalls.forEach((w) => w.dispose());
      manualWalls.length = 0;
      removeGameWindow();
      clearInvaders();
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
  statusEl.textContent = 'Nincs WebXR (HTTPS kell, pl. GitHub Pages). Az asztali előnézet elérhető.';
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ================================================================ Fő ciklus
let last = performance.now() / 1000;
const _head = new THREE.Vector3(), _fwd = new THREE.Vector3();

renderer.setAnimationLoop((ts, frame) => {
  const now = performance.now() / 1000;
  const dt = Math.min(0.05, now - last);
  last = now; elapsed += dt;

  if (mode === 'desktop') updateDesktop(dt);
  scene.updateMatrixWorld();

  const viewer = mode === 'ar' ? renderer.xr.getCamera() : camera;
  viewer.getWorldPosition(_head);
  viewer.getWorldDirection(_fwd); _fwd.y = 0;
  if (_fwd.lengthSq() < 1e-4) _fwd.set(0, 0, -1);
  _fwd.normalize();

  if (frame && mode === 'ar') {
    updatePlanes(frame);
    scene.updateMatrixWorld();
    if (!gameWindow && elapsed - arStart > 3) {
      windowTry -= dt;
      if (windowTry <= 0) { windowTry = 1; tryCreateWindow(_head, _fwd); }
    }
    if (!noWallHint && elapsed - arStart > 7 && !gameWindow) {
      noWallHint = true;
      toast('Nincs megfelelő fal: A/X = virtuális fal ablakkal', 8);
    }
  }

  updateWindowAnim();
  MAT.rim.uniforms.uTime.value = elapsed;
  walls.forEach((w) => w.update(dt));
  if (mode !== 'menu') updateGame(dt, _head);
  updateGuns(dt);

  sparksIn.update(dt); sparksOut.update(dt);
  updateDebris(dt); updateFx(dt, viewer); updateBeams(dt);
  flashT = Math.max(0, flashT - dt);
  flashLight.intensity = flashPeak * (flashT / flashDur);
  const da = dmgMat.uniforms.uA.value = Math.max(0, dmgMat.uniforms.uA.value - dt * 1.4);
  dmgSphere.visible = da > 0.01;

  if (earth) { earth.rotation.y += dt * 0.004; clouds.rotation.y += dt * 0.0015; }
  sfx.updateListener(viewer);

  hudTimer -= dt;
  if (hudTimer <= 0 && mode !== 'menu') { drawHud(); hudTimer = 0.2; }

  renderer.render(scene, camera);
});

// Fejlesztői segéd a böngészőkonzolhoz
window.__lezer = { fire: (p = 0) => fireGun(deskGun, p), stats, game, look: (y, p) => { yaw = y; pitch = p; } };
