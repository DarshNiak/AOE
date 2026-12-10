// Grid A* (8-directional, no corner cutting) with a node budget.
// If the goal can't be reached it returns a path to the closest reachable tile.

let cap = 0;
let gScore: Float32Array, fScore: Float32Array, came: Int32Array, seen: Uint32Array, closed: Uint32Array;
let heap: Int32Array; let heapLen = 0; let gen = 1;

function ensure(n: number) {
  if (cap >= n) return;
  cap = n;
  gScore = new Float32Array(n); fScore = new Float32Array(n); came = new Int32Array(n);
  seen = new Uint32Array(n); closed = new Uint32Array(n); heap = new Int32Array(n * 2);
}
function push(i: number) {
  let k = heapLen++; heap[k] = i;
  while (k > 0) {
    const p = (k - 1) >> 1;
    if (fScore[heap[p]] <= fScore[heap[k]]) break;
    const t = heap[p]; heap[p] = heap[k]; heap[k] = t; k = p;
  }
}
function pop(): number {
  const top = heap[0]; heap[0] = heap[--heapLen];
  let k = 0;
  for (;;) {
    const l = k * 2 + 1, r = l + 1; let m = k;
    if (l < heapLen && fScore[heap[l]] < fScore[heap[m]]) m = l;
    if (r < heapLen && fScore[heap[r]] < fScore[heap[m]]) m = r;
    if (m === k) break;
    const t = heap[m]; heap[m] = heap[k]; heap[k] = t; k = m;
  }
  return top;
}

const SQ2 = 1.41421356;
const DX = [1, -1, 0, 0, 1, 1, -1, -1];
const DY = [0, 0, 1, -1, 1, -1, 1, -1];

/**
 * @param block grid, 0 = passable
 * @param goal  returns true for an acceptable final tile
 * @param hx,hy heuristic target (tile coords)
 */
export function findPath(block: Uint8Array, N: number, sx: number, sy: number,
  goal: (x: number, y: number) => boolean, hx: number, hy: number, maxNodes = 3000): number[] {
  ensure(N * N);
  gen++; if (gen > 4e9) { gen = 1; seen.fill(0); closed.fill(0); }
  heapLen = 0;
  const start = sy * N + sx;
  const h = (x: number, y: number) => { const dx = Math.abs(x - hx), dy = Math.abs(y - hy); return dx > dy ? dx + (SQ2 - 1) * dy : dy + (SQ2 - 1) * dx; };
  gScore[start] = 0; fScore[start] = h(sx, sy); came[start] = -1; seen[start] = gen; push(start);
  let best = start, bestH = fScore[start], expanded = 0, found = -1;
  while (heapLen > 0) {
    const cur = pop();
    if (closed[cur] === gen) continue;
    closed[cur] = gen;
    const cx = cur % N, cy = (cur / N) | 0;
    if (goal(cx, cy)) { found = cur; break; }
    const hc = h(cx, cy);
    if (hc < bestH) { bestH = hc; best = cur; }
    if (++expanded > maxNodes) break;
    for (let d = 0; d < 8; d++) {
      const nx = cx + DX[d], ny = cy + DY[d];
      if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
      const ni = ny * N + nx;
      if (block[ni] !== 0) continue;
      if (d >= 4 && (block[cy * N + nx] !== 0 || block[ny * N + cx] !== 0)) continue;
      if (closed[ni] === gen) continue;
      const g = gScore[cur] + (d >= 4 ? SQ2 : 1);
      if (seen[ni] === gen && g >= gScore[ni]) continue;
      seen[ni] = gen; gScore[ni] = g; came[ni] = cur; fScore[ni] = g + h(nx, ny) * 1.001;
      push(ni);
    }
  }
  let end = found >= 0 ? found : best;
  const path: number[] = [];
  while (end !== start && end >= 0) { path.push(end); end = came[end]; }
  path.reverse();
  return smooth(block, N, sx, sy, path);
}

/** drop waypoints that can be skipped with a straight, unobstructed line */
function smooth(block: Uint8Array, N: number, sx: number, sy: number, path: number[]): number[] {
  if (path.length < 3) return path;
  const out: number[] = [];
  let ax = sx, ay = sy, i = 0;
  while (i < path.length) {
    let j = Math.min(path.length - 1, i + 12);
    for (; j > i; j--) {
      const bx = path[j] % N, by = (path[j] / N) | 0;
      if (lineFree(block, N, ax, ay, bx, by)) break;
    }
    out.push(path[j]);
    ax = path[j] % N; ay = (path[j] / N) | 0;
    i = j + 1;
  }
  return out;
}

function lineFree(block: Uint8Array, N: number, x0: number, y0: number, x1: number, y1: number): boolean {
  const dx = x1 - x0, dy = y1 - y0;
  const steps = Math.max(Math.abs(dx), Math.abs(dy)) * 3;
  if (steps === 0) return true;
  for (let s = 1; s < steps; s++) {
    const fx = x0 + 0.5 + (dx * s) / steps, fy = y0 + 0.5 + (dy * s) / steps;
    // check a small cross around the point so units don't clip corners
    for (const [ox, oy] of [[0, 0], [0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]]) {
      const x = Math.floor(fx + ox), y = Math.floor(fy + oy);
      if (x < 0 || y < 0 || x >= N || y >= N || block[y * N + x] !== 0) {
        if (!(x === x0 && y === y0)) return false;
      }
    }
  }
  return true;
}
