// Sea lanes: where a ship may not sail. Obstacles are each island's detailed coastline (pushed out by a
// hull's clearance), its detached islets, and every boulder or sea-stack feature as a circle.
// Used by the voyage engine to cut a plotted leg short at the first rock or shore it would cross.
import worldMap from '../data/worldMap.json';
import { allCoastlines, offsetPolygon, pointInPolygon } from './islandShape.js';

const HULL_CLEARANCE = 14;   // world units kept between a hull and a shoreline
const ROCK_CLEARANCE = 10;   // extra beyond a boulder's own radius
const cache = new Map();

function obstaclesFor(loc) {
  let o = cache.get(loc.id);
  if (o) return o;
  const polys = allCoastlines(loc).map((c) => {
    const ring = offsetPolygon(c, HULL_CLEARANCE);
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [x, z] of ring) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); }
    return { ring, minX, maxX, minZ, maxZ };
  });
  const circles = (loc.blueprint.features || [])
    .filter((f) => (f.type === 'boulder' && f.radius) || f.type === 'stilt_platform')
    .map((f) => ({ x: f.dx, z: f.dz, r: (f.type === 'stilt_platform' ? Math.max(f.w || 46, f.d || 34) * 0.62 : f.radius) + ROCK_CLEARANCE }));
  o = { polys, circles, reach: (loc.blueprint.radius || 300) * 1.8 + 200 };
  cache.set(loc.id, o);
  return o;
}

/** Fraction t in [0,1] where segment a->b first meets the circle (cx,cz,r), or null. Ignored if a starts inside. */
function circleHit(ax, az, bx, bz, cx, cz, r) {
  const dx = bx - ax, dz = bz - az, fx = ax - cx, fz = az - cz;
  const A = dx * dx + dz * dz, B = 2 * (fx * dx + fz * dz), C = fx * fx + fz * fz - r * r;
  if (C <= 0 || A < 1e-6) return null;
  const disc = B * B - 4 * A * C;
  if (disc < 0) return null;
  const t = (-B - Math.sqrt(disc)) / (2 * A);
  return t >= 0 && t <= 1 ? t : null;
}

/** First crossing of segment a->b with a polygon edge (local coords), or null. Ignored if a starts inside. */
function polyHit(ax, az, bx, bz, p) {
  if (Math.max(ax, bx) < p.minX || Math.min(ax, bx) > p.maxX || Math.max(az, bz) < p.minZ || Math.min(az, bz) > p.maxZ) return null;
  if (pointInPolygon(ax, az, p.ring)) return null;
  const ring = p.ring, n = ring.length;
  let best = null;
  const dx = bx - ax, dz = bz - az;
  for (let i = 0; i < n; i++) {
    const [px, pz] = ring[i], [qx, qz] = ring[(i + 1) % n];
    const ex = qx - px, ez = qz - pz;
    const den = dx * ez - dz * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((px - ax) * ez - (pz - az) * ex) / den;
    const u = ((px - ax) * dz - (pz - az) * dx) / den;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1 && (best === null || t < best)) best = t;
  }
  return best;
}

/**
 * Where does the leg a->b first touch land or rock? Returns { t, x, z, id, name } or null.
 * `arriveAt` is the destination location id: when that island's centre is itself on dry land
 * (solid islands dock "at" the island) the island is not an obstacle at all.
 */
export function firstObstacle(a, b, arriveAt = null) {
  let best = null;
  const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, half = Math.hypot(b.x - a.x, b.z - a.z) / 2;
  for (const loc of worldMap.locations) {
    if (Math.hypot(loc.x - mx, loc.z - mz) > half + (loc.blueprint.radius || 300) * 1.8 + 200) continue;
    const o = obstaclesFor(loc);
    const lax = a.x - loc.x, laz = a.z - loc.z, lbx = b.x - loc.x, lbz = b.z - loc.z;
    const consider = (t) => { if (t !== null && (!best || t < best.t)) best = { t, id: loc.id, name: loc.name }; };
    const skipShore = arriveAt === loc.id && o.polys.some((p) => pointInPolygon(lbx, lbz, p.ring));
    if (skipShore) continue; // docking on a solid island: the whole island is the destination
    for (const p of o.polys) consider(polyHit(lax, laz, lbx, lbz, p));
    for (const c of o.circles) consider(circleHit(lax, laz, lbx, lbz, c.x, c.z, c.r));
  }
  if (!best) return null;
  // pull back a little so the hull stops in clear water
  const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  const t = Math.max(0, best.t - 6 / len);
  return { ...best, t, x: Math.round(a.x + (b.x - a.x) * t), z: Math.round(a.z + (b.z - a.z) * t) };
}

/**
 * Cut a plotted route short where it would meet land. Returns { waypoints, blocked } where blocked is
 * null or { id, name, x, z }; the returned list ends at the last safe point.
 */
export function clipRoute(start, waypoints) {
  const out = [];
  let prev = start;
  for (let i = 0; i < waypoints.length; i++) {
    const w = waypoints[i];
    const hit = firstObstacle(prev, w, i === waypoints.length - 1 ? w.location_id || null : null);
    if (hit) {
      if (Math.hypot(hit.x - prev.x, hit.z - prev.z) > 8) out.push({ x: hit.x, z: hit.z });
      return { waypoints: out, blocked: { id: hit.id, name: hit.name, x: hit.x, z: hit.z } };
    }
    out.push(w);
    prev = w;
  }
  return { waypoints: out, blocked: null };
}
