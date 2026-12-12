// Saját, eredeti hangok Web Audio API-val – hangfájlok nélkül.
function setPos(node, v) {
  if (node.positionX) {
    node.positionX.value = v.x; node.positionY.value = v.y; node.positionZ.value = v.z;
  } else node.setPosition(v.x, v.y, v.z);
}
const rnd = (a, b) => a + Math.random() * (b - a);

export class SFX {
  constructor() { this.ctx = null; }

  init() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 6;
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    this.master.connect(comp); comp.connect(ctx.destination);
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
  }

  updateListener(obj) {
    if (!this.ctx) return;
    const e = obj.matrixWorld.elements;
    const l = this.ctx.listener;
    const p = { x: e[12], y: e[13], z: e[14] };
    const f = { x: -e[8], y: -e[9], z: -e[10] };
    const u = { x: e[4], y: e[5], z: e[6] };
    if (l.positionX) {
      l.positionX.value = p.x; l.positionY.value = p.y; l.positionZ.value = p.z;
      l.forwardX.value = f.x; l.forwardY.value = f.y; l.forwardZ.value = f.z;
      l.upX.value = u.x; l.upY.value = u.y; l.upZ.value = u.z;
    } else {
      l.setPosition(p.x, p.y, p.z);
      l.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z);
    }
  }

  _panner(pos) {
    const p = this.ctx.createPanner();
    p.panningModel = 'HRTF'; p.distanceModel = 'inverse';
    p.refDistance = 1.2; p.maxDistance = 300; p.rolloffFactor = 0.9;
    setPos(p, pos);
    p.connect(this.master);
    return p;
  }

  _out(pos, gain = 1) {
    const g = this.ctx.createGain();
    g.gain.value = gain;
    g.connect(pos ? this._panner(pos) : this.master);
    return g;
  }

  _noise(t, dur) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noiseBuf; s.loop = true;
    s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.05);
    return s;
  }

  _osc(type, t, dur) {
    const o = this.ctx.createOscillator();
    o.type = type; o.start(t); o.stop(t + dur + 0.05);
    return o;
  }

  _env(param, t, a, peak, d) {
    param.setValueAtTime(0.0001, t);
    param.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    param.exponentialRampToValueAtTime(0.0001, t + a + d);
  }

  _filter(type, freq, q = 1) {
    const f = this.ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    return f;
  }

  // Játékos lézere: kattanás + lefelé söprő fűrész/négyszög + vibrált szinusz-csillogás
  laser(pos, charged = false, pitch = 1) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime;
    const out = this._out(pos, charged ? 1.0 : 0.55);
    const v = rnd(0.92, 1.08);
    const n = this._noise(t, 0.04);
    const ng = ctx.createGain(); this._env(ng.gain, t, 0.001, 0.6, 0.02);
    n.connect(this._filter('highpass', 2800)).connect(ng).connect(out);

    const f0 = (charged ? 1300 : 2600) * pitch * v, f1 = (charged ? 55 : 170) * pitch * v;
    const dur = charged ? 0.65 : 0.2;
    const o1 = this._osc('sawtooth', t, dur), o2 = this._osc('square', t, dur);
    o1.frequency.setValueAtTime(f0, t); o1.frequency.exponentialRampToValueAtTime(f1, t + dur);
    o2.frequency.setValueAtTime(f0 * 0.503, t); o2.frequency.exponentialRampToValueAtTime(f1 * 0.5, t + dur);
    const lp = this._filter('lowpass', 7000, 9);
    lp.frequency.setValueAtTime(7500, t); lp.frequency.exponentialRampToValueAtTime(500, t + dur);
    const g = ctx.createGain(); this._env(g.gain, t, 0.004, 0.32, dur);
    o1.connect(lp); o2.connect(lp); lp.connect(g).connect(out);

    const s = this._osc('sine', t, dur);
    s.frequency.setValueAtTime(f0 * 1.5, t); s.frequency.exponentialRampToValueAtTime(f0 * 0.35, t + dur * 0.8);
    const lfo = this._osc('sine', t, dur); lfo.frequency.value = charged ? 32 : 58;
    const lg = ctx.createGain(); lg.gain.value = f0 * 0.09;
    lfo.connect(lg).connect(s.frequency);
    const sg = ctx.createGain(); this._env(sg.gain, t, 0.003, 0.14, dur * 0.8);
    s.connect(sg).connect(out);

    if (charged) {
      const sub = this._osc('sine', t, 0.6);
      sub.frequency.setValueAtTime(95, t); sub.frequency.exponentialRampToValueAtTime(28, t + 0.55);
      const subg = ctx.createGain(); this._env(subg.gain, t, 0.006, 0.8, 0.55);
      sub.connect(subg).connect(out);
    }
  }

  // Becsapódás a falba
  impact(pos, big = false, power = 0) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime + 0.01;
    const out = this._out(pos, big ? 1.1 : 0.7);
    const n = this._noise(t, big ? 0.8 : 0.3);
    const ng = ctx.createGain(); this._env(ng.gain, t, 0.002, big ? 0.9 : 0.7, big ? 0.6 : 0.18);
    n.connect(this._filter('bandpass', big ? 900 : 1800, 0.8)).connect(ng).connect(out);
    const th = this._osc('sine', t, big ? 0.8 : 0.3);
    th.frequency.setValueAtTime(big ? 120 : 160, t); th.frequency.exponentialRampToValueAtTime(big ? 30 : 50, t + (big ? 0.7 : 0.25));
    const tg = ctx.createGain(); this._env(tg.gain, t, 0.003, big ? 1.0 : 0.55, big ? 0.7 : 0.25);
    th.connect(tg).connect(out);
    const grains = big ? 18 + Math.round(power * 14) : 7;
    for (let i = 0; i < grains; i++) {
      const gt = t + 0.06 + Math.random() * (big ? 1.4 : 0.55), gd = rnd(0.015, 0.065);
      const gn = this._noise(gt, gd);
      const gg = ctx.createGain(); this._env(gg.gain, gt, 0.002, rnd(0.04, 0.2) * (1 - (gt - t) / 1.6), gd);
      gn.connect(this._filter('lowpass', rnd(1200, 4700), 1.5)).connect(gg).connect(out);
    }
  }

  // Drón-robbanás: reccsenés + dübörgés + mély ütés + fémes csengés + pattogó törmelék + morajló lecsengés
  explosion(pos, scale = 1) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime + 0.005;
    const out = this._out(pos, 1.25);

    const c = this._noise(t, 0.08);
    const cg = ctx.createGain(); this._env(cg.gain, t, 0.001, 1.0, 0.06);
    c.connect(this._filter('highpass', 1500)).connect(cg).connect(out);

    const b = this._noise(t, 1.6);
    const blp = this._filter('lowpass', 2600, 0.8);
    blp.frequency.setValueAtTime(3200, t); blp.frequency.exponentialRampToValueAtTime(110, t + 1.3);
    const bg = ctx.createGain(); this._env(bg.gain, t, 0.006, 1.3 * scale, 1.4);
    b.connect(blp).connect(bg).connect(out);

    const sub = this._osc('sine', t, 1.0);
    sub.frequency.setValueAtTime(90, t); sub.frequency.exponentialRampToValueAtTime(24, t + 0.9);
    const sg = ctx.createGain(); this._env(sg.gain, t, 0.004, 1.1, 0.9);
    sub.connect(sg).connect(out);

    for (const f of [523, 811, 1307, 1977]) {
      const o = this._osc('sine', t, 0.9);
      o.frequency.value = f * rnd(0.9, 1.1);
      const og = ctx.createGain(); this._env(og.gain, t, 0.002, 0.05, rnd(0.4, 0.9));
      o.connect(og).connect(out);
    }

    for (let i = 0; i < 26; i++) {
      const gt = t + 0.05 + Math.random() * 1.3, gd = rnd(0.01, 0.05);
      const gn = this._noise(gt, gd);
      const gg = ctx.createGain(); this._env(gg.gain, gt, 0.001, rnd(0.05, 0.25), gd);
      gn.connect(this._filter('bandpass', rnd(1500, 6500), 2)).connect(gg).connect(out);
    }

    const r = this._noise(t, 3);
    const rg = ctx.createGain(); this._env(rg.gain, t, 0.25, 0.35, 2.5);
    r.connect(this._filter('lowpass', 180, 0.7)).connect(rg).connect(out);
  }

  // Drón zümmögése (térbeli, folyamatos)
  droneHum(pos) {
    const ctx = this.ctx; if (!ctx) return null;
    const t = ctx.currentTime;
    const p = this._panner(pos);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05, t + 0.6);
    g.connect(p);
    const amp = ctx.createGain(); amp.gain.value = 0.6;
    const lfo = ctx.createOscillator(); lfo.frequency.value = rnd(34, 42);
    const lg = ctx.createGain(); lg.gain.value = 0.4;
    lfo.connect(lg).connect(amp.gain);
    const lp = this._filter('lowpass', 1100, 2);
    const base = rnd(160, 200);
    const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = base;
    const o2 = ctx.createOscillator(); o2.type = 'sawtooth'; o2.frequency.value = base * 1.021;
    const o3 = ctx.createOscillator(); o3.type = 'square'; o3.frequency.value = base / 2;
    [o1, o2, o3].forEach((o) => o.connect(lp));
    lp.connect(amp).connect(g);
    [o1, o2, o3, lfo].forEach((o) => o.start(t));
    return { p, g, o: [o1, o2, o3, lfo], base };
  }

  updateHum(h, pos, speed) {
    if (!h || !this.ctx) return;
    setPos(h.p, pos);
    const t = this.ctx.currentTime, f = h.base * (1 + speed * 0.12);
    h.o[0].frequency.setTargetAtTime(f, t, 0.1);
    h.o[1].frequency.setTargetAtTime(f * 1.021, t, 0.1);
    h.o[2].frequency.setTargetAtTime(f / 2, t, 0.1);
  }

  stopHum(h) {
    if (!h || !this.ctx) return;
    const t = this.ctx.currentTime;
    h.g.gain.cancelScheduledValues(t);
    h.g.gain.setTargetAtTime(0.0001, t, 0.02);
    h.o.forEach((o) => o.stop(t + 0.15));
  }

  // Ellenséges lövés: rövid, "zümmögő" zap
  enemyShot(pos) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime;
    const out = this._out(pos, 0.6);
    const o = this._osc('square', t, 0.25);
    o.frequency.setValueAtTime(950, t); o.frequency.exponentialRampToValueAtTime(260, t + 0.22);
    const bp = this._filter('bandpass', 1200, 3);
    const g = ctx.createGain(); this._env(g.gain, t, 0.003, 0.35, 0.22);
    o.connect(bp).connect(g).connect(out);
    const s = this._osc('triangle', t, 0.25);
    s.frequency.setValueAtTime(1900, t); s.frequency.exponentialRampToValueAtTime(500, t + 0.2);
    const sg = ctx.createGain(); this._env(sg.gain, t, 0.002, 0.12, 0.2);
    s.connect(sg).connect(out);
  }

  // Lövedék lelövése
  pop(pos) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime;
    const out = this._out(pos, 0.7);
    const n = this._noise(t, 0.1);
    const ng = ctx.createGain(); this._env(ng.gain, t, 0.001, 0.5, 0.08);
    n.connect(this._filter('bandpass', 3200, 1.5)).connect(ng).connect(out);
    const o = this._osc('sine', t, 0.15);
    o.frequency.setValueAtTime(1400, t); o.frequency.exponentialRampToValueAtTime(180, t + 0.12);
    const og = ctx.createGain(); this._env(og.gain, t, 0.002, 0.3, 0.12);
    o.connect(og).connect(out);
  }

  // Sebződés: tompa ütés + torz zúgás
  hurt() {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime;
    const out = this._out(null, 0.9);
    const o = this._osc('sine', t, 0.4);
    o.frequency.setValueAtTime(220, t); o.frequency.exponentialRampToValueAtTime(60, t + 0.35);
    const og = ctx.createGain(); this._env(og.gain, t, 0.004, 0.9, 0.35);
    o.connect(og).connect(out);
    const z = this._osc('sawtooth', t, 0.35); z.frequency.value = 96;
    const zg = ctx.createGain(); this._env(zg.gain, t, 0.01, 0.25, 0.3);
    z.connect(this._filter('lowpass', 900, 4)).connect(zg).connect(out);
    const n = this._noise(t, 0.2);
    const ng = ctx.createGain(); this._env(ng.gain, t, 0.002, 0.5, 0.15);
    n.connect(this._filter('lowpass', 700)).connect(ng).connect(out);
  }

  // Hullám-riasztás: kéthangú sziréna
  alarm() {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime;
    const out = this._out(null, 0.5);
    for (let i = 0; i < 4; i++) {
      const o = this._osc('square', t + i * 0.18, 0.16);
      o.frequency.value = i % 2 ? 660 : 880;
      const g = ctx.createGain(); this._env(g.gain, t + i * 0.18, 0.01, 0.12, 0.14);
      o.connect(this._filter('lowpass', 2500)).connect(g).connect(out);
    }
  }

  // Töltés zümmögése
  startCharge() {
    const ctx = this.ctx; if (!ctx) return null;
    const t = ctx.currentTime;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.11, t + 0.15);
    g.connect(this.master);
    const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 70;
    const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = 140;
    const lp = this._filter('lowpass', 400, 6);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 7;
    const lg = ctx.createGain(); lg.gain.value = 0.045;
    lfo.connect(lg).connect(g.gain);
    o1.connect(lp); o2.connect(lp); lp.connect(g);
    o1.start(t); o2.start(t); lfo.start(t);
    return { o1, o2, lp, lfo, g };
  }

  updateCharge(h, p) {
    if (!h || !this.ctx) return;
    const t = this.ctx.currentTime;
    h.o1.frequency.setTargetAtTime(70 + p * 520, t, 0.05);
    h.o2.frequency.setTargetAtTime(140 + p * 1150, t, 0.05);
    h.lp.frequency.setTargetAtTime(400 + p * 4200, t, 0.05);
    h.lfo.frequency.setTargetAtTime(7 + p * 26, t, 0.05);
  }

  stopCharge(h) {
    if (!h || !this.ctx) return;
    const t = this.ctx.currentTime;
    h.g.gain.cancelScheduledValues(t);
    h.g.gain.setTargetAtTime(0.0001, t, 0.03);
    [h.o1, h.o2, h.lfo].forEach((o) => o.stop(t + 0.25));
  }
}
