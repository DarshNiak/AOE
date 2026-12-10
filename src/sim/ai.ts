// Computer opponent. Runs inside the deterministic simulation and only acts
// through the same commands a human player sends, so it obeys every rule.
import { BUILDINGS, UNITS, TECHS, TICK_RATE, MAX_POP, type Res } from './data';
import { rngNext } from './rng';
import type { AIState, Ent, GameState, PCmd, Difficulty } from './types';
import { applyCmd, canAfford, canPlace, techState, ageReqMissing, findNode, isEnemy, rectDist, uStat } from './sim';

interface Prof { vil: number; think: number; firstAttack: number; wave: number; interval: number; maxArmy: number; age2: number; age3: number; bonus: number; techs: boolean }
const PROF: Record<Difficulty, Prof> = {
  easy: { vil: 16, think: 30, firstAttack: 16, wave: 5, interval: 5, maxArmy: 14, age2: 14, age3: 99, bonus: 1, techs: false },
  normal: { vil: 26, think: 20, firstAttack: 12, wave: 8, interval: 4, maxArmy: 30, age2: 16, age3: 24, bonus: 1, techs: true },
  hard: { vil: 34, think: 12, firstAttack: 9, wave: 10, interval: 3, maxArmy: 45, age2: 17, age3: 26, bonus: 1, techs: true },
  brutal: { vil: 40, think: 8, firstAttack: 7, wave: 12, interval: 2.5, maxArmy: 60, age2: 18, age3: 28, bonus: 1.3, techs: true },
};
const MIN = 60 * TICK_RATE;

export function initAI(s: GameState, p: number): AIState {
  const pl = s.players[p];
  const pr = PROF[pl.difficulty];
  if (pr.bonus !== 1) for (const k of Object.keys(pl.mods.gather)) pl.mods.gather[k] *= pr.bonus;
  return { p, nextThink: 5 + p * 3, attackAt: pr.firstAttack * MIN, lastWave: 0, wavesSent: 0, scouted: false, target: -1, buildFails: 0, raidWarned: false };
}

function rand(s: GameState): number { const [v, n] = rngNext(s.rng); s.rng = n; return v; }

export function aiThink(s: GameState): PCmd[] {
  const out: PCmd[] = [];
  for (const ai of s.ai) {
    if (s.tick < ai.nextThink) continue;
    const pl = s.players[ai.p];
    if (!pl.alive) continue;
    const pr = PROF[pl.difficulty];
    ai.nextThink = s.tick + pr.think;
    think(s, ai, pr, out);
  }
  return out;
}

const SPLIT: Record<number, Record<Res, number>> = {
  1: { food: 0.5, wood: 0.38, gold: 0.07, stone: 0.05 },
  2: { food: 0.42, wood: 0.32, gold: 0.18, stone: 0.08 },
  3: { food: 0.38, wood: 0.3, gold: 0.24, stone: 0.08 },
};
const BUILD_PLAN: { type: string; age: number; vil: number; diff?: Difficulty[] }[] = [
  { type: 'mill', age: 1, vil: 5 },
  { type: 'barracks', age: 1, vil: 9 },
  { type: 'archery', age: 2, vil: 14 },
  { type: 'blacksmith', age: 2, vil: 16 },
  { type: 'stable', age: 2, vil: 18 },
  { type: 'tower', age: 2, vil: 22, diff: ['hard', 'brutal'] },
  { type: 'market', age: 2, vil: 24, diff: ['normal', 'hard', 'brutal'] },
  { type: 'workshop', age: 3, vil: 22 },
  { type: 'archery', age: 3, vil: 26, diff: ['hard', 'brutal'] },
  { type: 'barracks', age: 3, vil: 28, diff: ['hard', 'brutal'] },
  { type: 'keep', age: 3, vil: 30, diff: ['hard', 'brutal'] },
];
const TECH_PLAN = ['axe', 'goldmining', 'wheelbarrow', 'swordsman', 'forging', 'fletching', 'plough', 'scalemail', 'barding', 'longbow', 'masonry', 'bodkin', 'ironcasting', 'chainmail', 'pikeman', 'stonemining'];

function think(s: GameState, ai: AIState, pr: Prof, out: PCmd[]) {
  const p = ai.p;
  const pl = s.players[p];
  // commands are applied immediately so later decisions in this think see their effect
  const cmd = (c: any) => { const pc = { ...c, p } as PCmd; out.push(pc); applyCmd(s, pc); };
  const vills: Ent[] = [], mil: Ent[] = [], blds: Ent[] = [];
  for (const u of s.units) if (u.owner === p && !u.dead) (u.type === 'villager' ? vills : mil).push(u);
  for (const b of s.blds) if (b.owner === p && !b.dead) blds.push(b);
  const th = blds.find(b => b.type === 'townhall' && b.built) || blds.find(b => b.type === 'townhall');
  const home = th ? { x: th.x, y: th.y } : { x: pl.sx, y: pl.sy };
  const count = (t: string, builtOnly = false) => blds.filter(b => b.type === t && (!builtOnly || b.built)).length;
  const freeVill = (near: { x: number; y: number }) => {
    let best: Ent | undefined, bd = 1e9;
    for (const v of vills) {
      if (v.inside || (v.ord?.k === 'build')) continue;
      const d = Math.abs(v.x - near.x) + Math.abs(v.y - near.y) + (v.carry! > 5 ? 6 : 0) + (v.ord?.rk === 'farm' ? 30 : 0);
      if (d < bd) { bd = d; best = v; }
    }
    return best;
  };

  // reserve resources when the next age is close
  const nextAge = pl.age === 1 ? 'age2' : pl.age === 2 ? 'age3' : '';
  const savingForAge = !!nextAge && vills.length >= (pl.age === 1 ? pr.age2 : pr.age3) - 1 && !ageReqMissing(s, p, nextAge) && techState(s, p, nextAge) === 'ok';
  const reserve = { food: savingForAge ? (pl.age === 1 ? 400 : 700) : 0, gold: savingForAge && pl.age === 2 ? 400 : 0 };
  const affordR = (c: Record<string, number | undefined>) => canAfford(pl, c) && (pl.res.food - (c.food || 0) >= reserve.food || !c.food) && (pl.res.gold - (c.gold || 0) >= reserve.gold || !c.gold);

  // --- rebuild the Townhall if lost
  if (!th && vills.length && canAfford(pl, BUILDINGS.townhall.cost)) build(s, ai, 'townhall', home, 0, 12, vills.slice(0, 4), cmd);

  // --- villagers
  if (th && th.built) {
    const queued = th.queue!.filter(q => q.id === 'villager').length;
    if (vills.length + queued < pr.vil && th.queue!.length < 2 && canAfford(pl, UNITS.villager.cost) && pl.pop + queued < pl.popCap)
      cmd({ t: 'train', bld: th.id, type: 'villager' });
  }

  // --- houses
  const housesBuilding = blds.filter(b => b.type === 'house' && !b.built).length;
  const room = pl.popCap - pl.pop;
  if (pl.popCap < MAX_POP[s.cfg.mode] && room <= (pl.pop > 25 ? 7 : 4) && housesBuilding < (pl.pop > 30 ? 2 : 1) && canAfford(pl, BUILDINGS.house.cost)) {
    const v = freeVill(home);
    if (v) build(s, ai, 'house', home, 4, 14, [v], cmd);
  }

  // --- economy: assign idle villagers
  const gathering: Record<Res, number> = { food: 0, wood: 0, gold: 0, stone: 0 };
  for (const v of vills) if (v.ord?.k === 'gather') {
    const rk = v.ord.rk!;
    gathering[rk === 'tree' ? 'wood' : rk === 'gold' ? 'gold' : rk === 'stone' ? 'stone' : 'food']++;
  }
  const split = SPLIT[pl.age];
  const n = vills.length;
  const deficit = (r: Res) => split[r] * n - gathering[r];
  const idle = vills.filter(v => !v.inside && (v.ord?.k === 'idle'));
  // rebalance: one villager per think from the biggest surplus
  if (idle.length < 2 && n >= 8) {
    const order: Res[] = ['food', 'wood', 'gold', 'stone'];
    const most = order.reduce((a, b) => deficit(a) < deficit(b) ? a : b);
    const least = order.reduce((a, b) => deficit(a) > deficit(b) ? a : b);
    if (deficit(most) < -1.5 && deficit(least) > 1.5) {
      const v = vills.find(v => v.ord?.k === 'gather' && resOf(v.ord.rk!) === most && v.carry! < 2);
      if (v) { idle.push(v); gathering[most]--; }
    }
  }
  const crowd = new Map<number, number>();
  for (const v of vills) if (v.ord?.k === 'gather' && v.ord.t) crowd.set(v.ord.t, (crowd.get(v.ord.t) || 0) + 1);
  for (const v of idle) {
    const order: Res[] = ['food', 'wood', 'gold', 'stone'];
    order.sort((a, b) => deficit(b) - deficit(a));
    let done = false;
    for (const r of order) {
      const node = pickNode(s, p, r, home, v, crowd);
      if (node) { cmd({ t: 'gather', ids: [v.id], target: node.id }); crowd.set(node.id, (crowd.get(node.id) || 0) + 1); gathering[r]++; done = true; break; }
      if (r === 'food' && canAfford(pl, BUILDINGS.farm.cost) && pl.res.wood >= 60) {
        const mill = blds.find(b => b.type === 'mill' && b.built);
        if (build(s, ai, 'farm', mill || home, mill ? 1 : 2, 10, [v], cmd)) { gathering.food++; done = true; break; }
      }
    }
    if (!done && th) cmd({ t: 'move', ids: [v.id], x: th.x + 3, y: th.y + 3 });
  }

  // --- drop-off camps near the work
  if (!blds.some(b => !b.built && b.type !== 'house' && b.type !== 'farm')) {
    const camp = (res: Res, type: string) => {
      const workers = vills.filter(v => v.ord?.k === 'gather' && resOf(v.ord.rk!) === res && v.ord.rk !== 'farm');
      if (workers.length < 3) return false;
      const far = workers.filter(w => {
        const t = s.ents.get(w.ord!.t!); if (!t) return false;
        let best = 1e9;
        for (const b of blds) if (b.built && BUILDINGS[b.type].drop?.includes(res)) best = Math.min(best, rectDist(t.x, t.y, b));
        return best > 7;
      });
      if (far.length < 2 || !canAfford(pl, BUILDINGS[type].cost)) return false;
      const t = s.ents.get(far[0].ord!.t!)!;
      return build(s, ai, type, t, 1, 6, [far[0]], cmd);
    };
    camp('wood', 'lumbercamp') || camp('gold', 'miningcamp') || camp('stone', 'miningcamp');
  }

  // --- planned buildings
  const constructing = blds.some(b => !b.built && b.type !== 'house' && b.type !== 'farm' && b.type !== 'lumbercamp' && b.type !== 'miningcamp');
  if (!constructing) {
    const plannedCount: Record<string, number> = {};
    for (const step of BUILD_PLAN) {
      if (step.diff && !step.diff.includes(pl.difficulty)) continue;
      plannedCount[step.type] = (plannedCount[step.type] || 0) + 1;
      if (count(step.type) >= plannedCount[step.type]) continue;
      if (pl.age < step.age || n < step.vil) break;
      if (affordR(BUILDINGS[step.type].cost as any)) {
        const bs = vills.filter(v => !v.inside && v.ord?.rk !== 'farm').sort((a, b) => (Math.abs(a.x - home.x) + Math.abs(a.y - home.y)) - (Math.abs(b.x - home.x) + Math.abs(b.y - home.y))).slice(0, step.type === 'keep' ? 4 : 2);
        build(s, ai, step.type, home, 5, 18, bs, cmd);
      }
      break;
    }
  }

  // --- age up
  if (th && th.built && !th.queue!.some(q => q.kind === 'tech')) {
    const next = pl.age === 1 && n >= pr.age2 ? 'age2' : pl.age === 2 && n >= pr.age3 ? 'age3' : '';
    if (next && techState(s, p, next) === 'ok' && !ageReqMissing(s, p, next) && canAfford(pl, TECHS[next].cost)) cmd({ t: 'research', bld: th.id, tech: next });
  }

  // --- technologies
  if (pr.techs && !savingForAge && n >= 12) {
    for (const id of TECH_PLAN) {
      const t = TECHS[id];
      if (techState(s, p, id) !== 'ok') continue;
      const b = blds.find(b => b.type === t.at && b.built && b.queue!.length === 0);
      if (!b) continue;
      if (canAfford(pl, t.cost) && pl.res.food - (t.cost.food || 0) > 150) { cmd({ t: 'research', bld: b.id, tech: id }); break; }
    }
  }

  // --- military production
  const peaceful = s.cfg.mode === 'chill' && s.cfg.chillAI === 'peaceful';
  const armyCap = peaceful ? 6 : Math.min(pr.maxArmy, pl.age === 1 ? 8 : pl.age === 2 ? Math.ceil(pr.maxArmy * 0.6) : pr.maxArmy);
  if (mil.length < armyCap && n >= 8) {
    const seen = enemyMix(s, p);
    for (const b of blds) {
      if (!b.built || b.queue!.length >= 2) continue;
      const scouts = mil.filter(u => u.type === 'scout').length;
      const opts = (BUILDINGS[b.type].trains || []).filter(u => u !== 'villager' && UNITS[u].age <= pl.age && (u !== 'scout' || scouts < 3));
      if (!opts.length) continue;
      const pick = chooseUnit(opts, seen, s);
      const ok = mil.length < 5 ? canAfford(pl, UNITS[pick].cost) : affordR(UNITS[pick].cost as any);
      if (pick && ok) cmd({ t: 'train', bld: b.id, type: pick });
    }
  }

  // --- market: sell big surpluses for gold
  if (count('market', true) && pl.res.gold < 150) {
    for (const r of ['food', 'wood', 'stone'] as Res[]) if (pl.res[r] > 1200) { cmd({ t: 'market', buy: false, res: r }); break; }
  }

  // --- scouting
  const scout = mil.find(u => u.type === 'scout');
  if (scout && scout.ord?.k === 'idle') {
    if (!ai.scouted) {
      const enemies = s.players.filter(o => o.alive && isEnemy(s, p, o.id));
      const e = enemies[Math.floor(rand(s) * enemies.length)];
      if (e) { cmd({ t: 'move', ids: [scout.id], x: e.sx + 0.5, y: e.sy + 6.5 }); ai.scouted = true; }
    } else {
      const a = rand(s), r = 8 + rand(s) * 14;
      cmd({ t: 'move', ids: [scout.id], x: clamp(home.x + (a - 0.5) * 2 * r, 2, s.N - 3), y: clamp(home.y + (rand(s) - 0.5) * 2 * r, 2, s.N - 3) });
    }
  }

  // --- defence: enemies near our buildings
  let threat: Ent | undefined;
  for (const u of s.units) {
    if (u.dead || u.inside || !isEnemy(s, p, u.owner)) continue;
    if (u.type === 'villager' && u.ord?.k !== 'attack') continue;
    if (Math.abs(u.x - home.x) < 16 && Math.abs(u.y - home.y) < 16) { threat = u; break; }
  }
  const army = mil.filter(u => u.type !== 'scout' && !u.inside);
  if (threat && s.tick >= s.peaceTicks) {
    const defenders = army.filter(u => u.ord?.k !== 'attack' && Math.abs(u.x - home.x) < 30 && Math.abs(u.y - home.y) < 30);
    if (defenders.length) cmd({ t: 'move', ids: defenders.map(u => u.id), x: threat.x, y: threat.y, am: true });
  }

  // --- attack waves
  if (peaceful) return;
  const chillRaid = s.cfg.mode === 'chill';
  const startAt = Math.max(s.peaceTicks, chillRaid ? 10 * MIN : ai.attackAt);
  if (s.tick < startAt) return;
  const waveSize = chillRaid ? 4 : pr.wave + ai.wavesSent * 2;
  const interval = chillRaid ? (8 + rand(s) * 2) * MIN : pr.interval * MIN;
  if (chillRaid && !ai.raidWarned && army.length >= waveSize && s.tick - ai.lastWave >= interval - 30 * TICK_RATE) {
    ai.raidWarned = true;
    s.events.push({ e: 'msg', text: `${pl.name} is preparing a small raid! (30 seconds)` });
  }
  const ready = army.length >= waveSize && s.tick - ai.lastWave >= (ai.wavesSent ? interval : 0) && (!chillRaid || (ai.raidWarned && s.tick - ai.lastWave >= interval));
  if (ready && !threat) {
    const tgt = pickTarget(s, p, home);
    if (tgt) {
      const raiders = chillRaid ? army.slice(0, 5) : army;
      cmd({ t: 'move', ids: raiders.map(u => u.id), x: tgt.x, y: tgt.y, am: true });
      ai.lastWave = s.tick; ai.wavesSent++; ai.raidWarned = false;
      ai.target = tgt.owner;
    }
  } else if (!chillRaid && ai.wavesSent > 0 && s.tick - ai.lastWave < interval && !threat) {
    // keep an active wave pushing: idle soldiers far from home continue to the next target
    const idleFar = army.filter(u => u.ord?.k === 'idle' && (Math.abs(u.x - home.x) > 18 || Math.abs(u.y - home.y) > 18));
    if (idleFar.length) {
      const tgt = pickTarget(s, p, idleFar[0]);
      if (tgt) cmd({ t: 'move', ids: idleFar.map(u => u.id), x: tgt.x, y: tgt.y, am: true });
    }
  }
}

function clamp(v: number, a: number, b: number) { return v < a ? a : v > b ? b : v; }
function resOf(rk: string): Res { return rk === 'tree' ? 'wood' : rk === 'gold' ? 'gold' : rk === 'stone' ? 'stone' : 'food'; }

function pickNode(s: GameState, p: number, r: Res, home: { x: number; y: number }, v: Ent, crowd: Map<number, number>): Ent | undefined {
  if (r === 'food') {
    return findNode(s, home.x, home.y, 'farm', 16, p) || findNode(s, home.x, home.y, 'berry', 12, p, 0, crowd, 2) || findNode(s, home.x, home.y, 'deer', 11, p, 0, crowd, 3);
  }
  const kind = r === 'wood' ? 'tree' : r;
  // prefer nodes near an existing drop-off
  let best: Ent | undefined, bd = 1e9;
  for (const b of s.blds) {
    if (b.owner !== p || !b.built || !BUILDINGS[b.type].drop?.includes(r)) continue;
    const n = findNode(s, b.x, b.y, kind, 9, p, 0, crowd, kind === 'tree' ? 2 : 3);
    if (n) { const d = rectDist(n.x, n.y, b) + Math.abs(v.x - n.x) * 0.05; if (d < bd) { bd = d; best = n; } }
  }
  return best || findNode(s, home.x, home.y, kind, 34, p, 0, crowd, 3);
}

function build(s: GameState, ai: AIState, type: string, near: { x: number; y: number }, minR: number, maxR: number, builders: Ent[], cmd: (c: any) => void): boolean {
  if (!builders.length) return false;
  const spot = findSpot(s, ai.p, type, near.x, near.y, minR, maxR);
  if (!spot) { ai.buildFails++; return false; }
  cmd({ t: 'build', ids: builders.map(b => b.id), type, x: spot[0], y: spot[1] });
  // reserve the footprint immediately so a second build in the same think doesn't overlap
  return true;
}

export function findSpot(s: GameState, p: number, type: string, cx: number, cy: number, minR: number, maxR: number): [number, number] | null {
  const d = BUILDINGS[type];
  const N = s.N;
  const margin = type === 'farm' ? 0 : 1;
  const ox = Math.floor(cx - d.size / 2), oy = Math.floor(cy - d.size / 2);
  for (let r = minR; r <= maxR; r++) {
    for (let k = 0; k < 8 * Math.max(r, 1); k++) {
      // walk the ring, starting from a player-specific side for variety
      const side = Math.floor(k / Math.max(1, 2 * r)) % 4, off = k % Math.max(1, 2 * r);
      let x = ox, y = oy;
      if (side === 0) { x = ox - r + off; y = oy - r; }
      else if (side === 1) { x = ox + r; y = oy - r + off; }
      else if (side === 2) { x = ox + r - off; y = oy + r; }
      else { x = ox - r; y = oy + r - off; }
      if (!canPlace(s, p, type, x, y)) continue;
      let ok = true;
      for (let yy = y - margin; yy < y + d.size + margin && ok; yy++) for (let xx = x - margin; xx < x + d.size + margin; xx++) {
        if (xx < 0 || yy < 0 || xx >= N || yy >= N) { ok = false; break; }
        const i = yy * N + xx;
        if (s.bldAt[i] || s.block[i] === 1) { ok = false; break; }
      }
      if (ok) return [x, y];
    }
  }
  return null;
}

function enemyMix(s: GameState, p: number): Record<string, number> {
  const mix: Record<string, number> = { infantry: 0, archer: 0, cavalry: 0, siege: 0 };
  const f = s.fog[p];
  for (const u of s.units) {
    if (u.dead || !isEnemy(s, p, u.owner) || u.type === 'villager') continue;
    if (f[Math.floor(u.y) * s.N + Math.floor(u.x)] !== 2) continue;
    mix[UNITS[u.type].cls]++;
  }
  return mix;
}

function chooseUnit(opts: string[], seen: Record<string, number>, s: GameState): string {
  const score = (u: string) => {
    let v = 1 + rngPeek(s, u) * 0.6;
    if (u === 'spearman') v += seen.cavalry * 0.6;
    if (u === 'skirmisher') v += seen.archer * 0.5 - 0.3;
    if (u === 'archer') v += seen.infantry * 0.5 + 0.4;
    if (u === 'knight') v += seen.archer * 0.4 + seen.siege * 0.5 + 0.5;
    if (u === 'militia') v += seen.infantry * 0.2 + 0.3;
    if (u === 'scout') v -= 0.8;
    if (u === 'ram') v += 0.6;
    if (u === 'catapult') v += seen.infantry * 0.15 + seen.archer * 0.15;
    return v;
  };
  let best = opts[0], bv = -1e9;
  for (const o of opts) { const v = score(o); if (v > bv) { bv = v; best = o; } }
  return best;
}
function rngPeek(s: GameState, salt: string): number {
  let h = s.tick ^ s.rng;
  for (let i = 0; i < salt.length; i++) h = Math.imul(h ^ salt.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 1000;
}

function pickTarget(s: GameState, p: number, from: { x: number; y: number }): Ent | undefined {
  const f = s.fog[p];
  let best: Ent | undefined, bd = 1e9;
  for (const b of s.blds) {
    if (b.dead || !isEnemy(s, p, b.owner) || !s.players[b.owner].alive) continue;
    if (f[b.ty! * s.N + b.tx!] === 0 && !(Math.abs(b.x - s.players[b.owner].sx) < 4 && Math.abs(b.y - s.players[b.owner].sy) < 4)) continue; // unknown building (start Townhall is common knowledge)
    const d = Math.abs(b.x - from.x) + Math.abs(b.y - from.y) - (BUILDINGS[b.type].key ? 6 : 0) + (b.type === 'palisade' || b.type === 'stonewall' ? 30 : 0);
    if (d < bd) { bd = d; best = b; }
  }
  return best;
}

export { uStat };
