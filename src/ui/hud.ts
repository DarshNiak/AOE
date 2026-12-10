import { AGE_NAMES, BUILDINGS, PLAYER_COLORS, RES, TECHS, UNITS, NODES, MAX_POP, TICK_RATE, costText, type Cost, type Res } from '../sim/data';
import type { Ent } from '../sim/types';
import { ageReqMissing, canAfford, entMaxHp, score, techState, uStat, isAlly } from '../sim/sim';
import { iconCanvas } from '../render/sprites';
import type { Game } from '../game';
import { sfx } from '../audio';

export const KEYS = 'QWERTASDFGZXCVB';
export const isTouch = () => document.body.classList.contains('touch');
const ECO = ['house', 'mill', 'lumbercamp', 'miningcamp', 'farm', 'market', 'townhall'];
const MIL = ['barracks', 'archery', 'stable', 'workshop', 'blacksmith', 'palisade', 'stonewall', 'tower', 'keep'];
const RES_LABEL: Record<Res, string> = { food: 'Food', wood: 'Wood', stone: 'Stone', gold: 'Gold' };

const iconCache = new Map<string, string>();
export function icon(kind: string, color: string, size = 40): string {
  const k = kind + color + size;
  let u = iconCache.get(k);
  if (!u) { u = iconCanvas(kind, color, size).toDataURL(); iconCache.set(k, u); }
  return u;
}

interface Btn { slot: number; icon: string; title: string; desc?: string; cost?: Cost; ok: boolean; reason?: string; act: (shift: boolean) => void; extra?: string; badge?: string }

export class Hud {
  root: HTMLElement;
  el: Record<string, HTMLElement> = {};
  mini: HTMLCanvasElement;
  btns: (Btn | null)[] = [];
  sig = '';
  toasts: { el: HTMLElement; t: number }[] = [];
  lastMini = 0;
  tipFor: Btn | null = null;
  hintStep = 0;

  constructor(public game: Game, parent: HTMLElement) {
    const r = document.createElement('div');
    r.id = 'hud';
    r.innerHTML = `
      <div id="topbar">
        <div class="res" data-r="food"><img/><span>0</span></div>
        <div class="res" data-r="wood"><img/><span>0</span></div>
        <div class="res" data-r="stone"><img/><span>0</span></div>
        <div class="res" data-r="gold"><img/><span>0</span></div>
        <div class="res pop"><b>👥</b><span id="pop">0/0</span></div>
        <div id="age"></div>
        <div class="spacer"></div>
        <div id="clock">00:00</div>
        <button id="chatBtn" class="hidden" title="Chat (Enter)">💬</button>
        <button id="speedBtn" title="Game speed (single player)">1×</button>
        <button id="menuBtn" title="Menu (F10)">☰<span class="lbl"> Menu</span></button>
      </div>
      <div id="toasts"></div>
      <div id="idle">
        <button id="idleV" title="Next idle villager ( . )"><img/><span>0</span></button>
        <button id="idleM" title="Next idle soldier ( , )"><img/><span>0</span></button>
      </div>
      <div id="hints" class="panel hidden"><div class="hint-head">First steps <button id="hintClose">✕</button></div><ol id="hintList"></ol></div>
      <div id="waiting" class="hidden"></div>
      <div id="chatlog"></div>
      <input id="chatIn" class="hidden" maxlength="120" placeholder="Say something… (Enter to send, Esc to close)"/>
      <div id="tbar">
        <button id="tbOk" class="ok hidden" title="Build here">✓</button>
        <button id="tbCancel" class="hidden" title="Cancel">✕</button>
        <button id="tbBox" title="Drag to select a group">⬚</button>
        <button id="tbDesel" class="hidden" title="Deselect">⊘</button>
      </div>
      <button id="panelTab" title="Show / hide the command panel">▾</button>
      <div id="bottom">
        <div id="cmd" class="panel"></div>
        <div id="sel" class="panel"></div>
      </div>
      <div id="miniWrap" class="panel"><canvas id="mini" width="400" height="200"></canvas></div>
      <div id="tip" class="hidden"></div>
      <div id="overlay" class="hidden"></div>`;
    parent.appendChild(r);
    this.root = r;
    for (const id of ['pop', 'age', 'clock', 'cmd', 'sel', 'toasts', 'tip', 'overlay', 'idleV', 'idleM', 'speedBtn', 'menuBtn', 'chatBtn', 'waiting', 'hints', 'hintList', 'chatlog', 'chatIn', 'tbar', 'tbOk', 'tbCancel', 'tbBox', 'tbDesel', 'panelTab']) this.el[id] = r.querySelector('#' + id)!;
    this.mini = r.querySelector('#mini') as HTMLCanvasElement;
    const col = this.myColor();
    r.querySelectorAll<HTMLElement>('.res[data-r]').forEach(e => {
      (e.querySelector('img') as HTMLImageElement).src = icon('res:' + e.dataset.r, col, 28);
      e.addEventListener('mouseenter', () => this.showResTip(e));
      e.addEventListener('mouseleave', () => this.hideTip());
    });
    (this.el.idleV.querySelector('img') as HTMLImageElement).src = icon('unit:villager', col, 28);
    (this.el.idleM.querySelector('img') as HTMLImageElement).src = icon('unit:militia', col, 28);
    this.el.idleV.onclick = () => game.input.cycleIdle(true);
    this.el.idleM.onclick = () => game.input.cycleIdle(false);
    this.el.menuBtn.onclick = () => this.showMenu();
    this.el.speedBtn.onclick = () => game.cycleSpeed();
    if (game.mp) { this.el.speedBtn.classList.add('hidden'); this.el.chatBtn.classList.remove('hidden'); }
    this.el.chatBtn.onclick = () => { const ci = this.el.chatIn as HTMLInputElement; ci.classList.remove('hidden'); ci.focus(); };
    // touch toolbar + collapsible panel
    this.el.tbOk.onclick = () => game.input.confirmPlacement();
    this.el.tbCancel.onclick = () => { if (game.place) game.cancelPlacement(); game.amove = false; };
    this.el.tbBox.onclick = () => { game.input.boxMode = !game.input.boxMode; if (game.input.boxMode) this.toast('Drag on the map to select a group'); };
    this.el.tbDesel.onclick = () => { game.sel.clear(); game.menu = 'main'; };
    this.setCollapsed(localStorage.getItem('roc-panel') === 'min');
    this.el.panelTab.onclick = () => this.setCollapsed(!this.root.classList.contains('collapsed'));
    (r.querySelector('#hintClose') as HTMLElement).onclick = () => { this.el.hints.classList.add('hidden'); localStorage.setItem('roc-hints-done', '1'); };
    if (game.tutorial && !localStorage.getItem('roc-hints-done')) this.el.hints.classList.remove('hidden');
    // minimap
    const mm = (ev: MouseEvent) => {
      const rect = this.mini.getBoundingClientRect();
      const [x, y] = game.r.miniToWorld(this.mini, ev.clientX - rect.left, ev.clientY - rect.top);
      return [Math.max(0, Math.min(game.s.N, x)), Math.max(0, Math.min(game.s.N, y))];
    };
    let mmDrag = false;
    this.mini.addEventListener('pointerdown', ev => {
      ev.preventDefault();
      const [x, y] = mm(ev);
      if (ev.button === 0) { mmDrag = true; this.mini.setPointerCapture(ev.pointerId); game.r.centerOn(x, y); }
      else if (ev.button === 2) game.input.rightClickWorld(x, y, ev.shiftKey);
    });
    this.mini.addEventListener('pointermove', ev => { if (mmDrag) { const [x, y] = mm(ev); game.r.centerOn(x, y); } });
    this.mini.addEventListener('pointerup', () => { mmDrag = false; });
    this.mini.addEventListener('pointercancel', () => { mmDrag = false; });
    this.mini.addEventListener('contextmenu', e => e.preventDefault());
    this.el.cmd.addEventListener('contextmenu', e => e.preventDefault());
    this.el.sel.addEventListener('contextmenu', e => e.preventDefault());
    const ci = this.el.chatIn as HTMLInputElement;
    ci.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter') { if (ci.value.trim()) game.sendChat(ci.value.trim()); ci.value = ''; ci.classList.add('hidden'); ci.blur(); }
      if (e.key === 'Escape') { ci.value = ''; ci.classList.add('hidden'); ci.blur(); }
    });
  }

  setCollapsed(on: boolean) {
    this.root.classList.toggle('collapsed', on);
    this.el.panelTab.textContent = on ? '▴' : '▾';
    localStorage.setItem('roc-panel', on ? 'min' : '');
  }
  private tbSig = '';
  private updateToolbar() {
    const g = this.game;
    const sig = (g.place ? 'p' + (BUILDINGS[g.place.type].wall ? (g.input.wallStart ? 'w2' : 'w1') : '') : '') + (g.amove ? 'a' : '') + (g.sel.size ? 's' : '') + (g.input.boxMode ? 'b' : '');
    if (sig === this.tbSig) return;
    this.tbSig = sig;
    const placing = !!g.place;
    this.el.tbOk.classList.toggle('hidden', !placing);
    this.el.tbCancel.classList.toggle('hidden', !placing && !g.amove);
    this.el.tbBox.classList.toggle('hidden', placing);
    this.el.tbBox.classList.toggle('on', g.input.boxMode);
    this.el.tbDesel.classList.toggle('hidden', placing || !g.sel.size);
  }

  myColor() { const g = this.game; return PLAYER_COLORS[g.s.players[g.me].color]; }

  // ------------------------------------------------ per-frame update
  update(now: number) {
    const g = this.game, s = g.s, p = s.players[g.me];
    this.root.querySelectorAll<HTMLElement>('.res[data-r]').forEach(e => {
      const v = Math.floor(p.res[e.dataset.r as Res]).toString();
      const sp = e.querySelector('span')!;
      if (sp.textContent !== v) sp.textContent = v;
    });
    const pop = `${p.pop}/${p.popCap}`;
    if (this.el.pop.textContent !== pop) { this.el.pop.textContent = pop; this.el.pop.parentElement!.classList.toggle('full', p.pop >= p.popCap); }
    const age = AGE_NAMES[p.age];
    if (this.el.age.textContent !== age) this.el.age.textContent = age;
    const secs = Math.floor(s.tick / TICK_RATE);
    let clock = `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;
    if (s.endTick) { const left = Math.max(0, Math.floor((s.endTick - s.tick) / TICK_RATE)); clock += ` · ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} left`; }
    if (s.tick < s.peaceTicks) { const left = Math.floor((s.peaceTicks - s.tick) / TICK_RATE); clock += ` · Peace ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`; }
    if (this.el.clock.textContent !== clock) this.el.clock.textContent = clock;
    // idle counts
    let iv = 0, im = 0;
    for (const u of s.units) if (u.owner === g.me && !u.inside && u.ord?.k === 'idle') { if (u.type === 'villager') iv++; else im++; }
    this.el.idleV.querySelector('span')!.textContent = String(iv);
    this.el.idleM.querySelector('span')!.textContent = String(im);
    this.el.idleV.classList.toggle('dim', iv === 0);
    this.el.idleM.classList.toggle('dim', im === 0);
    // panels
    this.updateToolbar();
    this.refreshPanels();
    if (now - this.lastMini > 200) { this.lastMini = now; g.r.drawMinimap(s, this.mini, g.pings); }
    // toasts
    for (const t of this.toasts) if (now - t.t > 6000) t.el.remove();
    this.toasts = this.toasts.filter(t => now - t.t <= 6000);
    // waiting
    const w = g.waiting;
    this.el.waiting.classList.toggle('hidden', !w);
    if (w) this.el.waiting.textContent = 'Waiting for ' + w + '…';
    if (this.tipFor) this.renderTip(this.tipFor);
    if (!this.el.hints.classList.contains('hidden') && s.tick % 10 === 0) this.updateHints();
  }

  toast(text: string, kind = '') {
    const d = document.createElement('div');
    d.className = 'toast ' + kind; d.textContent = text;
    this.el.toasts.appendChild(d);
    this.toasts.push({ el: d, t: performance.now() });
    while (this.toasts.length > 5) this.toasts.shift()!.el.remove();
  }
  chat(name: string, color: string, text: string) {
    const d = document.createElement('div');
    d.className = 'chatline';
    const b = document.createElement('b'); b.textContent = name + ': '; b.style.color = color;
    d.appendChild(b); d.appendChild(document.createTextNode(text));
    this.el.chatlog.appendChild(d);
    setTimeout(() => d.remove(), 15000);
  }

  // ------------------------------------------------ selection & commands
  refreshPanels(force = false) {
    const g = this.game, s = g.s;
    const sel = g.selected();
    const p = s.players[g.me];
    const first = sel[0];
    const q = first && first.k === 1 ? (first.queue || []).map(x => x.id).join(',') + (first.built ? 'b' : 'u') + (first.gar?.length || 0) : '';
    const techSig = Object.keys(p.techs).length + ':' + p.age;
    const sig = sel.map(e => e.id).join(',') + '|' + g.menu + '|' + q + '|' + techSig + '|' + (g.place?.type || '') + '|' + (first?.ord?.k || '');
    if (sig !== this.sig || force) {
      this.sig = sig;
      this.buildCmd(sel);
      this.buildSel(sel);
    } else {
      this.updateDynamic(sel);
    }
  }

  private buildCmd(sel: Ent[]) {
    const g = this.game, s = g.s, me = g.me, p = s.players[me];
    const btns: (Btn | null)[] = new Array(15).fill(null);
    const own = sel.filter(e => e.owner === me);
    const col = this.myColor();
    const units = own.filter(e => e.k === 0);
    const vills = units.filter(u => u.type === 'villager');
    const bld = own.length === 1 && own[0].k === 1 ? own[0] : undefined;
    if (units.length && vills.length === units.length) {
      if (g.menu === 'main') {
        btns[0] = { slot: 0, icon: icon('bld:house', col), title: 'Build Economic Building', desc: 'Houses, drop-off camps, farms, market, Townhall.', ok: true, act: () => { g.menu = 'eco'; } };
        btns[1] = { slot: 1, icon: icon('bld:barracks', col), title: 'Build Military Building', desc: 'Barracks, ranges, walls, towers, Keep.', ok: true, act: () => { g.menu = 'mil'; } };
        btns[2] = { slot: 2, icon: icon('cmd:garrison', col), title: 'Garrison', desc: 'Right-click a Townhall, tower or Keep to shelter inside. Or ring the Town Bell from the Townhall.', ok: true, act: () => g.input.toast('Right-click a Townhall, Tower or Keep to garrison.') };
        btns[10] = { slot: 10, icon: icon('cmd:stop', col), title: 'Stop', ok: true, act: () => g.issue({ t: 'stop', ids: units.map(u => u.id) }) };
        btns[14] = { slot: 14, icon: icon('cmd:delete', col), title: 'Delete (Del)', desc: 'Remove the selected unit(s).', ok: true, act: () => g.issue({ t: 'delete', ids: units.map(u => u.id) }) };
      } else {
        const list = g.menu === 'eco' ? ECO : MIL;
        list.forEach((t, i) => {
          const d = BUILDINGS[t];
          const locked = d.age > p.age;
          btns[i] = {
            slot: i, icon: icon('bld:' + t, col), title: d.name, desc: d.desc + (d.pop ? ` (+${d.pop} population)` : ''), cost: d.cost,
            ok: !locked && canAfford(p, d.cost), reason: locked ? `Requires ${AGE_NAMES[d.age]}` : undefined,
            act: () => { if (locked) { sfx('error'); return; } g.startPlacement(t); },
          };
        });
        btns[14] = { slot: 14, icon: icon('cmd:back', col), title: 'Back (Esc)', ok: true, act: () => { g.menu = 'main'; } };
      }
    } else if (units.length) {
      btns[0] = { slot: 0, icon: icon('cmd:attackmove', col), title: 'Attack Move', desc: 'Then click the ground: units walk there and fight anything they meet on the way.', ok: true, act: () => { g.amove = true; g.input.setCursor('crosshair'); } };
      btns[1] = { slot: 1, icon: icon('cmd:garrison', col), title: 'Garrison', desc: 'Right-click your Townhall, Tower or Keep to garrison.', ok: true, act: () => g.input.toast('Right-click a Townhall, Tower or Keep to garrison.') };
      btns[10] = { slot: 10, icon: icon('cmd:stop', col), title: 'Stop', ok: true, act: () => g.issue({ t: 'stop', ids: units.map(u => u.id) }) };
      btns[14] = { slot: 14, icon: icon('cmd:delete', col), title: 'Delete (Del)', ok: true, act: () => g.issue({ t: 'delete', ids: units.map(u => u.id) }) };
    } else if (bld && bld.built) {
      const d = BUILDINGS[bld.type];
      let i = 0;
      for (const ut of d.trains || []) {
        const ud = UNITS[ut];
        const st = uStat(s, me, ut);
        const locked = ud.age > p.age;
        const slot = i++;
        btns[slot] = {
          slot, icon: icon('unit:' + ut, col), title: `Train ${st.name}`, cost: ud.cost,
          desc: `${ud.desc}\nHP ${st.hp} · Attack ${st.atk}${st.range ? ` · Range ${st.range}` : ''} · Armour ${st.armor}/${st.parmor}\nStrong vs: ${ud.strong}\nWeak vs: ${ud.weak}\nShift-click: train 5`,
          ok: !locked && canAfford(p, ud.cost), reason: locked ? `Requires ${AGE_NAMES[ud.age]}` : undefined,
          act: (shift) => { if (locked) { sfx('error'); return; } g.issue({ t: 'train', bld: bld.id, type: ut, n: shift ? 5 : 1 }); sfx('click'); },
        };
      }
      for (const tid of d.techs || []) {
        const t = TECHS[tid];
        const stt = techState(s, me, tid);
        if (stt === 'done') continue;
        if ((tid === 'age3' && p.age < 2) || (tid === 'age2' && p.age >= 2)) continue;
        const miss = ageReqMissing(s, me, tid);
        const slot = i++;
        if (slot >= 10) break;
        btns[slot] = {
          slot, icon: icon('tech:' + tid, col), title: t.name, desc: t.desc, cost: t.cost,
          ok: stt === 'ok' && !miss && canAfford(p, t.cost),
          reason: stt === 'queued' ? 'Already researching' : stt === 'locked' ? (t.req && !p.techs[t.req] ? `Requires ${TECHS[t.req].name}` : `Requires ${AGE_NAMES[t.age]}`) : miss || undefined,
          act: () => { if (stt !== 'ok' || miss) { sfx('error'); return; } g.issue({ t: 'research', bld: bld.id, tech: tid }); sfx('click'); },
        };
      }
      if (bld.type === 'market') {
        (['food', 'wood', 'stone'] as Res[]).forEach((r, k) => {
          btns[k] = { slot: k, icon: icon('res:' + r, col), title: `Buy 100 ${RES_LABEL[r]}`, desc: `Price: ${Math.round(s.market[r] * 1.3)} Gold`, ok: p.res.gold >= Math.round(s.market[r] * 1.3), act: () => g.issue({ t: 'market', buy: true, res: r }), badge: '+' };
          btns[5 + k] = { slot: 5 + k, icon: icon('res:' + r, col), title: `Sell 100 ${RES_LABEL[r]}`, desc: `You get: ${Math.round(s.market[r] * 0.7)} Gold`, ok: p.res[r] >= 100, act: () => g.issue({ t: 'market', buy: false, res: r }), badge: '−' };
        });
      }
      if (bld.type === 'townhall') {
        btns[10] = { slot: 10, icon: icon('cmd:bell', col), title: 'Ring the Town Bell', desc: 'All villagers run to the nearest Townhall, Tower or Keep to hide. Garrisoned units add arrows.', ok: true, act: () => { g.issue({ t: 'bell', on: true }); sfx('bell'); } };
        btns[11] = { slot: 11, icon: icon('cmd:allclear', col), title: 'All Clear', desc: 'Villagers leave shelter and go back to work.', ok: true, act: () => g.issue({ t: 'bell', on: false }) };
      }
      if (d.garrison && bld.gar && bld.gar.length) btns[13] = { slot: 13, icon: icon('cmd:ungarrison', col), title: `Ungarrison (${bld.gar.length})`, ok: true, act: () => g.issue({ t: 'ungarrison', bld: bld.id }) };
      btns[14] = { slot: 14, icon: icon('cmd:delete', col), title: 'Delete (Del)', ok: true, act: () => g.issue({ t: 'delete', ids: [bld.id] }) };
    } else if (bld) {
      btns[14] = { slot: 14, icon: icon('cmd:delete', col), title: 'Cancel construction (Del)', ok: true, act: () => g.issue({ t: 'delete', ids: [bld.id] }) };
    }
    this.btns = btns;
    const c = this.el.cmd;
    c.innerHTML = '';
    btns.forEach((b, i) => {
      const e = document.createElement('div');
      e.className = 'cbtn' + (b ? '' : ' empty');
      if (b) {
        e.innerHTML = `<img src="${b.icon}"/><i>${KEYS[i]}</i>${b.badge ? `<u>${b.badge}</u>` : ''}<div class="prog"></div>`;
        if (!b.ok) e.classList.add('off');
        e.onpointerdown = ev => {
          ev.preventDefault(); ev.stopPropagation();
          if (ev.button !== 0) return;
          b.act(ev.shiftKey);
          this.refreshPanels(true);
          if (ev.pointerType !== 'mouse') this.flashTip(b, ev.clientX, ev.clientY); // no hover on touch: show the tip briefly
        };
        e.onpointerenter = ev => { if (ev.pointerType === 'mouse') { this.tipFor = b; this.renderTip(b, e); } };
        e.onpointerleave = ev => { if (ev.pointerType === 'mouse') this.hideTip(); };
      }
      c.appendChild(e);
    });
  }

  private updateDynamic(sel: Ent[]) {
    const p = this.game.s.players[this.game.me];
    const kids = this.el.cmd.children;
    this.btns.forEach((b, i) => {
      if (!b || !b.cost) return;
      const ok = !b.reason && canAfford(p, b.cost);
      if (ok !== b.ok) { b.ok = ok; kids[i]?.classList.toggle('off', !ok); }
    });
    // queue progress + hp
    const e = sel[0];
    if (!e) return;
    const hp = this.el.sel.querySelector('.hpfill') as HTMLElement | null;
    const hpt = this.el.sel.querySelector('.hptext') as HTMLElement | null;
    if (hp && hpt && sel.length === 1) {
      const mh = entMaxHp(this.game.s, e);
      hp.style.width = Math.max(0, Math.min(100, e.hp / mh * 100)) + '%';
      hpt.textContent = e.k === 2 ? `${Math.floor(e.amt!)} left` : `${Math.ceil(e.hp)} / ${mh}`;
    }
    const extra = this.el.sel.querySelector('.dyn') as HTMLElement | null;
    if (extra && sel.length === 1) extra.innerHTML = this.dynText(e);
    if (e.k === 1 && e.queue && e.queue.length) {
      const q0 = e.queue[0];
      const total = (q0.kind === 'unit' ? UNITS[q0.id].time : TECHS[q0.id].time) * TICK_RATE;
      const bar = this.el.sel.querySelector('.qprog') as HTMLElement | null;
      if (bar) bar.style.width = Math.min(100, q0.t / total * 100) + '%';
    }
    if (sel.length > 1) {
      const fills = this.el.sel.querySelectorAll<HTMLElement>('.mhp');
      sel.slice(0, 40).forEach((u, i) => { if (fills[i]) fills[i].style.width = Math.max(0, u.hp / entMaxHp(this.game.s, u) * 100) + '%'; });
    }
  }

  private dynText(e: Ent): string {
    const s = this.game.s;
    if (e.k === 0 && e.type === 'villager') {
      const o = e.ord!;
      const doing = o.k === 'gather' ? (o.rk === 'tree' ? 'Cutting wood' : o.rk === 'gold' ? 'Mining gold' : o.rk === 'stone' ? 'Mining stone' : o.rk === 'farm' ? 'Farming' : o.rk === 'berry' ? 'Foraging berries' : 'Hunting') : o.k === 'build' ? 'Building' : o.k === 'move' ? 'Walking' : o.k === 'idle' ? 'Idle' : o.k === 'attack' ? 'Fighting' : '';
      return `${doing}${e.carry! >= 1 ? ` · carrying ${Math.floor(e.carry!)} ${e.carryRes}` : ''}`;
    }
    if (e.k === 1 && !e.built) return `Under construction: ${Math.floor(e.prog! * 100)}%`;
    if (e.k === 1 && e.type === 'farm') return `${Math.floor(e.amt || 0)} food left`;
    if (e.k === 1 && e.gar && e.gar.length) return `Garrisoned: ${e.gar.length}/${BUILDINGS[e.type].garrison}`;
    if (e.k === 1 && BUILDINGS[e.type].pop) return `Provides ${BUILDINGS[e.type].pop} population`;
    void s;
    return '';
  }

  private buildSel(sel: Ent[]) {
    const g = this.game, s = g.s, el = this.el.sel;
    if (!sel.length) {
      const p = s.players[g.me];
      el.innerHTML = `<div class="selnone"><b>${p.name}</b><br>${AGE_NAMES[p.age]}<br><span class="muted">Score: ${score(s, g.me)}</span><br><span class="muted small">${isTouch() ? 'Tap to select · tap again to order · hold for more' : 'Left-click or drag to select · Right-click to command'}</span></div>`;
      return;
    }
    if (sel.length === 1) {
      const e = sel[0];
      const col = e.owner >= 0 ? PLAYER_COLORS[s.players[e.owner].color] : '#888';
      const owner = e.owner >= 0 ? s.players[e.owner].name : 'Nature';
      let name = '', ic = '', stats = '';
      if (e.k === 0) {
        const st = uStat(s, e.owner, e.type);
        name = st.name; ic = icon('unit:' + e.type, col, 64);
        stats = `<span title="Attack">⚔ ${st.atk}${st.range ? ` (range ${st.range})` : ''}</span><span title="Armour / pierce armour">🛡 ${st.armor}/${st.parmor}</span>`;
        if (e.type !== 'villager') stats += `<span class="muted small">Strong: ${UNITS[e.type].strong} · Weak: ${UNITS[e.type].weak}</span>`;
      } else if (e.k === 1) {
        const d = BUILDINGS[e.type];
        name = d.name; ic = icon('bld:' + e.type, col, 64);
        if (d.attack && e.built) stats = `<span>🏹 ${d.attack.dmg} × ${1 + Math.floor((e.gar?.length || 0) / 2)} arrows</span>`;
        stats += `<span title="Armour / pierce armour">🛡 ${d.armor}/${d.parmor}</span>`;
      } else {
        name = NODES[e.type].name; ic = icon('res:' + NODES[e.type].res, col, 64);
        stats = `<span>${NODES[e.type].res}</span>`;
      }
      let queue = '';
      if (e.k === 1 && e.owner === g.me && e.queue && e.queue.length) {
        queue = '<div class="queue">' + e.queue.map((q, i) => `<div class="qi" data-i="${i}" title="Click to cancel"><img src="${icon(q.kind === 'unit' ? 'unit:' + q.id : 'tech:' + q.id, col, 32)}"/>${i === 0 ? '<div class="qbar"><div class="qprog"></div></div>' : ''}</div>`).join('') + '</div>';
      }
      el.innerHTML = `<div class="single">
        <div class="portrait" style="border-color:${col}"><img src="${ic}"/></div>
        <div class="info"><div class="name">${name}</div><div class="owner" style="color:${col}">${owner}</div>
        <div class="hp"><div class="hpfill"></div><div class="hptext"></div></div>
        <div class="stats">${stats}</div><div class="dyn"></div></div></div>${queue}`;
      el.querySelectorAll<HTMLElement>('.qi').forEach(q => { q.onpointerdown = ev => { ev.preventDefault(); g.issue({ t: 'cancel', bld: e.id, i: Number(q.dataset.i) }); sfx('click'); }; });
      this.updateDynamic(sel);
      return;
    }
    // multi selection
    const html = sel.slice(0, 40).map((u, i) => {
      const col = PLAYER_COLORS[s.players[u.owner].color];
      return `<div class="mi" data-i="${i}"><img src="${icon(u.k === 0 ? 'unit:' + u.type : 'bld:' + u.type, col, 32)}"/><div class="mhpb"><div class="mhp"></div></div></div>`;
    }).join('');
    el.innerHTML = `<div class="multi">${html}</div><div class="muted small">${sel.length} selected · ${isTouch() ? 'tap' : 'click'} a portrait to select just that one</div>`;
    el.querySelectorAll<HTMLElement>('.mi').forEach(m => {
      m.onpointerdown = ev => {
        ev.preventDefault();
        const u = sel[Number(m.dataset.i)];
        if (ev.shiftKey) g.sel.delete(u.id); else { g.sel.clear(); g.sel.add(u.id); }
      };
    });
    this.updateDynamic(sel);
  }

  // ------------------------------------------------ tooltips
  renderTip(b: Btn, anchor?: HTMLElement) {
    const p = this.game.s.players[this.game.me];
    const tip = this.el.tip;
    let cost = '';
    if (b.cost) cost = '<div class="cost">' + RES.filter(r => b.cost![r]).map(r => `<span class="${p.res[r] < b.cost![r]! ? 'bad' : ''}"><img src="${icon('res:' + r, '#fff', 20)}"/>${b.cost![r]}</span>`).join('') + '</div>';
    tip.innerHTML = `<div class="tt">${b.title} <span class="key">${KEYS[b.slot]}</span></div>${cost}${b.reason ? `<div class="bad">${b.reason}</div>` : ''}${b.desc ? `<div class="td">${b.desc.replace(/\n/g, '<br>')}</div>` : ''}`;
    tip.classList.remove('hidden');
    if (anchor) {
      const r = anchor.getBoundingClientRect();
      tip.style.left = Math.max(8, Math.min(window.innerWidth - tip.offsetWidth - 8, r.left)) + 'px';
      tip.style.bottom = (window.innerHeight - r.top + 8) + 'px';
      tip.style.top = 'auto';
    }
  }
  hideTip() { this.tipFor = null; clearTimeout(this.tipTimer); this.el.tip.classList.add('hidden'); }
  private tipTimer = 0;
  flashTip(b: Btn, x: number, y: number) {
    this.tipFor = null;
    this.renderTip(b);
    const tip = this.el.tip;
    tip.style.top = 'auto';
    tip.style.bottom = (window.innerHeight - y + 30) + 'px';
    tip.style.left = Math.max(6, Math.min(window.innerWidth - tip.offsetWidth - 6, x - tip.offsetWidth / 2)) + 'px';
    clearTimeout(this.tipTimer);
    this.tipTimer = window.setTimeout(() => this.el.tip.classList.add('hidden'), 2200);
  }
  showResTip(e: HTMLElement) {
    const r = e.dataset.r as Res, g = this.game;
    let n = 0;
    for (const u of g.s.units) if (u.owner === g.me && u.type === 'villager' && u.ord?.k === 'gather') {
      const rk = u.ord.rk;
      const res = rk === 'tree' ? 'wood' : rk === 'gold' ? 'gold' : rk === 'stone' ? 'stone' : 'food';
      if (res === r) n++;
    }
    const tip = this.el.tip;
    tip.innerHTML = `<div class="tt">${RES_LABEL[r]}</div><div class="td">${n} villager${n === 1 ? '' : 's'} gathering ${RES_LABEL[r].toLowerCase()}</div>`;
    const rc = e.getBoundingClientRect();
    tip.style.left = rc.left + 'px'; tip.style.top = (rc.bottom + 6) + 'px'; tip.style.bottom = 'auto';
    tip.classList.remove('hidden');
  }

  // ------------------------------------------------ hints (first game)
  updateHints() {
    const g = this.game, s = g.s, me = g.me;
    const myB = (t: string) => s.blds.some(b => b.owner === me && b.type === t && b.built);
    const vills = s.units.filter(u => u.owner === me && u.type === 'villager');
    const tch = isTouch();
    const steps: [string, boolean][] = [
      [tch ? 'Tap a villager to select it' : 'Select a villager (left-click it)', g.sel.size > 0 || s.tick > 600],
      [tch ? 'Tap a tree or berry bush to gather' : 'Right-click a tree or berry bush to gather', vills.some(v => v.ord?.k === 'gather')],
      [tch ? 'Tap the Townhall and train villagers' : 'Select the Townhall and train villagers (Q)', vills.length >= 4],
      [tch ? 'Build a House: villager → 1st button → House' : 'Build a House: villager → Q (Economic) → Q', myB('house')],
      ['Build a Lumber Camp next to a forest', myB('lumbercamp')],
      [tch ? 'Build a Barracks (villager → 2nd button)' : 'Build a Barracks (villager → W → Q)', myB('barracks')],
      ['Train soldiers and advance to the Township Age', s.players[me].age >= 2],
    ];
    this.el.hintList.innerHTML = steps.map(([t, d]) => `<li class="${d ? 'done' : ''}">${t}</li>`).join('');
    if (steps.every(x => x[1])) { this.el.hints.classList.add('hidden'); localStorage.setItem('roc-hints-done', '1'); }
  }

  // ------------------------------------------------ menus
  showMenu() {
    const g = this.game;
    const o = this.el.overlay;
    o.classList.remove('hidden');
    if (!g.mp) g.paused = true;
    o.innerHTML = `<div class="dialog"><h2>${g.mp ? 'Menu' : 'Paused'}</h2>
      <button data-a="resume">Resume</button>
      ${!g.mp ? '<button data-a="save">Save game</button>' : ''}
      <button data-a="help">How to play</button>
      <button data-a="settings">Settings</button>
      <button data-a="resign" class="danger">Resign</button>
      <button data-a="quit">Quit to main menu</button></div>`;
    o.querySelectorAll<HTMLButtonElement>('button').forEach(b => b.onclick = () => {
      sfx('click');
      const a = b.dataset.a;
      if (a === 'resume') this.closeMenu();
      else if (a === 'save') { g.save(); this.toast('Game saved'); this.closeMenu(); }
      else if (a === 'help') this.showHelp();
      else if (a === 'settings') g.showSettings(o, () => this.showMenu());
      else if (a === 'resign') { if (confirm('Resign this game?')) { g.issue({ t: 'resign' }); this.closeMenu(); } }
      else if (a === 'quit') { if (confirm('Leave the game?')) g.exit(); }
    });
  }
  closeMenu() { this.el.overlay.classList.add('hidden'); this.game.paused = false; }
  showHelp() {
    const o = this.el.overlay;
    o.classList.remove('hidden');
    o.innerHTML = `<div class="dialog wide">${HELP_HTML}<button data-a="back">Back</button></div>`;
    (o.querySelector('button') as HTMLButtonElement).onclick = () => this.showMenu();
  }

  showEnd() {
    const g = this.game, s = g.s;
    const won = s.winners.includes(g.me);
    const o = this.el.overlay;
    o.classList.remove('hidden');
    const PERS_NAME: Record<string, string> = { balanced: 'Balanced', rusher: 'Rusher', boomer: 'Boomer', turtle: 'Turtle', raider: 'Raider' };
    const pers = (id: number) => { const a = s.ai.find(x => x.p === id); return a ? ` <span class="muted small">(${PERS_NAME[a.pers] || a.pers})</span>` : ''; };
    const rows = s.players.map(p => {
      const gs = p.stats.gathered;
      const at = (t: number) => t ? `${Math.floor(t / 600)}:${String(Math.floor(t / 10) % 60).padStart(2, '0')}` : '–';
      return `<tr><td style="color:${PLAYER_COLORS[p.color]}"><b>${p.name}</b>${s.winners.includes(p.id) ? ' 🏆' : ''}${pers(p.id)}</td><td>${score(s, p.id)}</td><td>${p.stats.kills}</td><td>${p.stats.lost}</td><td>${p.stats.razed}</td><td>${Math.floor(gs.food + gs.wood + gs.stone + gs.gold)}</td><td>${p.stats.techs}</td><td>${at(p.stats.ageTimes[2])}</td><td>${at(p.stats.ageTimes[3])}</td></tr>`;
    }).join('');
    const mins = Math.floor(s.tick / 600);
    o.innerHTML = `<div class="dialog wide end ${won ? 'won' : 'lost'}"><h1>${won ? 'Victory!' : 'Defeat'}</h1>
      <p class="muted">Match length: ${mins} min</p>
      <table class="stats"><tr><th>Player</th><th>Score</th><th>Kills</th><th>Lost</th><th>Razed</th><th>Gathered</th><th>Techs</th><th>Age II</th><th>Age III</th></tr>${rows}</table>
      <button data-a="watch">Keep watching</button><button data-a="menu">Main menu</button></div>`;
    o.querySelectorAll<HTMLButtonElement>('button').forEach(b => b.onclick = () => {
      if (b.dataset.a === 'menu') g.exit(); else o.classList.add('hidden');
    });
  }
}

export const HELP_HTML = `<h2>How to play</h2>
<div class="help">
<p><b>Goal (Standard):</b> destroy every enemy Townhall, Keep and military production building. <b>Chill mode</b> has no goal: build the town of your dreams.</p>
<h3>Economy</h3>
<ul><li>Select villagers and <b>right-click</b> a tree, berry bush, deer, gold or stone to gather. They carry it to the nearest drop-off building automatically.</li>
<li>Drop-offs: Townhall (all), Lumber Camp (wood), Mining Camp (gold, stone), Mill (food). Build them close to resources.</li>
<li>Train more villagers at the Townhall (food). Build <b>Houses</b> for population.</li>
<li>When berries and deer run out, build <b>Farms</b> near your Mill or Townhall. Farms re-seed themselves for 50 wood.</li></ul>
<h3>Army</h3>
<ul><li>Barracks → Militia, Spearmen · Archery Range → Archers, Skirmishers · Stable → Scouts, Knights · Siege Workshop → Rams, Catapults.</li>
<li>Counters: Spearmen beat cavalry · cavalry beats archers · archers beat infantry · Skirmishers beat archers · Rams beat buildings.</li>
<li>Advance ages at the Townhall to unlock more (needs 2 different buildings of the current age).</li>
<li>Every computer opponent secretly gets a personality each game (Rusher, Boomer, Turtle, Raider or Balanced). Scout them to find out what's coming! It's revealed on the end screen.</li></ul>
<h3>Touch controls (phone / tablet)</h3>
<table class="keys">
<tr><td>Tap</td><td>Select. With units selected, tap the ground, a resource or an enemy to give an order</td></tr>
<tr><td>Double-tap a unit</td><td>Select all of that type on screen</td></tr>
<tr><td>Drag · pinch</td><td>Move the map · zoom</td></tr>
<tr><td>Hold (then lift)</td><td>Like right-click: order, garrison, set a rally point</td></tr>
<tr><td>Hold, then drag · ⬚ button</td><td>Draw a box to select a group</td></tr>
<tr><td>⊘ · ▾</td><td>Deselect · hide / show the command panel</td></tr>
<tr><td>Placing a building</td><td>Drag or tap to position it, then ✓ (or tap it again)</td></tr>
<tr><td>Minimap</td><td>Tap or drag to jump there</td></tr></table>
<h3>Mouse &amp; keyboard</h3>
<table class="keys">
<tr><td>Left-click / drag</td><td>Select (Shift adds, double-click selects all of that type)</td></tr>
<tr><td>Right-click</td><td>Move, gather, build, attack, garrison, set rally point</td></tr>
<tr><td>Q W E R T / A S D F G / Z X C V B</td><td>Command buttons (shown on each button)</td></tr>
<tr><td>Arrow keys, screen edge, middle-drag</td><td>Scroll · mouse wheel zooms</td></tr>
<tr><td>Ctrl+1…9 / 1…9</td><td>Make / select control group (press twice to jump)</td></tr>
<tr><td>. (period) / , (comma)</td><td>Next idle villager / idle soldier</td></tr>
<tr><td>H</td><td>Select Townhall</td></tr>
<tr><td>Space</td><td>Jump to last alert</td></tr>
<tr><td>Del</td><td>Delete selected</td></tr>
<tr><td>Enter</td><td>Chat (multiplayer)</td></tr>
<tr><td>Esc / F10</td><td>Cancel · Menu</td></tr></table>
</div>`;

export { MAX_POP, costText, isAlly };
