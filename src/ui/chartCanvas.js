// Interactive weathered-parchment Sea Chart (HTML5 Canvas 2D).
//
// Rendering is vector-based in world units through a single camera transform, so pan/zoom stays
// crisp at any scale. Island geometry is precomputed once per island into Path2D objects from
// core/islandShape.js (the same seeded shoreline Phase 2's 3D mesh will use).
//
// No location names are hardcoded here: every label comes from worldMap.json.

import worldMap from '../data/worldMap.json';
import { allCoastlines, offsetPolygon, outwardNormals } from '../core/islandShape.js';
import {
  getStorm, getWind, getAllVolcanoes, getWorldEvents,
} from '../core/weather.js';
import {
  TAU, CELL, GRID, WORLD, LETTERS, clamp, hashString, mulberry32, hash01, lerp, dist,
} from '../core/mathUtil.js';

const INK = '#2b1d12';
const INK_SOFT = 'rgba(43, 29, 18, 0.55)';
const INK_FAINT = 'rgba(43, 29, 18, 0.18)';
const SEPIA = '#6b4423';
const ROUTE_RED = '#9e1b16';
const PARCHMENT = '#ead7a8';
const SERIF = "'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif";

const LOCATIONS = worldMap.locations;
const REGIONS = worldMap.regions;

// Which location types get a label at which zoom (px per world unit) and their priority.
const LABEL_RULES = {
  guild_hideout: { min: 0, prio: 0, size: 14, caps: true },
  outpost: { min: 0.022, prio: 1, size: 13, caps: true },
  landmark: { min: 0.03, prio: 2, size: 12, caps: false },
  uncharted: { min: 0.05, prio: 2, size: 11, caps: false },
  large_island: { min: 0.03, prio: 3, size: 12.5, caps: false },
  fort: { min: 0.045, prio: 4, size: 11, caps: false },
  sea_fort: { min: 0.045, prio: 4, size: 11, caps: false },
  seapost: { min: 0.06, prio: 5, size: 10.5, caps: false },
  sunken_shrine: { min: 0.07, prio: 6, size: 10.5, caps: false },
  sunken_treasury: { min: 0.07, prio: 6, size: 10.5, caps: false },
  small_island: { min: 0.075, prio: 7, size: 10.5, caps: false },
};
const ICON_TYPES = new Set(['guild_hideout', 'outpost', 'seapost', 'fort', 'sea_fort', 'sunken_shrine', 'sunken_treasury', 'landmark', 'uncharted']);

// ───────────────────────────── Procedural parchment ─────────────────────────────

/** Tileable value noise on a period-P lattice. */
function tileNoise(seed, x, y, P) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const sx = xf * xf * (3 - 2 * xf), sy = yf * yf * (3 - 2 * yf);
  const w = (v) => ((v % P) + P) % P;
  const a = hash01(seed, w(xi), w(yi)), b = hash01(seed, w(xi + 1), w(yi));
  const c = hash01(seed, w(xi), w(yi + 1)), d = hash01(seed, w(xi + 1), w(yi + 1));
  return lerp(lerp(a, b, sx), lerp(c, d, sx), sy);
}

/** 512×512 aged vellum tile: fibre grain, rum-ring stains, creased folds, burnt edges, rhumb lines. */
export function makeParchmentTile(size = 512) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // blotchy age (tileable), long horizontal vellum fibres, fine speckle
      const blot = tileNoise(11, (x / size) * 4, (y / size) * 4, 4) * 0.6 + tileNoise(12, (x / size) * 8, (y / size) * 8, 8) * 0.4;
      const fibre = tileNoise(13, (x / size) * 6, (y / size) * 96, 96) * 0.6 + tileNoise(14, (x / size) * 24, (y / size) * 160, 160) * 0.4;
      const speck = hash01(15, x, y);
      let v = 0.86 + (blot - 0.5) * 0.16 + (fibre - 0.5) * 0.07 + (speck > 0.996 ? -0.25 : (speck - 0.5) * 0.03);
      // burnt panel edge (tile seams read as the panels of a folded chart)
      const ex = Math.min(x, size - 1 - x) / size, ey = Math.min(y, size - 1 - y) / size;
      const edge = Math.min(ex, ey);
      v -= Math.max(0, 0.05 - edge) * 1.6;
      const i = (y * size + x) * 4;
      d[i] = clamp(236 * v + 6, 0, 255);
      d[i + 1] = clamp(214 * v - 4, 0, 255);
      d[i + 2] = clamp(166 * v - 18, 0, 255);
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const rnd = mulberry32(0x7e11);
  const wrapped = (fn) => { for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) { ctx.save(); ctx.translate(ox, oy); fn(); ctx.restore(); } };

  // rum-ring stains: uneven double rings + a faint pooled centre
  for (let s = 0; s < 3; s++) {
    const cx = rnd() * size, cy = rnd() * size, r = 34 + rnd() * 40;
    wrapped(() => {
      const g = ctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r);
      g.addColorStop(0, 'rgba(120, 72, 30, 0.035)');
      g.addColorStop(1, 'rgba(120, 72, 30, 0.0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.fill();
      for (let k = 0; k < 2; k++) {
        ctx.beginPath();
        for (let a = 0; a <= TAU + 0.01; a += 0.08) {
          const rr = r * (1 - k * 0.06) + Math.sin(a * 3 + s) * 1.6 + Math.sin(a * 7) * 0.8;
          const px = cx + Math.cos(a) * rr, py = cy + Math.sin(a) * rr;
          a === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
        }
        ctx.strokeStyle = `rgba(110, 62, 24, ${0.16 - k * 0.07})`;
        ctx.lineWidth = 2.2 - k;
        ctx.stroke();
      }
    });
  }
  // creased folds through the middle of the tile (highlight + shadow)
  const crease = (x0, y0, x1, y1) => {
    ctx.strokeStyle = 'rgba(255, 246, 220, 0.35)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x0 + 1, y0 + 1); ctx.lineTo(x1 + 1, y1 + 1); ctx.stroke();
    ctx.strokeStyle = 'rgba(92, 60, 28, 0.16)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  };
  crease(size / 2 + 3, 0, size / 2 - 2, size);
  crease(0, size / 2 - 2, size, size / 2 + 4);
  // subtle rhumb lines (diagonals wrap seamlessly)
  ctx.strokeStyle = 'rgba(120, 60, 30, 0.06)'; ctx.lineWidth = 1;
  wrapped(() => {
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(size, size); ctx.moveTo(size, 0); ctx.lineTo(0, size); ctx.stroke();
  });
  return cv;
}

function makeGrainTile(size = 128) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const v = hash01(99, i) * 255;
    img.data[i * 4] = 60; img.data[i * 4 + 1] = 40; img.data[i * 4 + 2] = 20;
    img.data[i * 4 + 3] = v > 200 ? 26 : v < 30 ? 14 : 0;
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

// ───────────────────────────── Island geometry precompute ─────────────────────────────

function polyPath(path, poly) {
  poly.forEach(([x, z], i) => (i ? path.lineTo(x, z) : path.moveTo(x, z)));
  path.closePath();
}

function wobblyCircle(path, cx, cz, r, seed, n = 28) {
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * TAU;
    const rr = r * (1 + 0.12 * Math.sin(a * 3 + seed) + 0.06 * Math.sin(a * 5 + seed * 2));
    const x = cx + Math.cos(a) * rr, z = cz + Math.sin(a) * rr;
    i ? path.lineTo(x, z) : path.moveTo(x, z);
  }
  path.closePath();
}

function buildIsland(loc) {
  const coasts = allCoastlines(loc);
  const seed = hashString(loc.id);
  const rnd = mulberry32(seed);
  const R = loc.blueprint.radius;
  const scaleW = clamp(R / 400, 0.35, 1.1);
  const g = {
    coast: new Path2D(), outerInk: new Path2D(), shoal: new Path2D(), shoalDeep: new Path2D(), reef: new Path2D(),
    hachure: new Path2D(), inner: new Path2D(), contours: new Path2D(), lagoons: new Path2D(), lagoonsInk: new Path2D(),
    reefFlats: new Path2D(),
  };
  for (const flat of loc.blueprint.reef_flats || []) polyPath(g.reefFlats, flat);
  for (const poly of coasts) {
    const normals = outwardNormals(poly);
    polyPath(g.coast, poly);
    polyPath(g.outerInk, offsetPolygon(poly, 9 * scaleW, normals));
    polyPath(g.shoal, offsetPolygon(poly, 55 * scaleW, normals));
    polyPath(g.shoalDeep, offsetPolygon(poly, 110 * scaleW, normals));
    polyPath(g.reef, offsetPolygon(poly, 150 * scaleW, normals));
    polyPath(g.inner, offsetPolygon(poly, -26 * scaleW, normals));
    // radiating hachures (short strokes off the coast into the shallows)
    for (let i = 0; i < poly.length; i += 2) {
      const [x, z] = poly[i], [nx, nz] = normals[i];
      const len = (16 + 22 * rnd()) * scaleW;
      g.hachure.moveTo(x + nx * 12 * scaleW, z + nz * 12 * scaleW);
      g.hachure.lineTo(x + nx * (12 * scaleW + len), z + nz * (12 * scaleW + len));
    }
  }
  // elevation contours: rings where the peak's gaussian crosses 40-unit levels
  for (const p of loc.blueprint.peaks) {
    for (let level = 40; level < p.height; level += 40) {
      const r = Math.sqrt(Math.log(p.height / level) / 1.4) * p.radius;
      if (r > 8) wobblyCircle(g.contours, p.dx, p.dz, r, seed % 97 + level);
    }
  }
  for (const f of loc.blueprint.features) {
    if (f.type === 'lagoon' && f.radius) {
      wobblyCircle(g.lagoons, f.dx, f.dz, f.radius, seed % 31, 36);
      wobblyCircle(g.lagoonsInk, f.dx, f.dz, f.radius, seed % 31, 36);
    }
  }
  return g;
}

// ───────────────────────────── Ink glyphs ─────────────────────────────

function strokeInk(ctx, w) { ctx.strokeStyle = INK; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke(); }

/** Location icon, drawn in screen space centred on (0,0) with size s. */
function drawLocationIcon(ctx, loc, s, t) {
  const w = Math.max(1.2, s / 12);
  ctx.save();
  switch (loc.icon) {
    case 'outpost_anchor': {
      ctx.beginPath(); ctx.arc(0, -s * 0.32, s * 0.12, 0, TAU);
      ctx.moveTo(0, -s * 0.2); ctx.lineTo(0, s * 0.38);
      ctx.moveTo(-s * 0.2, -s * 0.06); ctx.lineTo(s * 0.2, -s * 0.06);
      ctx.moveTo(-s * 0.36, s * 0.12); ctx.quadraticCurveTo(-s * 0.3, s * 0.42, 0, s * 0.38); ctx.quadraticCurveTo(s * 0.3, s * 0.42, s * 0.36, s * 0.12);
      strokeInk(ctx, w * 1.2);
      break;
    }
    case 'seapost_barrel': {
      ctx.beginPath(); ctx.ellipse(0, 0, s * 0.26, s * 0.36, 0, 0, TAU);
      ctx.fillStyle = '#b07a3c'; ctx.fill(); strokeInk(ctx, w);
      ctx.beginPath(); ctx.moveTo(-s * 0.25, -s * 0.15); ctx.lineTo(s * 0.25, -s * 0.15); ctx.moveTo(-s * 0.25, s * 0.15); ctx.lineTo(s * 0.25, s * 0.15);
      strokeInk(ctx, w * 0.8);
      break;
    }
    case 'skull_battlement': {
      ctx.beginPath();
      const b = s * 0.42;
      ctx.moveTo(-b, s * 0.35); ctx.lineTo(-b, -s * 0.2);
      for (let i = 0; i < 4; i++) {
        const x0 = -b + (i * 2 * b) / 4;
        ctx.lineTo(x0, -s * 0.38); ctx.lineTo(x0 + b / 4, -s * 0.38); ctx.lineTo(x0 + b / 4, -s * 0.2); ctx.lineTo(x0 + b / 2, -s * 0.2);
      }
      ctx.lineTo(b, s * 0.35); ctx.closePath();
      ctx.fillStyle = '#d9c391'; ctx.fill(); strokeInk(ctx, w);
      ctx.beginPath(); ctx.arc(0, s * 0.06, s * 0.14, 0, TAU); ctx.fillStyle = '#f4ead2'; ctx.fill(); strokeInk(ctx, w * 0.7);
      ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(-s * 0.05, s * 0.05, s * 0.035, 0, TAU); ctx.arc(s * 0.05, s * 0.05, s * 0.035, 0, TAU); ctx.fill();
      break;
    }
    case 'green_lantern_tower': {
      const pulse = 0.75 + 0.25 * Math.sin(t / 600);
      const glow = ctx.createRadialGradient(0, -s * 0.25, 0, 0, -s * 0.25, s * 0.75);
      glow.addColorStop(0, `rgba(120, 255, 150, ${0.75 * pulse})`); glow.addColorStop(1, 'rgba(60, 220, 110, 0)');
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(0, -s * 0.25, s * 0.75, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-s * 0.18, s * 0.4); ctx.lineTo(-s * 0.12, -s * 0.12); ctx.lineTo(s * 0.12, -s * 0.12); ctx.lineTo(s * 0.18, s * 0.4); ctx.closePath();
      ctx.fillStyle = '#5b5d4e'; ctx.fill(); strokeInk(ctx, w);
      ctx.beginPath(); ctx.rect(-s * 0.1, -s * 0.36, s * 0.2, s * 0.22); ctx.fillStyle = '#9dffb0'; ctx.fill(); strokeInk(ctx, w * 0.8);
      ctx.beginPath(); ctx.moveTo(-s * 0.14, -s * 0.36); ctx.lineTo(0, -s * 0.5); ctx.lineTo(s * 0.14, -s * 0.36); strokeInk(ctx, w * 0.8);
      break;
    }
    case 'shrine_shell': {
      ctx.beginPath(); ctx.moveTo(0, s * 0.34);
      ctx.lineTo(-s * 0.36, -s * 0.06); ctx.quadraticCurveTo(0, -s * 0.55, s * 0.36, -s * 0.06); ctx.closePath();
      ctx.fillStyle = '#e8b9a0'; ctx.fill(); strokeInk(ctx, w);
      ctx.beginPath();
      for (let i = -2; i <= 2; i++) { ctx.moveTo(0, s * 0.3); ctx.lineTo(i * s * 0.13, -s * 0.26 + Math.abs(i) * s * 0.06); }
      strokeInk(ctx, w * 0.6);
      break;
    }
    case 'sunken_treasury': {
      ctx.beginPath(); ctx.rect(-s * 0.3, -s * 0.12, s * 0.6, s * 0.32); ctx.fillStyle = '#b7863f'; ctx.fill(); strokeInk(ctx, w);
      ctx.beginPath(); ctx.moveTo(-s * 0.3, -s * 0.12); ctx.quadraticCurveTo(0, -s * 0.42, s * 0.3, -s * 0.12); ctx.fillStyle = '#c99a4c'; ctx.fill(); strokeInk(ctx, w);
      ctx.beginPath(); ctx.moveTo(-s * 0.45, s * 0.34);
      for (let i = 0; i < 4; i++) ctx.quadraticCurveTo(-s * 0.34 + i * s * 0.23, s * 0.24, -s * 0.22 + i * s * 0.23, s * 0.34);
      ctx.strokeStyle = '#2d6b80'; ctx.lineWidth = w; ctx.stroke();
      break;
    }
    case 'twin_spire_arch': {
      const gold = '#c9a227';
      ctx.beginPath();
      ctx.moveTo(-s * 0.36, s * 0.42); ctx.lineTo(-s * 0.3, -s * 0.5); ctx.lineTo(-s * 0.18, s * 0.42);
      ctx.moveTo(s * 0.18, s * 0.42); ctx.lineTo(s * 0.3, -s * 0.5); ctx.lineTo(s * 0.36, s * 0.42);
      ctx.fillStyle = gold; ctx.fill(); strokeInk(ctx, w);
      ctx.beginPath(); ctx.moveTo(-s * 0.26, -s * 0.12); ctx.quadraticCurveTo(0, -s * 0.36, s * 0.26, -s * 0.12); strokeInk(ctx, w * 1.4);
      ctx.beginPath(); ctx.rect(-s * 0.1, -s * 0.26, s * 0.2, s * 0.12); ctx.fillStyle = '#7a3b1d'; ctx.fill(); strokeInk(ctx, w * 0.7);
      ctx.beginPath(); ctx.moveTo(-s * 0.18, s * 0.42); ctx.quadraticCurveTo(0, s * 0.02, s * 0.18, s * 0.42); strokeInk(ctx, w);
      break;
    }
    case 'dark_chalice': {
      const glow = ctx.createRadialGradient(0, -s * 0.3, 0, 0, -s * 0.3, s * 0.7);
      glow.addColorStop(0, 'rgba(200, 20, 30, 0.55)'); glow.addColorStop(1, 'rgba(120, 0, 0, 0)');
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(0, -s * 0.3, s * 0.7, 0, TAU); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-s * 0.3, -s * 0.36); ctx.quadraticCurveTo(-s * 0.28, s * 0.04, 0, s * 0.06); ctx.quadraticCurveTo(s * 0.28, s * 0.04, s * 0.3, -s * 0.36); ctx.closePath();
      ctx.fillStyle = '#8b0f14'; ctx.fill(); strokeInk(ctx, w);
      ctx.beginPath(); ctx.moveTo(0, s * 0.06); ctx.lineTo(0, s * 0.3); ctx.moveTo(-s * 0.18, s * 0.36); ctx.lineTo(s * 0.18, s * 0.36); strokeInk(ctx, w * 1.3);
      break;
    }
    case 'ruined_sea_fort': {
      ctx.beginPath(); ctx.moveTo(-s * 0.3, s * 0.38); ctx.lineTo(-s * 0.3, -s * 0.3); ctx.lineTo(-s * 0.15, -s * 0.38); ctx.lineTo(-s * 0.05, -s * 0.1);
      ctx.lineTo(s * 0.1, -s * 0.22); ctx.lineTo(s * 0.3, 0); ctx.lineTo(s * 0.3, s * 0.38); ctx.closePath();
      ctx.fillStyle = '#9b927c'; ctx.fill(); strokeInk(ctx, w);
      ctx.beginPath(); ctx.moveTo(-s * 0.1, s * 0.38); ctx.lineTo(-s * 0.1, s * 0.12); ctx.lineTo(s * 0.08, s * 0.12); ctx.lineTo(s * 0.08, s * 0.38); strokeInk(ctx, w * 0.8);
      break;
    }
    case 'memorial': {
      ctx.beginPath();
      for (let i = 0; i < 10; i++) { const r = i % 2 ? s * 0.16 : s * 0.38; const a = (i / 10) * TAU - Math.PI / 2; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
      ctx.closePath(); ctx.fillStyle = '#e2b93b'; ctx.fill(); strokeInk(ctx, w);
      break;
    }
    default: {
      ctx.beginPath(); ctx.arc(0, 0, s * 0.2, 0, TAU); ctx.fillStyle = PARCHMENT; ctx.fill(); strokeInk(ctx, w);
    }
  }
  ctx.restore();
}

/** Small feature glyphs drawn in world space (local to island centre), only when zoomed in. */
/** A plank bridge or pier traced endpoint to endpoint: a planked deck between two ink rails. */
function drawSpan(ctx, f, px) {
  const [ax, az] = f.from, [bx, bz] = f.to;
  const len = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / len, nz = (bx - ax) / len, w = 5.5;
  ctx.save();
  ctx.lineCap = 'butt';
  ctx.strokeStyle = '#7a5634'; ctx.lineWidth = w * 2;
  ctx.beginPath(); ctx.moveTo(ax, az); ctx.lineTo(bx, bz); ctx.stroke();
  ctx.strokeStyle = INK; ctx.lineWidth = px * 0.9;
  for (const sgn of [-1, 1]) { ctx.beginPath(); ctx.moveTo(ax + nx * w * sgn, az + nz * w * sgn); ctx.lineTo(bx + nx * w * sgn, bz + nz * w * sgn); ctx.stroke(); }
  ctx.restore();
}

function drawFeature(ctx, f, px, loc, volcano) {
  const s = (k) => k * px; // px -> world units at current zoom
  ctx.save();
  ctx.translate(f.dx, f.dz);
  ctx.rotate(f.heading || 0);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.strokeStyle = INK; ctx.lineWidth = s(1.2);
  switch (f.type) {
    case 'sea_arch':
    case 'stone_arch': {
      const span = (f.span || 120) / 2;
      ctx.beginPath(); ctx.moveTo(-span, 0); ctx.quadraticCurveTo(0, -span * 1.6, span, 0); ctx.lineWidth = s(3.2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-span * 0.55, 0); ctx.quadraticCurveTo(0, -span * 0.9, span * 0.55, 0); ctx.lineWidth = s(1.1); ctx.stroke();
      break;
    }
    case 'giant_ribcage': {
      const L = (f.length || 320) / 2, ribs = f.ribs || 8;
      ctx.beginPath(); ctx.moveTo(0, -L); ctx.lineTo(0, L); ctx.lineWidth = s(2.2); ctx.stroke();
      for (let i = 0; i < ribs; i++) {
        const z = -L + ((i + 0.5) / ribs) * 2 * L, w = L * 0.55 * Math.sin(((i + 0.5) / ribs) * Math.PI);
        ctx.beginPath(); ctx.moveTo(0, z); ctx.quadraticCurveTo(-w, z - 20, -w * 0.8, z + 40); ctx.moveTo(0, z); ctx.quadraticCurveTo(w, z - 20, w * 0.8, z + 40);
        ctx.strokeStyle = '#efe4c6'; ctx.lineWidth = s(3); ctx.stroke(); ctx.strokeStyle = INK; ctx.lineWidth = s(1); ctx.stroke();
      }
      break;
    }
    case 'giant_skull': {
      ctx.beginPath(); ctx.ellipse(0, 0, 50, 40, 0, 0, TAU); ctx.fillStyle = '#efe4c6'; ctx.fill(); ctx.stroke();
      ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(-18, -5, 9, 0, TAU); ctx.arc(18, -5, 9, 0, TAU); ctx.fill();
      break;
    }
    case 'beached_galleon': {
      const L = (f.length || 140) / 2;
      ctx.beginPath(); ctx.moveTo(-L, 0); ctx.quadraticCurveTo(-L * 0.6, -L * 0.32, L * 0.7, -L * 0.26); ctx.lineTo(L, 0); ctx.lineTo(L * 0.7, L * 0.26); ctx.quadraticCurveTo(-L * 0.6, L * 0.32, -L, 0);
      ctx.fillStyle = '#7a5230'; ctx.fill(); ctx.stroke();
      ctx.beginPath(); for (const m of [-0.4, 0.05, 0.45]) { ctx.moveTo(L * m, -L * 0.3); ctx.lineTo(L * m + 12, L * 0.3); } ctx.lineWidth = s(1.4); ctx.stroke();
      break;
    }
    case 'sea_spire': {
      ctx.beginPath(); ctx.moveTo(-34, 30); ctx.lineTo(0, -60); ctx.lineTo(34, 30); ctx.closePath(); ctx.fillStyle = '#a99f8a'; ctx.fill(); ctx.stroke();
      break;
    }
    case 'sky_bridge': {
      const sp = (f.span || 200) / 2;
      ctx.beginPath(); ctx.moveTo(-sp, 0); ctx.quadraticCurveTo(0, 26, sp, 0); ctx.lineWidth = s(2.2); ctx.stroke();
      ctx.setLineDash([s(2), s(3)]); ctx.beginPath(); ctx.moveTo(-sp, -8); ctx.quadraticCurveTo(0, 18, sp, -8); ctx.lineWidth = s(1); ctx.stroke(); ctx.setLineDash([]);
      break;
    }
    case 'caldera': {
      const r = f.radius || 60;
      const erupting = volcano?.state === 'erupting', rumbling = volcano?.state === 'rumbling';
      if (erupting || rumbling) {
        const gl = ctx.createRadialGradient(0, 0, 0, 0, 0, r * (erupting ? 3 : 1.8));
        gl.addColorStop(0, erupting ? 'rgba(255, 110, 30, 0.85)' : 'rgba(255, 140, 60, 0.4)');
        gl.addColorStop(1, 'rgba(255, 80, 20, 0)');
        ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(0, 0, r * (erupting ? 3 : 1.8), 0, TAU); ctx.fill();
      }
      ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fillStyle = erupting ? '#ff5a1f' : '#5a2a1a'; ctx.fill(); ctx.lineWidth = s(1.6); ctx.stroke();
      ctx.beginPath(); for (let a = 0; a < TAU; a += TAU / 14) { ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r); ctx.lineTo(Math.cos(a) * r * 1.35, Math.sin(a) * r * 1.35); } ctx.lineWidth = s(0.8); ctx.stroke();
      break;
    }
    case 'lava_flow': {
      const L = f.length || 120;
      ctx.beginPath(); ctx.moveTo(0, 0);
      for (let i = 1; i <= 6; i++) ctx.lineTo(Math.sin(i * 1.7) * 14, (-L * i) / 6);
      ctx.strokeStyle = volcano?.state === 'erupting' ? '#ff6a1f' : 'rgba(170, 60, 20, 0.7)'; ctx.lineWidth = s(2.2); ctx.stroke();
      break;
    }
    case 'palm_grove': {
      for (const [ox, oz] of [[-20, 0], [16, -12], [6, 18]]) {
        ctx.beginPath(); ctx.moveTo(ox, oz + 16); ctx.lineTo(ox, oz);
        for (let a = 0; a < 5; a++) { const ang = -Math.PI / 2 + (a - 2) * 0.6; ctx.moveTo(ox, oz); ctx.quadraticCurveTo(ox + Math.cos(ang) * 10, oz + Math.sin(ang) * 14, ox + Math.cos(ang) * 16, oz + Math.sin(ang) * 10 + 6); }
        ctx.strokeStyle = '#2f5e34'; ctx.lineWidth = s(1.2); ctx.stroke();
      }
      break;
    }
    case 'dock': {
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -70); ctx.moveTo(-14, -70); ctx.lineTo(14, -70); ctx.strokeStyle = '#5a3a1e'; ctx.lineWidth = s(2.6); ctx.stroke();
      break;
    }
    case 'tavern':
    case 'shipwright':
    case 'trading_post': { // red-roofed building footprint, drawn at its built size
      const k = (loc.type === 'outpost' ? 2.5 : 1) * (f.small ? 0.8 : 1);
      const w = (f.type === 'tavern' ? 30 : f.type === 'shipwright' ? 28 : 24) * k / 2, d = (f.type === 'tavern' ? 22 : 20) * k / 2;
      ctx.fillStyle = '#8a3a2a'; ctx.fillRect(-w, -d, w * 2, d * 2);
      ctx.lineWidth = s(1); ctx.strokeRect(-w, -d, w * 2, d * 2);
      ctx.beginPath(); ctx.moveTo(-w, 0); ctx.lineTo(w, 0); ctx.stroke();
      break;
    }
    case 'rope_bridge': {
      const sp = (f.span || 200) / 2;
      ctx.setLineDash([s(3), s(2)]); ctx.beginPath(); ctx.moveTo(0, -sp); ctx.lineTo(0, sp); ctx.lineWidth = s(1.4); ctx.stroke(); ctx.setLineDash([]);
      break;
    }
    case 'waterfall': {
      ctx.beginPath(); for (let i = -1; i <= 1; i++) { ctx.moveTo(i * 8, -20); ctx.lineTo(i * 8, 20); } ctx.strokeStyle = '#2d7f9a'; ctx.lineWidth = s(1.3); ctx.stroke();
      break;
    }
    case 'cave':
    case 'smuggler_cave':
    case 'shrine_entrance':
    case 'treasury_door': {
      ctx.beginPath(); ctx.arc(0, 0, 22, Math.PI, 0); ctx.lineTo(22, 10); ctx.lineTo(-22, 10); ctx.closePath(); ctx.fillStyle = INK; ctx.fill();
      break;
    }
    case 'dark_fortress':
    case 'fort_battlement':
    case 'ruined_battlement': {
      const r = f.radius || 80;
      ctx.beginPath(); for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; i ? ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r) : ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r); } ctx.closePath();
      ctx.fillStyle = f.type === 'dark_fortress' ? 'rgba(40, 20, 20, 0.55)' : 'rgba(120, 110, 90, 0.35)'; ctx.fill();
      if (f.type === 'ruined_battlement') ctx.setLineDash([s(5), s(3)]);
      ctx.lineWidth = s(1.4); ctx.stroke(); ctx.setLineDash([]);
      break;
    }
    case 'memorial_statue': {
      ctx.beginPath(); ctx.moveTo(-10, 16); ctx.lineTo(-6, -24); ctx.lineTo(6, -24); ctx.lineTo(10, 16); ctx.closePath(); ctx.fillStyle = '#e2b93b'; ctx.fill(); ctx.stroke();
      break;
    }
    case 'skull_rock':
    case 'mer_statue':
    case 'giant_tooth': {
      ctx.beginPath(); ctx.arc(0, 0, 14, 0, TAU); ctx.fillStyle = '#d8ccb0'; ctx.fill(); ctx.stroke();
      break;
    }
    case 'ruins':
    case 'collapsed_tower': {
      ctx.beginPath(); ctx.rect(-14, -14, 12, 28); ctx.rect(4, -6, 12, 20); ctx.lineWidth = s(1); ctx.stroke();
      break;
    }
    default: break;
  }
  ctx.restore();
}

// ───────────────────────────── Decorations ─────────────────────────────

function drawCompassRose(ctx, x, z, R, px) {
  ctx.save();
  ctx.translate(x, z);
  ctx.globalAlpha = 0.92;
  // rings & ticks
  ctx.strokeStyle = INK; ctx.lineWidth = 1.4 * px;
  for (const rr of [R, R * 0.93, R * 0.62]) { ctx.beginPath(); ctx.arc(0, 0, rr, 0, TAU); ctx.stroke(); }
  ctx.beginPath();
  for (let i = 0; i < 128; i++) {
    const a = (i / 128) * TAU, l = i % 4 === 0 ? 0.88 : 0.905;
    ctx.moveTo(Math.sin(a) * R * l, -Math.cos(a) * R * l); ctx.lineTo(Math.sin(a) * R * 0.93, -Math.cos(a) * R * 0.93);
  }
  ctx.lineWidth = 0.8 * px; ctx.stroke();
  // star layers: 16 thin, 8 by-points, 4 intercardinal, 4 cardinal (two-tone halves)
  const point = (a, len, wdt, light, dark) => {
    const tip = [Math.sin(a) * len, -Math.cos(a) * len];
    const l = [Math.sin(a - Math.PI / 2) * wdt, -Math.cos(a - Math.PI / 2) * wdt];
    const r = [Math.sin(a + Math.PI / 2) * wdt, -Math.cos(a + Math.PI / 2) * wdt];
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(...l); ctx.lineTo(...tip); ctx.closePath(); ctx.fillStyle = light; ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(...r); ctx.lineTo(...tip); ctx.closePath(); ctx.fillStyle = dark; ctx.fill(); ctx.stroke();
  };
  ctx.lineWidth = 0.9 * px;
  for (let i = 0; i < 16; i++) point(((i + 0.5) / 16) * TAU, R * 0.6, R * 0.03, '#f3e6c4', '#b89a68');
  for (let i = 0; i < 8; i++) point(((i + 0.5) / 8) * TAU, R * 0.72, R * 0.05, '#efe0b8', '#8f6a3e');
  for (let i = 0; i < 4; i++) point(((i + 0.5) / 4) * TAU, R * 0.8, R * 0.08, '#f5e9c8', '#6b4423');
  for (let i = 0; i < 4; i++) point((i / 4) * TAU, R * 0.98, R * 0.11, i === 0 ? '#b3261e' : '#f7ecce', i === 0 ? '#6e0f0b' : INK);
  ctx.beginPath(); ctx.arc(0, 0, R * 0.06, 0, TAU); ctx.fillStyle = '#c9a227'; ctx.fill(); ctx.stroke();
  // fleur-de-lis-ish north crown & cardinal letters
  ctx.fillStyle = INK; ctx.font = `italic 700 ${R * 0.13}px ${SERIF}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('N', 0, -R * 1.1); ctx.fillText('S', 0, R * 1.1); ctx.fillText('E', R * 1.1, 0); ctx.fillText('W', -R * 1.1, 0);
  ctx.beginPath(); ctx.moveTo(0, -R * 1.32); ctx.quadraticCurveTo(R * 0.08, -R * 1.22, 0, -R * 1.18); ctx.quadraticCurveTo(-R * 0.08, -R * 1.22, 0, -R * 1.32);
  ctx.fillStyle = '#b3261e'; ctx.fill();
  ctx.restore();
}

function drawKraken(ctx, x, z, S, px) {
  ctx.save(); ctx.translate(x, z);
  ctx.globalAlpha = 0.32; ctx.strokeStyle = INK; ctx.lineCap = 'round';
  const rnd = mulberry32(0xc0ffee);
  for (let i = 0; i < 7; i++) {
    const a = Math.PI * 0.15 + (i / 6) * Math.PI * 0.7;
    const sx = Math.cos(a) * S * 0.25, sz = Math.sin(a) * S * 0.1 + S * 0.15;
    ctx.beginPath(); ctx.moveTo(sx, sz);
    const ex = Math.cos(a) * S * (0.7 + rnd() * 0.3), ez = S * (0.25 + rnd() * 0.25);
    ctx.bezierCurveTo(sx + (rnd() - 0.5) * S * 0.6, sz - S * 0.6, ex + (rnd() - 0.5) * S * 0.4, ez - S * 0.7, ex, ez - S * 0.2);
    ctx.quadraticCurveTo(ex + S * 0.08, ez - S * 0.32, ex - S * 0.02, ez - S * 0.34);
    ctx.lineWidth = 2.4 * px; ctx.stroke();
  }
  ctx.beginPath(); ctx.ellipse(0, S * 0.08, S * 0.22, S * 0.3, 0, Math.PI, 0); ctx.lineWidth = 2 * px; ctx.stroke();
  ctx.beginPath(); ctx.arc(-S * 0.07, S * 0.02, S * 0.035, 0, TAU); ctx.arc(S * 0.07, S * 0.02, S * 0.035, 0, TAU); ctx.stroke();
  // waterline swells
  ctx.beginPath(); for (let i = -4; i <= 4; i++) { ctx.moveTo(i * S * 0.2 - S * 0.08, S * 0.3); ctx.quadraticCurveTo(i * S * 0.2, S * 0.24, i * S * 0.2 + S * 0.08, S * 0.3); }
  ctx.lineWidth = 1.2 * px; ctx.stroke();
  ctx.restore();
}

function drawSerpent(ctx, x, z, S, px, mirror) {
  ctx.save(); ctx.translate(x, z); if (mirror) ctx.scale(-1, 1);
  ctx.globalAlpha = 0.32; ctx.strokeStyle = INK; ctx.lineCap = 'round';
  for (let i = 0; i < 3; i++) {
    const cx = -S * 0.5 + i * S * 0.32;
    ctx.beginPath(); ctx.arc(cx, 0, S * 0.12, Math.PI, 0); ctx.lineWidth = 3 * px; ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, 0, S * 0.07, Math.PI, 0); ctx.lineWidth = 1 * px; ctx.stroke();
  }
  ctx.beginPath(); ctx.moveTo(S * 0.42, 0); ctx.quadraticCurveTo(S * 0.45, -S * 0.35, S * 0.6, -S * 0.32);
  ctx.quadraticCurveTo(S * 0.7, -S * 0.3, S * 0.66, -S * 0.22); ctx.lineWidth = 3 * px; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(S * 0.66, -S * 0.24); ctx.lineTo(S * 0.76, -S * 0.2); ctx.lineWidth = 1 * px; ctx.stroke();
  ctx.beginPath(); for (let i = -5; i <= 5; i++) { ctx.moveTo(i * S * 0.15 - S * 0.05, S * 0.02); ctx.quadraticCurveTo(i * S * 0.15, -S * 0.02, i * S * 0.15 + S * 0.05, S * 0.02); }
  ctx.lineWidth = 1 * px; ctx.stroke();
  ctx.restore();
}

// ───────────────────────────── The chart ─────────────────────────────

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ onTap?: (world:{x:number,z:number}, loc:object|null, extra?:{crew?:object, wreck?:object}) => void }} opts
 * overlay.crew / overlay.wrecks may be arrays or functions returning arrays:
 *   crew:   [{ id, name, ship_name, x, z, heading, sailing, distress, online }]
 *   wrecks: [{ id, x, z, expires_at, dropped_by_name }]
 */
export function createSeaChart(canvas, opts = {}) {
  const ctx = canvas.getContext('2d');
  const parchment = ctx.createPattern(makeParchmentTile(512), 'repeat');
  const grain = ctx.createPattern(makeGrainTile(128), 'repeat');
  const islands = new Map(LOCATIONS.map((l) => [l.id, buildIsland(l)]));

  let W = 0, H = 0, dpr = 1;
  const cam = { x: worldMap.locations.find((l) => l.id === worldMap.home_outpost_id).x, z: 0, scale: 0.1 };
  cam.z = worldMap.locations.find((l) => l.id === worldMap.home_outpost_id).z;
  let minScale = 0.012;
  const maxScale = 0.9;
  let overlay = { ship: null, route: null, plot: null, highlight: null, crew: null, wrecks: null };
  let dirty = true, raf = 0, anim = null, pulseTimer = 0;

  // ── sizing
  function resize() {
    const r = canvas.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    W = Math.max(1, r.width); H = Math.max(1, r.height);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    minScale = Math.min(W, H) / (WORLD * 1.08);
    cam.scale = clamp(cam.scale, minScale, maxScale);
    invalidate();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);

  // ── coordinate helpers
  const toScreen = (x, z) => ({ x: (x - cam.x) * cam.scale + W / 2, y: (z - cam.z) * cam.scale + H / 2 });
  const toWorld = (sx, sy) => ({ x: cam.x + (sx - W / 2) / cam.scale, z: cam.z + (sy - H / 2) / cam.scale });
  function clampCam() {
    cam.scale = clamp(cam.scale, minScale, maxScale);
    const m = CELL * 2;
    cam.x = clamp(cam.x, -m, WORLD + m);
    cam.z = clamp(cam.z, -m, WORLD + m);
  }

  function invalidate() {
    dirty = true;
    if (!raf) raf = requestAnimationFrame(frame);
  }

  function frame(now) {
    raf = 0;
    if (anim) {
      const k = clamp((now - anim.t0) / anim.dur, 0, 1);
      const e = 1 - Math.pow(1 - k, 3);
      cam.scale = anim.s0 * Math.pow(anim.s1 / anim.s0, e);
      // keep the anchor world point fixed on screen
      cam.x = anim.ax - (anim.sx - W / 2) / cam.scale;
      cam.z = anim.az - (anim.sy - H / 2) / cam.scale;
      if (anim.cx1 != null) { cam.x = lerp(anim.cx0, anim.cx1, e); cam.z = lerp(anim.cz0, anim.cz1, e); }
      clampCam();
      if (k >= 1) anim = null;
      dirty = true;
    }
    if (inertia && !pointers.size) {
      cam.x -= inertia.vx * 16 / cam.scale; cam.z -= inertia.vy * 16 / cam.scale;
      inertia.vx *= 0.92; inertia.vy *= 0.92;
      clampCam();
      if (Math.hypot(inertia.vx, inertia.vy) < 0.02) inertia = null;
      dirty = true;
    }
    if (dirty) { dirty = false; draw(now); }
    // SOS rings pulse continuously (~30fps) while the chart is on screen
    const sos = canvas.offsetParent && (overlay.ship?.distressed || listOf(overlay.crew).some((c) => c.distress));
    if (anim || inertia) raf = requestAnimationFrame(frame);
    else if (sos && !pulseTimer) pulseTimer = setTimeout(() => { pulseTimer = 0; invalidate(); }, 33);
  }

  // ── drawing
  function worldTransform() {
    const s = cam.scale * dpr;
    ctx.setTransform(s, 0, 0, s, dpr * (W / 2 - cam.x * cam.scale), dpr * (H / 2 - cam.z * cam.scale));
  }
  const screenTransform = () => ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  function draw(now) {
    const t = Date.now();
    const px = 1 / cam.scale; // one CSS pixel in world units
    const view = { x0: cam.x - W / 2 * px, x1: cam.x + W / 2 * px, z0: cam.z - H / 2 * px, z1: cam.z + H / 2 * px };
    const inView = (x, z, r) => x + r > view.x0 && x - r < view.x1 && z + r > view.z0 && z - r < view.z1;

    // table beyond the chart edge
    screenTransform();
    ctx.fillStyle = '#2a1b10';
    ctx.fillRect(0, 0, W, H);

    // parchment (pattern anchored to world: 1 tile = 2600 units, giving 10×10 folded panels)
    worldTransform();
    const tileWorld = WORLD / 10;
    parchment.setTransform(new DOMMatrix().scale(tileWorld / 512));
    ctx.fillStyle = parchment;
    ctx.fillRect(0, 0, WORLD, WORLD);

    // region tints
    for (const reg of Object.values(REGIONS)) {
      const b = reg.bounds;
      const x0 = b.col[0] * CELL, z0 = b.row[0] * CELL, x1 = (b.col[1] + 1) * CELL, z1 = (b.row[1] + 1) * CELL;
      ctx.fillStyle = reg.chart_tint;
      ctx.fillRect(x0, z0, x1 - x0, z1 - z0);
    }

    // rhumb lines from the compass rose
    const rose = worldMap.decorations.find((d) => d.type === 'compass_rose');
    if (rose) {
      ctx.lineWidth = px * 0.9;
      for (let i = 0; i < 32; i++) {
        const a = (i / 32) * TAU;
        ctx.strokeStyle = i % 8 === 0 ? 'rgba(158, 27, 22, 0.16)' : i % 4 === 0 ? 'rgba(43, 29, 18, 0.13)' : 'rgba(43, 29, 18, 0.07)';
        ctx.beginPath(); ctx.moveTo(rose.x, rose.z); ctx.lineTo(rose.x + Math.sin(a) * WORLD * 1.5, rose.z - Math.cos(a) * WORLD * 1.5); ctx.stroke();
      }
    }

    // grid
    ctx.strokeStyle = 'rgba(80, 52, 28, 0.22)';
    ctx.lineWidth = px * 0.8;
    ctx.beginPath();
    for (let i = 0; i <= GRID; i++) { ctx.moveTo(i * CELL, 0); ctx.lineTo(i * CELL, WORLD); ctx.moveTo(0, i * CELL); ctx.lineTo(WORLD, i * CELL); }
    ctx.stroke();

    // sea monster sketches & compass rose
    for (const d of worldMap.decorations) {
      if (!inView(d.x, d.z, 1600)) continue;
      if (d.type === 'compass_rose') drawCompassRose(ctx, d.x, d.z, 640, px);
      else if (d.type === 'kraken_sketch') drawKraken(ctx, d.x, d.z, 1100, px);
      else if (d.type === 'sea_serpent_sketch') drawSerpent(ctx, d.x, d.z, 900, px, d.mirror);
    }

    // region names (far zoom)
    if (cam.scale < 0.11) {
      screenTransform();
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (const reg of Object.values(REGIONS)) {
        const b = reg.bounds;
        const p = toScreen(((b.col[0] + b.col[1] + 1) / 2) * CELL, ((b.row[0] + b.row[1] + 1) / 2) * CELL);
        const size = clamp(cam.scale * 900, 13, 30);
        ctx.font = `italic 600 ${size}px ${SERIF}`;
        ctx.fillStyle = reg.label_color; ctx.globalAlpha = 0.32;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(-0.08);
        ctx.fillText(reg.name.toUpperCase().split('').join(' '), 0, 0);
        ctx.restore();
        ctx.globalAlpha = 1;
      }
      worldTransform();
    }

    // islands
    const volcanoes = new Map(getAllVolcanoes(t).map((v) => [v.id, v]));
    const detail = cam.scale > 0.045;
    const fine = cam.scale > 0.11;
    for (const loc of LOCATIONS) {
      const R = loc.blueprint.radius + 200;
      if (!inView(loc.x, loc.z, R)) continue;
      const g = islands.get(loc.id);
      const pal = REGIONS[loc.region].palette;
      ctx.save();
      ctx.translate(loc.x, loc.z);
      // shoal wash
      ctx.fillStyle = 'rgba(95, 214, 200, 0.16)'; ctx.fill(g.shoalDeep);
      ctx.fillStyle = 'rgba(95, 214, 200, 0.28)'; ctx.fill(g.shoal);
      ctx.fillStyle = 'rgba(120, 222, 205, 0.42)'; ctx.fill(g.reefFlats);
      if (detail) {
        ctx.setLineDash([px * 1.2, px * 4]); ctx.lineCap = 'round';
        ctx.strokeStyle = 'rgba(43, 29, 18, 0.45)'; ctx.lineWidth = px * 1.3; ctx.stroke(g.reef);
        ctx.setLineDash([]);
        ctx.strokeStyle = 'rgba(107, 68, 35, 0.55)'; ctx.lineWidth = px * 0.8; ctx.stroke(g.hachure);
      }
      // land
      ctx.fillStyle = pal.sand; ctx.fill(g.coast);
      ctx.fillStyle = pal.grass; ctx.globalAlpha = 0.55; ctx.fill(g.inner); ctx.globalAlpha = 1;
      if (detail) {
        ctx.save(); ctx.clip(g.coast);
        ctx.strokeStyle = 'rgba(80, 50, 25, 0.45)'; ctx.lineWidth = px * 0.8; ctx.stroke(g.contours);
        ctx.strokeStyle = 'rgba(80, 50, 25, 0.35)'; ctx.stroke(g.inner);
        ctx.restore();
      }
      // lagoons
      ctx.fillStyle = 'rgba(120, 220, 205, 0.85)'; ctx.fill(g.lagoons);
      // double-stroked ink coastline
      ctx.strokeStyle = INK; ctx.lineJoin = 'round';
      ctx.lineWidth = px * (detail ? 2 : 1.3); ctx.stroke(g.coast); ctx.stroke(g.lagoonsInk);
      if (detail) { ctx.lineWidth = px * 0.7; ctx.stroke(g.outerInk); }
      // features
      if (detail) for (const f of loc.blueprint.features) if (f.from && f.to) drawSpan(ctx, f, px);
      if (fine) for (const f of loc.blueprint.features) drawFeature(ctx, f, px, loc, volcanoes.get(loc.id));
      else for (const f of loc.blueprint.features) if (f.type === 'caldera') drawFeature(ctx, f, px, loc, volcanoes.get(loc.id));
      ctx.restore();
    }

    // world events
    const events = getWorldEvents(t);
    for (const ev of events.active) {
      if (!inView(ev.x, ev.z, 600)) continue;
      ctx.save();
      const pulse = 0.5 + 0.5 * Math.sin(t / 500);
      ctx.strokeStyle = `rgba(158, 27, 22, ${0.4 + 0.4 * pulse})`; ctx.lineWidth = px * 2.4; ctx.setLineDash([px * 6, px * 5]);
      ctx.beginPath(); ctx.arc(ev.x, ev.z, 520, 0, TAU); ctx.stroke();
      ctx.restore();
    }

    // storm cell
    const storm = getStorm(t);
    if (inView(storm.x, storm.z, storm.radius)) {
      const gr = ctx.createRadialGradient(storm.x, storm.z, 0, storm.x, storm.z, storm.radius);
      gr.addColorStop(0, `rgba(36, 40, 52, ${0.5 * storm.intensity + 0.1})`);
      gr.addColorStop(0.7, `rgba(50, 56, 70, ${0.25 * storm.intensity})`);
      gr.addColorStop(1, 'rgba(50, 56, 70, 0)');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(storm.x, storm.z, storm.radius, 0, TAU); ctx.fill();
      // spiral hatch
      const rot = (t / 20000) % TAU;
      ctx.strokeStyle = 'rgba(25, 28, 38, 0.38)'; ctx.lineWidth = px * 1.1;
      for (let arm = 0; arm < 5; arm++) {
        ctx.beginPath();
        for (let k = 0; k <= 40; k++) {
          const f = k / 40, a = rot + arm * (TAU / 5) - f * 3.2, r = storm.radius * (0.12 + 0.85 * f);
          const x = storm.x + Math.cos(a) * r, z = storm.z + Math.sin(a) * r;
          k ? ctx.lineTo(x, z) : ctx.moveTo(x, z);
        }
        ctx.stroke();
      }
      // lightning flashes (deterministic flicker)
      const flash = hash01(Math.floor(t / 700), 0x5707) ;
      if (flash > 0.6) {
        const a = flash * TAU * 7, r = storm.radius * 0.5 * flash;
        const bx = storm.x + Math.cos(a) * r, bz = storm.z + Math.sin(a) * r, L = storm.radius * 0.25;
        ctx.beginPath(); ctx.moveTo(bx, bz - L); ctx.lineTo(bx - L * 0.15, bz - L * 0.1); ctx.lineTo(bx + L * 0.08, bz - L * 0.05); ctx.lineTo(bx - L * 0.1, bz + L * 0.5);
        ctx.strokeStyle = 'rgba(255, 244, 170, 0.95)'; ctx.lineWidth = px * 2.6; ctx.stroke();
      }
    }

    // world-edge burnt border
    const burn = 700;
    const edge = (x0, z0, x1, z1, gx0, gz0, gx1, gz1) => {
      const gg = ctx.createLinearGradient(gx0, gz0, gx1, gz1);
      gg.addColorStop(0, 'rgba(58, 30, 12, 0.75)'); gg.addColorStop(0.35, 'rgba(90, 50, 20, 0.25)'); gg.addColorStop(1, 'rgba(90, 50, 20, 0)');
      ctx.fillStyle = gg; ctx.fillRect(x0, z0, x1 - x0, z1 - z0);
    };
    edge(0, 0, WORLD, burn, 0, 0, 0, burn);
    edge(0, WORLD - burn, WORLD, WORLD, 0, WORLD, 0, WORLD - burn);
    edge(0, 0, burn, WORLD, 0, 0, burn, 0);
    edge(WORLD - burn, 0, WORLD, WORLD, WORLD, 0, WORLD - burn, 0);
    ctx.strokeStyle = INK; ctx.lineWidth = px * 3; ctx.strokeRect(0, 0, WORLD, WORLD);
    ctx.lineWidth = px * 1; ctx.strokeRect(-px * 6, -px * 6, WORLD + px * 12, WORLD + px * 12);

    // ─── screen-space layers ───
    screenTransform();
    drawWind(t, view);
    drawRoute();
    const placedBoxes = [];
    if (overlay.ship) { const sp = shipScreen(); placedBoxes.push({ x0: sp.x - 14, y0: sp.y - 18, x1: sp.x + 14, y1: sp.y + 18 }); }
    drawIcons(t, placedBoxes);
    drawEvents(events, placedBoxes);
    // reserve the crew and wreck markers (icon + name plate) so island labels never sit on them
    for (const c of listOf(overlay.crew)) {
      const p = toScreen(c.x, c.z);
      ctx.font = `700 11px ${SERIF}`;
      let hw = ctx.measureText(c.name || 'Crewmate').width / 2;
      if (c.ship_name) { ctx.font = `italic 10px ${SERIF}`; hw = Math.max(hw, ctx.measureText(c.ship_name).width / 2); }
      hw = Math.max(14, hw + 6);
      placedBoxes.push({ x0: p.x - hw, y0: p.y - 16, x1: p.x + hw, y1: p.y + 44 });
    }
    for (const wk of listOf(overlay.wrecks)) {
      const p = toScreen(wk.x, wk.z);
      placedBoxes.push({ x0: p.x - 32, y0: p.y - 16, x1: p.x + 32, y1: p.y + 30 });
    }
    drawLabels(placedBoxes);
    drawWrecks(t);
    drawCrew(t);
    drawShip(t);
    drawGridLabels();
    // fine grain + soft screen vignette
    ctx.fillStyle = grain; ctx.fillRect(0, 0, W, H);
    const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
    vg.addColorStop(0, 'rgba(40, 20, 5, 0)'); vg.addColorStop(1, 'rgba(40, 20, 5, 0.35)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  }

  function drawWind(t, view) {
    const step = cam.scale > 0.08 ? CELL : cam.scale > 0.04 ? CELL * 2 : CELL * 4;
    const k = clamp(cam.scale * 14, 0.55, 1); // shrink arrows when zoomed far out
    const storm = getStorm(t);
    const x0 = Math.floor(Math.max(0, view.x0) / step) * step + step / 2;
    const z0 = Math.floor(Math.max(0, view.z0) / step) * step + step / 2;
    ctx.lineCap = 'round';
    for (let x = x0; x < Math.min(WORLD, view.x1); x += step) {
      for (let z = z0; z < Math.min(WORLD, view.z1); z += step) {
        // keep arrows off land
        if (LOCATIONS.some((l) => Math.abs(l.x - x) < 700 && Math.abs(l.z - z) < 700 && dist(l.x, l.z, x, z) < l.blueprint.radius + 260)) continue;
        const w = getWind(x, z, t, storm);
        const p = toScreen(x, z);
        const len = (10 + w.strength * 16) * k;
        const dx = Math.sin(w.heading), dy = -Math.cos(w.heading);
        const hx = p.x + dx * len / 2, hy = p.y + dy * len / 2, tx = p.x - dx * len / 2, ty = p.y - dy * len / 2;
        ctx.strokeStyle = w.storm > 0.2 ? 'rgba(30, 34, 48, 0.75)' : 'rgba(43, 29, 18, 0.42)';
        ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(hx, hy);
        ctx.moveTo(hx, hy); ctx.lineTo(hx - dx * 6 + dy * 4, hy - dy * 6 - dx * 4);
        ctx.moveTo(hx, hy); ctx.lineTo(hx - dx * 6 - dy * 4, hy - dy * 6 + dx * 4);
        // fletching ticks by strength
        const ticks = 1 + Math.round(w.strength * 2);
        for (let k = 0; k < ticks; k++) {
          const bx = tx + dx * k * 3.5, by = ty + dy * k * 3.5;
          ctx.moveTo(bx, by); ctx.lineTo(bx - dx * 3 + dy * 4, by - dy * 3 - dx * 4);
        }
        ctx.stroke();
      }
    }
  }

  function drawX(p, size, color = ROUTE_RED) {
    ctx.save();
    ctx.strokeStyle = color; ctx.lineCap = 'round'; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(p.x - size, p.y - size); ctx.lineTo(p.x + size, p.y + size); ctx.moveTo(p.x + size, p.y - size); ctx.lineTo(p.x - size, p.y + size); ctx.stroke();
    ctx.setLineDash([3, 4]); ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(p.x, p.y, size * 1.9, 0, TAU); ctx.stroke();
    ctx.restore();
  }

  function drawPolyline(points, { color = ROUTE_RED, dash = [10, 7], width = 2.6, alpha = 1 } = {}) {
    if (!points || points.length < 2) return;
    ctx.save();
    ctx.globalAlpha = alpha; ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash); ctx.lineCap = 'round';
    ctx.beginPath();
    points.forEach((pt, i) => { const p = toScreen(pt.x, pt.z); i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y); });
    ctx.stroke();
    ctx.restore();
  }

  function drawRoute() {
    const r = overlay.route;
    if (r?.points?.length) {
      // sailed portion faint & solid, remainder dashed red ink
      if (r.travelled?.length > 1) drawPolyline(r.travelled, { dash: [], width: 2, alpha: 0.35, color: INK });
      drawPolyline(r.points, {});
      r.points.slice(1, -1).forEach((pt) => {
        const p = toScreen(pt.x, pt.z);
        ctx.beginPath(); ctx.arc(p.x, p.y, 4.5, 0, TAU); ctx.fillStyle = PARCHMENT; ctx.fill(); ctx.strokeStyle = ROUTE_RED; ctx.lineWidth = 2; ctx.stroke();
      });
      const end = r.points[r.points.length - 1];
      drawX(toScreen(end.x, end.z), 9);
    }
    const pl = overlay.plot;
    if (pl?.points?.length) {
      drawPolyline(pl.points, { alpha: 0.85, dash: [6, 6], width: 2.2 });
      pl.points.slice(1).forEach((pt, i) => {
        const p = toScreen(pt.x, pt.z);
        const last = i === pl.points.length - 2;
        if (last) drawX(p, 9);
        else {
          ctx.beginPath(); ctx.arc(p.x, p.y, 8, 0, TAU); ctx.fillStyle = PARCHMENT; ctx.fill(); ctx.strokeStyle = ROUTE_RED; ctx.lineWidth = 2; ctx.stroke();
          ctx.fillStyle = ROUTE_RED; ctx.font = `700 10px ${SERIF}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(i + 1), p.x, p.y + 0.5);
        }
      });
    }
  }

  function iconSize() { return clamp(cam.scale * 180, 14, 30); }

  function drawIcons(t, boxes) {
    const s = iconSize();
    for (const loc of LOCATIONS) {
      if (!ICON_TYPES.has(loc.type)) continue;
      const rule = LABEL_RULES[loc.type];
      if (cam.scale < rule.min * 0.6 && loc.type !== 'guild_hideout' && loc.type !== 'outpost') continue;
      const p = toScreen(loc.x, loc.z);
      if (p.x < -40 || p.y < -40 || p.x > W + 40 || p.y > H + 40) continue;
      ctx.save(); ctx.translate(p.x, p.y);
      const hl = overlay.highlight === loc.id;
      if (hl) { ctx.beginPath(); ctx.arc(0, 0, s * 0.8, 0, TAU); ctx.fillStyle = 'rgba(201, 162, 39, 0.35)'; ctx.fill(); }
      drawLocationIcon(ctx, loc, s * (loc.type === 'guild_hideout' ? 1.3 : 1), t);
      ctx.restore();
      boxes.push({ x0: p.x - s / 2, y0: p.y - s / 2, x1: p.x + s / 2, y1: p.y + s / 2 });
    }
  }

  function drawEvents(events, boxes) {
    for (const ev of events.active) {
      const p = toScreen(ev.x, ev.z);
      if (p.x < -60 || p.y < -60 || p.x > W + 60 || p.y > H + 60) continue;
      ctx.save(); ctx.translate(p.x, p.y - 24);
      ctx.beginPath(); ctx.moveTo(0, 10); ctx.lineTo(-9, -4); ctx.arc(0, -6, 9.5, Math.PI * 0.85, Math.PI * 0.15); ctx.closePath();
      ctx.fillStyle = ROUTE_RED; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.fillStyle = PARCHMENT; ctx.font = `700 11px ${SERIF}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('!', 0, -6);
      ctx.restore();
      boxes.push({ x0: p.x - 10, y0: p.y - 40, x1: p.x + 10, y1: p.y - 14 });
    }
  }

  /** Greedy label placement: try 8 anchor offsets, skip if every slot collides. */
  function drawLabels(boxes) {
    const cands = [];
    for (const loc of LOCATIONS) {
      const rule = LABEL_RULES[loc.type] || LABEL_RULES.small_island;
      if (cam.scale < rule.min) continue;
      const p = toScreen(loc.x, loc.z);
      if (p.x < -120 || p.y < -60 || p.x > W + 120 || p.y > H + 60) continue;
      cands.push({ loc, rule, p });
    }
    cands.sort((a, b) => a.rule.prio - b.rule.prio);
    ctx.textBaseline = 'middle';
    for (const { loc, rule, p } of cands) {
      const size = rule.size * clamp(0.85 + cam.scale * 1.2, 0.85, 1.25);
      ctx.font = `${rule.caps ? '700' : 'italic 600'} ${size}px ${SERIF}`;
      const text = rule.caps ? loc.name.toUpperCase() : loc.name;
      const tw = ctx.measureText(text).width, th = size * 1.15;
      const rpx = Math.max(loc.blueprint.radius * cam.scale, ICON_TYPES.has(loc.type) ? iconSize() / 2 : 4);
      const gap = rpx + 6;
      const slots = [
        [0, gap + th / 2], [0, -gap - th / 2], [gap + tw / 2, 0], [-gap - tw / 2, 0],
        [gap * 0.8 + tw / 2, gap * 0.8], [-gap * 0.8 - tw / 2, gap * 0.8], [gap * 0.8 + tw / 2, -gap * 0.8], [-gap * 0.8 - tw / 2, -gap * 0.8],
      ];
      let placed = null;
      for (const [ox, oy] of slots) {
        const b = { x0: p.x + ox - tw / 2 - 2, y0: p.y + oy - th / 2, x1: p.x + ox + tw / 2 + 2, y1: p.y + oy + th / 2 };
        if (!boxes.some((o) => b.x0 < o.x1 && b.x1 > o.x0 && b.y0 < o.y1 && b.y1 > o.y0)) { placed = { b, x: p.x + ox, y: p.y + oy }; break; }
      }
      if (!placed) continue;
      boxes.push(placed.b);
      ctx.textAlign = 'center';
      ctx.lineWidth = 3.2; ctx.strokeStyle = 'rgba(238, 222, 182, 0.85)'; ctx.lineJoin = 'round';
      ctx.strokeText(text, placed.x, placed.y);
      ctx.fillStyle = loc.type === 'guild_hideout' ? '#6e0f0b' : INK;
      ctx.fillText(text, placed.x, placed.y);
    }
  }

  /**
   * Screen position of the ship icon. When moored, the icon is pushed out along the dock's side of
   * the island (centre -> dock direction) so it never sits on top of the island icon or its label;
   * a dotted mooring line joins it back to the true berth.
   */
  function shipScreen() {
    const sh = overlay.ship;
    const p = toScreen(sh.x, sh.z);
    const loc = sh.docked_at && worldMap.locations.find((l) => l.id === sh.docked_at);
    if (!loc) return { ...p, berth: null };
    const c = toScreen(loc.x, loc.z);
    let dx = sh.x - loc.x, dz = sh.z - loc.z;
    const dock = loc.blueprint.features.find((f) => f.type === 'dock');
    if (dock) { dx = dock.dx; dz = dock.dz; }
    const len = Math.hypot(dx, dz) || 1;
    const minPx = (loc.blueprint.radius || 250) * cam.scale + 26;
    const cur = Math.hypot(p.x - c.x, p.y - c.y);
    if (cur >= minPx) return { ...p, berth: null };
    return { x: c.x + (dx / len) * minPx, y: c.y + (dz / len) * minPx, berth: p };
  }

  const listOf = (v) => (typeof v === 'function' ? v() : v) || [];

  function drawCrew(t) {
    for (const c of listOf(overlay.crew)) {
      const p = toScreen(c.x, c.z);
      if (p.x < -40 || p.y < -40 || p.x > W + 40 || p.y > H + 40) continue;
      if (c.distress) {
        // pulsing amber Distress SOS rings
        for (let k = 0; k < 2; k++) {
          const ph = ((t / 1400) + k * 0.5) % 1;
          ctx.beginPath(); ctx.arc(p.x, p.y, 14 + ph * 26, 0, TAU);
          ctx.strokeStyle = `rgba(232, 150, 20, ${0.9 * (1 - ph)})`; ctx.lineWidth = 2.5; ctx.stroke();
        }
      }
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(c.heading || 0);
      if (c.sailing) {
        ctx.strokeStyle = 'rgba(43, 29, 18, 0.4)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(-3, 8); ctx.lineTo(-8, 20); ctx.moveTo(3, 8); ctx.lineTo(8, 20); ctx.stroke();
      }
      ctx.beginPath(); ctx.moveTo(0, -12); ctx.quadraticCurveTo(6.5, -5, 5.5, 8); ctx.lineTo(-5.5, 8); ctx.quadraticCurveTo(-6.5, -5, 0, -12); ctx.closePath();
      ctx.fillStyle = c.distress ? '#c8791a' : '#2f5d6b'; ctx.globalAlpha = c.online === false ? 0.6 : 1; ctx.fill();
      ctx.strokeStyle = INK; ctx.lineWidth = 1.3; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-7, -2); ctx.quadraticCurveTo(0, -7, 7, -2); ctx.lineTo(7, 0.5); ctx.quadraticCurveTo(0, -4, -7, 0.5); ctx.closePath();
      ctx.fillStyle = '#efe3c4'; ctx.fill(); ctx.lineWidth = 0.8; ctx.stroke();
      ctx.restore(); ctx.globalAlpha = 1;
      // name plate
      const top = c.name || 'Crewmate';
      const sub = c.distress ? 'SOS' : (c.ship_name || '');
      ctx.font = `700 11px ${SERIF}`; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      const wTop = ctx.measureText(top).width;
      ctx.font = `italic 10px ${SERIF}`;
      const wSub = sub ? ctx.measureText(sub).width : 0;
      const bw = Math.max(wTop, wSub) + 10, bh = sub ? 27 : 15, by = p.y + 16;
      ctx.fillStyle = 'rgba(244, 234, 210, 0.88)'; ctx.fillRect(p.x - bw / 2, by, bw, bh);
      ctx.strokeStyle = c.distress ? 'rgba(200, 110, 10, 0.9)' : 'rgba(43, 29, 18, 0.5)'; ctx.lineWidth = 1; ctx.strokeRect(p.x - bw / 2, by, bw, bh);
      ctx.fillStyle = INK; ctx.font = `700 11px ${SERIF}`; ctx.fillText(top, p.x, by + 2);
      if (sub) { ctx.fillStyle = c.distress ? '#a85a00' : 'rgba(43, 29, 18, 0.8)'; ctx.font = `italic 10px ${SERIF}`; ctx.fillText(sub, p.x, by + 15); }
    }
  }

  function drawWrecks(t) {
    const now = Date.now();
    for (const wk of listOf(overlay.wrecks)) {
      const p = toScreen(wk.x, wk.z);
      if (p.x < -30 || p.y < -30 || p.x > W + 30 || p.y > H + 30) continue;
      const bob = Math.sin(t / 700 + (wk.x % 7)) * 1.5;
      ctx.save(); ctx.translate(p.x, p.y + bob); ctx.rotate(0.35);
      ctx.fillStyle = '#7a5530'; ctx.strokeStyle = INK; ctx.lineWidth = 1.1;
      ctx.fillRect(-9, -2.5, 18, 5); ctx.strokeRect(-9, -2.5, 18, 5);
      ctx.rotate(-0.9); ctx.fillRect(-6, -2, 12, 4); ctx.strokeRect(-6, -2, 12, 4);
      ctx.restore();
      ctx.beginPath(); ctx.arc(p.x, p.y, 13, 0, TAU); ctx.setLineDash([3, 3]);
      ctx.strokeStyle = 'rgba(176, 141, 60, 0.85)'; ctx.lineWidth = 1.4; ctx.stroke(); ctx.setLineDash([]);
      const left = Math.max(0, new Date(wk.expires_at).getTime() - now);
      const m = Math.floor(left / 60000), h = Math.floor(m / 60);
      const label = `Wreck · ${h ? `${h}h ${m % 60}m` : `${m}m`}`;
      ctx.font = `italic 10px ${SERIF}`; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.fillStyle = 'rgba(43, 29, 18, 0.85)'; ctx.fillText(label, p.x, p.y + 15);
    }
  }

  function drawShip(t) {
    const sh = overlay.ship;
    if (!sh) return;
    const p = shipScreen();
    if (p.berth) {
      ctx.save(); ctx.setLineDash([2, 3]); ctx.strokeStyle = 'rgba(43, 29, 18, 0.7)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(p.berth.x, p.berth.y); ctx.lineTo(p.x, p.y); ctx.stroke(); ctx.restore();
    }
    const wob = (sh.wobbleDeg || 0) * Math.PI / 180 * Math.sin(t / 900);
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate((sh.heading || 0) + wob);
    if (sh.sailing) {
      ctx.strokeStyle = 'rgba(43, 29, 18, 0.45)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(-4, 10); ctx.lineTo(-10, 26); ctx.moveTo(4, 10); ctx.lineTo(10, 26); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(0, -15); ctx.quadraticCurveTo(8, -6, 7, 10); ctx.lineTo(-7, 10); ctx.quadraticCurveTo(-8, -6, 0, -15); ctx.closePath();
    ctx.fillStyle = sh.distressed ? '#8b0f14' : '#6b4423'; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-9, -2); ctx.quadraticCurveTo(0, -8, 9, -2); ctx.lineTo(9, 1); ctx.quadraticCurveTo(0, -4, -9, 1); ctx.closePath();
    ctx.fillStyle = '#f4ead2'; ctx.fill(); ctx.lineWidth = 1; ctx.stroke();
    ctx.restore();
    if (sh.distressed) {
      const pulse = 0.5 + 0.5 * Math.sin(t / 250);
      ctx.beginPath(); ctx.arc(p.x, p.y, 20 + pulse * 8, 0, TAU); ctx.strokeStyle = `rgba(200, 20, 20, ${0.8 - pulse * 0.5})`; ctx.lineWidth = 2; ctx.stroke();
    }
  }

  function drawGridLabels() {
    const band = 18;
    ctx.fillStyle = 'rgba(38, 24, 12, 0.82)';
    ctx.fillRect(0, 0, W, band); ctx.fillRect(0, band, band + 4, H - band);
    ctx.fillStyle = '#e9d6a8'; ctx.font = `700 10.5px ${SERIF}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const every = cam.scale < 0.02 ? 2 : 1;
    for (let i = 0; i < GRID; i += every) {
      const sx = toScreen((i + 0.5) * CELL, 0).x;
      if (sx > band && sx < W) ctx.fillText(LETTERS[i], sx, band / 2 + 1);
      const sy = toScreen(0, (i + 0.5) * CELL).y;
      if (sy > band && sy < H) ctx.fillText(String(i + 1), (band + 4) / 2, sy);
    }
    // corner brass dot
    ctx.beginPath(); ctx.arc((band + 4) / 2, band / 2, 4, 0, TAU); ctx.fillStyle = '#b08d3c'; ctx.fill();
  }

  // ── input: pan, pinch, wheel, tap, inertia
  const pointers = new Map();
  let gesture = null, inertia = null, lastMove = null;

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    inertia = null; anim = null;
    if (pointers.size === 1) gesture = { kind: 'pan', moved: false, sx: e.offsetX, sy: e.offsetY, t0: performance.now() };
    else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      gesture = { kind: 'pinch', moved: true, d0: Math.hypot(b.x - a.x, b.y - a.y), s0: cam.scale, mid: toWorld((a.x + b.x) / 2, (a.y + b.y) / 2) };
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    const prev = pointers.get(e.pointerId);
    const cur = { x: e.offsetX, y: e.offsetY };
    pointers.set(e.pointerId, cur);
    if (!gesture) return;
    if (gesture.kind === 'pan' && pointers.size === 1) {
      const dx = cur.x - prev.x, dy = cur.y - prev.y;
      if (Math.hypot(cur.x - gesture.sx, cur.y - gesture.sy) > 6) gesture.moved = true;
      if (gesture.moved) {
        cam.x -= dx / cam.scale; cam.z -= dy / cam.scale; clampCam();
        lastMove = { vx: dx, vy: dy, t: performance.now() };
        invalidate();
      }
    } else if (gesture.kind === 'pinch' && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      cam.scale = clamp(gesture.s0 * (d / gesture.d0), minScale, maxScale);
      cam.x = gesture.mid.x - (mx - W / 2) / cam.scale;
      cam.z = gesture.mid.z - (my - H / 2) / cam.scale;
      clampCam(); invalidate();
    }
  });
  const end = (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (gesture?.kind === 'pan' && !gesture.moved && e.type === 'pointerup') handleTap(e.offsetX, e.offsetY);
    if (gesture?.kind === 'pan' && gesture.moved && lastMove && performance.now() - lastMove.t < 60) {
      inertia = { vx: lastMove.vx / 16, vy: lastMove.vy / 16 };
      invalidate();
    }
    if (pointers.size === 1) {
      const [p] = [...pointers.values()];
      gesture = { kind: 'pan', moved: true, sx: p.x, sy: p.y };
    } else if (!pointers.size) gesture = null;
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    zoomAt(e.offsetX, e.offsetY, Math.exp(-e.deltaY * 0.0015), 0);
  }, { passive: false });
  // iOS Safari: suppress its own pinch-zoom gesture on the page
  canvas.addEventListener('gesturestart', (e) => e.preventDefault());

  function handleTap(sx, sy) {
    const w = toWorld(sx, sy);
    const tol = 22 / cam.scale;
    let hit = null, best = Infinity;
    for (const loc of LOCATIONS) {
      const d = dist(w.x, w.z, loc.x, loc.z);
      const r = Math.max(loc.blueprint.radius, tol);
      if (d < r && d < best) { hit = loc; best = d; }
    }
    // crewmates and wrecks take priority over islands (screen-space hit test)
    let extra = null, bestPx = 26;
    for (const c of listOf(overlay.crew)) {
      const p = toScreen(c.x, c.z), d = Math.hypot(p.x - sx, p.y - sy);
      if (d < bestPx) { bestPx = d; extra = { crew: c }; }
    }
    for (const wk of listOf(overlay.wrecks)) {
      const p = toScreen(wk.x, wk.z), d = Math.hypot(p.x - sx, p.y - sy);
      if (d < bestPx) { bestPx = d; extra = { wreck: wk }; }
    }
    if (extra) { opts.onTap?.(w, null, extra); return; }
    opts.onTap?.(w, hit);
  }

  function zoomAt(sx, sy, factor, dur = 220) {
    const anchor = toWorld(sx, sy);
    const target = clamp(cam.scale * factor, minScale, maxScale);
    if (!dur) {
      cam.scale = target; cam.x = anchor.x - (sx - W / 2) / cam.scale; cam.z = anchor.z - (sy - H / 2) / cam.scale;
      clampCam(); invalidate(); return;
    }
    anim = { t0: performance.now(), dur, s0: cam.scale, s1: target, ax: anchor.x, az: anchor.z, sx, sy };
    invalidate();
  }

  // periodic refresh for the live ship, storm drift and lantern glow
  const timer = setInterval(invalidate, 1000);
  resize();

  return {
    invalidate,
    setOverlay(o) { overlay = { ...overlay, ...o }; invalidate(); },
    zoomIn: () => zoomAt(W / 2, H / 2, 1.6),
    zoomOut: () => zoomAt(W / 2, H / 2, 1 / 1.6),
    centerOn(x, z, scale = cam.scale) {
      anim = { t0: performance.now(), dur: 350, s0: cam.scale, s1: clamp(scale, minScale, maxScale), ax: 0, az: 0, sx: W / 2, sy: H / 2, cx0: cam.x, cz0: cam.z, cx1: x, cz1: z };
      invalidate();
    },
    getCamera: () => ({ ...cam }),
    destroy() { clearInterval(timer); ro.disconnect(); cancelAnimationFrame(raf); },
  };
}
