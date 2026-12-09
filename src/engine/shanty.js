// Retro chiptune sea shanties: a square-wave lead over a triangle bass, scheduled ahead on the
// WebAudio clock. Tunes live in encounters.json (music.shanties). Every phone starts a shanty from
// the same UTC epoch, so crewmates who pick the same tune at the K-11 tavern (or hear a guildmate's
// choice through presence) play in time with each other without any audio streaming.

import enc from '../data/encounters.json';
import { audio, out } from './sfx.js';

export const SHANTIES = enc.music.shanties;
export const TAVERN_NAME = enc.music.tavern_name;
const A3 = 220;
const LOOKAHEAD = 0.25;
const listeners = new Set();
let playing = null; // { id, timer, nextStep, nextTime, gain }

export const nowPlaying = () => playing?.id || null;
export function onShanty(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const emit = () => listeners.forEach((fn) => fn(nowPlaying()));

const freq = (semi) => A3 * Math.pow(2, semi / 12);
const stepSeconds = (tune) => 60 / tune.bpm / 2; // eighth notes

/** Which step of `tune` the shared epoch clock is on right now (crew sync). */
export function epochStep(tune, t = Date.now()) {
  const s = stepSeconds(tune);
  const steps = Math.max(tune.lead.length, tune.bass.length);
  const pos = t / 1000 / s;
  return { step: Math.floor(pos) % steps, frac: pos - Math.floor(pos), steps };
}

function note(c, dest, f, t, dur, type, gain) {
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
  g.gain.setValueAtTime(gain, t + dur * 0.7);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur * 0.95);
  o.connect(g).connect(dest);
  o.start(t);
  o.stop(t + dur);
}

/** Start a shanty (stops any other). Returns false if audio isn't available yet. */
export function playShanty(id, { volume = 0.5 } = {}) {
  const tune = SHANTIES.find((s) => s.id === id);
  const c = audio();
  if (!tune || !c) return false;
  stopShanty(true);
  const gain = c.createGain();
  gain.gain.value = volume;
  gain.connect(out());
  const s = stepSeconds(tune);
  const { step, frac, steps } = epochStep(tune);
  const p = { id, tune, gain, nextStep: (step + 1) % steps, nextTime: c.currentTime + (1 - frac) * s, steps, timer: 0 };
  const pump = () => {
    while (p.nextTime < c.currentTime + LOOKAHEAD) {
      const lead = tune.lead[p.nextStep % tune.lead.length];
      const bass = tune.bass[p.nextStep % tune.bass.length];
      if (lead != null) note(c, gain, freq(lead), p.nextTime, s * 0.95, 'square', 0.07);
      if (bass != null) note(c, gain, freq(bass), p.nextTime, s * 0.98, 'triangle', 0.16);
      // a little hat on the off-beat keeps the jig going
      if (p.nextStep % 2 === 1) note(c, gain, 5200, p.nextTime, 0.03, 'square', 0.012);
      p.nextStep = (p.nextStep + 1) % p.steps;
      p.nextTime += s;
    }
  };
  pump();
  p.timer = setInterval(pump, 90);
  playing = p;
  localStorage.setItem('keglords.shanty', id);
  emit();
  return true;
}

export function stopShanty(silent = false) {
  if (!playing) return;
  clearInterval(playing.timer);
  const c = audio();
  const g = playing.gain;
  if (c) { g.gain.setTargetAtTime(0, c.currentTime, 0.05); setTimeout(() => g.disconnect(), 400); }
  playing = null;
  if (!silent) { localStorage.removeItem('keglords.shanty'); emit(); }
}

export const lastShanty = () => localStorage.getItem('keglords.shanty');
