// Multi-waypoint route planner with real-time progress.
//
// At departure (or when the pace changes) the route is integrated forward in time through the
// deterministic wind field, producing a list of timestamped checkpoints. After that, the ship's
// position at any moment is just an interpolation on Date.now(): close the app, reopen it an hour
// later, and the ship is exactly where it should be.

import shipsData from '../data/ships.json';
import worldMap from '../data/worldMap.json';
import { getWind, getStorm, stormIntensityAt, relativeWindAngle, pointOfSail } from './weather.js';
import { CELL, lerp, clamp, vecHeading, dist, wrapAngle } from './mathUtil.js';

export const SHIPS = shipsData.ships;
export const SAIL_PACES = shipsData.sail_paces;
export const PACE_ORDER = ['full_billow', 'half_sail', 'reefed'];

const STEP = 200; // integration step in world units (1/5 of a grid square)
const MAX_CHECKPOINTS = 2000;

const LOC_BY_ID = new Map(worldMap.locations.map((l) => [l.id, l]));
export const getLocation = (id) => LOC_BY_ID.get(id) || null;

/** Base hull speed in world units per millisecond for a pace (multiplier 1.0). */
export function baseSpeed(pace) {
  const p = SAIL_PACES[pace] || SAIL_PACES.half_sail;
  return CELL / (p.minutes_per_square * 60_000);
}

/**
 * Hull-specific point-of-sail multiplier. rel: 0 = tailwind, PI/2 = crosswind, PI = headwind.
 * Smoothly interpolated so a broad reach sits between crosswind and tailwind.
 */
export function windMultiplier(shipType, rel) {
  const w = (SHIPS[shipType] || SHIPS.sloop).wind;
  const half = Math.PI / 2;
  if (rel <= half) return lerp(w.tailwind, w.crosswind, rel / half);
  return lerp(w.crosswind, w.headwind, (rel - half) / half);
}

/**
 * Instantaneous speed for a hull at a place, heading and time.
 * modifiers.speedMultiplier comes from cursed chests and hideout upgrades (voyageEngine).
 */
export function speedAt({ shipType, pace, x, z, heading, t, modifiers = {} }) {
  const storm = getStorm(t);
  const wind = getWind(x, z, t, storm);
  const rel = relativeWindAngle(heading, wind.heading);
  const hullMult = windMultiplier(shipType, rel);
  // Light air dampens the hull's advantages and penalties alike.
  const windEffect = lerp(1, hullMult, clamp(0.35 + wind.strength * 0.8, 0, 1.15));
  const stormHere = stormIntensityAt(x, z, t, storm);
  const stormPenalty = 1 - (SAIL_PACES[pace]?.storm_speed_penalty || 0) * stormHere;
  const mult = windEffect * stormPenalty * (modifiers.speedMultiplier ?? 1);
  return {
    unitsPerMs: baseSpeed(pace) * mult,
    multiplier: mult,
    rel,
    pointOfSail: pointOfSail(rel),
    wind,
    stormHere,
  };
}

/** Total straight-line length of a polyline [{x,z},...]. */
export function routeLength(points) {
  let d = 0;
  for (let i = 1; i < points.length; i++) d += dist(points[i - 1].x, points[i - 1].z, points[i].x, points[i].z);
  return d;
}

/**
 * Integrate a route through the wind field.
 * @param start {x,z}
 * @param waypoints [{x,z,location_id?}]  (at least one)
 * @returns plan { departed_at, eta, distance, checkpoints: [{t,x,z,h,leg,d}] }
 */
export function planRoute({ start, waypoints, shipType, pace, departAt = Date.now(), modifiers = {} }) {
  const pts = [start, ...waypoints];
  const checkpoints = [{ t: departAt, x: start.x, z: start.z, h: 0, leg: 0, d: 0 }];
  let t = departAt;
  let travelled = 0;
  for (let leg = 1; leg < pts.length; leg++) {
    const a = pts[leg - 1], b = pts[leg];
    const len = dist(a.x, a.z, b.x, b.z);
    if (len < 1) continue;
    const heading = vecHeading(b.x - a.x, b.z - a.z);
    if (checkpoints.length === 1) checkpoints[0].h = heading;
    const steps = Math.max(1, Math.ceil(len / STEP));
    // Thin the checkpoint list for very long routes.
    const stride = Math.max(1, Math.ceil((steps * pts.length) / MAX_CHECKPOINTS));
    for (let s = 1; s <= steps; s++) {
      const f0 = (s - 1) / steps, f1 = s / steps;
      const mx = lerp(a.x, b.x, (f0 + f1) / 2), mz = lerp(a.z, b.z, (f0 + f1) / 2);
      const seg = len / steps;
      const sp = speedAt({ shipType, pace, x: mx, z: mz, heading, t, modifiers });
      t += seg / Math.max(sp.unitsPerMs, 1e-6);
      travelled += seg;
      if (s % stride === 0 || s === steps) {
        checkpoints.push({
          t: Math.round(t),
          x: Math.round(lerp(a.x, b.x, f1)),
          z: Math.round(lerp(a.z, b.z, f1)),
          h: +heading.toFixed(4),
          leg,
          d: Math.round(travelled),
        });
      }
    }
  }
  return {
    departed_at: departAt,
    eta: checkpoints[checkpoints.length - 1].t,
    distance: Math.round(travelled),
    pace,
    ship_type: shipType,
    checkpoints,
  };
}

/** Quick ETA preview for the plotting UI (no persistence). */
export function previewRoute(opts) {
  const plan = planRoute(opts);
  return { eta: plan.eta, duration_ms: plan.eta - plan.departed_at, distance: plan.distance, squares: plan.distance / CELL };
}

/**
 * Position on a plan at time t (Date.now() interpolation).
 * @returns {x,z,heading,leg,travelled,progress,arrived}
 */
export function positionOnPlan(plan, t = Date.now()) {
  const cps = plan.checkpoints;
  if (t <= cps[0].t) return { x: cps[0].x, z: cps[0].z, heading: cps[0].h, leg: 1, travelled: 0, progress: 0, arrived: false };
  const last = cps[cps.length - 1];
  if (t >= last.t) return { x: last.x, z: last.z, heading: last.h, leg: last.leg, travelled: last.d, progress: 1, arrived: true };
  // binary search
  let lo = 0, hi = cps.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cps[mid].t <= t) lo = mid; else hi = mid;
  }
  const a = cps[lo], b = cps[hi];
  const f = (t - a.t) / Math.max(1, b.t - a.t);
  const travelled = lerp(a.d, b.d, f);
  return {
    x: lerp(a.x, b.x, f),
    z: lerp(a.z, b.z, f),
    heading: b.h,
    leg: b.leg,
    travelled,
    progress: plan.distance ? travelled / plan.distance : 1,
    arrived: false,
  };
}

/** Waypoints still ahead of the ship at a given leg index (leg is 1-based into [start, ...wps]). */
export function remainingWaypoints(waypoints, leg) {
  return waypoints.slice(Math.max(0, leg - 1));
}

/** Snap a tapped world point to a nearby location's dock (if within its radius + margin). */
export function snapToLocation(x, z, maxExtra = 260) {
  let best = null, bestD = Infinity;
  for (const l of worldMap.locations) {
    const d = dist(x, z, l.x, l.z);
    if (d < (l.blueprint.radius || 200) + maxExtra && d < bestD) { best = l; bestD = d; }
  }
  return best;
}

/** The world-space dock point of a location (its `dock` feature, else its centre). */
export function dockPoint(loc) {
  const dock = loc.blueprint.features.find((f) => f.type === 'dock');
  if (!dock) return { x: loc.x, z: loc.z };
  // stand off slightly into open water from the jetty
  const h = dock.heading;
  return { x: loc.x + dock.dx + Math.sin(h) * 60, z: loc.z + dock.dz - Math.cos(h) * 60 };
}

export function formatDuration(ms) {
  if (ms <= 0) return 'now';
  const s = Math.round(ms / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m ${String(sec).padStart(2, '0')}s`;
  return `${sec}s`;
}

export const headingToCompass = (h) => {
  const pts = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  const i = Math.round((((h % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 8)) % 16;
  return pts[i];
};

export { wrapAngle };
