// Isometric Canvas2D renderer. The terrain is painted once into a map-space
// texture and drawn with an affine "iso" transform, so the whole ground is a
// single drawImage per frame. Objects are depth-sorted sprites.
import { BUILDINGS, PLAYER_COLORS, UNITS, NODES, TICK_RATE } from '../sim/data';
import type { Ent, GameState, GameEvent } from '../sim/types';
import { T_DIRT, T_FOREST, T_GRASS, T_ROCK, T_SAND, T_WATER } from '../sim/mapgen';
import { entMaxHp, isAlly } from '../sim/sim';
import { S, animalSprite, berrySprite, buildingSprite, decoSprite, drawFarm, foundationSprite, rockSprite, stumpSprite, treeSprite, unitSprite, type Sprite } from './sprites';

export const TW = 64, TH = 32;
const P = 12; // terrain texture pixels per tile

interface Particle { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; col: string; size: number; kind: number; text?: string; spr?: Sprite; flip?: boolean }
interface Remembered { id: number; type: string; owner: number; x: number; y: number; tx: number; ty: number; built: boolean; age: number }
export interface Drawn { e: Ent; x0: number; y0: number; x1: number; y1: number }
export interface Overlay {
  ghost?: { type: string; tx: number; ty: number; ok: boolean; tiles?: [number, number, boolean][] };
  box?: { x0: number; y0: number; x1: number; y1: number };
  target?: { x: number; y: number; t: number; col: string };
  hover?: number;
}

function hash2(x: number, y: number): number {
  let h = x * 374761393 + y * 668265263;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const TERRAIN_RGB: Record<number, [number, number, number]> = {
  [T_GRASS]: [124, 172, 72], [T_DIRT]: [176, 150, 98], [T_SAND]: [226, 206, 148], [T_WATER]: [62, 132, 184], [T_FOREST]: [84, 132, 58], [T_ROCK]: [138, 130, 116],
};

export class Renderer {
  canvas: HTMLCanvasElement; g: CanvasRenderingContext2D;
  W = 0; H = 0; dpr = 1;
  cam = { x: 0, y: 0, z: 1 };
  terrain?: HTMLCanvasElement; fog?: HTMLCanvasElement; fogImg?: ImageData; fogTick = -1;
  N = 0;
  particles: Particle[] = [];
  mem = new Map<number, Remembered>();
  prev = new Map<number, [number, number]>();
  drawn: Drawn[] = [];
  time = 0;
  shake = 0;
  me = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d', { alpha: false })!;
    this.resize();
  }
  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.W = window.innerWidth; this.H = window.innerHeight;
    this.canvas.width = Math.floor(this.W * this.dpr); this.canvas.height = Math.floor(this.H * this.dpr);
    this.canvas.style.width = this.W + 'px'; this.canvas.style.height = this.H + 'px';
  }

  // ------------------------------------------------ coordinates
  toScreen(x: number, y: number): [number, number] {
    const z = this.cam.z;
    return [((x - y) - (this.cam.x - this.cam.y)) * (TW / 2) * z + this.W / 2, ((x + y) - (this.cam.x + this.cam.y)) * (TH / 2) * z + this.H / 2];
  }
  toWorld(sx: number, sy: number): [number, number] {
    const z = this.cam.z;
    const a = (sx - this.W / 2) / ((TW / 2) * z) + (this.cam.x - this.cam.y);
    const b = (sy - this.H / 2) / ((TH / 2) * z) + (this.cam.x + this.cam.y);
    return [(a + b) / 2, (b - a) / 2];
  }
  centerOn(x: number, y: number) { this.cam.x = x; this.cam.y = y; this.clampCam(); }
  clampCam() {
    const N = this.N;
    this.cam.x = Math.max(0, Math.min(N, this.cam.x));
    this.cam.y = Math.max(0, Math.min(N, this.cam.y));
  }

  // ------------------------------------------------ terrain
  buildTerrain(s: GameState) {
    const N = s.N; this.N = N;
    const c = document.createElement('canvas');
    c.width = N * P; c.height = N * P;
    const g = c.getContext('2d')!;
    const img = g.createImageData(c.width, c.height);
    const d = img.data;
    // per-tile colour with variation
    const tc = new Float32Array(N * N * 3);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x, t = s.terrain[i];
      const base = TERRAIN_RGB[t];
      const v = (hash2(x >> 2, y >> 2) - 0.5) * 18 + (hash2(x, y) - 0.5) * 8;
      tc[i * 3] = base[0] + v; tc[i * 3 + 1] = base[1] + v * 1.1; tc[i * 3 + 2] = base[2] + v * 0.6;
      if (t === T_WATER) {
        // deeper water further from land
        let deep = 0;
        for (let r = 1; r <= 3; r++) { const ok = [[r, 0], [-r, 0], [0, r], [0, -r]].every(([dx, dy]) => { const xx = x + dx, yy = y + dy; return xx < 0 || yy < 0 || xx >= N || yy >= N || s.terrain[yy * N + xx] === T_WATER; }); if (ok) deep++; }
        tc[i * 3] -= deep * 10; tc[i * 3 + 1] -= deep * 9; tc[i * 3 + 2] -= deep * 3;
      }
    }
    const W = c.width;
    for (let py = 0; py < W; py++) {
      const fy = py / P - 0.5; const iy = Math.floor(fy); const ty = fy - iy;
      const y0 = Math.max(0, Math.min(N - 1, iy)), y1 = Math.max(0, Math.min(N - 1, iy + 1));
      for (let px = 0; px < W; px++) {
        const fx = px / P - 0.5; const ix = Math.floor(fx); const tx = fx - ix;
        const x0 = Math.max(0, Math.min(N - 1, ix)), x1 = Math.max(0, Math.min(N - 1, ix + 1));
        const a = (y0 * N + x0) * 3, b = (y0 * N + x1) * 3, cc = (y1 * N + x0) * 3, dd = (y1 * N + x1) * 3;
        // sharpen blend a bit so biomes have clear but soft borders
        const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
        const n = (hash2(px, py) - 0.5) * 10;
        const o = (py * W + px) * 4;
        for (let k = 0; k < 3; k++) {
          const top = tc[a + k] + (tc[b + k] - tc[a + k]) * sx;
          const bot = tc[cc + k] + (tc[dd + k] - tc[cc + k]) * sx;
          d[o + k] = top + (bot - top) * sy + n;
        }
        d[o + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    // painted details: grass strokes, pebbles, water ripples
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const t = s.terrain[y * N + x];
      const h = hash2(x * 3 + 1, y * 7 + 2);
      if (t === T_GRASS || t === T_FOREST) {
        g.strokeStyle = t === T_FOREST ? 'rgba(40,80,30,0.35)' : 'rgba(70,120,40,0.35)'; g.lineWidth = 1;
        for (let k = 0; k < 3; k++) {
          const px = (x + hash2(x + k, y) ) * P, py = (y + hash2(x, y + k)) * P;
          g.beginPath(); g.moveTo(px, py); g.lineTo(px + 1.5, py - 2.5); g.stroke();
        }
      } else if (t === T_SAND && h < 0.3) { g.fillStyle = 'rgba(160,140,100,0.4)'; g.fillRect((x + h) * P, (y + 0.5) * P, 1.5, 1.5); }
      else if (t === T_DIRT && h < 0.4) { g.fillStyle = 'rgba(120,100,70,0.45)'; g.fillRect((x + h * 2) * P % (N * P), (y + 0.3) * P, 2, 1.5); }
    }
    this.terrain = c;
    this.fog = document.createElement('canvas');
    this.fog.width = N; this.fog.height = N;
    this.fogImg = this.fog.getContext('2d')!.createImageData(N, N);
    this.fogTick = -1;
    this.mem.clear();
  }

  updateFog(s: GameState) {
    if (!this.fogImg || !this.fog) return;
    const f = s.fog[this.me];
    const d = this.fogImg.data;
    for (let i = 0; i < f.length; i++) {
      const o = i * 4;
      d[o] = 8; d[o + 1] = 10; d[o + 2] = 18;
      d[o + 3] = f[i] === 0 ? 255 : f[i] === 1 ? 120 : 0;
    }
    this.fog.getContext('2d')!.putImageData(this.fogImg, 0, 0);
  }

  // ------------------------------------------------ events -> particles
  onEvents(s: GameState, evs: GameEvent[]) {
    for (const e of evs) {
      if (e.x === undefined || e.y === undefined) continue;
      const vis = s.fog[this.me][Math.floor(e.y) * s.N + Math.floor(e.x)] === 2;
      if (!vis) continue;
      switch (e.e) {
        case 'chop': {
          const col = e.type === 'build' ? '#d6c29a' : '#b9874e';
          for (let k = 0; k < 2; k++) this.particles.push({ x: e.x + (Math.random() - 0.5) * 0.6, y: e.y + (Math.random() - 0.5) * 0.6, z: 10, vx: (Math.random() - 0.5) * 0.02, vy: (Math.random() - 0.5) * 0.02, vz: 1 + Math.random(), life: 0, max: 30, col, size: 2, kind: 0 });
          break;
        }
        case 'mine': {
          const col = e.type === 'gold' ? '#ffd23f' : e.type === 'stone' ? '#b5b5b5' : e.type === 'berry' ? '#d4405a' : '#7fb04a';
          this.particles.push({ x: e.x + (Math.random() - 0.5) * 0.5, y: e.y + (Math.random() - 0.5) * 0.5, z: 8, vx: (Math.random() - 0.5) * 0.02, vy: (Math.random() - 0.5) * 0.02, vz: 1.2, life: 0, max: 25, col, size: 2, kind: 0 });
          break;
        }
        case 'hit': {
          if (e.type === 'rock') { this.dust(e.x, e.y, 10, '#9a8f7a'); this.shake = Math.max(this.shake, 3); }
          else this.particles.push({ x: e.x, y: e.y, z: 14, vx: 0, vy: 0, vz: 0.4, life: 0, max: 12, col: '#fff', size: 3, kind: 1 });
          break;
        }
        case 'die': {
          if (UNITS[e.type!]) {
            const col = e.p! >= 0 ? PLAYER_COLORS[s.players[e.p!].color] : '#888';
            const spr = unitSprite(e.type!, col, 0, 0, e.id! % 4, '');
            this.particles.push({ x: e.x, y: e.y, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 150, col, size: 1, kind: 2, spr, flip: e.id! % 2 === 0 });
          } else if (BUILDINGS[e.type!]) {
            const sz = BUILDINGS[e.type!].size;
            for (let k = 0; k < 8 * sz; k++) this.dust(e.x + (Math.random() - 0.5) * sz, e.y + (Math.random() - 0.5) * sz, 1, '#8a7a62');
            this.particles.push({ x: e.x, y: e.y, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 400, col: '#5a4a3a', size: sz, kind: 3 });
            this.shake = Math.max(this.shake, 4);
          }
          break;
        }
        case 'built': for (let k = 0; k < 12; k++) this.dust(e.x + (Math.random() - 0.5) * 2, e.y + (Math.random() - 0.5) * 2, 1, '#e8dcc0'); break;
        case 'drop': if (e.p === this.me) this.particles.push({ x: e.x, y: e.y, z: 26, vx: 0, vy: 0, vz: 0.5, life: 0, max: 45, col: e.type === 'gold' ? '#ffe066' : e.type === 'wood' ? '#e8b071' : e.type === 'stone' ? '#ddd' : '#ff9aa8', size: 1, kind: 4, text: '+' + e.id }); break;
        case 'trained': this.dust(e.x, e.y, 5, '#e8dcc0'); break;
      }
    }
  }
  dust(x: number, y: number, n: number, col: string) {
    for (let k = 0; k < n; k++) this.particles.push({ x, y, z: 2, vx: (Math.random() - 0.5) * 0.04, vy: (Math.random() - 0.5) * 0.04, vz: 0.3 + Math.random() * 0.6, life: 0, max: 40 + Math.random() * 30, col, size: 4 + Math.random() * 4, kind: 5 });
  }

  /** remember positions before a sim step so motion can be interpolated */
  snapshot(s: GameState) {
    this.prev.clear();
    for (const u of s.units) this.prev.set(u.id, [u.x, u.y]);
  }

  // ------------------------------------------------ frame
  render(s: GameState, alpha: number, sel: Set<number>, ov: Overlay, dt: number) {
    this.time += dt;
    const g = this.g, z = this.cam.z, N = s.N;
    const me = this.me;
    const fog = s.fog[me];
    if (this.fogTick !== s.tick) { this.updateFog(s); this.fogTick = s.tick; }
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.fillStyle = '#0b0d14'; g.fillRect(0, 0, this.W, this.H);
    let shx = 0, shy = 0;
    if (this.shake > 0) { shx = (Math.random() - 0.5) * this.shake; shy = (Math.random() - 0.5) * this.shake; this.shake *= 0.85; if (this.shake < 0.3) this.shake = 0; }
    const ox = this.W / 2 - (this.cam.x - this.cam.y) * (TW / 2) * z + shx;
    const oy = this.H / 2 - (this.cam.x + this.cam.y) * (TH / 2) * z + shy;
    const ts = (x: number, y: number): [number, number] => [(x - y) * (TW / 2) * z + ox, (x + y) * (TH / 2) * z + oy];

    // terrain (one affine draw)
    if (this.terrain) {
      const k = (TW / 2) * z / P, k2 = (TH / 2) * z / P;
      g.setTransform(k * this.dpr, k2 * this.dpr, -k * this.dpr, k2 * this.dpr, ox * this.dpr, oy * this.dpr);
      g.imageSmoothingEnabled = true;
      g.drawImage(this.terrain, 0, 0);
      g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }

    // visible tile range
    const c = [this.toWorld(0, 0), this.toWorld(this.W, 0), this.toWorld(0, this.H), this.toWorld(this.W, this.H)];
    const x0 = Math.max(0, Math.floor(Math.min(...c.map(p => p[0]))) - 2), x1 = Math.min(N - 1, Math.ceil(Math.max(...c.map(p => p[0]))) + 2);
    const y0 = Math.max(0, Math.floor(Math.min(...c.map(p => p[1]))) - 2), y1 = Math.min(N - 1, Math.ceil(Math.max(...c.map(p => p[1]))) + 4);
    const onScreen = (sx: number, sy: number, m = 120) => sx > -m && sy > -m && sx < this.W + m && sy < this.H + m * 2;

    // water shimmer + decorations
    const t = this.time;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * N + x;
      if (fog[i] === 0) continue;
      const h = hash2(x, y);
      const tt = s.terrain[i];
      if (tt === T_WATER) {
        if (h < 0.25) {
          const a = 0.5 + 0.5 * Math.sin(t * 1.6 + h * 40);
          const [sx, sy] = ts(x + 0.5 + Math.sin(t * 0.5 + h * 9) * 0.2, y + 0.5);
          if (!onScreen(sx, sy)) continue;
          g.strokeStyle = `rgba(220,240,255,${0.35 * a})`; g.lineWidth = 1.3 * z;
          g.beginPath(); g.moveTo(sx - 6 * z, sy); g.quadraticCurveTo(sx, sy - 2 * z, sx + 6 * z, sy); g.stroke();
        }
      } else if ((tt === T_GRASS || tt === T_DIRT) && h < 0.12 && !s.resAt[i] && !s.bldAt[i]) {
        const [sx, sy] = ts(x + hash2(y, x), y + hash2(x + 9, y));
        if (!onScreen(sx, sy)) continue;
        const spr = decoSprite(Math.floor(h * 33) % 4);
        const sway = Math.sin(t * 2 + h * 30) * 0.6;
        g.drawImage(spr.c, sx - spr.ax * z + sway, sy - spr.ay * z, spr.w * z, spr.h * z);
      }
    }

    // farms (flat, under everything)
    for (const b of s.blds) {
      if (b.type !== 'farm') continue;
      if (!isAlly(s, me, b.owner) && fog[b.ty! * N + b.tx!] === 0) continue;
      const [sx, sy] = ts(b.x, b.y);
      if (!onScreen(sx, sy, 200)) continue;
      drawFarm(g, sx, sy, z, b.built ? (b.amt || 0) / 250 : 0, !!b.built);
      if (!b.built) { g.globalAlpha = 0.6; g.fillStyle = 'rgba(255,255,255,0.15)'; g.globalAlpha = 1; }
      if (sel.has(b.id)) this.selDiamond(sx, sy, 3, z, '#fff');
    }

    // collect drawables
    type D = { d: number; f: () => void; e?: Ent; box?: [number, number, number, number] };
    const list: D[] = [];
    const lerp = (u: Ent): [number, number] => {
      const p = this.prev.get(u.id);
      if (!p) return [u.x, u.y];
      return [p[0] + (u.x - p[0]) * alpha, p[1] + (u.y - p[1]) * alpha];
    };

    // resources
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * N + x;
      const id = s.resAt[i];
      if (!id || fog[i] === 0) continue;
      const e = s.ents.get(id); if (!e) continue;
      const [sx, sy] = ts(e.x, e.y);
      if (!onScreen(sx, sy)) continue;
      let spr: Sprite;
      const h = hash2(x, y);
      if (e.type === 'tree') spr = treeSprite(Math.floor(h * 15) + (s.cfg.mapType === 'forest' ? 0 : 0));
      else if (e.type === 'berry') spr = berrySprite(Math.max(1, Math.ceil((e.amt! / (NODES.berry.amount * (s.cfg.mode === 'chill' ? 2 : 1))) * 3)));
      else if (e.type === 'gold' || e.type === 'stone') spr = rockSprite(e.type, Math.floor(h * 4));
      else spr = animalSprite(e.type as 'deer' | 'boar', Math.floor((t * 0.7 + h * 10) % 4) === 2 ? 2 : 0);
      const sway = e.type === 'tree' ? Math.sin(t * 1.3 + h * 20) * 0.9 * z : 0;
      const dmg = e.type === 'tree' && e.amt! < NODES.tree.amount * (s.cfg.mode === 'chill' ? 2 : 1);
      list.push({
        d: e.x + e.y, e, f: () => {
          if (dmg && e.amt! < 25) { const st = stumpSprite(); g.drawImage(st.c, sx - st.ax * z, sy - st.ay * z, st.w * z, st.h * z); return; }
          if (sway) { g.save(); g.translate(sx, sy); g.transform(1, 0, sway * 0.02, 1, 0, 0); g.drawImage(spr.c, -spr.ax * z, -spr.ay * z, spr.w * z, spr.h * z); g.restore(); }
          else g.drawImage(spr.c, sx - spr.ax * z, sy - spr.ay * z, spr.w * z, spr.h * z);
          if (sel.has(e.id)) this.selEllipse(sx, sy, 12 * z, '#ffe9a0');
        }, box: [sx - spr.ax * z * 0.6, sy - spr.ay * z * 0.8, sx + spr.ax * z * 0.6, sy + 4 * z],
      });
    }

    // buildings (remember enemy buildings seen)
    for (const b of s.blds) {
      if (b.type === 'farm') continue;
      const i = b.ty! * N + b.tx!;
      const d = BUILDINGS[b.type];
      const ally = isAlly(s, me, b.owner);
      let seen = ally;
      if (!ally) {
        // visible if any footprint tile visible
        let vis = false;
        for (let yy = b.ty!; yy < b.ty! + d.size && !vis; yy++) for (let xx = b.tx!; xx < b.tx! + d.size; xx++) if (fog[yy * N + xx] === 2) { vis = true; break; }
        if (vis) { this.mem.set(b.id, { id: b.id, type: b.type, owner: b.owner, x: b.x, y: b.y, tx: b.tx!, ty: b.ty!, built: !!b.built, age: s.players[b.owner].age }); seen = true; }
      }
      if (!seen) continue;
      void i;
      this.pushBuilding(list, s, b, ts, onScreen, sel, z, b.built ? 1 : b.prog!);
    }
    // remembered enemy buildings in the fog
    for (const m of this.mem.values()) {
      const vis = fog[Math.floor(m.y) * N + Math.floor(m.x)] === 2;
      const live = s.ents.get(m.id);
      if (vis) { if (!live || live.dead) this.mem.delete(m.id); continue; }
      const fake: Ent = { id: m.id, k: 1, type: m.type, owner: m.owner, x: m.x, y: m.y, tx: m.tx, ty: m.ty, hp: 1, built: m.built };
      this.pushBuilding(list, s, fake, ts, onScreen, sel, z, m.built ? 1 : 0.5, m.age);
    }

    // units
    for (const u of s.units) {
      if (u.inside) continue;
      const [wx, wy] = lerp(u);
      if (!isAlly(s, me, u.owner) && fog[Math.floor(wy) * N + Math.floor(wx)] !== 2) continue;
      const [sx, sy] = ts(wx, wy);
      if (!onScreen(sx, sy)) continue;
      const col = PLAYER_COLORS[s.players[u.owner].color];
      const anim = u.anim || 0;
      const speed = anim === 1 ? 7 : anim === 2 ? 4 : anim === 3 ? 5 : 1;
      const frame = anim === 0 ? 0 : Math.floor((t * speed + u.id * 0.37) % 4);
      let tool = '';
      if (u.type === 'villager') {
        const o = u.ord!;
        if (o.k === 'build') tool = 'hammer';
        else if (o.k === 'gather') tool = o.rk === 'tree' ? 'axe' : o.rk === 'gold' || o.rk === 'stone' ? 'pick' : o.rk === 'farm' ? 'hoe' : o.rk === 'deer' || o.rk === 'boar' ? 'bow' : 'basket';
      }
      const spr = unitSprite(u.type, col, anim, frame, u.id % 4, tool);
      const isSel = sel.has(u.id);
      list.push({
        d: wx + wy + 0.01, e: u, f: () => {
          if (isSel) this.selEllipse(sx, sy, (UNITS[u.type].cls === 'cavalry' || UNITS[u.type].cls === 'siege' ? 15 : 9) * z, ally(s, me, u.owner) ? '#ffffff' : '#ff5555');
          if (u.face === -1) { g.save(); g.translate(sx, sy); g.scale(-1, 1); g.drawImage(spr.c, -spr.ax * z, -spr.ay * z, spr.w * z, spr.h * z); g.restore(); }
          else g.drawImage(spr.c, sx - spr.ax * z, sy - spr.ay * z, spr.w * z, spr.h * z);
          if (u.carry! > 0.5 && u.type === 'villager') {
            const cc = u.carryRes === 'wood' ? '#a87a48' : u.carryRes === 'gold' ? '#ffd23f' : u.carryRes === 'stone' ? '#aaa' : '#e05a6a';
            g.fillStyle = cc; g.strokeStyle = 'rgba(40,25,10,0.6)'; g.lineWidth = 0.8;
            const bx = sx - 6 * z * (u.face || 1), by = sy - 18 * z;
            g.beginPath(); g.arc(bx, by, 2.6 * z * Math.min(1, u.carry! / 8 + 0.4), 0, 7); g.fill(); g.stroke();
          }
        }, box: [sx - 9 * z, sy - 28 * z, sx + 9 * z, sy + 3 * z],
      });
    }

    list.sort((a, b) => a.d - b.d);
    this.drawn = [];
    for (const it of list) {
      it.f();
      if (it.e && it.box) this.drawn.push({ e: it.e, x0: it.box[0], y0: it.box[1], x1: it.box[2], y1: it.box[3] });
    }

    // rally flags for selected own buildings
    for (const id of sel) {
      const b = s.ents.get(id);
      if (!b || b.k !== 1 || !b.rally || b.owner !== me) continue;
      const [sx, sy] = ts(b.rally.x, b.rally.y);
      g.strokeStyle = '#3a2a1a'; g.lineWidth = 1.5 * z; g.beginPath(); g.moveTo(sx, sy); g.lineTo(sx, sy - 20 * z); g.stroke();
      const wave = Math.sin(t * 4) * 1.5 * z;
      g.fillStyle = PLAYER_COLORS[s.players[me].color];
      g.beginPath(); g.moveTo(sx, sy - 20 * z); g.lineTo(sx + 11 * z, sy - 16 * z + wave); g.lineTo(sx, sy - 12 * z); g.fill();
      g.setLineDash([4, 4]); g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 1;
      const [bx, by] = ts(b.x, b.y); g.beginPath(); g.moveTo(bx, by); g.lineTo(sx, sy); g.stroke(); g.setLineDash([]);
    }

    // projectiles
    for (const p of s.projs) {
      const k = Math.min(1, (p.t + alpha) / p.T);
      const x = p.x0 + (p.x1 - p.x0) * k, y = p.y0 + (p.y1 - p.y0) * k;
      if (fog[Math.floor(y) * N + Math.floor(x)] !== 2) continue;
      const dist = Math.sqrt((p.x1 - p.x0) ** 2 + (p.y1 - p.y0) ** 2);
      const hgt = (p.kind === 'rock' ? 40 : 14 + dist * 3) * 4 * k * (1 - k) * z + 12 * z * (1 - k);
      const [sx, sy] = ts(x, y);
      if (p.kind === 'rock') {
        g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(sx, sy, 4 * z, 2 * z, 0, 0, 7); g.fill();
        g.fillStyle = '#8a8478'; g.beginPath(); g.arc(sx, sy - hgt, 4 * z, 0, 7); g.fill(); g.strokeStyle = '#333'; g.lineWidth = 1; g.stroke();
      } else {
        const k2 = Math.min(1, k + 0.05);
        const x2 = p.x0 + (p.x1 - p.x0) * k2, y2 = p.y0 + (p.y1 - p.y0) * k2;
        const h2 = (14 + dist * 3) * 4 * k2 * (1 - k2) * z + 12 * z * (1 - k2);
        const [ex, ey] = ts(x2, y2);
        const dx = ex - sx, dy = (ey - h2) - (sy - hgt); const l = Math.sqrt(dx * dx + dy * dy) || 1;
        g.strokeStyle = '#3a2a1a'; g.lineWidth = 1.4 * z;
        g.beginPath(); g.moveTo(sx - dx / l * 7 * z, sy - hgt - dy / l * 7 * z); g.lineTo(sx, sy - hgt); g.stroke();
      }
    }

    // particles
    const keep: Particle[] = [];
    for (const p of this.particles) {
      p.life += dt * 60;
      if (p.life >= p.max) continue;
      keep.push(p);
      p.x += p.vx; p.y += p.vy; p.z += p.vz; p.vz -= p.kind === 0 ? 0.12 : 0.005;
      if (p.z < 0) { p.z = 0; p.vz = 0; p.vx *= 0.5; p.vy *= 0.5; }
      if (fog[Math.floor(p.y) * N + Math.floor(p.x)] !== 2 && p.kind !== 2) continue;
      const [sx, sy] = ts(p.x, p.y);
      const a = 1 - p.life / p.max;
      if (p.kind === 2 && p.spr) {
        g.save(); g.globalAlpha = Math.min(1, a * 2); g.translate(sx, sy); g.rotate(p.flip ? -1.3 : 1.3); if (p.flip) g.scale(-1, 1);
        g.drawImage(p.spr.c, -p.spr.ax * z, -p.spr.ay * z * 0.7, p.spr.w * z, p.spr.h * z * 0.8); g.restore();
      } else if (p.kind === 3) {
        g.globalAlpha = Math.min(1, a * 3) * 0.7; g.fillStyle = p.col;
        for (let k = 0; k < 6 * p.size; k++) { const h = hash2(k, Math.floor(p.x * 7)); const [rx, ry] = ts(p.x + (h - 0.5) * p.size * 0.8, p.y + (hash2(Math.floor(p.y * 5), k) - 0.5) * p.size * 0.8); g.fillRect(rx - 2 * z, ry - 2 * z, (3 + h * 4) * z, (2 + h * 2) * z); }
        g.globalAlpha = 1;
      } else if (p.kind === 4) {
        g.globalAlpha = a; g.font = `bold ${Math.round(11 * Math.max(0.8, z))}px system-ui, sans-serif`; g.textAlign = 'center';
        g.strokeStyle = 'rgba(0,0,0,0.7)'; g.lineWidth = 3; g.strokeText(p.text!, sx, sy - p.z * z); g.fillStyle = p.col; g.fillText(p.text!, sx, sy - p.z * z); g.globalAlpha = 1;
      } else if (p.kind === 5) {
        g.globalAlpha = a * 0.5; g.fillStyle = p.col; g.beginPath(); g.arc(sx, sy - p.z * z, p.size * z * (1.5 - a), 0, 7); g.fill(); g.globalAlpha = 1;
      } else if (p.kind === 1) {
        g.globalAlpha = a; g.strokeStyle = p.col; g.lineWidth = 1.5;
        g.beginPath(); for (let k = 0; k < 4; k++) { const an = k * 1.57 + 0.6; g.moveTo(sx + Math.cos(an) * 2 * z, sy - p.z * z + Math.sin(an) * 2 * z); g.lineTo(sx + Math.cos(an) * 6 * z, sy - p.z * z + Math.sin(an) * 6 * z); } g.stroke(); g.globalAlpha = 1;
      } else {
        g.globalAlpha = a; g.fillStyle = p.col; g.fillRect(sx - p.size * z / 2, sy - p.z * z, p.size * z, p.size * z); g.globalAlpha = 1;
      }
    }
    this.particles = keep;

    // fog of war overlay (soft edges thanks to smoothing)
    if (this.fog) {
      const k = (TW / 2) * z, k2 = (TH / 2) * z;
      g.setTransform(k * this.dpr, k2 * this.dpr, -k * this.dpr, k2 * this.dpr, ox * this.dpr, oy * this.dpr);
      g.imageSmoothingEnabled = true;
      g.drawImage(this.fog, 0, 0);
      g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }

    // health bars
    for (const dr of this.drawn) {
      const e = dr.e;
      if (e.k === 2) continue;
      const mh = entMaxHp(s, e);
      const show = sel.has(e.id) || (e.hp < mh && e.k === 0) || (e.k === 1 && e.built && e.hp < mh * 0.98) || ov.hover === e.id;
      if (!show || !s.ents.get(e.id)) continue;
      const [sx, sy] = ts(e.k === 0 ? lerp(e)[0] : e.x, e.k === 0 ? lerp(e)[1] : e.y);
      const w = (e.k === 1 ? BUILDINGS[e.type].size * 14 : 16) * z;
      const top = e.k === 1 ? dr.y0 + 4 : sy - 32 * z;
      const fr = Math.max(0, Math.min(1, e.hp / mh));
      g.fillStyle = 'rgba(0,0,0,0.65)'; g.fillRect(sx - w / 2 - 1, top - 1, w + 2, 4 + 2);
      g.fillStyle = fr > 0.5 ? '#4cd964' : fr > 0.25 ? '#ffcc00' : '#ff3b30';
      if (!isAlly(s, me, e.owner)) g.fillStyle = '#e8483c';
      g.fillRect(sx - w / 2, top, w * fr, 4);
      if (e.k === 1 && !e.built) { g.fillStyle = '#6cf'; g.fillRect(sx - w / 2, top + 5, w * e.prog!, 2); }
    }

    // overlays
    if (ov.ghost) this.drawGhost(s, ov.ghost, ts, z);
    if (ov.target) {
      const k = 1 - (this.time - ov.target.t) / 0.6;
      if (k > 0) {
        const [sx, sy] = ts(ov.target.x, ov.target.y);
        g.strokeStyle = ov.target.col; g.globalAlpha = k; g.lineWidth = 2;
        g.beginPath(); g.ellipse(sx, sy, 14 * z * (1.3 - k * 0.5), 7 * z * (1.3 - k * 0.5), 0, 0, 7); g.stroke(); g.globalAlpha = 1;
      }
    }
    if (ov.box) {
      const b = ov.box;
      g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 1; g.fillStyle = 'rgba(255,255,255,0.08)';
      g.fillRect(Math.min(b.x0, b.x1), Math.min(b.y0, b.y1), Math.abs(b.x1 - b.x0), Math.abs(b.y1 - b.y0));
      g.strokeRect(Math.min(b.x0, b.x1) + 0.5, Math.min(b.y0, b.y1) + 0.5, Math.abs(b.x1 - b.x0), Math.abs(b.y1 - b.y0));
    }
  }

  private pushBuilding(list: { d: number; f: () => void; e?: Ent; box?: [number, number, number, number] }[], s: GameState, b: Ent, ts: (x: number, y: number) => [number, number], onScreen: (x: number, y: number, m?: number) => boolean, sel: Set<number>, z: number, prog: number, ageOverride?: number) {
    const d = BUILDINGS[b.type];
    const [sx, sy] = ts(b.x, b.y);
    if (!onScreen(sx, sy, 250)) return;
    const col = PLAYER_COLORS[s.players[b.owner].color];
    const age = ageOverride ?? s.players[b.owner].age;
    const spr = buildingSprite(b.type, col, age);
    const g = this.g;
    const t = this.time;
    list.push({
      d: b.x + b.y + (d.size > 1 ? d.size * 0.3 : 0), e: b, f: () => {
        if (sel.has(b.id)) this.selDiamond(sx, sy, d.size, z, '#fff');
        if (prog < 1) {
          const f = foundationSprite(d.size);
          g.drawImage(f.c, sx - f.ax * z, sy - f.ay * z, f.w * z, f.h * z);
          // reveal the building from the ground up
          const visH = spr.h * Math.max(0.05, prog);
          const sy0 = spr.h - visH;
          g.globalAlpha = 0.85;
          g.drawImage(spr.c, 0, sy0 * S, spr.c.width, visH * S, sx - spr.ax * z, sy - spr.ay * z + sy0 * z, spr.w * z, visH * z);
          g.globalAlpha = 1;
          return;
        }
        g.drawImage(spr.c, sx - spr.ax * z, sy - spr.ay * z, spr.w * z, spr.h * z);
        // animated details
        if (b.type === 'mill') this.millSails(sx, sy - 34 * z - (age >= 2 ? 4 * z : 0), z, t);
        if ((b.type === 'blacksmith' || b.type === 'house' || b.type === 'townhall') && Math.random() < 0.04) {
          const off = b.type === 'blacksmith' ? [-0.6, -0.3, 46] : b.type === 'house' ? [-0.45, 0, 36] : [0, 0, 80];
          this.particles.push({ x: b.x + off[0], y: b.y + off[1], z: off[2] + (age >= 2 ? 4 : 0), vx: 0.004, vy: -0.004, vz: 0.25, life: 0, max: 120, col: 'rgba(200,200,200,1)', size: 3, kind: 5 });
        }
      }, box: [sx - d.size * 28 * z, sy - spr.ay * z * 0.75, sx + d.size * 28 * z, sy + d.size * 14 * z],
    });
  }

  private millSails(x: number, y: number, z: number, t: number) {
    const g = this.g;
    g.save(); g.translate(x + 8 * z, y); g.rotate(t * 1.2);
    for (let k = 0; k < 4; k++) {
      g.rotate(Math.PI / 2);
      g.fillStyle = '#f0e6cf'; g.strokeStyle = 'rgba(60,40,20,0.7)'; g.lineWidth = 1;
      g.fillRect(2 * z, -2.5 * z, 18 * z, 5 * z); g.strokeRect(2 * z, -2.5 * z, 18 * z, 5 * z);
    }
    g.fillStyle = '#5a3b22'; g.beginPath(); g.arc(0, 0, 2.5 * z, 0, 7); g.fill();
    g.restore();
  }

  private selEllipse(x: number, y: number, r: number, col: string) {
    const g = this.g;
    g.strokeStyle = col; g.lineWidth = 1.5;
    g.beginPath(); g.ellipse(x, y, r, r / 2, 0, 0, 7); g.stroke();
  }
  private selDiamond(x: number, y: number, size: number, z: number, col: string) {
    const g = this.g, w = size * (TW / 2) * z, h = size * (TH / 2) * z;
    g.strokeStyle = col; g.lineWidth = 1.5; g.setLineDash([6, 4]);
    g.beginPath(); g.moveTo(x, y - h); g.lineTo(x + w, y); g.lineTo(x, y + h); g.lineTo(x - w, y); g.closePath(); g.stroke();
    g.setLineDash([]);
  }

  private drawGhost(s: GameState, gh: NonNullable<Overlay['ghost']>, ts: (x: number, y: number) => [number, number], z: number) {
    const g = this.g;
    const d = BUILDINGS[gh.type];
    const col = PLAYER_COLORS[s.players[this.me].color];
    const tiles = gh.tiles || [[gh.tx, gh.ty, gh.ok]];
    for (const [tx, ty, ok] of tiles) {
      const cx = tx + d.size / 2, cy = ty + d.size / 2;
      const [sx, sy] = ts(cx, cy);
      const w = d.size * (TW / 2) * z, h = d.size * (TH / 2) * z;
      g.fillStyle = ok ? 'rgba(80,255,120,0.28)' : 'rgba(255,60,60,0.35)';
      g.beginPath(); g.moveTo(sx, sy - h); g.lineTo(sx + w, sy); g.lineTo(sx, sy + h); g.lineTo(sx - w, sy); g.closePath(); g.fill();
      g.globalAlpha = 0.6;
      if (gh.type === 'farm') drawFarm(g, sx, sy, z, 0.5, true);
      else { const spr = buildingSprite(gh.type, col, s.players[this.me].age); g.drawImage(spr.c, sx - spr.ax * z, sy - spr.ay * z, spr.w * z, spr.h * z); }
      g.globalAlpha = 1;
    }
  }

  /** entity under a screen point (top-most first) */
  pick(sx: number, sy: number): Ent | undefined {
    let best: Ent | undefined, bestD = 1e9;
    for (let i = this.drawn.length - 1; i >= 0; i--) {
      const d = this.drawn[i];
      if (sx < d.x0 || sx > d.x1 || sy < d.y0 || sy > d.y1) continue;
      // prefer units over everything, then nearest centre
      const pri = d.e.k === 0 ? 0 : d.e.k === 1 ? 1000 : 2000;
      const cx = (d.x0 + d.x1) / 2, cy = (d.y0 + d.y1) / 2;
      const dd = pri + (sx - cx) ** 2 + (sy - cy) ** 2;
      if (dd < bestD) { bestD = dd; best = d.e; }
    }
    return best;
  }

  // ------------------------------------------------ minimap
  miniBase?: HTMLCanvasElement;
  buildMinimap(s: GameState) {
    const N = s.N;
    const c = document.createElement('canvas'); c.width = N; c.height = N;
    const g = c.getContext('2d')!;
    const img = g.createImageData(N, N);
    for (let i = 0; i < N * N; i++) {
      const rgb = TERRAIN_RGB[s.terrain[i]];
      img.data[i * 4] = rgb[0]; img.data[i * 4 + 1] = rgb[1]; img.data[i * 4 + 2] = rgb[2]; img.data[i * 4 + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    this.miniBase = c;
  }
  drawMinimap(s: GameState, mc: HTMLCanvasElement, pings: { x: number; y: number; t: number }[]) {
    const g = mc.getContext('2d')!;
    const W = mc.width, H = mc.height, N = s.N;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, H);
    // diamond mapping: tile (x,y) -> ((x - y)/N * W/2 + W/2, (x + y)/N * H/2)
    const kx = W / 2 / N, ky = H / 2 / N;
    g.setTransform(kx, ky, -kx, ky, W / 2, 0);
    g.imageSmoothingEnabled = false;
    if (this.miniBase) g.drawImage(this.miniBase, 0, 0);
    const fog = s.fog[this.me];
    // resources (gold/stone)
    for (let y = 0; y < N; y += 1) for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const id = s.resAt[i];
      if (id && fog[i]) {
        const e = s.ents.get(id);
        if (e && e.type !== 'tree') { g.fillStyle = e.type === 'gold' ? '#ffd23f' : e.type === 'stone' ? '#c8c8c8' : '#e05a6a'; g.fillRect(x, y, 1, 1); }
        else if (e) { g.fillStyle = '#2f6b2c'; g.fillRect(x, y, 1, 1); }
      }
    }
    for (const b of s.blds) {
      const ally = isAlly(s, this.me, b.owner);
      if (!ally && !this.mem.has(b.id)) continue;
      const d = BUILDINGS[b.type];
      g.fillStyle = PLAYER_COLORS[s.players[b.owner].color];
      g.fillRect(b.tx!, b.ty!, d.size, d.size);
    }
    for (const u of s.units) {
      if (u.inside) continue;
      if (!isAlly(s, this.me, u.owner) && fog[Math.floor(u.y) * N + Math.floor(u.x)] !== 2) continue;
      g.fillStyle = PLAYER_COLORS[s.players[u.owner].color];
      g.fillRect(u.x - 0.8, u.y - 0.8, 1.6, 1.6);
    }
    // fog
    g.globalAlpha = 1;
    if (this.fog) { g.imageSmoothingEnabled = true; g.drawImage(this.fog, 0, 0); }
    // camera view
    const c = [this.toWorld(0, 0), this.toWorld(this.W, 0), this.toWorld(this.W, this.H - 170), this.toWorld(0, this.H - 170)];
    g.strokeStyle = '#fff'; g.lineWidth = 1.2 / kx;
    g.beginPath(); g.moveTo(c[0][0], c[0][1]); for (const p of c) g.lineTo(p[0], p[1]); g.closePath(); g.stroke();
    // alert pings
    for (const p of pings) {
      const a = 1 - (this.time - p.t) / 3;
      if (a <= 0) continue;
      g.strokeStyle = `rgba(255,60,60,${a})`; g.lineWidth = 1.5 / kx;
      g.beginPath(); g.arc(p.x, p.y, 3 + (1 - a) * 8, 0, 7); g.stroke();
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
  }
  /** minimap pixel -> world */
  miniToWorld(mc: HTMLCanvasElement, px: number, py: number): [number, number] {
    const W = mc.clientWidth, H = mc.clientHeight, N = this.N;
    const a = (px - W / 2) / (W / 2) * N, b = py / (H / 2) * N; // a = x - y, b = x + y
    return [(a + b) / 2, (b - a) / 2];
  }
}

function ally(s: GameState, a: number, b: number) { return isAlly(s, a, b); }
export { TICK_RATE };
