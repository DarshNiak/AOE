// Game balance data. All numbers live here so balancing never touches logic code.
// Times are in seconds, speeds in tiles/second, ranges in tiles.

export type Res = 'food' | 'wood' | 'stone' | 'gold';
export const RES: Res[] = ['food', 'wood', 'stone', 'gold'];
export type Cost = Partial<Record<Res, number>>;

export const TICK_RATE = 10; // simulation ticks per second (lockstep turn = 100 ms)
export const CARRY = 10;
export const MAX_POP = { standard: 100, chill: 150 };

// ---------- Resource nodes ----------
export interface NodeDef {
  id: string; name: string; res: Res; amount: number; rate: number; // base gather per second
}
export const NODES: Record<string, NodeDef> = {
  tree: { id: 'tree', name: 'Tree', res: 'wood', amount: 100, rate: 0.75 },
  berry: { id: 'berry', name: 'Berry Bush', res: 'food', amount: 125, rate: 0.85 },
  deer: { id: 'deer', name: 'Deer', res: 'food', amount: 100, rate: 1.0 },
  boar: { id: 'boar', name: 'Wild Boar', res: 'food', amount: 300, rate: 1.0 },
  gold: { id: 'gold', name: 'Gold Deposit', res: 'gold', amount: 600, rate: 0.6 },
  stone: { id: 'stone', name: 'Stone Deposit', res: 'stone', amount: 350, rate: 0.55 },
};
export const FARM_FOOD = 175;
export const FARM_RATE = 0.65;
export const FARM_RESEED: Cost = { wood: 50 };

// ---------- Units ----------
export interface UnitUpgrade {
  tech: string; name: string;
  hp?: number; atk?: number; armor?: number; parmor?: number; range?: number; bonus?: Record<string, number>;
}
export interface UnitDef {
  id: string; name: string; desc: string;
  hp: number; atk: number; range: number; minRange?: number; reload: number;
  armor: number; parmor: number; speed: number; los: number;
  cost: Cost; time: number; pop: number; age: number; from: string;
  cls: string; // villager | infantry | archer | cavalry | siege
  bonus?: Record<string, number>; // extra damage vs class (or 'building')
  proj?: 'arrow' | 'rock';
  splash?: number;
  upgrade?: UnitUpgrade;
  strong: string; weak: string;
  slot: number; // command grid slot
}

export const UNITS: Record<string, UnitDef> = {
  villager: {
    id: 'villager', name: 'Villager', desc: 'Gathers resources, builds and repairs.',
    hp: 25, atk: 3, range: 0, reload: 2, armor: 0, parmor: 0, speed: 1.2, los: 4,
    cost: { food: 50 }, time: 12, pop: 1, age: 1, from: 'townhall', cls: 'villager',
    bonus: { building: 3 }, strong: 'Economy', weak: 'Everything', slot: 0,
  },
  scout: {
    id: 'scout', name: 'Scout Rider', desc: 'Fast rider with wide vision. Good for exploring and hunting villagers.',
    hp: 45, atk: 3, range: 0, reload: 2, armor: 0, parmor: 2, speed: 1.9, los: 8,
    cost: { food: 80 }, time: 20, pop: 1, age: 1, from: 'stable', cls: 'cavalry',
    bonus: { villager: 2, archer: 3 }, strong: 'Villagers, Archers', weak: 'Spearmen', slot: 0,
  },
  militia: {
    id: 'militia', name: 'Militia', desc: 'Basic foot soldier. Cheap and sturdy.',
    hp: 40, atk: 4, range: 0, reload: 2, armor: 0, parmor: 1, speed: 1.0, los: 5,
    cost: { food: 60, gold: 20 }, time: 15, pop: 1, age: 1, from: 'barracks', cls: 'infantry',
    bonus: { building: 2, spear: 3 }, strong: 'Spearmen, Buildings', weak: 'Archers',
    upgrade: { tech: 'swordsman', name: 'Swordsman', hp: 60, atk: 9, armor: 1, parmor: 1, bonus: { building: 4, spear: 4 } },
    slot: 0,
  },
  spearman: {
    id: 'spearman', name: 'Spearman', desc: 'Long spear that stops riders in their tracks.',
    hp: 45, atk: 3, range: 0, reload: 3, armor: 0, parmor: 0, speed: 1.0, los: 5,
    cost: { food: 35, wood: 25 }, time: 15, pop: 1, age: 2, from: 'barracks', cls: 'infantry',
    bonus: { cavalry: 15 }, strong: 'Cavalry', weak: 'Archers, Swordsmen',
    upgrade: { tech: 'pikeman', name: 'Pikeman', hp: 55, atk: 4, bonus: { cavalry: 22 } },
    slot: 1,
  },
  archer: {
    id: 'archer', name: 'Archer', desc: 'Shoots arrows from a distance.',
    hp: 30, atk: 4, range: 5, reload: 2, armor: 0, parmor: 0, speed: 1.05, los: 7,
    cost: { wood: 25, gold: 45 }, time: 18, pop: 1, age: 2, from: 'archery', cls: 'archer', proj: 'arrow',
    bonus: { spear: 3, infantry: 1 }, strong: 'Infantry', weak: 'Cavalry, Skirmishers',
    upgrade: { tech: 'longbow', name: 'Longbowman', hp: 40, atk: 6, range: 6 },
    slot: 0,
  },
  skirmisher: {
    id: 'skirmisher', name: 'Skirmisher', desc: 'Cheap javelin thrower that hunts archers.',
    hp: 30, atk: 2, range: 4, reload: 3, armor: 0, parmor: 3, speed: 1.05, los: 6,
    cost: { food: 25, wood: 35 }, time: 15, pop: 1, age: 2, from: 'archery', cls: 'archer', proj: 'arrow',
    bonus: { archer: 4, spear: 3 }, strong: 'Archers', weak: 'Cavalry, Infantry', slot: 1,
  },
  knight: {
    id: 'knight', name: 'Knight', desc: 'Heavily armoured rider. Expensive and powerful.',
    hp: 100, atk: 10, range: 0, reload: 1.8, armor: 2, parmor: 2, speed: 1.5, los: 5,
    cost: { food: 60, gold: 75 }, time: 25, pop: 1, age: 3, from: 'stable', cls: 'cavalry',
    bonus: { archer: 2 }, strong: 'Archers, Siege', weak: 'Spearmen', slot: 1,
  },
  ram: {
    id: 'ram', name: 'Battering Ram', desc: 'Smashes buildings. Shrugs off arrows, weak to swords.',
    hp: 175, atk: 2, range: 0, reload: 5, armor: -3, parmor: 50, speed: 0.6, los: 3,
    cost: { wood: 160, gold: 75 }, time: 30, pop: 2, age: 3, from: 'workshop', cls: 'siege',
    bonus: { building: 90 }, strong: 'Buildings', weak: 'Melee units', slot: 0,
  },
  catapult: {
    id: 'catapult', name: 'Catapult', desc: 'Hurls boulders that crush groups and buildings.',
    hp: 70, atk: 30, range: 8, minRange: 2, reload: 7, armor: 0, parmor: 6, speed: 0.6, los: 9,
    cost: { wood: 135, gold: 135 }, time: 35, pop: 2, age: 3, from: 'workshop', cls: 'siege', proj: 'rock',
    splash: 1.2, bonus: { building: 40 }, strong: 'Massed units, Buildings', weak: 'Cavalry', slot: 1,
  },
};

// ---------- Buildings ----------
export interface BldDef {
  id: string; name: string; desc: string; size: number; hp: number; cost: Cost; time: number; los: number; age: number;
  pop?: number; drop?: Res[]; trains?: string[]; techs?: string[]; walkable?: boolean;
  attack?: { dmg: number; range: number; reload: number };
  garrison?: number; armor: number; parmor: number;
  slot: number; // slot in villager build menu (-1 = not buildable)
  key?: boolean; // counts as key building for conquest
  wall?: boolean;
}
export const BUILDINGS: Record<string, BldDef> = {
  townhall: {
    id: 'townhall', name: 'Townhall', desc: 'Heart of your town. Trains villagers, accepts all resources, advances ages.',
    size: 4, hp: 2400, cost: { wood: 275, stone: 100 }, time: 90, los: 8, age: 1, pop: 5,
    drop: ['food', 'wood', 'stone', 'gold'], trains: ['villager'], techs: ['age2', 'age3', 'wheelbarrow', 'masonry'],
    attack: { dmg: 5, range: 6, reload: 2 }, garrison: 15, armor: 3, parmor: 7, slot: 14, key: true,
  },
  house: { id: 'house', name: 'House', desc: 'Supports 5 population.', size: 2, hp: 550, cost: { wood: 25 }, time: 15, los: 2, age: 1, pop: 5, armor: 0, parmor: 7, slot: 0 },
  mill: { id: 'mill', name: 'Mill', desc: 'Food drop-off. Farm upgrades.', size: 2, hp: 600, cost: { wood: 75 }, time: 20, los: 4, age: 1, drop: ['food'], techs: ['plough'], armor: 0, parmor: 7, slot: 1 },
  lumbercamp: { id: 'lumbercamp', name: 'Lumber Camp', desc: 'Wood drop-off. Woodcutting upgrades.', size: 2, hp: 600, cost: { wood: 75 }, time: 20, los: 4, age: 1, drop: ['wood'], techs: ['axe'], armor: 0, parmor: 7, slot: 2 },
  miningcamp: { id: 'miningcamp', name: 'Mining Camp', desc: 'Gold and stone drop-off. Mining upgrades.', size: 2, hp: 600, cost: { wood: 75 }, time: 20, los: 4, age: 1, drop: ['gold', 'stone'], techs: ['goldmining', 'stonemining'], armor: 0, parmor: 7, slot: 3 },
  farm: { id: 'farm', name: 'Farm', desc: 'Endless (slow) food. Re-seeds itself for 50 wood.', size: 3, hp: 480, cost: { wood: 50 }, time: 10, los: 1, age: 1, walkable: true, armor: 0, parmor: 0, slot: 4 },
  barracks: { id: 'barracks', name: 'Barracks', desc: 'Trains infantry.', size: 3, hp: 1200, cost: { wood: 125 }, time: 30, los: 5, age: 1, trains: ['militia', 'spearman'], techs: ['swordsman', 'pikeman'], armor: 0, parmor: 7, slot: 5, key: true },
  palisade: { id: 'palisade', name: 'Palisade Wall', desc: 'Cheap wooden wall. Click and drag to place a line.', size: 1, hp: 250, cost: { wood: 2 }, time: 3, los: 1, age: 1, armor: 2, parmor: 5, slot: 6, wall: true },
  tower: { id: 'tower', name: 'Watch Tower', desc: 'Shoots arrows at enemies. Garrison villagers inside for safety.', size: 1, hp: 700, cost: { wood: 100, stone: 100 }, time: 40, los: 9, age: 2, attack: { dmg: 5, range: 7, reload: 2 }, garrison: 3, armor: 1, parmor: 7, slot: 7 },
  stonewall: { id: 'stonewall', name: 'Stone Wall', desc: 'Strong wall. Click and drag to place a line.', size: 1, hp: 1200, cost: { stone: 5 }, time: 5, los: 1, age: 2, armor: 8, parmor: 10, slot: 8, wall: true },
  archery: { id: 'archery', name: 'Archery Range', desc: 'Trains ranged units.', size: 3, hp: 1200, cost: { wood: 150 }, time: 30, los: 5, age: 2, trains: ['archer', 'skirmisher'], techs: ['longbow'], armor: 0, parmor: 7, slot: 9, key: true },
  stable: { id: 'stable', name: 'Stable', desc: 'Trains cavalry.', size: 3, hp: 1200, cost: { wood: 150 }, time: 30, los: 5, age: 2, trains: ['scout', 'knight'], techs: ['barding'], armor: 0, parmor: 7, slot: 10, key: true },
  blacksmith: { id: 'blacksmith', name: 'Blacksmith', desc: 'Weapon and armour upgrades.', size: 3, hp: 1200, cost: { wood: 150 }, time: 30, los: 4, age: 2, techs: ['forging', 'fletching', 'scalemail', 'ironcasting', 'bodkin', 'chainmail'], armor: 0, parmor: 7, slot: 11 },
  market: { id: 'market', name: 'Market', desc: 'Buy and sell resources for gold.', size: 3, hp: 1200, cost: { wood: 175 }, time: 35, los: 4, age: 2, armor: 0, parmor: 7, slot: 12 },
  workshop: { id: 'workshop', name: 'Siege Workshop', desc: 'Builds rams and catapults.', size: 3, hp: 1200, cost: { wood: 200 }, time: 40, los: 5, age: 3, trains: ['ram', 'catapult'], armor: 0, parmor: 7, slot: 13, key: true },
  keep: { id: 'keep', name: 'Keep', desc: 'Stone stronghold that rains arrows on attackers.', size: 4, hp: 4000, cost: { stone: 500 }, time: 120, los: 10, age: 3, attack: { dmg: 10, range: 8, reload: 2 }, garrison: 10, armor: 8, parmor: 11, slot: 15, key: true },
};
export const BUILD_MENU = ['house', 'mill', 'lumbercamp', 'miningcamp', 'farm', 'barracks', 'palisade', 'tower', 'stonewall', 'archery', 'stable', 'blacksmith', 'market', 'workshop', 'townhall', 'keep'];

// ---------- Technologies ----------
export interface TechDef { id: string; name: string; desc: string; cost: Cost; time: number; age: number; at: string; req?: string }
export const TECHS: Record<string, TechDef> = {
  age2: { id: 'age2', name: 'Advance to Township Age', desc: 'Unlocks ranged units, cavalry, towers, stone walls, Blacksmith and Market. Needs 2 of: Mill, Lumber Camp, Mining Camp, Barracks.', cost: { food: 400 }, time: 60, age: 1, at: 'townhall' },
  age3: { id: 'age3', name: 'Advance to Kingdom Age', desc: 'Unlocks Knights, siege, the Keep and elite upgrades. Needs 2 of: Archery Range, Stable, Blacksmith, Market.', cost: { food: 700, gold: 400 }, time: 90, age: 2, at: 'townhall', req: 'age2' },
  wheelbarrow: { id: 'wheelbarrow', name: 'Wheelbarrow', desc: 'Villagers carry +4 and move 10% faster.', cost: { food: 175, wood: 50 }, time: 30, age: 2, at: 'townhall' },
  masonry: { id: 'masonry', name: 'Masonry', desc: 'Buildings get +20% hit points.', cost: { stone: 100, wood: 100 }, time: 35, age: 2, at: 'townhall' },
  axe: { id: 'axe', name: 'Double-Bit Axe', desc: 'Woodcutters work 20% faster.', cost: { food: 75, wood: 50 }, time: 20, age: 1, at: 'lumbercamp' },
  goldmining: { id: 'goldmining', name: 'Gold Mining', desc: 'Gold miners work 20% faster.', cost: { food: 100, wood: 75 }, time: 25, age: 1, at: 'miningcamp' },
  stonemining: { id: 'stonemining', name: 'Stone Mining', desc: 'Stone miners work 20% faster.', cost: { food: 100, wood: 75 }, time: 25, age: 1, at: 'miningcamp' },
  plough: { id: 'plough', name: 'Heavy Plough', desc: 'Farmers work 20% faster and farms hold +75 food.', cost: { food: 125, wood: 75 }, time: 30, age: 2, at: 'mill' },
  swordsman: { id: 'swordsman', name: 'Swordsman Upgrade', desc: 'Militia become Swordsmen: more HP, attack and armour.', cost: { food: 100, gold: 40 }, time: 30, age: 2, at: 'barracks' },
  pikeman: { id: 'pikeman', name: 'Pikeman Upgrade', desc: 'Spearmen become Pikemen: deadlier against cavalry.', cost: { food: 215, gold: 90 }, time: 35, age: 3, at: 'barracks' },
  longbow: { id: 'longbow', name: 'Longbow Upgrade', desc: 'Archers become Longbowmen: +range, +attack, +HP.', cost: { food: 150, gold: 120 }, time: 35, age: 3, at: 'archery' },
  barding: { id: 'barding', name: 'Barding', desc: 'Cavalry get +1 armour and +1 pierce armour.', cost: { food: 150, gold: 50 }, time: 30, age: 2, at: 'stable' },
  forging: { id: 'forging', name: 'Forging', desc: 'Infantry and cavalry +1 attack.', cost: { food: 150 }, time: 30, age: 2, at: 'blacksmith' },
  ironcasting: { id: 'ironcasting', name: 'Iron Casting', desc: 'Infantry and cavalry +1 attack.', cost: { food: 220, gold: 120 }, time: 40, age: 3, at: 'blacksmith', req: 'forging' },
  fletching: { id: 'fletching', name: 'Fletching', desc: 'Archers, towers and Townhall +1 attack and +1 range.', cost: { food: 100, gold: 50 }, time: 30, age: 2, at: 'blacksmith' },
  bodkin: { id: 'bodkin', name: 'Bodkin Arrow', desc: 'Archers, towers and Townhall +1 attack and +1 range.', cost: { food: 200, gold: 100 }, time: 40, age: 3, at: 'blacksmith', req: 'fletching' },
  scalemail: { id: 'scalemail', name: 'Scale Mail', desc: 'Infantry +1 armour and +1 pierce armour.', cost: { food: 100 }, time: 30, age: 2, at: 'blacksmith' },
  chainmail: { id: 'chainmail', name: 'Chain Mail', desc: 'Infantry +1 armour and +1 pierce armour.', cost: { food: 200, gold: 100 }, time: 40, age: 3, at: 'blacksmith', req: 'scalemail' },
};
export const AGE_NAMES = ['', 'Settlement Age', 'Township Age', 'Kingdom Age'];
export const AGE_REQ: Record<number, string[]> = {
  2: ['mill', 'lumbercamp', 'miningcamp', 'barracks'],
  3: ['archery', 'stable', 'blacksmith', 'market'],
};

// ---------- Players ----------
export const PLAYER_COLORS = ['#2f6fe0', '#d93a33', '#2fa84a', '#e8b52a', '#8a46c8', '#ec7b25', '#25b5c2', '#e05aa8'];
export const PLAYER_COLOR_NAMES = ['Blue', 'Red', 'Green', 'Yellow', 'Purple', 'Orange', 'Cyan', 'Pink'];

export interface StartRes { food: number; wood: number; stone: number; gold: number }
export const START_RES: Record<'standard' | 'chill', StartRes> = {
  standard: { food: 250, wood: 250, stone: 150, gold: 100 },
  chill: { food: 500, wood: 500, stone: 300, gold: 300 },
};

export function costText(c: Cost): string {
  const names: Record<Res, string> = { food: 'Food', wood: 'Wood', stone: 'Stone', gold: 'Gold' };
  return RES.filter(r => c[r]).map(r => `${c[r]} ${names[r]}`).join(', ');
}
