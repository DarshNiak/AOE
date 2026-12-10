// Tiny synthesized audio: sound effects and a calm generative folk melody.
// No audio files to download.

let ctx: AudioContext | null = null;
let master: GainNode, sfxGain: GainNode, musicGain: GainNode;
let noiseBuf: AudioBuffer;
const last = new Map<string, number>();
export const settings = { sfx: 0.7, music: 0.35 };

export function initAudio() {
  if (ctx) { if (ctx.state !== 'running') { ctx.resume().catch(() => {}); unlockBlip(); } return; }
  // iOS: play as media, so the ring/silent switch doesn't mute the game (Safari 17+)
  try { const as = (navigator as any).audioSession; if (as) as.type = 'playback'; } catch { /* not supported */ }
  try { ctx = new (window.AudioContext || (window as any).webkitAudioContext)(); } catch { return; }
  master = ctx.createGain(); master.gain.value = 0.8; master.connect(ctx.destination);
  sfxGain = ctx.createGain(); sfxGain.gain.value = settings.sfx; sfxGain.connect(master);
  musicGain = ctx.createGain(); musicGain.gain.value = settings.music; musicGain.connect(master);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  unlockBlip();
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
  startMusic();
}
/** iOS unlocks Web Audio only when a sound starts inside a tap (touchend/click), so play a silent one */
function unlockBlip() {
  if (!ctx) return;
  try {
    const b = ctx.createBuffer(1, 1, 22050), src = ctx.createBufferSource();
    src.buffer = b; src.connect(ctx.destination); src.start(0);
  } catch { /* ignore */ }
}
// Browsers only let audio start from a "real" user gesture: touchend / click / keydown, not touchstart.
// Listen for those everywhere, and again after the phone locks or the tab comes back.
for (const ev of ['touchend', 'click', 'keydown', 'mousedown'] as const) {
  document.addEventListener(ev, () => { initAudio(); if (ctx && ctx.state === 'running') unlockBlip(); }, { capture: true, passive: true });
}
document.addEventListener('visibilitychange', () => {
  if (!ctx) return;
  if (document.hidden) ctx.suspend().catch(() => {});
  else ctx.resume().catch(() => {});
});

export function setVolumes(sfx: number, music: number) {
  settings.sfx = sfx; settings.music = music;
  if (ctx) { sfxGain.gain.value = sfx; musicGain.gain.value = music; }
}

function tone(freq: number, dur: number, type: OscillatorType, vol: number, out: AudioNode, when = 0, slide = 0) {
  if (!ctx) return;
  const t = ctx.currentTime + when;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.05);
}
function noise(dur: number, vol: number, freq: number, q = 1, when = 0, type: BiquadFilterType = 'bandpass') {
  if (!ctx) return;
  const t = ctx.currentTime + when;
  const s = ctx.createBufferSource(); s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(sfxGain); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
}

export function sfx(name: string, minGap = 0.06) {
  if (!ctx) return;
  const now = ctx.currentTime;
  if ((last.get(name) || 0) + minGap > now) return;
  last.set(name, now);
  const r = 0.9 + Math.random() * 0.2;
  switch (name) {
    case 'click': tone(660, 0.05, 'triangle', 0.15, sfxGain); break;
    case 'select': tone(520 * r, 0.07, 'triangle', 0.12, sfxGain); tone(780 * r, 0.06, 'triangle', 0.08, sfxGain, 0.04); break;
    case 'ack': tone(330 * r, 0.08, 'square', 0.04, sfxGain); tone(440 * r, 0.1, 'triangle', 0.1, sfxGain, 0.06); break;
    case 'chop': noise(0.08, 0.25, 900 * r, 3); tone(180 * r, 0.06, 'triangle', 0.12, sfxGain); break;
    case 'mine': tone(1800 * r, 0.12, 'triangle', 0.08, sfxGain); noise(0.05, 0.15, 3000, 4); break;
    case 'build': noise(0.06, 0.25, 500 * r, 2); tone(140 * r, 0.08, 'square', 0.05, sfxGain); break;
    case 'sword': noise(0.09, 0.2, 2600 * r, 6); tone(1300 * r, 0.12, 'sawtooth', 0.03, sfxGain, 0, 0.7); break;
    case 'arrow': noise(0.15, 0.12, 1800, 1, 0, 'highpass'); break;
    case 'rock': noise(0.35, 0.35, 160, 1, 0, 'lowpass'); tone(70, 0.3, 'sine', 0.3, sfxGain, 0, 0.5); break;
    case 'die': tone(220 * r, 0.25, 'sawtooth', 0.05, sfxGain, 0, 0.5); break;
    case 'collapse': noise(0.9, 0.4, 220, 0.7, 0, 'lowpass'); break;
    case 'built': [523, 659, 784].forEach((f, i) => tone(f, 0.25, 'triangle', 0.12, sfxGain, i * 0.08)); break;
    case 'trained': tone(440, 0.1, 'triangle', 0.1, sfxGain); tone(660, 0.14, 'triangle', 0.1, sfxGain, 0.08); break;
    case 'chime': [659, 988, 1319].forEach((f, i) => tone(f * r, 1.6, 'sine', 0.07, sfxGain, i * 0.12)); break;
    case 'tech': [392, 523, 659, 784].forEach((f, i) => tone(f, 0.3, 'triangle', 0.1, sfxGain, i * 0.07)); break;
    case 'age': [262, 330, 392, 523, 659, 784].forEach((f, i) => tone(f, 0.6, 'sawtooth', 0.04, sfxGain, i * 0.1)); break;
    case 'alert': tone(220, 0.5, 'sawtooth', 0.08, sfxGain, 0, 1.02); tone(220, 0.5, 'sawtooth', 0.08, sfxGain, 0.55, 1.02); break;
    case 'error': tone(160, 0.15, 'square', 0.05, sfxGain); break;
    case 'win': [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.7, 'triangle', 0.15, sfxGain, i * 0.15)); break;
    case 'lose': [392, 330, 262, 196].forEach((f, i) => tone(f, 0.7, 'triangle', 0.15, sfxGain, i * 0.22)); break;
    case 'bell': for (let k = 0; k < 3; k++) { tone(880, 1.2, 'sine', 0.12, sfxGain, k * 0.4); tone(1320, 0.8, 'sine', 0.05, sfxGain, k * 0.4); } break;
  }
}

// ------------------------------------------------------------ music
let intensity = 0;
export function combatPulse() { intensity = Math.min(1, intensity + 0.15); }
function startMusic() {
  if (!ctx) return;
  const scale = [0, 2, 4, 7, 9, 12, 14, 16, 19];
  const chords = [[0, 7, 12], [-3, 4, 9], [-5, 2, 7], [-7, 0, 5]];
  const root = 196; // G3
  let step = 0;
  const pluck = (semi: number, when: number, vol: number) => {
    const f = root * Math.pow(2, semi / 12);
    tone(f, 1.2, 'triangle', vol, musicGain, when);
    tone(f * 2, 0.5, 'sine', vol * 0.3, musicGain, when);
  };
  const pad = (ch: number[], when: number) => { for (const s of ch) tone(root / 2 * Math.pow(2, s / 12), 3.8, 'sine', 0.05, musicGain, when); };
  const beat = 0.45;
  let nextT = ctx.currentTime + 0.5;
  const tick = () => {
    if (!ctx) return;
    while (nextT < ctx.currentTime + 1.0) {
      const when = nextT - ctx.currentTime;
      const bar = Math.floor(step / 8);
      if (step % 8 === 0) pad(chords[bar % chords.length], when);
      if (Math.random() < 0.45 || step % 4 === 0) {
        const ch = chords[bar % chords.length];
        const pick = Math.random() < 0.5 ? ch[Math.floor(Math.random() * 3)] + 12 : scale[Math.floor(Math.random() * scale.length)];
        pluck(pick, when, 0.07);
      }
      if (intensity > 0.2 && step % 2 === 0) { // war drums
        const t = ctx.currentTime + when;
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.2);
        g.gain.setValueAtTime(0.25 * intensity, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
        o.connect(g); g.connect(musicGain); o.start(t); o.stop(t + 0.35);
      }
      intensity *= 0.97;
      step++; nextT += beat;
    }
    setTimeout(tick, 250);
  };
  tick();
}
