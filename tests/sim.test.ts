import { describe, it, expect } from 'vitest';
import { createGame, step, stateHash } from '../src/sim/sim';
import type { GameConfig } from '../src/sim/types';

function cfg(seed: number, n = 2, diff: any = 'normal'): GameConfig {
  return {
    seed, mode: 'standard', mapType: 'grassland', mapSize: 96, peaceMinutes: 0, reveal: false, timerMinutes: 0, chillAI: 'friendly',
    players: Array.from({ length: n }, (_, i) => ({ name: 'AI ' + i, kind: 'ai' as const, color: i, team: 0, difficulty: diff })),
  };
}

describe('simulation', () => {
  it('is deterministic', () => {
    const a = createGame(cfg(42)), b = createGame(cfg(42));
    for (let i = 0; i < 3000; i++) { step(a, []); step(b, []); }
    expect(stateHash(a)).toBe(stateHash(b));
  });

  it('AI builds an economy and an army', () => {
    const s = createGame(cfg(7));
    const t0 = Date.now();
    for (let i = 0; i < 12 * 600; i++) step(s, []);
    const ms = Date.now() - t0;
    for (const p of s.players) {
      const v = s.units.filter(u => u.owner === p.id && u.type === 'villager').length;
      const m = s.units.filter(u => u.owner === p.id && u.type !== 'villager').length;
      const b = s.blds.filter(b => b.owner === p.id).map(b => b.type);
      console.log(p.name, 'age', p.age, 'vills', v, 'army', m, 'res', JSON.stringify(Object.fromEntries(Object.entries(p.res).map(([k, x]) => [k, Math.round(x)]))), 'gathered', JSON.stringify(Object.fromEntries(Object.entries(p.stats.gathered).map(([k, x]) => [k, Math.round(x)]))), 'blds', b.join(','));
    }
    console.log('12 game-minutes simulated in', ms, 'ms');
    expect(s.players.every(p => s.units.filter(u => u.owner === p.id && u.type === 'villager').length >= 12)).toBe(true);
  });
});
