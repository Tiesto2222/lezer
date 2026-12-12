// Saját, eredeti hangok Web Audio API-val – hangfájlok nélkül.
function setPos(node, v) {
  if (node.positionX) {
    node.positionX.value = v.x; node.positionY.value = v.y; node.positionZ.value = v.z;
  } else node.setPosition(v.x, v.y, v.z);
}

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

  _out(pos, gain = 1) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    g.gain.value = gain;
    if (pos) {
      const p = ctx.createPanner();
      p.panningModel = 'HRTF'; p.distanceModel = 'inverse';
      p.refDistance = 1.2; p.maxDistance = 300; p.rolloffFactor = 0.9;
      setPos(p, pos);
      g.connect(p); p.connect(this.master);
    } else g.connect(this.master);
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
    param.exponentialRampToValueAtTime(peak, t + a);
    param.exponentialRampToValueAtTime(0.0001, t + a + d);
  }

  _filter(type, freq, q = 1) {
    const f = this.ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    return f;
  }

  // Lézerlövés: kattanás + lefelé söprő fűrész/négyszög + vibrált szinusz "csillogás"
  laser(pos, charged = false, pitch = 1) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime;
    const out = this._out(pos, charged ? 1.0 : 0.55);
    const v = 0.92 + Math.random() * 0.16;

    // 1) éles kattanás (szűrt zaj, ~20 ms)
    const n = this._noise(t, 0.04);
    const hp = this._filter('highpass', 2800);
    const ng = ctx.createGain(); this._env(ng.gain, t, 0.001, 0.6, 0.02);
    n.connect(hp).connect(ng).connect(out);

    // 2) a "pew" test
    const f0 = (charged ? 1300 : 2600) * pitch * v, f1 = (charged ? 55 : 170) * pitch * v;
    const dur = charged ? 0.65 : 0.2;
    const o1 = this._osc('sawtooth', t, dur), o2 = this._osc('square', t, dur);
    o1.frequency.setValueAtTime(f0, t); o1.frequency.exponentialRampToValueAtTime(f1, t + dur);
    o2.frequency.setValueAtTime(f0 * 0.503, t); o2.frequency.exponentialRampToValueAtTime(f1 * 0.5, t + dur);
    const lp = this._filter('lowpass', 7000, 9);
    lp.frequency.setValueAtTime(7500, t); lp.frequency.exponentialRampToValueAtTime(500, t + dur);
    const g = ctx.createGain(); this._env(g.gain, t, 0.004, 0.32, dur);
    o1.connect(lp); o2.connect(lp); lp.connect(g).connect(out);

    // 3) fémes csillogás gyors vibratóval
    const s = this._osc('sine', t, dur);
    s.frequency.setValueAtTime(f0 * 1.5, t); s.frequency.exponentialRampToValueAtTime(f0 * 0.35, t + dur * 0.8);
    const lfo = this._osc('sine', t, dur); lfo.frequency.value = charged ? 32 : 58;
    const lg = ctx.createGain(); lg.gain.value = f0 * 0.09;
    lfo.connect(lg).connect(s.frequency);
    const sg = ctx.createGain(); this._env(sg.gain, t, 0.003, 0.14, dur * 0.8);
    s.connect(sg).connect(out);

    // 4) töltött lövésnél mély ütés
    if (charged) {
      const sub = this._osc('sine', t, 0.6);
      sub.frequency.setValueAtTime(95, t); sub.frequency.exponentialRampToValueAtTime(28, t + 0.55);
      const subg = ctx.createGain(); this._env(subg.gain, t, 0.006, 0.8, 0.55);
      sub.connect(subg).connect(out);
    }
  }

  // Becsapódás a falba: reccsenés + puffanás + sercegés + omló törmelék-szemcsék
  impact(pos, big = false, power = 0) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime + 0.01;
    const out = this._out(pos, big ? 1.1 : 0.7);

    const n = this._noise(t, big ? 0.8 : 0.3);
    const bp = this._filter('bandpass', big ? 900 : 1800, 0.8);
    const ng = ctx.createGain(); this._env(ng.gain, t, 0.002, big ? 0.9 : 0.7, big ? 0.6 : 0.18);
    n.connect(bp).connect(ng).connect(out);

    const th = this._osc('sine', t, big ? 0.8 : 0.3);
    th.frequency.setValueAtTime(big ? 120 : 160, t); th.frequency.exponentialRampToValueAtTime(big ? 30 : 50, t + (big ? 0.7 : 0.25));
    const tg = ctx.createGain(); this._env(tg.gain, t, 0.003, big ? 1.0 : 0.55, big ? 0.7 : 0.25);
    th.connect(tg).connect(out);

    const sz = this._noise(t, 1.0);
    const shp = this._filter('highpass', 5200);
    const szg = ctx.createGain(); this._env(szg.gain, t + 0.02, 0.05, 0.06, 0.8);
    sz.connect(shp).connect(szg).connect(out);

    const grains = big ? 18 + Math.round(power * 14) : 7;
    for (let i = 0; i < grains; i++) {
      const gt = t + 0.06 + Math.random() * (big ? 1.4 : 0.55);
      const gd = 0.015 + Math.random() * 0.05;
      const gn = this._noise(gt, gd);
      const glp = this._filter('lowpass', 1200 + Math.random() * 3500, 1.5);
      const gg = ctx.createGain(); this._env(gg.gain, gt, 0.002, 0.04 + Math.random() * 0.2 * (1 - (gt - t) / 1.6), gd);
      gn.connect(glp).connect(gg).connect(out);
    }
  }

  // Nagy robbanás (drón)
  boom(pos, gain = 0.8) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime + 0.01;
    const out = this._out(pos, gain);
    const n = this._noise(t, 1.8);
    const lp = this._filter('lowpass', 500, 0.7);
    lp.frequency.setValueAtTime(900, t); lp.frequency.exponentialRampToValueAtTime(70, t + 1.6);
    const ng = ctx.createGain(); this._env(ng.gain, t, 0.01, 1.0, 1.6);
    n.connect(lp).connect(ng).connect(out);
    const o = this._osc('sine', t, 1.4);
    o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(22, t + 1.3);
    const og = ctx.createGain(); this._env(og.gain, t, 0.01, 0.9, 1.3);
    o.connect(og).connect(out);
  }

  // Töltés zümmögése – emelkedő hangmagasság
  startCharge() {
    const ctx = this.ctx; if (!ctx) return null;
    const t = ctx.currentTime;
    const out = this._out(null, 1);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.11, t + 0.15);
    const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 70;
    const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = 140;
    const lp = this._filter('lowpass', 400, 6);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 7;
    const lg = ctx.createGain(); lg.gain.value = 0.045;
    lfo.connect(lg).connect(g.gain);
    o1.connect(lp); o2.connect(lp); lp.connect(g).connect(out);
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
    [h.o1, h.o2, h.lfo].forEach(o => o.stop(t + 0.25));
  }
}
