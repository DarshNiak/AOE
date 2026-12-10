// Procedurally drawn, cartoon-style isometric sprites. Everything is drawn in
// code with Canvas 2D at 2x resolution and cached, so the game needs no image
// downloads and team colours are free.
import { BUILDINGS } from '../sim/data';

export const S = 2; // sprite supersampling
export interface Sprite { c: HTMLCanvasElement; ax: number; ay: number; w: number; h: number } // ax/ay = anchor in sprite px (1x units)

const cache = new Map<string, Sprite>();

export function hexToRgb(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function shade(h: string, amt: number): string {
  const [r, g, b] = hexToRgb(h);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(amt >= 0 ? v + (255 - v) * amt : v * (1 + amt))));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}

function make(w: number, h: number, ax: number, ay: number, draw: (g: CanvasRenderingContext2D) => void): Sprite {
  const c = document.createElement('canvas');
  c.width = Math.ceil(w * S); c.height = Math.ceil(h * S);
  const g = c.getContext('2d')!;
  g.scale(S, S);
  g.translate(ax, ay);
  g.lineJoin = 'round'; g.lineCap = 'round';
  draw(g);
  return { c, ax, ay, w, h };
}
function cached(key: string, f: () => Sprite): Sprite {
  let s = cache.get(key);
  if (!s) { s = f(); cache.set(key, s); }
  return s;
}

// iso projection of a point (dx, dy in tiles, dz in px up)
const TW = 32, TH = 16;
function iso(dx: number, dy: number, dz = 0): [number, number] { return [(dx - dy) * TW, (dx + dy) * TH - dz]; }
function poly(g: CanvasRenderingContext2D, pts: [number, number][], fill: string, stroke = 'rgba(40,28,18,0.55)', lw = 1) {
  g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  g.closePath(); g.fillStyle = fill; g.fill();
  if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw; g.stroke(); }
}
function ellipse(g: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, fill: string, stroke?: string) {
  g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); g.fillStyle = fill; g.fill();
  if (stroke) { g.strokeStyle = stroke; g.lineWidth = 1; g.stroke(); }
}
function circle(g: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string, stroke?: string) { ellipse(g, x, y, r, r, fill, stroke); }

/** axis-aligned box on the ground: a x b tiles, h px tall, centred */
function box(g: CanvasRenderingContext2D, a: number, b: number, h: number, wallL: string, wallR: string, top?: string, z0 = 0) {
  const x0 = -a / 2, x1 = a / 2, y0 = -b / 2, y1 = b / 2;
  poly(g, [iso(x0, y1, z0), iso(x1, y1, z0), iso(x1, y1, z0 + h), iso(x0, y1, z0 + h)], wallL);
  poly(g, [iso(x1, y1, z0), iso(x1, y0, z0), iso(x1, y0, z0 + h), iso(x1, y1, z0 + h)], wallR);
  if (top) poly(g, [iso(x0, y0, z0 + h), iso(x1, y0, z0 + h), iso(x1, y1, z0 + h), iso(x0, y1, z0 + h)], top);
}
/** gable roof along x axis */
function gableRoof(g: CanvasRenderingContext2D, a: number, b: number, z: number, rh: number, col: string, over = 0.12) {
  const x0 = -a / 2 - over, x1 = a / 2 + over, y0 = -b / 2 - over, y1 = b / 2 + over;
  // ridge runs along x at y=0
  poly(g, [iso(x1, y1, z), iso(x1, y0, z), iso(x1, 0, z + rh)], shade(col, -0.25)); // gable end (right)
  poly(g, [iso(x0, y1, z), iso(x1, y1, z), iso(x1, 0, z + rh), iso(x0, 0, z + rh)], col); // front slope
  poly(g, [iso(x0, y0, z), iso(x0, 0, z + rh), iso(x1, 0, z + rh), iso(x1, y0, z)], shade(col, 0.15)); // back slope (mostly hidden)
  poly(g, [iso(x0, y1, z), iso(x1, y1, z), iso(x1, 0, z + rh), iso(x0, 0, z + rh)], col);
  // shingle lines
  g.strokeStyle = shade(col, -0.3); g.lineWidth = 0.6;
  for (let k = 1; k < 4; k++) {
    const t = k / 4;
    const p0 = iso(x0, y1 * (1 - t), z + rh * t), p1 = iso(x1, y1 * (1 - t), z + rh * t);
    g.beginPath(); g.moveTo(p0[0], p0[1]); g.lineTo(p1[0], p1[1]); g.stroke();
  }
}
function pyramidRoof(g: CanvasRenderingContext2D, a: number, b: number, z: number, rh: number, col: string, over = 0.12) {
  const x0 = -a / 2 - over, x1 = a / 2 + over, y0 = -b / 2 - over, y1 = b / 2 + over;
  const top = iso(0, 0, z + rh);
  poly(g, [iso(x0, y1, z), iso(x1, y1, z), top], col);
  poly(g, [iso(x1, y1, z), iso(x1, y0, z), top], shade(col, -0.22));
}
function coneRoof(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, h: number, col: string) {
  g.beginPath(); g.moveTo(cx - r, cy); g.lineTo(cx, cy - h); g.lineTo(cx + r, cy);
  g.ellipse(cx, cy, r, r / 2, 0, 0, Math.PI, false); g.closePath();
  const gr = g.createLinearGradient(cx - r, 0, cx + r, 0);
  gr.addColorStop(0, shade(col, 0.15)); gr.addColorStop(1, shade(col, -0.3));
  g.fillStyle = gr; g.fill(); g.strokeStyle = 'rgba(40,28,18,0.55)'; g.lineWidth = 1; g.stroke();
}
function flag(g: CanvasRenderingContext2D, x: number, y: number, h: number, col: string) {
  g.strokeStyle = '#4a3423'; g.lineWidth = 1.2;
  g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - h); g.stroke();
  poly(g, [[x, y - h], [x + 10, y - h + 3], [x, y - h + 7]], col, 'rgba(30,20,10,0.6)', 0.8);
}
function windowAt(g: CanvasRenderingContext2D, p: [number, number], w = 3, h = 4) {
  g.fillStyle = '#3a2a1c'; g.fillRect(p[0] - w / 2, p[1] - h, w, h);
  g.fillStyle = 'rgba(255,220,140,0.35)'; g.fillRect(p[0] - w / 2, p[1] - h, w / 2, h);
}
function cyl(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, h: number, col: string) {
  const gr = g.createLinearGradient(cx - r, 0, cx + r, 0);
  gr.addColorStop(0, shade(col, 0.2)); gr.addColorStop(0.5, col); gr.addColorStop(1, shade(col, -0.35));
  g.beginPath(); g.moveTo(cx - r, cy); g.lineTo(cx - r, cy - h); g.ellipse(cx, cy - h, r, r / 2, 0, Math.PI, 0, false);
  g.lineTo(cx + r, cy); g.ellipse(cx, cy, r, r / 2, 0, 0, Math.PI, false); g.closePath();
  g.fillStyle = gr; g.fill(); g.strokeStyle = 'rgba(40,28,18,0.55)'; g.lineWidth = 1; g.stroke();
  ellipse(g, cx, cy - h, r, r / 2, shade(col, 0.1), 'rgba(40,28,18,0.55)');
}
function stoneTexture(g: CanvasRenderingContext2D, pts: [number, number][], seed: number) {
  // little brick dashes inside a quad region (cheap texture)
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  g.save(); g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (const p of pts) g.lineTo(p[0], p[1]); g.closePath(); g.clip();
  g.strokeStyle = 'rgba(60,50,40,0.25)'; g.lineWidth = 0.6;
  let r = seed;
  for (let y = minY + 3; y < maxY; y += 4) {
    for (let x = minX + ((y / 4) % 2) * 3; x < maxX; x += 6 + (r = (r * 9301 + 49297) % 233280) / 233280 * 3) {
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + 4, y + ((pts[1][1] - pts[0][1]) / (pts[1][0] - pts[0][0] || 1)) * 4); g.stroke();
    }
  }
  g.restore();
}

// ---------------------------------------------------------------- nature
export function treeSprite(v: number): Sprite {
  return cached('tree' + v, () => make(56, 78, 28, 70, g => {
    const pine = v % 3 === 2;
    ellipse(g, 2, 0, 16, 6, 'rgba(0,0,0,0.22)');
    const greens = ['#3f8f3a', '#4c9a35', '#3b8446', '#5aa03a', '#2f7c40'];
    const base = greens[v % greens.length];
    if (pine) {
      g.fillStyle = '#5b3a22'; g.fillRect(-2.5, -12, 5, 12);
      const dark = shade('#2e6b3e', (v % 5) * 0.03);
      for (let k = 0; k < 4; k++) {
        const y = -10 - k * 12, w = 17 - k * 3.5;
        poly(g, [[-w, y], [w, y], [0, y - 22]], k % 2 ? shade(dark, 0.08) : dark);
        poly(g, [[0, y], [w, y], [0, y - 22]], shade(dark, -0.18), '');
      }
    } else {
      g.fillStyle = '#6b4428'; poly(g, [[-3, 0], [3, 0], [2, -22], [-2, -22]], '#6b4428');
      poly(g, [[0, 0], [3, 0], [2, -22], [0, -22]], '#553520', '');
      const blobs: [number, number, number][] = [[-9, -30, 11], [9, -31, 11], [0, -40, 13], [-5, -48, 9], [6, -47, 9], [0, -26, 10]];
      for (const [x, y, r] of blobs) circle(g, x, y, r + (v % 4) * 0.4, shade(base, -0.25), 'rgba(25,45,20,0.55)');
      for (const [x, y, r] of blobs) circle(g, x - 1.5, y - 1.5, r - 1.5, base);
      for (const [x, y, r] of blobs) circle(g, x - 4, y - 4, r * 0.4, shade(base, 0.25));
      if (v % 5 === 0) for (let k = 0; k < 5; k++) circle(g, -8 + k * 4, -34 + (k % 2) * 8, 1.6, '#d94b3a');
    }
  }));
}
export function stumpSprite(): Sprite {
  return cached('stump', () => make(20, 14, 10, 8, g => {
    ellipse(g, 0, 2, 7, 3.5, 'rgba(0,0,0,0.2)');
    cyl(g, 0, 1, 5, 4, '#7a5232');
    ellipse(g, 0, -3, 5, 2.5, '#d9b27c', 'rgba(60,40,20,0.6)');
  }));
}
export function berrySprite(stage: number): Sprite {
  return cached('berry' + stage, () => make(36, 30, 18, 22, g => {
    ellipse(g, 0, 2, 13, 5, 'rgba(0,0,0,0.2)');
    for (const [x, y, r] of [[-6, -5, 7], [6, -5, 7], [0, -10, 8]] as [number, number, number][]) circle(g, x, y, r, '#2f7a34', 'rgba(20,40,15,0.6)');
    for (const [x, y, r] of [[-6, -6, 5], [6, -6, 5], [0, -11, 6]] as [number, number, number][]) circle(g, x - 1, y - 1, r, '#43953f');
    const berries = [[-8, -6], [-3, -12], [4, -9], [8, -4], [0, -5], [-5, -2], [3, -15], [7, -10]];
    for (let k = 0; k < stage * 3 && k < berries.length; k++) { circle(g, berries[k][0], berries[k][1], 1.9, '#c2304a', 'rgba(60,10,20,0.5)'); circle(g, berries[k][0] - 0.6, berries[k][1] - 0.6, 0.6, '#ffb3c0'); }
  }));
}
export function rockSprite(kind: 'gold' | 'stone', v: number): Sprite {
  return cached('rock' + kind + v, () => make(44, 34, 22, 24, g => {
    ellipse(g, 0, 3, 17, 6, 'rgba(0,0,0,0.22)');
    const base = kind === 'gold' ? '#8a7350' : '#8b8d92';
    const rocks: [number, number, number][] = v % 2 ? [[-8, -3, 8], [7, -2, 9], [0, -10, 8]] : [[-7, -2, 9], [8, -4, 7], [1, -9, 7], [-1, 1, 6]];
    for (const [x, y, r] of rocks) {
      poly(g, [[x - r, y], [x - r * 0.6, y - r * 0.8], [x + r * 0.3, y - r], [x + r, y - r * 0.3], [x + r * 0.8, y + r * 0.4], [x - r * 0.4, y + r * 0.5]], base);
      poly(g, [[x - r * 0.6, y - r * 0.8], [x + r * 0.3, y - r], [x + r * 0.2, y - r * 0.2], [x - r * 0.5, y - r * 0.1]], shade(base, 0.25), '');
      if (kind === 'gold') {
        for (let k = 0; k < 3; k++) {
          const gx = x - r * 0.4 + k * r * 0.4, gy = y - r * 0.3 + (k % 2) * r * 0.4;
          poly(g, [[gx, gy - 2.4], [gx + 2.2, gy], [gx, gy + 2], [gx - 2, gy]], '#ffd23f', 'rgba(120,80,0,0.6)', 0.6);
        }
      } else {
        g.strokeStyle = 'rgba(50,50,55,0.4)'; g.lineWidth = 0.7;
        g.beginPath(); g.moveTo(x - r * 0.3, y - r * 0.5); g.lineTo(x + r * 0.2, y); g.stroke();
      }
    }
  }));
}
export function animalSprite(kind: 'deer' | 'boar', frame: number): Sprite {
  return cached('an' + kind + frame, () => make(36, 30, 18, 22, g => {
    ellipse(g, 0, 1, 11, 4, 'rgba(0,0,0,0.22)');
    const bob = frame % 2 ? 0.8 : 0;
    if (kind === 'deer') {
      const c = '#b07843';
      g.strokeStyle = '#6a4423'; g.lineWidth = 1.6;
      for (const x of [-6, -3, 4, 7]) { g.beginPath(); g.moveTo(x, -6); g.lineTo(x + (frame % 2 ? 0.5 : -0.5), 0); g.stroke(); }
      ellipse(g, 0, -8 + bob, 9, 4.5, c, 'rgba(60,30,10,0.6)');
      ellipse(g, 0, -6.5 + bob, 6, 2, '#e8cfa8');
      const hx = frame === 2 ? 9 : 10, hy = frame === 2 ? -6 : -14;
      g.strokeStyle = c; g.lineWidth = 3; g.beginPath(); g.moveTo(7, -10 + bob); g.lineTo(hx, hy + 2); g.stroke();
      ellipse(g, hx + 1.5, hy, 3.5, 2.5, c, 'rgba(60,30,10,0.6)');
      g.strokeStyle = '#d8c39a'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(hx, hy - 2); g.lineTo(hx - 2, hy - 7); g.moveTo(hx - 1, hy - 5); g.lineTo(hx - 4, hy - 6); g.moveTo(hx + 2, hy - 2); g.lineTo(hx + 3, hy - 7); g.stroke();
      circle(g, hx + 3, hy - 0.5, 0.7, '#111');
    } else {
      const c = '#4b3a2f';
      g.strokeStyle = '#2b1f18'; g.lineWidth = 2;
      for (const x of [-6, -2, 3, 6]) { g.beginPath(); g.moveTo(x, -5); g.lineTo(x, 0); g.stroke(); }
      ellipse(g, 0, -8 + bob, 10, 6, c, 'rgba(20,10,5,0.7)');
      poly(g, [[-6, -13 + bob], [0, -16 + bob], [6, -13 + bob]], '#2f241d', '');
      ellipse(g, 10, -7 + bob, 4.5, 3.5, c, 'rgba(20,10,5,0.7)');
      g.strokeStyle = '#f2ead8'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(12, -6); g.lineTo(14, -9); g.stroke();
      circle(g, 11, -8.5, 0.7, '#e44');
    }
  }));
}

// ---------------------------------------------------------------- buildings
const WOOD = '#9a6a3f', PLASTER = '#e8d9b5', STONE = '#a7a39a', ROOF = '#b5523b', ROOF2 = '#7f5a3c';

export function buildingSprite(type: string, color: string, age: number): Sprite {
  return cached(`b_${type}_${color}_${age}`, () => {
    const d = BUILDINGS[type];
    const sz = d.size;
    const w = sz * 64 + 24, h = sz * 32 + 150;
    return make(w, h, w / 2, h - sz * 16 - 8, g => drawBuilding(g, type, color, age, sz));
  });
}

function drawBuilding(g: CanvasRenderingContext2D, type: string, color: string, age: number, sz: number) {
  const stoneAge = age >= 2;
  const base = (a: number, b: number) => {
    // ground shadow + foundation
    poly(g, [iso(-a / 2 - 0.15, -b / 2 - 0.15), iso(a / 2 + 0.15, -b / 2 - 0.15), iso(a / 2 + 0.15, b / 2 + 0.15), iso(-a / 2 - 0.15, b / 2 + 0.15)], 'rgba(0,0,0,0.18)', '');
    if (stoneAge) box(g, a, b, 4, shade(STONE, -0.05), shade(STONE, -0.25), shade(STONE, 0.1));
  };
  const z0 = stoneAge ? 4 : 0;
  switch (type) {
    case 'house': {
      const a = 1.5, b = 1.3; base(a, b);
      box(g, a, b, 16, PLASTER, shade(PLASTER, -0.18), undefined, z0);
      // timber frame
      g.strokeStyle = '#6b4a2c'; g.lineWidth = 1.2;
      for (const t of [-0.75, 0, 0.75]) { const p = iso(t, b / 2, z0), q = iso(t, b / 2, z0 + 16); g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.stroke(); }
      const dp = iso(0.35, b / 2, z0); g.fillStyle = '#5a3b22'; g.fillRect(dp[0] - 3, dp[1] - 9, 6, 9);
      windowAt(g, iso(-0.4, b / 2, z0 + 6));
      windowAt(g, iso(a / 2, 0, z0 + 6));
      gableRoof(g, a, b, z0 + 16, 14, age >= 3 ? '#8e4a3a' : ROOF);
      const c = iso(-0.45, 0, z0 + 22); g.fillStyle = shade(STONE, -0.2); g.fillRect(c[0] - 2, c[1] - 10, 4, 10);
      const f = iso(a / 2 + 0.1, b / 2 + 0.1, z0 + 2); g.fillStyle = color; g.fillRect(f[0] - 1, f[1] - 10, 3, 6);
      break;
    }
    case 'townhall': {
      const a = 3.4, b = 3.4; base(a, b);
      box(g, a, b, 20, shade(STONE, 0.05), shade(STONE, -0.2), undefined, z0);
      stoneTexture(g, [iso(-a / 2, b / 2, z0), iso(a / 2, b / 2, z0), iso(a / 2, b / 2, z0 + 20), iso(-a / 2, b / 2, z0 + 20)], 3);
      box(g, a - 0.5, b - 0.5, 16, age >= 2 ? PLASTER : '#d7b98a', shade(PLASTER, -0.2), undefined, z0 + 20);
      g.strokeStyle = '#6b4a2c'; g.lineWidth = 1.3;
      for (let t = -1.4; t <= 1.5; t += 0.7) { const p = iso(t, (b - 0.5) / 2, z0 + 20), q = iso(t, (b - 0.5) / 2, z0 + 36); g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.stroke(); }
      for (let t = -1.3; t <= 1.3; t += 0.85) windowAt(g, iso(t, (b - 0.5) / 2, z0 + 28), 4, 5);
      for (let t = -1.2; t <= 1.2; t += 0.8) windowAt(g, iso((a - 0.5) / 2, t, z0 + 28), 4, 5);
      const dp = iso(0, b / 2, z0); g.fillStyle = '#4a301c'; g.beginPath(); g.moveTo(dp[0] - 7, dp[1]); g.lineTo(dp[0] - 7, dp[1] - 11); g.arc(dp[0], dp[1] - 11, 7, Math.PI, 0); g.lineTo(dp[0] + 7, dp[1]); g.fill();
      pyramidRoof(g, a - 0.5, b - 0.5, z0 + 36, 26, age >= 3 ? '#4f5f8a' : ROOF);
      // central tower
      const tp = iso(0, 0, z0 + 50);
      g.fillStyle = shade(STONE, -0.1); g.fillRect(tp[0] - 7, tp[1] - 20, 14, 22);
      g.fillStyle = shade(STONE, -0.3); g.fillRect(tp[0], tp[1] - 20, 7, 22);
      windowAt(g, [tp[0] - 2, tp[1] - 8], 3, 5);
      coneRoof(g, tp[0], tp[1] - 20, 10, 18, age >= 3 ? '#3f4e78' : '#963f2e');
      flag(g, tp[0], tp[1] - 37, 14, color);
      // banners
      for (const t of [-1.2, 1.2]) { const p = iso(t, b / 2, z0 + 18); poly(g, [[p[0] - 3, p[1]], [p[0] + 3, p[1]], [p[0] + 3, p[1] + 11], [p[0], p[1] + 8], [p[0] - 3, p[1] + 11]], color, 'rgba(30,20,10,0.6)', 0.8); }
      break;
    }
    case 'mill': {
      const a = 1.5, b = 1.5; base(a, b);
      box(g, a, b, 18, PLASTER, shade(PLASTER, -0.2), undefined, z0);
      const dp = iso(0.3, b / 2, z0); g.fillStyle = '#5a3b22'; g.fillRect(dp[0] - 3, dp[1] - 9, 6, 9);
      pyramidRoof(g, a, b, z0 + 18, 20, ROOF2);
      // sacks
      for (const [x, y] of [[-0.6, 0.95], [-0.25, 1.05]]) { const p = iso(x, y); ellipse(g, p[0], p[1] - 3, 3.5, 4, '#d9c28e', 'rgba(60,40,20,0.6)'); }
      flag(g, iso(a / 2, -b / 2)[0], iso(a / 2, -b / 2, z0 + 18)[1], 10, color);
      break;
    }
    case 'lumbercamp': case 'miningcamp': {
      const a = 1.6, b = 1.4; base(a, b);
      // posts + slanted roof (open shed)
      for (const [x, y] of [[-a / 2, b / 2], [a / 2, b / 2], [a / 2, -b / 2], [-a / 2, -b / 2]]) {
        const p = iso(x, y, z0), q = iso(x, y, z0 + 16); g.strokeStyle = '#5e3e22'; g.lineWidth = 2.4; g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.stroke();
      }
      box(g, a, 0.25, 14, shade(WOOD, 0.05), shade(WOOD, -0.25), undefined, z0);
      if (type === 'lumbercamp') {
        for (let k = 0; k < 3; k++) for (let j = 0; j < 3 - k; j++) { const p = iso(-0.4 + j * 0.35 + k * 0.17, 0.55, z0 + 3 + k * 4.5); ellipse(g, p[0], p[1], 2.6, 2.6, '#b5814d', 'rgba(70,40,15,0.7)'); circle(g, p[0], p[1], 1.2, '#e0b27a'); }
        const p = iso(0.6, 0.7, z0); g.strokeStyle = '#555'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(p[0] + 4, p[1] - 8); g.stroke();
      } else {
        const p = iso(0.1, 0.55, z0);
        poly(g, [[p[0] - 8, p[1] - 9], [p[0] + 8, p[1] - 9], [p[0] + 6, p[1] - 2], [p[0] - 6, p[1] - 2]], '#6a5a4a');
        for (const [x, c] of [[-4, '#ffd23f'], [0, '#9a9a9a'], [4, '#ffd23f']] as [number, string][]) circle(g, p[0] + x, p[1] - 10, 2.6, c, 'rgba(40,30,10,0.6)');
        circle(g, p[0] - 5, p[1] - 1, 2, '#3a3028'); circle(g, p[0] + 5, p[1] - 1, 2, '#3a3028');
      }
      // slanted roof
      poly(g, [iso(-a / 2 - 0.1, b / 2 + 0.15, z0 + 15), iso(a / 2 + 0.1, b / 2 + 0.15, z0 + 15), iso(a / 2 + 0.1, -b / 2 - 0.1, z0 + 24), iso(-a / 2 - 0.1, -b / 2 - 0.1, z0 + 24)], type === 'lumbercamp' ? '#8a6038' : '#6e6a62');
      flag(g, iso(a / 2, b / 2)[0] + 2, iso(a / 2, b / 2, z0 + 15)[1], 9, color);
      break;
    }
    case 'barracks': case 'archery': case 'stable': case 'workshop': case 'blacksmith': case 'market': {
      const a = 2.7, b = 2.3; base(a, b);
      const wall = type === 'blacksmith' ? shade(STONE, -0.05) : type === 'stable' || type === 'workshop' ? WOOD : PLASTER;
      const hgt = type === 'workshop' ? 26 : 20;
      if (type === 'market') {
        // stalls with awnings
        const cols = ['#d9473a', '#3a7fd9', '#e8b52a'];
        for (let k = 0; k < 3; k++) {
          const x = -0.9 + k * 0.9;
          box(g, 0.7, 0.6, 7, '#b88a58', '#8a6038', '#c99a68', z0);
          g.save(); g.translate(iso(x, 0.5)[0] - iso(0, 0.5)[0], iso(x, 0.5)[1] - iso(0, 0.5)[1]);
          box(g, 0.7, 0.6, 7, '#b88a58', '#8a6038', '#c99a68', z0);
          poly(g, [iso(-0.45, 0.4, z0 + 16), iso(0.45, 0.4, z0 + 16), iso(0.45, -0.3, z0 + 21), iso(-0.45, -0.3, z0 + 21)], k === 1 ? color : cols[k]);
          const p = iso(0, 0.3, z0 + 8); for (let j = 0; j < 3; j++) circle(g, p[0] - 4 + j * 4, p[1], 1.8, ['#e85', '#7c4', '#ec3'][j]);
          g.restore();
        }
        box(g, 1.2, 0.8, 22, PLASTER, shade(PLASTER, -0.2), undefined, z0);
        const bb = 0.8; g.save(); g.translate(...iso(-0.6, -0.55)); gableRoof(g, 1.2, bb, z0 + 22, 10, ROOF); g.restore();
        break;
      }
      box(g, a, b, hgt, wall, shade(wall, -0.22), undefined, z0);
      if (type === 'blacksmith') stoneTexture(g, [iso(-a / 2, b / 2, z0), iso(a / 2, b / 2, z0), iso(a / 2, b / 2, z0 + hgt), iso(-a / 2, b / 2, z0 + hgt)], 7);
      if (type !== 'blacksmith' && type !== 'workshop') {
        g.strokeStyle = '#6b4a2c'; g.lineWidth = 1.2;
        for (let t = -1.2; t <= 1.3; t += 0.6) { const p = iso(t, b / 2, z0), q = iso(t, b / 2, z0 + hgt); g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.stroke(); }
      }
      // big door
      const dp = iso(0.3, b / 2, z0);
      g.fillStyle = '#4a301c'; g.beginPath(); g.moveTo(dp[0] - 8, dp[1] + 4); g.lineTo(dp[0] - 8, dp[1] - 9); g.arc(dp[0], dp[1] - 9, 8, Math.PI, 0); g.lineTo(dp[0] + 8, dp[1] - 4); g.closePath(); g.fill();
      for (const t of [-0.9, 1.0]) windowAt(g, iso(t, b / 2, z0 + 12), 4, 5);
      windowAt(g, iso(a / 2, 0, z0 + 12), 4, 5);
      const roofCol = type === 'barracks' ? (age >= 3 ? '#6a4a8a' : '#9c3f32') : type === 'archery' ? '#3f6e3a' : type === 'stable' ? '#7a5534' : type === 'workshop' ? '#5e5248' : '#5c5f66';
      gableRoof(g, a, b, z0 + hgt, 20, roofCol);
      // type details
      if (type === 'barracks') {
        const p = iso(-1.1, b / 2 + 0.3);
        for (let k = 0; k < 3; k++) { g.strokeStyle = '#999'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(p[0] + k * 4, p[1]); g.lineTo(p[0] + k * 4 + 2, p[1] - 14); g.stroke(); }
        circle(g, p[0] + 16, p[1] - 6, 5, color, 'rgba(30,20,10,0.6)'); circle(g, p[0] + 16, p[1] - 6, 2, '#ddd');
        flag(g, iso(-a / 2, b / 2)[0], iso(-a / 2, b / 2, z0 + hgt + 2)[1], 16, color);
        flag(g, iso(a / 2, -b / 2)[0], iso(a / 2, -b / 2, z0 + hgt + 2)[1], 16, color);
      } else if (type === 'archery') {
        const p = iso(a / 2 + 0.25, 0.5);
        for (const [r, c] of [[7, '#f4f0e0'], [5, '#d33'], [3, '#f4f0e0'], [1.4, '#d33']] as [number, string][]) ellipse(g, p[0], p[1] - 10, r * 0.7, r, c, 'rgba(40,20,10,0.4)');
        g.strokeStyle = '#6b4a2c'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(p[0], p[1] - 3); g.stroke();
        flag(g, iso(-a / 2, b / 2)[0], iso(-a / 2, b / 2, z0 + hgt + 2)[1], 16, color);
      } else if (type === 'stable') {
        for (const x of [-1.0, -0.6]) { const p = iso(x, b / 2 + 0.35); cyl(g, p[0], p[1], 4, 6, '#d9b54f'); }
        flag(g, iso(a / 2, -b / 2)[0], iso(a / 2, -b / 2, z0 + hgt + 2)[1], 16, color);
        const p = iso(1.0, b / 2 + 0.3); g.strokeStyle = '#6b4a2c'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(p[0] - 8, p[1] - 6); g.lineTo(p[0] + 8, p[1] - 6); g.moveTo(p[0] - 8, p[1] - 2); g.lineTo(p[0] + 8, p[1] - 2); g.stroke();
      } else if (type === 'workshop') {
        const p = iso(0.8, 0, z0 + hgt + 20);
        g.strokeStyle = '#5e3e22'; g.lineWidth = 3; g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(p[0] + 22, p[1] - 14); g.stroke();
        g.lineWidth = 1; g.beginPath(); g.moveTo(p[0] + 20, p[1] - 13); g.lineTo(p[0] + 20, p[1] + 10); g.stroke();
        g.fillStyle = '#777'; g.fillRect(p[0] + 17, p[1] + 10, 6, 5);
        flag(g, iso(-a / 2, b / 2)[0], iso(-a / 2, b / 2, z0 + hgt + 2)[1], 16, color);
      } else if (type === 'blacksmith') {
        const c = iso(-0.6, -0.3, z0 + hgt + 12); g.fillStyle = shade(STONE, -0.2); g.fillRect(c[0] - 4, c[1] - 16, 8, 18); g.fillStyle = shade(STONE, -0.4); g.fillRect(c[0], c[1] - 16, 4, 18);
        const an = iso(1.2, b / 2 + 0.3); g.fillStyle = '#444'; g.fillRect(an[0] - 5, an[1] - 6, 10, 3); g.fillRect(an[0] - 2, an[1] - 4, 4, 4);
        const f = iso(-1.2, b / 2 + 0.2, z0 + 8); g.fillStyle = '#ff8a2a'; g.fillRect(f[0] - 3, f[1] - 4, 6, 4);
        flag(g, iso(a / 2, -b / 2)[0], iso(a / 2, -b / 2, z0 + hgt + 2)[1], 14, color);
      }
      break;
    }
    case 'tower': {
      base(0.9, 0.9);
      const p = iso(0, 0, z0);
      cyl(g, p[0], p[1], 14, 60, STONE);
      stoneTexture(g, [[p[0] - 14, p[1]], [p[0] + 14, p[1]], [p[0] + 14, p[1] - 60], [p[0] - 14, p[1] - 60]], 11);
      windowAt(g, [p[0] - 2, p[1] - 30], 3, 6); windowAt(g, [p[0] + 5, p[1] - 44], 3, 5);
      // battlement ring
      cyl(g, p[0], p[1] - 60, 16, 6, shade(STONE, 0.05));
      coneRoof(g, p[0], p[1] - 66, 17, 28, '#4f5f8a');
      flag(g, p[0], p[1] - 93, 14, color);
      break;
    }
    case 'keep': {
      const a = 3.4, b = 3.4; base(a, b);
      box(g, a - 0.4, b - 0.4, 44, shade(STONE, 0.05), shade(STONE, -0.22), shade(STONE, -0.05), z0);
      stoneTexture(g, [iso(-(a - 0.4) / 2, (b - 0.4) / 2, z0), iso((a - 0.4) / 2, (b - 0.4) / 2, z0), iso((a - 0.4) / 2, (b - 0.4) / 2, z0 + 44), iso(-(a - 0.4) / 2, (b - 0.4) / 2, z0 + 44)], 13);
      // crenellations on front edges
      for (let t = -1.4; t <= 1.4; t += 0.4) {
        g.save(); g.translate(...iso(t, (b - 0.4) / 2 - 0.05, z0 + 44)); box(g, 0.18, 0.12, 6, shade(STONE, 0.05), shade(STONE, -0.2), shade(STONE, 0.15)); g.restore();
        g.save(); g.translate(...iso((a - 0.4) / 2 - 0.05, t, z0 + 44)); box(g, 0.12, 0.18, 6, shade(STONE, 0.05), shade(STONE, -0.2), shade(STONE, 0.15)); g.restore();
      }
      // central keep tower
      g.save(); g.translate(...iso(-0.3, -0.3, z0 + 44)); box(g, 1.4, 1.4, 30, shade(STONE, 0.1), shade(STONE, -0.2), shade(STONE, -0.05));
      g.restore();
      const tp = iso(-0.3, -0.3, z0 + 74); flag(g, tp[0], tp[1], 22, color);
      // corner towers
      for (const [x, y] of [[-a / 2 + 0.2, b / 2 - 0.2], [a / 2 - 0.2, b / 2 - 0.2], [a / 2 - 0.2, -b / 2 + 0.2]] as [number, number][]) {
        const q = iso(x, y, z0); cyl(g, q[0], q[1], 11, 56, shade(STONE, -0.02)); coneRoof(g, q[0], q[1] - 56, 13, 20, '#4f5f8a');
      }
      const dp = iso(0, b / 2 - 0.2, z0); g.fillStyle = '#2e2016'; g.beginPath(); g.moveTo(dp[0] - 7, dp[1]); g.lineTo(dp[0] - 7, dp[1] - 12); g.arc(dp[0], dp[1] - 12, 7, Math.PI, 0); g.lineTo(dp[0] + 7, dp[1]); g.fill();
      for (const t of [-1, 1]) { const p = iso(t, (b - 0.4) / 2, z0 + 34); poly(g, [[p[0] - 4, p[1]], [p[0] + 4, p[1]], [p[0] + 4, p[1] + 16], [p[0], p[1] + 12], [p[0] - 4, p[1] + 16]], color, 'rgba(30,20,10,0.6)', 0.8); }
      break;
    }
    case 'palisade': {
      for (let k = 0; k < 5; k++) {
        const t = -0.4 + k * 0.2;
        for (const [x, y] of [[t, 0], [0, t]] as [number, number][]) {
          const p = iso(x, y); g.fillStyle = k % 2 ? '#8a5c34' : '#9e6c40';
          g.beginPath(); g.moveTo(p[0] - 2.5, p[1]); g.lineTo(p[0] - 2.5, p[1] - 18); g.lineTo(p[0], p[1] - 22); g.lineTo(p[0] + 2.5, p[1] - 18); g.lineTo(p[0] + 2.5, p[1]); g.closePath(); g.fill();
          g.strokeStyle = 'rgba(50,30,15,0.6)'; g.lineWidth = 0.7; g.stroke();
        }
      }
      break;
    }
    case 'stonewall': {
      box(g, 1, 1, 20, shade(STONE, 0.05), shade(STONE, -0.22), shade(STONE, 0.12));
      stoneTexture(g, [iso(-0.5, 0.5), iso(0.5, 0.5), iso(0.5, 0.5, 20), iso(-0.5, 0.5, 20)], 5);
      for (const t of [-0.3, 0.2]) { g.save(); g.translate(...iso(t, 0.35, 20)); box(g, 0.25, 0.25, 5, shade(STONE, 0.05), shade(STONE, -0.2), shade(STONE, 0.15)); g.restore(); }
      break;
    }
    case 'farm': break; // drawn dynamically
  }
}

/** a dynamic farm field (crop growth depends on remaining food) */
export function drawFarm(g: CanvasRenderingContext2D, x: number, y: number, z: number, frac: number, built: boolean) {
  const k = z;
  const P = (dx: number, dy: number): [number, number] => [x + (dx - dy) * TW * k, y + (dx + dy) * TH * k];
  const a = 1.45;
  poly(g, [P(-a, -a), P(a, -a), P(a, a), P(-a, a)], built ? '#8a6a43' : '#a88a63', 'rgba(70,50,30,0.6)');
  g.lineWidth = 1.6 * k;
  for (let i = 0; i < 7; i++) {
    const t = -a + 0.2 + i * 0.4;
    const p0 = P(t, -a + 0.15), p1 = P(t, a - 0.15);
    g.strokeStyle = 'rgba(70,48,28,0.6)'; g.beginPath(); g.moveTo(p0[0], p0[1]); g.lineTo(p1[0], p1[1]); g.stroke();
    if (built) {
      const ripe = frac > 0.66 ? '#d8b847' : frac > 0.33 ? '#a9b843' : '#6fa83a';
      for (let j = 0; j < 7; j++) {
        const q = P(t + 0.1, -a + 0.3 + j * 0.4);
        g.fillStyle = ripe; g.fillRect(q[0] - 1.6 * k, q[1] - (3 + frac * 4) * k, 3.2 * k, (3 + frac * 4) * k);
      }
    }
  }
}

/** construction scaffold drawn over a partially built building */
export function foundationSprite(size: number): Sprite {
  return cached('found' + size, () => {
    const w = size * 64 + 24, h = size * 32 + 60;
    return make(w, h, w / 2, h - size * 16 - 8, g => {
      const a = size * 0.85;
      poly(g, [iso(-a / 2, -a / 2), iso(a / 2, -a / 2), iso(a / 2, a / 2), iso(-a / 2, a / 2)], '#b59a72', 'rgba(70,50,30,0.6)');
      g.strokeStyle = '#8a6a43'; g.lineWidth = 1;
      for (let t = -a / 2; t <= a / 2 + 0.01; t += 0.5) { const p = iso(t, -a / 2), q = iso(t, a / 2); g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.stroke(); }
      for (const [x, y] of [[-a / 2, a / 2], [a / 2, a / 2], [a / 2, -a / 2]] as [number, number][]) {
        const p = iso(x, y); g.strokeStyle = '#7a5532'; g.lineWidth = 2; g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(p[0], p[1] - 18 - size * 4); g.stroke();
      }
    });
  });
}

// ---------------------------------------------------------------- units
const SKIN = ['#f1c9a0', '#d9a77c', '#b07a52', '#8a5a3a'];

export function unitSprite(type: string, color: string, anim: number, frame: number, variant: number, tool: string): Sprite {
  const key = `u_${type}_${color}_${anim}_${frame}_${variant}_${tool}`;
  return cached(key, () => {
    const big = type === 'scout' || type === 'knight' || type === 'ram' || type === 'catapult';
    const w = big ? 64 : 40, h = big ? 64 : 48;
    return make(w, h, w / 2, h - 8, g => drawUnit(g, type, color, anim, frame, variant, tool));
  });
}

function drawUnit(g: CanvasRenderingContext2D, type: string, color: string, anim: number, frame: number, variant: number, tool: string) {
  const skin = SKIN[variant % SKIN.length];
  const walk = anim === 1, work = anim === 2, atk = anim === 3;
  const ph = frame / 4 * Math.PI * 2;
  if (type === 'ram') { drawRam(g, color, frame, walk || atk); return; }
  if (type === 'catapult') { drawCatapult(g, color, atk ? frame : 0); return; }
  if (type === 'scout' || type === 'knight') { drawRider(g, type, color, skin, walk, atk, frame); return; }

  ellipse(g, 0, 0, 7, 2.8, 'rgba(0,0,0,0.25)');
  const bob = walk ? Math.abs(Math.sin(ph)) * 1.2 : 0;
  const legA = walk ? Math.sin(ph) * 2.6 : 0;
  // legs
  const pants = type === 'villager' ? '#6b5038' : '#4a4a55';
  g.strokeStyle = pants; g.lineWidth = 2.6;
  g.beginPath(); g.moveTo(-2, -8 - bob); g.lineTo(-2 + legA, -1); g.moveTo(2, -8 - bob); g.lineTo(2 - legA, -1); g.stroke();
  g.fillStyle = '#3a2a1e'; g.fillRect(-3.5 + legA, -1.5, 3, 1.6); g.fillRect(0.5 - legA, -1.5, 3, 1.6);
  const by = -bob;
  // body
  const armored = type === 'militia' || type === 'spearman';
  const tunic = color;
  poly(g, [[-5, -8 + by], [5, -8 + by], [4, -18 + by], [-4, -18 + by]], tunic, 'rgba(30,20,10,0.6)');
  poly(g, [[0.5, -8 + by], [5, -8 + by], [4, -18 + by], [0.5, -18 + by]], shade(color, -0.2), '');
  g.fillStyle = '#5a3d22'; g.fillRect(-5, -10 + by, 10, 1.4); // belt
  if (armored) { poly(g, [[-4, -12 + by], [4, -12 + by], [3.5, -18 + by], [-3.5, -18 + by]], '#b9bcc4', 'rgba(30,30,40,0.5)'); }
  if (type === 'archer' || type === 'skirmisher') { poly(g, [[-4, -18 + by], [4, -18 + by], [0, -12 + by]], shade(color, 0.25), ''); }
  // head
  const hy = -22 + by;
  circle(g, 0, hy, 4.2, skin, 'rgba(60,35,20,0.6)');
  circle(g, 2, hy - 0.5, 0.65, '#222');
  // headgear
  if (type === 'villager') {
    if (variant % 2 === 0) { ellipse(g, 0, hy - 3, 7, 2, '#e0c060', 'rgba(90,70,20,0.6)'); ellipse(g, 0, hy - 4.5, 3.5, 2.2, '#e8cc6a'); }
    else { g.fillStyle = '#5a3a22'; g.beginPath(); g.arc(0, hy - 0.5, 4.4, Math.PI, 0); g.fill(); }
  } else if (type === 'militia' || type === 'spearman') {
    g.fillStyle = '#9ba0a8'; g.beginPath(); g.arc(0, hy - 0.8, 4.8, Math.PI, 0); g.fill();
    g.strokeStyle = 'rgba(30,30,40,0.6)'; g.lineWidth = 0.8; g.stroke();
    g.fillStyle = '#9ba0a8'; g.fillRect(-0.6, hy - 1, 1.2, 4);
    if (type === 'militia') { g.fillStyle = color; g.fillRect(-1, hy - 8, 2, 3); }
  } else if (type === 'archer' || type === 'skirmisher') {
    g.fillStyle = type === 'archer' ? '#3f6b35' : shade(color, -0.3);
    g.beginPath(); g.arc(0, hy, 4.9, Math.PI * 0.9, Math.PI * 2.1); g.lineTo(-3, hy + 3); g.closePath(); g.fill();
  }
  // arms + weapon/tool
  const swing = work || atk ? Math.sin(ph) : 0;
  const ang = -0.6 + swing * 1.1;
  const sx = 4, sy = -16 + by;
  const hx = sx + Math.cos(ang) * 6, hyy = sy + Math.sin(ang) * 6 + 4;
  g.strokeStyle = skin; g.lineWidth = 2.2; g.beginPath(); g.moveTo(sx, sy); g.lineTo(hx, hyy); g.stroke();
  g.strokeStyle = skin; g.beginPath(); g.moveTo(-4, sy); g.lineTo(-5.5, sy + 6); g.stroke();
  const wpn = (len: number, colr: string, lw: number, a2 = ang - 1.2) => {
    const ex = hx + Math.cos(a2) * len, ey = hyy + Math.sin(a2) * len;
    g.strokeStyle = colr; g.lineWidth = lw; g.beginPath(); g.moveTo(hx, hyy); g.lineTo(ex, ey); g.stroke();
    return [ex, ey];
  };
  if (type === 'villager') {
    if (tool === 'axe') { const [ex, ey] = wpn(9, '#7a5232', 1.4); poly(g, [[ex, ey], [ex + 3, ey - 1], [ex + 3, ey + 3], [ex, ey + 2]], '#aab', 'rgba(30,30,40,0.6)', 0.6); }
    else if (tool === 'pick') { const [ex, ey] = wpn(9, '#7a5232', 1.4); g.strokeStyle = '#99a'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(ex - 3, ey + 2); g.quadraticCurveTo(ex, ey - 2, ex + 4, ey + 1); g.stroke(); }
    else if (tool === 'hammer') { const [ex, ey] = wpn(7, '#7a5232', 1.4); g.fillStyle = '#777'; g.fillRect(ex - 2, ey - 2, 4, 4); }
    else if (tool === 'basket') { ellipse(g, -6, sy + 7, 3.5, 2.5, '#c8a060', 'rgba(80,60,20,0.6)'); }
    else if (tool === 'hoe') { wpn(10, '#7a5232', 1.3, -1.9 + swing * 0.6); }
    else if (tool === 'bow') { g.strokeStyle = '#7a5232'; g.lineWidth = 1.3; g.beginPath(); g.arc(hx + 2, hyy - 2, 5, -1.3, 1.3); g.stroke(); }
  } else if (type === 'militia') {
    wpn(10, '#d8dbe2', 1.8);
    ellipse(g, -6, sy + 5, 3.5, 5, color, 'rgba(30,20,10,0.7)'); circle(g, -6, sy + 5, 1.2, '#ddd');
  } else if (type === 'spearman') {
    const a2 = atk ? -0.1 + swing * 0.3 : -1.35;
    const ex = hx + Math.cos(a2) * 20, ey = hyy + Math.sin(a2) * 20;
    g.strokeStyle = '#7a5232'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(hx - Math.cos(a2) * 6, hyy - Math.sin(a2) * 6); g.lineTo(ex, ey); g.stroke();
    poly(g, [[ex, ey], [ex + Math.cos(a2) * 4 - 1, ey + Math.sin(a2) * 4 - 1], [ex + 1.5, ey + 1.5]], '#d8dbe2', 'rgba(30,30,40,0.6)', 0.5);
  } else if (type === 'archer') {
    const pull = atk ? (frame % 4) / 3 : 0;
    g.strokeStyle = '#6b4423'; g.lineWidth = 1.5; g.beginPath(); g.arc(hx + 3, hyy - 3, 7, -1.4, 1.4); g.stroke();
    g.strokeStyle = 'rgba(240,240,240,0.8)'; g.lineWidth = 0.6; g.beginPath(); g.moveTo(hx + 4.2, hyy - 10); g.lineTo(hx + 1 - pull * 3, hyy - 3); g.lineTo(hx + 4.2, hyy + 4); g.stroke();
    g.fillStyle = '#7a5232'; g.fillRect(-7, sy - 2, 2.5, 8);
  } else if (type === 'skirmisher') {
    const [ex, ey] = wpn(11, '#8a6236', 1.2, atk ? -0.9 + swing : -1.5); poly(g, [[ex, ey], [ex + 1.5, ey - 3], [ex + 2, ey]], '#ccc', '', 0);
  }
}

function drawRider(g: CanvasRenderingContext2D, type: string, color: string, skin: string, walk: boolean, atk: boolean, frame: number) {
  ellipse(g, 0, 0, 14, 4, 'rgba(0,0,0,0.25)');
  const ph = frame / 4 * Math.PI * 2;
  const bob = walk ? Math.abs(Math.sin(ph)) * 1.6 : 0;
  const horse = type === 'knight' ? '#e8e2d8' : '#8a5a34';
  // legs
  g.strokeStyle = shade(horse, -0.35); g.lineWidth = 2.4;
  const la = walk ? Math.sin(ph) * 3 : 0;
  for (const [x, s] of [[-8, 1], [-5, -1], [6, -1], [9, 1]] as [number, number][]) { g.beginPath(); g.moveTo(x, -9 - bob); g.lineTo(x + la * s, -1); g.stroke(); }
  // body
  ellipse(g, 0, -12 - bob, 12, 5.5, horse, 'rgba(40,25,15,0.65)');
  if (type === 'knight') { poly(g, [[-11, -14 - bob], [11, -14 - bob], [10, -8 - bob], [-10, -8 - bob]], color, 'rgba(30,20,10,0.6)', 0.8); }
  // neck + head
  poly(g, [[8, -14 - bob], [11, -15 - bob], [15, -24 - bob], [12, -26 - bob]], horse, 'rgba(40,25,15,0.65)');
  ellipse(g, 15.5, -24 - bob, 4, 2.4, horse, 'rgba(40,25,15,0.65)');
  g.strokeStyle = shade(horse, -0.5); g.lineWidth = 1.6; g.beginPath(); g.moveTo(-12, -13 - bob); g.quadraticCurveTo(-16, -10 - bob, -15, -5 - bob); g.stroke();
  // rider
  const ry = -17 - bob;
  poly(g, [[-4, ry], [4, ry], [3, ry - 10], [-3, ry - 10]], type === 'knight' ? '#b9bcc4' : color, 'rgba(30,20,10,0.6)');
  circle(g, 0, ry - 14, 4, skin, 'rgba(60,35,20,0.6)');
  if (type === 'knight') {
    g.fillStyle = '#c0c4cc'; g.beginPath(); g.arc(0, ry - 14.5, 4.6, Math.PI, 0); g.fill(); g.fillRect(-4.6, ry - 15, 9.2, 3);
    g.fillStyle = color; g.beginPath(); g.moveTo(0, ry - 19); g.quadraticCurveTo(-6, ry - 25, -8, ry - 18); g.fill();
    const a = atk ? -0.2 + Math.sin(ph) * 0.3 : -0.5;
    g.strokeStyle = '#8a6236'; g.lineWidth = 1.8; g.beginPath(); g.moveTo(-4, ry - 4); g.lineTo(-4 + Math.cos(a) * 26, ry - 4 + Math.sin(a) * 26); g.stroke();
    ellipse(g, -5, ry - 4, 3.5, 5, color, 'rgba(30,20,10,0.7)');
  } else {
    g.fillStyle = shade(color, -0.3); g.beginPath(); g.arc(0, ry - 14.5, 4.4, Math.PI, 0); g.fill();
    const a = atk ? -1 + Math.sin(ph) * 1.0 : -1.2;
    g.strokeStyle = '#d8dbe2'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(4, ry - 6); g.lineTo(4 + Math.cos(a) * 9, ry - 6 + Math.sin(a) * 9); g.stroke();
  }
}

function drawRam(g: CanvasRenderingContext2D, color: string, frame: number, moving: boolean) {
  ellipse(g, 0, 0, 20, 7, 'rgba(0,0,0,0.25)');
  const thrust = moving ? Math.sin(frame / 4 * Math.PI * 2) * 2 : 0;
  for (const [x, y] of [[-12, -2], [10, -2], [-6, 2], [14, 2]] as [number, number][]) { circle(g, x, y - 3, 4, '#5a3d22', 'rgba(20,10,5,0.7)'); circle(g, x, y - 3, 1.3, '#999'); }
  // log
  g.strokeStyle = '#6b4a2c'; g.lineWidth = 6; g.beginPath(); g.moveTo(-14 + thrust, -10); g.lineTo(22 + thrust, -4); g.stroke();
  circle(g, 22 + thrust, -4, 3.6, '#555', 'rgba(20,20,20,0.7)');
  // roof
  poly(g, [[-18, -8], [16, -6], [10, -24], [-12, -26]], '#7a5532');
  poly(g, [[-12, -26], [10, -24], [16, -6], [12, -6], [6, -22], [-10, -23]], shade('#7a5532', -0.25), '');
  g.strokeStyle = 'rgba(40,25,10,0.6)'; g.lineWidth = 0.8;
  for (let k = -12; k < 14; k += 5) { g.beginPath(); g.moveTo(k, -25); g.lineTo(k + 4, -7); g.stroke(); }
  poly(g, [[-3, -26], [3, -26], [3, -32], [-3, -30]], color, 'rgba(30,20,10,0.6)', 0.7);
}
function drawCatapult(g: CanvasRenderingContext2D, color: string, frame: number) {
  ellipse(g, 0, 0, 18, 6, 'rgba(0,0,0,0.25)');
  for (const [x, y] of [[-10, -1], [10, -1], [-6, 3], [13, 3]] as [number, number][]) { circle(g, x, y - 3, 3.6, '#5a3d22', 'rgba(20,10,5,0.7)'); }
  poly(g, [[-15, -5], [15, -3], [13, -9], [-13, -11]], '#8a6038');
  // A frame
  g.strokeStyle = '#6b4a2c'; g.lineWidth = 2.4; g.beginPath(); g.moveTo(-2, -9); g.lineTo(3, -24); g.lineTo(8, -8); g.stroke();
  // arm
  const a = frame ? -2.4 + frame * 0.35 : -0.5;
  const px = 3, py = -20;
  g.strokeStyle = '#7a5232'; g.lineWidth = 2.2; g.beginPath(); g.moveTo(px - Math.cos(a) * 6, py - Math.sin(a) * 6); g.lineTo(px + Math.cos(a) * 20, py + Math.sin(a) * 20); g.stroke();
  const bx = px + Math.cos(a) * 20, by = py + Math.sin(a) * 20;
  ellipse(g, bx, by, 3.5, 2.5, '#6b4a2c'); if (!frame) circle(g, bx, by - 2, 2.6, '#888', 'rgba(30,30,30,0.7)');
  poly(g, [[-13, -11], [-9, -11], [-9, -17], [-13, -15]], color, 'rgba(30,20,10,0.6)', 0.7);
}

// ---------------------------------------------------------------- small decorations
export function decoSprite(kind: number): Sprite {
  return cached('deco' + kind, () => make(16, 12, 8, 9, g => {
    if (kind === 0) { g.strokeStyle = '#4f8f3a'; g.lineWidth = 1; for (const x of [-3, -1, 1, 3]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + x * 0.4, -5 - Math.abs(x)); g.stroke(); } }
    else if (kind === 1) { for (const [x, y, c] of [[-3, -2, '#f2e14b'], [2, -1, '#ffffff'], [0, -4, '#e86fa8']] as [number, number, string][]) { circle(g, x, y, 1.3, c); circle(g, x, y, 0.5, '#c80'); } }
    else if (kind === 2) { ellipse(g, 0, -1, 3, 2, '#9a958a', 'rgba(60,60,50,0.4)'); ellipse(g, 3, 0, 1.6, 1.1, '#aaa59a'); }
    else { g.strokeStyle = '#6aa04a'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(-4, 0); g.quadraticCurveTo(-2, -6, 0, 0); g.quadraticCurveTo(2, -7, 4, 0); g.stroke(); }
  }));
}

// ---------------------------------------------------------------- UI icons
export function iconCanvas(kind: string, color: string, size = 40): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size * 2; c.height = size * 2;
  const g = c.getContext('2d')!;
  g.scale(2, 2);
  let spr: Sprite | null = null;
  if (kind.startsWith('unit:')) spr = unitSprite(kind.slice(5), color, 0, 0, 1, kind === 'unit:villager' ? 'axe' : '');
  else if (kind.startsWith('bld:')) {
    const t = kind.slice(4);
    if (t === 'farm') { const g2 = g; g2.save(); drawFarm(g2, size / 2, size / 2, size / 110, 0.8, true); g2.restore(); return c; }
    spr = buildingSprite(t, color, 1);
  } else if (kind.startsWith('res:')) {
    const r = kind.slice(4);
    spr = r === 'wood' ? treeSprite(1) : r === 'food' ? berrySprite(3) : r === 'gold' ? rockSprite('gold', 1) : rockSprite('stone', 1);
  }
  if (spr) {
    // crop transparent margins so the icon fills its button
    const [bx, by, bw, bh] = opaqueBox(spr.c);
    const sc = Math.min(size * 2 / bw, size * 2 / bh) * 0.92 / 2;
    g.drawImage(spr.c, bx, by, bw, bh, (size - bw * sc) / 2, (size - bh * sc) / 2, bw * sc, bh * sc);
  } else drawGlyph(g, kind, size, color);
  return c;
}

const boxCache = new WeakMap<HTMLCanvasElement, [number, number, number, number]>();
function opaqueBox(c: HTMLCanvasElement): [number, number, number, number] {
  const hit = boxCache.get(c);
  if (hit) return hit;
  const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
  let x0 = c.width, y0 = c.height, x1 = 0, y1 = 0;
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
    if (d[(y * c.width + x) * 4 + 3] > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  const r: [number, number, number, number] = x1 >= x0 ? [x0, y0, x1 - x0 + 1, y1 - y0 + 1] : [0, 0, c.width, c.height];
  boxCache.set(c, r);
  return r;
}

function drawGlyph(g: CanvasRenderingContext2D, kind: string, size: number, color: string) {
  const s = size / 40;
  g.save(); g.scale(s, s); g.lineCap = 'round'; g.lineJoin = 'round';
  const t = kind.replace('tech:', '').replace('cmd:', '');
  const metal = '#cfd3db';
  switch (t) {
    case 'age2': case 'age3': {
      g.fillStyle = '#e8c45a'; g.beginPath(); g.moveTo(8, 30); g.lineTo(8, 14); g.lineTo(14, 20); g.lineTo(20, 8); g.lineTo(26, 20); g.lineTo(32, 14); g.lineTo(32, 30); g.closePath(); g.fill();
      g.strokeStyle = '#7a5a10'; g.lineWidth = 1.5; g.stroke();
      g.fillStyle = '#7a5a10'; g.font = 'bold 10px serif'; g.textAlign = 'center'; g.fillText(t === 'age2' ? 'II' : 'III', 20, 28);
      break;
    }
    case 'axe': g.strokeStyle = '#8a6236'; g.lineWidth = 3; g.beginPath(); g.moveTo(10, 32); g.lineTo(28, 10); g.stroke(); poly(g, [[24, 8], [33, 10], [31, 20], [25, 15]], metal); break;
    case 'goldmining': case 'stonemining': g.strokeStyle = '#8a6236'; g.lineWidth = 3; g.beginPath(); g.moveTo(10, 32); g.lineTo(26, 12); g.stroke(); g.strokeStyle = metal; g.lineWidth = 3.5; g.beginPath(); g.moveTo(16, 8); g.quadraticCurveTo(28, 6, 34, 18); g.stroke(); circle(g, 30, 30, 5, t === 'goldmining' ? '#ffd23f' : '#9a9a9a', '#333'); break;
    case 'plough': g.strokeStyle = '#8a6236'; g.lineWidth = 3; g.beginPath(); g.moveTo(8, 12); g.lineTo(28, 26); g.stroke(); poly(g, [[26, 22], [34, 30], [24, 32]], metal); for (let k = 0; k < 3; k++) { g.fillStyle = '#d8b847'; g.fillRect(8 + k * 6, 30, 3, 6); } break;
    case 'wheelbarrow': circle(g, 14, 28, 5, '#6b4a2c', '#333'); poly(g, [[10, 14], [30, 14], [26, 24], [12, 24]], '#a87a48'); g.strokeStyle = '#6b4a2c'; g.lineWidth = 2; g.beginPath(); g.moveTo(28, 20); g.lineTo(36, 28); g.stroke(); break;
    case 'masonry': for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) { g.fillStyle = (x + y) % 2 ? '#a7a39a' : '#8f8b82'; g.fillRect(6 + x * 9 + (y % 2) * 4, 8 + y * 9, 8, 8); } break;
    case 'forging': case 'ironcasting': g.strokeStyle = metal; g.lineWidth = 3.5; g.beginPath(); g.moveTo(8, 32); g.lineTo(30, 10); g.stroke(); g.strokeStyle = '#8a6236'; g.lineWidth = 3; g.beginPath(); g.moveTo(8, 32); g.lineTo(12, 28); g.moveTo(10, 26); g.lineTo(16, 32); g.stroke(); if (t === 'ironcasting') { g.fillStyle = '#ff8a2a'; g.beginPath(); g.arc(30, 30, 4, 0, 7); g.fill(); } break;
    case 'fletching': case 'bodkin': g.strokeStyle = '#8a6236'; g.lineWidth = 2; g.beginPath(); g.moveTo(8, 32); g.lineTo(30, 10); g.stroke(); poly(g, [[30, 10], [24, 12], [28, 16]], metal); poly(g, [[8, 32], [6, 26], [12, 30]], '#e44'); if (t === 'bodkin') poly(g, [[33, 7], [27, 9], [31, 13]], metal); break;
    case 'scalemail': case 'chainmail': case 'barding': poly(g, [[10, 8], [30, 8], [32, 20], [20, 34], [8, 20]], t === 'barding' ? '#8a5a34' : metal); g.strokeStyle = '#777'; g.lineWidth = 1; for (let y = 12; y < 28; y += 4) { g.beginPath(); g.moveTo(11, y); g.lineTo(29, y); g.stroke(); } break;
    case 'swordsman': case 'pikeman': case 'longbow': { const u = t === 'swordsman' ? 'militia' : t === 'pikeman' ? 'spearman' : 'archer'; const spr = unitSprite(u, color, 0, 0, 1, ''); g.drawImage(spr.c, 2, 0, 36, 43); g.fillStyle = '#e8c45a'; g.beginPath(); g.moveTo(30, 4); g.lineTo(36, 12); g.lineTo(32, 12); g.lineTo(32, 18); g.lineTo(28, 18); g.lineTo(28, 12); g.lineTo(24, 12); g.closePath(); g.fill(); break; }
    case 'stop': poly(g, [[14, 6], [26, 6], [34, 14], [34, 26], [26, 34], [14, 34], [6, 26], [6, 14]], '#c33', '#611', 1.5); g.fillStyle = '#fff'; g.fillRect(11, 18, 18, 4); break;
    case 'delete': g.strokeStyle = '#c33'; g.lineWidth = 5; g.beginPath(); g.moveTo(10, 10); g.lineTo(30, 30); g.moveTo(30, 10); g.lineTo(10, 30); g.stroke(); break;
    case 'build': g.strokeStyle = '#8a6236'; g.lineWidth = 3; g.beginPath(); g.moveTo(10, 32); g.lineTo(26, 14); g.stroke(); g.fillStyle = '#777'; g.save(); g.translate(26, 14); g.rotate(-0.8); g.fillRect(-7, -4, 14, 8); g.restore(); break;
    case 'military': poly(g, [[8, 8], [32, 8], [32, 22], [20, 34], [8, 22]], color, '#222', 1.5); g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(14, 14); g.lineTo(26, 26); g.moveTo(26, 14); g.lineTo(14, 26); g.stroke(); break;
    case 'back': g.strokeStyle = '#eee'; g.lineWidth = 4; g.beginPath(); g.moveTo(26, 8); g.lineTo(12, 20); g.lineTo(26, 32); g.stroke(); break;
    case 'bell': poly(g, [[12, 28], [14, 14], [20, 8], [26, 14], [28, 28]], '#e8c45a', '#7a5a10', 1.5); circle(g, 20, 31, 3, '#7a5a10'); break;
    case 'allclear': g.strokeStyle = '#3c3'; g.lineWidth = 5; g.beginPath(); g.moveTo(8, 20); g.lineTo(17, 29); g.lineTo(32, 10); g.stroke(); break;
    case 'ungarrison': poly(g, [[8, 32], [8, 14], [20, 6], [32, 14], [32, 32]], '#a7a39a', '#555'); g.fillStyle = '#e8c45a'; g.beginPath(); g.moveTo(20, 18); g.lineTo(30, 26); g.lineTo(24, 26); g.lineTo(24, 34); g.lineTo(16, 34); g.lineTo(16, 26); g.lineTo(10, 26); g.closePath(); g.fill(); break;
    case 'garrison': poly(g, [[8, 32], [8, 14], [20, 6], [32, 14], [32, 32]], '#a7a39a', '#555'); g.fillStyle = '#5c5'; g.beginPath(); g.moveTo(20, 34); g.lineTo(30, 24); g.lineTo(24, 24); g.lineTo(24, 16); g.lineTo(16, 16); g.lineTo(16, 24); g.lineTo(10, 24); g.closePath(); g.fill(); break;
    case 'buy': case 'sell': circle(g, 20, 20, 12, '#ffd23f', '#7a5a10'); g.fillStyle = '#7a5a10'; g.font = 'bold 16px serif'; g.textAlign = 'center'; g.fillText(t === 'buy' ? '+' : '−', 20, 26); break;
    case 'attackmove': g.strokeStyle = metal; g.lineWidth = 3; g.beginPath(); g.moveTo(8, 32); g.lineTo(30, 10); g.stroke(); g.strokeStyle = '#e44'; g.lineWidth = 2.5; g.beginPath(); g.arc(30, 30, 6, 0, 7); g.stroke(); break;
    default: circle(g, 20, 20, 12, '#888');
  }
  g.restore();
}
