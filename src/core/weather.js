// Deterministic weather: every value is a pure function of a UTC timestamp (ms)
// and a world position (x, z). Every crew member's device computes identical
// wind, storms, eruptions and world events without any server.

import world from '../data/worldMap.json';

const TAU = Math.PI * 2;
const MIN = 60_000;
const HOUR = 60 * MIN;

// ---------- hashing ----------
export function hash32(...parts) {
  let h = 2166136261;
  const s = parts.join('|');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  h ^= h >>> 15;
  return h >>> 0;
}
export const rand01 = (...parts) => hash32(...parts) / 4294967296;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrapAngle = (a) => ((a % TAU) + TAU) % TAU;

// ---------- storm ----------
const STORM = { periodX: 2.3 * HOUR, periodZ: 3.1 * HOUR, phase: 1.7, margin: 3500, baseRadius: 1900 };

/** The single roaming storm cell. */
export function stormAt(t) {
  const W = world.width;
  const half = W / 2;
  const amp = half - STORM.margin;
  const x = half + amp * Math.sin((TAU * t) / STORM.periodX);
  const z = half + amp * Math.sin((TAU * t) / STORM.periodZ + STORM.phase);
  const radius = STORM.baseRadius + 600 * Math.sin((TAU * t) / (47 * MIN));
  // heading the storm is drifting toward (derivative of the path)
  const dx = Math.cos((TAU * t) / STORM.periodX) / STORM.periodX;
  const dz = Math.cos((TAU * t) / STORM.periodZ + STORM.phase) / STORM.periodZ;
  const heading = wrapAngle(Math.atan2(dx, -dz));
  return { x, z, radius, heading };
}

export function inStorm(t, x, z) {
  const s = stormAt(t);
  return Math.hypot(x - s.x, z - s.z) < s.radius;
}

// ---------- wind ----------
const WIND_ROTATION = 3 * HOUR;

/**
 * Wind at time t and position (x,z).
 * dir: radians, the heading the wind blows TOWARD (0 = north, clockwise).
 * strength: 0.3..1
 */
export function windAt(t, x = world.width / 2, z = world.height / 2) {
  let dir =
    (TAU * t) / WIND_ROTATION +
    0.6 * Math.sin((TAU * t) / (47 * MIN)) +
    0.35 * Math.sin(x / 5200 + t / (1.1 * HOUR)) +
    0.25 * Math.cos(z / 6100 - t / (1.7 * HOUR));
  let strength = 0.68 + 0.2 * Math.sin((TAU * t) / (31 * MIN) + x / 9000) + 0.1 * Math.cos(z / 7000 + t / (0.9 * HOUR));

  // Near the storm, wind curls around its eye and gusts harder.
  const s = stormAt(t);
  const d = Math.hypot(x - s.x, z - s.z);
  const influence = clamp(1 - (d - s.radius) / (s.radius * 1.5), 0, 1);
  if (influence > 0) {
    const toEye = Math.atan2(s.x - x, -(s.z - z));
    const swirl = toEye + Math.PI / 2; // clockwise around the eye
    // blend angles via vectors
    const vx = (1 - influence) * Math.sin(dir) + influence * Math.sin(swirl);
    const vz = (1 - influence) * Math.cos(dir) + influence * Math.cos(swirl);
    dir = Math.atan2(vx, vz);
    strength += influence * 0.35;
  }
  return { dir: wrapAngle(dir), strength: clamp(strength, 0.3, 1), stormInfluence: influence };
}

const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
export const compassName = (rad) => COMPASS[Math.round((wrapAngle(rad) / TAU) * 16) % 16];

// ---------- volcanoes (Cinder Reach) ----------
export const volcanoes = world.locations.filter((l) => l.volcano);

export function eruptionState(loc, t) {
  const periodMs = loc.volcano.eruption_period_min * MIN;
  const durMs = loc.volcano.eruption_duration_min * MIN;
  const offset = hash32('eruption', loc.id) % periodMs;
  const phase = (((t + offset) % periodMs) + periodMs) % periodMs;
  const erupting = phase < durMs;
  const cycleStart = t - phase;
  return {
    erupting,
    intensity: erupting ? Math.sin((Math.PI * phase) / durMs) : 0,
    ends_at: erupting ? cycleStart + durMs : null,
    next_eruption_at: erupting ? cycleStart + periodMs : cycleStart + periodMs,
  };
}

/** Volcano currently erupting within its danger radius of (x,z), or null. */
export function eruptionNear(t, x, z) {
  for (const v of volcanoes) {
    if (Math.hypot(x - v.x, z - v.z) > v.volcano.danger_radius) continue;
    if (eruptionState(v, t).erupting) return v;
  }
  return null;
}

// ---------- world events ----------
const EVENT_SLOT = 45 * MIN;
const EVENT_DURATION = 35 * MIN;
const EVENT_TYPES = [
  { id: 'skull_banner_siege', name: 'Skull Banner Siege', blurb: 'A skeleton warlord has raised a banner over a fort. Vault keys and Warlord Skulls await.', targetTypes: ['fort'], icon: 'skull' },
  { id: 'spectral_armada', name: 'Spectral Armada', blurb: 'Phantom galleons circle a sea fortress. Bring cannonballs and kegs.', targetTypes: ['phantom_fort'], icon: 'ghost' },
  { id: 'drifting_treasure_fleet', name: 'Drifting Treasure Fleet', blurb: 'Abandoned merchant hulls drift with chests still aboard.', targetTypes: ['small_island', 'large_island'], icon: 'chest' },
  { id: 'leviathan_sighting', name: 'Leviathan Sighting', blurb: 'Something vast stirs beneath the waves near a shrine.', targetTypes: ['sunken_shrine'], icon: 'beast' },
];

export function worldEventForSlot(slot) {
  const type = EVENT_TYPES[hash32('event-type', slot) % EVENT_TYPES.length];
  const candidates = world.locations.filter((l) => type.targetTypes.includes(l.type));
  const loc = candidates[hash32('event-loc', slot) % candidates.length];
  const starts_at = slot * EVENT_SLOT;
  return { id: `${type.id}_${slot}`, type: type.id, name: type.name, blurb: type.blurb, icon: type.icon, location_id: loc.id, x: loc.x, z: loc.z, starts_at, ends_at: starts_at + EVENT_DURATION };
}

/** Active events at t, plus the next `upcoming` scheduled ones. */
export function worldEvents(t, upcoming = 3) {
  const slot = Math.floor(t / EVENT_SLOT);
  const current = worldEventForSlot(slot);
  const active = t < current.ends_at ? [current] : [];
  const next = [];
  for (let i = 1; i <= upcoming; i++) next.push(worldEventForSlot(slot + i));
  return { active, upcoming: next };
}

/** Everything the HUD/chart needs for one moment, at one place. */
export function weatherSnapshot(t, x, z) {
  const wind = windAt(t, x, z);
  return {
    wind,
    windCompass: compassName(wind.dir),
    storm: stormAt(t),
    inStorm: inStorm(t, x, z),
    eruption: eruptionNear(t, x, z),
  };
}
