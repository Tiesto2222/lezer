// Procedurálisan generált segédtextúrák (külső fájl nélkül).
import * as THREE from 'three';

function canvasTexture(w, h, draw, { srgb = true, repeat = false } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

const gauss = () => (Math.random() + Math.random() + Math.random() + Math.random() - 2) / 2;

export const dotTexture = () => canvasTexture(64, 64, (g) => {
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.25, 'rgba(255,255,255,0.85)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
});

function blobs(g, n, spread, rMin, rMax, alpha) {
  for (let i = 0; i < n; i++) {
    const x = 64 + gauss() * spread, y = 64 + gauss() * spread, r = rMin + Math.random() * (rMax - rMin);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(255,255,255,${alpha})`);
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  }
}

export const dustTexture = () => canvasTexture(128, 128, (g) => blobs(g, 14, 28, 18, 48, 0.35));

export const smokeTexture = () => canvasTexture(128, 128, (g) => {
  blobs(g, 22, 22, 14, 40, 0.3);
  g.globalCompositeOperation = 'destination-in';
  const gr = g.createRadialGradient(64, 64, 20, 64, 64, 64);
  gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
});

export const fireTexture = () => canvasTexture(128, 128, (g) => {
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 60);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.35, 'rgba(255,255,255,0.7)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  blobs(g, 16, 16, 8, 26, 0.45);
  g.globalCompositeOperation = 'destination-in';
  const m = g.createRadialGradient(64, 64, 10, 64, 64, 64);
  m.addColorStop(0, 'rgba(0,0,0,1)'); m.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = m; g.fillRect(0, 0, 128, 128);
});

export const glowTexture = () => canvasTexture(256, 256, (g) => {
  const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  gr.addColorStop(0, 'rgba(255,255,250,1)');
  gr.addColorStop(0.08, 'rgba(255,245,220,1)');
  gr.addColorStop(0.25, 'rgba(255,200,120,0.35)');
  gr.addColorStop(1, 'rgba(255,150,60,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
});

export const plasterTexture = () => canvasTexture(512, 512, (g, w, h) => {
  g.fillStyle = '#dcd7cd'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 26000; i++) {
    const l = 75 + Math.random() * 16;
    g.fillStyle = `hsla(38, 12%, ${l}%, ${0.15 + Math.random() * 0.25})`;
    g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
}, { repeat: true });

export const woodTexture = () => canvasTexture(512, 512, (g, w, h) => {
  const planks = 6, ph = h / planks;
  for (let p = 0; p < planks; p++) {
    const base = 28 + Math.random() * 8;
    g.fillStyle = `hsl(28, 38%, ${base}%)`; g.fillRect(0, p * ph, w, ph);
    for (let i = 0; i < 40; i++) {
      g.strokeStyle = `hsla(25, 40%, ${base - 8 + Math.random() * 12}%, 0.35)`;
      g.lineWidth = 1 + Math.random() * 2;
      g.beginPath();
      const y = p * ph + Math.random() * ph;
      g.moveTo(0, y);
      for (let x = 0; x <= w; x += 32) g.lineTo(x, y + Math.sin(x * 0.02 + i) * 3);
      g.stroke();
    }
    g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(0, p * ph, w, 2);
    g.fillRect((Math.random() * w) | 0, p * ph, 2, ph);
  }
}, { repeat: true });

export const panelTexture = () => canvasTexture(512, 512, (g, w, h) => {
  g.fillStyle = '#4d5662'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = `rgba(255,255,255,${Math.random() * 0.05})`;
    g.fillRect(Math.random() * w, Math.random() * h, 2, 2);
  }
  g.strokeStyle = '#2a3038'; g.lineWidth = 6;
  g.strokeRect(3, 3, w - 6, h - 6);
  g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
  g.fillStyle = 'rgba(60,220,255,0.85)'; g.fillRect(60, h / 2 + 30, w - 120, 6);
}, { repeat: true });

export const nebulaTexture = () => canvasTexture(2048, 1024, (g, w, h) => {
  g.fillStyle = '#000004'; g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'lighter';
  const hues = [265, 220, 190, 320, 280, 205];
  for (let i = 0; i < 280; i++) {
    const x = Math.random() * w;
    const band = h * 0.5 + Math.sin((x / w) * Math.PI * 4 + 1.3) * h * 0.12;
    const y = band + gauss() * h * 0.1;
    const r = 30 + Math.random() * 200;
    const hue = hues[i % hues.length] + Math.random() * 20 - 10;
    const a = 0.02 + Math.random() * 0.05;
    for (const dx of [-w, 0, w]) {
      const cx = x + dx;
      if (cx + r < 0 || cx - r > w) continue;
      const gr = g.createRadialGradient(cx, y, 0, cx, y, r);
      gr.addColorStop(0, `hsla(${hue}, 80%, 60%, ${a})`);
      gr.addColorStop(1, `hsla(${hue}, 80%, 40%, 0)`);
      g.fillStyle = gr; g.fillRect(cx - r, y - r, 2 * r, 2 * r);
    }
  }
  for (let i = 0; i < 6000; i++) {
    const x = Math.random() * w;
    const y = (Math.acos(2 * Math.random() - 1) / Math.PI) * h;
    const s = Math.random() < 0.97 ? 1 : 2;
    g.fillStyle = `rgba(255,255,255,${0.15 + Math.random() * 0.6})`;
    g.fillRect(x, y, s, s);
  }
});
