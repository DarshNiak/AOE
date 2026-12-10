// Seeded random map generator. Same seed + settings => same map on every machine.
import { Rng, dsin, dcos } from './rng';
import type { MapType } from './types';

export const T_GRASS = 0, T_DIRT = 1, T_SAND = 2, T_WATER = 3, T_FOREST = 4, T_ROCK = 5;

export interface MapNode { kind: string; x: number; y: number }
export interface MapData { N: number; terrain: Uint8Array; nodes: MapNode[]; starts: { x: number; y: number }[] }

function valueNoise(rng: Rng, N: number, cell: number): Float32Array {
  const g = Math.ceil(N / cell) + 2;
  const lattice = new Float32Array(g * g);
  for (let i = 0; i < lattice.length; i++) lattice[i] = rng.next();
  const out = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const fx = x / cell, fy = y / cell;
      const ix = Math.floor(fx), iy = Math.floor(fy);
      let tx = fx - ix, ty = fy - iy;
      tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
      const a = lattice[iy * g + ix], b = lattice[iy * g + ix + 1];
      const c = lattice[(iy + 1) * g + ix], d = lattice[(iy + 1) * g + ix + 1];
      out[y * N + x] = (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
    }
  }
  return out;
}

function fbm(rng: Rng, N: number, cells: number[]): Float32Array {
  const out = new Float32Array(N * N);
  let total = 0, w = 1;
  for (const c of cells) {
    const n = valueNoise(rng, N, c);
    for (let i = 0; i < out.length; i++) out[i] += n[i] * w;
    total += w; w *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

const SETTINGS: Record<MapType, { water: number; forest: number; rock: number }> = {
  grassland: { water: 0.25, forest: 0.64, rock: 2 },
  forest: { water: 0.2, forest: 0.56, rock: 2 },
  highlands: { water: 0.22, forest: 0.63, rock: 0.74 },
};

export function generateMap(seed: number, N: number, type: MapType, nPlayers: number): MapData {
  const rng = new Rng(seed * 7919 + 17);
  const set = SETTINGS[type];
  const elev = fbm(rng, N, [28, 14, 7]);
  const forest = fbm(rng, N, [14, 7, 3]);
  const detail = fbm(rng, N, [9, 4]);
  const terrain = new Uint8Array(N * N);
  const node = new Int8Array(N * N); // 1 = occupied by node
  const nodes: MapNode[] = [];

  // start positions on a ring
  const starts: { x: number; y: number }[] = [];
  const a0 = rng.next() * Math.PI * 2;
  const ringR = N * (nPlayers <= 2 ? 0.33 : 0.37);
  for (let i = 0; i < nPlayers; i++) {
    const a = a0 + (i * Math.PI * 2) / nPlayers + (rng.next() - 0.5) * 0.25;
    starts.push({ x: Math.floor(N / 2 + dcos(a) * ringR), y: Math.floor(N / 2 + dsin(a) * ringR) });
  }
  const nearStart = (x: number, y: number, r: number) => {
    for (const s of starts) { const dx = x - s.x, dy = y - s.y; if (dx * dx + dy * dy < r * r) return true; }
    return false;
  };

  // base terrain
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x;
    let t = T_GRASS;
    if (detail[i] > 0.6) t = T_DIRT;
    if (elev[i] < set.water && !nearStart(x, y, 12)) t = T_WATER;
    else if (elev[i] > set.rock && !nearStart(x, y, 12)) t = T_ROCK;
    terrain[i] = t;
  }
  // sand shores
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x;
    if (terrain[i] === T_WATER || terrain[i] === T_ROCK) continue;
    let shore = false;
    for (let dy = -1; dy <= 1 && !shore; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < N && yy < N && terrain[yy * N + xx] === T_WATER) { shore = true; break; }
    }
    if (shore) terrain[i] = T_SAND;
  }

  const free = (x: number, y: number) => x >= 1 && y >= 1 && x < N - 1 && y < N - 1 &&
    terrain[y * N + x] !== T_WATER && terrain[y * N + x] !== T_ROCK && !node[y * N + x];
  const inTownArea = (x: number, y: number) => {
    for (const s of starts) if (x >= s.x - 4 && x <= s.x + 3 && y >= s.y - 4 && y <= s.y + 3) return true;
    return false;
  };
  const put = (kind: string, x: number, y: number) => {
    x = Math.floor(x); y = Math.floor(y);
    if (!free(x, y) || inTownArea(x, y)) return false;
    node[y * N + x] = 1; nodes.push({ kind, x, y });
    if (kind === 'tree') terrain[y * N + x] = T_FOREST;
    return true;
  };
  const putNear = (kind: string, x: number, y: number) => {
    for (let r = 0; r < 6; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
      if (put(kind, x + dx, y + dy)) return true;
    }
    return false;
  };
  const blob = (kind: string, cx: number, cy: number, r: number, density: number) => {
    for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
      const dx = x - cx, dy = y - cy;
      if (dx * dx + dy * dy <= r * r && rng.next() < density) put(kind, x, y);
    }
  };
  const cluster = (kind: string, cx: number, cy: number, n: number) => {
    const pts: [number, number][] = [[0, 0], [1, 0], [0, 1], [1, 1], [-1, 0], [0, -1], [2, 1], [1, 2], [-1, 1], [2, 0]];
    let placed = 0;
    for (const [dx, dy] of pts) { if (placed >= n) break; if (put(kind, cx + dx, cy + dy)) placed++; }
    while (placed < n && putNear(kind, cx, cy)) placed++;
  };

  // guaranteed fair starting resources, same layout for everyone
  const base = rng.next() * Math.PI * 2;
  for (const s of starts) {
    // rotate each player's layout with their ring position so everyone gets the same situation
    const b = base + starts.indexOf(s) * (Math.PI * 2) / nPlayers;
    const at = (ang: number, d: number) => [s.x + dcos(b + ang) * d, s.y + dsin(b + ang) * d];
    let [x, y] = at(0, 11); blob('tree', x, y, 3.6, 0.9);
    [x, y] = at(4.6, 13); blob('tree', x, y, 2.4, 0.85);
    [x, y] = at(2.1, 6.5); cluster('berry', Math.floor(x), Math.floor(y), 6);
    [x, y] = at(3.2, 8.5); cluster('gold', Math.floor(x), Math.floor(y), 7);
    [x, y] = at(4.0, 9.5); cluster('stone', Math.floor(x), Math.floor(y), 5);
    for (let k = 0; k < 4; k++) { [x, y] = at(1.0 + k * 0.25, 9 + k); putNear('deer', x, y); }
    [x, y] = at(5.4, 10); putNear('boar', x, y);
    [x, y] = at(0.6, 17); cluster('gold', Math.floor(x), Math.floor(y), 5);
  }

  // contested resources in the middle
  cluster('gold', Math.floor(N / 2), Math.floor(N / 2), 8);
  cluster('stone', Math.floor(N / 2) + 4, Math.floor(N / 2) - 3, 6);
  for (let i = 0; i < nPlayers; i++) {
    const s = starts[i], t = starts[(i + 1) % nPlayers];
    if (nPlayers > 1) cluster('gold', Math.floor((s.x + t.x) / 2 * 0.8 + N / 2 * 0.2), Math.floor((s.y + t.y) / 2 * 0.8 + N / 2 * 0.2), 5);
  }
  const extra = Math.floor((N * N) / 1800);
  for (let i = 0; i < extra; i++) {
    const x = 6 + rng.int(N - 12), y = 6 + rng.int(N - 12);
    if (nearStart(x, y, 18)) continue;
    const r = rng.next();
    if (r < 0.35) cluster('gold', x, y, 4 + rng.int(3));
    else if (r < 0.6) cluster('stone', x, y, 4 + rng.int(2));
    else if (r < 0.85) for (let k = 0; k < 3; k++) putNear('deer', x + rng.int(4), y + rng.int(4));
    else cluster('berry', x, y, 5);
  }

  // keep a free ring around non-tree resources so they stay reachable
  const keepClear = new Uint8Array(N * N);
  for (const n of nodes) if (n.kind !== 'tree') for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    const xx = n.x + dx, yy = n.y + dy; if (xx >= 0 && yy >= 0 && xx < N && yy < N) keepClear[yy * N + xx] = 1;
  }
  // forests from noise + a ring of trees along the map edge
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x;
    const edge = Math.min(x, y, N - 1 - x, N - 1 - y);
    if (nearStart(x, y, 10) || (keepClear[i] && edge >= 3)) continue;
    if (forest[i] > set.forest || (edge < 3 && rng.next() < 0.75)) {
      if (x >= 1 && y >= 1 && x < N - 1 && y < N - 1) put('tree', x, y);
      else if (terrain[i] !== T_WATER) terrain[i] = T_FOREST;
    }
  }

  // connectivity: carve a path from every start to start 0 if blocked
  const passable = (i: number) => terrain[i] !== T_WATER && terrain[i] !== T_ROCK && !node[i];
  const reach = new Uint8Array(N * N);
  const flood = () => {
    reach.fill(0);
    const q: number[] = [starts[0].y * N + starts[0].x]; reach[q[0]] = 1;
    while (q.length) {
      const i = q.pop()!; const x = i % N, y = (i / N) | 0;
      const nb = [i - 1, i + 1, i - N, i + N];
      if (x === 0) nb[0] = -1; if (x === N - 1) nb[1] = -1;
      for (const j of nb) if (j >= 0 && j < N * N && !reach[j] && passable(j)) { reach[j] = 1; q.push(j); }
    }
  };
  flood();
  for (let p = 1; p < starts.length; p++) {
    const s = starts[p];
    if (reach[s.y * N + s.x]) continue;
    let x = s.x, y = s.y; const t = starts[0];
    while (x !== t.x || y !== t.y) {
      for (let dy = 0; dy <= 1; dy++) for (let dx = 0; dx <= 1; dx++) {
        const i = (y + dy) * N + x + dx;
        if (i < 0 || i >= N * N) continue;
        if (terrain[i] === T_WATER || terrain[i] === T_ROCK) terrain[i] = T_SAND;
        if (node[i]) node[i] = 0;
      }
      if (x !== t.x) x += x < t.x ? 1 : -1;
      if (y !== t.y) y += y < t.y ? 1 : -1;
    }
    flood();
  }
  const kept = nodes.filter(n => node[n.y * N + n.x]);
  return { N, terrain, nodes: kept, starts };
}
