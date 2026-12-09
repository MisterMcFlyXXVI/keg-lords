// Deterministic global weather. Every function takes a UTC timestamp (ms) and world (x,z), so every
// crewmate's phone computes the exact same wind, storm, volcano and event state offline, with no
// server. Phase 3 (Supabase) never needs to sync weather, only the clock.

import worldMap from '../data/worldMap.json';
import {
  TAU, WORLD, CELL, clamp, lerp, smoothstep, wrapAngle, hash01, hashInts,
  valueNoise1, fbm2, vecHeading, dist, worldToGrid,
} from './mathUtil.js';

const HOUR = 3_600_000;
const MIN = 60_000;
const SEED_WIND = 0x57494e44; // "WIND"
const SEED_GUST = 0x47555354;

// ───────────────────────────── Roaming storm cell ─────────────────────────────

/** The single roaming storm: a slow Lissajous track across the whole archipelago. */
export function getStorm(t = Date.now()) {
  const h = t / HOUR;
  const pos = (hh) => ({
    x: WORLD * (0.5 + 0.38 * Math.sin((TAU * hh) / 7.3 + 1.1)),
    z: WORLD * (0.5 + 0.38 * Math.sin((TAU * hh) / 5.1 + 0.3)),
  });
  const p = pos(h);
  const ahead = pos(h + 0.05);
  const radius = 1700 + 800 * (0.5 + 0.5 * Math.sin((TAU * h) / 2.7));
  const intensity = clamp(0.55 + 0.45 * valueNoise1(SEED_GUST + 1, h / 1.3), 0.2, 1);
  return {
    x: p.x,
    z: p.z,
    radius,
    intensity,
    heading: vecHeading(ahead.x - p.x, ahead.z - p.z),
    speed_units_per_min: dist(p.x, p.z, ahead.x, ahead.z) / (0.05 * 60),
    grid: worldToGrid(p.x, p.z),
  };
}

/** 0 outside the storm, rising to `intensity` at its eye. */
export function stormIntensityAt(x, z, t = Date.now(), storm = getStorm(t)) {
  const d = dist(x, z, storm.x, storm.z);
  if (d >= storm.radius) return 0;
  return storm.intensity * smoothstep(1 - d / storm.radius);
}

// ───────────────────────────── Wind ─────────────────────────────

/**
 * Wind at (x,z). `heading` is the direction the wind blows TOWARD (0 = north, clockwise).
 * strength is 0..1; knots is a display value.
 */
export function getWind(x, z, t = Date.now(), storm = getStorm(t)) {
  const h = t / HOUR;
  // Prevailing wind: rotates once a day, meanders on a 3-hour scale.
  let heading = (TAU * h) / 24 + valueNoise1(SEED_WIND, h / 3) * 1.4 + Math.sin((TAU * h) / 11) * 0.5;
  // Regional variation drifts slowly across the map.
  heading += fbm2(SEED_WIND + 9, x / 7000 + h * 0.04, z / 7000 - h * 0.03, 3) * 0.7;
  let strength = 0.55 + 0.3 * valueNoise1(SEED_GUST, h / 1.5) + 0.15 * fbm2(SEED_GUST + 3, x / 5000, z / 5000 + h * 0.1, 2);

  // Near the storm, winds swirl counter-clockwise around the eye and strengthen.
  const s = stormIntensityAt(x, z, t, storm);
  const d = dist(x, z, storm.x, storm.z);
  if (d < storm.radius * 1.6) {
    const influence = smoothstep(clamp(1 - d / (storm.radius * 1.6), 0, 1));
    const toward = vecHeading(storm.x - x, storm.z - z);
    const swirl = toward - Math.PI / 2 + 0.35; // tangent, spiralling slightly inward
    heading = heading + wrapAngle(swirl - heading) * influence;
    strength += influence * 0.5 * storm.intensity;
  }
  strength = clamp(strength, 0.2, 1);
  heading = ((heading % TAU) + TAU) % TAU;
  return { heading, strength, knots: Math.round(6 + strength * 28), storm: s };
}

/** Relative wind angle for a ship heading: 0 = dead downwind, PI = dead upwind. */
export function relativeWindAngle(shipHeading, windHeading) {
  return Math.abs(wrapAngle(shipHeading - windHeading));
}

export function pointOfSail(rel) {
  if (rel < Math.PI * 0.25) return 'tailwind';
  if (rel < Math.PI * 0.75) return 'crosswind';
  return 'headwind';
}

// ───────────────────────────── Volcanic eruption cycles ─────────────────────────────

const VOLCANOES = worldMap.locations.filter((l) => l.volcanic);

/**
 * Each volcano runs its own cycle (40–90 min) with a per-island phase offset:
 * dormant (70%) -> rumbling (12%) -> erupting (18%).
 */
export function getVolcanoState(loc, t = Date.now()) {
  const seed = hashInts(...[...loc.id].map((c) => c.charCodeAt(0)));
  const period = (40 + hash01(seed, 1) * 50) * MIN;
  const offset = hash01(seed, 2) * period;
  const phase = ((t + offset) % period) / period;
  const cycleStart = t - phase * period;
  let state = 'dormant';
  if (phase >= 0.82) state = 'erupting';
  else if (phase >= 0.7) state = 'rumbling';
  const eruptAt = cycleStart + period * 0.82 + (phase >= 0.82 ? period : 0);
  return {
    id: loc.id,
    name: loc.name,
    state,
    phase,
    next_eruption_at: state === 'erupting' ? null : eruptAt,
    eruption_ends_at: state === 'erupting' ? cycleStart + period : null,
    danger_radius: (loc.blueprint.radius || 300) * 2.4,
  };
}

export function getAllVolcanoes(t = Date.now()) {
  return VOLCANOES.map((v) => ({ ...getVolcanoState(v, t), x: v.x, z: v.z }));
}

/** Damage factor 0..1 from active eruptions near (x,z). */
export function eruptionHazardAt(x, z, t = Date.now()) {
  let hz = 0;
  for (const v of VOLCANOES) {
    const st = getVolcanoState(v, t);
    if (st.state !== 'erupting') continue;
    const d = dist(x, z, v.x, v.z);
    if (d < st.danger_radius) hz = Math.max(hz, 1 - d / st.danger_radius);
  }
  return hz;
}

// ───────────────────────────── World Events ─────────────────────────────

const EVENT_SLOT = 40 * MIN;
// Event names/targets are data (worldMap.json -> world_events); only the schedule math lives here.
const EVENT_TYPES = worldMap.world_events;
const EVENT_TARGETS = Object.fromEntries(
  EVENT_TYPES.map((e) => [e.id, worldMap.locations.filter((l) => e.target_types.includes(l.type) && (!e.target_regions || e.target_regions.includes(l.region)))]),
);

function eventForSlot(slot) {
  const type = EVENT_TYPES[hashInts(slot, 0xe7) % EVENT_TYPES.length];
  const pool = EVENT_TARGETS[type.id];
  const loc = pool[hashInts(slot, 0xa11) % pool.length];
  const start = slot * EVENT_SLOT + 5 * MIN;
  let x = loc.x, z = loc.z;
  if (type.offset) {
    const a = hash01(slot, 3) * TAU;
    x = clamp(x + Math.sin(a) * CELL * 1.5, 0, WORLD);
    z = clamp(z - Math.cos(a) * CELL * 1.5, 0, WORLD);
  }
  return {
    key: `${type.id}:${slot}`,
    type: type.id,
    name: type.name,
    icon: type.icon,
    beacon: type.beacon,
    sky_lord: type.sky_lord || null,
    reward_hint: type.reward_hint,
    location_id: loc.id,
    location_name: loc.name,
    x, z,
    grid: worldToGrid(x, z),
    starts_at: start,
    ends_at: start + 30 * MIN,
  };
}

/** Active world events plus the next `upcoming` scheduled ones. */
export function getWorldEvents(t = Date.now(), upcoming = 3) {
  const slot = Math.floor(t / EVENT_SLOT);
  const active = [];
  const next = [];
  for (let s = slot - 1; s <= slot + upcoming + 1; s++) {
    const ev = eventForSlot(s);
    if (t >= ev.starts_at && t < ev.ends_at) active.push(ev);
    else if (ev.starts_at > t && next.length < upcoming) next.push(ev);
  }
  return { active, upcoming: next };
}

// ───────────────────────────── Snapshot ─────────────────────────────

export function getWeatherSnapshot(x, z, t = Date.now()) {
  const storm = getStorm(t);
  return {
    t,
    wind: getWind(x, z, t, storm),
    storm,
    stormHere: stormIntensityAt(x, z, t, storm),
    eruptionHazard: eruptionHazardAt(x, z, t),
    events: getWorldEvents(t),
  };
}

export { lerp };
