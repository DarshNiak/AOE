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
  // touch state
  lastTouch = -1e9;
  boxMode = false;
  private tp = new Map<number, [number, number]>();
  private t0: { x: number; y: number; t: number; cx: number; cy: number } | null = null;
  private tMoved = false; private longArmed = false; private longTimer = 0; private ghostDrag = false;
  private pinch: { d: number; z: number; wx: number; wy: number } | null = null;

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
    canvas.addEventListener('touchstart', this.onTouchStart, { passive: false });
    canvas.addEventListener('touchmove', this.onTouchMove, { passive: false });
    canvas.addEventListener('touchend', this.onTouchEnd, { passive: false });
    canvas.addEventListener('touchcancel', this.onTouchEnd, { passive: false });
    window.addEventListener('touchstart', this.noteTouch, { capture: true, passive: true });
  }
  /** a touch happened recently: ignore the emulated mouse events phones send afterwards */
  noteTouch = () => { this.lastTouch = performance.now(); this.inside = false; };
  get touchy() { return performance.now() - this.lastTouch < 1500 || document.body.classList.contains('touch'); }
  dispose() {
    this.canvas.removeEventListener('mousedown', this.onDown);
    window.removeEventListener('mousemove', this.onMove);
    window.removeEventListener('mouseup', this.onUp);
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('touchstart', this.noteTouch, { capture: true });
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
      const [tx, ty] = this.placeTile();
      if (BUILDINGS[g.place.type].wall) { this.wallStart = [tx, ty]; return; }
      this.placeAt(tx, ty, e.shiftKey);
      return;
    }
    if (g.amove) { this.attackMoveAt(e.clientX, e.clientY); return; }
    this.down = true;
    this.dragStart = [e.clientX, e.clientY];
  };

  onMove = (e: MouseEvent) => {
    if (performance.now() - this.lastTouch < 1000) return; // emulated mouse event after a touch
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
    if (g.place && this.wallStart) { this.placeWall(e.shiftKey); return; }
    if (!this.down) return;
    this.down = false;
    const box = g.overlay.box;
    g.overlay.box = undefined;
    if (box) { this.boxSelect(box, e.shiftKey); return; }
    this.selectAt(e.clientX, e.clientY, e.shiftKey);
  };

  // ------------------------------------------------ shared actions (mouse + touch)
  placeTile(): [number, number] {
    const g = this.game, d = BUILDINGS[g.place!.type];
    const [wx, wy] = g.r.toWorld(this.mx, this.my);
    return [Math.round(wx - d.size / 2), Math.round(wy - d.size / 2)];
  }
  placeAt(tx: number, ty: number, keep: boolean) {
    const g = this.game, d = BUILDINGS[g.place!.type];
    if (!canPlace(g.s, g.me, g.place!.type, tx, ty)) { sfx('error'); this.toast("Can't build there"); return false; }
    if (!canAffordCost(g.s.players[g.me], d.cost)) { sfx('error'); this.toast('Not enough resources'); return false; }
    g.issue({ t: 'build', ids: g.selectedOwnUnits().filter(u => u.type === 'villager').map(u => u.id), type: g.place!.type, x: tx, y: ty });
    sfx('build');
    if (!keep) g.cancelPlacement();
    return true;
  }
  placeWall(keep: boolean) {
    const g = this.game;
    if (!g.place || !this.wallStart) return;
    const [tx, ty] = this.placeTile();
    g.issue({ t: 'wall', ids: g.selectedOwnUnits().filter(u => u.type === 'villager').map(u => u.id), type: g.place.type, x0: this.wallStart[0], y0: this.wallStart[1], x1: tx, y1: ty });
    sfx('build');
    this.wallStart = null;
    if (!keep) g.cancelPlacement();
  }
  /** the touch toolbar's ✓ button */
  confirmPlacement() {
    const g = this.game;
    if (!g.place) return;
    if (BUILDINGS[g.place.type].wall) {
      if (!this.wallStart) { this.wallStart = this.placeTile(); this.toast('Now tap where the wall should end, then ✓'); return; }
      this.placeWall(false); return;
    }
    const [tx, ty] = this.placeTile();
    this.placeAt(tx, ty, false);
  }
  /** called when a building is picked from the menu */
  onPlacementStart() {
    if (!this.touchy) return;
    // no cursor on touch: start the ghost on a free spot near the middle of the screen
    const g = this.game, type = g.place!.type, d = BUILDINGS[type];
    const [wx, wy] = g.r.toWorld(g.r.W / 2, g.r.H * 0.42);
    const cx = Math.round(wx - d.size / 2), cy = Math.round(wy - d.size / 2);
    let best: [number, number] = [cx, cy];
    search: for (let rad = 0; rad <= 10; rad++) for (let dx = -rad; dx <= rad; dx++) for (let dy = -rad; dy <= rad; dy++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== rad) continue;
      if (canPlace(g.s, g.me, type, cx + dx, cy + dy)) { best = [cx + dx, cy + dy]; break search; }
    }
    [this.mx, this.my] = g.r.toScreen(best[0] + d.size / 2, best[1] + d.size / 2);
    this.toast(d.wall ? 'Tap where the wall starts, then where it ends, then ✓' : 'Drag or tap to position, then tap ✓');
  }
  attackMoveAt(sx: number, sy: number) {
    const g = this.game;
    const [wx, wy] = g.r.toWorld(sx, sy);
    const ids = g.selectedOwnUnits().map(u => u.id);
    if (ids.length) { g.issue({ t: 'move', ids, x: wx, y: wy, am: true }); g.marker(wx, wy, '#ff5555'); sfx('ack'); }
    g.amove = false;
  }
  boxSelect(box: { x0: number; y0: number; x1: number; y1: number }, add: boolean) {
    const g = this.game;
    {
      const x0 = Math.min(box.x0, box.x1), x1 = Math.max(box.x0, box.x1), y0 = Math.min(box.y0, box.y1), y1 = Math.max(box.y0, box.y1);
      const hits: Ent[] = [];
      for (const d of g.r.drawn) {
        if (d.e.k !== 0 || d.e.owner !== g.me) continue;
        const cx = (d.x0 + d.x1) / 2, cy = d.y1 - 6;
        if (cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1) hits.push(d.e);
      }
      if (!add) g.sel.clear();
      for (const h of hits) g.sel.add(h.id);
      if (hits.length) sfx('select');
      g.menu = 'main';
    }
  }
  selectAt(sx: number, sy: number, add: boolean) {
    const g = this.game;
    const t = g.r.pick(sx, sy);
    const now = performance.now();
    if (!t) { if (!add) g.sel.clear(); g.menu = 'main'; return; }
    if (now - this.lastClick.t < 350 && this.lastClick.id === t.id && t.owner === g.me) {
      // double click: all of that type on screen
      g.sel.clear();
      for (const d of g.r.drawn) if (d.e.owner === g.me && d.e.type === t.type && d.e.k === t.k) g.sel.add(d.e.id);
    } else if (add && t.owner === g.me && t.k === 0) {
      if (g.sel.has(t.id)) g.sel.delete(t.id); else g.sel.add(t.id);
    } else { g.sel.clear(); g.sel.add(t.id); }
    this.lastClick = { t: now, id: t.id };
    g.menu = 'main';
    if (t.owner === g.me) sfx('select');
  };


  // ------------------------------------------------ touch
  // tap: select, or order the selected units · drag: pan · pinch: zoom
  // hold: order / rally (like right-click) · hold then drag: box select
  private pan(dx: number, dy: number, cx: number, cy: number) {
    const r = this.game.r;
    const a = -dx / (32 * r.cam.z), b = -dy / (16 * r.cam.z);
    r.cam.x = cx + (a + b) / 2; r.cam.y = cy + (b - a) / 2; r.clampCam();
  }
  private resetPan() {
    const [x, y] = [...this.tp.values()][0];
    this.t0 = { x, y, t: performance.now(), cx: this.game.r.cam.x, cy: this.game.r.cam.y };
  }
  onTouchStart = (e: TouchEvent) => {
    e.preventDefault();
    initAudio();
    this.noteTouch();
    this.game.hud.hideTip();
    for (const t of Array.from(e.changedTouches)) this.tp.set(t.identifier, [t.clientX, t.clientY]);
    clearTimeout(this.longTimer);
    const g = this.game;
    if (this.tp.size === 1) {
      const [x, y] = [...this.tp.values()][0];
      this.resetPan();
      this.tMoved = false; this.longArmed = false; this.ghostDrag = false;
      if (g.place) {
        // dragging the ghost building moves it instead of the map
        const d = BUILDINGS[g.place.type];
        const [tx, ty] = this.placeTile();
        const [wx, wy] = g.r.toWorld(x, y);
        this.ghostDrag = !d.wall && wx >= tx - 0.6 && wx <= tx + d.size + 0.6 && wy >= ty - 0.6 && wy <= ty + d.size + 0.6;
      } else if (!g.amove) {
        this.longTimer = window.setTimeout(() => {
          if (this.tMoved || this.tp.size !== 1) return;
          this.longArmed = true;
          const [wx, wy] = g.r.toWorld(x, y);
          g.marker(wx, wy, '#ffd84a');
          (navigator as any).vibrate?.(15);
        }, 420);
      }
    } else if (this.tp.size === 2) {
      this.tMoved = true; this.longArmed = false; g.overlay.box = undefined;
      const [[x1, y1], [x2, y2]] = [...this.tp.values()];
      const [wx, wy] = g.r.toWorld((x1 + x2) / 2, (y1 + y2) / 2);
      this.pinch = { d: Math.hypot(x2 - x1, y2 - y1) || 1, z: g.r.cam.z, wx, wy };
    }
  };
  onTouchMove = (e: TouchEvent) => {
    e.preventDefault();
    for (const t of Array.from(e.changedTouches)) if (this.tp.has(t.identifier)) this.tp.set(t.identifier, [t.clientX, t.clientY]);
    const g = this.game, r = g.r;
    if (this.tp.size >= 2 && this.pinch) {
      const [[x1, y1], [x2, y2]] = [...this.tp.values()];
      const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
      r.cam.z = Math.max(0.45, Math.min(1.8, this.pinch.z * Math.hypot(x2 - x1, y2 - y1) / this.pinch.d));
      const [nx, ny] = r.toWorld(mx, my);
      r.cam.x += this.pinch.wx - nx; r.cam.y += this.pinch.wy - ny; r.clampCam();
      return;
    }
    if (this.tp.size !== 1 || !this.t0) return;
    const [x, y] = [...this.tp.values()][0];
    const moved = Math.abs(x - this.t0.x) + Math.abs(y - this.t0.y) > 12;
    if (moved && !this.tMoved) { this.tMoved = true; clearTimeout(this.longTimer); }
    if (!this.tMoved) return;
    if (this.ghostDrag) { this.mx = x; this.my = y; return; }
    if ((this.longArmed || this.boxMode) && !g.place) { g.overlay.box = { x0: this.t0.x, y0: this.t0.y, x1: x, y1: y }; return; }
    this.pan(x - this.t0.x, y - this.t0.y, this.t0.cx, this.t0.cy);
  };
  onTouchEnd = (e: TouchEvent) => {
    e.preventDefault();
    const ended = Array.from(e.changedTouches);
    const last = ended[ended.length - 1];
    for (const t of ended) this.tp.delete(t.identifier);
    clearTimeout(this.longTimer);
    const g = this.game;
    if (this.pinch) {
      if (this.tp.size < 2) this.pinch = null;
      if (this.tp.size === 1) this.resetPan();
      return;
    }
    if (this.tp.size > 0 || !this.t0 || !last) return;
    const x = last.clientX, y = last.clientY;
    this.t0 = null;
    if (g.overlay.box) { const b = g.overlay.box; g.overlay.box = undefined; this.boxSelect(b, false); return; }
    if (this.ghostDrag && this.tMoved) return;
    if (this.tMoved) return;
    if (this.longArmed) { this.longArmed = false; this.longPress(x, y); return; }
    this.tap(x, y);
  };
  private tap(x: number, y: number) {
    const g = this.game;
    if (g.place) {
      const d = BUILDINGS[g.place.type];
      const prev = this.placeTile();
      const [wx, wy] = g.r.toWorld(x, y);
      const onGhost = wx >= prev[0] - 0.3 && wx <= prev[0] + d.size + 0.3 && wy >= prev[1] - 0.3 && wy <= prev[1] + d.size + 0.3;
      if (d.wall) {
        if (!this.wallStart) { this.mx = x; this.my = y; this.wallStart = this.placeTile(); this.toast('Now tap where the wall should end, then ✓'); }
        else if (onGhost) this.placeWall(false);
        else { this.mx = x; this.my = y; }
        return;
      }
      if (onGhost) { this.placeAt(prev[0], prev[1], false); return; } // tapped the ghost again: build it
      this.mx = x; this.my = y;
      return;
    }
    this.mx = x; this.my = y;
    if (g.amove) { this.attackMoveAt(x, y); return; }
    const t = g.r.pick(x, y);
    const units = g.selectedOwnUnits();
    if (units.length && !this.wantsSelect(t, units)) {
      const [wx, wy] = g.r.toWorld(x, y);
      this.rightClickWorld(wx, wy, false, t);
      return;
    }
    this.selectAt(x, y, false);
  }
  /** with units selected, a tap orders them, except when it lands on one of your own units or buildings */
  private wantsSelect(t: Ent | undefined, units: Ent[]) {
    const g = this.game;
    if (!t || t.owner !== g.me) return false;
    if (t.k === 0) return true;
    const vills = units.some(u => u.type === 'villager');
    if (vills && (!t.built || t.hp < g.maxHp(t) || t.type === 'farm')) return false; // build / repair / farm
    return true;
  }
  private longPress(x: number, y: number) {
    const g = this.game;
    const [wx, wy] = g.r.toWorld(x, y);
    const t = g.r.pick(x, y);
    if (!g.selected().some(e => e.owner === g.me)) { this.selectAt(x, y, false); return; }
    this.rightClickWorld(wx, wy, false, t);
  }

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
