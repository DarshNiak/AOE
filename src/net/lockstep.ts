// Drivers decide which commands run on each simulation turn.
// Local: commands run on the next turn.
// Lockstep (multiplayer): the host collects every player's commands for a turn,
// then broadcasts the bundle; all machines run the same turn with the same commands.
import type { Cmd, GameState, PCmd } from '../sim/types';
import { stateHash } from '../sim/sim';
import type { Transport } from './transport';

export const DELAY = 3; // turns of input delay (300 ms)

export interface Driver {
  issue(c: Cmd): void;
  /** commands for the next turn, or null if we must wait for the network */
  next(s: GameState): PCmd[] | null;
  /** called after a turn has been simulated */
  after(s: GameState): void;
  waitingFor(): string;
  backlog(): number;
  close(): void;
  onDesync?: (turn: number) => void;
  onHostLeft?: () => void;
  onPlayerLeft?: (p: number) => void;
}

export class LocalDriver implements Driver {
  q: Cmd[] = [];
  constructor(public me: number) {}
  issue(c: Cmd) { this.q.push(c); }
  next(): PCmd[] { const out = this.q.map(c => ({ ...c, p: this.me } as PCmd)); this.q = []; return out; }
  after() {}
  waitingFor() { return ''; }
  backlog() { return 0; }
  close() {}
}

interface InMsg { t: 'in'; turn: number; cmds: Cmd[]; hash?: [number, number] }
interface TurnMsg { t: 'turn'; turn: number; cmds: PCmd[] }

export class HostDriver implements Driver {
  q: Cmd[] = [];
  inputs = new Map<number, Map<number, Cmd[]>>(); // turn -> player -> cmds
  turn = 0;
  hashes = new Map<number, number>();
  remote: Map<string, number>; // peerId -> player index
  dropped = new Set<number>();
  pendingResign: number[] = [];
  onDesync?: (turn: number) => void;
  onPlayerLeft?: (p: number) => void;
  constructor(public me: number, public net: Transport, remote: Map<string, number>, public names: string[]) {
    this.remote = remote;
    net.onMessage((m: any, from) => {
      if (!m || m.t !== 'in') return;
      const p = this.remote.get(from);
      if (p === undefined || this.dropped.has(p)) return;
      const im = m as InMsg;
      let tm = this.inputs.get(im.turn);
      if (!tm) { tm = new Map(); this.inputs.set(im.turn, tm); }
      tm.set(p, im.cmds);
      if (im.hash) {
        const mine = this.hashes.get(im.hash[0]);
        if (mine !== undefined && mine !== im.hash[1]) this.onDesync?.(im.hash[0]);
      }
    });
    net.onLeave((id) => {
      const p = this.remote.get(id);
      if (p === undefined || this.dropped.has(p)) return;
      this.dropped.add(p);
      this.pendingResign.push(p);
      this.onPlayerLeft?.(p);
    });
  }
  issue(c: Cmd) { this.q.push(c); }
  next(): PCmd[] | null {
    const T = this.turn;
    const tm = this.inputs.get(T);
    if (T >= DELAY) {
      for (const p of this.remote.values()) {
        if (this.dropped.has(p)) continue;
        if (!tm || !tm.has(p)) return null;
      }
    }
    // host's own commands for this turn were scheduled DELAY turns ago
    const own = this.inputs.get(T)?.get(this.me) || [];
    const all: PCmd[] = [];
    const players = new Set<number>([this.me, ...this.remote.values()]);
    for (const p of [...players].sort((a, b) => a - b)) {
      const cs = p === this.me ? own : tm?.get(p) || [];
      if (this.dropped.has(p) && p !== this.me) continue;
      for (const c of cs) all.push({ ...c, p } as PCmd);
    }
    while (this.pendingResign.length) all.push({ t: 'resign', p: this.pendingResign.shift()! });
    this.inputs.delete(T);
    // schedule commands issued now
    const fut = T + DELAY;
    let fm = this.inputs.get(fut);
    if (!fm) { fm = new Map(); this.inputs.set(fut, fm); }
    fm.set(this.me, [...(fm.get(this.me) || []), ...this.q]);
    this.q = [];
    const msg: TurnMsg = { t: 'turn', turn: T, cmds: all };
    this.net.send(msg);
    return all;
  }
  after(s: GameState) {
    if (this.turn % 50 === 0) { this.hashes.set(this.turn, stateHash(s)); if (this.hashes.size > 20) this.hashes.delete(Math.min(...this.hashes.keys())); }
    this.turn++;
  }
  waitingFor(): string {
    const tm = this.inputs.get(this.turn);
    const missing: string[] = [];
    for (const p of this.remote.values()) if (!this.dropped.has(p) && (!tm || !tm.has(p))) missing.push(this.names[p]);
    return missing.join(', ');
  }
  backlog() { return 0; }
  close() { this.net.close(); }
}

export class ClientDriver implements Driver {
  q: Cmd[] = [];
  bundles = new Map<number, PCmd[]>();
  turn = 0;
  onDesync?: (turn: number) => void;
  onHostLeft?: () => void;
  constructor(public me: number, public net: Transport, public hostId: string) {
    net.onMessage((m: any, from) => {
      if (from !== hostId || !m || m.t !== 'turn') return;
      this.bundles.set(m.turn, m.cmds);
    });
    net.onLeave((id) => { if (id === hostId) this.onHostLeft?.(); });
    for (let t = 0; t < DELAY; t++) this.sendInput(t, []);
  }
  sendInput(turn: number, cmds: Cmd[], hash?: [number, number]) {
    const m: InMsg = { t: 'in', turn, cmds };
    if (hash) m.hash = hash;
    this.net.send(m, this.hostId);
  }
  issue(c: Cmd) { this.q.push(c); }
  next(): PCmd[] | null {
    const b = this.bundles.get(this.turn);
    if (!b) return null;
    this.bundles.delete(this.turn);
    return b;
  }
  after(s: GameState) {
    const hash: [number, number] | undefined = this.turn % 50 === 0 ? [this.turn, stateHash(s)] : undefined;
    this.sendInput(this.turn + DELAY, this.q, hash);
    this.q = [];
    this.turn++;
  }
  waitingFor() { return 'host'; }
  backlog() { return this.bundles.size; }
  close() { this.net.close(); }
}
