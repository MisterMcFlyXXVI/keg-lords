// Sea state: how open and deep the water is at any point. Calm lagoons hug the islands; the open ocean far from land
// runs choppier. A coarse grid is baked once from the chart so the per-frame lookup is a bilinear sample.
import worldMap from '../data/worldMap.json';

const STEP = 250, X0 = -2000, Z0 = -2000, NX = 118, NZ = 106;
let grid = null;

function bake() {
  grid = new Float32Array(NX * NZ);
  const isl = worldMap.locations.map((l) => ({ x: l.x, z: l.z, r: (l.blueprint?.radius || 250) + 120 }));
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const x = X0 + i * STEP, z = Z0 + j * STEP;
    let d = 1e9;
    for (const s of isl) { const dd = Math.hypot(x - s.x, z - s.z) - s.r; if (dd < d) d = dd; }
    const u = Math.max(0, Math.min(1, (d - 80) / 2200));
    grid[j * NX + i] = u * u * (3 - 2 * u);
  }
}

/** 0 in sheltered shallows beside an island, 1 in the deep open ocean. */
export function deepness(x, z) {
  if (!grid) bake();
  const fx = (x - X0) / STEP, fz = (z - Z0) / STEP;
  const i = Math.max(0, Math.min(NX - 2, Math.floor(fx))), j = Math.max(0, Math.min(NZ - 2, Math.floor(fz)));
  const tx = Math.max(0, Math.min(1, fx - i)), tz = Math.max(0, Math.min(1, fz - j));
  const a = grid[j * NX + i], b = grid[j * NX + i + 1], c = grid[(j + 1) * NX + i], d = grid[(j + 1) * NX + i + 1];
  return (a + (b - a) * tx) * (1 - tz) + (c + (d - c) * tx) * tz;
}

/** Slowly drifting patches of rougher and calmer water (0..1), so the sea is never uniformly choppy. */
export function patchiness(x, z, t) {
  return 0.5 + 0.5 * Math.sin(x * 0.0019 + z * 0.0013 + t * 0.045) * Math.cos(z * 0.0023 - x * 0.0009 - t * 0.03);
}

/** Overall chop 0..1: open water is rougher, patches vary it, storms push it to the top. */
export function chopAt(x, z, t, rough = 0) {
  const d = deepness(x, z);
  return Math.min(1, (0.1 + 0.55 * d) * (0.55 + 0.9 * patchiness(x, z, t)) + rough * 0.75);
}
