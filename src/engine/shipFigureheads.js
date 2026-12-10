// 34 sculpted, multi-part figureheads (one per cosmetic set). Designed ~3 units tall facing -z
// (bow), base at the stem. Each builder returns a group whose userData carries:
//   tick(t, glowK)  - per-frame animation (rotating rings, flame flicker, jaw chomp)
//   anchors         - { fire|spray|soul|arc|frost|motes: [[x,y,z], ...] } emitter points in local space
import * as THREE from 'three';
import { mat, glow } from './lowpoly.js';

const metalCache = new Map();
const metal = (c, rough = 0.38, m = 0.75) => {
  const k = `${c}|${rough}|${m}`;
  if (!metalCache.has(k)) metalCache.set(k, new THREE.MeshStandardMaterial({ color: c, metalness: m, roughness: rough, flatShading: true }));
  return metalCache.get(k);
};
const emi = (c, k = 0.6, o = {}) => mat(c, { emissive: c, ...o });

const _up = new THREE.Vector3(0, 1, 0), _d = new THREE.Vector3(), _q = new THREE.Quaternion();
const add = (g, geo, m, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]) => { const o = new THREE.Mesh(geo, m); o.position.set(...p); o.rotation.set(...r); o.scale.set(...s); g.add(o); return o; };
const sph = (g, m, r, p, s, d = 1) => add(g, new THREE.IcosahedronGeometry(r, d), m, p, [0, 0, 0], s || [1, 1, 1]);
const bx = (g, m, w, h, d, p, r) => add(g, new THREE.BoxGeometry(w, h, d), m, p, r);
const cn = (g, m, r, h, p, rot, seg = 6, s) => add(g, new THREE.ConeGeometry(r, h, seg), m, p, rot, s);
const cy = (g, m, rt, rb, h, p, rot, seg = 7) => add(g, new THREE.CylinderGeometry(rt, rb, h, seg), m, p, rot);
const tor = (g, m, R, r, p, rot, arc = Math.PI * 2, seg = 10) => add(g, new THREE.TorusGeometry(R, r, 5, seg, arc), m, p, rot);
/** Tapered limb from a to b. */
const limb = (g, m, a, b, r0, r1, seg = 6) => {
  _d.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]); const len = _d.length();
  const o = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, len, seg), m);
  o.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); o.quaternion.copy(_q.setFromUnitVectors(_up, _d.normalize())); g.add(o); return o;
};
/** Tentacle/vine/tail along a parametric curve fn(u)->[x,y,z]. */
const tube = (g, m, fn, n, r0, r1, seg = 5) => { let prev = fn(0); for (let i = 1; i <= n; i++) { const u = i / n, nx = fn(u); limb(g, m, prev, nx, r0 + (r1 - r0) * ((i - 1) / n), r0 + (r1 - r0) * u, seg); prev = nx; } };
const bust = (g, o) => { // torso, shoulders, head; returns head position
  const { skin = '#e8c8a8', cloth, y = 0, w = 0.55 } = o;
  cn(g, mat(cloth), w, 1.5, [0, y + 0.75, 0], [0, 0, 0], 7, [1, 1, 0.7]).rotation.x = Math.PI;
  sph(g, mat(cloth), w * 0.82, [0, y + 1.45, 0], [1.1, 0.6, 0.8]);
  cy(g, mat(skin), 0.17, 0.2, 0.3, [0, y + 1.7, 0], [0, 0, 0], 6);
  sph(g, mat(skin), 0.37, [0, y + 2.05, -0.03], [1, 1.12, 1]);
  return [0, y + 2.05, -0.03];
};
const eyes = (g, c, p, sx = 0.14, sz = -0.3, r = 0.07) => { for (const s of [-1, 1]) sph(g, glow(c), r, [p[0] + s * sx, p[1], p[2] + sz], null, 0); };
const feather = (g, m, base, ang, len, w, tilt = 0) => cn(g, m, w, len, [base[0] + Math.sin(ang) * len * 0.5, base[1] + Math.cos(ang) * len * 0.5 + tilt, base[2]], [0, 0, -ang], 4);

export const FIGUREHEADS = {
  rope_wrapped_bollard(pal) {
    const g = new THREE.Group(), W = mat('#8a6440'), R = mat('#d8c79a'), B = metal('#b08d3c');
    cy(g, W, 0.35, 0.5, 2.2, [0, 1.1, 0], [-0.25, 0, 0]); for (let i = 0; i < 7; i++) tor(g, R, 0.46 - i * 0.015, 0.09, [0, 0.35 + i * 0.28, -0.1 - i * 0.07], [Math.PI / 2 - 0.25, 0, 0]);
    sph(g, B, 0.5, [0, 2.4, -0.55], [1, 0.8, 1]); tor(g, W, 0.8, 0.14, [0, 0.9, -0.95], [0, Math.PI / 2, 0], Math.PI * 1.2); sph(g, B, 0.2, [0, 0.35, -1.5]);
    return g;
  },
  scrap_rat_totem(pal) {
    const g = new THREE.Group(), W = mat('#6a5030'), Gy = mat('#6a6a60'), I = metal('#555', 0.6, 0.6);
    bx(g, W, 0.7, 2.0, 0.5, [0, 1.0, 0], [-0.2, 0, 0]); sph(g, Gy, 0.7, [0, 2.1, -0.7], [1, 0.85, 1.35]); cn(g, Gy, 0.3, 0.9, [0, 1.95, -1.6], [-Math.PI / 2, 0, 0], 5);
    for (const s of [-1, 1]) { cy(g, I, 0.32, 0.32, 0.06, [s * 0.5, 2.7, -0.55], [0.3, 0, s * 0.5], 8); bx(g, mat('#f0e8d0'), 0.14, 0.34, 0.1, [s * 0.1, 1.55, -1.65]); for (let k = 0; k < 3; k++) limb(g, I, [s * 0.15, 1.9, -1.7], [s * 0.9, 1.78 + (k - 1) * 0.16, -1.5], 0.025, 0.012, 3); }
    cy(g, I, 0.6, 0.78, 0.65, [0, 2.75, -0.6], [0, 0, 0], 8); eyes(g, '#ff5a2a', [0, 2.15, -0.7], 0.3, -0.6, 0.1); for (const [x, y] of [[-0.3, 0.7], [0.25, 1.4]]) bx(g, mat('#3a4a4a'), 0.5, 0.4, 0.06, [x, y, -0.27]);
    return g;
  },
  gilt_admiral_bust(pal) {
    const g = new THREE.Group(), Au = metal(pal.trimHex, 0.3, 0.9), H = bust(g, { cloth: pal.primaryHex });
    sph(g, mat('#e8c8a8'), 0.1, [0, H[1] - 0.05, H[2] - 0.38], null, 0); bx(g, mat('#c8c8c8'), 0.5, 0.12, 0.1, [0, H[1] - 0.35, H[2] - 0.33]);
    cn(g, mat('#141828'), 0.62, 0.42, [-0.32, H[1] + 0.48, H[2]], [0.1, 0, 1.05], 3, [1, 0.3, 1]); cn(g, mat('#141828'), 0.62, 0.42, [0.32, H[1] + 0.48, H[2]], [0.1, 0, -1.05], 3, [1, 0.3, 1]); bx(g, mat('#141828'), 0.9, 0.34, 0.8, [0, H[1] + 0.42, H[2]]); tor(g, Au, 0.52, 0.04, [0, H[1] + 0.3, H[2]], [Math.PI / 2, 0, 0]);
    for (const s of [-1, 1]) { sph(g, Au, 0.2, [s * 0.58, 1.55, -0.05]); for (let k = 0; k < 4; k++) cy(g, Au, 0.025, 0.025, 0.26, [s * (0.58 + (k - 1.5) * 0.07), 1.35, -0.05], [0, 0, 0], 3); }
    limb(g, mat('#e8c8a8'), [0.55, 1.4, -0.15], [0.7, 1.6, -0.9], 0.1, 0.09); limb(g, Au, [0.7, 1.6, -0.9], [0.9, 1.7, -2.0], 0.1, 0.07); sph(g, glow(pal.glowHex), 0.08, [0.9, 1.7, -2.05], null, 0);
    return g;
  },
  crowned_roaring_lion(pal) {
    const g = new THREE.Group(), Mn = mat(pal.primaryHex), Mo = mat(pal.trimHex), Au = metal(pal.trimHex, 0.28, 0.92), Fur = mat('#d8a860');
    for (let ring = 0; ring < 2; ring++) for (let i = 0; i < 18 - ring * 4; i++) { const a = (i / (18 - ring * 4)) * Math.PI * 2 + ring * 0.2, rr = 1.05 - ring * 0.3; cn(g, ring ? Mo : Mn, 0.3 - ring * 0.05, 0.95 - ring * 0.2, [Math.cos(a) * rr, 1.7 + Math.sin(a) * rr, 0.05 + ring * 0.15], [0, 0, a - Math.PI / 2], 4); }
    sph(g, Fur, 0.85, [0, 1.7, -0.25], [1, 1, 0.9]); bx(g, Fur, 0.7, 0.55, 0.9, [0, 1.45, -1.0]); bx(g, mat('#1a0a0a'), 0.55, 0.12, 0.6, [0, 1.12, -1.0]); bx(g, Fur, 0.66, 0.3, 0.8, [0, 0.95, -0.9], [0.35, 0, 0]);
    for (let i = -2; i <= 2; i++) { cn(g, mat('#f6f0e0'), 0.06, 0.28, [i * 0.12, 1.28, -1.28], [Math.PI, 0, 0], 4); cn(g, mat('#f6f0e0'), 0.06, 0.24, [i * 0.12, 1.0, -1.18], [0, 0, 0], 4); }
    sph(g, mat('#2a1008'), 0.14, [0, 1.62, -1.5]); eyes(g, pal.glowHex, [0, 1.85, -0.9], 0.32, -0.15, 0.1);
    for (const s of [-1, 1]) sph(g, Fur, 0.2, [s * 0.5, 2.5, -0.1], [1, 1, 0.6]);
    cy(g, Au, 0.56, 0.5, 0.3, [0, 2.75, -0.15], [0, 0, 0], 10); for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; cn(g, Au, 0.11, 0.42, [Math.cos(a) * 0.5, 3.1, Math.sin(a) * 0.5 - 0.15], [0, 0, 0], 4); sph(g, glow(i % 2 ? '#ff3050' : '#40a0ff'), 0.07, [Math.cos(a) * 0.5, 3.35, Math.sin(a) * 0.5 - 0.15], null, 0); }
    return g;
  },
  salt_hound_bust(pal) {
    const g = new THREE.Group(), H = bust(g, { cloth: pal.primaryHex, skin: '#9a7a52' }), Fur = mat('#a88a5a'), Dk = mat('#3a2814');
    sph(g, Fur, 0.55, [0, 2.0, -0.4], [1.15, 0.9, 1.1]); bx(g, Fur, 0.7, 0.4, 0.55, [0, 1.85, -0.85]); sph(g, Dk, 0.14, [0, 1.98, -1.14]);
    for (const s of [-1, 1]) { sph(g, Fur, 0.28, [s * 0.4, 1.65, -0.8], [1, 1.2, 1]); cn(g, Dk, 0.2, 0.7, [s * 0.62, 2.2, -0.15], [0.3, 0, s * 0.7], 4); }
    eyes(g, '#ffd060', [0, 2.15, -0.5], 0.22, -0.28, 0.07);
    cy(g, mat('#3a2a1a'), 0.04, 0.06, 0.7, [0.18, 1.62, -1.2], [Math.PI / 2 - 0.4, 0, 0.3], 5); sph(g, mat('#3a2a1a'), 0.11, [0.28, 1.62, -1.6], [1, 1, 1.3]); sph(g, glow('#ff7a2a'), 0.06, [0.28, 1.74, -1.62], null, 0);
    cy(g, mat(pal.secondaryHex), 0.45, 0.55, 0.28, [0, 2.55, -0.35], [-0.2, 0, 0], 8); bx(g, mat('#1a1a1a'), 0.6, 0.06, 0.4, [0, 2.45, -0.8], [-0.2, 0, 0]);
    tor(g, metal(pal.trimHex), 0.5, 0.06, [0, 1.45, -0.1], [Math.PI / 2, 0, 0]); cy(g, metal(pal.trimHex), 0.1, 0.1, 0.03, [0, 1.15, -0.6], [Math.PI / 2, 0, 0], 8);
    return g;
  },
  twin_spire_laurel_arch(pal) {
    const g = new THREE.Group(), Au = metal(pal.trimHex, 0.3, 0.85), St = mat(pal.secondaryHex);
    for (const s of [-1, 1]) { cn(g, Au, 0.34, 3.0, [s * 0.75, 1.5, -0.2], [0, 0, 0], 4); cy(g, St, 0.38, 0.5, 0.8, [s * 0.75, 0.4, -0.2], [0, 0.78, 0], 4); for (let k = 0; k < 3; k++) tor(g, Au, 0.3 - k * 0.07, 0.04, [s * 0.75, 0.9 + k * 0.55, -0.2], [Math.PI / 2, 0, 0], Math.PI * 2, 4); sph(g, glow(pal.glowHex), 0.09, [s * 0.75, 3.05, -0.2], null, 0); }
    for (let i = 0; i < 13; i++) { const a = Math.PI + (i / 12) * Math.PI; const x = Math.cos(a) * 1.0, y = 1.4 - Math.sin(a) * 0.85; cn(g, mat(i % 2 ? '#5a9a3a' : '#7aa84a'), 0.12, 0.42, [x, y, -0.35], [0, 0, a + Math.PI], 4); }
    tor(g, Au, 1.02, 0.045, [0, 1.4, -0.3], [0, 0, 0], Math.PI, 12).rotation.z = Math.PI; sph(g, Au, 0.28, [0, 0.45, -0.3]); sph(g, glow(pal.glowHex), 0.13, [0, 0.45, -0.52], null, 0);
    return g;
  },
  winged_victory(pal) {
    const g = new THREE.Group(), H = bust(g, { cloth: pal.secondaryHex, skin: '#f0d8c0' }), Au = metal(pal.trimHex, 0.3, 0.9), F = mat('#f8f2e0');
    cn(g, mat(pal.secondaryHex), 0.9, 2.2, [0, 0.5, 0.2], [0.5, 0, 0], 8);
    for (const s of [-1, 1]) for (let i = 0; i < 9; i++) { const a = 0.3 + i * 0.22; cn(g, i % 3 ? F : mat(pal.primaryHex), 0.17, 1.6 - Math.abs(i - 3) * 0.12, [s * (0.45 + Math.sin(a) * 0.8), 1.7 + Math.cos(a) * 0.55 + 0.1 * i, 0.5 + i * 0.03], [0.3, 0, -s * (a + 0.2)], 4); }
    limb(g, mat('#f0d8c0'), [0.5, 1.5, -0.05], [0.95, 2.4, -0.6], 0.1, 0.08); tor(g, mat('#6aa84a'), 0.38, 0.07, [1.0, 2.55, -0.65], [0.3, 0.6, 0]); limb(g, mat('#f0d8c0'), [-0.5, 1.4, -0.05], [-0.7, 1.7, -0.8], 0.1, 0.08);
    tor(g, Au, 0.34, 0.06, [0, 2.45, -0.05], [Math.PI / 2, 0, 0]); eyes(g, '#7ad0ff', H, 0.13, -0.33, 0.05);
    return g;
  },
  lunar_wake_siren(pal) {
    const g = new THREE.Group(), H = bust(g, { cloth: pal.secondaryHex, skin: '#c8c0e0', y: 0.3 }), Hr = mat('#2a2040'), Gl = glow(pal.glowHex);
    tube(g, mat(pal.primaryHex), (u) => [0, 0.5 - u * 0.8, 0.15 + u * 1.8 + Math.sin(u * 5) * 0.3], 8, 0.38, 0.1); for (let i = 0; i < 3; i++) cn(g, mat(pal.trimHex), 0.3, 0.5, [Math.sin(i) * 0.2, -0.2, 2.1 + i * 0.1], [Math.PI / 2, 0, i * 1.6], 3);
    for (let i = 0; i < 9; i++) limb(g, Hr, [(i - 4) * 0.08, 2.35, -0.05], [(i - 4) * 0.2, 2.2 - i % 3 * 0.5, 0.7 + i * 0.05], 0.06, 0.025);
    eyes(g, pal.glowHex, H, 0.13, -0.34, 0.06); const m = tor(g, Gl, 0.62, 0.11, [0.9, 2.9, -0.5], [0, 0.4, 0], Math.PI * 1.55); sph(g, Gl, 0.12, [0.7, 2.55, -0.45], null, 0);
    limb(g, mat('#c8c0e0'), [0.45, 1.8, -0.1], [0.75, 2.5, -0.5], 0.09, 0.07);
    g.userData.tick = (t) => { m.rotation.z = Math.sin(t * 0.8) * 0.12; };
    g.userData.anchors = { soul: [[0.9, 2.9, -0.5], [0, 0.3, 0.5]] };
    return g;
  },
  spectral_lantern_wraith(pal) {
    const g = new THREE.Group(), Gh = emi(pal.secondaryHex, 1, { opacity: 0.72 }), Gl = glow(pal.glowHex);
    cn(g, Gh, 0.9, 2.6, [0, 1.1, 0.1], [Math.PI, 0, 0], 8, [1, 1, 0.9]); sph(g, Gh, 0.62, [0, 2.45, -0.1], [1, 1.2, 1]); cn(g, mat(pal.primaryHex, { opacity: 0.7, emissive: pal.primaryHex }), 0.66, 1.0, [0, 2.8, 0.1], [-0.2, 0, 0], 7);
    for (let i = 0; i < 6; i++) bx(g, Gh, 0.22, 1.0 + (i % 3) * 0.4, 0.05, [(i - 2.5) * 0.28, -0.3 - (i % 3) * 0.2, 0.15 + (i % 2) * 0.1], [0, 0, Math.sin(i) * 0.15]);
    sph(g, mat('#021212'), 0.3, [0, 2.35, -0.55], [1, 1.1, 0.5]); eyes(g, pal.glowHex, [0, 2.45, -0.55], 0.15, -0.1, 0.07);
    limb(g, Gh, [0.35, 1.7, -0.1], [0.8, 1.9, -1.0], 0.12, 0.08); limb(g, Gh, [0.8, 1.9, -1.0], [1.1, 1.8, -1.9], 0.08, 0.06);
    const L = new THREE.Group(); L.position.set(1.1, 1.65, -1.95); g.add(L); cy(L, metal('#8a8a90', 0.5, 0.6), 0.24, 0.24, 0.08, [0, 0.5, 0], [0, 0, 0], 6); cy(L, metal('#8a8a90', 0.5, 0.6), 0.22, 0.22, 0.08, [0, -0.5, 0], [0, 0, 0], 6); const fl = sph(L, Gl, 0.27, [0, 0, 0], [1, 1.5, 1]); sph(L, glow('#e8ffff'), 0.14, [0, -0.05, 0], [1, 1.4, 1], 0); for (const a of [0.7, 2.3, 3.9, 5.5]) cy(L, metal('#8a8a90'), 0.018, 0.018, 1.0, [Math.cos(a) * 0.2, 0, Math.sin(a) * 0.2], [0, 0, 0], 3); tor(L, metal('#8a8a90'), 0.16, 0.025, [0, 0.65, 0], [Math.PI / 2, 0, 0]);
    g.userData.tick = (t) => { fl.scale.y = 1.5 + Math.sin(t * 11) * 0.2; L.rotation.z = Math.sin(t * 1.3) * 0.08; };
    g.userData.anchors = { soul: [[1.1, 1.65, -1.95], [0, 3.2, 0.1]] };
    return g;
  },
  hushed_shell_monk(pal) {
    const g = new THREE.Group(), Rb = mat(pal.primaryHex), Sh = mat(pal.secondaryHex), Brn = mat('#c8c4a8');
    cn(g, Rb, 0.85, 2.2, [0, 0.9, 0.05], [Math.PI, 0, 0], 8); sph(g, mat('#c8b8a0'), 0.38, [0, 2.1, -0.15]); cn(g, mat('#3a3a38'), 0.3, 0.2, [0, 2.0, -0.45], [Math.PI / 2, 0, 0], 4);
    cn(g, Sh, 0.95, 1.4, [0, 2.75, 0.05], [-0.15, 0, 0], 14); for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; limb(g, mat(pal.trimHex), [Math.cos(a) * 0.15, 3.35, 0.05 + Math.sin(a) * 0.15 - 0.15], [Math.cos(a) * 0.93, 2.1, Math.sin(a) * 0.93 + 0.05], 0.025, 0.07, 4); }
    for (let i = 0; i < 12; i++) { const a = i * 0.9; sph(g, Brn, 0.07 + (i % 3) * 0.03, [Math.cos(a) * 0.8, 2.2 + (i % 4) * 0.25, Math.sin(a) * 0.8 + 0.05], null, 0); }
    limb(g, Rb, [0.3, 1.35, -0.1], [0.28, 1.95, -0.55], 0.1, 0.08); cy(g, mat('#c8b8a0'), 0.045, 0.045, 0.32, [0.0, 1.95, -0.5], [0, 0, 0], 5); limb(g, Rb, [-0.3, 1.3, -0.1], [-0.1, 1.0, -0.5], 0.1, 0.08);
    eyes(g, pal.glowHex, [0, 2.15, -0.15], 0.13, -0.31, 0.04);
    return g;
  },
  spiked_limpet_horn(pal) {
    const g = new THREE.Group(), Sh = mat(pal.primaryHex), Sp = mat(pal.trimHex), Gl = glow(pal.glowHex);
    cn(g, Sh, 1.25, 1.9, [0, 1.15, -0.1], [-0.2, 0, 0], 12); for (let r = 0; r < 4; r++) tor(g, mat(pal.secondaryHex), 1.1 - r * 0.22, 0.05, [0, 0.45 + r * 0.38, -0.05 - r * 0.07], [Math.PI / 2 - 0.2, 0, 0], Math.PI * 2, 10);
    for (let i = 0; i < 26; i++) { const a = (i / 26) * Math.PI * 2, rr = 0.2 + (i % 3) * 0.37, h = 0.5 + (i % 4) * 0.12; cn(g, Sp, 0.1, 0.65 + (i % 3) * 0.2, [Math.cos(a) * rr, 1.6 - rr * 0.8 + 0.2, Math.sin(a) * rr - 0.1], [Math.sin(a) * 0.7, 0, -Math.cos(a) * 0.7], 4); }
    cn(g, Sp, 0.14, 1.0, [0, 2.3, -0.3], [-0.25, 0, 0], 4); sph(g, mat('#10160f'), 0.9, [0, 0.12, -0.05], [1.25, 0.28, 1.1]); for (const s of [-1, 1]) { limb(g, mat('#2a3a2a'), [s * 0.4, 0.2, -0.9], [s * 0.6, 0.55, -1.4], 0.06, 0.04); sph(g, Gl, 0.1, [s * 0.6, 0.58, -1.42], null, 0); } for (let i = 0; i < 5; i++) cn(g, Sp, 0.08, 0.5, [(i - 2) * 0.35, -0.05, -0.45], [Math.PI, 0, 0], 3);
    return g;
  },
  kraken_pearl_clutch(pal) {
    const g = new THREE.Group(), Sk = mat(pal.primaryHex), Ac = mat(pal.trimHex), Gl = glow(pal.glowHex), Pe = glow('#f0e0ff');
    sph(g, Sk, 0.85, [0, 2.2, 0.1], [1, 1.3, 1]); eyes(g, pal.glowHex, [0, 2.35, 0.1], 0.38, -0.78, 0.17); cn(g, mat('#1a1a28'), 0.2, 0.45, [0, 1.65, -0.7], [Math.PI / 2 + 0.3, 0, 0], 5);
    const pearl = sph(g, Pe, 0.5, [0, 1.2, -1.5], null, 1); const halo = sph(g, glow(pal.glowHex, 0.35), 0.8, [0, 1.2, -1.5]); halo.material.depthWrite = false;
    for (let k = 0; k < 7; k++) { const a = (k / 7) * Math.PI * 2, sg = k % 2 ? 1 : -1; tube(g, k % 2 ? Sk : Ac, (u) => { const ang = a + u * 1.6; return [Math.cos(ang) * (0.5 + u * 0.9) * (k < 4 ? 1 : 0.5) + (k < 3 ? 0 : 0), 1.8 - u * 1.6 + Math.sin(u * 7) * 0.14, -0.2 - u * 1.5 + Math.sin(ang) * 0.4]; }, 9, 0.28, 0.05);
      for (let u = 1; u < 6; u++) { const ang = a + (u / 9) * 1.6; sph(g, Gl, 0.045, [Math.cos(ang) * (0.5 + (u / 9) * 0.9) * (k < 4 ? 1 : 0.5), 1.8 - (u / 9) * 1.6 + 0.05, -0.2 - (u / 9) * 1.5 + Math.sin(ang) * 0.4 - 0.08], null, 0); } }
    g.userData.tick = (t) => { pearl.scale.setScalar(1 + Math.sin(t * 2.4) * 0.06); halo.scale.setScalar(1 + Math.sin(t * 2.4 + 1) * 0.1); };
    g.userData.anchors = { spray: [[0, 1.2, -1.5], [0.8, 2.6, 0.4], [-0.8, 2.6, 0.4]] };
    return g;
  },
  bone_grinder_ogre(pal) {
    const g = new THREE.Group(), B = mat(pal.secondaryHex), Dk = mat('#2a2018'), Gl = glow(pal.glowHex);
    tor(g, mat('#4a4038'), 1.25, 0.28, [0, 1.95, 0.35], [0, 0, 0], Math.PI * 2, 12); sph(g, B, 0.95, [0, 1.95, -0.1], [1.15, 1, 1.05]); bx(g, B, 1.2, 0.95, 0.9, [0, 1.15, -0.5]); bx(g, Dk, 1.0, 0.08, 0.8, [0, 1.5, -0.55]);
    for (let i = -3; i <= 3; i++) { cn(g, mat('#efe6d0'), 0.1, 0.35, [i * 0.15, 1.3, -0.97], [Math.PI, 0, 0], 4); cn(g, mat('#efe6d0'), 0.1, 0.3, [i * 0.15, 1.62, -0.97], [0, 0, 0], 4); }
    for (const s of [-1, 1]) { cn(g, mat('#efe6d0'), 0.16, 0.9, [s * 0.55, 1.5, -1.05], [-0.5, 0, s * 0.4], 5); sph(g, Dk, 0.27, [s * 0.38, 2.15, -0.9]); sph(g, Gl, 0.1, [s * 0.38, 2.15, -1.12], null, 0); limb(g, B, [s * 0.9, 2.5, -0.2], [s * 1.5, 3.2, -0.2], 0.12, 0.1); sph(g, B, 0.2, [s * 1.5, 3.2, -0.2]); limb(g, B, [s * 1.1, 0.6, -0.1], [s * 1.9, 1.5, -0.7], 0.1, 0.1); }
    bx(g, B, 0.2, 1.4, 0.2, [0, 2.8, -0.1], [0, 0, 0.8]); bx(g, B, 0.2, 1.4, 0.2, [0, 2.8, -0.1], [0, 0, -0.8]); cn(g, Dk, 0.2, 0.3, [0, 1.7, -1.0], [Math.PI / 2, 0, 0], 3);
    g.userData.anchors = { motes: [[0, 1.1, -1.0], [0, 2.6, 0]] };
    return g;
  },
  serrated_shark_jaws(pal) {
    const g = new THREE.Group(), Sk = mat(pal.primaryHex), Bl = mat(pal.secondaryHex), Tt = mat('#f4f4ec'), Rd = mat('#6a0a10', { emissive: '#400408' });
    const up = new THREE.Group(); up.position.set(0, 1.9, -0.2); g.add(up); sph(up, Sk, 0.95, [0, 0.2, 0.2], [1.05, 0.8, 1.9]); cn(up, Sk, 0.78, 1.7, [0, 0.0, -1.5], [-Math.PI / 2, 0, 0], 8, [1, 1, 0.7]);
    for (let i = 0; i < 9; i++) { const z = -1.8 + i * 0.28, w = 0.62 - Math.abs(i - 4) * 0.02; for (const s of [-1, 1]) cn(up, Tt, 0.075, 0.42 - (i % 2) * 0.1, [s * (0.5 - i * 0.012 + (i < 2 ? -0.15 : 0)), -0.45, z + 0.3], [Math.PI, 0, 0], 3); }
    cn(up, Tt, 0.09, 0.5, [0, -0.5, -1.9], [Math.PI, 0, 0], 3); eyes(up, pal.glowHex, [0, 0.35, -0.7], 0.55, 0, 0.13); for (let i = 0; i < 3; i++) bx(up, mat('#10181e'), 0.04, 0.5, 0.06, [0.88, 0.1, -0.1 + i * 0.22], [0, 0, 0.3]);
    const lo = new THREE.Group(); lo.position.set(0, 1.45, -0.2); g.add(lo); sph(lo, Bl, 0.75, [0, 0, 0.1], [1, 0.45, 1.8]); for (let i = 0; i < 8; i++) for (const s of [-1, 1]) cn(lo, Tt, 0.07, 0.34, [s * (0.42 - (i > 6 ? 0.1 : 0)), 0.22, -1.1 + i * 0.28], [0, 0, 0], 3);
    bx(g, Rd, 0.8, 0.28, 1.5, [0, 1.65, -0.7]); sph(g, Rd, 0.45, [0, 1.65, 0.1], [1, 0.6, 0.8]);
    cn(g, Sk, 0.5, 1.3, [0, 3.0, 0.45], [0.5, 0, 0], 4, [0.3, 1, 1]); bx(g, Sk, 0.25, 0.7, 0.9, [0, 1.0, 0.7], [0.3, 0, 0]);
    g.userData.tick = (t) => { lo.rotation.x = -0.02 - (Math.sin(t * 1.6) * 0.5 + 0.5) * 0.12; };
    g.userData.anchors = { spray: [[0, 1.9, -2.0], [0, 1.5, -1.6]] };
    return g;
  },
  magma_dragon_skull(pal) {
    const g = new THREE.Group(), Bk = mat(pal.primaryHex), Hn = mat(pal.trimHex), Gl = glow(pal.glowHex), Mg = glow('#ff5a14');
    sph(g, Bk, 0.95, [0, 2.1, 0.0], [1, 0.95, 1.35]); bx(g, Bk, 0.78, 0.65, 1.7, [0, 1.75, -1.0], [0.05, 0, 0]); for (const s of [-1, 1]) { cn(g, Hn, 0.26, 1.7, [s * 0.65, 3.1, 0.25], [0.6, 0, s * 0.35], 5); cn(g, Hn, 0.14, 0.9, [s * 1.0, 2.4, 0.5], [0.4, 0, s * 1.1], 4); sph(g, Mg, 0.2, [s * 0.38, 2.45, -0.85], null, 0); sph(g, mat('#0a0505'), 0.3, [s * 0.38, 2.45, -0.78]); sph(g, Mg, 0.14, [s * 0.38, 2.45, -1.02], null, 0); }
    const jaw = new THREE.Group(); jaw.position.set(0, 1.35, -0.4); g.add(jaw); bx(jaw, Bk, 0.62, 0.3, 1.5, [0, -0.1, -0.55]); bx(jaw, Mg, 0.5, 0.06, 1.3, [0, 0.07, -0.55]);
    for (let i = 0; i < 7; i++) for (const s of [-1, 1]) { cn(g, mat('#e8dcc0'), 0.065, 0.36, [s * 0.34, 1.52, -0.45 - i * 0.2], [Math.PI, 0, 0], 3); cn(jaw, mat('#e8dcc0'), 0.06, 0.3, [s * 0.3, 0.15, -0.2 - i * 0.2], [0, 0, 0], 3); }
    bx(g, Mg, 0.55, 0.12, 1.3, [0, 1.52, -0.95]); for (const [x, y, z] of [[0.45, 2.45, 0.1], [-0.3, 2.7, -0.2], [0.1, 2.9, 0.2]]) bx(g, Mg, 0.05, 0.5, 0.05, [x, y, z], [0.2, 0, x]);
    for (let i = 0; i < 5; i++) cn(g, Bk, 0.18, 0.5, [0, 3.0 - i * 0.04, 0.7 + i * 0.32], [0.4 + i * 0.1, 0, 0], 4);
    g.userData.tick = (t, k) => { jaw.rotation.x = 0.12 + Math.sin(t * 1.3) * 0.05; Mg.color.setRGB(1, 0.32 + Math.sin(t * 7) * 0.08, 0.08); };
    g.userData.anchors = { fire: [[0, 1.5, -1.8], [0.4, 2.8, 0.1], [-0.4, 2.8, 0.1]] };
    return g;
  },
  wick_soul_pyre(pal) {
    const g = new THREE.Group(), Wx = mat('#cfd8c8'), Gl = glow(pal.glowHex), Gd = glow(pal.secondaryHex);
    cy(g, Wx, 0.55, 0.7, 2.0, [0, 1.0, 0], [0, 0, 0], 9); for (const [a, l] of [[0.5, 0.9], [2.2, 1.3], [4.0, 0.7], [5.4, 1.0]]) { limb(g, mat('#e8f0e0'), [Math.cos(a) * 0.55, 2.0, Math.sin(a) * 0.55], [Math.cos(a) * 0.6, 2.0 - l, Math.sin(a) * 0.6], 0.09, 0.09, 5); sph(g, mat('#e8f0e0'), 0.1, [Math.cos(a) * 0.6, 2.0 - l, Math.sin(a) * 0.6], null, 0); }
    cy(g, mat('#10201a'), 0.04, 0.04, 0.55, [0, 2.25, 0], [0, 0, 0], 4);
    const fl = new THREE.Group(); fl.position.set(0, 2.6, -0.05); g.add(fl); const outer = sph(fl, glow(pal.primaryHex, 0.5), 0.85, [0, 0.6, 0], [1, 1.9, 1]); outer.material = glow(pal.glowHex, 0.55); outer.material.depthWrite = false; const mid = sph(fl, Gl, 0.55, [0, 0.45, 0], [1, 1.9, 1]); sph(fl, glow('#eaffee'), 0.28, [0, 0.2, 0], [1, 1.8, 1]);
    for (const s of [-1, 1]) sph(fl, mat('#052010'), 0.1, [s * 0.2, 0.55, -0.45], [1, 1.6, 0.5], 0); sph(fl, mat('#052010'), 0.14, [0, 0.0, -0.5], [1, 1.7, 0.5], 0);
    for (let i = 0; i < 4; i++) { const a = i * 1.57 + 0.4; cn(fl, Gl, 0.14, 0.9, [Math.cos(a) * 0.5, 1.4 + (i % 2) * 0.3, Math.sin(a) * 0.4], [0, 0, 0], 4); }
    g.userData.tick = (t) => { fl.scale.set(1 + Math.sin(t * 9) * 0.05, 1 + Math.sin(t * 7.3) * 0.12, 1); mid.scale.y = 1.9 + Math.sin(t * 12) * 0.2; };
    g.userData.anchors = { soul: [[0, 3.5, 0], [0.3, 3.1, 0.2], [-0.3, 3.1, -0.2]] };
    return g;
  },
  shackled_ash_exile(pal) {
    const g = new THREE.Group(), Cl = mat(pal.primaryHex), Ch = metal('#34302c', 0.55, 0.8), Gl = glow(pal.glowHex);
    cn(g, Cl, 0.85, 2.2, [0, 0.9, 0.1], [Math.PI + 0.2, 0, 0], 7); sph(g, mat('#6a6460'), 0.42, [0, 2.15, -0.45], [1, 1.1, 1]); cn(g, mat(pal.secondaryHex), 0.7, 1.1, [0, 2.45, -0.1], [-0.5, 0, 0], 6); eyes(g, pal.glowHex, [0, 2.1, -0.5], 0.15, -0.32, 0.06);
    sph(g, Gl, 0.3, [0, 1.35, -0.55], [1, 1, 0.5]); for (const s of [-1, 1]) { limb(g, Cl, [s * 0.5, 1.6, -0.1], [s * 0.45, 1.0, -0.75], 0.14, 0.1); tor(g, Ch, 0.14, 0.05, [s * 0.45, 0.95, -0.8], [0.3, 0, 0]); for (let i = 0; i < 5; i++) tor(g, Ch, 0.12, 0.04, [s * (0.45 + i * 0.12), 0.85 - i * 0.28, -0.8 - i * 0.05], [i % 2 ? 0 : Math.PI / 2, i % 2 ? Math.PI / 2 : 0, 0], Math.PI * 2, 6); }
    for (let i = 0; i < 6; i++) tor(g, Ch, 0.13, 0.04, [0, 1.8 - i * 0.2, 0.2 + i * 0.28], [i % 2 ? 0 : Math.PI / 2, i % 2 ? Math.PI / 2 : 0, 0], Math.PI * 2, 6);
    tor(g, Ch, 0.42, 0.07, [0, 1.62, -0.2], [Math.PI / 2, 0, 0]); for (let i = 0; i < 8; i++) { const a = i * 0.8; sph(g, mat('#8a8480'), 0.07, [Math.cos(a) * 0.9, 1.0 + i * 0.28, Math.sin(a) * 0.5], null, 0); }
    g.userData.tick = (t) => { Gl.color.setRGB(1, 0.55 + Math.sin(t * 6) * 0.15, 0.2); };
    g.userData.anchors = { fire: [[0, 1.35, -0.6], [0, 2.3, 0.2]] };
    return g;
  },
  briar_rose_maiden(pal) {
    const g = new THREE.Group(), H = bust(g, { cloth: pal.secondaryHex, skin: '#f0d8d0' }), Vn = mat(pal.trimHex), Pt = mat(pal.primaryHex), Pk = mat('#e8708a');
    cn(g, Vn, 0.9, 2.0, [0, 0.4, 0.2], [0.3 + Math.PI, 0, 0], 8);
    tube(g, Vn, (u) => [Math.sin(u * 14) * 0.55, 0.0 + u * 2.4, Math.cos(u * 14) * 0.45 - 0.1], 22, 0.07, 0.05, 4); for (let i = 0; i < 14; i++) { const u = i / 14, a = u * 14; cn(g, mat('#4a6a3a'), 0.05, 0.22, [Math.sin(a) * 0.62, u * 2.4, Math.cos(a) * 0.52 - 0.1], [Math.cos(a) * 1.0, 0, -Math.sin(a) * 1.0], 3); }
    for (let i = 0; i < 9; i++) { const a = i * 0.7; limb(g, Vn, [0, 2.3, -0.05], [Math.cos(a) * 0.9, 2.0 - i % 3 * 0.6, 0.6 + i * 0.05], 0.05, 0.02, 4); }
    for (const [x, y, z, r] of [[0, 2.55, -0.2, 0.28], [0.55, 2.35, -0.05, 0.2], [-0.55, 2.35, -0.05, 0.2], [0.55, 1.5, -0.3, 0.22]]) { for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; sph(g, k % 2 ? Pt : Pk, r * 0.55, [x + Math.cos(a) * r * 0.5, y + Math.sin(a) * r * 0.5, z], [1, 1, 0.55], 0); } sph(g, mat('#f6d070'), r * 0.3, [x, y, z - 0.05], null, 0); }
    eyes(g, '#ff7090', H, 0.13, -0.34, 0.05); g.userData.anchors = { petals: [[0, 2.6, -0.2], [0.55, 1.5, -0.3]] };
    return g;
  },
  pearl_crown_naiad(pal) {
    const g = new THREE.Group(), H = bust(g, { cloth: pal.secondaryHex, skin: '#f4e0d0', y: 0.2 }), Au = metal(pal.trimHex, 0.28, 0.92), Pe = glow('#fffbe8'), Wv = mat('#e8f4ff', { opacity: 0.8, emissive: '#6aa0d0' });
    tube(g, mat(pal.primaryHex), (u) => [0, 0.5 - u * 0.5, 0.1 + u * 1.9 + Math.sin(u * 4) * 0.2], 8, 0.36, 0.08); cn(g, mat(pal.trimHex), 0.5, 0.9, [0, -0.05, 2.35], [Math.PI / 2, 0, 0], 3, [1.8, 1, 0.3]);
    cy(g, Au, 0.42, 0.36, 0.28, [0, H[1] + 0.33, H[2]], [0, 0, 0], 10); for (let i = 0; i < 5; i++) { const a = (i - 2) * 0.55; cn(g, Au, 0.08, 0.4, [Math.sin(a) * 0.42, H[1] + 0.62, H[2] - Math.cos(a) * 0.15], [0, 0, -a * 0.4], 4); sph(g, Pe, 0.07, [Math.sin(a) * 0.42, H[1] + 0.85, H[2] - Math.cos(a) * 0.15], null, 0); }
    for (let i = 0; i < 9; i++) sph(g, Pe, 0.07, [Math.sin(i * 0.4 - 1.6) * 0.5, 1.35 - Math.cos(i * 0.4 - 1.6) * 0.25, -0.3 - Math.cos(i * 0.4 - 1.6) * 0.25], null, 0);
    limb(g, mat('#f4e0d0'), [0.5, 1.6, -0.1], [0.9, 2.2, -0.6], 0.09, 0.07); cy(g, Au, 0.04, 0.04, 2.1, [0.95, 2.4, -0.7], [0, 0, 0], 5); sph(g, Pe, 0.17, [0.95, 3.5, -0.7]); eyes(g, '#80d0ff', H, 0.13, -0.34, 0.05);
    for (let i = 0; i < 5; i++) sph(g, Wv, 0.5, [(i - 2) * 0.55, -0.55, -0.5 + (i % 2) * 0.3], [1, 0.4, 1.4], 0);
    g.userData.anchors = { spray: [[0, -0.4, -0.7], [0.95, 3.5, -0.7]] };
    return g;
  },
  blazing_phoenix(pal) {
    const g = new THREE.Group(), Fe = mat(pal.trimHex, { emissive: pal.glowHex }), Fo = mat('#e8501a', { emissive: '#a02a08' }), Gl = glow(pal.glowHex), Bk = mat('#f0b020');
    sph(g, Fe, 0.62, [0, 1.8, 0.1], [1, 1.3, 1.2]); sph(g, Fe, 0.4, [0, 2.8, -0.55], [1, 1, 1.2]); cn(g, Bk, 0.17, 0.7, [0, 2.7, -1.15], [-Math.PI / 2 - 0.2, 0, 0], 4); eyes(g, '#ffffff', [0, 2.9, -0.55], 0.22, -0.28, 0.07);
    for (let i = 0; i < 5; i++) cn(g, i % 2 ? Fo : Fe, 0.09, 0.8 + i * 0.1, [0, 3.2 + i * 0.05, -0.5 + i * 0.22], [0.9 + i * 0.12, 0, 0], 4);
    const wings = []; for (const s of [-1, 1]) { const w = new THREE.Group(); w.position.set(s * 0.45, 2.0, 0.1); g.add(w); wings.push([w, s]); for (let i = 0; i < 11; i++) { const a = -0.3 + i * 0.2, len = 2.6 - Math.abs(i - 3) * 0.12; cn(w, i % 2 ? Fo : Fe, 0.2, len, [s * Math.cos(a) * len * 0.5, Math.sin(a) * len * 0.5, 0.1 + i * 0.03], [0, 0, -s * (Math.PI / 2 - a)], 4); } }
    for (let i = 0; i < 7; i++) { const a = (i - 3) * 0.2; cn(g, i % 2 ? Fo : Fe, 0.13, 2.4 - Math.abs(i - 3) * 0.3, [Math.sin(a) * 1.2, 1.0 - Math.abs(i - 3) * 0.15, 1.0 + Math.cos(a) * 0.5], [Math.PI / 2 + 0.5 - 0.03 * i, 0, -a], 4); }
    sph(g, Gl, 0.3, [0, 1.8, -0.35], [1, 1.4, 0.6], 0);
    g.userData.tick = (t) => { for (const [w, s] of wings) w.rotation.z = s * Math.sin(t * 2.1) * 0.12; Gl.color.setRGB(1, 0.72 + Math.sin(t * 5) * 0.1, 0.25); };
    g.userData.anchors = { fire: [[1.8, 3.0, 0.2], [-1.8, 3.0, 0.2], [0, 3.3, -0.3], [0, 0.9, 1.5]] };
    return g;
  },
  antlered_pine_stag(pal) {
    const g = new THREE.Group(), Fu = mat('#8a6a3a'), Ant = mat('#d8cfa8'), Pn = mat(pal.primaryHex), Dk = mat('#2a1a0a');
    cn(g, Fu, 0.7, 1.9, [0, 0.9, 0.3], [Math.PI + 0.4, 0, 0], 7); sph(g, Fu, 0.55, [0, 2.15, -0.35], [0.9, 1.1, 1.25]); cn(g, Fu, 0.33, 0.9, [0, 1.95, -1.05], [-Math.PI / 2 + 0.2, 0, 0], 6); sph(g, Dk, 0.1, [0, 1.95, -1.55]);
    for (const s of [-1, 1]) { cn(g, Fu, 0.14, 0.55, [s * 0.5, 2.7, -0.2], [0.2, 0, s * 1.0], 4); sph(g, Dk, 0.09, [s * 0.34, 2.28, -0.74], null, 0);
      const branch = (a, dir, len, d) => { if (d > 3) return; const b2 = [a[0] + dir[0] * len, a[1] + dir[1] * len, a[2] + dir[2] * len]; limb(g, Ant, a, b2, 0.06 - d * 0.01, 0.045 - d * 0.01, 4); branch(b2, [dir[0] * 0.8 + s * 0.3, dir[1] * 0.9 + 0.3, dir[2] - 0.15], len * 0.75, d + 1); if (d < 2) branch(b2, [dir[0] * 0.5 + s * 0.6, dir[1] * 0.8, dir[2] + 0.5], len * 0.6, d + 1); };
      branch([s * 0.35, 2.8, -0.25], [s * 0.4, 1.0, -0.1], 0.65, 0); }
    for (let i = 0; i < 4; i++) { cn(g, Pn, 0.35 - i * 0.05, 0.6, [0, 1.1 + i * 0.28, 0.35 + i * 0.05], [0, 0, 0], 6); }
    for (let i = 0; i < 14; i++) sph(g, mat('#f4f8f8'), 0.05, [Math.sin(i * 2.3) * 0.5, 1.2 + (i % 5) * 0.3, 0.2 + Math.cos(i * 1.7) * 0.2], null, 0);
    return g;
  },
  coral_seahorse(pal) {
    const g = new THREE.Group(), Sk = mat(pal.primaryHex), Fn = mat(pal.trimHex, { opacity: 0.85 }), Cr = mat('#f08060');
    tube(g, Sk, (u) => [0, 2.6 - u * 2.2 - (u > 0.7 ? (u - 0.7) * 1.0 : 0), -0.2 + Math.sin(u * 3.1) * 0.5 + (u > 0.5 ? Math.sin((u - 0.5) * 12) * 0.3 : 0)], 14, 0.46, 0.08); sph(g, Sk, 0.52, [0, 2.8, -0.35], [1, 1.1, 1.1]); cy(g, Sk, 0.14, 0.2, 1.0, [0, 2.7, -1.0], [Math.PI / 2 - 0.15, 0, 0], 6); sph(g, glow(pal.glowHex), 0.12, [0.3, 2.95, -0.55], null, 0); sph(g, glow(pal.glowHex), 0.12, [-0.3, 2.95, -0.55], null, 0);
    for (let i = 0; i < 6; i++) cn(g, Fn, 0.16, 0.65, [0, 2.4 - i * 0.28, 0.5 + Math.sin(i * 0.5) * 0.15], [Math.PI / 2, 0, 0], 3, [1, 1, 0.4]);
    for (let i = 0; i < 8; i++) tor(g, mat(pal.secondaryHex), 0.36 - i * 0.02, 0.05, [0, 2.2 - i * 0.2, -0.15 + Math.sin(i * 0.4) * 0.15], [Math.PI / 2 + 0.2, 0, 0], Math.PI * 2, 8);
    for (const [x, a] of [[-0.3, 0.4], [0, 0], [0.3, -0.4]]) { limb(g, Cr, [x, 3.15, -0.3], [x * 2, 3.8, -0.3], 0.06, 0.04); limb(g, mat('#f4c0a8'), [x * 2, 3.8, -0.3], [x * 3, 4.1, -0.3], 0.04, 0.03); }
    g.userData.anchors = { spray: [[0, 2.7, -1.5], [0, 0.4, 0.2]] };
    return g;
  },
  tricorn_skull_corsair(pal) {
    const g = new THREE.Group(), Bn = mat('#e6ecf4'), Hat = mat('#0a0a0a'), Si = metal('#c0c8d8', 0.28, 0.9), Gl = glow(pal.glowHex);
    sph(g, Bn, 0.85, [0, 2.05, -0.1], [1, 1, 1.1]); bx(g, Bn, 0.7, 0.55, 0.65, [0, 1.35, -0.45]); for (let i = -2; i <= 2; i++) bx(g, mat('#1a1a1a'), 0.03, 0.28, 0.02, [i * 0.12, 1.2, -0.79]); const gold = bx(g, metal('#d4af37', 0.3, 0.95), 0.1, 0.2, 0.04, [0.12, 1.2, -0.8]);
    for (const s of [-1, 1]) { sph(g, mat('#0a0a10'), 0.27, [s * 0.32, 2.0, -0.8]); sph(g, Gl, 0.12, [s * 0.32, 2.0, -0.95], null, 0); } cn(g, mat('#0a0a10'), 0.13, 0.28, [0, 1.65, -0.95], [Math.PI, 0, 0], 3);
    cn(g, Hat, 0.95, 0.5, [-0.7, 2.75, -0.1], [0, 0, 0.9], 3, [1, 0.35, 1.1]); cn(g, Hat, 0.95, 0.5, [0.7, 2.75, -0.1], [0, 0, -0.9], 3, [1, 0.35, 1.1]); cn(g, Hat, 0.9, 0.7, [0, 2.95, -0.5], [-Math.PI / 2 + 0.2, 0, 0], 3, [1, 0.5, 1]); cy(g, Hat, 0.62, 0.7, 0.45, [0, 2.85, -0.1], [0, 0, 0], 8); tor(g, Si, 0.66, 0.045, [0, 2.65, -0.1], [Math.PI / 2, 0, 0]); sph(g, Gl, 0.1, [0, 2.8, -0.82], null, 0);
    for (const s of [-1, 1]) { bx(g, Si, 0.1, 2.9, 0.04, [s * 0.15, 1.0, 0.25], [0.2, 0, s * 0.62]); bx(g, metal('#8a8a90'), 0.45, 0.07, 0.07, [s * 0.9, 1.55, 0.15], [0, 0, s * 0.62]); }
    g.userData.anchors = { motes: [[0, 2.1, -1.0]] };
    return g;
  },
  brass_ram_head(pal) {
    const g = new THREE.Group(), Br = metal('#c9a227', 0.32, 0.85), Fu = mat(pal.primaryHex), Dk = mat('#2a1808');
    sph(g, Br, 0.8, [0, 1.9, -0.1], [1, 1.1, 1.25]); bx(g, Br, 0.7, 0.8, 1.0, [0, 1.55, -0.95], [0.15, 0, 0]); sph(g, Dk, 0.16, [0.18, 1.6, -1.48]); sph(g, Dk, 0.16, [-0.18, 1.6, -1.48]);
    for (const s of [-1, 1]) { tor(g, Br, 0.78, 0.2, [s * 0.9, 2.2, 0.0], [0, Math.PI / 2 * s + 0.4 * s, 0], Math.PI * 1.7, 10); for (let i = 0; i < 4; i++) tor(g, mat(pal.trimHex), 0.7 - i * 0.11, 0.05, [s * 0.9, 2.2, 0.0], [0, Math.PI / 2 * s + 0.4 * s, 0], Math.PI * 1.6, 8); sph(g, glow(pal.glowHex), 0.1, [s * 0.38, 2.15, -0.85], null, 0); cn(g, Br, 0.2, 0.6, [s * 0.65, 2.55, 0.35], [-0.5, 0, s * 0.9], 4); }
    for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI - Math.PI; tor(g, mat('#e8c860'), 0.13, 0.04, [Math.cos(a) * 0.95, 0.85 + Math.sin(a) * 0.4, -0.3], [0, 0, 0], Math.PI * 2, 6); } cy(g, Br, 0.4, 0.5, 0.5, [0, 0.8, 0.1], [0, 0, 0], 8);
    return g;
  },
  hooded_keeper_lantern(pal) {
    const g = new THREE.Group(), Cl = mat(pal.primaryHex), Gl = glow(pal.glowHex), Br = metal(pal.trimHex, 0.4, 0.8);
    cn(g, Cl, 0.85, 2.3, [0, 0.95, 0.1], [Math.PI, 0, 0], 8); cn(g, Cl, 0.7, 1.3, [0, 2.4, 0.05], [-0.25, 0, 0], 7); sph(g, mat('#1a0e06'), 0.36, [0, 2.2, -0.25], [1, 1.1, 0.6]); eyes(g, pal.glowHex, [0, 2.25, -0.28], 0.14, -0.15, 0.055);
    limb(g, Cl, [0.4, 1.6, -0.1], [0.55, 1.45, -0.9], 0.13, 0.1); limb(g, Cl, [0.55, 1.45, -0.9], [0.6, 1.25, -1.7], 0.1, 0.08); sph(g, mat('#c8a888'), 0.1, [0.6, 1.25, -1.75]);
    const L = new THREE.Group(); L.position.set(0.6, 0.65, -1.75); g.add(L); cy(L, Br, 0.36, 0.38, 0.08, [0, 0.55, 0], [0, 0, 0], 6); cy(L, Br, 0.34, 0.34, 0.08, [0, -0.5, 0], [0, 0, 0], 6); cn(L, Br, 0.4, 0.3, [0, 0.8, 0], [0, 0, 0], 6); cy(L, glow('#fff0c8', 0.55), 0.3, 0.3, 1.0, [0, 0.02, 0], [0, 0, 0], 6); const fl = sph(L, Gl, 0.26, [0, -0.08, 0], [1, 1.6, 1]); sph(L, glow('#fff8e0'), 0.12, [0, -0.15, 0], [1, 1.5, 1], 0); for (const a of [0.8, 2.4, 4.0, 5.6]) cy(L, Br, 0.025, 0.025, 1.05, [Math.cos(a) * 0.3, 0.02, Math.sin(a) * 0.3], [0, 0, 0], 3);
    for (let i = 0; i < 5; i++) { sph(g, Br, 0.08, [-0.3 + i * 0.13, 0.95, -0.55], null, 0); bx(g, Br, 0.04, 0.3, 0.04, [-0.3 + i * 0.13, 0.75, -0.55]); }
    g.userData.tick = (t) => { fl.scale.y = 1.6 + Math.sin(t * 9) * 0.2; L.rotation.z = Math.sin(t * 1.5) * 0.07; };
    g.userData.anchors = { motes: [[0.6, 0.65, -1.75], [0.6, 1.8, -1.75]] };
    return g;
  },
  thunder_eagle(pal) {
    const g = new THREE.Group(), Fe = mat(pal.secondaryHex), Dk = mat(pal.primaryHex), Au = mat(pal.trimHex, { emissive: pal.trimHex }), Bk = mat('#e8b020'), Gl = glow(pal.glowHex);
    sph(g, Fe, 0.62, [0, 1.8, 0.2], [1, 1.3, 1.2]); sph(g, Fe, 0.42, [0, 2.75, -0.5], [1, 1.1, 1.2]); cn(g, Bk, 0.2, 0.8, [0, 2.6, -1.1], [-Math.PI / 2 - 0.4, 0, 0], 4); eyes(g, '#fff060', [0, 2.85, -0.6], 0.22, -0.3, 0.07); cn(g, Dk, 0.5, 0.45, [0, 3.0, -0.45], [-0.3, 0, 0], 4, [1, 0.5, 1]);
    for (const s of [-1, 1]) for (let i = 0; i < 10; i++) { const a = -0.15 + i * 0.17, len = 2.5 - Math.abs(i - 3) * 0.14; cn(g, i % 3 ? Dk : Fe, 0.19, len, [s * (0.35 + Math.cos(a) * len * 0.5), 2.1 + Math.sin(a) * len * 0.5, 0.25 + i * 0.04], [0, 0, -s * (Math.PI / 2 - a)], 4); }
    for (let i = 0; i < 7; i++) cn(g, i % 2 ? Dk : Fe, 0.14, 1.5, [(i - 3) * 0.22, 1.0, 1.0], [Math.PI / 2 + 0.3, 0, (i - 3) * 0.12], 4);
    for (const s of [-1, 1]) { limb(g, Bk, [s * 0.3, 1.25, -0.25], [s * 0.35, 0.65, -0.8], 0.09, 0.07); for (let k = -1; k <= 1; k++) cn(g, Bk, 0.045, 0.3, [s * 0.35 + k * 0.1, 0.5, -0.95], [Math.PI / 2 + 0.5, 0, 0], 3); bx(g, Gl, 0.06, 0.8, 0.06, [s * 0.38, 0.1, -1.1], [0.3, 0, s * 0.25]); bx(g, Gl, 0.05, 0.5, 0.05, [s * 0.5, -0.25, -1.2], [0.2, 0, -s * 0.5]); }
    g.userData.tick = (t) => { Gl.color.setRGB(1, 0.8 + Math.sin(t * 24) * 0.2, 0.3); };
    g.userData.anchors = { arc: [[2.9, 3.0, 0.3], [-2.9, 3.0, 0.3], [0.4, 0.0, -1.1], [-0.4, 0.0, -1.1]] };
    return g;
  },
  rotating_astrolabe_rings(pal) {
    const g = new THREE.Group(), Br = metal(pal.trimHex, 0.3, 0.9), Dk = metal('#6a4a1c', 0.4, 0.8), Gl = glow(pal.glowHex);
    cy(g, Dk, 0.2, 0.4, 1.6, [0, 0.8, 0], [-0.2, 0, 0], 7); const ring = []; const pivot = new THREE.Group(); pivot.position.set(0, 2.5, -0.35); g.add(pivot);
    for (let i = 0; i < 4; i++) { const r = new THREE.Group(); pivot.add(r); tor(r, i % 2 ? Dk : Br, 1.3 - i * 0.26, 0.07, [0, 0, 0], [0, 0, 0], Math.PI * 2, 18); for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2, rr = 1.3 - i * 0.26; bx(r, Br, 0.05, 0.14, 0.05, [Math.cos(a) * rr, Math.sin(a) * rr, 0], [0, 0, a]); } sph(r, Gl, 0.06, [1.3 - i * 0.26, 0, 0], null, 0); ring.push(r); }
    const core = sph(pivot, Gl, 0.3, [0, 0, 0], null, 1); cn(pivot, Br, 0.1, 1.5, [0, 0, 0], [0, 0, Math.PI / 2], 4); for (let i = 0; i < 3; i++) bx(pivot, Br, 0.04, 1.7, 0.04, [0, 0, 0], [0, i * 1.05, 0]);
    g.userData.tick = (t) => { ring[0].rotation.x = t * 0.5; ring[1].rotation.y = t * 0.8; ring[2].rotation.z = t * -0.6 + 1; ring[3].rotation.x = t * -1.1; ring[3].rotation.y = t * 0.3; core.scale.setScalar(1 + Math.sin(t * 3) * 0.1); };
    g.userData.anchors = { motes: [[0, 2.5, -0.35]] };
    return g;
  },
  oyster_pearl_cradle(pal) {
    const g = new THREE.Group(), Sh = mat(pal.secondaryHex), In = mat('#f6e8f2', { emissive: '#3a3040' }), Pe = glow('#fffaff'), Ha = glow(pal.glowHex, 0.4);
    const top = new THREE.Group(); top.position.set(0, 1.0, 0.5); g.add(top); cn(top, Sh, 1.5, 0.3, [0, 0.9, -0.9], [Math.PI / 2 - 0.1, 0, 0], 12, [1, 1, 0.45]); for (let i = 0; i < 9; i++) { const a = (i / 8) * Math.PI - Math.PI; limb(top, mat(pal.primaryHex), [0, 0.8, -0.2], [Math.cos(a) * 1.4, 0.8 + Math.abs(Math.sin(a)) * 0.2, -0.2 - Math.abs(Math.sin(a)) * 1.7], 0.02, 0.07, 4); }
    cn(g, Sh, 1.5, 0.3, [0, 0.35, -0.5], [-Math.PI / 2 + 0.1, 0, 0], 12, [1, 1, 0.45]); sph(g, In, 1.2, [0, 0.7, -0.5], [1, 0.22, 1.2]); const pearl = sph(g, Pe, 0.7, [0, 1.45, -0.5], null, 2); const halo = sph(g, Ha, 1.1, [0, 1.45, -0.5]); halo.material.depthWrite = false;
    for (let i = 0; i < 5; i++) { const a = i * 1.25 + 0.3; limb(g, mat('#f08060'), [Math.cos(a) * 0.9, 0.5, -0.5 + Math.sin(a) * 0.9], [Math.cos(a) * 1.3, 1.1 + (i % 2) * 0.4, -0.5 + Math.sin(a) * 1.2], 0.08, 0.04, 4); }
    g.userData.tick = (t) => { top.rotation.x = -0.35 - Math.sin(t * 0.7) * 0.06; pearl.scale.setScalar(1 + Math.sin(t * 2) * 0.04); halo.scale.setScalar(1 + Math.sin(t * 2 + 1) * 0.1); };
    g.userData.anchors = { spray: [[0, 1.5, -0.5], [0.8, 0.5, -1.4]] };
    return g;
  },
  conch_trident_triton(pal) {
    const g = new THREE.Group(), H = bust(g, { cloth: pal.primaryHex, skin: '#a8d0d8' }), Au = metal(pal.trimHex, 0.3, 0.85), Cn = mat('#f2ebdd'), Bd = mat('#e0e8f0');
    for (let i = 0; i < 5; i++) cn(g, Bd, 0.16 - i * 0.02, 0.6 - i * 0.05, [(i - 2) * 0.1, 1.55 - Math.abs(i - 2) * 0.05, -0.38], [Math.PI, 0, (i - 2) * 0.2], 4);
    for (let i = 0; i < 7; i++) { const a = (i - 3) * 0.4; cn(g, mat('#e8b0a0'), 0.14, 0.5, [Math.sin(a) * 0.4, H[1] + 0.5 + Math.abs(i - 3) * -0.04, -0.1], [0, 0, -a * 0.6], 4); }
    for (let k = 0; k < 5; k++) tor(g, Cn, 0.22 + k * 0.1, 0.1, [0.15, 1.9, -0.6 - k * 0.22], [0.2, 0.3, 0], Math.PI * 2, 8); cn(g, mat('#e0b090'), 0.3, 0.5, [0.2, 1.9, -1.8], [-Math.PI / 2, 0, 0], 8); limb(g, mat('#a8d0d8'), [0.45, 1.5, -0.15], [0.3, 1.85, -0.65], 0.1, 0.08);
    cy(g, Au, 0.05, 0.05, 3.5, [-0.9, 1.9, -0.5], [0, 0, 0.08], 5); for (const x of [-0.45, 0, 0.45]) { cy(g, Au, 0.04, 0.04, 0.55, [-0.95 + x * 0.9, 3.8, -0.5], [0, 0, 0], 4); cn(g, Au, 0.07, 0.3, [-0.95 + x * 0.9, 4.15, -0.5], [0, 0, 0], 4); } bx(g, Au, 0.95, 0.06, 0.06, [-0.95, 3.6, -0.5]); limb(g, mat('#a8d0d8'), [-0.5, 1.4, -0.1], [-0.88, 1.5, -0.5], 0.1, 0.08); eyes(g, '#80ffe8', H, 0.13, -0.34, 0.05);
    g.userData.anchors = { spray: [[0.2, 1.9, -1.9], [-0.95, 4.2, -0.5]] };
    return g;
  },
  gallows_axeman_bust(pal) {
    const g = new THREE.Group(), H = bust(g, { cloth: '#1a1410', skin: '#2a1810' }), Rd = glow(pal.glowHex), Ir = metal('#6a6a70', 0.5, 0.8), Wd = mat('#4a2a14');
    cn(g, mat('#1a1410'), 0.55, 0.9, [0, H[1] + 0.2, H[2] + 0.05], [0, 0, 0], 7); sph(g, mat('#0a0806'), 0.3, [0, H[1] - 0.02, H[2] - 0.26], [1, 1.1, 0.5]); for (const s of [-1, 1]) bx(g, Rd, 0.14, 0.05, 0.04, [s * 0.14, H[1] + 0.06, H[2] - 0.43]);
    for (const s of [-1, 1]) { sph(g, mat('#2a2018'), 0.23, [s * 0.62, 1.55, -0.05]); limb(g, mat('#1a1410'), [s * 0.5, 1.5, -0.1], [s * 0.6, 1.1, -0.9], 0.14, 0.12); }
    cy(g, Wd, 0.06, 0.07, 3.0, [0.3, 1.5, -1.0], [0, 0, 0.3], 5); const bl = new THREE.Mesh(new THREE.ConeGeometry(0.7, 0.4, 3), Ir); bl.position.set(-0.4, 2.85, -1.0); bl.rotation.set(0, 0, Math.PI / 2 + 0.3); bl.scale.set(1, 1, 0.12); g.add(bl); bx(g, Ir, 0.12, 0.5, 0.1, [-0.05, 2.7, -1.0]); sph(g, Rd, 0.07, [-0.7, 2.9, -1.0], null, 0);
    for (let i = 0; i < 6; i++) tor(g, metal('#34302c', 0.5, 0.8), 0.1, 0.03, [0, 1.1 - i * 0.2, -0.4 + i * 0.07], [i % 2 ? 0 : Math.PI / 2, i % 2 ? Math.PI / 2 : 0, 0], Math.PI * 2, 6);
    g.userData.tick = (t) => { Rd.color.setRGB(1, 0.18 + Math.sin(t * 3) * 0.1, 0.12); };
    return g;
  },
  emerald_hooded_cobra(pal) {
    const g = new THREE.Group(), Sk = mat('#2c6a3c'), Em = mat('#4ad07a', { emissive: '#14602a' }), Gl = glow(pal.glowHex), Pl = mat('#d8c070');
    tube(g, Sk, (u) => [Math.sin(u * 9) * 0.5 * (1 - u * 0.5), 0.15 + u * 2.0, 0.6 - u * 1.2 + Math.cos(u * 9) * 0.4 * (1 - u * 0.5)], 18, 0.34, 0.26); for (let i = 0; i < 12; i++) sph(g, i % 2 ? Em : Sk, 0.17, [Math.sin(i * 0.5 * 1.35) * 0.1, 0.3 + i * 0.16, 0.0 - i * 0.07], [1, 0.4, 1], 0);
    const hood = new THREE.Group(); hood.position.set(0, 2.4, -0.5); g.add(hood); cy(hood, Sk, 0.9, 0.35, 0.18, [0, 0.3, 0], [Math.PI / 2 - 0.2, 0, 0], 10).scale.set(1, 1, 1.5); for (let i = 0; i < 5; i++) sph(hood, Em, 0.14, [Math.cos(i * 0.9) * 0.1, 0.5 - i * 0.12, -0.15], [1.6, 1, 0.3], 0); cy(hood, Em, 0.45, 0.45, 0.04, [0, 0.45, -0.28], [Math.PI / 2 - 0.2, 0, 0], 10);
    sph(g, Sk, 0.4, [0, 2.9, -1.0], [1, 0.9, 1.4]); eyes(g, pal.glowHex, [0, 3.0, -1.0], 0.22, -0.4, 0.09); for (const s of [-1, 1]) cn(g, Pl, 0.04, 0.4, [s * 0.1, 2.55, -1.55], [Math.PI, 0, 0], 3); limb(g, mat('#c04050'), [0, 2.7, -1.4], [0.05, 2.55, -1.95], 0.03, 0.012, 3); limb(g, mat('#c04050'), [0.05, 2.55, -1.95], [0.2, 2.5, -2.2], 0.012, 0.01, 3); limb(g, mat('#c04050'), [0.05, 2.55, -1.95], [-0.15, 2.5, -2.2], 0.012, 0.01, 3);
    const gem = sph(g, glow('#7affaa'), 0.2, [0, 3.2, -0.85], null, 0); gem.scale.set(0.8, 1.3, 0.8);
    g.userData.tick = (t) => { hood.scale.set(1 + Math.sin(t * 2) * 0.03, 1, 1); gem.scale.y = 1.3 + Math.sin(t * 4) * 0.15; };
    g.userData.anchors = { motes: [[0, 3.2, -0.85]] };
    return g;
  },
  rime_wolf_howl(pal) {
    const g = new THREE.Group(), Fu = mat(pal.secondaryHex), Ic = mat('#e8f6ff', { emissive: '#406a80' }), Dk = mat(pal.primaryHex), Gl = glow(pal.glowHex);
    cn(g, Fu, 0.8, 2.0, [0, 0.85, 0.3], [Math.PI + 0.45, 0, 0], 7); sph(g, Fu, 0.62, [0, 2.2, -0.35], [1, 1, 1.1]); const jaw = new THREE.Group(); jaw.position.set(0, 2.0, -0.7); g.add(jaw); cn(g, Fu, 0.4, 1.3, [0, 2.55, -1.2], [-Math.PI / 2 + 0.7, 0, 0], 6, [1, 1, 0.7]); cn(jaw, Dk, 0.3, 1.0, [0, -0.15, -0.5], [-Math.PI / 2 - 0.35, 0, 0], 6, [1, 1, 0.5]);
    for (let i = 0; i < 4; i++) for (const s of [-1, 1]) { cn(g, Ic, 0.05, 0.28, [s * (0.18 + i * 0.03), 2.15, -1.0 - i * 0.2], [Math.PI, 0, 0], 3); cn(jaw, Ic, 0.045, 0.22, [s * 0.15, 0.0, -0.3 - i * 0.2], [0, 0, 0], 3); }
    eyes(g, pal.glowHex, [0, 2.45, -0.55], 0.26, -0.36, 0.08); for (const s of [-1, 1]) cn(g, Dk, 0.22, 0.75, [s * 0.4, 3.0, -0.1], [0.1, 0, s * 0.25], 4);
    for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; cn(g, i % 2 ? Ic : Fu, 0.1, 0.5 + (i % 3) * 0.1, [Math.cos(a) * 0.95, 1.95 + Math.sin(a) * 0.95, 0.55], [0, 0, a - Math.PI / 2], 4); }
    for (let i = 0; i < 8; i++) { const a = i * 0.78; cn(g, mat('#cfeaff', { emissive: '#4a7a9a' }), 0.07, 0.42, [Math.cos(a) * 0.5, 3.1 + (i % 3) * 0.1, Math.sin(a) * 0.4], [0, 0, Math.cos(a) * 0.3], 4); }
    g.userData.tick = (t) => { jaw.rotation.x = 0.35 + Math.sin(t * 0.8) * 0.05; };
    g.userData.anchors = { frost: [[0, 2.7, -2.0], [0, 3.1, 0]] };
    return g;
  },
  banded_keg_burning_fuse(pal) {
    const g = new THREE.Group(), Wd = mat(pal.primaryHex), Bn = metal('#2a2826', 0.45, 0.85), Au = metal(pal.trimHex, 0.3, 0.9), Fl = glow(pal.glowHex);
    for (const s of [-1, 1]) { bx(g, metal('#c8ccd0', 0.3, 0.9), 0.09, 3.0, 0.04, [s * 0.1, 1.5, 0.45], [0.1, 0, s * 0.65]); bx(g, Au, 0.55, 0.08, 0.08, [s * 1.1, 0.7, 0.4], [0, 0, s * 0.65]); }
    const keg = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 1.8, 12), Wd); keg.position.set(0, 1.5, -0.1); g.add(keg); sph(g, Wd, 1.0, [0, 1.5, -0.1], [1, 0.95, 1], 1); for (const y of [0.7, 1.2, 1.8, 2.3]) tor(g, Bn, 0.92 + (y === 0.7 || y === 2.3 ? -0.15 : 0), 0.08, [0, y, -0.1], [Math.PI / 2, 0, 0], Math.PI * 2, 12);
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; bx(g, mat(pal.secondaryHex), 0.05, 1.7, 0.05, [Math.cos(a) * 0.92, 1.5, -0.1 + Math.sin(a) * 0.92], [0, -a, 0]); } sph(g, mat('#2a1a0a'), 0.25, [0, 1.55, -1.1], [1, 1, 0.5]); for (const s of [-1, 1]) tor(g, Au, 0.18, 0.05, [s * 0.65, 1.5, -0.88], [0.3, 0.4 * s, 0], Math.PI * 2, 6);
    cy(g, Au, 0.5, 0.58, 0.3, [0, 2.65, -0.1], [0, 0, 0], 10); for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; cn(g, Au, 0.09, 0.35, [Math.cos(a) * 0.45, 2.95, Math.sin(a) * 0.45 - 0.1], [0, 0, 0], 4); }
    tube(g, mat('#c8b890'), (u) => [Math.sin(u * 3) * 0.3, 2.3 + u * 0.8 - u * u * 0.3, -0.1 - u * 1.4], 8, 0.06, 0.05, 4); const fuse = new THREE.Group(); fuse.position.set(0.15, 2.9, -1.5); g.add(fuse); const f1 = sph(fuse, Fl, 0.2, [0, 0.15, 0], [1, 1.6, 1]); sph(fuse, glow('#fff8c0'), 0.1, [0, 0.1, 0], [1, 1.4, 1], 0); for (let i = 0; i < 6; i++) bx(fuse, glow('#ffe080'), 0.04, 0.04, 0.04, [Math.sin(i * 1.1) * 0.35, 0.3 + i * 0.1, Math.cos(i * 1.1) * 0.2]);
    g.userData.tick = (t) => { f1.scale.set(1, 1.6 + Math.sin(t * 15) * 0.35, 1); fuse.rotation.z = Math.sin(t * 6) * 0.15; };
    g.userData.anchors = { fire: [[0.15, 3.0, -1.5]], sparks: [[0.15, 3.1, -1.5]] };
    return g;
  },
  hooded_reaper_chalice(pal) {
    const g = new THREE.Group(), Rb = mat(pal.primaryHex), Bn = mat('#e8d8cc'), Gl = glow(pal.glowHex), Au = metal(pal.trimHex, 0.35, 0.85);
    cn(g, Rb, 0.95, 2.6, [0, 1.05, 0.15], [Math.PI, 0, 0], 8); for (let i = 0; i < 6; i++) bx(g, Rb, 0.2, 0.9 + (i % 3) * 0.3, 0.05, [(i - 2.5) * 0.28, -0.1 - (i % 3) * 0.2, 0.25 + (i % 2) * 0.1], [0, 0, Math.sin(i) * 0.18]);
    cn(g, Rb, 0.72, 1.4, [0, 2.5, 0.1], [-0.2, 0, 0], 8); sph(g, mat('#050304'), 0.45, [0, 2.4, -0.2], [1, 1.1, 0.7]); sph(g, Bn, 0.32, [0, 2.38, -0.3], [1, 1.1, 0.9]); for (const s of [-1, 1]) { sph(g, mat('#0a0204'), 0.1, [s * 0.12, 2.42, -0.55], [1, 1.2, 0.5], 0); sph(g, Gl, 0.05, [s * 0.12, 2.42, -0.6], null, 0); } for (let i = -2; i <= 2; i++) bx(g, mat('#0a0204'), 0.02, 0.11, 0.02, [i * 0.07, 2.12, -0.58]);
    for (const s of [-1, 1]) { limb(g, Bn, [s * 0.5, 1.75, -0.1], [s * 0.35, 1.5, -0.95], 0.07, 0.05); }
    limb(g, Bn, [0.35, 1.5, -0.95], [0.1, 1.9, -1.6], 0.05, 0.05); for (let k = 0; k < 4; k++) limb(g, Bn, [0.1, 1.9, -1.6], [0.1 + (k - 1.5) * 0.09, 2.05, -1.75], 0.03, 0.015, 3);
    const ch = new THREE.Group(); ch.position.set(0, 2.1, -1.7); g.add(ch); cy(ch, Au, 0.04, 0.04, 0.5, [0, -0.3, 0], [0, 0, 0], 5); cy(ch, Au, 0.3, 0.12, 0.2, [0, -0.62, 0], [0, 0, 0], 8); cn(ch, Au, 0.38, 0.55, [0, 0.1, 0], [Math.PI, 0, 0], 8); const wine = cy(ch, glow('#ff2a2a'), 0.34, 0.34, 0.03, [0, 0.37, 0], [0, 0, 0], 10); sph(ch, glow('#ff4a2a'), 0.15, [0, 0.55, 0], [1, 1.8, 1]);
    for (let i = 0; i < 3; i++) limb(g, Au, [0, 1.1, -0.4], [0.5 - i * 0.3, 0.2, -0.9], 0.02, 0.02, 3);
    g.userData.tick = (t) => { wine.scale.setScalar(1 + Math.sin(t * 5) * 0.05); ch.rotation.z = Math.sin(t * 1.2) * 0.03; };
    g.userData.anchors = { fire: [[0, 2.7, -1.7], [0, 0.4, 0.4]], embers: [[0, 2.7, -1.7]] };
    return g;
  },
};

export const FIGUREHEAD_IDS = Object.keys(FIGUREHEADS);
