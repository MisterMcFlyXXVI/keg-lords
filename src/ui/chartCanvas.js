// Interactive parchment Sea Chart (HTML5 Canvas 2D).
// Draws every location's real `coastline` blueprint, A-Z / 1-26 grid, region
// tints, live wind, the roaming storm, eruptions, world events, routes and the
// ship. Handles touch pan / pinch-zoom / tap, and multi-waypoint plotting.

import world from '../data/worldMap.json';
import { getState } from '../core/state.js';
import { stormAt, windAt, volcanoes, eruptionState, worldEvents } from '../core/weather.js';
import { snapWaypoint, locationsById, positionAt, landCrossings } from '../core/navigation.js';
import { currentPosition } from '../core/voyageEngine.js';

const W_WORLD = world.width;
const SQ = world.square_size;
const TAU = Math.PI * 2;
const INK = '#3b2a1a';
const INK_SOFT = 'rgba(59,42,26,0.55)';
const REGION_IDS = Object.keys(world.regions);

function regionOfSquare(col, row) {
  if (col >= 20) return 'cinder_reach';
  if (col <= 8) return 'verdant_shallows';
  return row <= 11 ? 'elder_isles' : 'thornwilds';
}

function makeParchment() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#e8d6ab';
  g.fillRect(0, 0, 256, 256);
  const img = g.getImageData(0, 0, 256, 256);
  let seed = 1337;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rnd() - 0.5) * 22;
    img.data[i] += n; img.data[i + 1] += n * 0.9; img.data[i + 2] += n * 0.7;
  }
  g.putImageData(img, 0, 0);
  // fibres
  g.strokeStyle = 'rgba(120,90,50,0.07)';
  for (let i = 0; i < 70; i++) {
    g.beginPath();
    const x = rnd() * 256, y = rnd() * 256;
    g.moveTo(x, y);
    g.lineTo(x + (rnd() - 0.5) * 60, y + (rnd() - 0.5) * 12);
    g.stroke();
  }
  return c;
}

function pathFrom(points) {
  const p = new Path2D();
  points.forEach(([x, z], i) => (i ? p.lineTo(x, z) : p.moveTo(x, z)));
  p.closePath();
  return p;
}

export function createChart(canvas, { onInspect, onWaypointsChange } = {}) {
  const ctx = canvas.getContext('2d');
  const parchment = ctx.createPattern(makeParchment(), 'repeat');
  const geom = new Map(world.locations.map((l) => [l.id, {
    coast: pathFrom(l.blueprint.coastline),
    inner: l.blueprint.inner_waters.map((w) => ({ kind: w.kind, path: pathFrom(w.points) })),
  }]));

  let W = 0, H = 0, dpr = 1;
  const cam = { x: W_WORLD / 2, z: W_WORLD / 2, s: 0.02 };
  let minScale = 0.005;
  const maxScale = 0.3;
  let dirty = true;
  let plotMode = false;
  let plotted = []; // waypoints after the ship's current position
  let selectedId = null;
  const insets = { top: 0 }; // canvas already sits below the safe-area top bar

  // ---------- camera ----------
  const toScreen = (x, z) => [(x - cam.x) * cam.s + W / 2, (z - cam.z) * cam.s + H / 2];
  const toWorld = (sx, sy) => [(sx - W / 2) / cam.s + cam.x, (sy - H / 2) / cam.s + cam.z];
  function clampCam() {
    cam.s = Math.max(minScale, Math.min(maxScale, cam.s));
    const pad = 2000;
    cam.x = Math.max(-pad, Math.min(W_WORLD + pad, cam.x));
    cam.z = Math.max(-pad, Math.min(W_WORLD + pad, cam.z));
  }
  function zoomAt(sx, sy, factor) {
    const [wx, wz] = toWorld(sx, sy);
    cam.s *= factor;
    clampCam();
    const [nx, nz] = toWorld(sx, sy);
    cam.x += wx - nx;
    cam.z += wz - nz;
    clampCam();
    dirty = true;
  }

  function resize() {
    const r = canvas.getBoundingClientRect();
    dpr = Math.min(3, window.devicePixelRatio || 1);
    W = r.width; H = r.height;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    const first = minScale === 0.005;
    minScale = (Math.min(W, H) / W_WORLD) * 0.85;
    if (first) {
      const home = locationsById[getState().guild.home_outpost_id];
      cam.s = Math.max(minScale, (Math.min(W, H) / (SQ * 7)));
      const p = currentPosition(getState());
      cam.x = p?.x ?? home.x; cam.z = p?.z ?? home.z;
    }
    clampCam();
    dirty = true;
  }

  // ---------- input ----------
  const pointers = new Map();
  let gesture = null; // { startX, startY, moved, multi, t, lastDist, lastMid }
  let lastTap = 0;

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) gesture = { startX: e.clientX, startY: e.clientY, moved: 0, multi: false, t: performance.now() };
    else if (gesture) { gesture.multi = true; gesture.lastDist = null; }
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p || !gesture) return;
    const rect = canvas.getBoundingClientRect();
    if (pointers.size === 1) {
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      gesture.moved += Math.hypot(dx, dy);
      if (gesture.moved > 6) { cam.x -= dx / cam.s; cam.z -= dy / cam.s; clampCam(); dirty = true; }
    }
    p.x = e.clientX; p.y = e.clientY;
    if (pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2 - rect.left, y: (a.y + b.y) / 2 - rect.top };
      if (gesture.lastDist) {
        cam.x -= (mid.x - gesture.lastMid.x) / cam.s;
        cam.z -= (mid.y - gesture.lastMid.y) / cam.s;
        zoomAt(mid.x, mid.y, dist / gesture.lastDist);
      }
      gesture.lastDist = dist;
      gesture.lastMid = mid;
      gesture.moved += 100;
    }
  });
  const end = (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (pointers.size === 0 && gesture) {
      const g = gesture;
      gesture = null;
      if (!g.multi && g.moved < 10 && performance.now() - g.t < 500 && e.type === 'pointerup') {
        const rect = canvas.getBoundingClientRect();
        handleTap(e.clientX - rect.left, e.clientY - rect.top);
      }
    } else if (pointers.size === 1 && gesture) {
      gesture.lastDist = null;
    }
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    zoomAt(e.clientX - rect.left, e.clientY - rect.top, Math.exp(-e.deltaY * 0.0015));
  }, { passive: false });
  // block iOS Safari's native pinch-zoom of the page
  ['gesturestart', 'gesturechange'].forEach((t) => canvas.addEventListener(t, (e) => e.preventDefault()));

  function hitLocation(sx, sy) {
    const [wx, wz] = toWorld(sx, sy);
    let best = null, bestD = Infinity;
    for (const l of world.locations) {
      const d = Math.hypot(wx - l.x, wz - l.z);
      const reach = Math.max(l.radius * 1.1, 24 / cam.s);
      if (d < reach && d < bestD) { best = l; bestD = d; }
    }
    return best;
  }

  function handleTap(sx, sy) {
    const now = performance.now();
    const isDouble = now - lastTap < 300;
    lastTap = now;
    if (plotMode) {
      const [wx, wz] = toWorld(sx, sy);
      const wp = snapWaypoint(wx, wz, Math.max(120, 22 / cam.s));
      const prev = plotted[plotted.length - 1];
      if (prev && Math.hypot(prev.x - wp.x, prev.z - wp.z) < 1) return;
      plotted.push(wp);
      dirty = true;
      onWaypointsChange?.(getWaypoints());
      return;
    }
    if (isDouble) { zoomAt(sx, sy, 1.8); return; }
    const loc = hitLocation(sx, sy);
    selectedId = loc?.id ?? null;
    dirty = true;
    onInspect?.(loc ?? null);
  }

  // ---------- waypoints ----------
  function origin() {
    const s = getState();
    const p = currentPosition(s);
    return { x: Math.round(p.x), z: Math.round(p.z), location_id: s.captain.at_location ?? null };
  }
  function getWaypoints() {
    return plotted.length ? [origin(), ...plotted] : [];
  }

  // ---------- drawing ----------
  function drawRegions() {
    for (let c = 0; c < 26; c++) {
      for (let r = 0; r < 26; r++) {
        const [x, y] = toScreen(c * SQ, r * SQ);
        const sz = SQ * cam.s;
        if (x > W || y > H || x + sz < 0 || y + sz < 0) continue;
        ctx.fillStyle = world.regions[regionOfSquare(c, r)].palette.tint;
        ctx.fillRect(x, y, sz + 0.5, sz + 0.5);
      }
    }
  }

  function drawGrid() {
    const sz = SQ * cam.s;
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(80,55,30,0.22)';
    ctx.beginPath();
    for (let i = 0; i <= 26; i++) {
      const [x] = toScreen(i * SQ, 0);
      const [, y] = toScreen(0, i * SQ);
      const [, y0] = toScreen(0, 0); const [, y1] = toScreen(0, W_WORLD);
      const [x0] = toScreen(0, 0); const [x1] = toScreen(W_WORLD, 0);
      ctx.moveTo(x, y0); ctx.lineTo(x, y1);
      ctx.moveTo(x0, y); ctx.lineTo(x1, y);
    }
    ctx.stroke();
    // border
    const [bx, by] = toScreen(0, 0);
    ctx.lineWidth = 3;
    ctx.strokeStyle = INK_SOFT;
    ctx.strokeRect(bx, by, W_WORLD * cam.s, W_WORLD * cam.s);

    // faint in-square labels when zoomed in
    if (sz > 140) {
      ctx.fillStyle = 'rgba(80,55,30,0.28)';
      ctx.font = `600 11px "Courier New", monospace`;
      ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      for (let c = 0; c < 26; c++) for (let r = 0; r < 26; r++) {
        const [x, y] = toScreen(c * SQ, r * SQ);
        if (x < -sz || y < -sz || x > W || y > H) continue;
        ctx.fillText(`${world.columns[c]}-${r + 1}`, x + 4, y + 4);
      }
    }

    // rulers pinned to the top and left edges
    const top = insets.top + 0;
    ctx.fillStyle = 'rgba(232,214,171,0.88)';
    ctx.fillRect(0, top, W, 18);
    ctx.fillRect(0, top, 20, H);
    ctx.fillStyle = INK;
    ctx.font = '700 11px Georgia, serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const step = sz < 18 ? 2 : 1;
    for (let c = 0; c < 26; c += step) {
      const [x] = toScreen(c * SQ + SQ / 2, 0);
      if (x > 20 && x < W) ctx.fillText(world.columns[c], x, top + 9);
    }
    for (let r = 0; r < 26; r += step) {
      const [, y] = toScreen(0, r * SQ + SQ / 2);
      if (y > top + 18 && y < H) ctx.fillText(String(r + 1), 10, y);
    }
  }

  function drawStorm(t) {
    const s = stormAt(t);
    const [x, y] = toScreen(s.x, s.z);
    const r = s.radius * cam.s;
    const g = ctx.createRadialGradient(x, y, r * 0.1, x, y, r * 1.15);
    g.addColorStop(0, 'rgba(40,45,60,0.55)');
    g.addColorStop(0.7, 'rgba(50,55,75,0.35)');
    g.addColorStop(1, 'rgba(50,55,75,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r * 1.15, 0, TAU); ctx.fill();
    // swirl bands
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((t / 4000) % TAU);
    ctx.strokeStyle = 'rgba(230,235,255,0.25)';
    ctx.lineWidth = Math.max(1, r * 0.03);
    for (let k = 0; k < 3; k++) {
      ctx.beginPath();
      ctx.arc(0, 0, r * (0.35 + k * 0.22), k * 2, k * 2 + 2.2);
      ctx.stroke();
    }
    ctx.restore();
    // lightning flicker
    if (Math.floor(t / 180) % 23 === 0) {
      ctx.strokeStyle = 'rgba(255,250,200,0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      let lx = x + r * 0.2, ly = y - r * 0.5;
      ctx.moveTo(lx, ly);
      for (let i = 0; i < 4; i++) { lx += (i % 2 ? -1 : 1) * r * 0.1; ly += r * 0.22; ctx.lineTo(lx, ly); }
      ctx.stroke();
    }
    if (r > 30) {
      ctx.fillStyle = 'rgba(240,240,255,0.9)';
      ctx.font = 'italic 700 12px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillText('Storm', x, y);
    }
  }

  function drawWind(t) {
    const spacingPx = 110;
    const stepW = Math.max(SQ, Math.ceil(spacingPx / cam.s / SQ) * SQ);
    const [x0w, z0w] = toWorld(0, 0);
    const [x1w, z1w] = toWorld(W, H);
    ctx.strokeStyle = 'rgba(40,70,90,0.38)';
    ctx.fillStyle = 'rgba(40,70,90,0.38)';
    ctx.lineWidth = 1.5;
    for (let wx = Math.floor(Math.max(0, x0w) / stepW) * stepW + stepW / 2; wx < Math.min(W_WORLD, x1w); wx += stepW) {
      for (let wz = Math.floor(Math.max(0, z0w) / stepW) * stepW + stepW / 2; wz < Math.min(W_WORLD, z1w); wz += stepW) {
        const w = windAt(t, wx, wz);
        const [sx, sy] = toScreen(wx, wz);
        const len = 14 + 16 * w.strength;
        const dx = Math.sin(w.dir), dy = -Math.cos(w.dir);
        const ex = sx + dx * len / 2, ey = sy + dy * len / 2;
        ctx.beginPath();
        ctx.moveTo(sx - dx * len / 2, sy - dy * len / 2);
        ctx.lineTo(ex, ey);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(ex, ey);
        ctx.lineTo(ex - dx * 6 - dy * 4, ey - dy * 6 + dx * 4);
        ctx.lineTo(ex - dx * 6 + dy * 4, ey - dy * 6 - dx * 4);
        ctx.fill();
      }
    }
  }

  function typeIcon(l, x, y, size) {
    ctx.save();
    ctx.translate(x, y);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = INK;
    const s = size;
    switch (l.type) {
      case 'guild_hideout': // keg
        ctx.fillStyle = '#c9902c';
        ctx.beginPath(); ctx.ellipse(0, 0, s * 0.7, s, 0, 0, TAU); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(-s * 0.68, -s * 0.4); ctx.lineTo(s * 0.68, -s * 0.4); ctx.moveTo(-s * 0.68, s * 0.4); ctx.lineTo(s * 0.68, s * 0.4); ctx.stroke();
        break;
      case 'outpost': // anchor in a circle
        ctx.fillStyle = '#f4ead0';
        ctx.beginPath(); ctx.arc(0, 0, s, 0, TAU); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, -s * 0.6); ctx.lineTo(0, s * 0.6); ctx.moveTo(-s * 0.4, -s * 0.3); ctx.lineTo(s * 0.4, -s * 0.3);
        ctx.moveTo(-s * 0.55, s * 0.2); ctx.quadraticCurveTo(0, s * 0.95, s * 0.55, s * 0.2); ctx.stroke();
        break;
      case 'seapost':
        ctx.fillStyle = '#e9c46a';
        ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(s, 0); ctx.lineTo(0, s); ctx.lineTo(-s, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
        break;
      case 'fort':
        ctx.fillStyle = '#8a7f6a';
        ctx.fillRect(-s * 0.7, -s * 0.7, s * 1.4, s * 1.4); ctx.strokeRect(-s * 0.7, -s * 0.7, s * 1.4, s * 1.4);
        ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(-s * 0.25, -s * 0.1, s * 0.15, 0, TAU); ctx.arc(s * 0.25, -s * 0.1, s * 0.15, 0, TAU); ctx.fill();
        break;
      case 'phantom_fort':
        ctx.fillStyle = 'rgba(110,200,190,0.8)';
        ctx.beginPath(); ctx.moveTo(-s * 0.7, s); ctx.lineTo(-s * 0.7, -s * 0.3); ctx.arc(0, -s * 0.3, s * 0.7, Math.PI, 0); ctx.lineTo(s * 0.7, s); ctx.closePath(); ctx.fill(); ctx.stroke();
        break;
      case 'sunken_shrine':
      case 'sunken_vault':
        ctx.fillStyle = 'rgba(70,160,170,0.85)';
        ctx.beginPath(); ctx.arc(0, 0, s * 0.8, 0, TAU); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, -s * 0.5); ctx.lineTo(0, s * 0.5); ctx.moveTo(-s * 0.4, -s * 0.2); ctx.lineTo(-s * 0.4, -s * 0.5); ctx.moveTo(s * 0.4, -s * 0.2); ctx.lineTo(s * 0.4, -s * 0.5); ctx.stroke();
        break;
      case 'landmark':
        ctx.fillStyle = '#b5483a';
        ctx.beginPath();
        for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU, rr = i % 2 ? s * 0.45 : s; ctx.lineTo(Math.sin(a) * rr, -Math.cos(a) * rr); }
        ctx.closePath(); ctx.fill(); ctx.stroke();
        break;
      case 'uncharted':
        ctx.fillStyle = INK; ctx.font = `700 ${Math.round(s * 1.8)}px Georgia, serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('?', 0, 0);
        break;
      default:
        break;
    }
    ctx.restore();
  }

  function drawFeature(f, x, y, s) {
    const sz = Math.max(3, Math.min(10, 40 * s));
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(((f.heading || 0) * Math.PI) / 180);
    ctx.strokeStyle = INK;
    ctx.fillStyle = INK;
    ctx.lineWidth = 1.2;
    switch (f.type) {
      case 'dock':
        ctx.fillStyle = '#7a5532'; ctx.fillRect(-sz * 0.25, -sz * 1.2, sz * 0.5, sz * 1.6); break;
      case 'sea_arch':
      case 'stone_arch':
        ctx.beginPath(); ctx.arc(0, 0, sz, Math.PI, 0); ctx.lineWidth = 2.5; ctx.stroke(); break;
      case 'giant_ribcage':
        ctx.strokeStyle = '#f5f0e0'; ctx.lineWidth = 2;
        for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.arc(i * sz * 0.45, 0, sz * 0.8, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke(); }
        break;
      case 'beached_wreck':
      case 'shipwreck':
        ctx.fillStyle = '#5b3b22'; ctx.beginPath(); ctx.moveTo(-sz * 1.2, 0); ctx.quadraticCurveTo(0, sz, sz * 1.2, 0); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(sz * 0.4, -sz * 1.1); ctx.stroke(); break;
      case 'keg_lighthouse':
      case 'lighthouse':
        ctx.fillStyle = '#f4ead0'; ctx.fillRect(-sz * 0.3, -sz, sz * 0.6, sz * 1.6); ctx.strokeRect(-sz * 0.3, -sz, sz * 0.6, sz * 1.6);
        ctx.fillStyle = '#f2b134'; ctx.beginPath(); ctx.arc(0, -sz, sz * 0.35, 0, TAU); ctx.fill(); break;
      case 'volcano_vent':
        break;
      case 'hound_memorial':
        ctx.fillStyle = '#d4af37'; ctx.beginPath(); ctx.arc(0, 0, sz * 0.6, 0, TAU); ctx.fill(); ctx.stroke(); break;
      case 'waterfall':
        ctx.strokeStyle = '#3d8fb0'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, -sz); ctx.lineTo(0, sz); ctx.stroke(); break;
      case 'fort_keep':
      case 'watchtower':
      case 'phantom_tower':
        ctx.fillStyle = f.type === 'phantom_tower' ? 'rgba(160,230,220,0.9)' : '#6e6456';
        ctx.fillRect(-sz * 0.5, -sz * 0.5, sz, sz); ctx.strokeRect(-sz * 0.5, -sz * 0.5, sz, sz); break;
      default:
        ctx.beginPath(); ctx.arc(0, 0, sz * 0.28, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  function drawLocations(t) {
    const s = cam.s;
    const showFeatures = s > 0.045;
    const labelAll = s > 0.03;
    const labels = [];
    for (const l of world.locations) {
      const [x, y] = toScreen(l.x, l.z);
      const rr = l.radius * s;
      if (x < -rr - 120 || y < -rr - 40 || x > W + rr + 120 || y > H + rr + 40) continue;
      const pal = world.regions[l.region].palette;
      const g = geom.get(l.id);
      const sunken = l.type === 'sunken_shrine' || l.type === 'sunken_vault';
      ctx.save();
      ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * x, dpr * y);
      // shallows halo
      ctx.lineJoin = 'round';
      ctx.strokeStyle = pal.shallows;
      ctx.lineWidth = Math.max(40, 6 / s);
      ctx.stroke(g.coast);
      // land
      ctx.fillStyle = sunken ? pal.rock : pal.sand;
      ctx.fill(g.coast);
      // inland vegetation / rock as an inset of the same silhouette
      if (!sunken && l.radius > 100) {
        ctx.save();
        ctx.clip(g.coast);
        ctx.fillStyle = l.region === 'cinder_reach' ? pal.rock : pal.grass;
        ctx.translate(0, 0);
        ctx.scale(0.72, 0.72);
        ctx.fill(g.coast);
        ctx.restore();
      }
      // peaks
      for (const p of l.blueprint.peaks) {
        ctx.fillStyle = pal.peak;
        ctx.globalAlpha = 0.35 + Math.min(0.5, p.height / 400);
        ctx.beginPath();
        ctx.moveTo(p.dx - p.radius * 0.6, p.dz + p.radius * 0.35);
        ctx.lineTo(p.dx, p.dz - p.radius * 0.55);
        ctx.lineTo(p.dx + p.radius * 0.6, p.dz + p.radius * 0.35);
        ctx.closePath();
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      // inner waters: lagoons & lava lakes
      for (const w of g.inner) {
        if (w.kind === 'lava') {
          const e = eruptionState(l, t);
          ctx.fillStyle = e.erupting ? '#ff7a2a' : pal.lava || '#c9502a';
        } else ctx.fillStyle = pal.shallows;
        ctx.fill(w.path);
      }
      // ink coastline
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.4 / s;
      ctx.stroke(g.coast);
      ctx.restore();

      if (showFeatures) for (const f of l.blueprint.features) {
        const [fx, fy] = toScreen(l.x + f.dx, l.z + f.dz);
        drawFeature(f, fx, fy, s);
      }
      const iconSize = Math.max(5, Math.min(11, rr * 0.25 + 4));
      typeIcon(l, x, y, iconSize);

      const major = ['guild_hideout', 'outpost'].includes(l.type);
      if (labelAll || major || l.id === selectedId) {
        labels.push({ l, x, y, gap: Math.max(rr, iconSize) + 4, major, selected: l.id === selectedId });
      }
      if (l.id === selectedId) {
        ctx.strokeStyle = '#b5483a';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.beginPath(); ctx.arc(x, y, Math.max(rr + 8, 18), 0, TAU); ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    placeLabels(labels);
  }

  // Greedy label placement: higher-priority names claim space first, each tries
  // below / above / right / left of its island; minor names that can't fit are hidden.
  const LABEL_PRIORITY = { guild_hideout: 0, outpost: 1, large_island: 2, seapost: 3, fort: 3, landmark: 3, uncharted: 3, phantom_fort: 4, small_island: 5, sunken_vault: 6, sunken_shrine: 6 };
  function placeLabels(labels) {
    labels.sort((a, b) => (b.selected - a.selected) || (LABEL_PRIORITY[a.l.type] - LABEL_PRIORITY[b.l.type]));
    const placed = [];
    const hits = (r) => placed.some((p) => r.x < p.x + p.w && r.x + r.w > p.x && r.y < p.y + p.h && r.y + r.h > p.y);
    for (const lb of labels) {
      const font = `${lb.major ? '700' : 'italic 600'} ${lb.major ? 13 : 11}px Georgia, serif`;
      ctx.font = font;
      const w = ctx.measureText(lb.l.name).width + 6;
      const h = lb.major ? 16 : 14;
      const spots = [
        { x: lb.x - w / 2, y: lb.y + lb.gap },
        { x: lb.x - w / 2, y: lb.y - lb.gap - h },
        { x: lb.x + lb.gap, y: lb.y - h / 2 },
        { x: lb.x - lb.gap - w, y: lb.y - h / 2 },
      ];
      let spot = spots.find((r) => !hits({ ...r, w, h }));
      if (!spot) {
        if (!lb.major && !lb.selected) continue;
        spot = spots[0];
      }
      placed.push({ ...spot, w, h });
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(240,226,190,0.85)';
      ctx.strokeText(lb.l.name, spot.x + 3, spot.y + 1);
      ctx.fillStyle = INK;
      ctx.fillText(lb.l.name, spot.x + 3, spot.y + 1);
    }
  }

  function drawEruptions(t) {
    for (const v of volcanoes) {
      const e = eruptionState(v, t);
      if (!e.erupting) continue;
      const [x, y] = toScreen(v.x, v.z);
      const r = v.volcano.danger_radius * cam.s;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(255,110,40,${0.45 * e.intensity + 0.15})`);
      g.addColorStop(1, 'rgba(255,90,30,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    }
  }

  function drawEvents(t) {
    const { active } = worldEvents(t);
    for (const ev of active) {
      const [x, y] = toScreen(ev.x, ev.z);
      const pulse = 1 + 0.15 * Math.sin(t / 300);
      ctx.strokeStyle = '#7a1f1f';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, 26 * pulse, 0, TAU); ctx.stroke();
      ctx.fillStyle = '#7a1f1f';
      ctx.font = '700 11px Georgia, serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      ctx.fillText(`⚑ ${ev.name}`, x, y - 28 * pulse);
    }
  }

  function drawContractTargets() {
    const s = getState();
    for (const c of s.captain.active_contracts) {
      if (c.status !== 'accepted') continue;
      const l = locationsById[c.target_location_id];
      const [x, y] = toScreen(l.x, l.z);
      ctx.strokeStyle = '#b5281f';
      ctx.lineWidth = 3.5;
      const k = 9;
      ctx.beginPath(); ctx.moveTo(x - k, y - k - 14); ctx.lineTo(x + k, y + k - 14); ctx.moveTo(x + k, y - k - 14); ctx.lineTo(x - k, y + k - 14); ctx.stroke();
    }
  }

  function drawPolyline(pts, color, dash, width = 2.5) {
    if (pts.length < 2) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash);
    ctx.beginPath();
    pts.forEach((p, i) => { const [x, y] = toScreen(p.x, p.z); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    ctx.stroke();
    ctx.setLineDash([]);
  }

  function drawPins(pts, color, startIndex = 1) {
    pts.forEach((p, i) => {
      if (i < startIndex) return;
      const [x, y] = toScreen(p.x, p.z);
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc(x, y, 9, 0, TAU); ctx.fill();
      ctx.fillStyle = '#fff6e0';
      ctx.font = '700 10px Georgia, serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(i), x, y + 0.5);
    });
  }

  function drawRoutes(now) {
    const s = getState();
    const v = s.active_voyage;
    if ((v.status === 'sailing' || v.status === 'distressed') && v.waypoints.length) {
      drawPolyline(v.waypoints, 'rgba(59,42,26,0.8)', [10, 7]);
      // travelled part solid
      const p = positionAt(v, now);
      if (p) {
        const done = v.timeline.filter((g) => g.t1 <= now || g === p.segment).map((g) => ({ x: g.x0, z: g.z0 }));
        done.push({ x: p.x, z: p.z });
        drawPolyline(done, '#3b2a1a', [], 3);
      }
      drawPins(v.waypoints, 'rgba(59,42,26,0.85)');
    }
    if (plotMode || plotted.length) {
      const wps = getWaypoints();
      drawPolyline(wps, '#b5281f', [8, 6], 3);
      // flag legs that run aground
      for (let i = 1; i < wps.length; i++) {
        const a = wps[i - 1], b = wps[i];
        const hits = landCrossings(a.x, a.z, b.x, b.z, [a.location_id, b.location_id].filter(Boolean));
        if (hits.length) {
          const [x, y] = toScreen((a.x + b.x) / 2, (a.z + b.z) / 2);
          ctx.fillStyle = '#b5281f';
          ctx.font = '700 12px Georgia, serif';
          ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
          ctx.fillText('⚠ aground', x, y - 4);
        }
      }
      drawPins(wps, '#b5281f');
    }
  }

  function drawShip(now) {
    const s = getState();
    const p = currentPosition(s, now);
    if (!p) return;
    const [x, y] = toScreen(p.x, p.z);
    const v = s.active_voyage;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(p.heading || 0);
    const k = s.captain.active_ship_type === 'galleon' ? 1.3 : s.captain.active_ship_type === 'brigantine' ? 1.15 : 1;
    ctx.scale(k, k);
    ctx.fillStyle = v.status === 'distressed' ? '#b5281f' : '#5b3b22';
    ctx.strokeStyle = '#1e140b';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -14); ctx.quadraticCurveTo(8, -4, 6, 10); ctx.lineTo(-6, 10); ctx.quadraticCurveTo(-8, -4, 0, -14);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#f4ead0';
    ctx.fillRect(-7, -4, 14, 4);
    ctx.strokeRect(-7, -4, 14, 4);
    ctx.restore();
    if (v.status === 'distressed') {
      ctx.strokeStyle = 'rgba(181,40,31,0.8)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, 20 + 4 * Math.sin(now / 200), 0, TAU); ctx.stroke();
    }
  }

  function draw() {
    const now = Date.now();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = parchment;
    ctx.fillRect(0, 0, W, H);
    drawRegions();
    drawStorm(now);
    drawEruptions(now);
    drawWind(now);
    drawGrid();
    drawLocations(now);
    drawEvents(now);
    drawContractTargets();
    drawRoutes(now);
    drawShip(now);
    // vignette
    const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
    vg.addColorStop(0, 'rgba(80,50,20,0)');
    vg.addColorStop(1, 'rgba(80,50,20,0.28)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);
    dirty = false;
  }

  let lastDraw = 0;
  let running = true;
  function loop(ts) {
    if (!running) return;
    if (dirty || ts - lastDraw > 250) { draw(); lastDraw = ts; }
    requestAnimationFrame(loop);
  }

  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();
  requestAnimationFrame(loop);

  return {
    redraw() { dirty = true; },
    setVisible(v) { running = v; if (v) { resize(); requestAnimationFrame(loop); } },
    setPlotMode(on) { plotMode = on; dirty = true; },
    isPlotMode: () => plotMode,
    getWaypoints,
    addWaypointAt(locId) {
      const l = locationsById[locId];
      plotted.push({ x: l.x, z: l.z, location_id: l.id });
      dirty = true;
      onWaypointsChange?.(getWaypoints());
    },
    undoWaypoint() { plotted.pop(); dirty = true; onWaypointsChange?.(getWaypoints()); },
    clearWaypoints() { plotted = []; dirty = true; onWaypointsChange?.(getWaypoints()); },
    select(id) { selectedId = id; dirty = true; },
    centerOn(x, z, scale) { cam.x = x; cam.z = z; if (scale) cam.s = scale; clampCam(); dirty = true; },
    centerOnShip() { const p = currentPosition(getState()); cam.x = p.x; cam.z = p.z; clampCam(); dirty = true; },
    zoom(f) { zoomAt(W / 2, H / 2, f); },
  };
}

export const REGION_LIST = REGION_IDS;
