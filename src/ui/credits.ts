// Credits: a night on the rooftop. The story of Roof Top Entertainment, told in chapters
// over a living sky where each friend is a star.
import { sfx, initAudio } from '../audio';

type Pos = [number, number, number]; // x, y (0..1 of the sky), alpha
interface Star { name: string; col: string; size: number; at: Pos[]; x?: number; y?: number; a?: number }

const SCENES = 7;
const P = (...xs: Pos[]) => { while (xs.length < SCENES) xs.push(xs[xs.length - 1]); return xs; };
// scenes: 0 rooftop · 1 first goodbye · 2 new players · 3 oceans apart · 4 waiting · 5 why · 6 finale
const STARS: Star[] = [
  { name: 'Me', col: '#ffd36b', size: 1.25, at: P([0.47, 0.30, 1], [0.45, 0.30, 1], [0.44, 0.30, 1], [0.22, 0.30, 1], [0.22, 0.30, 1], [0.24, 0.29, 1], [0.50, 0.12, 1]) },
  { name: 'Hsay', col: '#7fc8ff', size: 1.1, at: P([0.55, 0.23, 1], [0.53, 0.24, 1], [0.52, 0.24, 1], [0.30, 0.22, 1], [0.30, 0.22, 0.9], [0.31, 0.21, 1], [0.62, 0.16, 1]) },
  { name: 'Yumpri', col: '#ff8fb1', size: 1.1, at: P([0.58, 0.34, 1], [0.76, 0.22, 1], [0.74, 0.24, 1], [0.84, 0.27, 1], [0.84, 0.27, 0.75], [0.82, 0.26, 1], [0.66, 0.30, 1]) },
  { name: 'EliteRush', col: '#b9a2ff', size: 0.95, at: P([0.40, 0.21, 0.75], [0.39, 0.21, 0.75], [0.38, 0.20, 0.9], [0.16, 0.19, 0.9], [0.16, 0.19, 0.8], [0.17, 0.19, 1], [0.38, 0.16, 1]) },
  { name: 'Strenger7', col: '#7fffd0', size: 1.0, at: P([0.74, 0.24, 0], [0.76, 0.22, 0], [0.83, 0.14, 1], [0.91, 0.17, 1], [0.91, 0.17, 0.7], [0.89, 0.16, 1], [0.34, 0.30, 1]) },
  { name: 'Vortex', col: '#ffb46b', size: 1.0, at: P([0.74, 0.24, 0], [0.76, 0.22, 0], [0.82, 0.33, 1], [0.90, 0.37, 1], [0.90, 0.37, 0.7], [0.88, 0.36, 1], [0.50, 0.36, 1]) },
];
// unnamed friends who joined the lobby later (finale ring positions are set below)
for (let i = 0; i < 5; i++) {
  const a = i * 1.3, r = 0.05 + (i % 2) * 0.03;
  STARS.push({ name: '', col: '#ffffff', size: 0.55, at: P([0.76, 0.22, 0], [0.76, 0.22, 0],
    [0.70 + Math.cos(a) * r * 1.6, 0.27 + Math.sin(a) * r, 0.8], [0.68 + Math.cos(a) * r * 1.4, 0.30 + Math.sin(a) * r, 0.7],
    [0.68 + Math.cos(a) * r * 1.4, 0.30 + Math.sin(a) * r, 0.5], [0.68 + Math.cos(a) * r * 1.4, 0.30 + Math.sin(a) * r, 0.8],
    [0.5 + Math.cos(a + 0.6) * 0.26, 0.24 + Math.sin(a + 0.6) * 0.13, 0.85]) });
}
// finale: all friends on one glowing ring, "Me" at the top
STARS.forEach((st, i) => { const a = -Math.PI / 2 + i * (2 * Math.PI / STARS.length); st.at[6] = [0.5 + Math.cos(a) * 0.2, 0.2 + Math.sin(a) * 0.12, st.name ? 1 : 0.8]; });
const LINKS: [number, number][] = [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 4], [2, 5], [4, 5], [2, 6], [4, 7], [5, 8], [6, 9], [7, 10], [0, 4], [0, 5], [1, 5], [3, 4]];
function linkAlpha(a: number, b: number, sc: number): number {
  const home = (i: number) => i === 0 || i === 1 || i === 3;
  const far = (i: number) => i === 2 || i === 4 || i === 5 || i >= 6;
  if (sc === 6) return 0.6;
  const cross = (home(a) && far(b)) || (home(b) && far(a));
  if (sc === 0) return a <= 3 && b <= 3 ? 0.5 : 0;
  if (sc === 1) return a <= 3 && b <= 3 ? (cross ? 0.12 : 0.5) : 0;
  if (sc === 2) return cross ? (a === 0 && b === 2 ? 0.45 : 0) : (a <= 3 && b <= 3 ? 0.5 : 0.4);
  if (sc === 3) return cross ? (a === 0 && b === 2 ? 0.16 : 0) : 0.4;
  if (sc === 4) return cross ? 0 : 0.28;
  return cross ? 0.5 : 0.5; // 5: everyone reconnects
}

interface Chapter { kicker: string; title: string; html: string }
const w = (t: string, d0 = 0) => t.split(' ').map((x, i) => `<span class="cw" style="animation-delay:${(d0 + i * 0.05).toFixed(2)}s">${x}</span>`).join(' ');
let delay = 0;
const line = (t: string, cls = '') => { const h = `<p class="cl ${cls}">${w(t, delay)}</p>`; delay += 0.35 + t.split(' ').length * 0.05; return h; };
const reset = () => { delay = 0.4; return ''; };
const block = (h: string, extra = 0.6) => { const out = `<div class="cblk" style="animation-delay:${delay.toFixed(2)}s">${h}</div>`; delay += extra; return out; };

const CHAPTERS: Chapter[] = [
  { kicker: 'Save file 01 · The teenage years', title: 'The Rooftop', html: reset()
    + line('There was a time when the days never really ended.')
    + line('No alarms. No deadlines. No responsibilities. Just games, and lots of fun.')
    + line('Me, Hsay and Yumpri, and some nights EliteRush too, playing all day and all night. In my room. At the farm. In the parking lot.')
    + line('And up on the roof top, where the sky was our only ceiling.')
    + line('That is where the name was born.', 'em')
    + block('<div class="cbrand">Roof Top Entertainment</div>', 0.8)
    + block('<div class="cchips"><span>Time played: ∞</span><span>Worries: 0</span><span>Fun: MAX</span></div>') },
  { kicker: 'Chapter II', title: 'The First Goodbye', html: reset()
    + line('Then we grew up.')
    + line('Yumpri packed his bags for another town, to study.')
    + line('The games stayed. We found each other again, over the internet.')
    + line('But the place next to me on the roof was empty.')
    + line('The voice was there. The presence was not.', 'em')
    + block('<div class="cchips"><span class="dim">Players in the room: one less</span></div>') },
  { kicker: 'Chapter III', title: 'New Players Joined', html: reset()
    + block('<div class="ctoasts"><div>▶ A new player joined the lobby</div><div>▶ Another player joined the lobby</div><div>▶ Squad size: bigger, louder, better</div></div>', 1.4)
    + line('Every goodbye hides a little gift.')
    + line('Far away, he found new friends, and he brought them into our games.')
    + line('The lobby got bigger. The nights got louder.')
    + line('Strangers became teammates. Teammates became family.', 'em')
    + line('It was soooo much fun.') },
  { kicker: 'Chapter IV', title: 'Oceans Apart', html: reset()
    + line('Then life took its second twist.')
    + line('Yumpri, Strenger7 and Vortex flew to Canada, to study, to settle, to build new lives.')
    + line('This one hurt more.', 'em')
    + block('<div class="csplit"><div><b>🌙</b><span>Night here</span></div><div class="cocean"><i></i><small>an ocean and a clock between us</small></div><div><b>☀️</b><span>Morning there</span></div></div>', 0.9)
    + line('Now there are jobs, and a clock that never agrees with us.')
    + line('When our day ends, theirs is just beginning.') },
  { kicker: 'Chapter V', title: 'This Weekend, For Sure', html: reset()
    + block(`<div class="cchat">${[
      ['l', "we'll play this weekend 🎮"], ['r', 'tuesday works?'], ['l', 'friday I have leave!!'],
      ['r', '…'], ['l', "sorry guys, can't make it today 😔"], ['r', 'next week then. for sure.'],
    ].map(([s, t], i) => `<div class="cb ${s}" style="animation-delay:${(delay + 0.2 + i * 0.75).toFixed(2)}s">${t}</div>`).join('')}<div class="cseen" style="animation-delay:${(delay + 4.9).toFixed(2)}s">Seen ✓✓</div></div>`, 5.4)
    + line('Now we wait for each other’s time, just to live that life again, even for one hour.')
    + line('Getting everyone online at the same moment has become the hardest quest of all.', 'em') },
  { kicker: 'Chapter VI', title: 'Why This Game Exists', html: reset()
    + line('So I kept living those nights in my thoughts… and I built this.')
    + block('<div class="cdev"><span><b>📱</b>Any phone</span><span><b>💻</b>Any laptop</span><span><b>🌍</b>Any time zone</span></div>', 0.8)
    + line('We were middle-class kids. We remember when the big AAA game ran on only a couple of friends’ PCs, and everyone else just watched.')
    + line('This one is light. It runs in a browser, on a phone, anywhere.')
    + line('So whenever we find even a little time, wherever we are, we can play. :)', 'em') },
  { kicker: '', title: '', html: reset()
    + block('<div class="cfin-pre">Roof Top Entertainment</div><div class="cfin-sub">presents</div><div class="cfin-title">Realm of Clans</div>', 1.2)
    + block('<div class="cfin-ded">Dedicated to</div><div class="cnames">' + ['Hsay', 'Yumpri', 'EliteRush', 'Strenger7', 'Vortex'].map((n, i) => `<span style="--c:${STARS[i + 1].col}">${n}</span>`).join('') + '</div><div class="cfin-ded small">and every friend who ever joined the lobby</div>', 1)
    + line('From the rooftop to every time zone: the lobby is always open.', 'em')
    + block('<div class="cfin-btns"><button class="primary" data-a="host">▶ Host a game for the squad</button><button data-a="close">Back to menu</button></div><p class="cfin-foot">A Game by RTE (Roof Top Entertainment)</p>') },
];

export function showCredits(parent: HTMLElement, onClose: () => void, onHost: () => void) {
  initAudio();
  const root = document.createElement('div');
  root.id = 'credits';
  root.innerHTML = `<canvas class="cr-sky"></canvas><div class="cr-vignette"></div>
    <button class="cr-close" title="Close (Esc)">✕</button>
    <div class="cr-stage"></div>
    <div class="cr-nav"><button class="cr-prev" title="Back">‹</button><div class="cr-dots">${CHAPTERS.map(() => '<i></i>').join('')}</div><button class="cr-next" title="Next">›</button></div>
    <div class="cr-hint">tap anywhere to continue</div>`;
  parent.appendChild(root);
  const cv = root.querySelector('canvas') as HTMLCanvasElement;
  const g = cv.getContext('2d')!;
  const stage = root.querySelector('.cr-stage') as HTMLElement;
  const dots = Array.from(root.querySelectorAll('.cr-dots i')) as HTMLElement[];
  const hint = root.querySelector('.cr-hint') as HTMLElement;
  let ch = -1, sceneT = 0, alive = true, W = 0, H = 0, dpr = 1;

  // ---------------- sky setup
  const rnd = mulberry(20240607);
  const sky = Array.from({ length: 260 }, () => ({ x: rnd(), y: rnd() * 0.8, r: 0.3 + rnd() * 1.1, ph: rnd() * 6.28, sp: 0.5 + rnd() * 2 }));
  const city = Array.from({ length: 34 }, (_, i) => ({ x: i / 34, w: 0.018 + rnd() * 0.03, h: 0.05 + rnd() * 0.13, win: Array.from({ length: 10 }, () => rnd()) }));
  const embers = Array.from({ length: 40 }, () => ({ x: rnd(), y: rnd(), v: 0.01 + rnd() * 0.025, ph: rnd() * 6.28 }));
  let shoot: { x: number; y: number; vx: number; vy: number; life: number } | null = null;
  for (const s of STARS) { s.x = s.at[0][0]; s.y = s.at[0][1]; s.a = 0; }
  let people = 3, peopleT = 3; // silhouettes sitting on the roof edge
  // the horizon behind the roof: village (chapter I) → city (Yumpri moves) → village | ocean | big city (Canada)
  const lay = { v: 1, c: 0, s: 0 };
  const LAY: [number, number, number][] = [[1, 0, 0], [0, 1, 0], [0, 1, 0], [0, 0, 1], [0, 0, 1], [0, 0, 1], [0, 0, 1]];
  const trees = Array.from({ length: 9 }, () => ({ x: rnd(), s: 0.7 + rnd() * 0.6, pine: rnd() < 0.45 }));
  const PEOPLE = [3, 2, 2, 1, 1, 1, 1];

  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px';
  };
  resize();
  window.addEventListener('resize', resize);

  const go = (i: number) => {
    if (i < 0 || i >= CHAPTERS.length || i === ch) return;
    ch = i; sceneT = 0;
    const c = CHAPTERS[i];
    stage.classList.remove('in'); void stage.offsetWidth;
    stage.innerHTML = (c.title ? `<div class="ck">${c.kicker}</div><h2 class="ct">${c.title}</h2>` : '') + `<div class="cbody">${c.html}</div>`;
    stage.classList.add('in');
    stage.classList.toggle('fin', !c.title);
    stage.scrollTop = 0;
    dots.forEach((d, k) => d.classList.toggle('on', k === i));
    hint.classList.toggle('hidden', i === CHAPTERS.length - 1);
    peopleT = PEOPLE[i];
    sfx('chime');
    userScrolled = false;
    stage.querySelectorAll<HTMLButtonElement>('.cfin-btns button').forEach(b => b.onclick = (e) => { e.stopPropagation(); sfx('click'); close(); if (b.dataset.a === 'host') onHost(); });
  };
  const close = () => {
    if (!alive) return;
    alive = false;
    window.removeEventListener('resize', resize);
    window.removeEventListener('keydown', key, true);
    root.classList.add('out');
    setTimeout(() => root.remove(), 600);
    onClose();
  };
  const key = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'Enter') { e.preventDefault(); go(ch + 1); }
    else if (e.key === 'ArrowLeft') go(ch - 1);
  };
  window.addEventListener('keydown', key, true);
  (root.querySelector('.cr-close') as HTMLElement).onclick = (e) => { e.stopPropagation(); close(); };
  (root.querySelector('.cr-prev') as HTMLElement).onclick = (e) => { e.stopPropagation(); go(ch - 1); };
  (root.querySelector('.cr-next') as HTMLElement).onclick = (e) => { e.stopPropagation(); go(ch + 1); };
  dots.forEach((d, k) => d.onclick = (e) => { e.stopPropagation(); go(k); });
  root.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('button,a')) return;
    if (window.getSelection()?.toString()) return;
    go(ch + 1);
  });

  // short screens: follow the text as it appears, unless the reader scrolls themselves
  let userScrolled = false;
  stage.addEventListener('wheel', () => { userScrolled = true; }, { passive: true });
  stage.addEventListener('touchmove', () => { userScrolled = true; }, { passive: true });
  const follow = setInterval(() => {
    if (!alive) { clearInterval(follow); return; }
    if (userScrolled || stage.scrollHeight <= stage.clientHeight + 4) return;
    let bottom = 0;
    stage.querySelectorAll<HTMLElement>('.cw, .cblk, .cb').forEach(el => { if (getComputedStyle(el).opacity !== '0') bottom = Math.max(bottom, el.offsetTop + el.offsetHeight); });
    const want = Math.min(stage.scrollHeight - stage.clientHeight, bottom - stage.clientHeight + 24);
    if (want > stage.scrollTop + 2) stage.scrollTop += Math.max(1, (want - stage.scrollTop) * 0.12);
  }, 50);

  // ---------------- animation
  let last = 0, T = 0;
  const frame = (t: number) => {
    if (!alive && !root.isConnected) return;
    const dt = last ? Math.min(0.05, (t - last) / 1000) : 0.016; last = t; T += dt; sceneT += dt;
    draw(dt);
    requestAnimationFrame(frame);
  };
  const draw = (dt: number) => {
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const sc = Math.max(0, ch);
    const dawn = sc === 6 ? Math.min(1, sceneT / 4) : sc === 5 ? Math.min(0.35, sceneT / 6) : 0;
    // sky gradient: deep night, warming at the end
    const gr = g.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, mix('#05061a', '#14123a', dawn));
    gr.addColorStop(0.55, mix('#1a1446', '#4a2a6a', dawn));
    gr.addColorStop(0.82, mix('#3b2256', '#c0627a', dawn));
    gr.addColorStop(1, mix('#5a2d4a', '#ffb070', dawn));
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    // aurora ribbon
    for (let k = 0; k < 3; k++) {
      g.beginPath();
      for (let x = 0; x <= W; x += 16) {
        const y = H * (0.18 + k * 0.05) + Math.sin(x * 0.004 + T * 0.25 + k) * 26 + Math.sin(x * 0.011 - T * 0.4) * 10;
        x === 0 ? g.moveTo(x, y) : g.lineTo(x, y);
      }
      g.strokeStyle = `rgba(${k === 1 ? '120,255,210' : '150,140,255'},${0.05 + 0.02 * Math.sin(T * 0.7 + k)})`;
      g.lineWidth = 40 - k * 10; g.stroke();
    }
    // stars
    for (const s of sky) {
      const tw = 0.55 + 0.45 * Math.sin(T * s.sp + s.ph);
      g.globalAlpha = tw * (1 - dawn * 0.6);
      g.fillStyle = '#fff';
      g.beginPath(); g.arc(s.x * W, s.y * H, s.r, 0, 6.283); g.fill();
    }
    g.globalAlpha = 1;
    // moon
    const mx = W * (0.12 + sc * 0.03 + sceneT * 0.002), my = H * 0.12;
    const mg = g.createRadialGradient(mx, my, 4, mx, my, 70);
    mg.addColorStop(0, 'rgba(255,246,220,0.9)'); mg.addColorStop(0.25, 'rgba(255,240,200,0.25)'); mg.addColorStop(1, 'rgba(255,240,200,0)');
    g.fillStyle = mg; g.beginPath(); g.arc(mx, my, 70, 0, 6.283); g.fill();
    g.fillStyle = '#fff4d6'; g.beginPath(); g.arc(mx, my, 16, 0, 6.283); g.fill();
    g.fillStyle = mix('#05061a', '#14123a', dawn); g.beginPath(); g.arc(mx + 7, my - 4, 14, 0, 6.283); g.fill();
    // shooting star
    if (!shoot && Math.random() < dt * 0.25) shoot = { x: Math.random() * W, y: Math.random() * H * 0.3, vx: -380 - Math.random() * 200, vy: 160 + Math.random() * 80, life: 1 };
    if (shoot) {
      shoot.x += shoot.vx * dt; shoot.y += shoot.vy * dt; shoot.life -= dt * 1.2;
      const lg = g.createLinearGradient(shoot.x, shoot.y, shoot.x - shoot.vx * 0.25, shoot.y - shoot.vy * 0.25);
      lg.addColorStop(0, `rgba(255,255,255,${Math.max(0, shoot.life)})`); lg.addColorStop(1, 'rgba(255,255,255,0)');
      g.strokeStyle = lg; g.lineWidth = 2; g.beginPath(); g.moveTo(shoot.x, shoot.y); g.lineTo(shoot.x - shoot.vx * 0.25, shoot.y - shoot.vy * 0.25); g.stroke();
      if (shoot.life <= 0) shoot = null;
    }
    // friends: stars ease towards this scene's places
    const k = 1 - Math.pow(0.0025, dt * 0.35);
    for (const s of STARS) {
      const [tx, ty, ta] = s.at[sc];
      s.x! += (tx - s.x!) * k; s.y! += (ty - s.y!) * k; s.a! += (ta * (ch < 0 ? 0 : 1) - s.a!) * k * 1.4;
    }
    const sx = (s: Star) => s.x! * W, sy = (s: Star) => s.y! * H * 0.95;
    // links (the "network"); at the finale everyone joins one ring
    const pairs: [number, number][] = sc === 6
      ? (() => { const ids = STARS.map((_, i) => i).sort((i, j) => Math.atan2(STARS[i].at[6][1] - 0.24, STARS[i].at[6][0] - 0.5) - Math.atan2(STARS[j].at[6][1] - 0.24, STARS[j].at[6][0] - 0.5)); return ids.map((id, k) => [id, ids[(k + 1) % ids.length]] as [number, number]); })()
      : LINKS;
    for (const [a, b] of pairs) {
      const A = STARS[a], B = STARS[b];
      const la = linkAlpha(a, b, sc) * Math.min(A.a!, B.a!);
      if (la < 0.01) continue;
      const flick = sc === 4 ? 0.5 + 0.5 * Math.sin(T * 3 + a * 2 + b) : 1;
      g.strokeStyle = sc >= 5 ? `rgba(255,214,120,${la * flick})` : `rgba(190,200,255,${la * flick})`;
      g.lineWidth = sc >= 5 ? 1.6 : 1;
      g.setLineDash(sc === 3 || sc === 1 ? [4, 6] : []);
      g.beginPath(); g.moveTo(sx(A), sy(A)); g.lineTo(sx(B), sy(B)); g.stroke();
      g.setLineDash([]);
      if (sc >= 5) { // packets of light travelling between friends: online together again
        const f = (T * 0.35 + a * 0.17 + b * 0.31) % 1;
        const px = sx(A) + (sx(B) - sx(A)) * f, py = sy(A) + (sy(B) - sy(A)) * f;
        g.fillStyle = `rgba(255,236,170,${la * 1.6})`; g.beginPath(); g.arc(px, py, 2.4, 0, 6.283); g.fill();
      }
    }
    // labels for home / far away
    if (sc === 3 || sc === 4) {
      g.font = '600 12px system-ui, sans-serif'; g.textAlign = 'center';
      g.fillStyle = `rgba(255,255,255,${0.35 * Math.min(1, sceneT)})`;
      g.fillText('HOME', W * 0.23, H * 0.43); g.fillText('CANADA', W * 0.86, H * 0.47);
    }
    for (const s of STARS) {
      if (s.a! < 0.02) continue;
      const x = sx(s), y = sy(s), r = 3.2 * s.size * (1 + 0.15 * Math.sin(T * 2 + x));
      const halo = g.createRadialGradient(x, y, 0, x, y, r * 7);
      halo.addColorStop(0, hexA(s.col, 0.55 * s.a!)); halo.addColorStop(1, hexA(s.col, 0));
      g.fillStyle = halo; g.beginPath(); g.arc(x, y, r * 7, 0, 6.283); g.fill();
      g.fillStyle = hexA('#ffffff', s.a!); g.beginPath(); g.arc(x, y, r, 0, 6.283); g.fill();
      // four-point sparkle
      g.strokeStyle = hexA(s.col, 0.6 * s.a!); g.lineWidth = 1;
      g.beginPath(); g.moveTo(x - r * 3, y); g.lineTo(x + r * 3, y); g.moveTo(x, y - r * 3); g.lineTo(x, y + r * 3); g.stroke();
      if (s.name) {
        g.font = `${s.name === 'Me' ? 700 : 600} ${W < 600 ? 11 : 13}px system-ui, sans-serif`; g.textAlign = 'center';
        g.fillStyle = hexA('#f6ecd2', 0.85 * s.a!);
        g.fillText(s.name, x, y - r * 3 - 6);
      }
    }
    // horizon layers, cross-fading between chapters
    const base = H * 0.86;
    const [tv, tc, ts] = LAY[sc];
    const kk = Math.min(1, dt * 0.9);
    lay.v += (tv - lay.v) * kk; lay.c += (tc - lay.c) * kk; lay.s += (ts - lay.s) * kk;
    if (lay.v > 0.01) drawVillage(0, W, lay.v, 0.93);
    if (lay.c > 0.01) drawCity(0, W, lay.c, false);
    if (lay.s > 0.01) {
      drawSea(W * 0.4, W * 0.6, lay.s);
      drawVillage(0, W * 0.42, lay.s, 0.62);
      drawCity(W * 0.58, W, lay.s, true);
      drawPlanes(lay.s);
    }
    // rising embers / fireflies
    for (const e of embers) {
      e.y -= e.v * dt; if (e.y < 0.35) { e.y = 1; e.x = Math.random(); }
      const ex = (e.x + Math.sin(T * 0.8 + e.ph) * 0.01) * W, ey = e.y * H;
      g.fillStyle = `rgba(255,200,120,${0.5 * Math.min(1, (e.y - 0.35) * 2) * (0.5 + 0.5 * Math.sin(T * 3 + e.ph))})`;
      g.beginPath(); g.arc(ex, ey, 1.6, 0, 6.283); g.fill();
    }
    drawRoof(g, W, H, T, dawn);
    // friends sitting on the edge of the roof
    people += (peopleT - people) * Math.min(1, dt * 1.2);
    const roofY = H * 0.885;
    const cx0 = W < 700 ? W * 0.5 : W * 0.15, sp = W < 700 ? 34 : 40, S = W < 700 ? 1.2 : 1.5;
    const seats = [cx0, cx0 + sp, cx0 - sp];
    for (let i = 0; i < 3; i++) {
      const al = Math.max(0, Math.min(1, people - i));
      if (al < 0.02) continue;
      const px = seats[i], py = roofY;
      g.globalAlpha = al;
      g.fillStyle = '#05030b';
      g.beginPath(); g.arc(px, py - 30 * S, 7 * S, 0, 6.283); g.fill();
      g.beginPath(); g.moveTo(px - 9 * S, py - 2); g.quadraticCurveTo(px - 10 * S, py - 24 * S, px, py - 23 * S); g.quadraticCurveTo(px + 10 * S, py - 24 * S, px + 9 * S, py - 2); g.fill();
      g.globalAlpha = 1;
    }
    // the screen glow in my hands (laptop at first, then a phone)
    const gx = cx0 + 10 * S, gy = roofY - 14 * S;
    const glow = g.createRadialGradient(gx, gy, 0, gx, gy, 34);
    glow.addColorStop(0, 'rgba(140,200,255,0.55)'); glow.addColorStop(1, 'rgba(140,200,255,0)');
    g.fillStyle = glow; g.beginPath(); g.arc(gx, gy, 34, 0, 6.283); g.fill();
    g.fillStyle = '#bfe3ff'; g.fillRect(gx - (sc >= 3 ? 2 : 6), gy - 3, sc >= 3 ? 4 : 12, sc >= 3 ? 6 : 5);
  };
  // ---------------- horizon pieces
  function hills(x0: number, x1: number, amp: number, off: number, col: string, a: number) {
    const base = H * 0.86;
    g.globalAlpha = a; g.fillStyle = col;
    g.beginPath(); g.moveTo(x0, base + 4);
    for (let x = x0; x <= x1 + 1; x += 8) {
      const y = base - H * amp * (0.55 + 0.3 * Math.sin(x * 0.006 + off) + 0.15 * Math.sin(x * 0.017 + off * 2));
      g.lineTo(x, y);
    }
    g.lineTo(x1, base + 4); g.closePath(); g.fill();
    g.globalAlpha = 1;
  }
  function drawVillage(x0: number, x1: number, a: number, houseAt: number) {
    const base = H * 0.86, wd = x1 - x0;
    hills(x0, x1, 0.09, 1.3, '#1a1233', a);
    // trees on the far hills
    g.globalAlpha = a; g.fillStyle = '#120c26';
    for (const t of trees) {
      const tx = x0 + t.x * wd, ty = base - H * 0.035, s = t.s * (W < 700 ? 0.8 : 1);
      if (t.pine) { g.beginPath(); g.moveTo(tx, ty - 34 * s); g.lineTo(tx - 10 * s, ty); g.lineTo(tx + 10 * s, ty); g.closePath(); g.fill(); }
      else { g.beginPath(); g.arc(tx, ty - 16 * s, 11 * s, 0, 6.283); g.fill(); g.fillRect(tx - 1.5, ty - 8 * s, 3, 8 * s); }
    }
    g.globalAlpha = 1;
    hills(x0, x1, 0.045, 4.1, '#110b22', a);
    // the one small house, its window still warm
    const hx = x0 + houseAt * wd, hy = base - H * 0.02, S = W < 700 ? 0.8 : 1;
    g.globalAlpha = a;
    g.fillStyle = '#0d0819';
    g.fillRect(hx - 24 * S, hy - 22 * S, 48 * S, 22 * S);
    g.beginPath(); g.moveTo(hx - 30 * S, hy - 21 * S); g.lineTo(hx, hy - 42 * S); g.lineTo(hx + 30 * S, hy - 21 * S); g.closePath(); g.fill();
    g.fillRect(hx + 12 * S, hy - 44 * S, 6 * S, 14 * S); // chimney
    const flick = 0.8 + 0.2 * Math.sin(T * 7) * Math.sin(T * 3.1);
    const wg = g.createRadialGradient(hx - 9 * S, hy - 12 * S, 0, hx - 9 * S, hy - 12 * S, 26 * S);
    wg.addColorStop(0, `rgba(255,190,90,${0.45 * flick})`); wg.addColorStop(1, 'rgba(255,190,90,0)');
    g.fillStyle = wg; g.beginPath(); g.arc(hx - 9 * S, hy - 12 * S, 26 * S, 0, 6.283); g.fill();
    g.fillStyle = `rgba(255,205,120,${flick})`; g.fillRect(hx - 14 * S, hy - 16 * S, 9 * S, 8 * S);
    g.fillStyle = '#1c1230'; g.fillRect(hx + 4 * S, hy - 14 * S, 7 * S, 14 * S); // door
    // chimney smoke
    for (let i = 0; i < 5; i++) {
      const f = (T * 0.12 + i / 5) % 1;
      g.fillStyle = `rgba(190,180,220,${0.14 * (1 - f)})`;
      g.beginPath(); g.arc(hx + 15 * S + Math.sin(f * 6 + i) * 6 + f * 14, hy - 46 * S - f * 50, 4 + f * 9, 0, 6.283); g.fill();
    }
    // a little fence
    g.strokeStyle = '#0d0819'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(hx + 32 * S, hy - 6 * S); g.lineTo(hx + 70 * S, hy - 6 * S);
    for (let k = 0; k <= 4; k++) { g.moveTo(hx + (32 + k * 9.5) * S, hy); g.lineTo(hx + (32 + k * 9.5) * S, hy - 10 * S); }
    g.stroke();
    g.globalAlpha = 1;
  }
  function drawCity(x0: number, x1: number, a: number, big: boolean) {
    const base = H * 0.86, wd = x1 - x0;
    g.globalAlpha = a;
    for (const b of city) {
      const bx = x0 + b.x * wd, bw = b.w * W * (big ? 0.75 : 1), bh = b.h * H * (big ? 1.45 : 1);
      g.fillStyle = '#120c24'; g.fillRect(bx, base - bh, bw, bh + 2);
      g.fillStyle = 'rgba(255,200,110,0.55)';
      b.win.forEach((v, i) => { if ((v + Math.floor(T * 0.2 + v * 9) * 0.13) % 1 < 0.35) g.fillRect(bx + 3 + (i % 3) * (bw / 3.4), base - bh + 6 + Math.floor(i / 3) * 9, 2.5, 3.5); });
      if (big && b.h > 0.13) { g.fillStyle = `rgba(255,60,60,${0.5 + 0.5 * Math.sin(T * 2 + b.x * 20)})`; g.fillRect(bx + bw / 2 - 1, base - bh - 3, 2.5, 2.5); }
    }
    if (big) { // a tall spire over the skyline
      const sx = x0 + wd * 0.42, top = base - H * 0.4;
      g.fillStyle = '#140d28';
      g.beginPath(); g.moveTo(sx - 7, base); g.lineTo(sx - 2.5, top + 40); g.lineTo(sx + 2.5, top + 40); g.lineTo(sx + 7, base); g.closePath(); g.fill();
      g.beginPath(); g.ellipse(sx, top + 52, 13, 7, 0, 0, 6.283); g.fill();
      g.fillRect(sx - 1, top, 2, 44);
      g.fillStyle = 'rgba(170,220,255,0.6)'; g.fillRect(sx - 9, top + 51, 18, 2);
      g.fillStyle = `rgba(255,70,70,${0.5 + 0.5 * Math.sin(T * 2.6)})`; g.beginPath(); g.arc(sx, top - 1, 2.5, 0, 6.283); g.fill();
    }
    g.globalAlpha = 1;
  }
  function drawSea(x0: number, x1: number, a: number) {
    const top = H * 0.835, bot = H * 0.885;
    g.globalAlpha = a;
    const sg = g.createLinearGradient(0, top, 0, bot);
    sg.addColorStop(0, '#1d2350'); sg.addColorStop(1, '#0c0f2a');
    g.fillStyle = sg; g.fillRect(x0 - 40, top, x1 - x0 + 80, bot - top);
    g.strokeStyle = 'rgba(170,190,255,0.35)'; g.lineWidth = 1;
    for (let i = 0; i < 7; i++) {
      const y = top + 4 + i * 4, o = (T * (10 + i * 3)) % 40;
      g.setLineDash([10 + i * 2, 18]); g.lineDashOffset = -o;
      g.beginPath(); g.moveTo(x0 - 30, y); g.lineTo(x1 + 30, y); g.stroke();
    }
    g.setLineDash([]); g.lineDashOffset = 0;
    g.globalAlpha = 1;
  }
  function drawPlanes(a: number) {
    // one flight heading away from home, one flying back
    for (let k = 0; k < 2; k++) {
      const f = ((T * 0.028 + k * 0.5) % 1);
      const dir = k === 0 ? 1 : -1;
      const x = dir > 0 ? -0.08 * W + f * 1.16 * W : 1.08 * W - f * 1.16 * W;
      const y = H * (k === 0 ? 0.37 : 0.43) - Math.sin(f * Math.PI) * H * 0.06;
      g.save(); g.translate(x, y); g.scale(1.4, 1.4); g.translate(-x, -y);
      const tail = g.createLinearGradient(x, y, x - dir * 140, y + 8);
      tail.addColorStop(0, `rgba(230,225,255,${0.35 * a})`); tail.addColorStop(1, 'rgba(230,225,255,0)');
      g.strokeStyle = tail; g.lineWidth = 2; g.beginPath(); g.moveTo(x - dir * 8, y); g.lineTo(x - dir * 140, y + 8); g.stroke();
      g.globalAlpha = a; g.fillStyle = '#cfc8ec';
      g.beginPath(); g.moveTo(x + dir * 11, y); g.lineTo(x - dir * 10, y - 2); g.lineTo(x - dir * 10, y + 2); g.closePath(); g.fill();
      g.fillStyle = '#a9a2d0'; g.beginPath(); g.moveTo(x + dir * 1, y); g.lineTo(x - dir * 5, y - 7); g.lineTo(x - dir * 3, y); g.lineTo(x - dir * 5, y + 4); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(x - dir * 8, y); g.lineTo(x - dir * 12, y - 5); g.lineTo(x - dir * 10, y); g.closePath(); g.fill();
      const blink = Math.sin(T * 6 + k * 2) > 0.6;
      g.fillStyle = `rgba(255,70,70,${blink ? 1 : 0.35})`; g.beginPath(); g.arc(x - dir * 5, y - 7, 1.6, 0, 6.283); g.fill();
      g.fillStyle = `rgba(255,255,255,${Math.sin(T * 9 + k) > 0.85 ? 1 : 0.15})`; g.beginPath(); g.arc(x - dir * 11, y - 4, 1.4, 0, 6.283); g.fill();
      g.globalAlpha = 1;
      g.restore();
    }
  }

  requestAnimationFrame(frame);
  setTimeout(() => go(0), 250);
}

function drawRoof(g: CanvasRenderingContext2D, W: number, H: number, T: number, dawn: number) {
  const y = H * 0.885;
  // water tank on legs and an old antenna
  g.fillStyle = '#0b0716';
  const tx = W * 0.82;
  g.fillRect(tx - 2, y - 70, 4, 70); g.fillRect(tx + 44, y - 70, 4, 70);
  g.beginPath(); g.ellipse(tx + 23, y - 74, 32, 8, 0, 0, 6.283); g.fill();
  g.fillRect(tx - 9, y - 112, 64, 38);
  g.beginPath(); g.ellipse(tx + 23, y - 112, 32, 8, 0, 0, 6.283); g.fill();
  const ax = W * 0.13;
  g.strokeStyle = '#0b0716'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(ax, y); g.lineTo(ax, y - 96); g.moveTo(ax - 18, y - 80); g.lineTo(ax + 18, y - 80); g.moveTo(ax - 12, y - 66); g.lineTo(ax + 12, y - 66); g.stroke();
  g.fillStyle = `rgba(255,60,60,${0.5 + 0.5 * Math.sin(T * 2.4)})`; g.beginPath(); g.arc(ax, y - 98, 2.5, 0, 6.283); g.fill();
  // string lights between the antenna and the tank
  const x0 = ax, y0 = y - 70, x1 = tx - 2, y1 = y - 58;
  g.strokeStyle = 'rgba(20,12,30,0.9)'; g.lineWidth = 1.2;
  g.beginPath();
  const pt = (f: number) => [x0 + (x1 - x0) * f, y0 + (y1 - y0) * f + Math.sin(f * Math.PI) * 34 + Math.sin(T * 0.9) * 2 * Math.sin(f * Math.PI)];
  for (let f = 0; f <= 1.001; f += 0.02) { const [px, py] = pt(f); f === 0 ? g.moveTo(px, py) : g.lineTo(px, py); }
  g.stroke();
  const cols = ['#ffcf6b', '#ff8fb1', '#7fc8ff', '#7fffd0', '#ffb46b'];
  for (let i = 1; i < 22; i++) {
    const f = i / 22, [px, py] = pt(f);
    const on = 0.65 + 0.35 * Math.sin(T * 2 + i * 1.7);
    const c = cols[i % cols.length];
    const bg = g.createRadialGradient(px, py + 3, 0, px, py + 3, 10);
    bg.addColorStop(0, hexA(c, 0.6 * on)); bg.addColorStop(1, hexA(c, 0));
    g.fillStyle = bg; g.beginPath(); g.arc(px, py + 3, 10, 0, 6.283); g.fill();
    g.fillStyle = hexA(c, on); g.beginPath(); g.arc(px, py + 3, 2.2, 0, 6.283); g.fill();
  }
  // the roof itself with its low wall
  g.fillStyle = mix('#0a0614', '#1b0f22', dawn);
  g.fillRect(0, y, W, H - y);
  g.fillStyle = mix('#140b22', '#2a1830', dawn);
  g.fillRect(0, y - 4, W, 8);
}

function mulberry(a: number) { return () => { a |= 0; a = a + 0x6d2b79f5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function hexA(hex: string, a: number) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${Math.max(0, Math.min(1, a)).toFixed(3)})`; }
function mix(h1: string, h2: string, t: number) {
  const a = parseInt(h1.slice(1), 16), b = parseInt(h2.slice(1), 16);
  const c = (s: number) => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t);
  return `rgb(${c(16)},${c(8)},${c(0)})`;
}
