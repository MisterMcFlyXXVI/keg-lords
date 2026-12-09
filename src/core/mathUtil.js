// Shared deterministic math helpers. Everything here is pure: same inputs -> same outputs on every
// device, which is what lets four crewmates' phones agree on wind, storms and island shapes
// without a server.

export const TAU = Math.PI * 2;
export const CELL = 1000;
export const GRID = 26;
export const WORLD = CELL * GRID;
export const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Integer hash of several numbers -> uint32. */
export function hashInts(...nums) {
  let h = 0x811c9dc5;
  for (const n of nums) {
    h ^= n | 0;
    h = Math.imul(h, 0x01000193);
    h ^= h >>> 13;
    h = Math.imul(h, 0x5bd1e995);
    h ^= h >>> 15;
  }
  return h >>> 0;
}

/** Hash -> float in [0,1). */
export const hash01 = (...nums) => hashInts(...nums) / 4294967296;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (t) => t * t * (3 - 2 * t);

/** Wrap an angle to (-PI, PI]. */
export function wrapAngle(a) {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
}

/** Heading convention: 0 = north (-z), clockwise. */
export const headingVec = (h) => ({ x: Math.sin(h), z: -Math.cos(h) });
export const vecHeading = (dx, dz) => Math.atan2(dx, -dz);

/** 1D value noise on a seeded lattice, smooth-interpolated. */
export function valueNoise1(seed, x) {
  const i = Math.floor(x);
  const f = x - i;
  return lerp(hash01(seed, i), hash01(seed, i + 1), smoothstep(f)) * 2 - 1;
}

/** 2D value noise in [-1,1]. */
export function valueNoise2(seed, x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = smoothstep(x - xi), yf = smoothstep(y - yi);
  const a = hash01(seed, xi, yi), b = hash01(seed, xi + 1, yi);
  const c = hash01(seed, xi, yi + 1), d = hash01(seed, xi + 1, yi + 1);
  return lerp(lerp(a, b, xf), lerp(c, d, xf), yf) * 2 - 1;
}

/** Periodic 1D fractal noise (period in lattice units) for closed coastlines. */
export function periodicFbm1(seed, t, period, octaves = 4) {
  let sum = 0, amp = 1, norm = 0, freq = 1;
  for (let o = 0; o < octaves; o++) {
    const p = period * freq;
    const x = t * p;
    const i = Math.floor(x);
    const f = x - i;
    const a = hash01(seed + o * 101, ((i % p) + p) % p);
    const b = hash01(seed + o * 101, (((i + 1) % p) + p) % p);
    sum += (lerp(a, b, smoothstep(f)) * 2 - 1) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

export function fbm2(seed, x, y, octaves = 4) {
  let sum = 0, amp = 1, norm = 0, f = 1;
  for (let o = 0; o < octaves; o++) {
    sum += valueNoise2(seed + o * 7919, x * f, y * f) * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

/** "K-11" <-> world centre. */
export function gridToWorld(grid) {
  const [L, n] = grid.split('-');
  const col = LETTERS.indexOf(L.toUpperCase());
  const row = Number(n) - 1;
  return { x: col * CELL + CELL / 2, z: row * CELL + CELL / 2 };
}
export function worldToGrid(x, z) {
  const col = clamp(Math.floor(x / CELL), 0, GRID - 1);
  const row = clamp(Math.floor(z / CELL), 0, GRID - 1);
  return `${LETTERS[col]}-${row + 1}`;
}

export const dist = (ax, az, bx, bz) => Math.hypot(bx - ax, bz - az);
