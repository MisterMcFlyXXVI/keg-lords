// Bespoke sail liveries: one hand-composed hero crest per cosmetic set, plus fore/mizzen trims,
// borders and alpha-cut damage. Everything is painted into aligned colour / emissive / height canvases.
import * as THREE from 'three';
import {
  makePaint, cloth, border, TRIMS, TEARS, rune, circ, ell, poly, rect, star, curve, mix, lighten, darken, hashStr,
} from './shipPaint.js';

const dash = (P, col, w, fn, pat = [8, 6]) => {
  for (const g of [P.c, P.b]) { g.save(); g.setLineDash(pat); g.beginPath(); fn(g); g.strokeStyle = g === P.b ? '#d0d0d0' : col; g.lineWidth = w; g.lineCap = 'round'; g.stroke(); g.restore(); }
};
const skullAt = (P, x, y, s, bone, eye, glow) => {
  P.f(bone, circ(x, y - s * 0.1, s * 0.55), { h: 0.6 }); P.f(bone, rect(x - s * 0.34, y + s * 0.2, s * 0.68, s * 0.42), { h: 0.55 });
  P.f(eye, circ(x - s * 0.22, y - s * 0.08, s * 0.16), { glow, h: -0.6 }); P.f(eye, circ(x + s * 0.22, y - s * 0.08, s * 0.16), { glow, h: -0.6 });
  P.f(eye, poly([[x, y + s * 0.1], [x - s * 0.07, y + s * 0.28], [x + s * 0.07, y + s * 0.28]]), { h: -0.5 });
  for (let i = -2; i <= 2; i++) P.s(eye, 3, poly([[x + i * s * 0.12, y + s * 0.4], [x + i * s * 0.12, y + s * 0.6]], false), { h: -0.4 });
};
const bone = (P, x1, y1, x2, y2, w, col) => {
  P.s(col, w, poly([[x1, y1], [x2, y2]], false), { h: 0.6 }); P.f(col, circ(x1, y1, w * 0.85), { h: 0.6 }); P.f(col, circ(x2, y2, w * 0.85), { h: 0.6 });
};
const sword = (P, x, y, ang, len, blade, hilt) => {
  const c = Math.cos(ang), s = Math.sin(ang), at = (u, v) => [x + c * u - s * v, y + s * u + c * v];
  P.f(blade, poly([at(-len / 2, -7), at(len / 2 - 20, -9), at(len / 2 + 14, 0), at(len / 2 - 20, 9), at(-len / 2, 7)]), { h: 0.7, rough: 0.3, metal: 0.8 });
  P.s(lighten(blade, 0.5), 2, poly([at(-len / 2, 0), at(len / 2 + 6, 0)], false), { h: 1 });
  P.f(hilt, poly([at(-len / 2 - 4, -26), at(-len / 2 + 6, -26), at(-len / 2 + 6, 26), at(-len / 2 - 4, 26)]), { h: 0.8, rough: 0.35, metal: 0.9 });
  P.f(hilt, poly([at(-len / 2 - 40, -8), at(-len / 2 - 4, -6), at(-len / 2 - 4, 6), at(-len / 2 - 40, 8)]), { h: 0.7 });
};
const anchor = (P, x, y, s, col, w = 14) => {
  P.s(col, w, poly([[x, y - s], [x, y + s * 0.85]], false), { h: 0.75 }); P.s(col, w, poly([[x - s * 0.4, y - s * 0.55], [x + s * 0.4, y - s * 0.55]], false), { h: 0.75 });
  P.s(col, w, (g) => g.arc(x, y + s * 0.05, s * 0.78, 0.25, Math.PI - 0.25), { h: 0.75 }); P.s(col, w * 0.75, circ(x, y - s - w * 0.4, w * 0.85), { h: 0.75 });
  for (const sg of [-1, 1]) P.f(col, poly([[x + sg * s * 0.74, y + s * 0.5], [x + sg * s * 0.98, y + s * 0.34], [x + sg * s * 0.9, y + s * 0.7]]), { h: 0.75 });
};
const gear = (P, x, y, rO, rI, n, col, hole, o = {}) => {
  P.f(col, (g) => { for (let i = 0; i < n * 2; i++) { const a = (i / (n * 2)) * Math.PI * 2, rr = (i % 2 ? rI : rO), a2 = a + Math.PI / n * 0.5; g.lineTo(x + Math.cos(a - 0.08) * rr, y + Math.sin(a - 0.08) * rr); g.lineTo(x + Math.cos(a2 + 0.08) * rr, y + Math.sin(a2 + 0.08) * rr); } g.closePath(); }, { h: 0.7, rough: 0.3, metal: 0.9, ...o });
  P.f(hole, circ(x, y, rI * 0.45), { h: -0.6 });
};
const flameShape = (x, y, w, h) => (g) => { g.moveTo(x, y + h * 0.5); g.bezierCurveTo(x - w, y + h * 0.3, x - w * 0.7, y - h * 0.2, x, y - h * 0.5); g.bezierCurveTo(x + w * 0.7, y - h * 0.2, x + w, y + h * 0.3, x, y + h * 0.5); };

/** hero crest painters, keyed by set id */
const HERO = {
  deckhand(P, k) {
    P.f(mix(k.s, '#6a5a3a', 0.4), rect(96, 96, 210, 190), { h: 0.55 }); dash(P, '#2a1a0a', 3, rect(104, 104, 194, 174), [9, 6]);
    for (let i = 0; i < 6; i++) { const x = 130 + i * 28; P.s('#3a2a14', 3, poly([[x - 6, 128], [x + 6, 144]], false), { h: 0.8 }); P.s('#3a2a14', 3, poly([[x + 6, 128], [x - 6, 144]], false), { h: 0.8 }); }
    P.f(mix(k.s, '#2a3a52', 0.55), rect(316, 150, 120, 150), { h: 0.5 }); dash(P, '#e8dcc0', 3, rect(322, 156, 108, 138), [8, 7]);
    P.s('#e9e3d0', 4, circ(190, 360, 46), { h: 0.8 }); P.s('#c04a2a', 4, circ(190, 360, 34), { h: 0.9 });
    for (let a = 0; a < 4; a++) P.s('#e9e3d0', 8, (g) => { g.moveTo(190 + Math.cos(a * 1.57) * 28, 360 + Math.sin(a * 1.57) * 28); g.lineTo(190 + Math.cos(a * 1.57) * 52, 360 + Math.sin(a * 1.57) * 52); }, { h: 0.9 });
    for (let gI = 0; gI < 3; gI++) { for (let i = 0; i < 4; i++) P.s(k.t, 5, poly([[290 + gI * 62 + i * 9, 370], [290 + gI * 62 + i * 9, 430]], false), { h: 0.7 }); P.s(k.t, 5, poly([[284 + gI * 62, 420], [326 + gI * 62, 376]], false), { h: 0.7 }); }
  },
  bilgewater(P, k) {
    const tones = ['#5a5a3a', '#7a6a3a', '#3a4a4a', '#8a7a52', '#4a3a2a', '#6a6a52'];
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const x = 40 + i * 108 + (j % 2) * 8, y = 50 + j * 100, w = 100, h = 92; P.f(tones[(i * 3 + j * 5) % 6], rect(x, y, w, h), { h: 0.35 + ((i + j) % 3) * 0.12 }); dash(P, 'rgba(236,222,180,0.8)', 3, rect(x + 6, y + 6, w - 12, h - 12), [7, 5]); P.stain(x + 40, y + 40, 60, 0.18); }
    P.f('#1c1a14', ell(256, 260, 120, 96), { h: 0.75 }); P.s(k.t, 8, ell(256, 260, 120, 96), { h: 0.9, rough: 0.5, metal: 0.5 });
    P.f(k.s, poly([[196, 230], [316, 230], [304, 330], [208, 330]]), { h: 0.9 }); P.s('#222', 6, poly([[196, 230], [208, 330], [304, 330], [316, 230]], false), { h: 1 });
    P.s('#222', 8, (g) => g.arc(256, 230, 60, Math.PI, 0), { h: 1 });
    for (let i = 0; i < 4; i++) P.s('#6a8a9a', 7, (g) => { for (let x = 200; x <= 312; x += 8) g.lineTo(x, 262 + i * 14 + Math.sin(x * 0.12 + i) * 5); }, { h: 0.6 });
    P.f(k.g, circ(330, 210, 7), { glow: k.g, h: 0.8 }); P.f(k.g, circ(296, 196, 5), { glow: k.g, h: 0.8 });
  },
  commodore(P, k) { // sixteen-point compass rose over a chart grid, gilt cardinal fleur
    P.s('rgba(240,232,200,0.25)', 2, (g) => { for (let i = 1; i < 8; i++) { g.moveTo(i * 64, 20); g.lineTo(i * 64, 492); g.moveTo(20, i * 64); g.lineTo(492, i * 64); } }, { h: 0.2 });
    for (const rr of [196, 168, 120]) P.s(k.t, rr === 196 ? 7 : 3, circ(256, 256, rr), { h: 0.6, rough: 0.35, metal: 0.8 });
    for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2 - Math.PI / 2, long = i % 4 === 0 ? 192 : i % 2 === 0 ? 148 : 108, wd = i % 4 === 0 ? 26 : 16; P.f(i % 2 ? k.s : k.t, poly([[256 + Math.cos(a) * long, 256 + Math.sin(a) * long], [256 + Math.cos(a + 0.2) * wd, 256 + Math.sin(a + 0.2) * wd], [256, 256]]), { h: 0.7, rough: 0.4, metal: 0.7 }); P.f(i % 2 ? k.t : darken(k.s, 0.35), poly([[256 + Math.cos(a) * long, 256 + Math.sin(a) * long], [256 + Math.cos(a - 0.2) * wd, 256 + Math.sin(a - 0.2) * wd], [256, 256]]), { h: 0.55 }); }
    P.f(k.g, circ(256, 256, 20), { glow: k.g, h: 0.9 }); P.f(k.t, (g) => { g.moveTo(256, 28); g.quadraticCurveTo(300, 70, 256, 96); g.quadraticCurveTo(212, 70, 256, 28); }, { h: 1, rough: 0.3, metal: 0.9 });
  },
  crowned_regent(P, k) { // jewelled state crown over crossed sceptres, ermine tail frieze
    for (const sg of [-1, 1]) { P.s(k.t, 12, poly([[256 + sg * 150, 70], [256 - sg * 120, 410]], false), { h: 0.8, rough: 0.3, metal: 0.9 }); P.f(k.t, circ(256 + sg * 150, 64, 20), { h: 0.9, metal: 0.9 }); P.f('#d03a5a', circ(256 + sg * 150, 64, 10), { glow: '#802030', h: 0.5 }); }
    P.f(k.t, poly([[130, 330], [150, 200], [200, 260], [256, 160], [312, 260], [362, 200], [382, 330]]), { h: 0.85, rough: 0.28, metal: 0.95 });
    P.f(darken(k.p, 0.25), rect(130, 330, 252, 60), { h: 0.6 }); P.f(k.t, rect(124, 388, 264, 24), { h: 0.95, metal: 0.9, rough: 0.3 });
    for (const [x, y, col] of [[256, 156, '#e0304a'], [150, 196, '#3a7aff'], [362, 196, '#3acf7a'], [200, 262, '#fff'], [312, 262, '#fff']]) { P.f(col, circ(x, y, 13), { glow: darken(col, 0.4), h: 0.9 }); P.s(lighten(col, 0.6), 2.5, circ(x, y, 13), { h: 1 }); }
    for (let i = 0; i < 6; i++) P.f(i % 2 ? '#e8d28a' : '#d03a5a', circ(168 + i * 36, 360, 11), { h: 0.9, glow: i % 2 ? null : '#601828' });
    P.f(k.t, rect(240, 100, 32, 12), { h: 0.9, metal: 0.9 }); P.s(k.t, 10, poly([[256, 86], [256, 134]], false), { h: 0.9 }); P.s(k.t, 10, poly([[234, 108], [278, 108]], false), { h: 0.9 });
    for (let i = 0; i < 8; i++) { const x = 70 + i * 54; P.f('#f4efe2', ell(x, 458, 14, 24), { h: 0.55 }); P.f('#1a1218', ell(x, 466, 3.6, 8), { h: 0.3 }); }
  },
  old_salt(P, k) { // weathered anchor wound with hawser, hound's head within the ring
    anchor(P, 256, 250, 150, mix(k.t, '#2a1a0a', 0.3), 22);
    P.s('#d8c79a', 10, (g) => { for (let y = 120; y < 420; y += 4) g.lineTo(256 + Math.sin(y * 0.055) * 56, y); }, { h: 0.85 }); P.s('#9a8a5e', 3, (g) => { for (let y = 120; y < 420; y += 4) g.lineTo(256 + Math.sin(y * 0.055) * 56, y); }, { h: 0.95 });
    P.f(k.s, circ(256, 258, 52), { h: 0.4 }); P.f('#3a2a1a', poly([[226, 220], [212, 262], [232, 296], [256, 306], [280, 296], [300, 262], [286, 220], [270, 238], [242, 238]]), { h: 0.8 });
    P.f('#e8dcc0', ell(256, 292, 20, 12), { h: 0.9 }); P.f('#111', circ(256, 286, 6), { h: -0.4 }); P.f('#e8dcc0', circ(240, 258, 5), { h: -0.4 }); P.f('#e8dcc0', circ(272, 258, 5), { h: -0.4 });
    for (const [x, y] of [[84, 90], [428, 90], [84, 430], [428, 430]]) { P.f(k.t, circ(x, y, 18), { h: 0.6 }); for (const [dx, dy] of [[-18, -22], [0, -26], [18, -22]]) P.f(k.t, circ(x + dx * 0.9, y + dy, 7), { h: 0.6 }); }
  },
  spire_laurel(P, k) { // two stepped spires between laurel boughs
    for (const sg of [-1, 1]) { const cx = 256 + sg * 76; P.f(k.t, poly([[cx - 40, 400], [cx - 40, 270], [cx - 24, 270], [cx - 24, 190], [cx - 10, 190], [cx, 70], [cx + 10, 190], [cx + 24, 190], [cx + 24, 270], [cx + 40, 270], [cx + 40, 400]]), { h: 0.8, rough: 0.35, metal: 0.75 }); P.f(darken(k.p, 0.2), rect(cx - 8, 300, 16, 40), { h: -0.2, glow: darken(k.g, 0.7) }); P.f(k.g, circ(cx, 66, 9), { glow: k.g, h: 0.9 }); }
    for (const sg of [-1, 1]) for (let i = 0; i < 11; i++) { const a = 1.3 + i * 0.2, x = 256 + sg * Math.cos(a) * 190, y = 250 + Math.sin(a) * 190 - 60; P.f(i % 2 ? '#7aa84a' : '#4a7a3a', (g) => { g.moveTo(x, y); g.quadraticCurveTo(x + sg * 38, y - 12, x + sg * 8, y - 40); g.quadraticCurveTo(x - sg * 12, y - 18, x, y); }, { h: 0.7 }); }
    P.f(k.t, rect(150, 400, 212, 20), { h: 0.9, metal: 0.8 }); P.f('#a8281e', poly([[210, 424], [302, 424], [330, 470], [182, 470]]), { h: 0.6 });
  },
  victors_spire(P, k) { // radiant sunburst behind a single triumphal spire, winged chevrons
    for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; P.f(i % 2 ? lighten(k.p, 0.1) : darken(k.p, 0.25), poly([[256, 280], [256 + Math.cos(a) * 340, 280 + Math.sin(a) * 340], [256 + Math.cos(a + 0.131) * 340, 280 + Math.sin(a + 0.131) * 340]]), { h: i % 2 ? 0.2 : 0 }); }
    P.f(k.t, poly([[226, 440], [226, 230], [242, 230], [242, 150], [256, 40], [270, 150], [270, 230], [286, 230], [286, 440]]), { h: 0.9, rough: 0.3, metal: 0.85, glow: darken(k.g, 0.8) });
    P.s(darken(k.t, 0.4), 3, poly([[256, 40], [256, 440]], false), { h: -0.3 });
    for (const sg of [-1, 1]) for (let i = 0; i < 4; i++) P.s(k.s, 16 - i * 2, poly([[256 + sg * 26, 340 - i * 30], [256 + sg * (120 + i * 18), 300 - i * 52]], false), { h: 0.7 });
    P.f(k.g, star(256, 36, 8, 8, 22), { glow: k.g, h: 1 }); P.s(k.t, 8, (g) => g.arc(256, 300, 150, 0.3, Math.PI - 0.3), { h: 0.7 });
    for (let i = 0; i < 9; i++) P.f('#d8f08a', poly([[256 - 100 + i * 25, 470], [256 - 90 + i * 25, 440], [256 - 80 + i * 25, 470]]), { h: 0.5 });
  },
  nightwake(P, k) { // crescent moon above a phosphor wake, constellation line, glowing rune ring
    P.f('#10101a', circ(256, 190, 128), { h: 0.1 }); P.f(k.s, circ(256, 190, 108), { h: 0.35, glow: darken(k.g, 0.7) }); P.f('#10101a', circ(300, 168, 96), { h: 0.1 });
    P.s(k.g, 5, circ(256, 190, 150), { glow: k.g, h: 0.5 }); for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; rune(P, 256 + Math.cos(a) * 172 - 14, 190 + Math.sin(a) * 172 - 16, 30, k.g, k.g, i); }
    const cs = [[76, 360], [140, 330], [200, 372], [270, 340], [340, 380], [420, 340]]; P.s(k.g, 3, poly(cs, false), { glow: k.g, h: 0.2 }); for (const [x, y] of cs) { P.f('#fff', star(x, y, 4, 3, 11), { glow: k.g, h: 0.9 }); P.halo(x, y, 24, k.g, 0.7); }
    for (let i = 0; i < 4; i++) P.s(mix(k.g, '#fff', 0.2), 6 - i, (g) => { for (let x = 30; x <= 482; x += 8) g.lineTo(x, 430 + i * 16 + Math.sin(x * 0.04 + i) * 8); }, { glow: k.g, gw: 7 - i, h: 0.4 });
    P.halo(256, 190, 200, k.g, 0.25);
  },
  keg_legend(P, k) { // spectral keg whose staves part around a wailing skull, cyan flame tufts
    P.f(mix(k.s, '#fff', 0.2), ell(256, 280, 128, 150), { h: 0.55, glow: darken(k.g, 0.82) });
    for (let i = -3; i <= 3; i++) P.s(k.s, 3, (g) => { g.moveTo(256 + i * 36, 138); g.quadraticCurveTo(256 + i * 52, 280, 256 + i * 36, 422); }, { h: -0.4, glow: darken(k.g, 0.5) });
    for (const y of [180, 380]) P.s(mix(k.t, '#fff', 0.3), 14, (g) => g.ellipse(256, y, 118, 22, 0, 0, Math.PI * 2), { h: 0.9, glow: darken(k.g, 0.55) });
    skullAt(P, 256, 280, 130, '#f2fbfb', '#0a2a2a', k.g); P.halo(256, 270, 110, k.g, 0.5);
    for (let i = 0; i < 5; i++) { const x = 170 + i * 42; P.f(mix(k.g, '#fff', 0.3), flameShape(x, 100 - (i % 2) * 18, 20, 78), { glow: k.g, h: 0.4 }); }
    for (let i = 0; i < 12; i++) P.f('#bff', circ(60 + P.r() * 390, 420 + P.r() * 60, 3 + P.r() * 4), { glow: k.g, h: 0.2 });
  },
  hushed_limpet(P, k) { // top-down conical shell: concentric growth rings, muted radial ribs, barnacle crust
    const cx = 256, cy = 256;
    for (let i = 9; i >= 1; i--) P.f(mix(k.s, k.p, i / 11), ell(cx, cy, 22 * i, 18.6 * i), { h: 0.1 + (10 - i) * 0.07 });
    for (let a = 0; a < 40; a++) { const an = (a / 40) * Math.PI * 2; P.s('rgba(40,50,46,0.55)', 3, poly([[cx + Math.cos(an) * 22, cy + Math.sin(an) * 18], [cx + Math.cos(an) * 200, cy + Math.sin(an) * 166]], false), { h: -0.4 }); }
    for (let i = 1; i <= 9; i++) P.s('rgba(220,220,190,0.35)', 2, ell(cx, cy, 22 * i, 18.6 * i), { h: 0.5 });
    P.f(k.t, circ(cx, cy, 20), { h: 0.9 }); P.f('#111', circ(cx, cy - 2, 7), { h: -0.8 });
    for (let i = 0; i < 18; i++) { const an = P.r() * 6.28, d = 150 + P.r() * 80, x = cx + Math.cos(an) * d, y = cy + Math.sin(an) * d * 0.85; P.f(lighten(k.s, 0.2), star(x, y, 7, 5, 11), { h: 0.8 }); P.f('#222', circ(x, y, 3), { h: -0.5 }); }
    P.f('rgba(10,20,18,0.35)', ell(cx, 460, 120, 12), { h: -0.3 });
  },
  spiny_limpet(P, k) { // side-on armoured shell bristling with barbed spines and a hooked foot
    P.f(darken(k.p, 0.1), (g) => { g.moveTo(70, 380); g.quadraticCurveTo(256, 60, 442, 380); g.closePath(); }, { h: 0.5 });
    for (let i = 0; i < 17; i++) { const a = Math.PI + 0.12 + (i / 16) * (Math.PI - 0.24), bx = 256 + Math.cos(a) * 170, by = 360 + Math.sin(a) * 270 * 0.78, tx = 256 + Math.cos(a) * 250, ty = 360 + Math.sin(a) * 340 * 0.95 - 8; P.f(i % 2 ? k.t : lighten(k.s, 0.1), poly([[bx - 12, by + 12], [tx, ty], [bx + 12, by + 12]]), { h: 0.9 }); P.s('#16221c', 2, poly([[bx, by], [tx, ty]], false), { h: -0.2 }); }
    for (let j = 1; j < 5; j++) P.s(k.s, 4, (g) => { g.moveTo(80 + j * 14, 378 - j * 8); g.quadraticCurveTo(256, 120 + j * 44, 432 - j * 14, 378 - j * 8); }, { h: 0.6 });
    P.f('#0c1612', (g) => { g.moveTo(40, 380); g.lineTo(472, 380); g.lineTo(440, 430); g.quadraticCurveTo(256, 470, 72, 430); g.closePath(); }, { h: 0.2 });
    for (let i = 0; i < 8; i++) P.f('#0c1612', poly([[70 + i * 52, 410], [96 + i * 52, 410], [83 + i * 52, 464]]), { h: 0.6 });
    P.f(k.g, circ(256, 200, 9), { glow: k.g, h: 0.7 }); P.halo(256, 200, 50, k.g, 0.5);
  },
  inkwell_leviathan(P, k) { // brimming inkwell, tentacles spiral out, ink-blot splatter and pearl eye
    P.f('#0a0c14', (g) => { g.moveTo(180, 260); g.quadraticCurveTo(160, 440, 214, 450); g.lineTo(298, 450); g.quadraticCurveTo(352, 440, 332, 260); g.closePath(); }, { h: 0.7, rough: 0.2, metal: 0.4 });
    P.f(k.t, ell(256, 258, 78, 22), { h: 0.9, glow: darken(k.g, 0.5) }); P.f('#06060a', ell(256, 262, 64, 14), { h: -0.4 });
    P.s('rgba(220,200,255,0.4)', 5, (g) => g.arc(256, 380, 70, 2.4, 3.6), { h: 0.9 });
    for (let t = 0; t < 6; t++) { const sg = t % 2 ? 1 : -1, y0 = 250, ph = t * 0.5; P.s(mix(k.p, k.t, 0.35 + t * 0.06), 34 - t * 3, (g) => { g.moveTo(256 + sg * 10, y0); for (let u = 0; u <= 1; u += 0.05) g.lineTo(256 + sg * (30 + u * 170) + Math.sin(u * 7 + ph) * 36, y0 - u * (190 + t * 12) + Math.cos(u * 9) * 10); }, { h: 0.7, rough: 0.35 }); for (let u = 0.1; u < 0.95; u += 0.1) P.f(k.g, circ(256 + sg * (30 + u * 170) + Math.sin(u * 7 + ph) * 36, y0 - u * (190 + t * 12) + Math.cos(u * 9) * 10 + 6, 3.4 * (1 - u * 0.5)), { glow: darken(k.g, 0.3), h: 0.9 }); }
    P.f('#000', ell(256, 100, 22, 14), { h: -0.3 }); P.f(k.g, circ(256, 100, 8), { glow: k.g, h: 0.8 }); P.halo(256, 100, 60, k.g, 0.55);
    for (let i = 0; i < 22; i++) P.f('#05050c', circ(30 + P.r() * 450, 340 + P.r() * 150, 3 + P.r() * 13), { h: 0.3 });
  },
  marrowgrinder(P, k) { // stone mortar crushing a heap of bones under a giant femur pestle, bone-dust cloud
    P.f('rgba(0,0,0,0.25)', ell(256, 474, 190, 16), { h: -0.2 });
    P.f('#4a4038', poly([[84, 296], [428, 296], [384, 440], [128, 440]]), { h: 0.6, rough: 0.9 }); P.f('#3a322c', poly([[84, 296], [140, 296], [176, 440], [128, 440]]), { h: 0.35 });
    P.s('rgba(0,0,0,0.45)', 3, (g) => { g.moveTo(300, 330); g.lineTo(330, 372); g.lineTo(312, 404); g.moveTo(180, 320); g.lineTo(204, 356); }, { h: -0.5 });
    P.f('#5a5046', rect(176, 440, 160, 30), { h: 0.7 }); P.f('#5e5448', ell(256, 296, 172, 30), { h: 0.8 }); P.f('#18120e', ell(256, 298, 150, 21), { h: -0.7 });
    bone(P, 150, 288, 262, 258, 13, k.s); bone(P, 372, 290, 250, 262, 13, k.s); bone(P, 186, 270, 330, 276, 11, mix(k.s, '#8a7a5a', 0.4)); skullAt(P, 196, 254, 56, k.s, '#171310', k.g); skullAt(P, 318, 262, 46, mix(k.s, '#c8b890', 0.3), '#171310', k.g);
    P.s(k.s, 36, poly([[410, 52], [290, 232]], false), { h: 0.8, rough: 0.7 }); P.s(darken(k.s, 0.25), 6, poly([[418, 66], [300, 240]], false), { h: 0.3 }); P.f(k.s, circ(418, 40, 30), { h: 0.8 }); P.f(k.s, circ(446, 70, 26), { h: 0.8 }); P.f(k.s, circ(284, 240, 24), { h: 0.8 });
    for (let i = 0; i < 9; i++) P.f('rgba(222,214,196,0.5)', circ(210 + P.r() * 130, 210 + P.r() * 60, 12 + P.r() * 22), { h: 0.2 });
    for (let i = 0; i < 14; i++) P.f(k.s, poly([[130 + P.r() * 250, 130 + P.r() * 120], [138 + P.r() * 250, 126 + P.r() * 120], [134 + P.r() * 250, 140 + P.r() * 120]]), { h: 0.5 });
    for (let i = 0; i < 5; i++) P.s('#4a4038', 7, poly([[60 + i * 90, 482], [96 + i * 90, 470]], false), { h: 0.5 });
    P.halo(256, 270, 140, k.g, 0.22);
  },
  veiled_sharkstalker(P, k) { // dorsal fin slicing a veil of mist, gill slashes, ranks of serrated teeth
    P.f(mix(k.p, '#fff', 0.1), poly([[100, 400], [210, 120], [250, 40], [276, 150], [420, 400]]), { h: 0.65 }); P.s(k.t, 5, poly([[250, 40], [276, 150], [420, 400]], false), { h: 0.9 });
    for (let i = 0; i < 4; i++) P.s('rgba(8,14,20,0.8)', 7, poly([[220 - i * 6, 250 + i * 34], [262 - i * 6, 232 + i * 34]], false), { h: -0.6 });
    P.f(k.s, (g) => { g.moveTo(40, 410); for (let x = 40; x <= 470; x += 22) g.lineTo(x, 410 + ((x / 22) % 2 ? 56 : 8)); g.lineTo(470, 500); g.lineTo(40, 500); g.closePath(); }, { h: 0.85 });
    P.f('#10161c', rect(40, 400, 430, 18), { h: -0.3 });
    for (let i = 0; i < 6; i++) P.f(k.s, (g) => { g.moveTo(0, 150 + i * 44); for (let x = 0; x <= 512; x += 16) g.lineTo(x, 150 + i * 44 + Math.sin(x * 0.03 + i * 2) * 14); g.lineTo(512, 170 + i * 44); g.lineTo(0, 170 + i * 44); }, { h: 0.1 });
    P.f(k.g, circ(236, 230, 7), { glow: k.g, h: 0.7 }); P.halo(236, 230, 40, k.g, 0.5);
  },
  cinderwyrm(P, k) { // coiled scaled wyrm, magma fissures glowing through the plates, horned head
    const coil = []; for (let u = 0; u <= 1; u += 0.02) { const a = u * 9.6 + 0.4, r = 170 - u * 130; coil.push([256 + Math.cos(a) * r, 262 + Math.sin(a) * r * 0.86]); }
    P.s(darken(k.p, 0.2), 54, curve(coil), { h: 0.5, rough: 0.7 }); P.s(k.s, 40, curve(coil), { h: 0.7, rough: 0.5 });
    for (let i = 0; i < coil.length; i += 2) P.s(darken(k.s, 0.4), 3, poly([[coil[i][0] - 14, coil[i][1] - 9], [coil[i][0] + 14, coil[i][1] + 9]], false), { h: -0.4 });
    P.s(k.g, 5, curve(coil), { glow: k.g, h: 0.1, gw: 6 }); P.halo(256, 262, 190, k.g, 0.2);
    const hx = coil[coil.length - 1][0], hy = coil[coil.length - 1][1]; P.f(k.p, poly([[hx - 40, hy - 24], [hx + 36, hy - 12], [hx + 62, hy + 10], [hx + 34, hy + 34], [hx - 36, hy + 20]]), { h: 0.8 });
    P.f(k.t, poly([[hx - 30, hy - 24], [hx - 56, hy - 70], [hx - 12, hy - 28]]), { h: 0.9 }); P.f(k.t, poly([[hx + 6, hy - 18], [hx + 14, hy - 66], [hx + 26, hy - 14]]), { h: 0.9 });
    P.f(k.g, circ(hx + 16, hy - 2, 7), { glow: k.g, h: 0.9 }); P.f(k.g, poly([[hx + 40, hy + 14], [hx + 70, hy + 20], [hx + 40, hy + 26]]), { glow: k.g, h: 0.6 });
    P.s(k.g, 3, (g) => { for (let i = 0; i < 22; i++) { const x = 40 + P.r() * 430, y = 40 + P.r() * 430; g.moveTo(x, y); g.lineTo(x + (P.r() - 0.5) * 50, y + 20 + P.r() * 30); } }, { glow: k.g, h: 0.1 });
  },
  wickfire_soul(P, k) { // tall tallow candle, soul-flame with a screaming face, wax runs, drifting souls
    P.f('#cfd8c8', rect(206, 230, 100, 210), { h: 0.55 }); P.f('#aab8a8', rect(206, 230, 22, 210), { h: 0.3 });
    for (const [x, w, l] of [[222, 12, 80], [262, 14, 120], [288, 10, 56]]) P.f('#e8f0e0', (g) => { g.moveTo(x, 230); g.lineTo(x + w, 230); g.lineTo(x + w, 230 + l); g.arc(x + w / 2, 230 + l, w / 2, 0, Math.PI); g.closePath(); }, { h: 0.9 });
    P.f('#10201a', rect(252, 190, 8, 44), { h: 0.8 }); P.f(darken(k.g, 0.5), flameShape(256, 140, 78, 176), { glow: darken(k.g, 0.35), h: 0.3 }); P.f(k.g, flameShape(256, 150, 52, 130), { glow: k.g, h: 0.4 }); P.f('#eaffee', flameShape(256, 168, 26, 76), { glow: '#cfffe0', h: 0.5 });
    P.f('#052010', ell(244, 138, 7, 12), { h: -0.4 }); P.f('#052010', ell(270, 138, 7, 12), { h: -0.4 }); P.f('#052010', ell(257, 168, 9, 18), { h: -0.4 });
    P.halo(256, 150, 170, k.g, 0.6);
    for (let i = 0; i < 7; i++) { const x = 70 + i * 62, y = 70 + (i % 3) * 36 + P.r() * 30; P.f('rgba(190,255,210,0.7)', (g) => { g.arc(x, y, 12, Math.PI, 0); g.lineTo(x + 12, y + 28); g.lineTo(x + 4, y + 20); g.lineTo(x - 4, y + 30); g.lineTo(x - 12, y + 22); g.closePath(); }, { glow: darken(k.g, 0.4), h: 0.3 }); P.f('#052010', circ(x - 4, y, 2.4), { h: -0.2 }); P.f('#052010', circ(x + 4, y, 2.4), { h: -0.2 }); }
  },
  ashbound_exile(P, k) { // banished ember bound in a broken chain, ash drifts, cross-struck brand
    P.f('#4a4644', circ(256, 256, 170), { h: 0.2 }); for (let i = 0; i < 70; i++) P.f(`rgba(${i % 2 ? '30,28,28' : '160,154,150'},0.3)`, circ(P.r() * 512, P.r() * 512, 3 + P.r() * 10), { h: 0.15 });
    const links = 14; for (let i = 0; i < links; i++) { if (i === 3 || i === 4) continue; const a = (i / links) * Math.PI * 2, x = 256 + Math.cos(a) * 168, y = 256 + Math.sin(a) * 168; P.s('#262322', 11, ell(x, y, 24, 12, a + Math.PI / 2), { h: 0.9, rough: 0.5, metal: 0.8 }); P.s('#8a847e', 2.5, ell(x, y, 24, 12, a + Math.PI / 2), { h: 1 }); }
    for (const sg of [-1, 1]) { const a = (3.5 / links) * Math.PI * 2, x = 256 + Math.cos(a) * 168 + sg * 20, y = 256 + Math.sin(a) * 168 + sg * 18; P.f('#2a2726', poly([[x - 14, y - 14], [x + 14, y - 6], [x + 4, y + 12]]), { h: 0.8 }); }
    P.f(darken(k.g, 0.45), flameShape(256, 266, 90, 190), { glow: darken(k.g, 0.35), h: 0.25 }); P.f(k.g, flameShape(256, 276, 56, 130), { glow: k.g, h: 0.4 }); P.f('#fff0c0', flameShape(256, 296, 26, 70), { glow: '#ffe0a0', h: 0.5 });
    P.s('#16110e', 20, poly([[168, 168], [344, 344]], false), { h: -0.7 }); P.s('#16110e', 20, poly([[344, 168], [168, 344]], false), { h: -0.7 }); P.s(k.g, 4, poly([[172, 172], [340, 340]], false), { glow: k.g, h: -0.2 }); P.s(k.g, 4, poly([[340, 172], [172, 340]], false), { glow: k.g, h: -0.2 });
    P.halo(256, 270, 180, k.g, 0.35);
  },
  briar_bloom(P, k) { // full rose bloom with spiralled petals, thorned briar vines, falling petals
    for (let ring = 6; ring >= 1; ring--) for (let i = 0; i < 5 + ring; i++) { const a = (i / (5 + ring)) * Math.PI * 2 + ring * 0.4, d = ring * 20, x = 256 + Math.cos(a) * d, y = 220 + Math.sin(a) * d * 0.9; P.f(mix(k.p, k.s, 0.1 + (6 - ring) * 0.08), ell(x, y, 28 + ring * 4, 22 + ring * 3, a), { h: 0.35 + (6 - ring) * 0.1 }); P.s(darken(k.p, 0.35), 2, ell(x, y, 28 + ring * 4, 22 + ring * 3, a), { h: -0.2 }); }
    P.f(darken(k.p, 0.4), circ(256, 220, 12), { h: -0.6 });
    for (const sg of [-1, 1]) { P.s(k.t, 11, (g) => { for (let u = 0; u <= 1; u += 0.04) g.lineTo(256 + sg * (60 + u * 180) + Math.sin(u * 8) * 26, 340 + u * 150 - Math.sin(u * 6) * 40); }, { h: 0.7 }); for (let u = 0.08; u < 1; u += 0.09) { const x = 256 + sg * (60 + u * 180) + Math.sin(u * 8) * 26, y = 340 + u * 150 - Math.sin(u * 6) * 40; P.f('#a8c898', poly([[x - 5, y], [x + 5, y], [x + sg * 6, y - 22]]), { h: 0.9 }); P.f(k.t, ell(x + sg * 20, y + 12, 18, 8, sg * 0.6), { h: 0.5 }); } }
    for (let i = 0; i < 14; i++) P.f(i % 3 ? lighten(k.p, 0.25) : k.s, ell(30 + P.r() * 450, 20 + P.r() * 470, 8, 5, P.r() * 3), { h: 0.3 });
  },
  regal_tide(P, k) { // state crown riding a breaking wave, pearl-strung gold braid, spray flecks
    for (let j = 0; j < 5; j++) P.f(mix(k.s, '#fff', j * 0.13), (g) => { g.moveTo(0, 512); for (let x = 0; x <= 512; x += 10) g.lineTo(x, 330 + j * 28 + Math.sin(x * 0.03 + j) * 24); g.lineTo(512, 512); g.closePath(); }, { h: 0.2 + j * 0.1 });
    P.f(mix(k.s, '#fff', 0.2), (g) => { g.moveTo(60, 400); g.bezierCurveTo(60, 230, 270, 200, 340, 330); g.bezierCurveTo(300, 300, 250, 300, 210, 360); g.bezierCurveTo(170, 380, 110, 400, 60, 400); }, { h: 0.7 });
    P.f(k.t, poly([[170, 250], [186, 150], [226, 200], [256, 110], [286, 200], [326, 150], [342, 250]]), { h: 0.9, rough: 0.28, metal: 0.95 }); P.f(k.t, rect(166, 244, 180, 26), { h: 1, metal: 0.9, rough: 0.3 }); P.f('#3a7aff', circ(256, 214, 12), { glow: '#142a60', h: 0.9 }); for (const [x, y] of [[256, 106], [186, 148], [326, 148]]) P.f('#fffbe8', circ(x, y, 8), { glow: '#a89860', h: 1 });
    for (let i = 0; i < 18; i++) P.f('rgba(255,255,255,0.8)', circ(120 + P.r() * 270, 300 + P.r() * 80, 2 + P.r() * 5), { h: 0.6 });
    for (let i = 0; i < 12; i++) P.f('#fffbe8', circ(30 + i * 40, 66 + Math.sin(i) * 18, 7), { h: 0.9, glow: '#58502a' });
  },
  aurum_firebird(P, k) { // phoenix with fanned wings and trailing tail plumes, solar disc halo
    P.halo(256, 220, 230, k.g, 0.5); P.f(darken(k.p, 0.1), circ(256, 230, 170), { h: 0.1 }); P.s(k.t, 6, circ(256, 230, 170), { h: 0.7, metal: 0.8, rough: 0.3 });
    for (const sg of [-1, 1]) for (let i = 0; i < 9; i++) { const a = -0.4 - i * 0.2; P.f(i % 2 ? k.t : k.s, (g) => { g.moveTo(256 + sg * 28, 240); g.quadraticCurveTo(256 + sg * (150 + i * 8) * Math.cos(a + 0.6), 240 - Math.sin(-a) * 160 - 60, 256 + sg * (210 - i * 8), 60 + i * 26); g.quadraticCurveTo(256 + sg * (140 + i * 4), 150 + i * 22, 256 + sg * 28, 262); }, { h: 0.4 + i * 0.05, glow: i % 3 === 0 ? darken(k.g, 0.55) : null, metal: 0.6, rough: 0.4 }); }
    P.f(k.t, ell(256, 250, 34, 56), { h: 0.9, metal: 0.8, rough: 0.3, glow: darken(k.g, 0.6) }); P.f(k.t, circ(256, 180, 28), { h: 0.9, metal: 0.8 }); P.f('#d83a1a', poly([[256, 130], [240, 150], [256, 120], [272, 150]]), { h: 0.9, glow: '#802010' });
    P.f(k.g, poly([[232, 176], [214, 188], [232, 190]]), { glow: k.g, h: 0.9 }); P.f('#3a1000', circ(262, 176, 5), { glow: k.g, h: 0.2 });
    for (let i = 0; i < 7; i++) P.s(i % 2 ? '#e8501a' : k.t, 12, (g) => { g.moveTo(256, 300); g.quadraticCurveTo(256 + (i - 3) * 40, 400, 256 + (i - 3) * 62, 490); }, { h: 0.7, glow: i % 2 ? '#a02a08' : null });
  },
  saltpine_ranger(P, k) { // tall salt-crusted pine over a trail-blaze compass, crossed oar and bow
    P.f('#5a4a2a', rect(244, 330, 24, 90), { h: 0.7 }); for (let i = 0; i < 6; i++) P.f(i % 2 ? '#2f6a38' : '#3d8a46', poly([[256 - (40 + i * 22), 140 + i * 38], [256, 40 + i * 38], [256 + (40 + i * 22), 140 + i * 38]]), { h: 0.55 + i * 0.05 });
    for (let i = 0; i < 24; i++) P.f('rgba(255,255,255,0.65)', circ(180 + P.r() * 150, 80 + P.r() * 240, 2 + P.r() * 3), { h: 0.5 });
    P.s(k.t, 5, circ(256, 440, 38), { h: 0.7 }); P.f(k.t, poly([[256, 410], [262, 440], [256, 470], [250, 440]]), { h: 0.8 }); P.f('#b83a2a', poly([[256, 410], [262, 440], [250, 440]]), { h: 0.9 });
    P.s('#6a4a2a', 10, poly([[70, 470], [200, 330]], false), { h: 0.8 }); P.f('#8a6a3a', poly([[40, 490], [76, 440], [96, 462]]), { h: 0.7 });
    P.s('#6a4a2a', 6, (g) => g.arc(440, 320, 110, 2.2, 4.1), { h: 0.8 }); P.s('#e8dcc0', 2, poly([[372, 250], [372, 386]], false), { h: 0.5 });
    for (const [x, y] of [[90, 120], [420, 110], [100, 280]]) P.f(k.t, poly([[x, y - 24], [x + 20, y], [x, y + 24], [x - 20, y]]), { h: 0.7 });
  },
  coral_reef(P, k) { // branching staghorn coral, a striped reef fish, bubble trails
    for (let b = 0; b < 7; b++) { const bx = 70 + b * 62, col = ['#f08060', '#f4c0a8', '#e8508a', '#f0a030', '#ff7a5a', '#d84a7a', '#f6d0b0'][b]; const grow = (x, y, a, len, w, depth) => { if (depth > 3 || len < 18) return; const x2 = x + Math.cos(a) * len, y2 = y + Math.sin(a) * len; P.s(col, w, poly([[x, y], [x2, y2]], false), { h: 0.5 + depth * 0.1 }); P.f(lighten(col, 0.3), circ(x2, y2, w * 0.6), { h: 0.9, glow: depth > 2 ? darken(k.g, 0.6) : null }); grow(x2, y2, a - 0.5, len * 0.7, w * 0.7, depth + 1); grow(x2, y2, a + 0.5, len * 0.7, w * 0.7, depth + 1); }; grow(bx, 490, -Math.PI / 2 + (b - 3) * 0.1, 96 + (b % 3) * 14, 16, 0); }
    P.f('#f0a030', (g) => { g.moveTo(180, 220); g.quadraticCurveTo(260, 150, 340, 220); g.quadraticCurveTo(300, 250, 340, 280); g.quadraticCurveTo(260, 340, 180, 280); g.quadraticCurveTo(210, 250, 180, 220); }, { h: 0.7 }); P.f('#1a2a3a', circ(222, 232, 8), { h: -0.3 }); P.f('#fff', circ(220, 230, 3), { h: 0.9 });
    for (let i = 0; i < 4; i++) P.s('#1a2a3a', 8, poly([[250 + i * 18, 190 + i * 4], [250 + i * 18, 280 - i * 4]], false), { h: -0.2 });
    for (let i = 0; i < 16; i++) { const x = 50 + P.r() * 410, y = 40 + P.r() * 160, rr = 4 + P.r() * 14; P.s(k.g, 3, circ(x, y, rr), { glow: darken(k.g, 0.45), h: 0.4 }); }
  },
  midnight_corsair(P, k) { // silvered skull under a corsair's tricorn over crossed scimitars, star-scatter
    for (const sg of [-1, 1]) sword(P, 256, 270, sg * 0.62, 330, '#c0c8d8', '#8a8a90');
    P.f('#080808', poly([[130, 210], [256, 70], [382, 210], [340, 190], [256, 170], [172, 190]]), { h: 0.6 }); P.s('#8a8a90', 5, poly([[130, 210], [256, 70], [382, 210]], false), { h: 0.9, metal: 0.8 });
    P.f(k.t, star(256, 120, 5, 8, 20), { h: 0.9, glow: darken(k.g, 0.6) }); skullAt(P, 256, 270, 150, '#e6ecf4', '#080810', k.g);
    P.f('#080808', poly([[200, 328], [312, 328], [340, 372], [172, 372]]), { h: 0.3 });
    for (let i = 0; i < 26; i++) P.f(k.g, star(20 + P.r() * 470, 20 + P.r() * 470, 4, 1.5, 5 + P.r() * 5), { glow: darken(k.g, 0.35), h: 0.5 });
  },
  ochre_trader(P, k) { // balance scales weighing coin against a cargo bale, striped crate marks
    P.s('#3a2410', 10, poly([[256, 100], [256, 440]], false), { h: 0.8 }); P.s('#3a2410', 12, poly([[110, 140], [402, 140]], false), { h: 0.8 }); P.f(k.t, circ(256, 98, 20), { h: 0.9, metal: 0.8 }); P.f('#3a2410', rect(190, 436, 132, 22), { h: 0.8 });
    for (const [x, load] of [[110, 'bale'], [402, 'coin']]) {
      P.s('#3a2410', 3, poly([[x, 140], [x - 54, 250], [x + 54, 250], [x, 140]], false), { h: 0.5 }); P.f(k.t, (g) => { g.moveTo(x - 66, 250); g.quadraticCurveTo(x, 300, x + 66, 250); g.closePath(); }, { h: 0.9, metal: 0.7 });
      if (load === 'bale') { P.f('#e8d4a0', rect(x - 40, 190, 80, 62), { h: 0.7 }); for (let i = 0; i < 4; i++) P.s('#9a5a2a', 4, poly([[x - 40 + i * 24, 190], [x - 40 + i * 24, 252]], false), { h: 0.9 }); }
      else for (let i = 0; i < 5; i++) { P.f(k.t, ell(x - 28 + (i % 3) * 26, 244 - Math.floor(i / 3) * 16, 17, 7), { h: 0.9, metal: 0.9, rough: 0.25 }); P.s(darken(k.t, 0.4), 1.5, ell(x - 28 + (i % 3) * 26, 244 - Math.floor(i / 3) * 16, 11, 4), { h: 0.3 }); }
    }
    for (let i = 0; i < 4; i++) { const x = 60 + i * 110; P.f(['#c4521e', '#e8d4a0', '#3a2410', '#d8a030'][i], rect(x, 300 + (i % 2) * 20, 82, 70), { h: 0.5 }); P.s('#2a1808', 3, poly([[x, 300 + (i % 2) * 20], [x + 82, 370 + (i % 2) * 20]], false), { h: 0.7 }); P.s('#2a1808', 3, poly([[x + 82, 300 + (i % 2) * 20], [x, 370 + (i % 2) * 20]], false), { h: 0.7 }); }
  },
  lanternkeeper(P, k) { // great horn-glass storm lantern, radiating beams, keeper's ring of keys, moths
    for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; P.f('rgba(255,224,150,0.20)', poly([[256, 262], [256 + Math.cos(a) * 340, 262 + Math.sin(a) * 340], [256 + Math.cos(a + 0.12) * 340, 262 + Math.sin(a + 0.12) * 340]]), { glow: i % 2 ? '#3a2808' : null, h: 0.05 }); }
    P.f(k.t, poly([[196, 120], [316, 120], [330, 150], [182, 150]]), { h: 0.9, metal: 0.9, rough: 0.3 }); P.s(k.t, 9, (g) => g.arc(256, 96, 40, Math.PI, 0), { h: 0.9, metal: 0.9 });
    P.f('rgba(255,236,170,0.55)', poly([[196, 154], [316, 154], [330, 400], [182, 400]]), { glow: '#8a6a20', h: 0.1 }); P.f(k.g, flameShape(256, 290, 54, 130), { glow: k.g, h: 0.5 }); P.f('#fff6d0', flameShape(256, 304, 26, 70), { glow: '#fff0b0', h: 0.6 });
    for (const x of [196, 256, 316]) P.s(k.t, 7, poly([[x - (x - 256) * 0.1, 152], [x + (x - 256) * 0.1, 402]], false), { h: 0.9, metal: 0.9 });
    P.f(k.t, rect(172, 400, 168, 28), { h: 0.9, metal: 0.9, rough: 0.3 }); P.halo(256, 290, 150, k.g, 0.7);
    for (let i = 0; i < 5; i++) { const x = 70 + i * 90, y = 450 + (i % 2) * 14; P.s(k.t, 5, circ(x, y, 14), { h: 0.8, metal: 0.8 }); P.f(k.t, rect(x - 3, y + 12, 6, 34), { h: 0.8 }); P.f(k.t, rect(x - 3, y + 36, 14, 6), { h: 0.8 }); }
    for (const [x, y] of [[100, 120], [420, 160], [120, 300]]) { P.f('#d8cfc0', ell(x - 12, y, 14, 7, -0.5), { h: 0.4 }); P.f('#d8cfc0', ell(x + 12, y, 14, 7, 0.5), { h: 0.4 }); }
  },
  stormcaller(P, k) { // forked bolt through a spiral storm eye, rolling cloud arms
    for (let i = 0; i < 7; i++) P.s(mix(k.p, k.s, i / 8), 26 - i * 2.5, (g) => { for (let u = 0; u <= 1; u += 0.03) { const a = u * 8 + i * 0.9, r = 20 + u * 200; g.lineTo(256 + Math.cos(a) * r, 256 + Math.sin(a) * r * 0.86); } }, { h: 0.3 + i * 0.05 });
    P.f(darken(k.p, 0.55), circ(256, 256, 36), { h: -0.4 });
    P.f(k.t, poly([[300, 20], [186, 258], [250, 252], [200, 490], [352, 200], [280, 208], [340, 20]]), { h: 0.95, glow: k.g, metal: 0.6, rough: 0.3 }); P.f(k.g, poly([[300, 40], [212, 252], [270, 246], [232, 440], [326, 214], [262, 220], [318, 40]]), { glow: k.g, h: 0.9 });
    P.halo(256, 256, 220, k.g, 0.45);
    for (let i = 0; i < 4; i++) P.s(k.g, 3, (g) => { const x0 = 40 + i * 130, y0 = 40 + (i % 2) * 400; g.moveTo(x0, y0); for (let u = 1; u < 6; u++) g.lineTo(x0 + (P.r() - 0.4) * 60, y0 + u * 14 * (i % 2 ? -1 : 1)); }, { glow: k.g, h: 0.4 });
  },
  brass_clockwork(P, k) { // great meshing gear train around an astrolabe clock face, roman ticks, pivot screws
    gear(P, 256, 256, 188, 164, 20, '#6a4a1c', '#2a1a08'); gear(P, 110, 110, 74, 62, 12, k.t, '#2a1a08'); gear(P, 402, 120, 62, 52, 10, '#a8864a', '#2a1a08'); gear(P, 130, 408, 56, 46, 9, '#a8864a', '#2a1a08'); gear(P, 396, 400, 82, 70, 14, k.t, '#2a1a08');
    P.f('#efe6c4', circ(256, 256, 140), { h: 0.35 }); P.s(k.t, 10, circ(256, 256, 140), { h: 0.9, metal: 0.9, rough: 0.3 });
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2 - Math.PI / 2; P.s('#2a1a08', i % 3 ? 4 : 8, poly([[256 + Math.cos(a) * 112, 256 + Math.sin(a) * 112], [256 + Math.cos(a) * 130, 256 + Math.sin(a) * 130]], false), { h: -0.5 }); }
    P.s('#2a1a08', 9, poly([[256, 256], [256, 160]], false), { h: 0.9 }); P.s('#8a2a1a', 6, poly([[256, 256], [320, 296]], false), { h: 0.95 }); P.f(k.t, circ(256, 256, 15), { h: 1, metal: 1 }); P.f(k.g, circ(256, 256, 6), { glow: k.g, h: 1 });
    P.s(k.g, 2.5, circ(256, 256, 98), { glow: darken(k.g, 0.4), h: 0.4 }); for (const [x, y] of [[110, 110], [402, 120], [396, 400], [130, 408]]) P.f(lighten(k.t, 0.3), circ(x, y, 7), { h: 1 });
  },
  sunken_pearl(P, k) { // gaping scalloped oyster cradling a luminous pearl, bubble chains, drowned light shafts
    for (let i = 0; i < 5; i++) P.f('rgba(190,230,255,0.13)', poly([[90 + i * 80, 0], [150 + i * 80, 0], [250 + i * 40, 512], [190 + i * 40, 512]]), { h: 0.05 });
    P.f(darken(k.s, 0.2), (g) => { g.moveTo(66, 340); g.bezierCurveTo(66, 130, 446, 130, 446, 340); g.lineTo(66, 340); }, { h: 0.45 });
    for (let i = 0; i < 12; i++) { const x = 66 + i * 31.7; P.s('rgba(20,40,60,0.5)', 3, (g) => { g.moveTo(256, 340); g.quadraticCurveTo(x, 230, x, 190 + Math.abs(i - 5.5) * 12); }, { h: -0.4 }); }
    P.f(mix(k.s, '#fff', 0.35), (g) => { g.moveTo(66, 340); g.bezierCurveTo(80, 470, 432, 470, 446, 340); g.closePath(); }, { h: 0.5 }); P.f('#f6e8f2', ell(256, 340, 156, 26), { h: 0.9, glow: '#403848' });
    P.f('#fffaff', circ(256, 306, 62), { h: 0.9, glow: '#9a88a8', rough: 0.15, metal: 0.4 }); P.f('rgba(190,230,255,0.7)', circ(236, 286, 22), { h: 1, glow: '#4a6a7a' }); P.halo(256, 306, 140, k.g, 0.7);
    for (let c = 0; c < 3; c++) for (let i = 0; i < 6; i++) P.s('rgba(220,245,255,0.8)', 3, circ(100 + c * 160 + Math.sin(i + c) * 14, 230 - i * 34, 5 + i * 2), { h: 0.5, glow: '#223a44' });
  },
  tidecaller(P, k) { // trident planted in a spiral conch, concentric sound-ripples, riding gulls
    for (let i = 1; i < 8; i++) P.s(mix(k.s, k.t, i / 9), 5, circ(256, 300, 40 + i * 28), { h: 0.35, glow: i % 2 ? darken(k.g, 0.7) : null });
    P.f('#f2ebdd', (g) => { g.moveTo(130, 380); g.quadraticCurveTo(110, 250, 250, 270); g.quadraticCurveTo(392, 290, 382, 390); g.quadraticCurveTo(300, 440, 130, 380); }, { h: 0.7 });
    P.s('#c88a6a', 4, (g) => { for (let u = 0; u < 5.5; u += 0.1) g.lineTo(316 + Math.cos(u * 1.4) * (70 - u * 11), 336 + Math.sin(u * 1.4) * (50 - u * 8)); }, { h: 0.9 });
    for (let i = 0; i < 6; i++) P.s('#dcc6ac', 3, (g) => { g.moveTo(140 + i * 26, 380 - i * 4); g.quadraticCurveTo(160 + i * 30, 290, 230 + i * 12, 280); }, { h: 0.4 });
    P.s('#1c4a6a', 15, poly([[256, 480], [256, 60]], false), { h: 0.9, metal: 0.8, rough: 0.3, glow: darken(k.g, 0.6) }); for (const sg of [-1, 1]) { P.s('#1c4a6a', 12, (g) => { g.moveTo(256, 190); g.quadraticCurveTo(256 + sg * 86, 190, 256 + sg * 86, 96); }, { h: 0.9, metal: 0.8 }); P.f('#1c4a6a', poly([[256 + sg * 86 - 12, 104], [256 + sg * 86 + 12, 104], [256 + sg * 86, 34]]), { h: 1, metal: 0.8 }); }
    P.f('#1c4a6a', poly([[244, 104], [268, 104], [256, 22]]), { h: 1, metal: 0.8, glow: darken(k.g, 0.6) }); P.halo(256, 70, 80, k.g, 0.4);
    for (const [x, y] of [[90, 90], [420, 130]]) { P.s('#f4f8fa', 5, (g) => { g.moveTo(x - 34, y); g.quadraticCurveTo(x - 14, y - 22, x, y); g.quadraticCurveTo(x + 14, y - 22, x + 34, y); }, { h: 0.6 }); }
  },
  gallowglass(P, k) { // gallows frame, an hourglass in place of the noose, chained coin, crimson sand
    P.s('#1a1410', 22, poly([[84, 470], [84, 70], [330, 70]], false), { h: 0.8 }); P.s('#1a1410', 14, poly([[84, 150], [150, 76]], false), { h: 0.8 });
    P.s('#6a625a', 3, poly([[256, 78], [256, 150]], false), { h: 0.8 });
    P.s(k.t, 10, poly([[196, 150], [316, 150]], false), { h: 0.9, metal: 0.6 }); P.s(k.t, 10, poly([[196, 420], [316, 420]], false), { h: 0.9, metal: 0.6 });
    P.f('rgba(220,210,190,0.22)', poly([[206, 156], [306, 156], [262, 288], [306, 414], [206, 414], [250, 288]]), { h: 0.1 }); P.s('#d8d0c0', 4, poly([[206, 156], [306, 156], [262, 288], [306, 414], [206, 414], [250, 288]]), { h: 0.9 });
    P.f(k.g, poly([[216, 390], [296, 390], [262, 350], [256, 350]]), { glow: darken(k.g, 0.35), h: 0.6 }); P.f(k.g, poly([[224, 164], [288, 164], [258, 214], [254, 214]]), { glow: darken(k.g, 0.5), h: 0.4 }); P.s(k.g, 3, poly([[256, 214], [256, 350]], false), { glow: k.g, h: 0.3 });
    for (let i = 0; i < 6; i++) P.s('#6a625a', 5, ell(400, 120 + i * 44, 12, 18), { h: 0.9, metal: 0.8 }); P.f(k.t, circ(400, 400, 38), { h: 0.9, metal: 0.9, rough: 0.3 }); skullAt(P, 400, 400, 36, '#2a1a14', '#e8dcc0', null);
    for (let i = 0; i < 4; i++) P.f('#0e0a08', poly([[70 + i * 12, 470], [120 + i * 40, 470], [96 + i * 20, 500]]), { h: 0.3 });
    P.halo(256, 360, 130, k.g, 0.35);
  },
  emerald_smuggler(P, k) { // huge faceted emerald above a false-bottom crate, dagger and hooded lamp
    P.f('#5a3a1a', rect(60, 300, 392, 170), { h: 0.55 }); for (let i = 0; i < 4; i++) P.s('#2a1808', 4, poly([[60, 340 + i * 36], [452, 340 + i * 36]], false), { h: -0.4 }); P.f('#4a2e12', poly([[60, 300], [90, 270], [422, 270], [452, 300]]), { h: 0.5 });
    P.f('#2c6a3c', poly([[256, 60], [370, 130], [340, 290], [256, 330], [172, 290], [142, 130]]), { h: 0.8, glow: '#0a3a18', rough: 0.15, metal: 0.3 });
    P.f('#4ad07a', poly([[256, 60], [370, 130], [256, 170], [142, 130]]), { h: 0.95, glow: '#14602a' }); P.f('#1a4a2a', poly([[256, 170], [340, 290], [256, 330]]), { h: 0.5 }); P.f('#7affaa', poly([[256, 170], [172, 290], [256, 330]]), { h: 0.9, glow: '#2a8a4a' });
    P.s('#d8ffe0', 2.5, poly([[256, 60], [256, 330], [142, 130], [370, 130]], false), { h: 1 }); P.halo(256, 190, 170, k.g, 0.6);
    P.f('#0a2412', rect(228, 270, 56, 38), { h: -0.7 }); P.s(k.t, 5, circ(256, 290, 10), { h: 0.9, metal: 0.9 });
    sword(P, 112, 190, -0.4, 150, '#d0d8d0', k.t); P.f('#1a1a14', (g) => { g.arc(410, 420, 40, Math.PI, 0); g.lineTo(450, 470); g.lineTo(370, 470); g.closePath(); }, { h: 0.7 }); P.f(k.g, circ(410, 438, 9), { glow: k.g, h: 0.8 });
  },
  frostbite(P, k) { // six-fold hoarfrost snowflake, dendritic crystals, breath-fog
    for (let a = 0; a < 6; a++) { const ang = (a / 6) * Math.PI * 2 - Math.PI / 2, ux = Math.cos(ang), uy = Math.sin(ang), px = -uy, py = ux; P.s(k.t, 12, poly([[256, 256], [256 + ux * 210, 256 + uy * 210]], false), { h: 0.9, glow: darken(k.g, 0.6) }); for (const [d, l] of [[70, 56], [120, 76], [160, 44]]) for (const sg of [-1, 1]) P.s(k.t, 8, poly([[256 + ux * d, 256 + uy * d], [256 + ux * (d + l * 0.7) + px * sg * l, 256 + uy * (d + l * 0.7) + py * sg * l]], false), { h: 0.8, glow: darken(k.g, 0.7) }); P.f(lighten(k.t, 0.4), poly([[256 + ux * 210, 256 + uy * 210], [256 + ux * 186 + px * 14, 256 + uy * 186 + py * 14], [256 + ux * 186 - px * 14, 256 + uy * 186 - py * 14]]), { h: 1, glow: k.g }); }
    P.f(k.s, (g) => { for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2, r = i % 2 ? 36 : 54; g.lineTo(256 + Math.cos(a) * r, 256 + Math.sin(a) * r); } g.closePath(); }, { h: 1, glow: k.g, rough: 0.1, metal: 0.3 }); P.halo(256, 256, 190, k.g, 0.35);
    for (let i = 0; i < 70; i++) P.f('rgba(255,255,255,0.7)', circ(P.r() * 512, P.r() * 512, 1.5 + P.r() * 4), { h: 0.7 });
    for (let i = 0; i < 4; i++) P.f('rgba(235,248,255,0.18)', ell(80 + P.r() * 350, 400 + P.r() * 80, 110, 20), { h: 0.05 });
  },
  keg_lords_colours(P, k) { // heraldic achievement: crowned iron-banded keg on a shield, crossed cutlasses, burning fuse, laurel
    for (const sg of [-1, 1]) sword(P, 256, 290, sg * 0.78, 360, '#c8ccd0', k.t);
    P.f(darken(k.p, 0.2), poly([[120, 140], [392, 140], [392, 320], [256, 460], [120, 320]]), { h: 0.55 }); P.s(k.t, 12, poly([[120, 140], [392, 140], [392, 320], [256, 460], [120, 320]]), { h: 0.95, metal: 0.8, rough: 0.35 });
    P.f(k.s, ell(256, 290, 84, 100), { h: 0.7 }); for (let i = -2; i <= 2; i++) P.s(darken(k.s, 0.4), 3, (g) => { g.moveTo(256 + i * 34, 192); g.quadraticCurveTo(256 + i * 44, 290, 256 + i * 34, 388); }, { h: -0.3 });
    for (const y of [222, 290, 358]) P.s('#1c1a18', 13, (g) => g.ellipse(256, y, 83, 17, 0, 0, Math.PI * 2), { h: 0.95, metal: 0.9, rough: 0.4 });
    P.s('#6a4a2a', 5, (g) => { g.moveTo(256, 192); g.quadraticCurveTo(280, 150, 300, 160); }, { h: 0.9 }); P.f(k.g, star(304, 156, 8, 6, 20), { glow: k.g, h: 1 }); P.halo(304, 156, 60, k.g, 0.8);
    P.f(k.t, poly([[190, 140], [204, 84], [230, 116], [256, 70], [282, 116], [308, 84], [322, 140]]), { h: 0.95, metal: 0.95, rough: 0.28 }); for (const [x, y] of [[256, 74], [204, 88], [308, 88]]) P.f('#e0304a', circ(x, y, 6), { glow: '#601020', h: 1 });
    for (const sg of [-1, 1]) for (let i = 0; i < 8; i++) P.f(i % 2 ? '#7aa84a' : '#4a7a3a', ell(256 + sg * (70 + i * 14), 450 - i * 4 - Math.sin(i * 0.4) * 8, 17, 7, sg * -0.5 + i * sg * 0.08), { h: 0.7 });
  },
  blackchalice_pact(P, k) { // blood chalice with dripping rim over a claw-sealed pact scroll, ember wax seals
    P.f('#d8c8a0', rect(70, 330, 372, 150), { h: 0.3 }); P.f('#b8a67a', rect(70, 330, 372, 28), { h: 0.5 }); for (let i = 0; i < 9; i++) P.s('#3a2410', 3, poly([[100 + i * 40, 380 + (i % 3) * 20], [124 + i * 40, 380 + (i % 3) * 20]], false), { h: -0.3 });
    for (const x of [130, 256, 382]) { P.f(k.g, circ(x, 440, 24), { glow: darken(k.g, 0.35), h: 0.9 }); for (let a = 0; a < 3; a++) P.s('#2a0608', 3, poly([[x - 12 + a * 12, 428], [x - 8 + a * 12, 452]], false), { h: -0.4 }); }
    P.f('#2a0a0c', (g) => { g.moveTo(150, 80); g.lineTo(362, 80); g.quadraticCurveTo(372, 230, 280, 252); g.lineTo(276, 320); g.lineTo(346, 336); g.lineTo(346, 360); g.lineTo(166, 360); g.lineTo(166, 336); g.lineTo(236, 320); g.lineTo(232, 252); g.quadraticCurveTo(140, 230, 150, 80); }, { h: 0.8, metal: 0.8, rough: 0.3 });
    P.s(k.t, 7, (g) => { g.moveTo(150, 80); g.lineTo(362, 80); }, { h: 1, metal: 0.9 }); P.f(k.g, ell(256, 92, 100, 16), { glow: k.g, h: 0.3 }); P.f(darken(k.g, 0.25), (g) => { g.moveTo(160, 100); g.quadraticCurveTo(170, 200, 256, 214); g.quadraticCurveTo(342, 200, 352, 100); }, { glow: darken(k.g, 0.4), h: 0.2 });
    for (const [x, l] of [[190, 70], [230, 110], [300, 84], [338, 56]]) { P.f(k.g, (g) => { g.moveTo(x - 6, 96); g.lineTo(x + 6, 96); g.lineTo(x + 6, 96 + l); g.arc(x, 96 + l, 6, 0, Math.PI); g.closePath(); }, { glow: k.g, h: 0.6 }); }
    P.f('#10080a', circ(256, 190, 40), { h: 0.9 }); skullAt(P, 256, 190, 52, '#e8d8cc', '#3a0608', k.g); P.halo(256, 150, 190, k.g, 0.35);
  },
};

/** per-set secondary trims, border, damage; [name, colour, glow] with t=trim s=secondary p=primary g=glow */
const SPEC = {
  deckhand: { fore: ['patches'], miz: ['tally'], border: 'stitch', tear: ['frayed', 'frayed', 'none'], panels: 6 },
  bilgewater: { fore: ['patches', 's'], miz: ['stripes', 't'], border: 'rope', tear: ['frayed', 'frayed', 'frayed'], panels: 7 },
  commodore: { fore: ['chevron', 't'], miz: ['pennants', 't'], border: 'bullion', tear: ['none', 'none', 'none'] },
  crowned_regent: { fore: ['diamonds', 't', 'g'], miz: ['pennants', 't'], border: 'bullion', tear: ['scallop', 'scallop', 'scallop'], clothMix: ['#efe3c2'] },
  old_salt: { fore: ['anchors', 't'], miz: ['stripes', 't'], border: 'rope', tear: ['frayed', 'frayed', 'frayed'], grime: 1 },
  spire_laurel: { fore: ['chevron', 't'], miz: ['bands', 't'], border: 'bullion', tear: ['none', 'none', 'none'] },
  victors_spire: { fore: ['chevron', 't', 'g'], miz: ['bands', 't'], border: 'bullion', tear: ['none', 'none', 'none'] },
  nightwake: { fore: ['runes', 'g', 'g'], miz: ['waves', 'g', 'g'], border: 'none', tear: ['wisp', 'hem', 'wisp'], ember: '#7a3aff', panels: 7 },
  keg_legend: { fore: ['bubbles', 'g', 'g'], miz: ['runes', 'g', 'g'], border: 'none', tear: ['wisp', 'wisp', 'wisp'], ember: '#40ffd0', ghostly: true },
  hushed_limpet: { fore: ['scales', 't'], miz: ['bands', 't'], border: 'rope', tear: ['frayed', 'frayed', 'frayed'] },
  spiny_limpet: { fore: ['claws', 't'], miz: ['lattice', 't'], border: 'thorn', tear: ['frayed', 'frayed', 'none'] },
  inkwell_leviathan: { fore: ['claws', 'g', 'g'], miz: ['bubbles', 'g'], border: 'none', tear: ['claw', 'claw', 'hem'], ember: '#a040ff' },
  marrowgrinder: { clothMix: ['#5e5448'], fore: ['lattice', 's'], miz: ['tally', 's'], border: 'chain', tear: ['deep', 'hem', 'hem'], ember: '#ffb860', grime: 1 },
  veiled_sharkstalker: { fore: ['waves', 's'], miz: ['scales', 's'], border: 'rope', tear: ['teeth', 'teeth', 'frayed'] },
  cinderwyrm: { fore: ['scales', 's', 'g'], miz: ['feathers', 's', 'g'], border: 'none', tear: ['scorch', 'scorch', 'scorch'], ember: '#ff7a2a', grime: 1 },
  wickfire_soul: { fore: ['runes', 'g', 'g'], miz: ['bubbles', 'g'], border: 'none', tear: ['wisp', 'wisp', 'wisp'], ember: '#58ff90' },
  ashbound_exile: { fore: ['patches', 's'], miz: ['lattice', 's', 'g'], border: 'chain', tear: ['scorch', 'hem', 'scorch'], ember: '#ff8a40', grime: 1 },
  briar_bloom: { fore: ['feathers', 't'], miz: ['diamonds', 't'], border: 'thorn', tear: ['petals', 'petals', 'petals'] },
  regal_tide: { fore: ['waves', 't'], miz: ['pennants', 't'], border: 'bullion', tear: ['scallop', 'scallop', 'scallop'], clothMix: ['#f4f0e0'] },
  aurum_firebird: { fore: ['feathers', 't', 'g'], miz: ['chevron', 't'], border: 'bullion', tear: ['scallop', 'none', 'none'] },
  saltpine_ranger: { fore: ['chevron', 't'], miz: ['tally', 't'], border: 'stitch', tear: ['frayed', 'frayed', 'frayed'] },
  coral_reef: { fore: ['bubbles', 't'], miz: ['waves', 't'], border: 'rope', tear: ['none', 'frayed', 'none'] },
  midnight_corsair: { fore: ['claws', 't'], miz: ['bands', 't'], border: 'chain', tear: ['deep', 'hem', 'hem'], ember: '#7a9aff' },
  ochre_trader: { fore: ['stripes', 't'], miz: ['diamonds', 't'], border: 'rope', tear: ['frayed', 'none', 'frayed'] },
  lanternkeeper: { fore: ['diamonds', 't', 'g'], miz: ['bubbles', 't', 'g'], border: 'rope', tear: ['frayed', 'frayed', 'none'] },
  stormcaller: { fore: ['waves', 't', 'g'], miz: ['chevron', 't', 'g'], border: 'rope', tear: ['hem', 'hem', 'hem'], ember: '#fff060' },
  brass_clockwork: { fore: ['lattice', 't'], miz: ['bands', 't'], border: 'bullion', tear: ['none', 'none', 'none'] },
  sunken_pearl: { fore: ['bubbles', 't'], miz: ['scales', 't'], border: 'lace', tear: ['wisp', 'frayed', 'frayed'], ember: '#c0f0ff' },
  tidecaller: { fore: ['waves', 't'], miz: ['bubbles', 't'], border: 'rope', tear: ['frayed', 'none', 'frayed'] },
  gallowglass: { fore: ['claws', 't', 'g'], miz: ['tally', 't'], border: 'chain', tear: ['claw', 'deep', 'claw'], ember: '#ff4a2a' },
  emerald_smuggler: { fore: ['diamonds', 't', 'g'], miz: ['stripes', 't'], border: 'stitch', tear: ['frayed', 'frayed', 'frayed'] },
  frostbite: { fore: ['scales', 't', 'g'], miz: ['lattice', 't', 'g'], border: 'lace', tear: ['ice', 'ice', 'ice'] },
  keg_lords_colours: { fore: ['chevron', 't'], miz: ['bands', 't'], border: 'bullion', tear: ['frayed', 'none', 'none'], panels: 8 },
  blackchalice_pact: { fore: ['claws', 't', 'g'], miz: ['runes', 'g', 'g'], border: 'none', tear: ['claw', 'cannon', 'scorch'], ember: '#ff2a2a', grime: 1 },
};

export const BESPOKE_IDS = Object.keys(HERO);
const colOf = (k, c) => ({ t: k.t, s: k.s, p: k.p, g: k.g }[c] || c);
const cache = new Map();

function tex(cv, srgb) {
  const t = new THREE.CanvasTexture(cv); t.anisotropy = 4; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.userData.keep = true; return t;
}

/** Sail textures for a set + mast role (hero | fore | mizzen). Cached per set/role. */
export function paintSail(setId, role, pal, S = 512) {
  const key = `${setId}|${role}`;
  if (cache.has(key)) return cache.get(key);
  const spec = SPEC[setId], k = { t: pal.trimHex, s: pal.secondaryHex, p: pal.primaryHex, g: pal.glowHex };
  const P = makePaint(S, pal, hashStr(key), role);
  const base = spec.clothMix ? spec.clothMix[0] : mix(k.s, k.p, 0.12);
  cloth(P, base, { panels: spec.panels || 8, grime: spec.grime ?? 0.5 });
  const ri = role === 'hero' ? 0 : role === 'fore' ? 1 : 2;
  if (role === 'hero') HERO[setId](P, k);
  else { const [name, c, gl] = spec[role === 'fore' ? 'fore' : 'miz']; TRIMS[name](P, colOf(k, c || 't'), gl ? colOf(k, gl) : null); }
  border(P, spec.border, k.t, k.g);
  TEARS[spec.tear[ri]](P, spec.ember || null);
  const sm = role === 'hero' ? (c) => c : (c) => { const o = document.createElement('canvas'); o.width = o.height = 256; o.getContext('2d').drawImage(c, 0, 0, 256, 256); return o; };
  const out = { map: tex(sm(P.cv), true), emissive: tex(sm(P.ev), true), bump: tex(sm(P.bv), false), ghostly: !!spec.ghostly };
  cache.set(key, out);
  return out;
}

/** Round crest medallion for the stern transom: the hero painter on a gilt-ringed disc. */
export function paintCrestDisc(setId, pal, S = 256) {
  const key = `${setId}|disc`;
  if (cache.has(key)) return cache.get(key);
  const k = { t: pal.trimHex, s: pal.secondaryHex, p: pal.primaryHex, g: pal.glowHex };
  const P = makePaint(512, pal, hashStr(key), 'hero');
  P.c.fillStyle = darken(pal.primaryHex, 0.35); P.c.beginPath(); P.c.arc(256, 256, 250, 0, 7); P.c.fill();
  P.c.save(); P.c.beginPath(); P.c.arc(256, 256, 238, 0, 7); P.c.clip(); P.c.fillStyle = mix(k.s, k.p, 0.25); P.c.fillRect(0, 0, 512, 512); P.c.restore();
  P.c.save(); P.c.beginPath(); P.c.arc(256, 256, 238, 0, 7); P.c.clip(); HERO[setId](P, k); P.c.restore();
  P.s(k.t, 16, circ(256, 256, 240), { h: 0.9, metal: 0.9, rough: 0.3 });
  P.c.save(); P.c.globalCompositeOperation = 'destination-in'; P.c.beginPath(); P.c.arc(256, 256, 250, 0, 7); P.c.fill(); P.c.restore();
  const cv = document.createElement('canvas'); cv.width = cv.height = S; cv.getContext('2d').drawImage(P.cv, 0, 0, S, S);
  const ev = document.createElement('canvas'); ev.width = ev.height = S; ev.getContext('2d').drawImage(P.ev, 0, 0, S, S);
  const out = { map: tex(cv, true), emissive: tex(ev, true), cv, ev };
  cache.set(key, out);
  return out;
}
