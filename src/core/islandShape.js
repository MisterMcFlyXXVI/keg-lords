// Single source of truth for island outlines. The Sea Chart (2D) and the Phase 2 terrain mesh (3D)
// both call detailCoastline(), so the seeded fractal shoreline is identical 1:1 in both views.

import { hashString, periodicFbm1, TAU } from './mathUtil.js';

const cache = new Map();

/** Point-in-polygon (even-odd) on [dx,dz] pairs. */
export function pointInPolygon(px, pz, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if ((zi > pz) !== (zj > pz) && px < ((xj - xi) * (pz - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Signed area > 0 means clockwise in screen space (+z down). */
function signedArea(poly) {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
  return a / 2;
}

/** Vertex normals pointing out of the island. */
export function outwardNormals(poly) {
  const sign = signedArea(poly) > 0 ? 1 : -1;
  const n = poly.length;
  return poly.map((_, i) => {
    const [ax, az] = poly[(i - 1 + n) % n];
    const [bx, bz] = poly[(i + 1) % n];
    let nx = (bz - az) * sign;
    let nz = -(bx - ax) * sign;
    const len = Math.hypot(nx, nz) || 1;
    return [nx / len, nz / len];
  });
}

/** Offset a polygon along its vertex normals (positive = outward). */
export function offsetPolygon(poly, d, normals = outwardNormals(poly)) {
  return poly.map(([x, z], i) => [x + normals[i][0] * d, z + normals[i][1] * d]);
}

/**
 * Subdivide the blueprint coastline and push each vertex along its normal by multi-octave,
 * seeded, periodic fractal noise: coves, headlands and sandbars that are stable per island id.
 * Returns [[dx,dz], ...] relative to the location centre.
 */
export function detailCoastline(location, { segmentLength = 26, islet = -1 } = {}) {
  const key = `${location.id}:${segmentLength}:${islet}`;
  if (cache.has(key)) return cache.get(key);
  const base = islet < 0 ? location.blueprint.coastline : location.blueprint.islets[islet];
  const seed = hashString(location.id) + (islet + 1) * 7919;
  const R = islet < 0 ? location.blueprint.radius || 300 : (location.blueprint.radius || 300) * 0.3;

  // 1) subdivide evenly
  const pts = [];
  for (let i = 0; i < base.length; i++) {
    const [ax, az] = base[i];
    const [bx, bz] = base[(i + 1) % base.length];
    const steps = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / segmentLength));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      pts.push([ax + (bx - ax) * t, az + (bz - az) * t]);
    }
  }
  // 2) perturb along normals with periodic fbm (closed loop -> seamless)
  const normals = outwardNormals(pts);
  const n = pts.length;
  const amp = Math.min(60, R * 0.11) * (location.blueprint.rough ?? 1);
  const period = Math.max(8, Math.round(n / 5));
  const out = pts.map(([x, z], i) => {
    const t = i / n;
    const coarse = periodicFbm1(seed, t, period, 4);
    const fine = periodicFbm1(seed ^ 0x9e3779b9, t, period * 4, 2) * 0.35;
    const d = (coarse + fine) * amp;
    return [x + normals[i][0] * d, z + normals[i][1] * d];
  });
  cache.set(key, out);
  return out;
}

/** Every landmass of a location: the main coastline plus any extra islets (e.g. a four-islet ring). */
export function allCoastlines(location, opts = {}) {
  const out = [detailCoastline(location, opts)];
  (location.blueprint.islets || []).forEach((_, i) => out.push(detailCoastline(location, { ...opts, islet: i })));
  return out;
}

/** Approximate terrain height (0 at the waterline) for Phase 2 meshing and chart contours. */
export function heightAt(location, dx, dz) {
  if (!allCoastlines(location).some((c) => pointInPolygon(dx, dz, c))) return -1;
  let h = 6; // beach berm
  for (const p of location.blueprint.peaks) {
    const d = Math.hypot(dx - p.dx, dz - p.dz) / p.radius;
    if (d < 1.6) h = Math.max(h, p.height * Math.exp(-d * d * 1.4));
  }
  for (const f of location.blueprint.features) {
    if ((f.type === 'lagoon' || f.type === 'harbor' || f.type === 'bay' || f.type === 'canyon') && f.radius) {
      if (Math.hypot(dx - f.dx, dz - f.dz) < f.radius) return -1;
    }
  }
  // Per-archetype silhouette: terraced mesas, sheer spire bases, stepped fort rings, jagged basalt.
  switch (location.blueprint.profile) {
    case 'terrace':
      if (h > 90) h = 90 + (Math.floor((h - 90) / 55) + 0.68) * 55;
      break;
    case 'spires':
      h = h < 40 ? h * 0.8 : 40 + (h - 40) * 1.2;
      break;
    case 'tiered': // steep risers with flat shelves, like the Plunderer's massif
      if (h > 30) h = 30 + (Math.floor((h - 30) / 70) + 0.75) * 70;
      break;
    case 'fort_hill':
      if (h > 30) h = 30 + Math.round((h - 30) / 30) * 30;
      break;
    case 'basalt':
      h = h * 1.08 + Math.sin(dx * 0.055) * Math.cos(dz * 0.049) * 7;
      break;
    default:
      break;
  }
  return h;
}

export const FULL_TURN = TAU;
