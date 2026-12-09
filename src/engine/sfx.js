// Tiny procedural WebAudio sound effects (no audio files): sizzle, cannon boom, splash, bark,
// squawk, bell. Created lazily on the first user gesture (iOS requires it).
let ctx = null;
let muted = false;
export const setMuted = (m) => (muted = m);
export function audio() {
  if (!ctx) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null; ctx = new AC(); }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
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
  src.connect(f).connect(g).connect(c.destination); src.start(); return { src, f, g };
}
function tone(freq, dur, { type = 'square', gain = 0.12, slide = 0 } = {}) {
  const c = audio(); if (!c || muted) return;
  const o = c.createOscillator(); o.type = type; const g = c.createGain(); const t = c.currentTime;
  o.frequency.setValueAtTime(freq, t); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur);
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
    src.connect(f).connect(g).connect(c.destination); src.start();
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
