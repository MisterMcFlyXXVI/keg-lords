// Procedural painting kit for ship liveries: every surface is painted into three aligned canvases
// (colour+alpha, emissive, height) so one drawing call yields a lit, bumped and glowing material.
// Used by shipCrests.js (sails), shipHull.js (hull + transom).
import * as THREE from 'three';

export function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}
export const hashStr = (str) => { let h = 2166136261; for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619); return h >>> 0; };

const tmpA = new THREE.Color(), tmpB = new THREE.Color();
/** Blend two hex colours (t: 0 -> a, 1 -> b). */
export const mix = (a, b, t) => '#' + tmpA.set(a).lerp(tmpB.set(b), t).getHexString();
export const lighten = (a, t) => mix(a, '#ffffff', t);
export const darken = (a, t) => mix(a, '#000000', t);
const gray = (h) => { const v = Math.max(0, Math.min(255, Math.round(128 + h * 127))); return `rgb(${v},${v},${v})`; };

// path builders (called with a 2D context after beginPath)
export const circ = (x, y, r) => (g) => g.arc(x, y, r, 0, Math.PI * 2);
export const ell = (x, y, rx, ry, rot = 0) => (g) => g.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
export const poly = (pts, close = true) => (g) => { pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); if (close) g.closePath(); };
export const rect = (x, y, w, h) => (g) => g.rect(x, y, w, h);
export const star = (cx, cy, n, r0, r1, rot = -Math.PI / 2) => (g) => {
  for (let i = 0; i < n * 2; i++) { const r = i % 2 ? r0 : r1, a = rot + (i * Math.PI) / n; (i ? g.lineTo : g.moveTo).call(g, cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
  g.closePath();
};
export const curve = (pts) => (g) => { // smooth path through points
  g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length - 1; i++) { const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2; g.quadraticCurveTo(pts[i][0], pts[i][1], mx, my); }
  const l = pts[pts.length - 1]; g.lineTo(l[0], l[1]);
};

/** A paint session: colour (with alpha), emissive and height canvases of size S. */
export function makePaint(S, pal, seed, role = 'hero', W = S, H = S) {
  const mk = () => { const cv = document.createElement('canvas'); cv.width = W; cv.height = H; return cv; };
  const cv = mk(), ev = mk(), bv = mk(), rv = mk();
  const c = cv.getContext('2d'), e = ev.getContext('2d'), b = bv.getContext('2d'), rg = rv.getContext('2d');
  e.fillStyle = '#000'; e.fillRect(0, 0, W, H);
  b.fillStyle = gray(0); b.fillRect(0, 0, W, H);
  rg.fillStyle = 'rgb(0,230,0)'; rg.fillRect(0, 0, W, H); // G = roughness, B = metalness
  const r = rng(seed);
  const P = { S, W, H, pal, role, r, c, e, b, rg, cv, ev, bv, rv };
  /** Fill a path on colour (+ optional glow on emissive, height on bump, rough/metal packing). */
  P.f = (col, fn, o = {}) => {
    if (col) { c.beginPath(); fn(c); c.fillStyle = col; c.fill(); }
    if (o.glow) { e.beginPath(); fn(e); e.fillStyle = o.glow; e.fill(); }
    if (o.h !== undefined || col) { b.beginPath(); fn(b); b.fillStyle = gray(o.h ?? 0.3); b.fill(); }
    if (o.rough !== undefined || o.metal !== undefined) { rg.beginPath(); fn(rg); rg.fillStyle = `rgb(0,${Math.round((o.rough ?? 0.8) * 255)},${Math.round((o.metal ?? 0) * 255)})`; rg.fill(); }
  };
  P.s = (col, w, fn, o = {}) => {
    const run = (g, st, lw) => { g.beginPath(); fn(g); g.strokeStyle = st; g.lineWidth = lw; g.lineCap = o.cap || 'round'; g.lineJoin = 'round'; g.stroke(); };
    if (col) run(c, col, w);
    if (o.glow) run(e, o.glow, o.gw || w);
    if (o.h !== undefined || col) run(b, gray(o.h ?? 0.3), w);
    if (o.rough !== undefined || o.metal !== undefined) run(rg, `rgb(0,${Math.round((o.rough ?? 0.8) * 255)},${Math.round((o.metal ?? 0) * 255)})`, w);
  };
  /** Soft glow blob on the emissive map only. */
  P.halo = (x, y, rad, col, a = 0.8) => {
    const g = e.createRadialGradient(x, y, 0, x, y, rad); g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)');
    e.globalAlpha = a; e.fillStyle = g; e.fillRect(x - rad, y - rad, rad * 2, rad * 2); e.globalAlpha = 1;
  };
  /** Dark soft stain on colour. */
  P.stain = (x, y, rad, a = 0.25, col = '20,12,6') => {
    const g = c.createRadialGradient(x, y, 0, x, y, rad); g.addColorStop(0, `rgba(${col},${a})`); g.addColorStop(1, `rgba(${col},0)`);
    c.globalCompositeOperation = 'source-atop'; c.fillStyle = g; c.fillRect(x - rad, y - rad, rad * 2, rad * 2); c.globalCompositeOperation = 'source-over';
  };
  return P;
}

// ───────────────────────────── cloth ─────────────────────────────

/** Woven canvas base: weave grain (bump), panel seams, stitching, grime. */
export function cloth(P, base, { panels = 8, grime = 0.5, seam = 'rgba(36,24,12,0.5)', weave = 1 } = {}) {
  const { c, b, S, r } = P, W = P.W, H = P.H;
  c.fillStyle = base; c.fillRect(0, 0, W, H);
  if (weave) {
    for (let y = 0; y < H; y += 3) { b.fillStyle = (y / 3) % 2 ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.10)'; b.fillRect(0, y, W, 1); }
    for (let x = 0; x < W; x += 3) { b.fillStyle = (x / 3) % 2 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.07)'; b.fillRect(x, 0, 1, H); }
    for (let i = 0; i < (W * H) / 90; i++) { c.fillStyle = `rgba(${r() > 0.5 ? '0,0,0' : '255,255,255'},${0.02 + r() * 0.05})`; c.fillRect(r() * W, r() * H, 2 + r() * 3, 1 + r() * 2); }
  }
  for (let i = 1; i < panels; i++) {
    const x = (i * W) / panels + (r() - 0.5) * 3;
    c.strokeStyle = seam; c.lineWidth = 2; c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke();
    b.strokeStyle = gray(-0.55); b.lineWidth = 3; b.beginPath(); b.moveTo(x, 0); b.lineTo(x, H); b.stroke();
    c.strokeStyle = 'rgba(255,240,200,0.28)'; c.setLineDash([5, 6]); c.lineWidth = 1.5; c.beginPath(); c.moveTo(x + 4, 0); c.lineTo(x + 4, H); c.stroke(); c.setLineDash([]);
  }
  for (let i = 0; i < 6; i++) P.stain(r() * W, H * (0.55 + r() * 0.45), 40 + r() * 80, grime * (0.10 + r() * 0.18));
  const sg = c.createLinearGradient(0, 0, 0, H); sg.addColorStop(0, 'rgba(255,255,255,0.10)'); sg.addColorStop(0.35, 'rgba(255,255,255,0)'); sg.addColorStop(1, `rgba(0,0,0,${0.22 * grime + 0.05})`);
  c.fillStyle = sg; c.fillRect(0, 0, W, H);
}

// ───────────────────────────── borders ─────────────────────────────

export function border(P, kind, col, glow) {
  const { S } = P, m = 10, W = P.W, H = P.H;
  const frame = (g, i = 0) => g.rect(m + i, m + i, W - 2 * (m + i), H - 2 * (m + i));
  if (kind === 'rope') {
    P.s(darken(col, 0.35), 12, (g) => frame(g), { h: 0.5 });
    P.s(col, 7, (g) => frame(g), { h: 0.7 });
    for (let t = 0; t < W; t += 14) { P.s(darken(col, 0.45), 2, poly([[t, m - 6], [t + 9, m + 6]], false), { h: 0.9 }); P.s(darken(col, 0.45), 2, poly([[t, H - m - 6], [t + 9, H - m + 6]], false), { h: 0.9 }); }
  } else if (kind === 'bullion') { // braided metallic bullion cord with beaded knots and gilt tassels
    P.s(darken(col, 0.4), 16, (g) => frame(g), { h: 0.55, rough: 0.35, metal: 0.8 });
    P.s(col, 11, (g) => frame(g), { h: 0.85, rough: 0.28, metal: 0.9, glow: darken(col, 0.78), gw: 11 });
    P.s(lighten(col, 0.5), 3, (g) => frame(g, 1), { h: 1, rough: 0.2, metal: 1 });
    for (let t = 24; t < W - 20; t += 22) for (const y of [m, H - m]) { P.f(lighten(col, 0.25), circ(t, y, 6.5), { h: 1, rough: 0.2, metal: 1 }); P.f(darken(col, 0.4), circ(t, y, 2.6), { h: 0.1 }); }
    for (const [x, y] of [[m, m], [W - m, m], [m, H - m], [W - m, H - m]]) { P.f(col, star(x, y, 8, 9, 20, 0.3), { h: 1, rough: 0.25, metal: 1 }); P.f(lighten(col, 0.5), circ(x, y, 7), { h: 1, glow: darken(col, 0.6) }); }
  } else if (kind === 'stitch') {
    P.s(darken(col, 0.3), 7, (g) => frame(g), { h: 0.35 });
    c_dash(P, col);
  } else if (kind === 'chain') {
    for (let t = 20; t < W - 20; t += 24) for (const y of [m + 4, H - m - 4]) { P.s('#34302c', 5, ell(t, y, 11, 6), { h: 0.9, rough: 0.5, metal: 0.8 }); P.s('#8a8580', 1.6, ell(t, y, 11, 6), { h: 1 }); }
    for (let t = 30; t < H - 20; t += 24) for (const x of [m + 4, W - m - 4]) { P.s('#34302c', 5, ell(x, t, 6, 11), { h: 0.9, rough: 0.5, metal: 0.8 }); P.s('#8a8580', 1.6, ell(x, t, 6, 11), { h: 1 }); }
  } else if (kind === 'thorn') {
    P.s(col, 6, (g) => frame(g), { h: 0.6 });
    for (let t = 20; t < W - 10; t += 34) { P.f(col, poly([[t, m + 2], [t + 8, m + 2], [t + 18, m + 24]]), { h: 0.8 }); P.f(col, poly([[W - t, H - m - 2], [W - t - 8, H - m - 2], [W - t - 18, H - m - 24]]), { h: 0.8 }); }
    for (let t = 40; t < H - 10; t += 34) { P.f(col, poly([[m + 2, t], [m + 2, t + 8], [m + 24, t + 18]]), { h: 0.8 }); P.f(col, poly([[W - m - 2, H - t], [W - m - 2, H - t - 8], [W - m - 24, H - t - 18]]), { h: 0.8 }); }
  } else if (kind === 'lace') { // bone/frost filigree: little arches
    for (let t = 0; t < W; t += 24) { P.s(col, 3.5, (g) => { g.arc(t + 12, m + 4, 11, 0, Math.PI); }, { h: 0.7 }); P.s(col, 3.5, (g) => { g.arc(t + 12, H - m - 4, 11, Math.PI, 0); }, { h: 0.7 }); }
    P.s(col, 3, (g) => frame(g, 18), { h: 0.5 });
  } else if (kind === 'none') { /* hem torn away instead */ } else { P.s(col, 8, (g) => frame(g), { h: 0.55 }); }
  function c_dash(P2, cl) { P2.c.save(); P2.c.setLineDash([9, 7]); P2.c.strokeStyle = lighten(cl, 0.3); P2.c.lineWidth = 2.5; P2.c.strokeRect(m + 8, m + 8, W - 2 * (m + 8), H - 2 * (m + 8)); P2.c.restore(); }
}

// ───────────────────────────── secondary trims (fore / mizzen) ─────────────────────────────

const RUNES = [
  [[0, 0, 0, 1], [0, 0, 0.6, 0.3], [0, 0.5, 0.6, 0.8]], [[0.3, 0, 0.3, 1], [0, 0.3, 0.6, 0.3], [0, 0.7, 0.6, 0.7]], [[0, 0, 0.6, 1], [0.6, 0, 0, 1]],
  [[0, 0.5, 0.3, 0], [0.3, 0, 0.6, 0.5], [0.6, 0.5, 0.3, 1], [0.3, 1, 0, 0.5]], [[0.3, 0, 0.3, 1], [0, 0.2, 0.3, 0.5], [0.6, 0.2, 0.3, 0.5]], [[0, 0, 0.6, 0], [0.6, 0, 0, 1], [0, 1, 0.6, 1]],
  [[0, 1, 0.3, 0], [0.3, 0, 0.6, 1], [0.1, 0.6, 0.5, 0.6]], [[0, 0, 0, 1], [0, 0.5, 0.6, 0], [0, 0.5, 0.6, 1]],
];
export function rune(P, x, y, s, col, glow, i) {
  const g = RUNES[i % RUNES.length];
  P.s(col, Math.max(3, s * 0.11), (c) => { for (const [a, b, d, e2] of g) { c.moveTo(x + a * s * 0.7, y + b * s); c.lineTo(x + d * s * 0.7, y + e2 * s); } }, { glow, gw: Math.max(3, s * 0.11) + 3, h: 0.7 });
}

export const TRIMS = {
  chevron(P, col, glow) { const { W, H } = P; for (let k = 0; k < 4; k++) { const y = H * 0.18 + k * H * 0.17; P.s(col, 22 - k * 3, poly([[W * 0.12, y], [W * 0.5, y + H * 0.14], [W * 0.88, y]], false), { glow, h: 0.6 }); } },
  runes(P, col, glow) { const { W, H, r } = P; for (let row = 0; row < 3; row++) for (let i = 0; i < 6; i++) rune(P, W * 0.12 + i * W * 0.14, H * 0.2 + row * H * 0.26, 44, col, glow, Math.floor(r() * 8)); P.halo(W / 2, H / 2, W * 0.5, glow || col, 0.12); },
  patches(P, col) { const { W, H, r } = P; for (let i = 0; i < 6; i++) { const x = 40 + r() * (W - 150), y = 60 + r() * (H - 190), w = 70 + r() * 60, h = 60 + r() * 60, tone = [darken(col, 0.4), mix(col, '#7a6a48', 0.5), lighten(col, 0.2)][i % 3]; P.f(tone, rect(x, y, w, h), { h: 0.5 }); P.s('rgba(30,18,8,0.8)', 3, (g) => { g.setLineDash([8, 6]); g.rect(x + 5, y + 5, w - 10, h - 10); }, { h: 0.9 }); P.s('rgba(250,240,210,0.5)', 2, poly([[x, y], [x + w, y + h]], false), { h: 0.8 }); } },
  stripes(P, col) { const { H, W, r } = P; for (let i = 0; i < 4; i++) { const y = H * (0.18 + i * 0.2) + r() * 12; P.f(i % 2 ? darken(col, 0.3) : col, rect(14, y, W - 28, 26 + r() * 20), { h: 0.35 }); P.stain(W / 2, y, 200, 0.18); } },
  lattice(P, col, glow) { const { W, H } = P; for (let i = -6; i < 14; i++) { P.s(col, 5, poly([[i * 44, 0], [i * 44 + H, H]], false), { h: 0.55, glow }); P.s(col, 5, poly([[i * 44 + H, 0], [i * 44, H]], false), { h: 0.55, glow }); } },
  waves(P, col, glow) { const { W, H } = P; for (let k = 0; k < 6; k++) P.s(col, 8 - k * 0.5, (g) => { for (let x = 0; x <= W; x += 8) g.lineTo(x, H * (0.14 + k * 0.15) + Math.sin(x * 0.045 + k) * 16); }, { glow, h: 0.55 }); },
  tally(P, col) { const { W, H } = P; for (let g5 = 0; g5 < 4; g5++) for (let i = 0; i < 4; i++) P.s(col, 7, poly([[60 + g5 * 100 + i * 14, 70 + 100 * (g5 % 2)], [60 + g5 * 100 + i * 14, 150 + 100 * (g5 % 2)]], false), { h: 0.7 }); },
  feathers(P, col, glow) { const { W, H } = P; for (let j = 0; j < 5; j++) for (let i = 0; i < 7; i++) { const x = 40 + i * 62 + (j % 2) * 30, y = 40 + j * 96; P.f(col, (g) => { g.moveTo(x, y); g.quadraticCurveTo(x + 34, y + 40, x, y + 90); g.quadraticCurveTo(x - 34, y + 40, x, y); }, { h: 0.45, glow: glow ? darken(glow, 0.55) : null }); } },
  scales(P, col, glow) { const { W, H } = P; for (let j = 0; j < 12; j++) for (let i = 0; i < 12; i++) P.s(col, 3.5, (g) => g.arc(i * 46 + (j % 2) * 23, j * 34, 23, 0.1, Math.PI - 0.1), { h: 0.6, glow: glow && (i + j) % 5 === 0 ? glow : null }); },
  bands(P, col, glow) { const { W, H } = P; for (let i = 0; i < 3; i++) { const y = H * (0.2 + i * 0.28); P.f(col, rect(0, y, W, 16), { h: 0.5, glow }); P.f(col, rect(0, y + 28, W, 6), { h: 0.5 }); } },
  diamonds(P, col, glow) { const { W, H } = P; for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) { const x = 70 + i * 120 + (j % 2) * 60, y = 100 + j * 130; P.f(col, poly([[x, y - 46], [x + 32, y], [x, y + 46], [x - 32, y]]), { h: 0.6, glow: glow ? darken(glow, 0.4) : null }); P.s(lighten(col, 0.3), 3, poly([[x, y - 46], [x + 32, y], [x, y + 46], [x - 32, y]]), { h: 0.9 }); } },
  bubbles(P, col, glow) { const { W, H, r } = P; for (let i = 0; i < 26; i++) { const x = r() * W, y = r() * H, rad = 6 + r() * 26; P.s(col, 3, circ(x, y, rad), { h: 0.5, glow }); P.f('rgba(255,255,255,0.14)', circ(x - rad * 0.3, y - rad * 0.3, rad * 0.3), { h: 0.2 }); } },
  claws(P, col, glow) { const { W, H } = P; for (let k = 0; k < 3; k++) for (let i = 0; i < 3; i++) P.s(col, 10 - i * 2, (g) => { g.moveTo(60 + k * 150 + i * 22, 70); g.quadraticCurveTo(100 + k * 150 + i * 22, 250, 80 + k * 150 + i * 22, 440); }, { h: 0.4, glow }); },
  pennants(P, col) { const { W, H } = P; for (let i = 0; i < 5; i++) { const x = 40 + i * 100; P.f(i % 2 ? col : lighten(col, 0.4), poly([[x, 40], [x + 80, 40], [x + 40, 150]]), { h: 0.6 }); P.s(darken(col, 0.4), 3, poly([[x, 40], [x + 80, 40], [x + 40, 150]]), { h: 0.9 }); } },
  anchors(P, col) { const { W, H } = P; for (let j = 0; j < 2; j++) for (let i = 0; i < 3; i++) { const x = 90 + i * 170, y = 120 + j * 220; P.s(col, 9, poly([[x, y - 50], [x, y + 56]], false), { h: 0.6 }); P.s(col, 9, poly([[x - 28, y - 22], [x + 28, y - 22]], false), { h: 0.6 }); P.s(col, 9, (g) => g.arc(x, y + 6, 36, 0.15, Math.PI - 0.15), { h: 0.6 }); P.s(col, 7, circ(x, y - 58, 9), { h: 0.6 }); } },
};

// ───────────────────────────── alpha-cut tears / hems / holes ─────────────────────────────

function jag(P, amp, n, from = 'bottom', depth = 0) {
  const { W, H, r } = P, pts = [];
  pts.push([-10, from === 'bottom' ? H + 10 : -10]);
  for (let i = 0; i <= n; i++) { const x = (i / n) * W, tip = (i % 2) ? r() * amp : r() * amp * 0.25; pts.push([x, from === 'bottom' ? H - depth - tip : depth + tip]); }
  pts.push([W + 10, from === 'bottom' ? H + 10 : -10]);
  return pts;
}
/** Burn/char a rim then punch it through the alpha channel so sky and sea show through. */
function punch(P, pathFn, { char = 14, ember = null, edge = 'rgba(18,10,6,0.92)' } = {}) {
  const { c, e, b } = P;
  c.save(); c.globalCompositeOperation = 'source-atop'; c.beginPath(); pathFn(c); c.strokeStyle = edge; c.lineWidth = char; c.lineJoin = 'round'; c.stroke(); c.restore();
  if (ember) { e.save(); e.beginPath(); pathFn(e); e.strokeStyle = ember; e.lineWidth = char * 0.55; e.lineJoin = 'round'; e.globalAlpha = 0.9; e.stroke(); e.restore(); }
  b.save(); b.beginPath(); pathFn(b); b.strokeStyle = gray(-0.7); b.lineWidth = char; b.stroke(); b.restore();
  c.save(); c.globalCompositeOperation = 'destination-out'; c.beginPath(); pathFn(c); c.fillStyle = '#000'; c.fill(); c.restore();
}
export const TEARS = {
  none() {},
  hem(P, ember) { punch(P, poly(jag(P, 70, 16)), { ember }); },
  deep(P, ember) { punch(P, poly(jag(P, 120, 11, 'bottom', 8)), { ember, char: 18 }); punch(P, poly(jag(P, 36, 20, 'top')), { ember }); },
  claw(P, ember) { const { r } = P; for (let k = 0; k < 3; k++) { const hero = P.role === 'hero', x = hero ? (k === 1 ? 410 : 24) + r() * 50 : 90 + r() * 300, y = hero ? 20 + r() * 80 : 40 + r() * 150; punch(P, (g) => { g.moveTo(x, y); g.lineTo(x + 26, y + 6); g.lineTo(x + 70 + k * 10, y + 270 + r() * 60); g.lineTo(x + 52, y + 280); g.closePath(); }, { ember, char: 10 }); } punch(P, poly(jag(P, 54, 14)), { ember }); },
  cannon(P, ember) { const { r } = P; for (let k = 0; k < 3; k++) { const hero = P.role === 'hero', x = hero ? [60, 440, 450][k] + r() * 20 : 80 + r() * 350, y = hero ? [120, 170, 330][k] + r() * 40 : 80 + r() * 250, rad = 26 + r() * 28; punch(P, (g) => { for (let i = 0; i <= 9; i++) { const a = (i / 9) * Math.PI * 2, rr = rad * (0.75 + r() * 0.5); (i ? g.lineTo : g.moveTo).call(g, x + Math.cos(a) * rr, y + Math.sin(a) * rr); } g.closePath(); }, { ember, char: 16 }); } punch(P, poly(jag(P, 50, 15)), { ember }); },
  scorch(P, ember) { const { W, H, r } = P; punch(P, poly(jag(P, 80, 18)), { ember: ember || '#ff6a1a', char: 20 }); punch(P, (g) => { g.moveTo(W + 10, -10); for (let i = 0; i < 9; i++) g.lineTo(W - 20 - i * 14 + r() * 26, 20 + i * 18 + r() * 24); g.lineTo(W - 140, -10); g.closePath(); }, { ember: ember || '#ff6a1a', char: 20 }); },
  frayed(P) { const { W, H, r } = P; P.c.save(); P.c.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 90; i++) { const x = r() * W; P.c.fillStyle = '#000'; P.c.fillRect(x, H - 6 - r() * 34, 1 + r() * 2.2, 50); } P.c.restore(); P.s('rgba(240,225,190,0.55)', 1.6, (g) => { for (let i = 0; i < 70; i++) { const x = r() * W; g.moveTo(x, H - 36 - r() * 8); g.lineTo(x + (r() - 0.5) * 6, H - 6); } }, { h: 0.5 }); },
  teeth(P, ember) { const { W, H } = P, n = 11; punch(P, (g) => { g.moveTo(-10, H + 10); for (let i = 0; i < n; i++) { const x0 = (i / n) * W, x1 = ((i + 1) / n) * W; g.lineTo(x0, H + 4); g.lineTo((x0 + x1) / 2, H - 62 - (i % 3) * 14); g.lineTo(x1, H + 4); } g.lineTo(W + 10, H + 10); g.closePath(); }, { ember, char: 8 }); },
  scallop(P) { const { W, H } = P, n = 9; punch(P, (g) => { g.moveTo(-10, H + 10); for (let i = 0; i < n; i++) { const x0 = (i / n) * W, x1 = ((i + 1) / n) * W; g.lineTo(x0, H); g.arc((x0 + x1) / 2, H, (x1 - x0) / 2, Math.PI, 0, false); } g.lineTo(W + 10, H + 10); g.closePath(); }, { char: 6, edge: 'rgba(110,80,20,0.9)' }); },
  petals(P) { const { W, H } = P, n = 7; punch(P, (g) => { g.moveTo(-10, H + 10); for (let i = 0; i < n; i++) { const x0 = (i / n) * W, x1 = ((i + 1) / n) * W; g.lineTo(x0, H); g.quadraticCurveTo((x0 + x1) / 2, H - 80, x1, H); } g.lineTo(W + 10, H + 10); g.closePath(); }, { char: 6, edge: 'rgba(70,10,24,0.9)' }); },
  ice(P) { const { W, H, r } = P; punch(P, (g) => { g.moveTo(-10, H + 10); for (let i = 0; i <= 14; i++) { const x = (i / 14) * W; g.lineTo(x, H - (i % 2 ? 10 + r() * 90 : 4)); g.lineTo(x + W / 28, H - 4); } g.lineTo(W + 10, H + 10); g.closePath(); }, { char: 8, edge: 'rgba(200,240,255,0.85)' }); },
  wisp(P, ember) { const { W, H, r } = P; punch(P, (g) => { g.moveTo(-10, H + 10); for (let i = 0; i <= 12; i++) { const x = (i / 12) * W; g.quadraticCurveTo(x - 14, H - 30 - r() * 90, x, H - 6); } g.lineTo(W + 10, H + 10); g.closePath(); }, { ember, char: 12, edge: 'rgba(8,24,18,0.9)' }); },
};
