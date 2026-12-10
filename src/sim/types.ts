import type { Res } from './data';

export type Mode = 'standard' | 'chill';
export type MapType = 'grassland' | 'forest' | 'highlands';
export type Difficulty = 'easy' | 'normal' | 'hard' | 'brutal';
export type ChillAI = 'peaceful' | 'friendly';

export interface PlayerSlot {
  name: string;
  kind: 'human' | 'ai';
  peerId?: string; // multiplayer: owning peer
  color: number;
  team: number; // 0 = no team (free for all)
  difficulty: Difficulty;
}

export interface GameConfig {
  seed: number;
  mode: Mode;
  mapType: MapType;
  mapSize: number; // tiles per side
  peaceMinutes: number;
  reveal: boolean;
  timerMinutes: number; // 0 = off (standard only)
  chillAI: ChillAI;
  players: PlayerSlot[];
}

export interface Order {
  k: 'idle' | 'move' | 'gather' | 'build' | 'attack' | 'garrison';
  t?: number; // target entity id
  x?: number; y?: number; // destination
  am?: boolean; // attack-move
  st?: number; // gather state: 0 going to resource / gathering, 1 returning to drop-off
  rk?: string; // resource node kind remembered (tree, berry, farm...)
}

export interface QItem { kind: 'unit' | 'tech'; id: string; t: number } // t = ticks of progress

export interface Ent {
  id: number;
  k: 0 | 1 | 2; // 0 unit, 1 building, 2 resource node
  type: string;
  owner: number; // -1 = nature
  x: number; y: number; // centre, in tile units
  hp: number;
  // units
  ord?: Order;
  path?: number[]; pi?: number;
  carry?: number; carryRes?: Res;
  cd?: number; // attack cooldown (ticks)
  anim?: number; // 0 idle, 1 walk, 2 work, 3 attack (for the renderer)
  face?: number; // 1 right, -1 left
  inside?: number; // id of building the unit is garrisoned in
  stuck?: number; lx?: number; ly?: number; // stuck detection
  pt?: number; gx?: number; gy?: number; // what the current path leads to
  po?: Order; // order to restore after the town bell
  dead?: boolean;
  wt?: number; // ticks spent waiting next to a crowded resource
  // buildings
  tx?: number; ty?: number; // top-left tile
  built?: boolean; prog?: number; // build progress 0..1
  queue?: QItem[];
  rally?: { x: number; y: number; t?: number };
  gar?: number[];
  farmer?: number;
  builders?: number; bc?: number; // builders this tick / last tick
  // resource node or farm food
  amt?: number;
}

export interface Mods {
  gather: Record<string, number>; // per node kind multiplier (tree, berry, deer, boar, gold, stone, farm)
  carry: number; villSpeed: number;
  atk: Record<string, number>; // per unit class
  armor: Record<string, number>; parmor: Record<string, number>;
  range: number; bldHp: number; farmFood: number;
}

export interface Stats {
  gathered: Record<Res, number>;
  kills: number; lost: number; razed: number; trained: number; techs: number;
  ageTimes: number[];
}

export interface Player {
  id: number; name: string; color: number; team: number; human: boolean; difficulty: Difficulty;
  res: Record<Res, number>;
  age: number; techs: Record<string, boolean>;
  pop: number; popCap: number;
  alive: boolean; noKeyTicks: number;
  mods: Mods; stats: Stats;
  sx: number; sy: number; // start position
  resigned?: boolean;
}

export interface Proj {
  id: number; kind: 'arrow' | 'rock';
  owner: number; src: number; target: number;
  x0: number; y0: number; x1: number; y1: number;
  t: number; T: number; // progress ticks / total
  dmg: number; melee: boolean; bonus?: Record<string, number>; splash?: number;
}

export interface GameEvent {
  e: 'hit' | 'die' | 'built' | 'trained' | 'tech' | 'age' | 'attacked' | 'chop' | 'mine' | 'shoot' | 'msg' | 'defeat' | 'win' | 'housing' | 'drop';
  x?: number; y?: number; p?: number; type?: string; text?: string; id?: number;
}

export type AIPersonality = 'balanced' | 'rusher' | 'boomer' | 'turtle' | 'raider';
export interface AIWave { ids: number[]; stage: number; wx: number; wy: number; t0: number; hp0: number }
export interface AIState {
  p: number; nextThink: number; attackAt: number; lastWave: number; wavesSent: number;
  scouted: boolean; target: number; buildFails: number; raidWarned: boolean;
  // personality & variety (rolled once per game from the shared seed, so lockstep stays in sync)
  pers: AIPersonality; fav: string; waveMul: number; nextWave: number; nextRaid: number; nextScout: number;
  walled: boolean; wave: AIWave | null;
}

export interface GameState {
  tick: number; seed: number; rng: number; N: number;
  cfg: GameConfig;
  terrain: Uint8Array; // 0 grass, 1 dirt, 2 sand, 3 water, 4 forest floor, 5 rocky
  block: Uint8Array;   // 0 free, 1 water, 2 building, 3 resource
  resAt: Int32Array;   // resource node id per tile
  bldAt: Int32Array;   // building id per tile (including walkable farms)
  ents: Map<number, Ent>;
  units: Ent[]; blds: Ent[];
  nextId: number;
  players: Player[];
  projs: Proj[];
  fog: Uint8Array[]; // per player: 0 unexplored, 1 explored, 2 visible
  ai: AIState[];
  events: GameEvent[];
  over: boolean; winners: number[];
  peaceTicks: number; endTick: number;
  lastAlert: number[];
  cache?: Map<string, UStat>;
  market: Record<string, number>; // gold price for 100 units of food/wood/stone
}

export interface UStat {
  name: string; hp: number; atk: number; range: number; minRange: number; reload: number;
  armor: number; parmor: number; speed: number; los: number; bonus: Record<string, number>;
}

export type Cmd =
  | { t: 'move'; ids: number[]; x: number; y: number; am?: boolean }
  | { t: 'gather'; ids: number[]; target: number }
  | { t: 'attack'; ids: number[]; target: number }
  | { t: 'build'; ids: number[]; type: string; x: number; y: number }
  | { t: 'wall'; ids: number[]; type: string; x0: number; y0: number; x1: number; y1: number }
  | { t: 'repair'; ids: number[]; target: number }
  | { t: 'garrison'; ids: number[]; target: number }
  | { t: 'ungarrison'; bld: number }
  | { t: 'train'; bld: number; type: string; n?: number }
  | { t: 'research'; bld: number; tech: string }
  | { t: 'cancel'; bld: number; i: number }
  | { t: 'rally'; bld: number; x: number; y: number; target?: number }
  | { t: 'stop'; ids: number[] }
  | { t: 'delete'; ids: number[] }
  | { t: 'bell'; on: boolean }
  | { t: 'market'; buy: boolean; res: Res }
  | { t: 'resign' };

export type PCmd = Cmd & { p: number };
