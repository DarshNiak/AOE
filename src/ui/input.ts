import { BUILDINGS, UNITS } from '../sim/data';
import type { Ent } from '../sim/types';
import { canAfford as canAffordCost, canPlace, isAlly, isEnemy } from '../sim/sim';
import type { Game } from '../game';
import { KEYS } from './hud';
import { initAudio, sfx } from '../audio';

export class Input {
  mx = 0; my = 0; down = false; dragStart: [number, number] | null = null;
  midDrag: [number, number, number, number] | null = null;
  keys = new Set<string>();
  lastClick = { t: 0, id: 0 };
  lastGroup = { n: -1, t: 0 };
  idleIdx = 0;
  inside = false; // becomes true after the first real mouse move
  wallStart: [number, number] | null = null;

  constructor(public game: Game, public canvas: HTMLCanvasElement) {
    canvas.addEventListener('mousedown', this.onDown);
    window.addEventListener('mousemove', this.onMove);
    window.addEventListener('mouseup', this.onUp);
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('keyup', e => this.keys.delete(e.key));
    document.addEventListener('mouseleave', () => { this.inside = false; });
    document.addEventListener('mouseenter', () => { this.inside = true; });
    window.addEventListener('blur', () => { this.keys.clear(); this.inside = false; });
  }
  dispose() {
    this.canvas.removeEventListener('mousedown', this.onDown);
    window.removeEventListener('mousemove', this.onMove);
    window.removeEventListener('mouseup', this.onUp);
    window.removeEventListener('keydown', this.onKey);
  }
  setCursor(c: string) { this.canvas.style.cursor = c; }
  toast(t: string) { this.game.hud.toast(t); }

  // ------------------------------------------------ camera
  update(dt: number) {
    const r = this.game.r;
    let dx = 0, dy = 0;
    const edge = 6;
    if (this.inside && document.hasFocus() && !this.midDrag && this.game.settings.edgeScroll) {
      if (this.mx < edge) dx -= 1; if (this.mx > r.W - edge) dx += 1;
      if (this.my < edge) dy -= 1; if (this.my > r.H - edge) dy += 1;
    }
    if (this.keys.has('ArrowLeft')) dx -= 1; if (this.keys.has('ArrowRight')) dx += 1;
    if (this.keys.has('ArrowUp')) dy -= 1; if (this.keys.has('ArrowDown')) dy += 1;
    if (dx || dy) {
      const sp = 900 * dt / r.cam.z;
      // screen-space pan -> world
      const a = dx * sp / 32, b = dy * sp / 16;
      r.cam.x += (a + b) / 2; r.cam.y += (b - a) / 2;
      r.clampCam();
    }
    this.updateHover();
  }

  private updateHover() {
    const g = this.game;
    if (g.place) {
      const d = BUILDINGS[g.place.type];
      const [wx, wy] = g.r.toWorld(this.mx, this.my);
      const tx = Math.round(wx - d.size / 2), ty = Math.round(wy - d.size / 2);
      if (d.wall && this.wallStart) {
        const tiles = this.wallTiles(this.wallStart[0], this.wallStart[1], tx, ty).map(([x, y]) => [x, y, canPlace(g.s, g.me, g.place!.type, x, y)] as [number, number, boolean]);
        g.overlay.ghost = { type: g.place.type, tx, ty, ok: true, tiles };
      } else g.overlay.ghost = { type: g.place.type, tx, ty, ok: canPlace(g.s, g.me, g.place.type, tx, ty) && canAffordCost(g.s.players[g.me], d.cost) };
      return;
    }
    g.overlay.ghost = undefined;
    const e = g.r.pick(this.mx, this.my);
    g.overlay.hover = e?.id;
    if (g.amove) { this.setCursor('crosshair'); return; }
    const sel = g.selected().filter(u => u.owner === g.me && u.k === 0);
    if (e && sel.length) {
      if (isEnemy(g.s, g.me, e.owner)) this.setCursor('crosshair');
      else if (e.k === 2 || (e.k === 1 && e.owner === g.me)) this.setCursor('pointer');
      else this.setCursor('default');
    } else this.setCursor('default');
  }

  wallTiles(x0: number, y0: number, x1: number, y1: number): [number, number][] {
    const out: [number, number][] = [];
    let x = x0, y = y0;
    for (let k = 0; k < 80; k++) {
      out.push([x, y]);
      if (x === x1 && y === y1) break;
      const dx = x1 - x, dy = y1 - y;
      if (Math.abs(dx) >= Math.abs(dy)) x += Math.sign(dx); else y += Math.sign(dy);
    }
    return out;
  }

  // ------------------------------------------------ mouse
  onDown = (e: MouseEvent) => {
    initAudio();
    const g = this.game;
    this.mx = e.clientX; this.my = e.clientY;
    if (e.button === 1) { e.preventDefault(); this.midDrag = [e.clientX, e.clientY, g.r.cam.x, g.r.cam.y]; return; }
    if (e.button === 2) {
      if (g.place) { g.cancelPlacement(); return; }
      if (g.amove) { g.amove = false; return; }
      const [wx, wy] = g.r.toWorld(e.clientX, e.clientY);
      this.rightClickWorld(wx, wy, e.shiftKey, g.r.pick(e.clientX, e.clientY));
      return;
    }
    if (e.button !== 0) return;
    if (g.place) {
      const d = BUILDINGS[g.place.type];
      const [wx, wy] = g.r.toWorld(e.clientX, e.clientY);
      const tx = Math.round(wx - d.size / 2), ty = Math.round(wy - d.size / 2);
      if (d.wall) { this.wallStart = [tx, ty]; return; }
      if (!canPlace(g.s, g.me, g.place.type, tx, ty)) { sfx('error'); this.toast("Can't build there"); return; }
      if (!canAffordCost(g.s.players[g.me], d.cost)) { sfx('error'); this.toast('Not enough resources'); return; }
      g.issue({ t: 'build', ids: g.selectedOwnUnits().filter(u => u.type === 'villager').map(u => u.id), type: g.place.type, x: tx, y: ty });
      sfx('build');
      if (!e.shiftKey) g.cancelPlacement();
      return;
    }
    if (g.amove) {
      const [wx, wy] = g.r.toWorld(e.clientX, e.clientY);
      const ids = g.selectedOwnUnits().map(u => u.id);
      if (ids.length) { g.issue({ t: 'move', ids, x: wx, y: wy, am: true }); g.marker(wx, wy, '#ff5555'); sfx('ack'); }
      g.amove = false;
      return;
    }
    this.down = true;
    this.dragStart = [e.clientX, e.clientY];
  };

  onMove = (e: MouseEvent) => {
    this.mx = e.clientX; this.my = e.clientY;
    this.inside = true;
    const g = this.game;
    if (this.midDrag) {
      const [sx, sy, cx, cy] = this.midDrag;
      const a = -(e.clientX - sx) / (32 * g.r.cam.z), b = -(e.clientY - sy) / (16 * g.r.cam.z);
      g.r.cam.x = cx + (a + b) / 2; g.r.cam.y = cy + (b - a) / 2; g.r.clampCam();
      return;
    }
    if (this.down && this.dragStart) {
      const [x0, y0] = this.dragStart;
      if (Math.abs(e.clientX - x0) + Math.abs(e.clientY - y0) > 6) g.overlay.box = { x0, y0, x1: e.clientX, y1: e.clientY };
    }
  };

  onUp = (e: MouseEvent) => {
    const g = this.game;
    if (e.button === 1) { this.midDrag = null; return; }
    if (e.button !== 0) return;
    if (g.place && this.wallStart) {
      const d = BUILDINGS[g.place.type];
      const [wx, wy] = g.r.toWorld(e.clientX, e.clientY);
      const tx = Math.round(wx - d.size / 2), ty = Math.round(wy - d.size / 2);
      g.issue({ t: 'wall', ids: g.selectedOwnUnits().filter(u => u.type === 'villager').map(u => u.id), type: g.place.type, x0: this.wallStart[0], y0: this.wallStart[1], x1: tx, y1: ty });
      sfx('build');
      this.wallStart = null;
      if (!e.shiftKey) g.cancelPlacement();
      return;
    }
    if (!this.down) return;
    this.down = false;
    const box = g.overlay.box;
    g.overlay.box = undefined;
    if (box) {
      const x0 = Math.min(box.x0, box.x1), x1 = Math.max(box.x0, box.x1), y0 = Math.min(box.y0, box.y1), y1 = Math.max(box.y0, box.y1);
      const hits: Ent[] = [];
      for (const d of g.r.drawn) {
        if (d.e.k !== 0 || d.e.owner !== g.me) continue;
        const cx = (d.x0 + d.x1) / 2, cy = d.y1 - 6;
        if (cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1) hits.push(d.e);
      }
      // military first: if box has both, prefer soldiers only when shift isn't held
      if (!e.shiftKey) g.sel.clear();
      for (const h of hits) g.sel.add(h.id);
      if (hits.length) sfx('select');
      g.menu = 'main';
      return;
    }
    // click select
    const t = g.r.pick(e.clientX, e.clientY);
    const now = performance.now();
    if (!t) { if (!e.shiftKey) g.sel.clear(); g.menu = 'main'; return; }
    if (now - this.lastClick.t < 350 && this.lastClick.id === t.id && t.owner === g.me) {
      // double click: all of that type on screen
      g.sel.clear();
      for (const d of g.r.drawn) if (d.e.owner === g.me && d.e.type === t.type && d.e.k === t.k) g.sel.add(d.e.id);
    } else if (e.shiftKey && t.owner === g.me && t.k === 0) {
      if (g.sel.has(t.id)) g.sel.delete(t.id); else g.sel.add(t.id);
    } else { g.sel.clear(); g.sel.add(t.id); }
    this.lastClick = { t: now, id: t.id };
    g.menu = 'main';
    if (t.owner === g.me) sfx('select');
  };

  onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const r = this.game.r;
    const [wx, wy] = r.toWorld(e.clientX, e.clientY);
    const z = Math.max(0.45, Math.min(1.8, r.cam.z * (e.deltaY > 0 ? 0.9 : 1.1)));
    r.cam.z = z;
    // keep the point under the cursor fixed
    const [nx, ny] = r.toWorld(e.clientX, e.clientY);
    r.cam.x += wx - nx; r.cam.y += wy - ny; r.clampCam();
  };

  /** right-click (or minimap right-click) at a world position */
  rightClickWorld(wx: number, wy: number, shift: boolean, t?: Ent) {
    const g = this.game, s = g.s;
    const own = g.selected().filter(e => e.owner === g.me);
    const units = own.filter(e => e.k === 0);
    if (!units.length) {
      const blds = own.filter(e => e.k === 1 && e.built);
      for (const b of blds) g.issue({ t: 'rally', bld: b.id, x: wx, y: wy, target: t && (t.k === 2 || t.type === 'farm' || (t.k === 1 && !t.built)) ? t.id : undefined });
      if (blds.length) { g.marker(wx, wy, '#ffffff'); sfx('click'); }
      return;
    }
    const ids = units.map(u => u.id);
    const vills = units.filter(u => u.type === 'villager').map(u => u.id);
    void shift;
    if (t && isEnemy(s, g.me, t.owner)) {
      g.issue({ t: 'attack', ids, target: t.id }); g.marker(t.x, t.y, '#ff4444'); sfx('ack'); return;
    }
    if (t && t.k === 2) {
      if (vills.length) g.issue({ t: 'gather', ids: vills, target: t.id });
      const others = ids.filter(i => !vills.includes(i));
      if (others.length) g.issue({ t: 'move', ids: others, x: wx, y: wy });
      g.marker(t.x, t.y, '#ffe9a0'); sfx('ack'); return;
    }
    if (t && t.k === 1 && isAlly(s, g.me, t.owner)) {
      const d = BUILDINGS[t.type];
      if (t.owner === g.me && vills.length && (!t.built || t.hp < g.maxHp(t))) {
        g.issue({ t: 'repair', ids: vills, target: t.id });
        const others = ids.filter(i => !vills.includes(i));
        if (others.length) g.issue({ t: 'move', ids: others, x: wx, y: wy });
        g.marker(t.x, t.y, '#9fe0ff'); sfx('ack'); return;
      }
      if (t.type === 'farm' && t.owner === g.me && vills.length) { g.issue({ t: 'gather', ids: vills.slice(0, 1), target: t.id }); g.marker(t.x, t.y, '#ffe9a0'); sfx('ack'); return; }
      if (d.garrison && t.built) { g.issue({ t: 'garrison', ids, target: t.id }); g.marker(t.x, t.y, '#9fe0ff'); sfx('ack'); return; }
    }
    g.issue({ t: 'move', ids, x: wx, y: wy });
    g.marker(wx, wy, '#ffffff');
    sfx('ack');
  }

  // ------------------------------------------------ keyboard
  onKey = (e: KeyboardEvent) => {
    const g = this.game;
    if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
    this.keys.add(e.key);
    if (e.key.startsWith('Arrow')) { e.preventDefault(); return; }
    if (e.key === 'Escape') {
      if (g.place) g.cancelPlacement();
      else if (g.amove) g.amove = false;
      else if (g.menu !== 'main') g.menu = 'main';
      else if (!g.hud.el.overlay.classList.contains('hidden')) g.hud.closeMenu();
      else if (g.sel.size) g.sel.clear();
      else g.hud.showMenu();
      return;
    }
    if (e.key === 'F10') { e.preventDefault(); g.hud.showMenu(); return; }
    if (e.key === 'Enter' && g.mp) { e.preventDefault(); const ci = g.hud.el.chatIn as HTMLInputElement; ci.classList.remove('hidden'); ci.focus(); return; }
    if (e.key === 'Delete') { const ids = g.selected().filter(x => x.owner === g.me).map(x => x.id); if (ids.length) g.issue({ t: 'delete', ids }); return; }
    if (e.key === '.') { this.cycleIdle(true); return; }
    if (e.key === ',') { this.cycleIdle(false); return; }
    if (e.key === ' ') { e.preventDefault(); if (g.lastAlert) g.r.centerOn(g.lastAlert[0], g.lastAlert[1]); return; }
    if (/^[0-9]$/.test(e.key)) {
      const n = Number(e.key);
      if (e.ctrlKey || e.metaKey) { e.preventDefault(); g.groups[n] = g.selected().filter(x => x.owner === g.me).map(x => x.id); this.toast(`Group ${n} set`); return; }
      const grp = (g.groups[n] || []).filter(id => g.s.ents.get(id));
      if (!grp.length) return;
      const now = performance.now();
      if (this.lastGroup.n === n && now - this.lastGroup.t < 400) { const u = g.s.ents.get(grp[0])!; g.r.centerOn(u.x, u.y); }
      g.sel = new Set(grp); g.menu = 'main';
      this.lastGroup = { n, t: now };
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toUpperCase();
    if (k === 'H' && !g.hud.btns.some((b, i) => b && KEYS[i] === 'H')) {
      const th = g.s.blds.find(b => b.owner === g.me && b.type === 'townhall');
      if (th) { g.sel = new Set([th.id]); g.menu = 'main'; g.r.centerOn(th.x, th.y); }
      return;
    }
    const slot = KEYS.indexOf(k);
    if (slot >= 0) {
      const b = g.hud.btns[slot];
      if (b) { b.act(e.shiftKey); g.hud.refreshPanels(true); }
    }
  };

  cycleIdle(vill: boolean) {
    const g = this.game;
    const list = g.s.units.filter(u => u.owner === g.me && !u.inside && u.ord?.k === 'idle' && (u.type === 'villager') === vill);
    if (!list.length) return;
    this.idleIdx = (this.idleIdx + 1) % list.length;
    const u = list[this.idleIdx];
    g.sel = new Set([u.id]); g.menu = 'main';
    g.r.centerOn(u.x, u.y);
    sfx('select');
  }
}

export { UNITS };
