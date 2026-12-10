// Deterministic game simulation. One call to step() = one lockstep turn (100 ms).
// Every client runs exactly the same code with the same commands, so the
// simulation must never read the clock, Math.random, or the DOM.
import {
  BUILDINGS, UNITS, TECHS, NODES, RES, CARRY, TICK_RATE, MAX_POP, START_RES, AGE_REQ,
  FARM_FOOD, FARM_RATE, FARM_RESEED, type Cost, type Res,
} from './data';
import { generateMap, T_WATER, T_ROCK } from './mapgen';
import { findPath } from './path';
import { hashNums } from './rng';
import type { Ent, GameConfig, GameState, Mods, Order, PCmd, Player, Stats, UStat } from './types';
import { aiThink, initAI } from './ai';

const REACH = 0.75;
const GOAL = 0.72;

// ---------------------------------------------------------------- creation
function newMods(): Mods {
  return {
    gather: { tree: 1, berry: 1, deer: 1, boar: 1, gold: 1, stone: 1, farm: 1 },
    carry: 0, villSpeed: 1, atk: {}, armor: {}, parmor: {}, range: 0, bldHp: 1, farmFood: 0,
  };
}
function newStats(): Stats {
  return { gathered: { food: 0, wood: 0, stone: 0, gold: 0 }, kills: 0, lost: 0, razed: 0, trained: 0, techs: 0, ageTimes: [0, 0, 0, 0] };
}

export function createGame(cfg: GameConfig): GameState {
  const N = cfg.mapSize;
  const np = cfg.players.length;
  const map = generateMap(cfg.seed, N, cfg.mapType, np);
  // teammates get neighbouring start positions
  const order = cfg.players.map((p, i) => ({ i, team: p.team === 0 ? 100 + i : p.team })).sort((a, b) => a.team - b.team || a.i - b.i);
  const startOf: number[] = [];
  order.forEach((o, k) => { startOf[o.i] = k; });

  const s: GameState = {
    tick: 0, seed: cfg.seed, rng: cfg.seed ^ 0x5bd1e995, N, cfg,
    terrain: map.terrain, block: new Uint8Array(N * N), resAt: new Int32Array(N * N), bldAt: new Int32Array(N * N),
    ents: new Map(), units: [], blds: [], nextId: 1, players: [], projs: [],
    fog: [], ai: [], events: [], over: false, winners: [],
    peaceTicks: cfg.peaceMinutes * 60 * TICK_RATE,
    endTick: cfg.mode === 'standard' && cfg.timerMinutes > 0 ? cfg.timerMinutes * 60 * TICK_RATE : 0,
    market: { food: 100, wood: 100, stone: 130 },
    lastAlert: cfg.players.map(() => -1000),
  };
  for (let i = 0; i < N * N; i++) if (s.terrain[i] === T_WATER || s.terrain[i] === T_ROCK) s.block[i] = 1;
  const mult = cfg.mode === 'chill' ? 2 : 1;
  for (const n of map.nodes) {
    const e = addEnt(s, { id: 0, k: 2, type: n.kind, owner: -1, x: n.x + 0.5, y: n.y + 0.5, hp: 1, tx: n.x, ty: n.y, amt: NODES[n.kind].amount * mult });
    s.resAt[n.y * N + n.x] = e.id; s.block[n.y * N + n.x] = 3;
  }
  const sr = START_RES[cfg.mode];
  cfg.players.forEach((slot, i) => {
    const st = map.starts[startOf[i]];
    const p: Player = {
      id: i, name: slot.name, color: slot.color, team: slot.team, human: slot.kind === 'human', difficulty: slot.difficulty,
      res: { ...sr }, age: 1, techs: {}, pop: 0, popCap: 0, alive: true, noKeyTicks: 0,
      mods: newMods(), stats: newStats(), sx: st.x, sy: st.y,
    };
    s.players.push(p);
    s.fog.push(new Uint8Array(N * N).fill(cfg.reveal ? 1 : 0));
  });
  for (const p of s.players) {
    const th = placeBuilding(s, 'townhall', p.id, p.sx - 2, p.sy - 2, true);
    const pos = [[-1.5, 2.6], [1.5, 2.6], [2.6, -1]];
    spawnUnit(s, 'villager', p.id, th.x + pos[0][0], th.y + pos[0][1]);
    spawnUnit(s, 'villager', p.id, th.x + pos[1][0], th.y + pos[1][1]);
    spawnUnit(s, 'scout', p.id, th.x + pos[2][0], th.y + pos[2][1]);
    if (!p.human) s.ai.push(initAI(s, p.id));
  }
  updatePop(s);
  updateFog(s);
  return s;
}

// ---------------------------------------------------------------- entities
export function addEnt(s: GameState, e: Ent): Ent {
  e.id = s.nextId++;
  s.ents.set(e.id, e);
  if (e.k === 0) s.units.push(e); else if (e.k === 1) s.blds.push(e);
  return e;
}

export function spawnUnit(s: GameState, type: string, owner: number, x: number, y: number): Ent {
  const st = uStat(s, owner, type);
  return addEnt(s, { id: 0, k: 0, type, owner, x, y, hp: st.hp, ord: { k: 'idle' }, carry: 0, cd: 0, anim: 0, face: 1 });
}

export function placeBuilding(s: GameState, type: string, owner: number, tx: number, ty: number, built: boolean): Ent {
  const d = BUILDINGS[type];
  const e = addEnt(s, {
    id: 0, k: 1, type, owner, x: tx + d.size / 2, y: ty + d.size / 2, tx, ty,
    hp: built ? maxHp(s, owner, type) : 1, built, prog: built ? 1 : 0, queue: [], gar: [], builders: 0, bc: 0,
  });
  if (type === 'farm') e.amt = FARM_FOOD + s.players[owner].mods.farmFood;
  for (let y = ty; y < ty + d.size; y++) for (let x = tx; x < tx + d.size; x++) {
    const i = y * s.N + x;
    s.bldAt[i] = e.id;
    if (!d.walkable) s.block[i] = 2;
  }
  if (!d.walkable) {
    // push units out of the footprint
    for (const u of s.units) {
      if (u.inside || u.dead) continue;
      const ux = Math.floor(u.x), uy = Math.floor(u.y);
      if (ux >= tx && uy >= ty && ux < tx + d.size && uy < ty + d.size) {
        const f = freeTileNear(s, ux, uy, 8);
        if (f >= 0) { u.x = (f % s.N) + 0.5; u.y = Math.floor(f / s.N) + 0.5; u.path = undefined; }
      }
    }
  }
  return e;
}

function freeTileNear(s: GameState, x: number, y: number, maxR: number): number {
  const N = s.N;
  for (let r = 0; r <= maxR; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
    const xx = x + dx, yy = y + dy;
    if (xx < 0 || yy < 0 || xx >= N || yy >= N) continue;
    if (s.block[yy * N + xx] === 0) return yy * N + xx;
  }
  return -1;
}

function kill(s: GameState, e: Ent, by: number) {
  if (e.dead) return;
  e.dead = true; e.hp = 0;
  const N = s.N;
  if (e.k === 0) {
    if (e.inside) {
      const b = s.ents.get(e.inside);
      if (b && b.gar) b.gar = b.gar.filter(id => id !== e.id);
    }
    s.events.push({ e: 'die', x: e.x, y: e.y, p: e.owner, type: e.type, id: e.id });
    if (e.owner >= 0) s.players[e.owner].stats.lost++;
    if (by >= 0 && by !== e.owner) s.players[by].stats.kills++;
  } else if (e.k === 1) {
    const d = BUILDINGS[e.type];
    for (let y = e.ty!; y < e.ty! + d.size; y++) for (let x = e.tx!; x < e.tx! + d.size; x++) {
      const i = y * N + x;
      if (s.bldAt[i] === e.id) { s.bldAt[i] = 0; if (s.block[i] === 2) s.block[i] = 0; }
    }
    // eject garrison
    for (const id of e.gar || []) {
      const u = s.ents.get(id);
      if (u) { u.inside = undefined; const f = freeTileNear(s, Math.floor(e.x), Math.floor(e.y), 6); if (f >= 0) { u.x = f % N + 0.5; u.y = Math.floor(f / N) + 0.5; } }
    }
    e.gar = [];
    // refund queue
    if (e.owner >= 0) for (const q of e.queue || []) refund(s, e.owner, q.kind === 'unit' ? UNITS[q.id].cost : TECHS[q.id].cost);
    s.events.push({ e: 'die', x: e.x, y: e.y, p: e.owner, type: e.type, id: e.id });
    if (by >= 0 && by !== e.owner) s.players[by].stats.razed++;
  } else {
    const i = e.ty! * N + e.tx!;
    s.resAt[i] = 0; s.block[i] = 0;
    s.ents.delete(e.id);
  }
}

// ---------------------------------------------------------------- stats
export function uStat(s: GameState, p: number, type: string): UStat {
  if (!s.cache) s.cache = new Map();
  const key = p + ':' + type;
  const c = s.cache.get(key);
  if (c) return c;
  const d = UNITS[type];
  const pl = s.players[p];
  const up = d.upgrade && pl && pl.techs[d.upgrade.tech] ? d.upgrade : undefined;
  const m = pl ? pl.mods : newMods();
  const st: UStat = {
    name: up ? up.name : d.name,
    hp: up?.hp ?? d.hp, atk: (up?.atk ?? d.atk) + (m.atk[d.cls] || 0),
    range: (up?.range ?? d.range) + (d.proj === 'arrow' && d.range > 0 ? m.range : 0), minRange: d.minRange || 0,
    reload: d.reload, armor: (up?.armor ?? d.armor) + (m.armor[d.cls] || 0), parmor: (up?.parmor ?? d.parmor) + (m.parmor[d.cls] || 0),
    speed: d.speed * (d.cls === 'villager' ? m.villSpeed : 1), los: d.los, bonus: up?.bonus ?? d.bonus ?? {},
  };
  s.cache.set(key, st);
  return st;
}
export function maxHp(s: GameState, p: number, type: string): number {
  return Math.floor(BUILDINGS[type].hp * (p >= 0 ? s.players[p].mods.bldHp : 1));
}
export function entMaxHp(s: GameState, e: Ent): number {
  if (e.k === 0) return uStat(s, e.owner, e.type).hp;
  if (e.k === 1) return maxHp(s, e.owner, e.type);
  return 1;
}
function tags(e: Ent): string[] {
  if (e.k === 1) return ['building'];
  if (e.type === 'spearman') return ['infantry', 'spear'];
  return [UNITS[e.type].cls];
}
export function isEnemy(s: GameState, a: number, b: number): boolean {
  if (a < 0 || b < 0 || a === b) return false;
  const ta = s.players[a].team, tb = s.players[b].team;
  return ta === 0 || ta !== tb;
}
export function isAlly(s: GameState, a: number, b: number): boolean {
  return a === b || (a >= 0 && b >= 0 && s.players[a].team !== 0 && s.players[a].team === s.players[b].team);
}
function canHit(s: GameState, a: number, b: number) { return isEnemy(s, a, b) && s.tick >= s.peaceTicks; }

export function size(e: Ent): number { return e.k === 1 ? BUILDINGS[e.type].size : e.k === 2 ? 1 : 0; }
export function rectDist(px: number, py: number, e: Ent): number {
  const h = size(e) / 2;
  const dx = Math.max(Math.abs(px - e.x) - h, 0), dy = Math.max(Math.abs(py - e.y) - h, 0);
  return Math.sqrt(dx * dx + dy * dy);
}

// ---------------------------------------------------------------- economy helpers
export function canAfford(p: Player, c: Cost, n = 1): boolean {
  for (const r of RES) if ((c[r] || 0) * n > p.res[r] + 1e-9) return false;
  return true;
}
function pay(s: GameState, pi: number, c: Cost) { const p = s.players[pi]; for (const r of RES) p.res[r] -= c[r] || 0; }
function refund(s: GameState, pi: number, c: Cost) { const p = s.players[pi]; for (const r of RES) p.res[r] += c[r] || 0; }

export function nodeKind(e: Ent): string { return e.k === 1 ? 'farm' : e.type; }
export function nodeRes(e: Ent): Res { return e.k === 1 ? 'food' : NODES[e.type].res; }

export function canPlace(s: GameState, p: number, type: string, tx: number, ty: number): boolean {
  const d = BUILDINGS[type];
  const N = s.N;
  if (tx < 0 || ty < 0 || tx + d.size > N || ty + d.size > N) return false;
  for (let y = ty; y < ty + d.size; y++) for (let x = tx; x < tx + d.size; x++) {
    const i = y * N + x;
    if (s.block[i] !== 0 || s.bldAt[i] !== 0) return false;
    if (s.fog[p][i] === 0) return false;
  }
  return true;
}

export function techState(s: GameState, p: number, id: string): 'done' | 'queued' | 'locked' | 'ok' {
  const pl = s.players[p];
  const t = TECHS[id];
  if (pl.techs[id]) return 'done';
  for (const b of s.blds) if (b.owner === p && !b.dead && b.queue!.some(q => q.kind === 'tech' && q.id === id)) return 'queued';
  if (id === 'age2' && pl.age >= 2) return 'done';
  if (id === 'age3' && pl.age >= 3) return 'done';
  if (pl.age < t.age) return 'locked';
  if (t.req && !pl.techs[t.req]) return 'locked';
  if (id === 'age3' && pl.age < 2) return 'locked';
  return 'ok';
}
/** returns what's missing for an age-up, or '' */
export function ageReqMissing(s: GameState, p: number, id: string): string {
  const need = id === 'age2' ? AGE_REQ[2] : id === 'age3' ? AGE_REQ[3] : null;
  if (!need) return '';
  const have = new Set<string>();
  for (const b of s.blds) if (b.owner === p && b.built && !b.dead && need.includes(b.type)) have.add(b.type);
  return have.size >= 2 ? '' : `Needs 2 different of: ${need.map(n => BUILDINGS[n].name).join(', ')}`;
}

function applyTech(s: GameState, p: number, id: string) {
  const pl = s.players[p];
  const m = pl.mods;
  pl.techs[id] = true; pl.stats.techs++;
  s.cache?.clear();
  const add = (o: Record<string, number>, k: string, v: number) => { o[k] = (o[k] || 0) + v; };
  switch (id) {
    case 'age2': pl.age = 2; pl.stats.ageTimes[2] = s.tick; s.events.push({ e: 'age', p, text: `${pl.name} advanced to the Township Age` }); break;
    case 'age3': pl.age = 3; pl.stats.ageTimes[3] = s.tick; s.events.push({ e: 'age', p, text: `${pl.name} advanced to the Kingdom Age` }); break;
    case 'wheelbarrow': m.carry += 4; m.villSpeed *= 1.1; break;
    case 'masonry': {
      m.bldHp *= 1.2;
      for (const b of s.blds) if (b.owner === p && b.built) b.hp = Math.floor(b.hp * 1.2);
      break;
    }
    case 'axe': m.gather.tree *= 1.2; break;
    case 'goldmining': m.gather.gold *= 1.2; break;
    case 'stonemining': m.gather.stone *= 1.2; break;
    case 'plough': m.gather.farm *= 1.2; m.farmFood += 75; break;
    case 'forging': case 'ironcasting': add(m.atk, 'infantry', 1); add(m.atk, 'cavalry', 1); break;
    case 'fletching': case 'bodkin': add(m.atk, 'archer', 1); m.range += 1; break;
    case 'scalemail': case 'chainmail': add(m.armor, 'infantry', 1); add(m.parmor, 'infantry', 1); break;
    case 'barding': add(m.armor, 'cavalry', 1); add(m.parmor, 'cavalry', 1); break;
  }
  // unit-line upgrades heal existing units by the HP difference
  for (const ud of Object.values(UNITS)) {
    if (ud.upgrade && ud.upgrade.tech === id && ud.upgrade.hp) {
      const diff = ud.upgrade.hp - ud.hp;
      for (const u of s.units) if (u.owner === p && u.type === ud.id && !u.dead) u.hp += diff;
    }
  }
  s.events.push({ e: 'tech', p, type: id });
}

// ---------------------------------------------------------------- commands
export function applyCmd(s: GameState, c: PCmd) {
  const p = c.p;
  const pl = s.players[p];
  if (!pl || !pl.alive || s.over) return;
  const own = (ids: number[]) => ids.map(id => s.ents.get(id)).filter((e): e is Ent => !!e && e.owner === p && !e.dead && e.k === 0 && !e.inside).sort((a, b) => a.id - b.id);
  const bld = (id: number) => { const b = s.ents.get(id); return b && b.k === 1 && b.owner === p && !b.dead ? b : undefined; };
  switch (c.t) {
    case 'move': {
      const us = own(c.ids);
      const n = us.length, cols = Math.ceil(Math.sqrt(n));
      us.forEach((u, k) => {
        const ox = n > 1 ? ((k % cols) - (cols - 1) / 2) * 0.9 : 0;
        const oy = n > 1 ? (Math.floor(k / cols) - (Math.ceil(n / cols) - 1) / 2) * 0.9 : 0;
        setOrder(u, { k: 'move', x: c.x + ox, y: c.y + oy, am: c.am });
      });
      break;
    }
    case 'gather': {
      const t = s.ents.get(c.target);
      if (!t || t.dead) return;
      for (const u of own(c.ids)) {
        if (u.type === 'villager' && (t.k === 2 || (t.type === 'farm' && t.owner === p && t.built))) setOrder(u, { k: 'gather', t: t.id, st: 0, rk: nodeKind(t) });
        else setOrder(u, { k: 'move', x: t.x, y: t.y });
      }
      break;
    }
    case 'attack': {
      const t = s.ents.get(c.target);
      if (!t || t.dead || !isEnemy(s, p, t.owner)) return;
      for (const u of own(c.ids)) if (UNITS[u.type].atk > 0) setOrder(u, { k: 'attack', t: t.id });
      break;
    }
    case 'build': {
      const d = BUILDINGS[c.type];
      if (!d || d.age > pl.age || !canAfford(pl, d.cost) || !canPlace(s, p, c.type, c.x, c.y)) return;
      pay(s, p, d.cost);
      const b = placeBuilding(s, c.type, p, c.x, c.y, false);
      for (const u of own(c.ids)) if (u.type === 'villager') setOrder(u, { k: 'build', t: b.id });
      break;
    }
    case 'wall': {
      const d = BUILDINGS[c.type];
      if (!d || !d.wall || d.age > pl.age) return;
      let x = c.x0, y = c.y0; let first: Ent | undefined;
      for (let guard = 0; guard < 80; guard++) {
        if (canAfford(pl, d.cost) && canPlace(s, p, c.type, x, y)) {
          pay(s, p, d.cost);
          const b = placeBuilding(s, c.type, p, x, y, false);
          if (!first) first = b;
        }
        if (x === c.x1 && y === c.y1) break;
        // staircase line (4-connected) so walls have no diagonal gaps
        const dx = c.x1 - x, dy = c.y1 - y;
        if (Math.abs(dx) >= Math.abs(dy)) x += Math.sign(dx); else y += Math.sign(dy);
      }
      if (first) for (const u of own(c.ids)) if (u.type === 'villager') setOrder(u, { k: 'build', t: first.id });
      break;
    }
    case 'repair': {
      const t = bld(c.target);
      if (!t) return;
      for (const u of own(c.ids)) if (u.type === 'villager') setOrder(u, { k: 'build', t: t.id });
      break;
    }
    case 'garrison': {
      const t = s.ents.get(c.target);
      if (!t || t.dead || t.k !== 1 || !isAlly(s, p, t.owner) || !BUILDINGS[t.type].garrison || !t.built) return;
      for (const u of own(c.ids)) setOrder(u, { k: 'garrison', t: t.id });
      break;
    }
    case 'ungarrison': { const b = bld(c.bld); if (b) ungarrison(s, b); break; }
    case 'train': {
      const b = bld(c.bld); const d = UNITS[c.type];
      if (!b || !b.built || !d || !BUILDINGS[b.type].trains?.includes(c.type) || d.age > pl.age) return;
      const n = Math.min(c.n || 1, 10 - b.queue!.length);
      for (let k = 0; k < n; k++) {
        if (!canAfford(pl, d.cost)) break;
        pay(s, p, d.cost); b.queue!.push({ kind: 'unit', id: c.type, t: 0 });
      }
      break;
    }
    case 'research': {
      const b = bld(c.bld); const t = TECHS[c.tech];
      if (!b || !b.built || !t || t.at !== b.type || b.queue!.length >= 10) return;
      if (techState(s, p, c.tech) !== 'ok' || ageReqMissing(s, p, c.tech) || !canAfford(pl, t.cost)) return;
      pay(s, p, t.cost); b.queue!.push({ kind: 'tech', id: c.tech, t: 0 });
      break;
    }
    case 'cancel': {
      const b = bld(c.bld);
      if (!b || !b.queue![c.i]) return;
      const q = b.queue![c.i];
      refund(s, p, q.kind === 'unit' ? UNITS[q.id].cost : TECHS[q.id].cost);
      b.queue!.splice(c.i, 1);
      break;
    }
    case 'rally': { const b = bld(c.bld); if (b) b.rally = { x: c.x, y: c.y, t: c.target }; break; }
    case 'stop': for (const u of own(c.ids)) setOrder(u, { k: 'idle' }); break;
    case 'delete': {
      for (const id of c.ids) { const e = s.ents.get(id); if (e && e.owner === p && !e.dead) kill(s, e, -1); }
      break;
    }
    case 'bell': {
      if (c.on) {
        for (const u of s.units) {
          if (u.owner !== p || u.dead || u.inside || u.type !== 'villager') continue;
          let best: Ent | undefined, bd = 1e9;
          for (const b of s.blds) {
            if (b.owner !== p || b.dead || !b.built) continue;
            const cap = BUILDINGS[b.type].garrison || 0;
            if (cap <= (b.gar!.length + countHeading(s, b.id))) continue;
            const dd = rectDist(u.x, u.y, b);
            if (dd < bd) { bd = dd; best = b; }
          }
          if (best) { u.po = u.ord; setOrder(u, { k: 'garrison', t: best.id }); }
        }
      } else {
        for (const b of s.blds) if (b.owner === p && b.gar && b.gar.length) ungarrison(s, b, true);
      }
      break;
    }
    case 'market': {
      if (!s.blds.some(b => b.owner === p && b.type === 'market' && b.built && !b.dead) || c.res === 'gold') return;
      const price = s.market[c.res];
      if (c.buy) {
        const cost = Math.round(price * 1.3);
        if (pl.res.gold < cost) return;
        pl.res.gold -= cost; pl.res[c.res] += 100; s.market[c.res] = Math.min(300, price + 5);
      } else {
        if (pl.res[c.res] < 100) return;
        pl.res[c.res] -= 100; pl.res.gold += Math.round(price * 0.7); s.market[c.res] = Math.max(20, price - 5);
      }
      break;
    }
    case 'resign': pl.resigned = true; break;
  }
}

function countHeading(s: GameState, bid: number): number {
  let n = 0;
  for (const u of s.units) if (!u.dead && u.ord && u.ord.k === 'garrison' && u.ord.t === bid) n++;
  return n;
}

function ungarrison(s: GameState, b: Ent, restore = false) {
  for (const id of b.gar || []) {
    const u = s.ents.get(id);
    if (!u) continue;
    u.inside = undefined;
    const f = spawnTile(s, b);
    if (f >= 0) { u.x = f % s.N + 0.5; u.y = Math.floor(f / s.N) + 0.5; }
    if (restore && u.po) { setOrder(u, u.po); u.po = undefined; }
    else if (b.rally) setOrder(u, { k: 'move', x: b.rally.x, y: b.rally.y });
  }
  b.gar = [];
}

export function setOrder(u: Ent, o: Order) {
  u.ord = o; u.path = undefined; u.pt = undefined; u.stuck = 0;
}

// ---------------------------------------------------------------- movement
function walkable(s: GameState, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= s.N || y >= s.N) return false;
  return s.block[Math.floor(y) * s.N + Math.floor(x)] === 0;
}

function pathTo(s: GameState, u: Ent, goal: (x: number, y: number) => boolean, hx: number, hy: number, budget = 2500) {
  u.path = findPath(s.block, s.N, Math.floor(u.x), Math.floor(u.y), goal, Math.floor(hx), Math.floor(hy), budget);
  u.pi = 0; u.stuck = 0;
}

/** walk along the path; returns true when the path is finished */
function followPath(s: GameState, u: Ent, speed: number, fx?: number, fy?: number): boolean {
  if (!u.path) return true;
  let step = speed / TICK_RATE;
  while (step > 0) {
    let tx: number, ty: number;
    if (u.pi! < u.path.length) { const t = u.path[u.pi!]; tx = (t % s.N) + 0.5; ty = Math.floor(t / s.N) + 0.5; }
    else if (fx !== undefined && fy !== undefined && walkable(s, fx, fy)) { tx = fx; ty = fy; }
    else return true;
    const dx = tx - u.x, dy = ty - u.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < 1e-6) { if (u.pi! < u.path.length) { u.pi!++; continue; } return true; }
    if (Math.abs(dx) > 0.01) u.face = dx - dy > 0 ? 1 : -1; // screen-space facing (iso)
    u.anim = 1;
    if (d <= step) {
      u.x = tx; u.y = ty; step -= d;
      if (u.pi! < u.path.length) u.pi!++; else return true;
    } else { u.x += (dx / d) * step; u.y += (dy / d) * step; step = 0; }
  }
  return false;
}

/** move toward an entity until within range. Returns true when in range. */
function approach(s: GameState, u: Ent, t: Ent, range: number, speed: number): boolean {
  const reach = range + (t.k === 0 ? 0.6 : REACH);
  if (rectDist(u.x, u.y, t) <= reach) { u.path = undefined; return true; }
  const moved = u.gx === undefined || Math.abs(u.gx - t.x) + Math.abs(u.gy! - t.y) > 1.5;
  if (!u.path || u.pt !== t.id || (moved && s.tick % 5 === u.id % 5) || (u.stuck || 0) > 15) {
    const g = range + GOAL;
    const stuckLong = (u.stuck || 0) > 15;
    pathTo(s, u, (x, y) => rectDist(x + 0.5, y + 0.5, t) <= g, t.x, t.y, stuckLong ? 6000 : 2500);
    u.pt = t.id; u.gx = t.x; u.gy = t.y;
    if (stuckLong) u.stuck = -30;
  }
  const lx = u.x, ly = u.y;
  // final approach: step straight toward the target
  const done = followPath(s, u, speed, t.k === 0 ? t.x : undefined, t.k === 0 ? t.y : undefined);
  if (done && u.path) {
    // path exhausted but not in range: walk straight if possible
    const dx = t.x - u.x, dy = t.y - u.y, d = Math.sqrt(dx * dx + dy * dy);
    const st = speed / TICK_RATE;
    if (d > 0.01) {
      const nx = u.x + (dx / d) * st, ny = u.y + (dy / d) * st;
      if (walkable(s, nx, ny) || t.type === 'farm') { u.x = nx; u.y = ny; u.anim = 1; }
    }
  }
  if (Math.abs(lx - u.x) + Math.abs(ly - u.y) < 0.01) u.stuck = (u.stuck || 0) + 1; else if ((u.stuck || 0) > 0) u.stuck = 0; else u.stuck = (u.stuck || 0) + 1;
  return rectDist(u.x, u.y, t) <= reach;
}

// ---------------------------------------------------------------- spatial hash
const CELL = 4;
function buildGrid(s: GameState): Ent[][] {
  const w = Math.ceil(s.N / CELL);
  const g: Ent[][] = new Array(w * w);
  for (let i = 0; i < g.length; i++) g[i] = [];
  for (const u of s.units) {
    if (u.dead || u.inside) continue;
    const cx = Math.min(w - 1, Math.max(0, Math.floor(u.x / CELL))), cy = Math.min(w - 1, Math.max(0, Math.floor(u.y / CELL)));
    g[cy * w + cx].push(u);
  }
  return g;
}
let grid: Ent[][] = [];

function nearestEnemyUnit(s: GameState, x: number, y: number, p: number, r: number, filter?: (e: Ent) => boolean): Ent | undefined {
  const w = Math.ceil(s.N / CELL);
  const c0x = Math.max(0, Math.floor((x - r) / CELL)), c1x = Math.min(w - 1, Math.floor((x + r) / CELL));
  const c0y = Math.max(0, Math.floor((y - r) / CELL)), c1y = Math.min(w - 1, Math.floor((y + r) / CELL));
  let best: Ent | undefined, bd = r * r, bestScore = 1e9;
  for (let cy = c0y; cy <= c1y; cy++) for (let cx = c0x; cx <= c1x; cx++) {
    for (const e of grid[cy * w + cx]) {
      if (e.dead || !canHit(s, p, e.owner)) continue;
      if (filter && !filter(e)) continue;
      const dx = e.x - x, dy = e.y - y, d = dx * dx + dy * dy;
      if (d > bd) continue;
      const score = d + (e.type === 'villager' ? 4 : 0); // slight preference for soldiers
      if (score < bestScore || (score === bestScore && best && e.id < best.id)) { bestScore = score; best = e; }
    }
  }
  return best;
}
function nearestEnemyBld(s: GameState, x: number, y: number, p: number, r: number): Ent | undefined {
  let best: Ent | undefined, bd = r;
  for (const b of s.blds) {
    if (b.dead || !canHit(s, p, b.owner)) continue;
    const d = rectDist(x, y, b);
    if (d < bd) { bd = d; best = b; }
  }
  return best;
}

// ---------------------------------------------------------------- unit systems
export function findNode(s: GameState, x: number, y: number, kind: string, r: number, p: number, exclude = 0, crowd?: Map<number, number>, maxCrowd = 99): Ent | undefined {
  if (kind === 'farm') {
    let best: Ent | undefined, bd = r;
    for (const b of s.blds) {
      if (b.type !== 'farm' || b.owner !== p || !b.built || b.dead) continue;
      if (b.farmer && s.ents.get(b.farmer) && !s.ents.get(b.farmer)!.dead) continue;
      const d = rectDist(x, y, b); if (d < bd) { bd = d; best = b; }
    }
    return best;
  }
  const N = s.N, cx = Math.floor(x), cy = Math.floor(y);
  const same = (k: string) => k === kind || (kind === 'deer' && k === 'boar') || (kind === 'boar' && k === 'deer');
  for (let rr = 0; rr <= r; rr++) {
    let best: Ent | undefined, bd = 1e9;
    for (let dy = -rr; dy <= rr; dy++) for (let dx = -rr; dx <= rr; dx++) {
      if (Math.abs(dx) !== rr && Math.abs(dy) !== rr) continue;
      const xx = cx + dx, yy = cy + dy;
      if (xx < 0 || yy < 0 || xx >= N || yy >= N) continue;
      const id = s.resAt[yy * N + xx];
      if (!id) continue;
      const e = s.ents.get(id)!;
      if (!same(e.type) || e.id === exclude) continue;
      if (crowd && (crowd.get(e.id) || 0) >= maxCrowd) continue;
      const d = (e.x - x) * (e.x - x) + (e.y - y) * (e.y - y);
      if (d < bd) { bd = d; best = e; }
    }
    if (best) return best;
  }
  return undefined;
}

function nearestDrop(s: GameState, u: Ent, res: Res): Ent | undefined {
  let best: Ent | undefined, bd = 1e9;
  for (const b of s.blds) {
    if (b.owner !== u.owner || !b.built || b.dead) continue;
    const d = BUILDINGS[b.type].drop;
    if (!d || !d.includes(res)) continue;
    const dd = rectDist(u.x, u.y, b);
    if (dd < bd) { bd = dd; best = b; }
  }
  return best;
}

function afterBuild(s: GameState, u: Ent, b: Ent) {
  const kind = b.type === 'lumbercamp' ? 'tree' : b.type === 'miningcamp' ? 'gold' : b.type === 'mill' ? 'berry' : '';
  if (b.type === 'farm') { setOrder(u, { k: 'gather', t: b.id, st: 0, rk: 'farm' }); return; }
  // help on another foundation nearby (walls, houses)
  let next: Ent | undefined, bd = 10;
  for (const o of s.blds) {
    if (o.owner !== u.owner || o.built || o.dead) continue;
    const d = rectDist(u.x, u.y, o); if (d < bd) { bd = d; next = o; }
  }
  if (next) { setOrder(u, { k: 'build', t: next.id }); return; }
  if (kind) {
    let n = findNode(s, b.x, b.y, kind, 10, u.owner);
    if (kind === 'gold') { const st = findNode(s, b.x, b.y, 'stone', 10, u.owner); if (st && (!n || rectDist(b.x, b.y, st) < rectDist(b.x, b.y, n))) n = st; }
    if (kind === 'berry' && !n) n = findNode(s, b.x, b.y, 'deer', 10, u.owner);
    if (n) { setOrder(u, { k: 'gather', t: n.id, st: 0, rk: n.type }); return; }
  }
  setOrder(u, { k: 'idle' });
}

function updateUnit(s: GameState, u: Ent) {
  const st = uStat(s, u.owner, u.type);
  const o = u.ord!;
  const pl = s.players[u.owner];
  u.anim = 0;
  if (u.cd! > 0) u.cd!--;
  const military = u.type !== 'villager';

  // auto-acquire targets
  if (military && st.atk > 0 && (o.k === 'idle' || (o.k === 'move' && o.am)) && (s.tick + u.id) % 4 === 0 && s.tick >= s.peaceTicks) {
    let t = nearestEnemyUnit(s, u.x, u.y, u.owner, st.los, u.type === 'ram' ? () => false : undefined);
    if (!t && (o.am || u.type === 'ram' || o.k === 'idle')) t = nearestEnemyBld(s, u.x, u.y, u.owner, o.am || u.type === 'ram' ? st.los : Math.min(st.los, st.range + 1.5));
    if (t) { const back = o.k === 'move' ? { x: o.x, y: o.y } : { x: u.x, y: u.y }; u.ord = { k: 'attack', t: t.id, x: back.x, y: back.y, am: o.k === 'move' || o.k === 'idle' }; u.path = undefined; return; }
  }

  switch (o.k) {
    case 'idle': return;
    case 'move': {
      if (!u.path) {
        const tx = Math.floor(o.x!), ty = Math.floor(o.y!);
        pathTo(s, u, (x, y) => (x === tx && y === ty) || (s.block[ty * s.N + tx] !== 0 && Math.abs(x - tx) <= 1 && Math.abs(y - ty) <= 1), tx, ty, 4000);
      }
      const lx = u.x, ly = u.y;
      if (followPath(s, u, st.speed, o.x, o.y)) { setOrder(u, { k: 'idle' }); return; }
      if (Math.abs(lx - u.x) + Math.abs(ly - u.y) < 0.005) { u.stuck = (u.stuck || 0) + 1; if (u.stuck > 25) setOrder(u, { k: 'idle' }); }
      return;
    }
    case 'attack': {
      const t = s.ents.get(o.t!);
      if (!t || t.dead || t.inside || !isEnemy(s, u.owner, t.owner)) {
        if (o.am) setOrder(u, { k: 'move', x: o.x, y: o.y, am: true }); else setOrder(u, { k: 'idle' });
        if (o.am && Math.abs(u.x - o.x!) + Math.abs(u.y - o.y!) < 1.5) setOrder(u, { k: 'idle' });
        return;
      }
      // give up chasing far away targets when auto-acquired
      if (o.am && t.k === 0 && rectDist(u.x, u.y, t) > st.los + 4) { setOrder(u, { k: 'move', x: o.x, y: o.y, am: true }); return; }
      if (st.range > 0 && st.minRange > 0 && rectDist(u.x, u.y, t) < st.minRange) { setOrder(u, { k: 'idle' }); return; }
      if (approach(s, u, t, st.range, st.speed)) {
        u.anim = 3; u.face = (t.x - u.x) - (t.y - u.y) >= 0 ? 1 : -1;
        if (u.cd! <= 0 && s.tick >= s.peaceTicks) {
          u.cd = Math.round(st.reload * TICK_RATE);
          const d = UNITS[u.type];
          if (d.proj) fire(s, u.owner, u.id, u.x, u.y, t, st.atk, d.proj, st.bonus, d.splash);
          else damage(s, u.owner, t, st.atk, true, st.bonus);
        }
      } else if ((u.stuck || 0) > 60) setOrder(u, { k: 'idle' });
      return;
    }
    case 'garrison': {
      const b = s.ents.get(o.t!);
      if (!b || b.dead) { setOrder(u, { k: 'idle' }); return; }
      if (approach(s, u, b, 0, st.speed)) {
        const cap = BUILDINGS[b.type].garrison || 0;
        if (b.gar!.length < cap) { b.gar!.push(u.id); u.inside = b.id; u.x = b.x; u.y = b.y; u.path = undefined; u.ord = { k: 'idle' }; }
        else setOrder(u, { k: 'idle' });
      }
      return;
    }
    case 'build': {
      const b = s.ents.get(o.t!);
      if (!b || b.dead || b.owner !== u.owner) { setOrder(u, { k: 'idle' }); return; }
      const mh = maxHp(s, u.owner, b.type);
      if (b.built && b.hp >= mh) { afterBuild(s, u, b); return; }
      if (!approach(s, u, b, 0, st.speed)) { if ((u.stuck || 0) > 80) setOrder(u, { k: 'idle' }); return; }
      u.anim = 2; u.face = (b.x - u.x) - (b.y - u.y) >= 0 ? 1 : -1;
      const d = BUILDINGS[b.type];
      b.builders = (b.builders || 0) + 1;
      const n = Math.max(1, b.bc || 1);
      if (!b.built) {
        const rate = 3 / (n + 2) / (d.time * TICK_RATE);
        b.prog = Math.min(1, b.prog! + rate);
        b.hp = Math.min(mh, b.hp + mh * rate);
        if (s.tick % 6 === u.id % 6) s.events.push({ e: 'chop', x: b.x, y: b.y, type: 'build', p: u.owner });
        if (b.prog >= 1 - 1e-9) {
          b.built = true; b.prog = 1;
          s.events.push({ e: 'built', x: b.x, y: b.y, p: u.owner, type: b.type, id: b.id });
          updatePop(s);
          afterBuild(s, u, b);
        }
      } else {
        b.hp = Math.min(mh, b.hp + mh / (d.time * 2 * TICK_RATE) / n * 2);
      }
      return;
    }
    case 'gather': {
      let t = s.ents.get(o.t!);
      const cap = CARRY + pl.mods.carry;
      if (o.st === 0) {
        if (!t || t.dead || (t.k === 1 && (t.owner !== u.owner || !t.built))) {
          const n = findNode(s, o.x ?? u.x, o.y ?? u.y, o.rk!, 10, u.owner);
          if (n) { o.t = n.id; u.path = undefined; t = n; }
          else if (u.carry! > 0) { o.st = 1; return; }
          else { setOrder(u, { k: 'idle' }); return; }
        }
        if (t.k === 1 && t.farmer && t.farmer !== u.id) {
          const f = s.ents.get(t.farmer);
          if (f && !f.dead && f.ord?.k === 'gather' && f.ord.t === t.id) {
            const n = findNode(s, u.x, u.y, 'farm', 12, u.owner);
            if (n) { o.t = n.id; u.path = undefined; } else setOrder(u, { k: 'idle' });
            return;
          }
        }
        const res = nodeRes(t);
        if (u.carry! > 0 && u.carryRes !== res) u.carry = 0;
        u.carryRes = res;
        if (!approach(s, u, t, t.k === 2 ? 0.25 : 0, st.speed)) {
          // crowded node: after a short wait, move on to a neighbouring one
          if (rectDist(u.x, u.y, t) < 2.5) u.wt = (u.wt || 0) + 1;
          if ((u.wt || 0) > 25 && t.k === 2) {
            u.wt = 0;
            const n = findNode(s, u.x, u.y, o.rk!, 8, u.owner, t.id);
            if (n) { o.t = n.id; u.path = undefined; }
            else if (u.carry! > 0) o.st = 1;
            else setOrder(u, { k: 'idle' });
            return;
          }
          if ((u.stuck || 0) > 60) {
            // can't reach: try another node
            const n = findNode(s, t.x + 3, t.y + 3, o.rk!, 8, u.owner);
            if (n && n.id !== t.id) { o.t = n.id; u.path = undefined; u.stuck = 0; } else setOrder(u, { k: 'idle' });
          }
          return;
        }
        u.wt = 0;
        if (t.k === 1) {
          t.farmer = u.id;
          // farmers wander toward the middle of their field
          const dx = t.x - u.x, dy = t.y - u.y, dd = Math.sqrt(dx * dx + dy * dy);
          if (dd > 0.6) { u.x += dx / dd * 0.06; u.y += dy / dd * 0.06; }
        }
        o.x = t.x; o.y = t.y;
        u.anim = 2; u.face = (t.x - u.x) - (t.y - u.y) >= 0 ? 1 : -1;
        const rate = (t.k === 1 ? FARM_RATE : NODES[t.type].rate) * pl.mods.gather[nodeKind(t)] / TICK_RATE;
        const amt = Math.min(rate, t.amt!, cap - u.carry!);
        u.carry! += amt; t.amt! -= amt;
        if (s.tick % 8 === u.id % 8) s.events.push({ e: t.type === 'tree' ? 'chop' : 'mine', x: t.x, y: t.y, type: t.type, p: u.owner });
        if (t.amt! <= 1e-9) {
          if (t.k === 2) kill(s, t, -1);
          else {
            // farm exhausted: re-seed if affordable
            if (canAfford(pl, FARM_RESEED)) { pay(s, u.owner, FARM_RESEED); t.amt = FARM_FOOD + pl.mods.farmFood; }
            else { kill(s, t, -1); s.events.push({ e: 'msg', p: u.owner, text: 'A farm ran out and there was no wood to re-seed it.' }); }
          }
        }
        if (u.carry! >= cap - 1e-9) { o.st = 1; u.path = undefined; }
      } else {
        const res = u.carryRes!;
        const drop = nearestDrop(s, u, res);
        if (!drop) { if (s.tick % 50 === 0) s.events.push({ e: 'msg', p: u.owner, text: 'No drop-off building for ' + res }); return; }
        if (!approach(s, u, drop, 0, st.speed)) return;
        pl.res[res] += u.carry!; pl.stats.gathered[res] += u.carry!;
        s.events.push({ e: 'drop', x: u.x, y: u.y, p: u.owner, type: res, id: Math.round(u.carry!) });
        u.carry = 0; o.st = 0; u.path = undefined;
        if (t && t.k === 1 && t.type === 'farm') { /* back to the farm */ }
      }
      return;
    }
  }
}

function separate(s: GameState) {
  const w = Math.ceil(s.N / CELL);
  for (let ci = 0; ci < grid.length; ci++) {
    const cell = grid[ci];
    const cx = ci % w, cy = Math.floor(ci / w);
    for (const a of cell) {
      for (let oy = 0; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        if (oy === 0 && ox < 0) continue;
        const nx = cx + ox, ny = cy + oy;
        if (nx < 0 || ny >= w || nx >= w) continue;
        const other = grid[ny * w + nx];
        for (const b of other) {
          if (b.id <= a.id && other === cell) continue;
          const dx = b.x - a.x, dy = b.y - a.y;
          const d2 = dx * dx + dy * dy;
          const r = 0.42;
          if (d2 >= r * r) continue;
          const d = Math.sqrt(d2) || 0.01;
          const push = (r - d) * 0.5;
          const ux = d2 > 0 ? dx / d : ((a.id % 2) ? 1 : -1), uy = d2 > 0 ? dy / d : 0;
          // working units are heavier than moving/idle ones
          const wa = a.anim === 2 || a.anim === 3 ? 0.15 : 1, wb = b.anim === 2 || b.anim === 3 ? 0.15 : 1;
          const ax = a.x - ux * push * wa, ay = a.y - uy * push * wa;
          const bx = b.x + ux * push * wb, by = b.y + uy * push * wb;
          if (walkable(s, ax, ay)) { a.x = ax; a.y = ay; }
          if (walkable(s, bx, by)) { b.x = bx; b.y = by; }
        }
      }
    }
  }
}

// ---------------------------------------------------------------- combat
function fire(s: GameState, owner: number, src: number, x: number, y: number, t: Ent, dmg: number, kind: 'arrow' | 'rock', bonus?: Record<string, number>, splash?: number) {
  const d = Math.sqrt((t.x - x) * (t.x - x) + (t.y - y) * (t.y - y));
  const T = Math.max(2, Math.ceil(d / (kind === 'rock' ? 0.7 : 1.3)));
  s.projs.push({ id: s.nextId++, kind, owner, src, target: t.id, x0: x, y0: y, x1: t.x, y1: t.y, t: 0, T, dmg, melee: false, bonus, splash });
  s.events.push({ e: 'shoot', x, y, p: owner, type: kind });
}

function damage(s: GameState, by: number, t: Ent, atk: number, melee: boolean, bonus?: Record<string, number>) {
  if (t.dead || t.k === 2) return;
  let armor: number;
  if (t.k === 0) { const ts = uStat(s, t.owner, t.type); armor = melee ? ts.armor : ts.parmor; }
  else { const d = BUILDINGS[t.type]; armor = melee ? d.armor : d.parmor; }
  let b = 0;
  if (bonus) for (const tg of tags(t)) b += bonus[tg] || 0;
  const dmg = Math.max(1, atk + b - armor);
  t.hp -= dmg;
  s.events.push({ e: 'hit', x: t.x, y: t.y, p: t.owner, id: t.id, type: melee ? 'melee' : 'pierce' });
  if (t.owner >= 0 && s.tick - s.lastAlert[t.owner] > 150) {
    s.lastAlert[t.owner] = s.tick;
    s.events.push({ e: 'attacked', x: t.x, y: t.y, p: t.owner, type: t.k === 1 ? 'building' : t.type });
  }
  // villagers fight back against weak attackers; idle soldiers respond
  if (t.k === 0 && t.ord && t.ord.k === 'idle' && UNITS[t.type].atk > 0 && t.type !== 'villager') {
    const src = findAttacker(s, by, t);
    if (src) t.ord = { k: 'attack', t: src.id, x: t.x, y: t.y, am: true };
  }
  if (t.hp <= 0) kill(s, t, by);
}
function findAttacker(s: GameState, by: number, t: Ent): Ent | undefined {
  return nearestEnemyUnit(s, t.x, t.y, t.owner, 8, e => e.owner === by);
}

function updateBuildingAttack(s: GameState, b: Ent) {
  const d = BUILDINGS[b.type];
  if (!d.attack || !b.built) return;
  if (b.cd! > 0) { b.cd!--; return; }
  if (s.tick < s.peaceTicks) return;
  const m = s.players[b.owner].mods;
  const range = d.attack.range + m.range;
  const t = nearestEnemyUnit(s, b.x, b.y, b.owner, range + d.size / 2) || nearestEnemyBld(s, b.x, b.y, b.owner, range);
  if (!t) return;
  const arrows = 1 + Math.floor((b.gar?.length || 0) / 2);
  for (let k = 0; k < arrows; k++) fire(s, b.owner, b.id, b.x, b.y, t, d.attack.dmg + (m.atk.archer || 0), 'arrow');
  b.cd = d.attack.reload * TICK_RATE;
}

function updateProjectiles(s: GameState) {
  const keep = [];
  for (const pr of s.projs) {
    pr.t++;
    const t = s.ents.get(pr.target);
    if (t && !t.dead && pr.kind === 'arrow') { pr.x1 = t.x; pr.y1 = t.y; }
    if (pr.t < pr.T) { keep.push(pr); continue; }
    if (pr.splash) {
      const victims: Ent[] = [];
      for (const u of s.units) if (!u.dead && !u.inside && isEnemy(s, pr.owner, u.owner) && Math.abs(u.x - pr.x1) < pr.splash && Math.abs(u.y - pr.y1) < pr.splash) victims.push(u);
      for (const b of s.blds) if (!b.dead && isEnemy(s, pr.owner, b.owner) && rectDist(pr.x1, pr.y1, b) < pr.splash * 0.5) victims.push(b);
      for (const v of victims) damage(s, pr.owner, v, pr.dmg, false, pr.bonus);
      s.events.push({ e: 'hit', x: pr.x1, y: pr.y1, type: 'rock' });
    } else if (t && !t.dead && !t.inside) damage(s, pr.owner, t, pr.dmg, false, pr.bonus);
  }
  s.projs = keep;
}

// ---------------------------------------------------------------- production
function spawnTile(s: GameState, b: Ent): number {
  const d = BUILDINGS[b.type];
  const N = s.N;
  let best = -1, bd = 1e9;
  const rx = b.rally ? b.rally.x : b.x + d.size, ry = b.rally ? b.rally.y : b.y + d.size;
  for (let r = 0; r < 4 && best < 0; r++) {
    for (let y = b.ty! - 1 - r; y <= b.ty! + d.size + r; y++) for (let x = b.tx! - 1 - r; x <= b.tx! + d.size + r; x++) {
      if (x < 0 || y < 0 || x >= N || y >= N) continue;
      if (s.block[y * N + x] !== 0) continue;
      const dd = (x + 0.5 - rx) * (x + 0.5 - rx) + (y + 0.5 - ry) * (y + 0.5 - ry);
      if (dd < bd) { bd = dd; best = y * N + x; }
    }
  }
  return best;
}

function updateProduction(s: GameState, b: Ent) {
  if (!b.built || !b.queue!.length) return;
  const q = b.queue![0];
  const pl = s.players[b.owner];
  if (q.kind === 'unit') {
    const d = UNITS[q.id];
    const total = d.time * TICK_RATE;
    if (q.t < total) { q.t++; return; }
    if (pl.pop + d.pop > pl.popCap) {
      if (s.tick % 100 === 0) s.events.push({ e: 'housing', p: b.owner, text: pl.popCap >= MAX_POP[s.cfg.mode] ? 'Population limit reached' : 'You need more houses' });
      return;
    }
    const f = spawnTile(s, b);
    if (f < 0) return;
    b.queue!.shift();
    const u = spawnUnit(s, q.id, b.owner, f % s.N + 0.5, Math.floor(f / s.N) + 0.5);
    pl.pop += d.pop; pl.stats.trained++;
    s.events.push({ e: 'trained', x: u.x, y: u.y, p: b.owner, type: q.id, id: u.id });
    if (b.rally) {
      const t = b.rally.t ? s.ents.get(b.rally.t) : undefined;
      if (t && !t.dead && u.type === 'villager' && (t.k === 2 || t.type === 'farm')) setOrder(u, { k: 'gather', t: t.id, st: 0, rk: nodeKind(t) });
      else if (t && !t.dead && u.type === 'villager' && t.k === 1 && !t.built && t.owner === u.owner) setOrder(u, { k: 'build', t: t.id });
      else setOrder(u, { k: 'move', x: b.rally.x, y: b.rally.y });
    }
  } else {
    const d = TECHS[q.id];
    if (q.t < d.time * TICK_RATE) { q.t++; return; }
    b.queue!.shift();
    applyTech(s, b.owner, q.id);
  }
}

export function updatePop(s: GameState) {
  for (const p of s.players) { p.pop = 0; p.popCap = 0; }
  for (const u of s.units) if (!u.dead) s.players[u.owner].pop += UNITS[u.type].pop;
  for (const b of s.blds) if (!b.dead && b.built && b.owner >= 0) s.players[b.owner].popCap += BUILDINGS[b.type].pop || 0;
  for (const p of s.players) p.popCap = Math.min(p.popCap, MAX_POP[s.cfg.mode]);
}

// ---------------------------------------------------------------- fog of war
const circles = new Map<number, number[]>();
function circle(r: number): number[] {
  let c = circles.get(r);
  if (c) return c;
  c = [];
  for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r + r) c.push(x, y);
  circles.set(r, c);
  return c;
}
export function updateFog(s: GameState) {
  const N = s.N;
  for (const f of s.fog) for (let i = 0; i < f.length; i++) if (f[i] === 2) f[i] = 1;
  const stamp = (p: number, x: number, y: number, r: number) => {
    const c = circle(r); const cx = Math.floor(x), cy = Math.floor(y);
    // allies share vision
    for (let q = 0; q < s.players.length; q++) {
      if (!isAlly(s, p, q)) continue;
      const f = s.fog[q];
      for (let k = 0; k < c.length; k += 2) {
        const xx = cx + c[k], yy = cy + c[k + 1];
        if (xx >= 0 && yy >= 0 && xx < N && yy < N) f[yy * N + xx] = 2;
      }
    }
  };
  for (const u of s.units) if (!u.dead && !u.inside) stamp(u.owner, u.x, u.y, UNITS[u.type].los);
  for (const b of s.blds) if (!b.dead) stamp(b.owner, b.x, b.y, BUILDINGS[b.type].los + Math.floor(BUILDINGS[b.type].size / 2));
  for (const p of s.players) if (!p.alive || p.resigned) s.fog[p.id].fill(2);
}
export function visible(s: GameState, p: number, x: number, y: number): boolean {
  const xi = Math.floor(x), yi = Math.floor(y);
  if (xi < 0 || yi < 0 || xi >= s.N || yi >= s.N) return false;
  return s.fog[p][yi * s.N + xi] === 2;
}

// ---------------------------------------------------------------- victory
export function score(s: GameState, p: number): number {
  const pl = s.players[p];
  const g = pl.stats.gathered;
  return Math.floor((g.food + g.wood + g.stone + g.gold) / 10 + pl.stats.kills * 5 + pl.stats.razed * 20 + pl.stats.techs * 20 + pl.age * 100);
}

function defeat(s: GameState, p: number) {
  const pl = s.players[p];
  if (!pl.alive) return;
  pl.alive = false;
  s.events.push({ e: 'defeat', p, text: `${pl.name} has been defeated` });
  for (const e of [...s.units, ...s.blds]) if (e.owner === p && !e.dead) kill(s, e, -1);
}

function checkVictory(s: GameState) {
  for (const p of s.players) {
    if (!p.alive) continue;
    if (p.resigned) { defeat(s, p.id); continue; }
    let key = 0, vills = 0, army = 0;
    for (const b of s.blds) if (b.owner === p.id && !b.dead && b.built && BUILDINGS[b.type].key) key++;
    for (const u of s.units) if (u.owner === p.id && !u.dead) { if (u.type === 'villager') vills++; else army++; }
    if (key > 0) { p.noKeyTicks = 0; continue; }
    if (vills === 0 && army === 0) { defeat(s, p.id); continue; }
    if (s.cfg.mode === 'chill') continue;
    if (p.noKeyTicks === 0) s.events.push({ e: 'msg', p: p.id, text: 'All your Townhalls and production buildings are gone! Rebuild one within 90 seconds or be defeated.' });
    p.noKeyTicks += 10;
    if (vills === 0 || p.noKeyTicks >= 90 * TICK_RATE) defeat(s, p.id);
  }
  const alive = s.players.filter(p => p.alive);
  const humansAlive = alive.some(p => p.human);
  let over = false;
  if (alive.length <= 1) over = true;
  else if (alive.every(a => alive.every(b => !isEnemy(s, a.id, b.id)))) over = true;
  else if (!humansAlive && s.players.some(p => p.human)) over = true;
  if (s.endTick && s.tick >= s.endTick) {
    // timer: best team score wins
    const teamScore = new Map<number, number>();
    for (const p of alive) { const k = p.team || 100 + p.id; teamScore.set(k, (teamScore.get(k) || 0) + score(s, p.id)); }
    let bestK = -1, bestV = -1;
    for (const [k, v] of teamScore) if (v > bestV) { bestV = v; bestK = k; }
    s.winners = alive.filter(p => (p.team || 100 + p.id) === bestK).map(p => p.id);
    s.over = true;
  } else if (over) {
    s.winners = alive.map(p => p.id);
    s.over = true;
  }
  if (s.over) for (const w of s.winners) s.events.push({ e: 'win', p: w });
}

// ---------------------------------------------------------------- tick
export function step(s: GameState, cmds: PCmd[]) {
  s.events = [];
  if (s.over) return;
  for (const c of cmds) applyCmd(s, c);
  if (s.ai.length) aiThink(s); // AI applies its own commands as it decides

  for (const b of s.blds) { b.bc = b.builders || 0; b.builders = 0; }
  grid = buildGrid(s);
  for (const u of s.units) if (!u.dead && !u.inside) updateUnit(s, u);
  grid = buildGrid(s);
  separate(s);
  for (const b of s.blds) if (!b.dead) { updateProduction(s, b); updateBuildingAttack(s, b); }
  updateProjectiles(s);

  if (s.units.some(u => u.dead)) s.units = s.units.filter(u => { if (u.dead) s.ents.delete(u.id); return !u.dead; });
  if (s.blds.some(b => b.dead)) s.blds = s.blds.filter(b => { if (b.dead) s.ents.delete(b.id); return !b.dead; });
  if (s.tick % 5 === 0) updateFog(s);
  updatePop(s);
  if (s.tick % 10 === 0) checkVictory(s);
  s.tick++;
}

export function stateHash(s: GameState): number {
  let h = 2166136261 ^ s.tick;
  for (const u of s.units) { h = hashNums(h, u.id); h = hashNums(h, u.x); h = hashNums(h, u.y); h = hashNums(h, u.hp); }
  for (const b of s.blds) { h = hashNums(h, b.id); h = hashNums(h, b.hp); }
  for (const p of s.players) for (const r of RES) h = hashNums(h, p.res[r]);
  return h >>> 0;
}

// ---------------------------------------------------------------- save / load
export function serialize(s: GameState): string {
  const plain = {
    ...s, cache: undefined, events: [],
    terrain: Array.from(s.terrain), block: Array.from(s.block), resAt: Array.from(s.resAt), bldAt: Array.from(s.bldAt),
    fog: s.fog.map(f => Array.from(f)),
    ents: Array.from(s.ents.values()).filter(e => e.k === 2), units: s.units, blds: s.blds,
  };
  return JSON.stringify(plain);
}
export function deserialize(json: string): GameState {
  const o = JSON.parse(json);
  const s: GameState = {
    ...o,
    terrain: Uint8Array.from(o.terrain), block: Uint8Array.from(o.block), resAt: Int32Array.from(o.resAt), bldAt: Int32Array.from(o.bldAt),
    fog: o.fog.map((f: number[]) => Uint8Array.from(f)), ents: new Map(), cache: undefined, events: [],
  };
  for (const e of o.ents as Ent[]) s.ents.set(e.id, e);
  for (const u of s.units) s.ents.set(u.id, u);
  for (const b of s.blds) s.ents.set(b.id, b);
  return s;
}

export { MAX_POP };
