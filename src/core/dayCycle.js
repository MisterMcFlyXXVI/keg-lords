// Day and night: one full day is 12 real hours for everyone (derived from the wall clock, no saved state).
// Pure maths: given a time it returns where the sun and moon are and how bright the world should be.
export const DAY_MS = 12 * 3600 * 1000;
const DAWN_OFFSET_H = 6; // at the wall-clock epoch it is 06:00 game time

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const ss = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** Game hour 0..24 for a wall-clock time (ms). A numeric `override` (hours) pins the clock for previews. */
export function gameHour(now, override = null) {
  if (typeof override === 'number' && Number.isFinite(override)) return ((override % 24) + 24) % 24;
  return (((now % DAY_MS) / DAY_MS) * 24 + DAWN_OFFSET_H) % 24;
}

/** Sun and moon directions (unit, world axes: +x east, +y up, +z south) plus light levels. */
export function dayState(now, override = null) {
  const hour = gameHour(now, override);
  const a = ((hour - 6) / 24) * Math.PI * 2;      // 0 at sunrise (east), pi/2 at noon, pi at sunset (west)
  const tilt = 0.32;                              // the arc leans south so noon shadows are never dead straight down
  const norm = (x, y, z) => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; };
  const sun = norm(Math.cos(a), Math.sin(a) * 0.96, -tilt * Math.sin(a) + 0.12);
  const moon = norm(-Math.cos(a + 0.35), -Math.sin(a + 0.35) * 0.92, tilt * Math.sin(a) * 0.8 + 0.1); // trails the sun by ~3h, offset
  const sy = sun[1], my = moon[1];
  const day = ss(-0.1, 0.28, sy);                 // 0 night .. 1 full day
  const night = 1 - ss(-0.32, 0.02, sy);          // 1 deep night .. 0 day
  const twilight = Math.exp(-Math.pow(sy / 0.2, 2)) * (1 - 0.35 * night); // warm horizon glow around sunrise/sunset
  const sunI = 2.1 * ss(-0.06, 0.22, sy);
  const moonI = 0.62 * ss(0.06, 0.32, my) * (1 - ss(-0.06, 0.2, sy));
  const useSun = sy >= -0.06;                     // the shadow-casting key light: sun by day, moon by night
  return { hour, sun, moon, sunY: sy, moonY: my, day, night, twilight, sunI, moonI, useSun, keyI: useSun ? sunI : moonI };
}

export function hourLabel(h) {
  const hh = Math.floor(h), mm = Math.floor((h - hh) * 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}
