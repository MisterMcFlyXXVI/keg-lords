// Tiny procedural WebAudio sound effects (no audio files): sizzle, cannon boom, splash, bark,
// squawk, bell, megalodon roar, legendary sting, ghost wail, shore weapons.
//
// iOS etiquette: the context is created and resumed only inside a user gesture (installAudioUnlock
// listens for the first tap), and the page's audio session is declared 'ambient' so the hardware
// silent switch mutes the game, like any polite casual game.
let ctx = null;
let master = null;
let muted = localStorage.getItem('keglords.muted') === '1';
const muteListeners = new Set();
export const isMuted = () => muted;
export function setMuted(m) {
  muted = !!m;
  localStorage.setItem('keglords.muted', muted ? '1' : '0');
  if (master && ctx) master.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, 0.03);
  muteListeners.forEach((fn) => fn(muted));
  return muted;
}
export const onMute = (fn) => { muteListeners.add(fn); return () => muteListeners.delete(fn); };
export function audio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch { /* older Safari */ }
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 1;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended' || ctx.state === 'interrupted') ctx.resume().catch(() => {});
  return ctx;
}
/** The node every sound connects to (so mute is instant, music included). */
export const out = () => (audio() ? master : null);

/** Unlock audio on the first gesture: iOS only lets a tap start a context. */
export function installAudioUnlock() {
  const unlock = () => {
    const c = audio();
    if (!c) return;
    const b = c.createBuffer(1, 1, 22050);
    const src = c.createBufferSource(); src.buffer = b; src.connect(master); src.start(0);
    if (c.state === 'running') ['pointerdown', 'touchend', 'keydown'].forEach((ev) => window.removeEventListener(ev, unlock, true));
  };
  ['pointerdown', 'touchend', 'keydown'].forEach((ev) => window.addEventListener(ev, unlock, true));
  // Coming back from the background, iOS leaves the context 'interrupted'.
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && ctx) ctx.resume().catch(() => {}); });
}
function noiseBuffer(c, seconds) {
  const b = c.createBuffer(1, Math.floor(c.sampleRate * seconds), c.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}
function noise(dur, { type = 'bandpass', freq = 1000, q = 1, gain = 0.3, attack = 0.005 } = {}) {
  const c = audio(); if (!c || muted) return null;
  const src = c.createBufferSource(); src.buffer = noiseBuffer(c, dur);
  const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = c.createGain(); const t = c.currentTime;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f).connect(g).connect(master); src.start(); return { src, f, g };
}
function tone(freq, dur, { type = 'square', gain = 0.12, slide = 0, delay = 0, attack = 0 } = {}) {
  const c = audio(); if (!c || muted) return;
  const o = c.createOscillator(); o.type = type; const g = c.createGain(); const t = c.currentTime + delay;
  o.frequency.setValueAtTime(freq, t); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  if (attack) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); } else g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.02);
}

let sizzleNode = null;
/** Continuous sizzle while food cooks; intensity 0..1 (burnt = harsher). */
export function sizzle(on, intensity = 0.5) {
  const c = audio(); if (!c) return;
  if (!on || muted) { if (sizzleNode) { sizzleNode.g.gain.setTargetAtTime(0, c.currentTime, 0.1); const n = sizzleNode; setTimeout(() => n.src.stop(), 400); sizzleNode = null; } return; }
  if (!sizzleNode) {
    const src = c.createBufferSource(); src.buffer = noiseBuffer(c, 2); src.loop = true;
    const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 3000;
    const g = c.createGain(); g.gain.value = 0;
    src.connect(f).connect(g).connect(master); src.start();
    sizzleNode = { src, f, g };
  }
  sizzleNode.g.gain.setTargetAtTime(0.05 + intensity * 0.12 * (0.7 + Math.random() * 0.6), c.currentTime, 0.05);
  sizzleNode.f.frequency.setTargetAtTime(2500 + intensity * 3500, c.currentTime, 0.1);
}
export const boom = () => { noise(1.2, { type: 'lowpass', freq: 380, gain: 0.9, attack: 0.002 }); tone(70, 0.6, { type: 'sine', gain: 0.5, slide: -40 }); };
export const splash = () => noise(0.7, { type: 'bandpass', freq: 900, q: 0.6, gain: 0.35, attack: 0.02 });
export const thunk = () => { tone(140, 0.12, { type: 'triangle', gain: 0.25, slide: -60 }); noise(0.1, { freq: 400, gain: 0.2 }); };
export const bark = () => { tone(520, 0.09, { type: 'sawtooth', gain: 0.15, slide: -260 }); setTimeout(() => tone(480, 0.11, { type: 'sawtooth', gain: 0.15, slide: -240 }), 170); };
export const squawk = () => { tone(1500, 0.18, { type: 'sawtooth', gain: 0.1, slide: 900 }); setTimeout(() => tone(1300, 0.2, { type: 'square', gain: 0.08, slide: -600 }), 200); };
export const chime = () => { tone(880, 0.4, { type: 'sine', gain: 0.12 }); setTimeout(() => tone(1320, 0.5, { type: 'sine', gain: 0.1 }), 120); };
export const flareSfx = () => { noise(1.4, { type: 'highpass', freq: 2000, gain: 0.15, attack: 0.05 }); tone(300, 1.2, { type: 'sine', gain: 0.06, slide: 900 }); };

// ───────── Phase 4: battle & shore sounds ─────────
/** Megalodon roar: a low growl under a rush of water. */
export const roar = () => {
  noise(1.6, { type: 'lowpass', freq: 260, q: 4, gain: 0.7, attack: 0.15 });
  tone(62, 1.4, { type: 'sawtooth', gain: 0.22, slide: -24, attack: 0.2 });
  tone(93, 1.1, { type: 'sawtooth', gain: 0.12, slide: -40, attack: 0.15 });
};
/** Jaws closing on timber. */
export const crunch = () => { noise(0.35, { type: 'lowpass', freq: 700, gain: 0.8 }); tone(55, 0.4, { type: 'square', gain: 0.25, slide: -20 }); };
/** Short brass-and-timpani orchestral sting for the legendary albino. */
export const sting = () => {
  const chord = [220, 277.18, 329.63, 440, 554.37];
  chord.forEach((f, i) => { tone(f, 2.4, { type: 'sawtooth', gain: 0.07, attack: 0.04, delay: 0.02 * i }); tone(f / 2, 2.4, { type: 'triangle', gain: 0.08, attack: 0.04 }); });
  [0, 0.18, 0.36].forEach((d) => setTimeout(() => tone(73, 0.5, { type: 'sine', gain: 0.45, slide: -20 }), d * 1000));
  setTimeout(() => [293.66, 369.99, 440, 587.33].forEach((f) => tone(f, 2.2, { type: 'sawtooth', gain: 0.07, attack: 0.05 })), 700);
};
/** Ghost ship wail as it bursts into wisps. */
export const wail = () => { tone(660, 1.4, { type: 'sine', gain: 0.12, slide: -380, attack: 0.1 }); tone(990, 1.2, { type: 'triangle', gain: 0.06, slide: -600, attack: 0.1 }); noise(1.2, { type: 'highpass', freq: 3000, gain: 0.06, attack: 0.3 }); };
/** Incoming ball whistling overhead. */
export const whistle = () => tone(1800, 0.9, { type: 'sine', gain: 0.05, slide: -1300 });
/** Meteor slam / colossus impact. */
export const slam = () => { boom(); noise(1.8, { type: 'lowpass', freq: 160, gain: 0.8, attack: 0.01 }); };
/** Blade on blade. */
export const clang = () => { tone(1250, 0.25, { type: 'square', gain: 0.08, slide: 300 }); tone(1870, 0.18, { type: 'triangle', gain: 0.06 }); noise(0.1, { type: 'highpass', freq: 4000, gain: 0.2 }); };
/** Pistol / rifle / blunderbuss report. */
export const gunshot = (weight = 1) => { noise(0.25 + weight * 0.25, { type: 'lowpass', freq: 1800 - weight * 500, gain: 0.5 + weight * 0.2, attack: 0.001 }); tone(180 / weight, 0.15, { type: 'square', gain: 0.1, slide: -80 }); };
/** Shovel into sand. */
export const dig = () => noise(0.22, { type: 'bandpass', freq: 600, q: 0.8, gain: 0.35, attack: 0.01 });
/** Bubbling breath (shrine dive). */
export const bubble = () => tone(400 + Math.random() * 300, 0.12, { type: 'sine', gain: 0.07, slide: 500 });
/** Bone rattle of a skeleton rising. */
export const rattle = () => { for (let i = 0; i < 5; i++) tone(300 + Math.random() * 500, 0.05, { type: 'square', gain: 0.05, delay: i * 0.06 }); };
/** Coins / success jingle. */
export const coins = () => [1046, 1318, 1568, 2093].forEach((f, i) => tone(f, 0.25, { type: 'square', gain: 0.05, delay: i * 0.07 }));

/** Crisp brass ship's bell: a struck fundamental with inharmonic partials ringing out. */
export const bell = () => {
  tone(1046, 1.6, { type: 'sine', gain: 0.16 });
  tone(2093 * 1.012, 1.1, { type: 'sine', gain: 0.07 });
  tone(2793, 0.8, { type: 'sine', gain: 0.05 });
  tone(3520 * 0.994, 0.45, { type: 'triangle', gain: 0.035 });
  tone(523, 2.2, { type: 'sine', gain: 0.06, attack: 0.02 });
  tone(4200, 0.05, { type: 'square', gain: 0.03 });
};
