// Route planning, hull/wind-angle speed math and real-time interpolation.
// A voyage is precomputed into a timeline of short segments at departure, each
// stamped with absolute UTC start/end times. Progress is then a pure function of
// Date.now(), so closing Safari and reopening later shows the ship exactly where
// it should be.

import world from '../data/worldMap.json';
import shipsData from '../data/ships.json';
import { windAt, inStorm, eruptionNear } from './weather.js';

const TAU = Math.PI * 2;
const MIN = 60_000;
export const SQUARE = world.square_size;
export const SAIL_PACES = shipsData.sail_paces;
export const SHIPS = shipsData.ships;
const CHUNK = 400; // world units per timeline segment
const STORM_SPEED = 0.8;
export const KNOTS_PER_UNIT_MIN = 1 / 40; // display only

export const locationsById = Object.fromEntries(world.locations.map((l) => [l.id, l]));
export const PORT_TYPES = new Set(['outpost', 'seapost', 'guild_hideout']);
const SOLID_TYPES = new Set(['guild_hideout', 'landmark', 'uncharted', 'outpost', 'seapost', 'fort', 'phantom_fort', 'large_island', 'small_island']);

// ---------- grid ----------
export function gridLabel(x, z) {
  const c = Math.max(0, Math.min(25, Math.floor(x / SQUARE)));
  const r = Math.max(0, Math.min(25, Math.floor(z / SQUARE)));
  return `${world.columns[c]}-${r + 1}`;
}
export function gridCenter(label) {
  const [c, r] = label.split('-');
  return { x: world.columns.indexOf(c) * SQUARE + SQUARE / 2, z: (Number(r) - 1) * SQUARE + SQUARE / 2 };
}

// ---------- wind angle ----------
/** Heading (radians, 0 = north) from a to b. */
export const headingBetween = (x0, z0, x1, z1) => (Math.atan2(x1 - x0, -(z1 - z0)) + TAU) % TAU;

/** 0deg = wind directly astern (tailwind), 180deg = wind on the nose (headwind). */
export function relativeWindAngleDeg(headingRad, windDirRad) {
  let d = Math.abs(headingRad - windDirRad) % TAU;
  if (d > Math.PI) d = TAU - d;
  return (d * 180) / Math.PI;
}

export function windCategory(angleDeg) {
  if (angleDeg < 60) return 'Tailwind';
  if (angleDeg <= 120) return 'Crosswind';
  return 'Headwind';
}

/** Hull-specific multiplier: interpolates tailwind -> crosswind -> headwind. */
export function windModifier(shipType, angleDeg) {
  const w = SHIPS[shipType].wind;
  if (angleDeg <= 90) return w.tailwind + (w.crosswind - w.tailwind) * (angleDeg / 90);
  return w.crosswind + (w.headwind - w.crosswind) * ((angleDeg - 90) / 90);
}

/** Speed in world units per minute. */
export function shipSpeed({ shipType, pace, angleDeg, windStrength, upgrades = {}, storm = false }) {
  const base = SQUARE / SAIL_PACES[pace].minutes_per_square;
  const strength = 0.8 + 0.3 * windStrength; // ~1.0 at average wind
  const trim = 1 + 0.03 * (upgrades.sail_trim || 0);
  return base * windModifier(shipType, angleDeg) * strength * trim * (storm ? STORM_SPEED : 1);
}

// ---------- land collision ----------
function segIntersect(ax, az, bx, bz, cx, cz, dx, dz) {
  const d = (bx - ax) * (dz - cz) - (bz - az) * (dx - cx);
  if (d === 0) return false;
  const u = ((cx - ax) * (dz - cz) - (cz - az) * (dx - cx)) / d;
  const v = ((cx - ax) * (bz - az) - (cz - az) * (bx - ax)) / d;
  return u >= 0 && u <= 1 && v >= 0 && v <= 1;
}
export function pointInPolygon(px, pz, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i];
    const [xj, zj] = pts[j];
    if (zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
function distToSegment(px, pz, x0, z0, x1, z1) {
  const vx = x1 - x0, vz = z1 - z0;
  const len2 = vx * vx + vz * vz || 1;
  const t = Math.max(0, Math.min(1, ((px - x0) * vx + (pz - z0) * vz) / len2));
  return Math.hypot(px - (x0 + t * vx), pz - (z0 + t * vz));
}

/** Islands whose coastline a straight leg crosses (excluding the leg's own endpoints). */
export function landCrossings(x0, z0, x1, z1, excludeIds = []) {
  const hits = [];
  for (const loc of world.locations) {
    if (!SOLID_TYPES.has(loc.type) || excludeIds.includes(loc.id)) continue;
    if (distToSegment(loc.x, loc.z, x0, z0, x1, z1) > loc.radius * 1.4) continue;
    const pts = loc.blueprint.coastline;
    const lx0 = x0 - loc.x, lz0 = z0 - loc.z, lx1 = x1 - loc.x, lz1 = z1 - loc.z;
    let hit = pointInPolygon(lx0, lz0, pts) || pointInPolygon(lx1, lz1, pts);
    for (let i = 0, j = pts.length - 1; !hit && i < pts.length; j = i++) {
      if (segIntersect(lx0, lz0, lx1, lz1, pts[j][0], pts[j][1], pts[i][0], pts[i][1])) hit = true;
    }
    if (hit) hits.push(loc.id);
  }
  return hits;
}

// ---------- waypoints ----------
/** Snap a tapped point onto a nearby location (so it can be a contract target or port). */
export function snapWaypoint(x, z, tolerance = 160) {
  let best = null;
  let bestD = Infinity;
  for (const loc of world.locations) {
    const d = Math.hypot(x - loc.x, z - loc.z);
    if (d < loc.radius + tolerance && d < bestD) { best = loc; bestD = d; }
  }
  if (best) return { x: best.x, z: best.z, location_id: best.id };
  return { x: Math.round(x), z: Math.round(z), location_id: null };
}

export function routeDistance(waypoints) {
  let d = 0;
  for (let i = 1; i < waypoints.length; i++) d += Math.hypot(waypoints[i].x - waypoints[i - 1].x, waypoints[i].z - waypoints[i - 1].z);
  return d;
}

// ---------- timeline ----------
/**
 * Precompute a voyage. Wind/storm/eruption are sampled at the (x,z,t) where the
 * ship will actually be, so the result is deterministic for a given departure time.
 */
export function buildTimeline({ waypoints, shipType, pace, departedAt, upgrades = {} }) {
  const segments = [];
  let t = departedAt;
  let total = 0;
  const legWarnings = [];
  for (let leg = 1; leg < waypoints.length; leg++) {
    const a = waypoints[leg - 1];
    const b = waypoints[leg];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 1) continue;
    const heading = headingBetween(a.x, a.z, b.x, b.z);
    const aground = landCrossings(a.x, a.z, b.x, b.z, [a.location_id, b.location_id].filter(Boolean));
    if (aground.length) legWarnings.push({ leg, aground });
    const n = Math.max(1, Math.ceil(len / CHUNK));
    for (let k = 0; k < n; k++) {
      const f0 = k / n, f1 = (k + 1) / n;
      const x0 = a.x + (b.x - a.x) * f0, z0 = a.z + (b.z - a.z) * f0;
      const x1 = a.x + (b.x - a.x) * f1, z1 = a.z + (b.z - a.z) * f1;
      const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
      const wind = windAt(t, mx, mz);
      const storm = inStorm(t, mx, mz);
      const angle = relativeWindAngleDeg(heading, wind.dir);
      const speed = shipSpeed({ shipType, pace, angleDeg: angle, windStrength: wind.strength, upgrades, storm });
      const dist = len / n;
      const dur = (dist / speed) * MIN;
      const erupt = eruptionNear(t, mx, mz);
      segments.push({
        i: segments.length,
        leg,
        t0: Math.round(t),
        t1: Math.round(t + dur),
        x0: Math.round(x0), z0: Math.round(z0), x1: Math.round(x1), z1: Math.round(z1),
        dist: Math.round(dist),
        heading: +heading.toFixed(4),
        speed: Math.round(speed),
        wind_angle: Math.round(angle),
        wind_strength: +wind.strength.toFixed(2),
        storm,
        eruption: erupt ? erupt.id : null,
        aground: k === Math.floor(n / 2) ? aground : [],
        reaches_waypoint: k === n - 1 ? leg : null,
      });
      t += dur;
      total += dist;
    }
  }
  return { segments, eta: Math.round(t), distance: Math.round(total), warnings: legWarnings };
}

/** Shift every segment from index `from` onward by `ms` (pauses, stumbles). */
export function shiftTimeline(segments, from, ms) {
  for (let i = from; i < segments.length; i++) { segments[i].t0 += ms; segments[i].t1 += ms; }
}

/** Where is the ship at time t? */
export function positionAt(voyage, t) {
  const segs = voyage.timeline;
  if (!segs?.length) return null;
  if (voyage.distress_state) t = Math.min(t, voyage.distress_state.started_at);
  const last = segs[segs.length - 1];
  const totalDist = segs.reduce((s, g) => s + g.dist, 0) || 1;
  if (t <= segs[0].t0) return { x: segs[0].x0, z: segs[0].z0, heading: segs[0].heading, segment: segs[0], progress: 0, done: false };
  if (t >= last.t1) return { x: last.x1, z: last.z1, heading: last.heading, segment: last, progress: 1, done: true };
  let covered = 0;
  for (const g of segs) {
    if (t < g.t1) {
      const f = Math.max(0, (t - g.t0) / (g.t1 - g.t0 || 1));
      return { x: g.x0 + (g.x1 - g.x0) * f, z: g.z0 + (g.z1 - g.z0) * f, heading: g.heading, segment: g, progress: (covered + g.dist * f) / totalDist, done: false };
    }
    covered += g.dist;
  }
  return { x: last.x1, z: last.z1, heading: last.heading, segment: last, progress: 1, done: true };
}

/** Quick estimate for the plotting UI before departure. */
export function previewRoute({ waypoints, shipType, pace, upgrades, now = Date.now() }) {
  if (waypoints.length < 2) return null;
  const tl = buildTimeline({ waypoints, shipType, pace, departedAt: now, upgrades });
  const stormSegs = tl.segments.filter((s) => s.storm).length;
  return { ...tl, duration: tl.eta - now, stormSegments: stormSegs, eruptionSegments: tl.segments.filter((s) => s.eruption).length };
}

// ---------- formatting ----------
export function formatDuration(ms) {
  if (ms == null || !isFinite(ms)) return '--';
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m) return `${m}m ${String(sec).padStart(2, '0')}s`;
  return `${sec}s`;
}
export const toKnots = (unitsPerMin) => unitsPerMin * KNOTS_PER_UNIT_MIN;
