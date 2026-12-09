// Living islands: region-specific instanced flora, ambient wildlife, carved totems, cliff paintings
// and rare washed-up shoreline loot. Shared by the 3D Deck islands and the landfall shore scenes.
//
// Everything is low-poly and deterministic: flora is drawn with a handful of InstancedMeshes,
// creatures are small primitive rigs animated from one update(t) call, and no display names live here.

import * as THREE from 'three';
import { mat, glow, box, cyl, cone, ball, mesh } from './lowpoly.js';
import { hashString, mulberry32, clamp } from '../core/mathUtil.js';

// ───────────────────────────── instanced flora ─────────────────────────────

function instanced(parent, geo, material, spots, colors) {
  if (!spots.length) return null;
  const im = new THREE.InstancedMesh(geo, material, spots.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s3 = new THREE.Vector3(), p3 = new THREE.Vector3();
  spots.forEach((sp, i) => {
    e.set(sp.rx || 0, sp.ry || 0, sp.rz || 0);
    q.setFromEuler(e);
    s3.set(sp.s * (sp.sx || 1), sp.s * (sp.sy || 1), sp.s * (sp.sz || 1));
    p3.set(sp.x, sp.y, sp.z);
    m4.compose(p3, q, s3);
    im.setMatrixAt(i, m4);
    if (colors) im.setColorAt(i, new THREE.Color(colors[i % colors.length]));
  });
  im.instanceMatrix.needsUpdate = true;
  if (colors && im.instanceColor) im.instanceColor.needsUpdate = true;
  im.frustumCulled = true;
  parent.add(im);
  return im;
}

const G = {
  trunk: new THREE.CylinderGeometry(0.55, 0.95, 1, 5),
  crown: new THREE.ConeGeometry(2.4, 1, 7),
  fern: new THREE.ConeGeometry(1.15, 1, 5),
  flower: new THREE.IcosahedronGeometry(0.24, 0),
  canopy: new THREE.IcosahedronGeometry(2.6, 0),
  leaf: new THREE.ConeGeometry(1.5, 0.5, 6),
  stem: new THREE.CylinderGeometry(0.12, 0.17, 0.6, 5),
  cap: new THREE.IcosahedronGeometry(0.4, 0),
  drift: new THREE.CylinderGeometry(0.22, 0.38, 1, 4),
  bramble: new THREE.IcosahedronGeometry(0.75, 0),
  oat: new THREE.ConeGeometry(0.4, 1, 3),
  spire: new THREE.ConeGeometry(1, 1, 5),
  crack: new THREE.BoxGeometry(0.35, 0.06, 1),
};

/** Region flora keys: the four world regions get four distinct plant families. */
export function regionKey(regionId, volcanic) {
  if (volcanic) return 'cinder';
  if (regionId === 'mossback_isles') return 'elder';
  if (regionId === 'ochre_wilds') return 'wilds';
  return 'bounty';
}

/**
 * Build region flora.
 * @param {object} o { regionId, volcanic, rnd, groundAt(x,z), sample() -> [x,z], count }
 */
export function islandFlora(o) {
  const key = regionKey(o.regionId, o.volcanic);
  const g = new THREE.Group();
  const groundAt = o.groundAt || (() => 0);
  const sample = o.sample;
  const scale = o.scale || 1;
  const n = (k) => Math.max(1, Math.round(k * (o.count || 1)));
  const spend = (count, minH, maxH, place) => {
    const spots = [];
    for (let i = 0; i < count * 3 && spots.length < count; i++) {
      const [x, z] = sample();
      const y = groundAt(x, z);
      if (y < minH || y > maxH) continue;
      spots.push(place(x, y, z));
    }
    return spots;
  };
  let update = () => {};

  if (key === 'bounty') {
    const palms = spend(n(10), 3, 200, (x, y, z) => ({ x, y: y - 0.4, z, s: scale * (0.75 + o.rnd() * 0.4), sy: 12 + o.rnd() * 6, ry: o.rnd() * 6.28, rz: (o.rnd() - 0.5) * 0.18 }));
    instanced(g, G.trunk, mat('#7a5a3a'), palms);
    instanced(g, G.crown, mat('#3e8a3e'), palms.map((p) => ({ ...p, y: p.y + p.sy * p.s, sy: 0.55, sx: 1.05, sz: 1.05 })));
    const ferns = spend(n(20), 6, 120, (x, y, z) => ({ x, y, z, s: scale * (0.6 + o.rnd() * 0.4), ry: o.rnd() * 6.28 }));
    instanced(g, G.fern, mat('#4a9a4a'), ferns);
    const flowers = spend(n(26), 6, 90, (x, y, z) => ({ x, y: y + 0.3 * scale, z, s: scale * (0.45 + o.rnd() * 0.4), ry: o.rnd() * 6.28 }));
    instanced(g, G.flower, new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true }), flowers, ['#ff5a7a', '#ff9a4a', '#ffd84a', '#ff6ab0']);
  } else if (key === 'elder') {
    const trees = spend(n(9), 4, 180, (x, y, z) => ({ x, y: y - 0.3, z, s: scale * (0.9 + o.rnd() * 0.4), sy: 10 + o.rnd() * 6, ry: o.rnd() * 6.28, rz: (o.rnd() - 0.5) * 0.1 }));
    instanced(g, G.trunk, mat('#5a4a2e'), trees);
    instanced(g, G.canopy, mat('#2f7a4a'), trees.map((p) => ({ ...p, y: p.y + p.sy * p.s * 0.95, s: p.s * 1.5, sx: 1.35, sy: 0.85 })));
    const leaves = spend(n(16), 6, 110, (x, y, z) => ({ x, y: y + 0.25, z, s: scale * (0.9 + o.rnd() * 0.6), ry: o.rnd() * 6.28, rz: (o.rnd() - 0.5) * 0.5 }));
    instanced(g, G.leaf, mat('#3e9a5a'), leaves);
    const shrooms = spend(n(12), 4, 130, (x, y, z) => ({ x, y, z, s: scale * (0.9 + o.rnd() * 0.8), ry: o.rnd() * 6.28 }));
    instanced(g, G.stem, mat('#c8c0a0'), shrooms);
    instanced(g, G.cap, glow('#7dffd8', 0.85), shrooms.map((p) => ({ ...p, y: p.y + 0.6 * p.s })));
  } else if (key === 'wilds') {
    const drift = spend(n(11), 3, 150, (x, y, z) => ({ x, y: y - 0.2, z, s: scale * (0.9 + o.rnd() * 0.5), sy: 6 + o.rnd() * 8, ry: o.rnd() * 6.28, rz: (o.rnd() - 0.5) * 0.7 }));
    instanced(g, G.drift, mat('#9a9082'), drift);
    const bramble = spend(n(16), 3, 100, (x, y, z) => ({ x, y, z, s: scale * (0.9 + o.rnd() * 0.9), ry: o.rnd() * 6.28, sx: 1.2, sy: 0.7 }));
    instanced(g, G.bramble, mat('#4a5a34'), bramble);
    const oats = spend(n(22), 3, 120, (x, y, z) => ({ x, y, z: z, s: scale * (1 + o.rnd() * 0.8), sy: 2.2, ry: o.rnd() * 6.28, rz: (o.rnd() - 0.5) * 0.2 }));
    instanced(g, G.oat, mat('#c8b878'), oats);
    update = (t) => { g.rotation.z = Math.sin(t * 0.4) * 0.004; };
  } else {
    const spires = spend(n(14), 2, 220, (x, y, z) => ({ x, y: y - 0.5, z, s: scale * (0.8 + o.rnd() * 0.6), sy: 6 + o.rnd() * 12, ry: o.rnd() * 6.28, rz: (o.rnd() - 0.5) * 0.2 }));
    instanced(g, G.spire, mat('#2a2426'), spires);
    const ash = spend(n(9), 4, 150, (x, y, z) => ({ x, y: y - 0.3, z, s: scale * (0.9 + o.rnd() * 0.4), sy: 7 + o.rnd() * 5, ry: o.rnd() * 6.28, rz: (o.rnd() - 0.5) * 0.25 }));
    instanced(g, G.trunk, mat('#3a302c'), ash);
    const cracks = spend(n(18), 0.5, 60, (x, y, z) => ({ x, y: y + 0.1, z, s: scale * (1.4 + o.rnd() * 2.2), ry: o.rnd() * 6.28 }));
    const crackMesh = instanced(g, G.crack, glow('#ff6a1a', 0.95), cracks);
    if (crackMesh) update = (t) => { crackMesh.material.color.setHSL(0.045 + Math.sin(t * 1.6) * 0.012, 1, 0.52 + Math.sin(t * 2.4) * 0.07); };
  }
  return { group: g, update, key };
}

// ───────────────────────────── wildlife ─────────────────────────────

const PIG_COATS = ['#e59aa2', '#d8c8b8', '#3a3230']; // pink, spotted, black boar
const CHICK_COATS = ['#f4f0e6', '#e8b0a0', '#e8c24a']; // white, red-speckled, rare golden
const BIRD_COATS = ['#e0402a', '#3a8ae0', '#f4d03a']; // scarlet macaw, blue macaw, parrot

function fourLegs(g, color, y, spanX, spanZ, h = 0.75, w = 0.28) {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(box(w, h, w, mat(color), sx * spanX, y, sz * spanZ));
}

function buildPig(color, scale) {
  const g = new THREE.Group();
  g.add(box(1.4, 0.95, 2.2, mat(color), 0, 1.0, 0));
  const head = new THREE.Group(); head.position.set(0, 1.15, -1.25); g.add(head);
  head.add(box(0.95, 0.85, 0.9, mat(color), 0, 0, 0));
  head.add(box(0.5, 0.38, 0.3, mat('#c87a84'), 0, -0.15, -0.58));
  for (const s of [-1, 1]) head.add(cone(0.18, 0.35, mat(color), s * 0.3, 0.62, 0.05, 4), ball(0.07, mat('#1a1410'), s * 0.28, 0.18, -0.44));
  fourLegs(g, color, 0.4, 0.48, 0.72);
  g.add(box(0.1, 0.1, 0.5, mat(color), 0, 1.25, 1.2));
  g.scale.setScalar(scale);
  return { g, head };
}

function buildChicken(color, scale) {
  const g = new THREE.Group();
  const body = ball(0.45, mat(color), 0, 0.62, 0); body.scale.set(1, 0.95, 1.25); g.add(body);
  const head = new THREE.Group(); head.position.set(0, 1.0, -0.34); g.add(head);
  head.add(ball(0.24, mat(color), 0, 0, 0), cone(0.09, 0.26, mat('#e8a02a'), 0, -0.02, -0.26, 4).rotateX(-Math.PI / 2), box(0.07, 0.2, 0.26, mat('#c82a1e'), 0, 0.22, 0.02));
  g.add(cone(0.3, 0.65, mat(color), 0, 0.72, 0.55, 4).rotateX(-0.6));
  for (const s of [-1, 1]) g.add(box(0.07, 0.42, 0.07, mat('#d8a24a'), s * 0.15, 0.2, 0.02));
  g.scale.setScalar(scale);
  return { g, head };
}

function buildCrab(color, scale) {
  const g = new THREE.Group();
  g.add(box(0.8, 0.3, 0.62, mat(color), 0, 0.28, 0));
  for (const s of [-1, 1]) {
    g.add(box(0.14, 0.14, 0.14, mat(color), s * 0.22, 0.48, -0.22));
    g.add(box(0.4, 0.16, 0.2, mat(color), s * 0.55, 0.3, -0.3));
    for (let k = 0; k < 3; k++) g.add(box(0.5, 0.08, 0.08, mat(color), s * 0.55, 0.22, 0.05 + k * 0.2).rotateZ(s * 0.25));
  }
  g.scale.setScalar(scale);
  return { g, head: null };
}

function buildSnake(color, scale) {
  const g = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const ring = mesh(new THREE.TorusGeometry(0.55 - i * 0.14, 0.14, 4, 8), mat(color), 0, 0.16 + i * 0.16, 0);
    ring.rotation.x = Math.PI / 2; g.add(ring);
  }
  const head = new THREE.Group(); head.position.set(0, 0.62, -0.32); g.add(head);
  head.add(box(0.26, 0.2, 0.4, mat(color), 0, 0, 0), ball(0.05, mat('#ffd84a'), 0.1, 0.06, -0.18), box(0.08, 0.08, 0.28, mat('#c8a24a'), 0, 0.02, 0.32));
  g.scale.setScalar(scale);
  return { g, head };
}

function buildParrot(color, scale) {
  const g = new THREE.Group();
  const body = ball(0.32, mat(color), 0, 0, 0); body.scale.set(1, 1.15, 1.3); g.add(body);
  const head = new THREE.Group(); head.position.set(0, 0.36, -0.24); g.add(head);
  head.add(ball(0.2, mat(color), 0, 0, 0), cone(0.08, 0.24, mat('#e8c24a'), 0, -0.02, -0.24, 4).rotateX(-Math.PI / 2));
  for (const s of [-1, 1]) g.add(box(0.12, 0.26, 0.5, mat(color === '#f4d03a' ? '#3a8ae0' : '#f4d03a'), s * 0.34, 0.08, 0.05));
  g.add(cone(0.16, 0.8, mat('#e0402a'), 0, -0.1, 0.62, 4).rotateX(1.9));
  g.scale.setScalar(scale);
  return { g, head };
}

function buildRetriever(scale) {
  const coat = '#d4a017';
  const g = new THREE.Group();
  g.add(box(1.1, 0.7, 1.9, mat(coat), 0, 1.0, 0));
  const head = new THREE.Group(); head.position.set(0, 1.35, -1.0); g.add(head);
  head.add(box(0.72, 0.62, 0.8, mat(coat), 0, 0, 0), box(0.42, 0.28, 0.3, mat('#c8901a'), 0, -0.14, -0.52));
  for (const s of [-1, 1]) head.add(box(0.16, 0.5, 0.3, mat('#b47e12'), s * 0.34, -0.1, 0.02), ball(0.06, mat('#1a1410'), s * 0.2, 0.12, -0.42));
  fourLegs(g, '#c8901a', 0.45, 0.38, 0.62, 0.9, 0.24);
  const tail = box(0.16, 0.16, 0.9, mat(coat), 0, 1.25, 1.1); tail.rotation.x = -0.5; g.add(tail);
  g.scale.setScalar(scale);
  return { g, head, tail };
}

/**
 * Ambient wildlife for one island or one beach.
 * @param {object} o { regionId, volcanic, rnd, groundAt(x,z), sample() -> [x,z], scale, k9, anchor{x,z}, fort }
 */
export function islandCritters(o) {
  const group = new THREE.Group();
  group.name = 'island-critters';
  const list = [];
  const scale = o.scale || 1;
  const groundAt = o.groundAt || (() => 0);
  const sample = o.sample || (() => [0, 0]);
  const pick = (n) => o.rnd() < n;

  const spawn = (maker, kind, opts = {}) => {
    const [x, z] = opts.at || sample();
    const y = opts.y != null ? opts.y : groundAt(x, z);
    if (!opts.at && (y < 0.4 || y > (o.maxH || 200))) return false;
    const b = maker();
    b.g.name = kind;
    b.g.position.set(x, y, z);
    group.add(b.g);
    list.push({ ...b, x, z, y, kind, ph: o.rnd() * 6.28, sp: 0.4 + o.rnd() * 0.5, r: 2 + o.rnd() * 4 });
    return true;
  };

  if (o.k9 && o.anchor) {
    // the golden retriever trots a loop between its statue and the campfire
    const dog = buildRetriever(scale * 1.15);
    const dy = groundAt(o.anchor.x + 3, o.anchor.z + 2);
    dog.g.name = 'dog';
    dog.g.position.set(o.anchor.x + 3, dy, o.anchor.z + 2);
    group.add(dog.g);
    list.push({ ...dog, kind: 'dog', y: dy, cx: o.anchor.x, cz: o.anchor.z, r: 5, ph: 0, sp: 0.22 });
  }
  if (!o.fort) {
    spawn(() => buildPig(PIG_COATS[0], scale), 'pig');
    spawn(() => buildPig(PIG_COATS[2], scale), 'pig');
    spawn(() => buildChicken(CHICK_COATS[0], scale), 'chicken');
    if (pick(0.6)) spawn(() => buildChicken(CHICK_COATS[2], scale), 'chicken');
    const crabZ = -18 - o.rnd() * 30;
    spawn(() => buildCrab(o.volcanic ? '#b05a3a' : '#e0703a', scale * 0.8), 'crab', { at: [(o.shoreX ? o.shoreX(crabZ) : 0) + 2.2, crabZ], y: null });
    spawn(() => buildSnake('#6a8a4a', scale * 0.9), 'snake');
    spawn(() => buildParrot(BIRD_COATS[0], scale), 'parrotPerch');
    if (pick(0.7)) spawn(() => buildParrot(BIRD_COATS[1], scale * 0.9), 'parrotFly', { at: [0, 0], y: groundAt(0, 0) + 24 + o.rnd() * 10 });
  }

  let last = 0;
  const update = (t, player = null) => {
    for (const c of list) {
      if (c.kind === 'dog') {
        const a = c.ph + t * c.sp;
        c.g.position.set(c.cx + Math.cos(a) * c.r, c.y + Math.abs(Math.sin(t * 5)) * 0.06 * scale, c.cz + Math.sin(a) * c.r);
        c.g.rotation.y = -a;
        if (c.tail) c.tail.rotation.y = Math.sin(t * 9) * 0.5;
        if (c.head) c.head.rotation.x = Math.sin(t * 3) * 0.08;
      } else if (c.kind === 'pig') {
        c.g.position.x = c.x + Math.sin(t * c.sp * 0.7 + c.ph) * c.r;
        c.g.position.z = c.z + Math.cos(t * c.sp * 0.5 + c.ph) * c.r * 0.6;
        c.g.rotation.y = Math.atan2(Math.cos(t * c.sp * 0.7 + c.ph), -Math.sin(t * c.sp * 0.5 + c.ph));
        c.g.position.y = c.y + Math.abs(Math.sin(t * 6 + c.ph)) * 0.05 * scale;
        if (c.head) c.head.rotation.x = 0.25 + Math.sin(t * 3.2 + c.ph) * 0.16;
      } else if (c.kind === 'chicken') {
        c.g.rotation.y = c.ph + Math.sin(t * 0.4 + c.ph) * 0.8;
        c.g.position.y = c.y + (Math.abs(Math.sin(t * 7 + c.ph)) > 0.6 ? 0.05 : 0) * scale;
        if (c.head) c.head.rotation.x = Math.max(0, Math.sin(t * 2.6 + c.ph)) * 0.9;
      } else if (c.kind === 'crab') {
        c.g.position.x = c.x + Math.sin(t * 1.1 + c.ph) * c.r * 0.8;
        c.g.rotation.y = c.ph + Math.PI / 2;
        c.g.position.y = c.y + Math.abs(Math.sin(t * 8 + c.ph)) * 0.04 * scale;
      } else if (c.kind === 'snake') {
        const near = player ? Math.hypot(player.x - c.x, player.z - c.z) < 11 : false;
        const rear = near ? clamp(1 - (Math.hypot(player.x - c.x, player.z - c.z) - 5) / 6, 0, 1) : 0;
        if (c.head) c.head.rotation.x = -rear * 1.0;
        c.g.position.y = c.y + rear * 0.25 * scale;
        c.g.rotation.y = c.ph + (near ? Math.sin(t * 22) * 0.05 : Math.sin(t * 0.5) * 0.02);
      } else if (c.kind === 'parrotPerch') {
        c.g.rotation.y = Math.sin(t * 0.3 + c.ph) * 0.4;
        if (c.head) c.head.rotation.y = Math.sin(t * 0.9 + c.ph) * 0.6;
      } else if (c.kind === 'parrotFly') {
        const a = c.ph + t * 0.22;
        c.g.position.set(Math.cos(a) * 30, c.y + Math.sin(t * 0.7 + c.ph) * 2.5, Math.sin(a) * 30 - 20);
        c.g.rotation.y = -a;
      }
    }
    last = t;
  };
  return { group, update, get t() { return last; } };
}

// ───────────────────────────── totems & paintings ─────────────────────────────

/** Carved boar / shark / kraken totem with a flickering torch. */
export function totemPole(rnd) {
  const g = new THREE.Group();
  const face = ['boar', 'shark', 'kraken'][Math.floor(rnd() * 3)];
  const wood = mat('#6a4426'), dark = mat('#3e2816'), ochre = mat('#c98a3a'), chalk = mat('#e8e0cc');
  g.add(cyl(1.1, 1.4, 1.4, dark, 0, 0.7, 0, 7));
  let y = 1.6;
  for (let i = 0; i < 3; i++) {
    const h = 2.6 - i * 0.25;
    g.add(box(2.2 - i * 0.18, h, 1.6, wood, 0, y + h / 2, 0));
    for (const s of [-1, 1]) g.add(ball(0.16, glow('#ffb347', 0.9), s * 0.42, y + h * 0.62, -0.82));
    if (face === 'boar') { for (const s of [-1, 1]) g.add(cone(0.26, 0.8, chalk, s * 0.5, y + h * 0.3, -0.9, 4).rotateX(-0.9)); y += h + 0.15; }
    else if (face === 'shark') { g.add(cone(0.5, 1.3, chalk, 0, y + h * 0.34, -0.95, 4).rotateX(-Math.PI / 2)); y += h + 0.15; }
    else { for (let k = 0; k < 4; k++) g.add(box(0.18, 0.7, 0.2, ochre, (k - 1.5) * 0.4, y + h * 0.3, -0.9)); y += h + 0.15; }
  }
  // carved ochre bands
  for (let i = 0; i < 3; i++) g.add(box(2.1 - i * 0.18, 0.16, 1.66, ochre, 0, 2.1 + i * 2.6, 0));
  // torch
  g.add(cyl(0.16, 0.2, 1.6, dark, 0, y + 0.8, 0, 4));
  const flame = cone(0.4, 1.2, glow('#ff8a2a', 0.95), 0, y + 1.9, 0, 5);
  g.add(flame, cone(0.2, 0.7, glow('#fff0b0', 0.9), 0, y + 1.75, 0, 4));
  g.userData.flame = flame;
  return g;
}

/** Painted cliff face: ochre and chalk motifs (sea monster, constellation, ship hunt). */
export function cliffPainting(rnd) {
  const g = new THREE.Group();
  const motif = Math.floor(rnd() * 3);
  g.add(box(11, 8, 1.4, mat('#8a8274'), 0, 4, 0));
  const ochre = mat('#c98a3a'), chalk = mat('#e8e0cc'), ink = mat('#3a2a1c');
  if (motif === 0) {
    // ship hunt: hull, mast, sail, harpoon
    g.add(box(4.4, 0.6, 0.1, ink, -1, 3.2, -0.75), box(1.6, 1.6, 0.1, chalk, -1.6, 4.4, -0.75), box(0.16, 3.2, 0.12, ochre, -1, 4.4, -0.75));
    g.add(box(3.6, 0.12, 0.1, ochre, 2.2, 5.2, -0.75).rotateZ(0.35));
  } else if (motif === 1) {
    // sea monster: coiled body + eye
    for (let i = 0; i < 4; i++) g.add(mesh(new THREE.TorusGeometry(1.5 - i * 0.16, 0.22, 4, 8, Math.PI), ochre, -1.4 + i * 1.2, 3.6 + (i % 2) * 0.6, -0.75));
    g.add(ball(0.3, chalk, 2.6, 4.6, -0.75), ball(0.12, ink, 2.6, 4.6, -0.9));
  } else {
    // constellation: dots and lines
    const pts = [[-3, 5], [-1.2, 6], [1, 5.2], [2.4, 6.4], [3.4, 4.6], [0.4, 3.6]];
    for (const [x, y] of pts) g.add(ball(0.18, chalk, x, y, -0.75));
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
      const len = Math.hypot(x1 - x0, y1 - y0);
      const l = box(len, 0.08, 0.06, ochre, (x0 + x1) / 2, (y0 + y1) / 2, -0.75);
      l.rotation.z = Math.atan2(y1 - y0, x1 - x0); g.add(l);
    }
  }
  return g;
}

// ───────────────────────────── washed-up shoreline loot ─────────────────────────────

/** Deterministic ~18% chance that this island visit has treasure on the sand. */
export function hasShoreLoot(loc, seed = 1) {
  return mulberry32(hashString(loc.id) ^ (seed | 0))() < 0.18;
}

/** A half-buried chest, skull, bottle or crate with a pulsing sun glint. */
export function shoreLoot(rnd) {
  const g = new THREE.Group();
  const kind = Math.floor(rnd() * 4);
  if (kind === 0) {
    g.add(box(2.4, 1.3, 1.6, mat('#8a5a30'), 0, 0.65, 0));
    g.add(box(2.5, 0.3, 1.7, mat('#b08d3c'), 0, 1.24, 0), box(0.2, 0.5, 0.14, mat('#c9a227'), 0, 0.9, -0.84));
    g.add(box(2.4, 0.45, 0.1, mat('#6a4426'), 0, 1.55, -0.8).rotateX(-0.5));
  } else if (kind === 1) {
    g.add(ball(0.85, mat('#e9e0c4'), 0, 0.6, 0, 1), box(0.7, 0.5, 0.5, mat('#e9e0c4'), 0, 0.2, -0.5));
    for (const s of [-1, 1]) g.add(ball(0.16, mat('#1a1410'), s * 0.3, 0.68, -0.7));
  } else if (kind === 2) {
    g.add(cyl(0.28, 0.34, 1.0, mat('#6a8a8a'), 0, 0.4, 0, 6).rotateZ(0.5));
    g.add(cyl(0.09, 0.09, 0.6, mat('#c9a227'), 0.25, 0.85, 0, 4).rotateZ(0.9));
    g.add(box(0.5, 0.5, 0.5, mat('#c8b890'), -0.6, 0.3, 0.2).rotateY(0.6));
  } else {
    g.add(box(1.8, 1.5, 1.8, mat('#7a6a4a'), 0, 0.75, 0));
    g.add(box(1.9, 0.16, 1.9, mat('#5a4a30'), 0, 1.55, 0), box(0.16, 1.4, 1.9, mat('#5a4a30'), -0.9, 0.75, 0));
  }
  const glint = ball(0.2, glow('#fff0b0', 0.95), 0, 1.75, 0);
  const ring = mesh(new THREE.TorusGeometry(1.5, 0.06, 3, 10), glow('#ffd86a', 0.55), 0, 0.1, 0);
  ring.rotation.x = -Math.PI / 2;
  g.add(glint, ring);
  g.userData.glint = glint;
  g.userData.ring = ring;
  return g;
}

/** Animate the loot glint on its own. */
export function updateLoot(node, t) {
  const g = node.userData.glint, r = node.userData.ring;
  if (g) { const k = 0.9 + Math.sin(t * 2.2) * 0.45; g.scale.setScalar(k); }
  if (r) { r.rotation.z += 0.01; r.scale.setScalar(1 + Math.sin(t * 1.6) * 0.14); }
}
