import { PLAYER_COLORS, PLAYER_COLOR_NAMES } from '../sim/data';
import type { Difficulty, GameConfig, MapType, Mode, PlayerSlot, ChillAI } from '../sim/types';
import { createGame, deserialize, step } from '../sim/sim';
import { Renderer } from '../render/renderer';
import { Game, userSettings } from '../game';
import { ClientDriver, HostDriver, LocalDriver } from '../net/lockstep';
import { localTransport, makeCode, normCode, trysteroTransport, type Transport } from '../net/transport';
import { HELP_HTML } from './hud';
import { showCredits } from './credits';
import { initAudio, sfx, setVolumes, settings as audioSettings } from '../audio';

interface Settings {
  mode: Mode; mapType: MapType; mapSize: number; peaceMinutes: number; reveal: boolean; timerMinutes: number; chillAI: ChillAI;
  seed: string; aiCount: number; difficulty: Difficulty; teams: 'ffa' | 'aiteam';
}
interface LobbySlot { kind: 'host' | 'human' | 'ai' | 'open' | 'closed'; name: string; peerId?: string; color: number; team: number; difficulty: Difficulty }
interface Lobby { settings: Settings; slots: LobbySlot[] }

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const DIFFS: Difficulty[] = ['easy', 'normal', 'hard', 'brutal'];
const DIFF_NAMES: Record<Difficulty, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard', brutal: 'Brutal (+30% gather)' };

function defaults(): Settings {
  try { const o = JSON.parse(localStorage.getItem('roc-setup') || 'null'); if (o) return { ...baseDefaults(), ...o, seed: '' }; } catch { /* ignore */ }
  return baseDefaults();
}
function baseDefaults(): Settings {
  return { mode: 'standard', mapType: 'grassland', mapSize: 96, peaceMinutes: 0, reveal: false, timerMinutes: 0, chillAI: 'peaceful', seed: '', aiCount: 1, difficulty: 'normal', teams: 'ffa' };
}
function myName(): string {
  let n = localStorage.getItem('roc-name');
  if (!n) { n = 'Chief ' + Math.floor(100 + Math.random() * 900); localStorage.setItem('roc-name', n); }
  return n;
}
function seedOf(st: Settings): number {
  const n = parseInt(st.seed, 10);
  return Number.isFinite(n) ? n : Math.floor(Math.random() * 1e9);
}

export class Menu {
  root: HTMLElement;
  panel: HTMLElement;
  bg?: { r: Renderer; s: ReturnType<typeof createGame>; run: boolean; t: number; acc: number; ang: number };
  net?: Transport;
  lobby?: Lobby;
  hostId = '';
  inGame = false;

  constructor(public parent: HTMLElement) {
    userSettings.load();
    setVolumes(audioSettings.sfx, audioSettings.music);
    this.root = document.createElement('div'); this.root.id = 'menu';
    parent.appendChild(this.root);
    const c = document.createElement('canvas'); c.id = 'menubg'; this.root.appendChild(c);
    this.panel = document.createElement('div'); this.panel.className = 'mpanel'; this.root.appendChild(this.panel);
    this.startBackground(c);
    const m = location.hash.match(/join=([A-Za-z0-9]+)/);
    if (m) this.joinScreen(normCode(m[1])); else this.main();
    this.root.addEventListener('pointerdown', () => initAudio());
  }

  // ------------------------------------------------ attract-mode background
  startBackground(c: HTMLCanvasElement) {
    const s = createGame({ seed: Math.floor(Math.random() * 1e6), mode: 'standard', mapType: 'grassland', mapSize: 64, peaceMinutes: 0, reveal: true, timerMinutes: 0, chillAI: 'friendly',
      players: [0, 1].map(i => ({ name: 'AI', kind: 'ai' as const, color: i * 3, team: 0, difficulty: 'hard' as Difficulty })) });
    // fast-forward so there is a town to look at
    for (let i = 0; i < 2400; i++) step(s, []);
    const r = new Renderer(c);
    r.me = 0; r.buildTerrain(s);
    const th = s.blds.find(b => b.type === 'townhall' && b.owner === 0)!;
    r.cam.z = 1.25; r.centerOn(th.x, th.y);
    const bg = { r, s, run: true, t: 0, acc: 0, ang: 0 };
    if (this.bg) this.bg.run = false;
    this.bg = bg;
    let last = 0;
    const loop = (t: number) => {
      if (!bg.run) return;
      const dt = last ? Math.min(0.1, (t - last) / 1000) : 0.016; last = t;
      bg.acc += dt * 1000;
      while (bg.acc >= 100) { r.snapshot(bg.s); step(bg.s, []); bg.s.fog[0].fill(2); r.onEvents(bg.s, bg.s.events); bg.acc -= 100; if (bg.s.over) bg.run = false; }
      bg.ang += dt * 0.05;
      const tt = bg.s.blds.find(b => b.type === 'townhall') || th;
      r.cam.x = tt.x + Math.cos(bg.ang) * 6; r.cam.y = tt.y + Math.sin(bg.ang) * 6;
      r.render(bg.s, Math.min(1, bg.acc / 100), new Set(), {}, dt);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    window.addEventListener('resize', () => r.resize());
  }

  show(html: string) { this.panel.innerHTML = html; this.panel.scrollTop = 0; }
  on(sel: string, ev: string, f: (e: any) => void) { this.panel.querySelectorAll(sel).forEach(el => el.addEventListener(ev, (e) => { sfx('click'); f(e); })); }

  // ------------------------------------------------ screens
  main() {
    this.leaveNet();
    const meta = localStorage.getItem('roc-save-meta');
    const save = meta ? JSON.parse(meta) : null;
    this.show(`<div class="title"><h1>Realm of Clans</h1><p>Gather · Build · Conquer — a fast browser strategy game</p></div>
      <div class="mbtns">
        <button id="sp">Single Player</button>
        <button id="host">Host Multiplayer</button>
        <button id="join">Join with Code</button>
        ${save ? `<button id="cont">Continue saved game <small>(${save.mode}, ${save.min} min)</small></button>` : ''}
        <button id="help">How to Play</button>
        <button id="set">Settings</button>
        <button id="creditsBtn" class="credits-btn">✦ Credits ✦</button>
      </div>
      <p class="foot">A Game by RTE(Roof Top Entertainment).</p>`);
    this.on('#sp', 'click', () => this.setup());
    this.on('#host', 'click', () => this.hostScreen());
    this.on('#join', 'click', () => this.joinScreen(''));
    this.on('#creditsBtn', 'click', () => showCredits(this.root, () => {}, () => this.hostScreen()));
    this.on('#help', 'click', () => { this.show(`<div class="dialog wide">${HELP_HTML}<button id="back">Back</button></div>`); this.on('#back', 'click', () => this.main()); });
    this.on('#set', 'click', () => this.settingsScreen());
    this.on('#cont', 'click', () => this.continueSave());
  }

  settingsScreen() {
    this.show(`<div class="dialog"><h2>Settings</h2>
      <label>Your name <input id="nm" maxlength="20" value="${esc(myName())}"></label>
      <label>Sound effects <input type="range" min="0" max="1" step="0.05" id="sfxV" value="${audioSettings.sfx}"></label>
      <label>Music <input type="range" min="0" max="1" step="0.05" id="musV" value="${audioSettings.music}"></label>
      <label><input type="checkbox" id="edgeS" ${userSettings.edgeScroll ? 'checked' : ''}> Scroll when the mouse touches the screen edge</label>
      <label><input type="checkbox" id="hints" ${localStorage.getItem('roc-hints-done') ? '' : 'checked'}> Show first-steps hints in my next game</label>
      <button id="back">Back</button></div>`);
    const apply = () => {
      const q = (id: string) => this.panel.querySelector('#' + id) as HTMLInputElement;
      localStorage.setItem('roc-name', q('nm').value.trim() || myName());
      setVolumes(Number(q('sfxV').value), Number(q('musV').value));
      userSettings.edgeScroll = q('edgeS').checked; userSettings.save();
      if (q('hints').checked) localStorage.removeItem('roc-hints-done'); else localStorage.setItem('roc-hints-done', '1');
    };
    this.panel.querySelectorAll('input').forEach(i => i.addEventListener('change', apply));
    this.on('#back', 'click', () => { apply(); this.main(); });
  }

  settingsForm(st: Settings, editable: boolean, aiPicker: boolean): string {
    const dis = editable ? '' : 'disabled';
    const opt = (v: string | number, label: string, cur: string | number) => `<option value="${v}" ${String(v) === String(cur) ? 'selected' : ''}>${label}</option>`;
    return `<div class="modes">
        <label class="mode ${st.mode === 'standard' ? 'on' : ''}"><input type="radio" name="mode" value="standard" ${st.mode === 'standard' ? 'checked' : ''} ${dis}><b>Standard</b><span>Classic strategy. Win by conquest. About 30–45 minutes.</span></label>
        <label class="mode ${st.mode === 'chill' ? 'on' : ''}"><input type="radio" name="mode" value="chill" ${st.mode === 'chill' ? 'checked' : ''} ${dis}><b>Chill</b><span>Endless and relaxed. Double resources, regrowing forests, gentle neighbours.</span></label>
      </div>
      <div class="grid2">
        <label>Map <select id="mapType" ${dis}>${opt('grassland', 'Grassland (open)', st.mapType)}${opt('forest', 'Forest Valley (dense woods)', st.mapType)}${opt('highlands', 'Highlands (rocky hills)', st.mapType)}</select></label>
        <label>Map size <select id="mapSize" ${dis}>${opt(80, 'Tiny (80×80)', st.mapSize)}${opt(96, 'Small (96×96)', st.mapSize)}${opt(128, 'Medium (128×128)', st.mapSize)}${opt(160, 'Large (160×160)', st.mapSize)}</select></label>
        ${aiPicker ? `<label>Computer opponents <select id="aiCount" ${dis}>${[1, 2, 3, 4, 5, 6, 7].map(n => opt(n, String(n), st.aiCount)).join('')}</select></label>
        <label>Difficulty <select id="difficulty" ${dis}>${DIFFS.map(d => opt(d, DIFF_NAMES[d], st.difficulty)).join('')}</select></label>
        <label>Teams <select id="teams" ${dis}>${opt('ffa', 'Free for all', st.teams)}${opt('aiteam', 'All computers team up against you', st.teams)}</select></label>` : ''}
        <label>Peace time <select id="peaceMinutes" ${dis}>${[0, 5, 10, 15, 20].map(n => opt(n, n ? n + ' minutes' : 'None', st.peaceMinutes)).join('')}</select></label>
        ${st.mode === 'standard' ? `<label>Match timer <select id="timerMinutes" ${dis}>${[0, 30, 45, 60].map(n => opt(n, n ? n + ' min (highest score wins)' : 'Off', st.timerMinutes)).join('')}</select></label>`
        : `<label>Computer behaviour <select id="chillAI" ${dis}>${opt('peaceful', 'Peaceful (never attacks)', st.chillAI)}${opt('friendly', 'Friendly rival (small, announced raids)', st.chillAI)}</select></label>`}
        <label>Map seed <input id="seed" placeholder="random" value="${esc(st.seed)}" ${dis}></label>
        <label class="chk"><input type="checkbox" id="reveal" ${st.reveal ? 'checked' : ''} ${dis}> Reveal map</label>
      </div>`;
  }
  readSettings(st: Settings) {
    const q = (id: string) => this.panel.querySelector('#' + id) as HTMLInputElement | null;
    const m = this.panel.querySelector('input[name=mode]:checked') as HTMLInputElement | null;
    if (m) st.mode = m.value as Mode;
    if (q('mapType')) st.mapType = q('mapType')!.value as MapType;
    if (q('mapSize')) st.mapSize = Number(q('mapSize')!.value);
    if (q('aiCount')) st.aiCount = Number(q('aiCount')!.value);
    if (q('difficulty')) st.difficulty = q('difficulty')!.value as Difficulty;
    if (q('teams')) st.teams = q('teams')!.value as Settings['teams'];
    if (q('peaceMinutes')) st.peaceMinutes = Number(q('peaceMinutes')!.value);
    if (q('timerMinutes')) st.timerMinutes = Number(q('timerMinutes')!.value);
    if (q('chillAI')) st.chillAI = q('chillAI')!.value as ChillAI;
    if (q('seed')) st.seed = q('seed')!.value.trim();
    if (q('reveal')) st.reveal = q('reveal')!.checked;
  }

  setup() {
    const st = defaults();
    let color = Number(localStorage.getItem('roc-color') || 0);
    const render = () => {
      this.show(`<div class="dialog wide"><h2>Single Player</h2>
        <label>Your name <input id="nm" maxlength="20" value="${esc(myName())}"></label>
        <div class="colors">${PLAYER_COLORS.map((c, i) => `<span class="sw ${i === color ? 'on' : ''}" data-c="${i}" style="background:${c}" title="${PLAYER_COLOR_NAMES[i]}"></span>`).join('')}</div>
        ${this.settingsForm(st, true, true)}
        <div class="row"><button id="back">Back</button><button id="go" class="primary">Start Game</button></div></div>`);
      this.panel.querySelectorAll('input[name=mode]').forEach(r => r.addEventListener('change', () => {
        this.readSettings(st);
        if (st.mode === 'chill' && st.peaceMinutes === 0) st.peaceMinutes = 15;
        if (st.mode === 'standard' && st.peaceMinutes === 15) st.peaceMinutes = 0;
        render();
      }));
      this.panel.querySelectorAll<HTMLElement>('.sw').forEach(sw => sw.onclick = () => { this.readSettings(st); color = Number(sw.dataset.c); localStorage.setItem('roc-color', String(color)); render(); });
      this.on('#back', 'click', () => this.main());
      this.on('#go', 'click', () => {
        this.readSettings(st);
        const nm = (this.panel.querySelector('#nm') as HTMLInputElement).value.trim() || myName();
        localStorage.setItem('roc-name', nm);
        localStorage.setItem('roc-setup', JSON.stringify({ ...st, seed: '' }));
        const players: PlayerSlot[] = [{ name: nm, kind: 'human', color, team: st.teams === 'aiteam' ? 1 : 0, difficulty: 'normal' }];
        const AI_NAMES = ['Ironwood', 'Stonevale', 'Redmarsh', 'Goldhaven', 'Ashford', 'Frostholm', 'Briarwick'];
        let ci = 0;
        for (let i = 0; i < st.aiCount; i++) {
          while (ci === color) ci++;
          players.push({ name: AI_NAMES[i], kind: 'ai', color: ci++ % 8, team: st.teams === 'aiteam' ? 2 : 0, difficulty: st.difficulty });
        }
        const cfg: GameConfig = { seed: seedOf(st), mode: st.mode, mapType: st.mapType, mapSize: Math.max(st.mapSize, players.length > 4 ? 128 : st.mapSize), peaceMinutes: st.peaceMinutes, reveal: st.reveal, timerMinutes: st.timerMinutes, chillAI: st.chillAI, players };
        this.startGame(cfg, 0, new LocalDriver(0), false);
      });
    };
    render();
  }

  continueSave() {
    try {
      const s = deserialize(localStorage.getItem('roc-save')!);
      const meta = JSON.parse(localStorage.getItem('roc-save-meta')!);
      this.startGame(s.cfg, meta.me, new LocalDriver(meta.me), false, undefined, s);
    } catch { alert('The saved game could not be loaded.'); }
  }

  startGame(cfg: GameConfig, me: number, driver: any, mp: boolean, net?: Transport, saved?: any) {
    this.inGame = true;
    if (this.bg) this.bg.run = false;
    this.root.classList.add('hidden');
    initAudio();
    new Game(this.parent, {
      cfg, me, driver, mp, net, saved, tutorial: !mp,
      onExit: () => {
        this.inGame = false; this.net = undefined;
        this.root.classList.remove('hidden');
        this.startBackground(this.root.querySelector('#menubg') as HTMLCanvasElement);
        history.replaceState(null, '', location.pathname + location.search);
        this.main();
      },
    });
  }

  // ------------------------------------------------ multiplayer
  leaveNet() { if (this.net && !this.inGame) { this.net.close(); this.net = undefined; } this.lobby = undefined; }
  async connect(code: string): Promise<Transport> {
    const local = new URLSearchParams(location.search).has('local');
    return local ? localTransport(code) : trysteroTransport(code);
  }

  async hostScreen() {
    this.leaveNet();
    const code = makeCode();
    this.show(`<div class="dialog"><h2>Hosting…</h2><p>Opening room <b>${code}</b></p></div>`);
    let net: Transport;
    try { net = await this.connect(code); } catch (e) { this.show(`<div class="dialog"><h2>Could not start hosting</h2><p>${esc(String(e))}</p><button id="back">Back</button></div>`); this.on('#back', 'click', () => this.main()); return; }
    this.net = net;
    const st = defaults();
    const me = myName();
    const slots: LobbySlot[] = [
      { kind: 'host', name: me, peerId: net.selfId, color: Number(localStorage.getItem('roc-color') || 0), team: 0, difficulty: 'normal' },
      { kind: 'open', name: '', color: 1, team: 0, difficulty: 'normal' },
      { kind: 'ai', name: 'Ironwood', color: 2, team: 0, difficulty: 'normal' },
      { kind: 'closed', name: '', color: 3, team: 0, difficulty: 'normal' },
    ];
    for (let i = 4; i < 8; i++) slots.push({ kind: 'closed', name: '', color: i, team: 0, difficulty: 'normal' });
    if (slots[0].color !== 0) { const k = slots.findIndex((s, i) => i > 0 && s.color === slots[0].color); if (k > 0) slots[k].color = 0; }
    const lobby: Lobby = { settings: st, slots };
    this.lobby = lobby;
    const broadcast = () => net.send({ t: 'lobby', lobby, hostId: net.selfId });
    const chat: string[] = [];
    net.onMessage((m: any, from) => {
      if (this.inGame || !m) return;
      if (m.t === 'hello') {
        if (lobby.slots.some(s => s.peerId === from)) { broadcast(); return; }
        const free = lobby.slots.find(s => s.kind === 'open');
        if (!free) { net.send({ t: 'full' }, from); return; }
        free.kind = 'human'; free.name = String(m.name || 'Guest').slice(0, 20); free.peerId = from;
        sfx('trained');
        broadcast(); draw();
      } else if (m.t === 'chat') {
        const s = lobby.slots.find(x => x.peerId === from);
        chat.push(`<b>${esc(s?.name || '?')}:</b> ${esc(String(m.text).slice(0, 120))}`);
        net.send({ t: 'chatlog', line: chat[chat.length - 1] }); draw();
      } else if (m.t === 'setslot') {
        const s = lobby.slots.find(x => x.peerId === from);
        if (s) { if (typeof m.team === 'number') s.team = m.team; if (typeof m.color === 'number' && !lobby.slots.some(o => o !== s && o.kind !== 'open' && o.kind !== 'closed' && o.color === m.color)) s.color = m.color; broadcast(); draw(); }
      }
    });
    net.onLeave((id) => {
      if (this.inGame) return;
      const s = lobby.slots.find(x => x.peerId === id);
      if (s) { s.kind = 'open'; s.name = ''; s.peerId = undefined; broadcast(); draw(); }
    });
    const timer = setInterval(() => { if (this.inGame || this.net !== net) { clearInterval(timer); return; } broadcast(); }, 2000);
    const link = `${location.origin}${location.pathname}${location.search}#join=${code}`;
    const draw = () => {
      const html = `<div class="dialog wide lobby"><h2>Multiplayer Lobby</h2>
        <div class="code">Room code: <b>${code}</b> <button id="copy">Copy invite link</button></div>
        <p class="muted small">Send the code or link to friends. They open the game, choose <i>Join with Code</i> and type it.</p>
        ${this.slotTable(lobby, true)}
        ${this.settingsForm(lobby.settings, true, false)}
        <div class="chat"><div class="log">${chat.slice(-6).join('<br>')}</div><input id="chatIn" placeholder="Chat…" maxlength="120"></div>
        <div class="row"><button id="back">Leave</button><button id="start" class="primary">Start Game</button></div></div>`;
      const focus = document.activeElement?.id;
      this.show(html);
      if (focus === 'chatIn') (this.panel.querySelector('#chatIn') as HTMLInputElement)?.focus();
      this.on('#copy', 'click', () => { navigator.clipboard?.writeText(link).catch(() => {}); prompt('Invite link (copied):', link); });
      this.on('#back', 'click', () => { clearInterval(timer); this.main(); });
      this.panel.querySelectorAll('select, input[type=checkbox], input[name=mode], #seed').forEach(el => el.addEventListener('change', () => {
        this.readSettings(lobby.settings);
        this.readSlots(lobby);
        broadcast(); draw();
      }));
      const ci = this.panel.querySelector('#chatIn') as HTMLInputElement;
      ci.addEventListener('keydown', e => { if (e.key === 'Enter' && ci.value.trim()) { chat.push(`<b>${esc(me)}:</b> ${esc(ci.value.trim())}`); net.send({ t: 'chatlog', line: chat[chat.length - 1] }); ci.value = ''; draw(); } });
      this.on('#start', 'click', () => {
        this.readSettings(lobby.settings); this.readSlots(lobby);
        const active = lobby.slots.filter(s => s.kind === 'host' || s.kind === 'human' || s.kind === 'ai');
        if (active.length < 2) { alert('Add at least one more player or computer.'); return; }
        const players: PlayerSlot[] = active.map(s => ({ name: s.name, kind: s.kind === 'ai' ? 'ai' : 'human', peerId: s.peerId, color: s.color, team: s.team, difficulty: s.difficulty }));
        const st2 = lobby.settings;
        const cfg: GameConfig = { seed: seedOf(st2), mode: st2.mode, mapType: st2.mapType, mapSize: Math.max(st2.mapSize, players.length > 4 ? 128 : st2.mapSize), peaceMinutes: st2.peaceMinutes, reveal: st2.reveal, timerMinutes: st2.timerMinutes, chillAI: st2.chillAI, players };
        clearInterval(timer);
        net.send({ t: 'start', cfg });
        const remote = new Map<string, number>();
        players.forEach((p, i) => { if (p.kind === 'human' && p.peerId && p.peerId !== net.selfId) remote.set(p.peerId, i); });
        const meIdx = players.findIndex(p => p.peerId === net.selfId);
        this.startGame(cfg, meIdx, new HostDriver(meIdx, net, remote, players.map(p => p.name)), true, net);
      });
    };
    draw();
  }

  slotTable(lobby: Lobby, host: boolean, selfId?: string): string {
    const rows = lobby.slots.map((s, i) => {
      const cols = PLAYER_COLORS.map((c, ci) => `<option value="${ci}" ${ci === s.color ? 'selected' : ''} style="background:${c}">${PLAYER_COLOR_NAMES[ci]}</option>`).join('');
      const teams = [0, 1, 2, 3, 4].map(t => `<option value="${t}" ${t === s.team ? 'selected' : ''}>${t ? 'Team ' + t : '—'}</option>`).join('');
      const occupied = s.kind === 'host' || s.kind === 'human' || s.kind === 'ai';
      const mine = s.peerId && s.peerId === selfId;
      const canEdit = host || mine;
      let who = '';
      if (host && i > 0 && s.kind !== 'human') {
        who = `<select data-i="${i}" class="kind">${['open', 'closed', 'ai'].map(k => `<option value="${k}" ${s.kind === k ? 'selected' : ''}>${k === 'open' ? 'Open' : k === 'closed' ? 'Closed' : 'Computer'}</option>`).join('')}</select>`;
        if (s.kind === 'ai') who += ` <select data-i="${i}" class="diff">${DIFFS.map(d => `<option value="${d}" ${d === s.difficulty ? 'selected' : ''}>${DIFF_NAMES[d]}</option>`).join('')}</select>`;
      } else who = s.kind === 'open' ? '<span class="muted">Open — waiting for a player</span>' : s.kind === 'closed' ? '<span class="muted">Closed</span>' : `${esc(s.name)}${s.kind === 'host' ? ' <small>(host)</small>' : s.kind === 'ai' ? ` <small>(computer, ${s.difficulty})</small>` : ''}${mine ? ' <small>(you)</small>' : ''}`;
      return `<tr><td><span class="dot" style="background:${occupied ? PLAYER_COLORS[s.color] : '#555'}"></span></td><td>${who}</td>
        <td>${occupied ? `<select data-i="${i}" class="col" ${canEdit ? '' : 'disabled'}>${cols}</select>` : ''}</td>
        <td>${occupied ? `<select data-i="${i}" class="team" ${canEdit ? '' : 'disabled'}>${teams}</select>` : ''}</td></tr>`;
    }).join('');
    return `<table class="slots"><tr><th></th><th>Player</th><th>Colour</th><th>Team</th></tr>${rows}</table>`;
  }
  readSlots(lobby: Lobby) {
    this.panel.querySelectorAll<HTMLSelectElement>('select.kind').forEach(el => {
      const s = lobby.slots[Number(el.dataset.i)];
      const k = el.value as LobbySlot['kind'];
      if (s.kind !== 'human') { s.kind = k; s.name = k === 'ai' ? ['Ironwood', 'Stonevale', 'Redmarsh', 'Goldhaven', 'Ashford', 'Frostholm', 'Briarwick', 'Oakmere'][Number(el.dataset.i)] : ''; }
    });
    this.panel.querySelectorAll<HTMLSelectElement>('select.diff').forEach(el => { lobby.slots[Number(el.dataset.i)].difficulty = el.value as Difficulty; });
    this.panel.querySelectorAll<HTMLSelectElement>('select.col').forEach(el => {
      const s = lobby.slots[Number(el.dataset.i)], c = Number(el.value);
      const other = lobby.slots.find(o => o !== s && o.color === c);
      if (other) other.color = s.color;
      s.color = c;
    });
    this.panel.querySelectorAll<HTMLSelectElement>('select.team').forEach(el => { lobby.slots[Number(el.dataset.i)].team = Number(el.value); });
  }

  joinScreen(prefill: string) {
    this.leaveNet();
    this.show(`<div class="dialog"><h2>Join a game</h2>
      <label>Room code <input id="code" maxlength="6" value="${esc(prefill)}" placeholder="e.g. KX7P2Q" style="text-transform:uppercase;letter-spacing:4px;font-size:22px"></label>
      <label>Your name <input id="nm" maxlength="20" value="${esc(myName())}"></label>
      <div class="row"><button id="back">Back</button><button id="go" class="primary">Join</button></div>
      <p class="muted small">Ask the host for the 6-letter code shown in their lobby.</p></div>`);
    this.on('#back', 'click', () => { history.replaceState(null, '', location.pathname + location.search); this.main(); });
    const go = async () => {
      const code = normCode((this.panel.querySelector('#code') as HTMLInputElement).value);
      const nm = (this.panel.querySelector('#nm') as HTMLInputElement).value.trim() || myName();
      localStorage.setItem('roc-name', nm);
      if (code.length !== 6) { alert('The room code has 6 characters.'); return; }
      this.show(`<div class="dialog"><h2>Connecting…</h2><p>Looking for room <b>${code}</b>. This can take a few seconds.</p><div class="spinner"></div><button id="back">Cancel</button></div>`);
      this.on('#back', 'click', () => this.main());
      let net: Transport;
      try { net = await this.connect(code); } catch (e) { this.show(`<div class="dialog"><h2>Connection failed</h2><p>${esc(String(e))}</p><button id="back">Back</button></div>`); this.on('#back', 'click', () => this.main()); return; }
      this.net = net;
      let got = false;
      const hello = setInterval(() => { if (got || this.net !== net) { clearInterval(hello); return; } net.send({ t: 'hello', name: nm }); }, 1500);
      net.send({ t: 'hello', name: nm });
      net.onJoin(() => { if (!got) net.send({ t: 'hello', name: nm }); });
      const timeout = setTimeout(() => {
        if (!got && this.net === net) {
          this.show(`<div class="dialog"><h2>No host found</h2><p>Nobody answered in room <b>${code}</b>. Check the code, make sure the host's lobby is open, and try again. Very strict networks (some offices and schools) can block direct connections between players.</p><button id="retry">Try again</button><button id="back">Back</button></div>`);
          this.on('#retry', 'click', () => this.joinScreen(code)); this.on('#back', 'click', () => this.main());
        }
      }, 25000);
      const chat: string[] = [];
      const draw = () => {
        if (!this.lobby) return;
        const focus = document.activeElement?.id;
        this.show(`<div class="dialog wide lobby"><h2>Lobby <small>${code}</small></h2>
          ${this.slotTable(this.lobby, false, net.selfId)}
          ${this.settingsForm(this.lobby.settings, false, false)}
          <div class="chat"><div class="log">${chat.slice(-6).join('<br>')}</div><input id="chatIn" placeholder="Chat…" maxlength="120"></div>
          <p class="muted">Waiting for the host to start the game…</p>
          <div class="row"><button id="back">Leave</button></div></div>`);
        if (focus === 'chatIn') (this.panel.querySelector('#chatIn') as HTMLInputElement)?.focus();
        this.on('#back', 'click', () => this.main());
        this.panel.querySelectorAll<HTMLSelectElement>('select.col, select.team').forEach(el => el.addEventListener('change', () => {
          net.send({ t: 'setslot', [el.classList.contains('col') ? 'color' : 'team']: Number(el.value) }, this.hostId);
        }));
        const ci = this.panel.querySelector('#chatIn') as HTMLInputElement;
        ci.addEventListener('keydown', e => { if (e.key === 'Enter' && ci.value.trim()) { net.send({ t: 'chat', text: ci.value.trim() }, this.hostId); ci.value = ''; } });
      };
      net.onMessage((m: any, from) => {
        if (this.inGame || !m) return;
        if (m.t === 'lobby') {
          if (!got) { got = true; clearTimeout(timeout); this.hostId = from; }
          if (from !== this.hostId) return;
          const changed = JSON.stringify(m.lobby) !== JSON.stringify(this.lobby);
          this.lobby = m.lobby;
          if (changed) draw();
        } else if (m.t === 'chatlog' && from === this.hostId) { chat.push(String(m.line)); draw(); }
        else if (m.t === 'full') { clearTimeout(timeout); this.show(`<div class="dialog"><h2>The game is full</h2><button id="back">Back</button></div>`); this.on('#back', 'click', () => this.main()); }
        else if (m.t === 'start' && from === this.hostId) {
          const cfg = m.cfg as GameConfig;
          const meIdx = cfg.players.findIndex(p => p.peerId === net.selfId);
          if (meIdx < 0) { this.show(`<div class="dialog"><h2>The game started without you</h2><button id="back">Back</button></div>`); this.on('#back', 'click', () => this.main()); return; }
          this.startGame(cfg, meIdx, new ClientDriver(meIdx, net, this.hostId), true, net);
        }
      });
      net.onLeave((id) => {
        if (!this.inGame && id === this.hostId && this.net === net) { this.show(`<div class="dialog"><h2>The host closed the lobby</h2><button id="back">Back</button></div>`); this.on('#back', 'click', () => this.main()); }
      });
    };
    this.on('#go', 'click', go);
    (this.panel.querySelector('#code') as HTMLInputElement).addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    if (prefill.length === 6) (this.panel.querySelector('#nm') as HTMLInputElement).focus();
  }
}
