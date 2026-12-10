// Computer opponent. Runs inside the deterministic simulation and only acts
// through the same commands a human player sends, so it obeys every rule.
import { BUILDINGS, UNITS, TECHS, TICK_RATE, MAX_POP, type Res } from './data';
import { rngNext } from './rng';
import type { AIPersonality } from './types';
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

/** Each computer player rolls a personality per game: how early it attacks, how big, what it builds. */
interface Pers {
  first: number; interval: number; wave: number; vil: number; age2: number; earlyArmy: number; milAt: number;
  raids: boolean; split: number; flank: number; retreat: number; scouts: number; bias: Record<string, number>; favs: string[];
}
export const PERS: Record<AIPersonality, Pers> = {
  balanced: { first: 1, interval: 1, wave: 1, vil: 1, age2: 0, earlyArmy: 8, milAt: 8, raids: false, split: 0.3, flank: 0.4, retreat: 0.3, scouts: 3,
    bias: { militia: 0.2, archer: 0.3, knight: 0.3, spearman: 0.1 }, favs: ['militia', 'archer', 'knight', 'spearman'] },
  rusher: { first: 0.55, interval: 0.8, wave: 0.6, vil: 0.8, age2: 4, earlyArmy: 14, milAt: 6, raids: false, split: 0.2, flank: 0.3, retreat: 0.2, scouts: 2,
    bias: { militia: 0.7, spearman: 0.3, archer: 0.3 }, favs: ['militia', 'archer'] },
  boomer: { first: 1.5, interval: 1.15, wave: 1.5, vil: 1.15, age2: -3, earlyArmy: 3, milAt: 12, raids: false, split: 0.35, flank: 0.5, retreat: 0.35, scouts: 2,
    bias: { knight: 0.7, archer: 0.4, catapult: 0.5, ram: 0.3 }, favs: ['knight', 'archer', 'catapult'] },
  turtle: { first: 1.6, interval: 1.3, wave: 1.4, vil: 1.05, age2: -1, earlyArmy: 5, milAt: 10, raids: false, split: 0, flank: 0.2, retreat: 0.4, scouts: 1,
    bias: { archer: 0.7, spearman: 0.5, catapult: 0.6, skirmisher: 0.2 }, favs: ['archer', 'spearman', 'catapult'] },
  raider: { first: 0.8, interval: 0.9, wave: 0.8, vil: 0.95, age2: 0, earlyArmy: 6, milAt: 8, raids: true, split: 0.7, flank: 0.6, retreat: 0.45, scouts: 7,
    bias: { scout: 1.6, knight: 0.9, archer: 0.5, skirmisher: 0.2 }, favs: ['knight', 'archer', 'scout'] },
};
const PERS_LIST: AIPersonality[] = ['balanced', 'rusher', 'boomer', 'turtle', 'raider'];

export function initAI(s: GameState, p: number): AIState {
  const pl = s.players[p];
  const pr = PROF[pl.difficulty];
  if (pr.bonus !== 1) for (const k of Object.keys(pl.mods.gather)) pl.mods.gather[k] *= pr.bonus;
  const ai = { p, nextThink: 5 + p * 3, attackAt: 0, lastWave: 0, wavesSent: 0, scouted: false, target: -1, buildFails: 0, raidWarned: false } as AIState;
  rollPersonality(s, ai);
  return ai;
}
function rollPersonality(s: GameState, ai: AIState) {
  const pl = s.players[ai.p], pr = PROF[pl.difficulty];
  // well-mixed integer hash of (seed, player): every game and every computer gets its own personality
  let h = (s.cfg.seed ^ Math.imul(ai.p + 1, 0x9e3779b1) ^ Math.imul(s.tick + 7, 0x27d4eb2f)) | 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); h ^= h >>> 16;
  ai.pers = PERS_LIST[(h >>> 0) % PERS_LIST.length];
  const ps = PERS[ai.pers];
  ai.fav = ps.favs[Math.floor(rand(s) * ps.favs.length)];
  ai.waveMul = ps.wave * (0.8 + rand(s) * 0.4);
  ai.attackAt = Math.floor(Math.min(pl.difficulty === 'easy' ? 22 : 19, pr.firstAttack * ps.first * (0.78 + rand(s) * 0.47)) * MIN);
  ai.nextWave = ai.attackAt;
  ai.nextRaid = Math.floor((pr.firstAttack * 0.75 + rand(s) * 3) * MIN);
  ai.nextScout = 0;
  ai.walled = false;
  ai.wave = null;
}

function rand(s: GameState): number { const [v, n] = rngNext(s.rng); s.rng = n; return v; }

export function aiThink(s: GameState): PCmd[] {
  const out: PCmd[] = [];
  for (const ai of s.ai) {
    if (s.tick < ai.nextThink) continue;
    if (!ai.pers) { rollPersonality(s, ai); ai.nextWave = Math.max(ai.nextWave, s.tick + MIN); } // save from an older version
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
function planFor(pers: AIPersonality): typeof BUILD_PLAN {
  const plan = BUILD_PLAN.map(x => ({ ...x }));
  const at = (t: string) => plan.findIndex(x => x.type === t);
  if (pers === 'rusher') { plan[at('barracks')].vil = 6; plan.splice(at('barracks') + 1, 0, { type: 'barracks', age: 1, vil: 10 }); }
  if (pers === 'boomer') { plan[at('barracks')].vil = 12; const m = plan.splice(at('market'), 1)[0]; m.vil = 17; delete m.diff; plan.splice(at('archery'), 0, m); }
  if (pers === 'raider') { const st = plan.splice(at('stable'), 1)[0]; st.vil = 13; plan.splice(at('archery'), 0, st); }
  if (pers === 'turtle') {
    for (const x of plan) if (x.type === 'tower' || x.type === 'keep') delete x.diff;
    plan.splice(at('blacksmith'), 0, { type: 'tower', age: 2, vil: 15 });
    plan.splice(at('workshop') + 1, 0, { type: 'tower', age: 3, vil: 24 });
  }
  return plan;
}
const PLANS = Object.fromEntries(PERS_LIST.map(k => [k, planFor(k)])) as Record<AIPersonality, typeof BUILD_PLAN>;
const TECH_PLAN = ['axe', 'goldmining', 'wheelbarrow', 'swordsman', 'forging', 'fletching', 'plough', 'scalemail', 'barding', 'longbow', 'masonry', 'bodkin', 'ironcasting', 'chainmail', 'pikeman', 'stonemining'];

function think(s: GameState, ai: AIState, pr: Prof, out: PCmd[]) {
  const p = ai.p;
  const ps = PERS[ai.pers];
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
  const age2At = Math.min(Math.max(10, pr.age2 + ps.age2), Math.round(pr.vil * ps.vil) - 1);
  const savingForAge = !!nextAge && vills.length >= (pl.age === 1 ? age2At : pr.age3) - 1 && !ageReqMissing(s, p, nextAge) && techState(s, p, nextAge) === 'ok';
  const reserve = { food: savingForAge ? (pl.age === 1 ? 400 : 700) : 0, gold: savingForAge && pl.age === 2 ? 400 : 0 };
  const affordR = (c: Record<string, number | undefined>) => canAfford(pl, c) && (pl.res.food - (c.food || 0) >= reserve.food || !c.food) && (pl.res.gold - (c.gold || 0) >= reserve.gold || !c.gold);

  // --- rebuild the Townhall if lost
  if (!th && vills.length && canAfford(pl, BUILDINGS.townhall.cost)) build(s, ai, 'townhall', home, 0, 12, vills.slice(0, 4), cmd);

  // --- villagers
  if (th && th.built) {
    const queued = th.queue!.filter(q => q.id === 'villager').length;
    if (vills.length + queued < Math.round(pr.vil * ps.vil) && th.queue!.length < 2 && canAfford(pl, UNITS.villager.cost) && pl.pop + queued < pl.popCap)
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

  // --- finish abandoned foundations (builders get chased off or pulled into fights)
  {
    const building = new Set<number>();
    for (const v of vills) if (v.ord?.k === 'build' && v.ord.t) building.add(v.ord.t);
    let sent = 0;
    for (const b of blds) {
      if (b.built || building.has(b.id) || sent >= 2) continue;
      if (b.type === 'palisade' && blds.some(o => o.type === 'palisade' && !o.built && building.has(o.id))) continue; // walls get finished one after another
      const v = freeVill(b);
      if (v) { cmd({ t: 'repair', ids: [v.id], target: b.id }); sent++; }
    }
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
    for (const step of PLANS[ai.pers]) {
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

  // --- turtles fence the side of the base that faces the nearest enemy
  if (ai.pers === 'turtle' && !ai.walled && n >= 12 && pl.res.wood >= 120 && s.tick >= 5 * MIN) {
    let foe: { x: number; y: number } | undefined, fd = 1e9;
    for (const o of s.players) if (o.alive && isEnemy(s, p, o.id)) { const d = Math.abs(o.sx - home.x) + Math.abs(o.sy - home.y); if (d < fd) { fd = d; foe = { x: o.sx, y: o.sy }; } }
    const bs = vills.filter(v => !v.inside && v.ord?.k === 'gather' && v.ord.rk === 'tree').slice(0, 2);
    if (foe && bs.length) {
      const dx = foe.x - home.x, dy = foe.y - home.y, len = Math.sqrt(dx * dx + dy * dy) || 1;
      const ux = dx / len, uy = dy / len, R = 13, H = 8;
      const cx = home.x + ux * R, cy = home.y + uy * R;
      const q = (v: number) => clamp(Math.floor(v), 2, s.N - 3);
      cmd({ t: 'wall', ids: bs.map(v => v.id), type: 'palisade', x0: q(cx - uy * H), y0: q(cy + ux * H), x1: q(cx + uy * H), y1: q(cy - ux * H) });
      ai.walled = true;
    }
  }

  // --- age up
  if (th && th.built && !th.queue!.some(q => q.kind === 'tech')) {
    const next = pl.age === 1 && n >= age2At ? 'age2' : pl.age === 2 && n >= pr.age3 ? 'age3' : '';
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
  const armyCap = peaceful ? 6 : Math.min(pr.maxArmy, pl.age === 1 ? ps.earlyArmy : pl.age === 2 ? Math.ceil(pr.maxArmy * 0.6) : pr.maxArmy);
  if (mil.length < armyCap && n >= ps.milAt) {
    const seen = enemyMix(s, p);
    const have: Record<string, number> = {};
    for (const u of mil) have[u.type] = (have[u.type] || 0) + 1;
    for (const b of blds) {
      if (!b.built || b.queue!.length >= 2) continue;
      const scouts = have.scout || 0;
      const opts = (BUILDINGS[b.type].trains || []).filter(u => u !== 'villager' && UNITS[u].age <= pl.age && (u !== 'scout' || scouts < ps.scouts));
      if (!opts.length) continue;
      const pick = chooseUnit(opts, seen, s, ai, have, mil.length);
      const ok = mil.length < 5 ? canAfford(pl, UNITS[pick].cost) : affordR(UNITS[pick].cost as any);
      if (pick && ok) { cmd({ t: 'train', bld: b.id, type: pick }); have[pick] = (have[pick] || 0) + 1; }
    }
  }

  // --- market: sell big surpluses for gold
  if (count('market', true) && pl.res.gold < 150) {
    for (const r of ['food', 'wood', 'stone'] as Res[]) if (pl.res[r] > 1200) { cmd({ t: 'market', buy: false, res: r }); break; }
  }

  // --- scouting
  const scout = mil.find(u => u.type === 'scout');
  if (scout && scout.ord?.k === 'idle') {
    if (!ai.scouted || s.tick >= ai.nextScout) {
      ai.nextScout = s.tick + Math.floor((3 + rand(s) * 3) * MIN);
      const enemies = s.players.filter(o => o.alive && isEnemy(s, p, o.id));
      const e = enemies[Math.floor(rand(s) * enemies.length)];
      if (e) { const a = rand(s) < 0.5 ? 6.5 : -5.5, b = rand(s) * 10 - 5; cmd({ t: 'move', ids: [scout.id], x: clamp(e.sx + b, 2, s.N - 3), y: clamp(e.sy + a, 2, s.N - 3) }); ai.scouted = true; }
    } else {
      const a = rand(s), r = 8 + rand(s) * 14;
      cmd({ t: 'move', ids: [scout.id], x: clamp(home.x + (a - 0.5) * 2 * r, 2, s.N - 3), y: clamp(home.y + (rand(s) - 0.5) * 2 * r, 2, s.N - 3) });
    }
  }

  // --- defence: enemies near our buildings
  let threat: Ent | undefined, threatN = 0;
  for (const u of s.units) {
    if (u.dead || u.inside || !isEnemy(s, p, u.owner)) continue;
    if ((u.type === 'villager' || u.type === 'scout') && u.ord?.k !== 'attack') continue; // passing scouts aren't an attack
    if (Math.abs(u.x - home.x) < 16 && Math.abs(u.y - home.y) < 16) { threat = threat || u; threatN++; }
  }
  const underAttack = threatN >= 3; // a couple of raiders shouldn't freeze our own attack plans
  const army = mil.filter(u => u.type !== 'scout' && !u.inside);
  if (threat && s.tick >= s.peaceTicks) {
    const defenders = army.filter(u => u.ord?.k !== 'attack' && Math.abs(u.x - home.x) < 30 && Math.abs(u.y - home.y) < 30);
    if (defenders.length) cmd({ t: 'move', ids: defenders.map(u => u.id), x: threat.x, y: threat.y, am: true });
  }

  // --- attack waves
  if (peaceful) return;
  const chillRaid = s.cfg.mode === 'chill';
  if (chillRaid) {
    // friendly chill neighbours: small raids that are announced 30 seconds ahead
    const startAt = Math.max(s.peaceTicks, 10 * MIN);
    if (s.tick < startAt) return;
    const interval = (8 + rand(s) * 2) * MIN;
    if (!ai.raidWarned && army.length >= 4 && s.tick - ai.lastWave >= interval - 30 * TICK_RATE) {
      ai.raidWarned = true;
      s.events.push({ e: 'msg', text: `${pl.name} is preparing a small raid! (30 seconds)` });
    }
    if (ai.raidWarned && army.length >= 4 && s.tick - ai.lastWave >= interval && !underAttack) {
      const tgt = pickTarget(s, p, home);
      if (tgt) { cmd({ t: 'move', ids: army.slice(0, 5).map(u => u.id), x: tgt.x, y: tgt.y, am: true }); ai.lastWave = s.tick; ai.wavesSent++; ai.raidWarned = false; }
    }
    return;
  }
  if (s.tick < s.peaceTicks) return;

  // the wave in progress: gather at a flank point, then strike; pull back if it is being crushed
  if (ai.wave) {
    const w = ai.wave;
    const units = w.ids.map(id => s.ents.get(id)).filter((u): u is Ent => !!u && !u.dead && !u.inside);
    let hp = 0; for (const u of units) hp += u.hp;
    if (!units.length) ai.wave = null;
    else if (s.tick - w.t0 > 20 * TICK_RATE && hp < w.hp0 * ps.retreat && pr.think <= 20) {
      cmd({ t: 'move', ids: units.map(u => u.id), x: home.x + 1, y: home.y + 1 });
      ai.wave = null;
      ai.nextWave = Math.min(ai.nextWave, s.tick + Math.floor((1.5 + rand(s) * 1.5) * MIN));
    } else if (w.stage === 0) {
      let near = 0; for (const u of units) if (Math.abs(u.x - w.wx) < 6 && Math.abs(u.y - w.wy) < 6) near++;
      if (near >= units.length * 0.6 || s.tick - w.t0 > 50 * TICK_RATE) {
        w.stage = 1;
        const tgt = pickTarget(s, p, { x: w.wx, y: w.wy });
        if (tgt) cmd({ t: 'move', ids: units.map(u => u.id), x: tgt.x, y: tgt.y, am: true });
      }
    } else if (!underAttack) {
      // keep pushing: idle wave units continue to the next target
      const idleFar = units.filter(u => u.ord?.k === 'idle' && (Math.abs(u.x - home.x) > 18 || Math.abs(u.y - home.y) > 18));
      if (idleFar.length) { const tgt = pickTarget(s, p, idleFar[0]); if (tgt) cmd({ t: 'move', ids: idleFar.map(u => u.id), x: tgt.x, y: tgt.y, am: true }); }
    }
  }

  // small raids on enemy workers between waves (hard and up, or raider personality)
  const raids = pl.difficulty !== 'easy' && (ps.raids || ((pl.difficulty === 'hard' || pl.difficulty === 'brutal') && ai.pers !== 'turtle'));
  if (raids && s.tick >= ai.nextRaid && !underAttack) {
    const inWave = new Set(ai.wave?.ids || []);
    const pool = mil.filter(u => !u.inside && !inWave.has(u.id) && u.ord?.k !== 'attack' && Math.abs(u.x - home.x) < 25 && Math.abs(u.y - home.y) < 25)
      .sort((a, b) => UNITS[b.type].speed - UNITS[a.type].speed);
    const size = 2 + Math.floor(rand(s) * 3);
    if (pool.length >= size + (ps.raids ? 0 : 3)) {
      const tgt = ecoTarget(s, p, home);
      if (tgt) cmd({ t: 'move', ids: pool.slice(0, size).map(u => u.id), x: tgt.x, y: tgt.y, am: true });
    }
    ai.nextRaid = s.tick + Math.floor((2 + rand(s) * 2.5) * MIN);
  }

  // launch a new wave
  if (s.tick < ai.nextWave || underAttack) return;
  // don't leave right after starting an age-up (economy first) unless this is a rush
  if (ai.pers !== 'rusher' && th?.queue?.some(q => q.kind === 'tech' && (q.id === 'age2' || q.id === 'age3'))) return;
  const waveSize = Math.max(3, Math.round(pr.wave * ai.waveMul)) + ai.wavesSent * 2;
  if (army.length < waveSize) return;
  const tgt = pickTarget(s, p, home);
  if (!tgt) return;
  let main = army.slice();
  // split: a fast group hits the workers while the main army attacks
  if (main.length >= 8 && rand(s) < ps.split) {
    const fast = main.filter(u => UNITS[u.type].cls === 'cavalry' || UNITS[u.type].cls === 'archer').sort((a, b) => UNITS[b.type].speed - UNITS[a.type].speed);
    const k = Math.min(fast.length, Math.max(2, Math.round(main.length * 0.3)));
    const raiders = (k >= 2 ? fast : main).slice(0, Math.max(2, Math.min(k, Math.round(main.length * 0.3))));
    const et = ecoTarget(s, p, tgt);
    if (et && raiders.length) {
      cmd({ t: 'move', ids: raiders.map(u => u.id), x: et.x, y: et.y, am: true });
      const rs = new Set(raiders.map(u => u.id));
      main = main.filter(u => !rs.has(u.id));
    }
  }
  let hp0 = 0; for (const u of main) hp0 += u.hp;
  let wx = tgt.x, wy = tgt.y, stage = 1;
  if (rand(s) < ps.flank) {
    // come in from the side instead of the straight road
    const dx = tgt.x - home.x, dy = tgt.y - home.y, len = Math.sqrt(dx * dx + dy * dy) || 1;
    const side = rand(s) < 0.5 ? 1 : -1, off = 10 + rand(s) * 6;
    wx = clamp(tgt.x - dx / len * 10 - dy / len * off * side, 3, s.N - 4);
    wy = clamp(tgt.y - dy / len * 10 + dx / len * off * side, 3, s.N - 4);
    stage = 0;
    cmd({ t: 'move', ids: main.map(u => u.id), x: wx, y: wy });
  } else cmd({ t: 'move', ids: main.map(u => u.id), x: tgt.x, y: tgt.y, am: true });
  ai.wave = { ids: main.map(u => u.id), stage, wx, wy, t0: s.tick, hp0 };
  ai.lastWave = s.tick; ai.wavesSent++;
  ai.target = tgt.owner;
  ai.nextWave = s.tick + Math.floor(pr.interval * ps.interval * (0.75 + rand(s) * 0.5) * MIN);
}

/** an enemy economic spot worth raiding: a known drop-off camp, mill or farm, else a visible villager */
function ecoTarget(s: GameState, p: number, near: { x: number; y: number }): { x: number; y: number } | undefined {
  const f = s.fog[p];
  const opts: Ent[] = [];
  for (const b of s.blds) {
    if (b.dead || !isEnemy(s, p, b.owner) || !s.players[b.owner].alive) continue;
    if (b.type !== 'lumbercamp' && b.type !== 'miningcamp' && b.type !== 'mill' && b.type !== 'farm') continue;
    if (f[b.ty! * s.N + b.tx!] === 0) continue;
    opts.push(b);
  }
  if (opts.length) {
    opts.sort((a, b) => (Math.abs(a.x - near.x) + Math.abs(a.y - near.y)) - (Math.abs(b.x - near.x) + Math.abs(b.y - near.y)));
    const pick = opts[Math.floor(rand(s) * Math.min(3, opts.length))];
    return { x: pick.x + 1, y: pick.y + 1 };
  }
  for (const u of s.units) if (!u.dead && !u.inside && u.type === 'villager' && isEnemy(s, p, u.owner) && f[Math.floor(u.y) * s.N + Math.floor(u.x)] === 2) return { x: u.x, y: u.y };
  return undefined;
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

function chooseUnit(opts: string[], seen: Record<string, number>, s: GameState, ai: AIState, have: Record<string, number>, total: number): string {
  const bias = PERS[ai.pers].bias;
  const score = (u: string) => {
    let v = 1 + rngPeek(s, u) * 0.6 + (bias[u] || 0) + (u === ai.fav ? 0.4 : 0);
    v -= total > 3 ? ((have[u] || 0) / total) * 1.3 : 0; // keep the army mixed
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
