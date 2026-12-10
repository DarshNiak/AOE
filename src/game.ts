import { BUILDINGS, PLAYER_COLORS, TECHS, UNITS, TICK_RATE } from './sim/data';
import type { Cmd, Ent, GameConfig, GameEvent, GameState } from './sim/types';
import { createGame, entMaxHp, serialize, step } from './sim/sim';
import { Renderer, type Overlay } from './render/renderer';
import { Hud } from './ui/hud';
import { Input } from './ui/input';
import type { Driver } from './net/lockstep';
import type { Transport } from './net/transport';
import { combatPulse, setVolumes, settings as audioSettings, sfx } from './audio';

export interface GameOptions {
  cfg: GameConfig; me: number; driver: Driver; mp: boolean; net?: Transport;
  saved?: GameState; tutorial?: boolean; onExit: () => void;
}

export const userSettings = {
  edgeScroll: true,
  load() {
    try {
      const o = JSON.parse(localStorage.getItem('roc-settings') || '{}');
      if (typeof o.edgeScroll === 'boolean') this.edgeScroll = o.edgeScroll;
      if (typeof o.sfx === 'number') audioSettings.sfx = o.sfx;
      if (typeof o.music === 'number') audioSettings.music = o.music;
    } catch { /* ignore */ }
  },
  save() { localStorage.setItem('roc-settings', JSON.stringify({ edgeScroll: this.edgeScroll, sfx: audioSettings.sfx, music: audioSettings.music })); },
};

export class Game {
  s: GameState; me: number; mp: boolean; tutorial: boolean;
  r: Renderer; hud: Hud; input: Input; driver: Driver; net?: Transport;
  root: HTMLElement; canvas: HTMLCanvasElement;
  sel = new Set<number>();
  groups: number[][] = [];
  menu: 'main' | 'eco' | 'mil' = 'main';
  place: { type: string } | null = null;
  amove = false;
  speed = 1; paused = false; running = true;
  acc = 0; lastT = 0;
  waiting = '';
  waitSince = 0;
  pings: { x: number; y: number; t: number }[] = [];
  lastAlert: [number, number] | null = null;
  overlay: Overlay = {};
  settings = userSettings;
  endShown = false;
  lastSave = 0;
  onExit: () => void;

  constructor(parent: HTMLElement, o: GameOptions) {
    this.me = o.me; this.mp = o.mp; this.driver = o.driver; this.net = o.net; this.onExit = o.onExit;
    this.tutorial = !!o.tutorial;
    this.s = o.saved || createGame(o.cfg);
    this.root = document.createElement('div'); this.root.id = 'game';
    parent.appendChild(this.root);
    this.canvas = document.createElement('canvas'); this.canvas.id = 'view';
    this.root.appendChild(this.canvas);
    this.r = new Renderer(this.canvas);
    this.r.me = this.me;
    this.r.buildTerrain(this.s);
    this.r.buildMinimap(this.s);
    this.input = new Input(this, this.canvas);
    this.hud = new Hud(this, this.root);
    const p = this.s.players[this.me];
    const th = this.s.blds.find(b => b.owner === this.me && b.type === 'townhall');
    if (window.innerHeight < 560 || window.innerWidth < 640) this.r.cam.z = 0.8; // phones: see a bit more of the map
    this.r.centerOn(th ? th.x + 1 : p.sx, th ? th.y + 1 : p.sy);
    window.addEventListener('resize', this.onResize);
    if (this.net) this.net.onMessage((m: any, from) => {
      if (m && m.t === 'chat') {
        const pl = this.s.players.find(x => this.s.cfg.players[x.id].peerId === from);
        this.hud.chat(m.name, pl ? PLAYER_COLORS[pl.color] : '#fff', m.text);
        sfx('click');
      }
    });
    this.driver.onDesync = (t) => this.hud.toast(`Warning: games went out of sync at turn ${t}. Results may differ between players.`, 'bad');
    this.driver.onHostLeft = () => { this.hud.toast('The host left the game.', 'bad'); this.waiting = 'host (disconnected)'; };
    this.driver.onPlayerLeft = (pi) => this.hud.toast(`${this.s.players[pi].name} disconnected and was removed from the game.`, 'bad');
    const menuHint = document.body.classList.contains('touch') ? 'Tap ☰ for the menu and help.' : 'Press F10 for the menu and help.';
    this.hud.toast(this.s.cfg.mode === 'chill' ? 'Chill mode: build at your own pace. ' + menuHint : 'Gather, build and conquer! ' + menuHint);
    (window as any).__roc = this; // handy for debugging from the console
    requestAnimationFrame(this.loop);
  }

  onResize = () => this.r.resize();

  // ------------------------------------------------ main loop
  loop = (t: number) => {
    if (!this.running) return;
    const dt = this.lastT ? Math.min(0.1, (t - this.lastT) / 1000) : 0.016;
    this.lastT = t;
    const TURN = 1000 / TICK_RATE;
    if (!this.paused) this.acc += dt * 1000 * (this.mp ? 1 : this.speed);
    let steps = 0;
    this.waiting = '';
    while (this.acc >= TURN && steps < 10) {
      const cmds = this.driver.next(this.s);
      if (!cmds) {
        if (!this.waitSince) this.waitSince = t;
        if (t - this.waitSince > 700) this.waiting = this.driver.waitingFor();
        this.acc = Math.min(this.acc, TURN);
        break;
      }
      this.waitSince = 0;
      this.r.snapshot(this.s);
      step(this.s, cmds);
      this.driver.after(this.s);
      this.handleEvents(this.s.events);
      this.acc -= TURN;
      steps++;
    }
    // clients that fall behind catch up
    if (this.driver.backlog() > 2) this.acc += TURN;
    const alpha = Math.max(0, Math.min(1, this.acc / TURN));
    this.input.update(dt);
    // drop dead entities from the selection
    for (const id of this.sel) { const e = this.s.ents.get(id); if (!e || e.dead || e.inside) this.sel.delete(id); }
    this.r.render(this.s, alpha, this.sel, this.overlay, dt);
    this.hud.update(t);
    if (this.s.over && !this.endShown) { this.endShown = true; setTimeout(() => { this.hud.showEnd(); sfx(this.s.winners.includes(this.me) ? 'win' : 'lose'); }, 1200); }
    if (!this.mp && this.s.cfg.mode === 'chill' && this.s.tick - this.lastSave > 1200) { this.lastSave = this.s.tick; this.save(); }
    requestAnimationFrame(this.loop);
  };

  handleEvents(evs: GameEvent[]) {
    const s = this.s, me = this.me;
    this.r.onEvents(s, evs);
    const fog = s.fog[me];
    const vis = (e: GameEvent) => e.x !== undefined && fog[Math.floor(e.y!) * s.N + Math.floor(e.x)] === 2;
    for (const e of evs) {
      switch (e.e) {
        case 'attacked':
          if (e.p === me) {
            sfx('alert', 8);
            this.hud.toast(e.type === 'building' ? 'Your buildings are under attack!' : e.type === 'villager' ? 'Your villagers are under attack!' : 'Your army is fighting!', 'bad');
            this.pings.push({ x: e.x!, y: e.y!, t: this.r.time });
            this.lastAlert = [e.x!, e.y!];
          }
          break;
        case 'hit': if (vis(e)) { sfx(e.type === 'melee' ? 'sword' : e.type === 'rock' ? 'rock' : 'arrow', 0.12); combatPulse(); } break;
        case 'chop': if (vis(e) && this.onScreen(e)) sfx(e.type === 'build' ? 'build' : 'chop', 0.25); break;
        case 'mine': if (vis(e) && this.onScreen(e) && (e.type === 'gold' || e.type === 'stone')) sfx('mine', 0.3); break;
        case 'die': if (vis(e)) sfx(BUILDINGS[e.type!] ? 'collapse' : 'die', 0.15); break;
        case 'built': if (e.p === me) { sfx('built'); this.hud.toast(`${BUILDINGS[e.type!].name} completed`); } break;
        case 'trained': if (e.p === me) sfx('trained', 0.3); break;
        case 'tech': if (e.p === me && e.type !== 'age2' && e.type !== 'age3') { sfx('tech'); this.hud.toast(`Research complete: ${TECHS[e.type!].name}`, 'good'); } break;
        case 'age': sfx(e.p === me ? 'age' : 'tech'); this.hud.toast(e.text!, e.p === me ? 'good' : ''); break;
        case 'housing': if (e.p === me) this.hud.toast(e.text!); break;
        case 'msg': if (e.p === undefined || e.p === me) this.hud.toast(e.text!); break;
        case 'defeat': this.hud.toast(e.text!, e.p === me ? 'bad' : 'good'); break;
      }
    }
  }
  onScreen(e: GameEvent) {
    const [sx, sy] = this.r.toScreen(e.x!, e.y!);
    return sx > 0 && sy > 0 && sx < this.r.W && sy < this.r.H;
  }

  // ------------------------------------------------ helpers used by UI
  selected(): Ent[] {
    const out: Ent[] = [];
    for (const id of this.sel) { const e = this.s.ents.get(id); if (e && !e.dead) out.push(e); }
    // own units first, keep a stable order
    return out.sort((a, b) => (a.owner === this.me ? 0 : 1) - (b.owner === this.me ? 0 : 1) || a.k - b.k || a.id - b.id);
  }
  selectedOwnUnits(): Ent[] { return this.selected().filter(e => e.owner === this.me && e.k === 0); }
  maxHp(e: Ent) { return entMaxHp(this.s, e); }
  issue(c: Cmd) { this.driver.issue(c); }
  marker(x: number, y: number, col: string) { this.overlay.target = { x, y, t: this.r.time, col }; }
  startPlacement(type: string) { this.place = { type }; this.amove = false; this.input.wallStart = null; this.input.onPlacementStart(); }
  cancelPlacement() { this.place = null; this.overlay.ghost = undefined; this.input.wallStart = null; }
  cycleSpeed() {
    const sp = [1, 1.5, 2, 0.5];
    this.speed = sp[(sp.indexOf(this.speed) + 1) % sp.length];
    this.hud.el.speedBtn.textContent = this.speed + '×';
  }
  sendChat(text: string) {
    if (!this.net) return;
    const p = this.s.players[this.me];
    this.net.send({ t: 'chat', name: p.name, text });
    this.hud.chat(p.name, PLAYER_COLORS[p.color], text);
  }
  save() {
    try {
      localStorage.setItem('roc-save', serialize(this.s));
      localStorage.setItem('roc-save-meta', JSON.stringify({ me: this.me, when: Date.now(), mode: this.s.cfg.mode, min: Math.floor(this.s.tick / 600) }));
    } catch { this.hud.toast('Could not save (browser storage full?)', 'bad'); }
  }
  showSettings(o: HTMLElement, back: () => void) {
    o.innerHTML = `<div class="dialog"><h2>Settings</h2>
      <label>Sound effects <input type="range" min="0" max="1" step="0.05" id="sfxV" value="${audioSettings.sfx}"></label>
      <label>Music <input type="range" min="0" max="1" step="0.05" id="musV" value="${audioSettings.music}"></label>
      <label><input type="checkbox" id="edgeS" ${this.settings.edgeScroll ? 'checked' : ''}> Scroll when the mouse touches the screen edge</label>
      <button id="setBack">Back</button></div>`;
    const sv = o.querySelector('#sfxV') as HTMLInputElement, mv = o.querySelector('#musV') as HTMLInputElement, es = o.querySelector('#edgeS') as HTMLInputElement;
    const apply = () => { setVolumes(Number(sv.value), Number(mv.value)); this.settings.edgeScroll = es.checked; this.settings.save(); };
    sv.oninput = apply; mv.oninput = apply; es.onchange = apply;
    (o.querySelector('#setBack') as HTMLElement).onclick = back;
  }
  exit() {
    this.running = false;
    this.input.dispose();
    window.removeEventListener('resize', this.onResize);
    this.driver.close();
    this.root.remove();
    this.onExit();
  }
}

export { UNITS };
