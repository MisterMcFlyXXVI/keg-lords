// Living islands, shared by the 3D Deck (islandMesh.js) and the first-person landfall scenes
// (shoreScene.js):
//   • region flora merged into ONE swaying draw call per island (+ one unlit call for glowing
//     mushrooms, magma fissures and ember tips). A tiny vertex-shader hook sways fronds, vines and
//     sea-oats from a shared clock, so a whole grove costs the same as a single rock.
//       tropic (Jadewater region id)  coconut palms, banana plants, ferns, hibiscus/plumeria,
//                                     shell-strewn sand, turquoise tidepools with starfish
//       jungle (Mossback region id)   canopy trees with hanging vines, monstera, stepped mossy
//                                     ruins, bioluminescent mushrooms in the shade
//       wilds  (Ochre region id)      bleached driftwood trees, thorn brambles, basalt crags,
//                                     sea-oats, murky reed pools
//       ash    (Cinder region id)     obsidian spires, magma fissures, smoking fumaroles, ash
//                                     drifts, ember-lit scrub
//   • cliff waterfalls with a scrolling cascade, foam ring and mist at sea level
//   • wildlife: pigs (pink / spotted / black boar), chickens (white / red-speckled / rare gold),
//     snakes coiled on rocks that rear and rattle when approached, crabs scuttling along the wet
//     sand, macaws and gulls wheeling overhead, and a golden retriever by a hammock at K-9
//   • carved totems (boar, shark, kraken, sun-bird) and stone idols with flickering torches,
//     ochre/chalk cliff paintings, weathered pirate camps and beached rib-cage wrecks
//   • the glinting shoreline wash-up (chest, skull, bottle, crate or keg) with a pulsing sun-glint
// Everything is seeded from the island id, so every captain sees the same island.

import * as THREE from 'three';
import { mulberry32, hashString, clamp } from '../core/mathUtil.js';
import { allCoastlines, heightAt as blueprintHeightAt } from '../core/islandShape.js';
import { mat, glow, box, cyl, cone, ball, mesh, canvasTexture } from './lowpoly.js';
import { buildPet } from './petMesh.js';

const TAU = Math.PI * 2;

/** Shared clock for the swaying flora shader. Call tickLife(t) once per frame. */
export const LIFE_TIME = { value: 0 };
export const tickLife = (t) => { LIFE_TIME.value = t; };

const BIOMES = { jadewater_shallows: 'tropic', mossback_isles: 'jungle', ochre_wilds: 'wilds', cinder_reach: 'ash', rimeglass_reach: 'frost' };
export const biomeOf = (loc) => (loc.volcanic ? 'ash' : BIOMES[loc.region] || 'tropic');

// ───────────────────────────── merged, swaying batches ─────────────────────────────

export const GEO = {
  taper5: new THREE.CylinderGeometry(0.65, 1, 1, 5),
  cyl5: new THREE.CylinderGeometry(1, 1, 1, 5),
  cyl6: new THREE.CylinderGeometry(1, 1, 1, 6),
  disc7: new THREE.CylinderGeometry(1, 1, 1, 7),
  cone3: new THREE.ConeGeometry(1, 1, 3),
  cone4: new THREE.ConeGeometry(1, 1, 4),
  cone5: new THREE.ConeGeometry(1, 1, 5),
  ico: new THREE.IcosahedronGeometry(1, 0),
  box: new THREE.BoxGeometry(1, 1, 1),
  arc: new THREE.TorusGeometry(1, 0.06, 3, 8, Math.PI),
};

const _o = new THREE.Object3D();
/** Matrix for a part: translate, yaw/pitch/roll (YXZ), scale; optionally under a parent matrix. */
export function xf(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx, parent = null) {
  _o.position.set(x, y, z); _o.rotation.set(rx, ry, rz, 'YXZ'); _o.scale.set(sx, sy, sz); _o.updateMatrix();
  return parent ? parent.clone().multiply(_o.matrix) : _o.matrix.clone();
}

class Batch {
  constructor() { this.p = []; this.c = []; this.w = []; }
  /** Bake a part. sway: tip displacement; base/height: where along the plant the sway ramps in. */
  add(geo, color, m, sway = 0, base = 0, height = 1, jitter = 0.08) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(m);
    const a = g.attributes.position.array, col = new THREE.Color(color), cc = new THREE.Color();
    for (let i = 0; i < a.length; i += 9) {
      const k = 1 + (((Math.imul(this.p.length + i + 7, 2654435761) >>> 0) % 1000) / 1000 - 0.5) * 2 * jitter;
      cc.copy(col).multiplyScalar(k);
      for (let v = 0; v < 3; v++) {
        const y = a[i + v * 3 + 1];
        this.p.push(a[i + v * 3], y, a[i + v * 3 + 2]);
        this.c.push(cc.r, cc.g, cc.b);
        this.w.push(sway ? sway * clamp((y - base) / height, 0, 1) ** 2 : 0);
      }
    }
    g.dispose();
  }
  build(material) {
    if (!this.p.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('sway', new THREE.Float32BufferAttribute(this.w, 1));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return new THREE.Mesh(g, material);
  }
}

function lifeMaterial(basic) {
  const m = basic ? new THREE.MeshBasicMaterial({ vertexColors: true }) : new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uLifeTime = LIFE_TIME;
    if (basic) { // emissive parts (lava, embers, crystals, eyes) breathe slowly and shimmer, out of phase across the island
      sh.fragmentShader = `uniform float uLifeTime;\nvarying vec3 vLifeW;\n${sh.fragmentShader.replace('#include <opaque_fragment>', `#include <opaque_fragment>
        gl_FragColor.rgb *= 0.8 + 0.28 * sin(uLifeTime * 2.2 + vLifeW.x * 0.07 + vLifeW.z * 0.05) + 0.08 * sin(uLifeTime * 7.0 + vLifeW.x * 0.3 - vLifeW.z * 0.2);`)}`;
    }
    sh.vertexShader = `attribute float sway;\nuniform float uLifeTime;\n${basic ? 'varying vec3 vLifeW;\n' : ''}${sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      ${basic ? 'vLifeW = (modelMatrix * vec4(position, 1.0)).xyz;' : ''}
      if (sway > 0.0) {
        vec4 wp0 = modelMatrix * vec4(position, 1.0);
        float ph = wp0.x * 0.045 + wp0.z * 0.06;
        transformed.x += sin(uLifeTime * 1.4 + ph) * sway;
        transformed.z += cos(uLifeTime * 1.1 + ph * 1.3) * sway * 0.7;
      }`)}`;
  };
  m.customProgramCacheKey = () => (basic ? 'life-glow' : 'life-sway');
  return m;
}
export const LIFE_MAT = lifeMaterial(false);
export const LIFE_GLOW = lifeMaterial(true);

/** Merge static parts into one vertex-coloured mesh (creatures, small props). */
export function merged(parts) {
  const b = new Batch();
  for (const [geo, color, m] of parts) b.add(geo, color, m, 0, 0, 1, 0.05);
  return b.build(LIFE_MAT);
}

// ───────────────────────────── plants (island scale: s = 1 -> a 15–24u palm) ─────────────────────────────

const pick = (r, arr) => arr[Math.floor(r() * arr.length) % arr.length];

const PLANTS = {
  palm(L, x, y, z, s, r, fronds = ['#3e8a3e', '#5aa04a']) {
    const h = (15 + r() * 9) * s, lean = 0.12 + r() * 0.3, root = xf(x, y, z, 0, r() * TAU, 0);
    const sw = 0.9 * s, N = 6;
    for (let i = 0; i < N; i++) {
      const t0 = i / N, t1 = (i + 1) / N, x0 = lean * h * t0 * t0, x1 = lean * h * t1 * t1, y0 = h * t0, y1 = h * t1;
      const len = Math.hypot(x1 - x0, y1 - y0) * 1.04, ang = Math.atan2(x1 - x0, y1 - y0), rad = (0.95 - 0.35 * t0) * s;
      L.B.add(GEO.taper5, i % 2 ? '#7a5a3a' : '#8d6b45', xf((x0 + x1) / 2, (y0 + y1) / 2, 0, 0, 0, -ang, rad, len, rad, root), sw, y, h);
    }
    const tx = lean * h, top = xf(tx, h, 0, 0, 0, 0, 1, 1, 1, root);
    for (let i = 0; i < 8; i++) {
      const a = xf(0, 0, 0, 0, (i / 8) * TAU + r() * 0.3, 0, 1, 1, 1, top);
      const b = xf(0, 0, 0, Math.PI / 2 - 0.2 - r() * 0.2, 0, 0, 1, 1, 1, a);
      const l1 = (4.2 + r()) * s, l2 = (3.6 + r()) * s, w = 1.15 * s, col = fronds[i % 2];
      L.B.add(GEO.cone3, col, xf(0, l1 / 2, 0, Math.PI, 0, 0, w, l1, w * 0.22, b), sw, y, h);
      const c = xf(0, l1, 0, 0.8, 0, 0, 1, 1, 1, b);
      L.B.add(GEO.cone3, col, xf(0, l2 / 2, 0, 0, 0, 0, w * 0.85, l2, w * 0.18, c), sw, y, h);
    }
    for (let i = 0; i < 3; i++) L.B.add(GEO.ico, i ? '#5a3a1a' : '#7a8a2a', xf(Math.cos(i * 2.1) * 0.7 * s, -0.7 * s, Math.sin(i * 2.1) * 0.7 * s, 0, 0, 0, 0.55 * s, 0.6 * s, 0.55 * s, top), sw, y, h);
  },
  banana(L, x, y, z, s, r) {
    const h = (4.5 + r() * 2) * s, sw = 0.5 * s;
    L.B.add(GEO.taper5, '#6a8a3a', xf(x, y + h / 2, z, 0, 0, 0, 0.45 * s, h, 0.45 * s), sw, y, h);
    for (let i = 0; i < 6; i++) {
      const a = xf(x, y + h, z, 0, (i / 6) * TAU + r(), 0);
      const b = xf(0, 0, 0, 0.6 + r() * 0.5, 0, 0, 1, 1, 1, a);
      const len = (4.5 + r() * 1.5) * s;
      L.B.add(GEO.box, i % 2 ? '#4caf3e' : '#6cc24a', xf(0, len / 2, 0, 0, 0, 0, 1.7 * s, len, 0.08 * s, b), sw, y, h + len);
    }
    L.B.add(GEO.ico, '#d8c040', xf(x + 0.6 * s, y + h - 1.2 * s, z, 0, 0, 0, 0.6 * s, 1.1 * s, 0.6 * s), sw, y, h);
  },
  fern(L, x, y, z, s, r) {
    for (let i = 0; i < 7; i++) {
      const a = xf(x, y + 0.2 * s, z, 0, (i / 7) * TAU + r() * 0.4, 0), b = xf(0, 0, 0, 1.0 + r() * 0.3, 0, 0, 1, 1, 1, a);
      const len = (2.6 + r()) * s;
      L.B.add(GEO.cone3, i % 2 ? '#2f6e2f' : '#3e8a3e', xf(0, len / 2, 0, Math.PI, 0, 0, 0.6 * s, len, 0.12 * s, b), 0.3 * s, y, len);
    }
  },
  hibiscus(L, x, y, z, s, r) {
    const bloom = pick(r, ['#e8344a', '#ff6fa8', '#ffd34a', '#fff4f8', '#ff8a3a']);
    L.B.add(GEO.ico, '#3a7a34', xf(x, y + 1.2 * s, z, 0, r(), 0, 2.1 * s, 1.5 * s, 2.1 * s), 0.15 * s, y, 3 * s);
    L.B.add(GEO.ico, '#4a8a3a', xf(x + 1.1 * s, y + 0.8 * s, z + 0.4 * s, 0, 0, 0, 1.3 * s, 1 * s, 1.3 * s));
    for (let i = 0; i < 7; i++) {
      const a = r() * TAU, e = 0.3 + r() * 0.9;
      L.B.add(GEO.cone5, bloom, xf(x + Math.cos(a) * Math.cos(e) * 2 * s, y + 1.2 * s + Math.sin(e) * 1.4 * s, z + Math.sin(a) * Math.cos(e) * 2 * s, Math.PI, 0, 0, 0.45 * s, 0.35 * s, 0.45 * s), 0.15 * s, y, 3 * s, 0.02);
    }
  },
  shells(L, x, y, z, s, r) {
    for (let i = 0; i < 5; i++) L.B.add(GEO.cone5, pick(r, ['#f4ead8', '#f6b8a8', '#e8c890', '#ffffff', '#f2a07a']), xf(x + (r() - 0.5) * 6 * s, y + 0.15 * s, z + (r() - 0.5) * 6 * s, Math.PI / 2, r() * TAU, 0, 0.35 * s, 0.6 * s, 0.35 * s));
  },
  tidepool(L, x, y, z, s, r) {
    for (let i = 0; i < 7; i++) { const a = (i / 7) * TAU; L.B.add(GEO.ico, '#8a8478', xf(x + Math.cos(a) * 3.6 * s, y + 0.3 * s, z + Math.sin(a) * 3.6 * s, 0, r(), 0, (0.9 + r() * 0.5) * s, 0.7 * s, (0.9 + r() * 0.5) * s)); }
    L.B.add(GEO.disc7, '#49e0d6', xf(x, y + 0.15 * s, z, 0, r(), 0, 3.4 * s, 0.2 * s, 3.4 * s), 0, 0, 1, 0.02);
    for (let i = 0; i < 2; i++) L.B.add(GEO.cone5, '#ff7a3a', xf(x + (r() - 0.5) * 3 * s, y + 0.3 * s, z + (r() - 0.5) * 3 * s, 0, r(), 0, 0.6 * s, 0.1 * s, 0.6 * s));
  },
  bamboo(L, x, y, z, s, r) { // a clump of tall jointed canes
    const n = 5 + Math.floor(r() * 4);
    for (let i = 0; i < n; i++) {
      const h = (9 + r() * 7) * s, a = r() * TAU, d = r() * 1.6 * s, bx = x + Math.cos(a) * d, bz = z + Math.sin(a) * d, lean = (r() - 0.5) * 0.18;
      L.B.add(GEO.cyl5, i % 2 ? '#8fb83a' : '#a8c84a', xf(bx, y + h / 2, bz, lean, 0, lean, 0.22 * s, h, 0.22 * s), 0.8 * s, y, h);
      for (let k = 1; k < 4; k++) L.B.add(GEO.cyl5, '#5f7f24', xf(bx, y + (h * k) / 4, bz, lean, 0, lean, 0.3 * s, 0.18 * s, 0.3 * s), 0.8 * s, y, h);
      L.B.add(GEO.cone3, '#4f9a3a', xf(bx, y + h, bz, Math.PI, 0, 0, 1.3 * s, 2.2 * s, 0.2 * s), 0.8 * s, y, h);
    }
  },
  flowers(L, x, y, z, s, r) { // a meadow patch in one bright colour family
    const fam = pick(r, [['#ff5a7a', '#ff9ab0'], ['#ffd34a', '#fff08a'], ['#8a6aff', '#c0a8ff'], ['#ff8a3a', '#ffc27a'], ['#ffffff', '#ffeef4']]);
    for (let i = 0; i < 11; i++) {
      const a = r() * TAU, d = Math.sqrt(r()) * 4.2 * s, fx = x + Math.cos(a) * d, fz = z + Math.sin(a) * d;
      L.B.add(GEO.box, '#3f8a3a', xf(fx, y + 0.6 * s, fz, 0, 0, 0, 0.12 * s, 1.2 * s, 0.12 * s), 0.5 * s, y, 1.6 * s);
      L.B.add(GEO.cone5, fam[i % 2], xf(fx, y + 1.35 * s, fz, Math.PI, 0, 0, 0.55 * s, 0.4 * s, 0.55 * s), 0.5 * s, y, 1.6 * s, 0.02);
    }
  },
  agave(L, x, y, z, s, r) { // spiky blue-green rosette with a flower stalk
    for (let i = 0; i < 9; i++) {
      const a = xf(x, y + 0.3 * s, z, 0, (i / 9) * TAU, 0), b = xf(0, 0, 0, 0.55 + (i % 3) * 0.3, 0, 0, 1, 1, 1, a);
      L.B.add(GEO.cone3, i % 2 ? '#5f8f7a' : '#7aa88f', xf(0, 1.4 * s, 0, 0, 0, 0, 0.5 * s, 2.8 * s, 0.14 * s, b), 0.2 * s, y, 3 * s);
    }
    if (r() < 0.5) L.B.add(GEO.cyl5, '#b89a5a', xf(x, y + 3 * s, z, 0, 0, 0, 0.18 * s, 6 * s, 0.18 * s), 0.3 * s, y, 6 * s);
  },
  reeds(L, x, y, z, s, r) { // tall pale grass tufts
    for (let i = 0; i < 9; i++) {
      const a = r() * TAU, d = r() * 2.4 * s, h = (3 + r() * 2.5) * s;
      L.B.add(GEO.cone3, i % 2 ? '#b8b25a' : '#cfc66a', xf(x + Math.cos(a) * d, y + h / 2, z + Math.sin(a) * d, (r() - 0.5) * 0.3, 0, (r() - 0.5) * 0.3, 0.3 * s, h, 0.12 * s), 0.9 * s, y, h);
    }
  },
  frostpine(L, x, y, z, s, r) { // snow-dusted spruce
    const h = (9 + r() * 6) * s;
    L.B.add(GEO.cyl5, '#4a3a2a', xf(x, y + h * 0.2, z, 0, 0, 0, 0.5 * s, h * 0.4, 0.5 * s), 0.2 * s, y, h);
    for (let i = 0; i < 4; i++) {
      const w = (4.2 - i * 0.9) * s, hy = y + h * (0.25 + i * 0.2);
      L.B.add(GEO.cone5, '#2f5a4a', xf(x, hy + 1.3 * s, z, 0, r(), 0, w, 3.2 * s, w), 0.3 * s, y, h);
      L.B.add(GEO.cone5, '#eef6fb', xf(x, hy + 1.9 * s, z, 0, r(), 0, w * 0.72, 1.8 * s, w * 0.72), 0.3 * s, y, h);
    }
  },
  icecrystal(L, x, y, z, s, r) { // a cluster of translucent-looking blue spikes
    const n = 3 + Math.floor(r() * 3);
    for (let i = 0; i < n; i++) {
      const a = r() * TAU, d = r() * 1.6 * s, h = (3 + r() * 5) * s;
      L.G.add(GEO.cone5, i % 2 ? '#bfeaff' : '#8fd6f5', xf(x + Math.cos(a) * d, y + h / 2, z + Math.sin(a) * d, (r() - 0.5) * 0.5, r(), (r() - 0.5) * 0.5, 0.75 * s, h, 0.75 * s));
    }
  },
  snowdrift(L, x, y, z, s, r) {
    for (let i = 0; i < 3; i++) L.B.add(GEO.ico, '#f2f8fc', xf(x + (r() - 0.5) * 4 * s, y + 0.3 * s, z + (r() - 0.5) * 4 * s, 0, r(), 0, (2.2 + r() * 2) * s, (0.9 + r() * 0.6) * s, (2 + r() * 1.5) * s));
  },
  frostberry(L, x, y, z, s, r) { // low bush with blue berries
    L.B.add(GEO.ico, '#3a6a5a', xf(x, y + 0.8 * s, z, 0, r(), 0, 1.8 * s, 1.1 * s, 1.8 * s), 0.1 * s, y, 2 * s);
    for (let i = 0; i < 5; i++) L.B.add(GEO.ico, '#4a6ad8', xf(x + (r() - 0.5) * 2.4 * s, y + 1.3 * s + r() * 0.4 * s, z + (r() - 0.5) * 2.4 * s, 0, 0, 0, 0.28 * s));
  },
  basalt(L, x, y, z, s, r) { // a cluster of black hexagonal columns of different heights, some with glowing seams
    const n = 5 + Math.floor(r() * 5);
    for (let i = 0; i < n; i++) {
      const a = r() * TAU, d = Math.sqrt(r()) * 3.6 * s, h = (3 + r() * 9) * s, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
      L.B.add(GEO.cyl6, i % 3 ? '#1c1a20' : '#2a262c', xf(px, y + h / 2 - 1 * s, pz, (r() - 0.5) * 0.12, r(), (r() - 0.5) * 0.12, (0.9 + r() * 0.6) * s, h, (0.9 + r() * 0.6) * s));
      if (r() < 0.3) L.G.add(GEO.box, '#ff6a18', xf(px, y + h * 0.5, pz, 0, 0, 0, 0.14 * s, h * 0.7, 1.9 * s), 0, 0, 1, 0.1);
    }
  },
  charred(L, x, y, z, s, r) { // a burnt, leafless snag
    const h = (8 + r() * 6) * s, lean = (r() - 0.5) * 0.3, root = xf(x, y, z, 0, r() * TAU, lean);
    L.B.add(GEO.taper5, '#151215', xf(0, h / 2, 0, 0, 0, 0, 0.9 * s, h, 0.9 * s, root), 0.15 * s, y, h);
    for (let i = 0; i < 4; i++) {
      const bl = (3 + r() * 3) * s, bm = xf(0, h * (0.45 + i * 0.13), 0, 0, (i / 4) * TAU + r(), 0.9 + r() * 0.4, 1, 1, 1, root);
      L.B.add(GEO.taper5, '#1d191c', xf(0, bl / 2, 0, 0, 0, 0, 0.35 * s, bl, 0.35 * s, bm), 0.2 * s, y, h);
      if (r() < 0.4) L.G.add(GEO.ico, '#ff7a1a', xf(0, bl, 0, 0, 0, 0, 0.3 * s, 0.3 * s, 0.3 * s, bm));
    }
  },
  lavapool(L, x, y, z, s, r) { // a glowing pool ringed in cooled black rock; sparks lift off it
    const rad = (3.5 + r() * 3) * s;
    for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU; L.B.add(GEO.ico, '#1a171b', xf(x + Math.cos(a) * rad, y + 0.4 * s, z + Math.sin(a) * rad, 0, r(), 0, (1.2 + r()) * s, (0.8 + r() * 0.8) * s, (1.2 + r()) * s)); }
    L.G.add(GEO.disc7, '#ff5a14', xf(x, y + 0.22 * s, z, 0, r(), 0, rad * 1.02, 0.25 * s, rad * 1.02), 0, 0, 1, 0.1);
    L.G.add(GEO.disc7, '#ffb02a', xf(x + (r() - 0.5) * rad * 0.3, y + 0.36 * s, z + (r() - 0.5) * rad * 0.3, 0, r(), 0, rad * 0.55, 0.2 * s, rad * 0.55), 0, 0, 1, 0.1);
    L.sparks.push(new THREE.Vector3(x, y + 0.6 * s, z));
  },
  lavarun(L, x, y, z, s, r) { // a short glowing stream that snakes downslope
    let m = xf(x, y + 0.12 * s, z, 0, r() * TAU, 0);
    for (let i = 0; i < 8; i++) {
      const len = (3 + r() * 2) * s, w = (1.4 - i * 0.09) * s;
      L.G.add(GEO.box, i % 2 ? '#ff5a14' : '#ff8a1e', xf(0, 0, len / 2, 0, 0, 0, w, 0.22 * s, len, m), 0, 0, 1, 0.12);
      for (const side of [-1, 1]) L.B.add(GEO.box, '#17141a', xf(side * (w / 2 + 0.5 * s), 0.1 * s, len / 2, 0, 0, side * 0.25, 0.9 * s, 0.45 * s, len, m));
      m = xf(0, 0, len, 0, (r() - 0.5) * 0.9, 0, 1, 1, 1, m);
    }
    L.sparks.push(new THREE.Vector3(x, y + 0.6 * s, z));
  },
  broadleaf(L, x, y, z, s, r) { // round-crowned shade tree: short trunk under two or three dark green blobs
    const h = (7 + r() * 4) * s, sw = 0.35 * s;
    L.B.add(GEO.taper5, '#5a4632', xf(x, y + h / 2, z, 0, r(), 0, 1.1 * s, h, 1.1 * s));
    const cols = ['#24502a', '#2f6233', '#3a7040'];
    const n = 2 + Math.floor(r() * 2);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + r(), d = (i ? 3.2 : 0.6) * s, k = (i ? 5.2 : 6.6) * s;
      L.B.add(GEO.ico, cols[i % 3], xf(x + Math.cos(a) * d, y + h + (i ? -1.2 : 1.6) * s, z + Math.sin(a) * d, 0, r(), 0, k, k * 0.82, k), sw, y, h);
    }
  },
  canopy(L, x, y, z, s, r) {
    const h = (20 + r() * 10) * s, sw = 0.5 * s;
    L.B.add(GEO.taper5, '#5a4632', xf(x, y + h / 2, z, 0, r(), 0, 1.3 * s, h, 1.3 * s));
    for (let i = 0; i < 4; i++) L.B.add(GEO.box, '#4a3a28', xf(x, y + 1.4 * s, z, 0, (i / 4) * TAU, 0.5, 0.4 * s, 3.4 * s, 2.6 * s));
    const cols = ['#2d5c33', '#3a7040', '#24502a'];
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU + r(), d = 3.5 * s;
      L.B.add(GEO.ico, cols[i], xf(x + Math.cos(a) * d, y + h + (r() - 0.3) * 3 * s, z + Math.sin(a) * d, 0, r(), 0, 7.5 * s, 4.6 * s, 7.5 * s), sw, y, h);
    }
    for (let i = 0; i < 6; i++) {
      const a = r() * TAU, d = (3 + r() * 5) * s, len = (5 + r() * 7) * s;
      L.B.add(GEO.box, i % 2 ? '#4a7a2a' : '#3a6a24', xf(x + Math.cos(a) * d, y + h - 2.5 * s - len / 2, z + Math.sin(a) * d, 0, a, 0, 0.18 * s, len, 0.18 * s), 1.1 * s, y + h - len, len);
    }
  },
  monstera(L, x, y, z, s, r) {
    for (let i = 0; i < 6; i++) {
      const a = xf(x, y, z, 0, (i / 6) * TAU + r() * 0.4, 0), b = xf(0, 0, 0, 0.5 + r() * 0.5, 0, 0, 1, 1, 1, a);
      const len = (2.6 + r() * 1.4) * s;
      L.B.add(GEO.box, '#3a5a2a', xf(0, len / 2, 0, 0, 0, 0, 0.12 * s, len, 0.12 * s, b), 0.3 * s, y, len + 2 * s);
      L.B.add(GEO.disc7, i % 2 ? '#2f7a3a' : '#3c8f45', xf(0, len + 1.2 * s, 0, -0.9, 0, 0, 2.4 * s, 0.1 * s, 1.8 * s, b), 0.3 * s, y, len + 2 * s);
    }
  },
  ruin(L, x, y, z, s, r) {
    const yaw = r() * TAU;
    for (let k = 0; k < 3; k++) {
      const w = (10 - k * 2.6) * s;
      L.B.add(GEO.box, k % 2 ? '#8a8a78' : '#7b7f6c', xf(x, y + (k + 0.5) * 3 * s - 0.5 * s, z, 0, yaw, 0, w, 3 * s, w));
      L.B.add(GEO.box, '#5d8c48', xf(x, y + (k + 1) * 3 * s - 0.4 * s, z, 0, yaw, 0, w * 0.92, 0.3 * s, w * 0.92));
    }
    L.B.add(GEO.box, '#6c705e', xf(x, y + 10.6 * s, z, 0, yaw, 0, 2.2 * s, 3 * s, 2 * s));
    for (const side of [-1, 1]) L.G.add(GEO.box, '#b9ff7a', xf(x + Math.cos(yaw) * side * 0.5 * s - Math.sin(yaw) * 1.02 * s, y + 11 * s, z - Math.sin(yaw) * side * 0.5 * s - Math.cos(yaw) * 1.02 * s, 0, yaw, 0, 0.35 * s, 0.3 * s, 0.1 * s));
  },
  mushrooms(L, x, y, z, s, r) {
    const n = 3 + Math.floor(r() * 4), cap = pick(r, ['#5affd0', '#b08aff', '#7ad0ff']);
    for (let i = 0; i < n; i++) {
      const px = x + (r() - 0.5) * 3 * s, pz = z + (r() - 0.5) * 3 * s, hh = (0.8 + r() * 1.6) * s;
      L.B.add(GEO.cyl5, '#e8e0d0', xf(px, y + hh / 2, pz, 0, 0, 0, 0.18 * s, hh, 0.18 * s));
      L.G.add(GEO.ico, cap, xf(px, y + hh, pz, 0, r(), 0, (0.6 + r() * 0.4) * s, 0.3 * s, (0.6 + r() * 0.4) * s), 0, 0, 1, 0.1);
    }
  },
  driftwood(L, x, y, z, s, r) {
    let m = xf(x, y, z, 0, r() * TAU, 0);
    const cols = ['#c9bea6', '#b3a68a', '#d6ccb4'];
    for (let i = 0; i < 4; i++) {
      const len = (4 + r() * 2.5) * s, rad = (1 - i * 0.2) * 0.8 * s;
      m = xf(0, 0, 0, (r() - 0.5) * 0.6, r() * 0.8, (r() - 0.5) * 0.6, 1, 1, 1, m);
      L.B.add(GEO.taper5, cols[i % 3], xf(0, len / 2, 0, 0, 0, 0, rad, len, rad, m));
      if (i >= 1) for (let k = 0; k < 2; k++) {
        const bl = (3 + r() * 3) * s, bm = xf(0, len * 0.7, 0, (r() - 0.5) * 2.2, r() * TAU, 0.6 + r() * 0.6, 1, 1, 1, m);
        L.B.add(GEO.taper5, cols[(i + k) % 3], xf(0, bl / 2, 0, 0, 0, 0, rad * 0.4, bl, rad * 0.4, bm));
        const tw = xf(0, bl, 0, 0.7, 0, 0, 1, 1, 1, bm);
        L.B.add(GEO.taper5, cols[k], xf(0, bl * 0.3, 0, 0, 0, 0, rad * 0.22, bl * 0.6, rad * 0.22, tw));
      }
      m = xf(0, len, 0, 0, 0, 0, 1, 1, 1, m);
    }
  },
  bramble(L, x, y, z, s, r) {
    for (let i = 0; i < 3; i++) L.B.add(GEO.ico, i % 2 ? '#4a4a2a' : '#5a5230', xf(x + (r() - 0.5) * 2.4 * s, y + 1 * s, z + (r() - 0.5) * 2.4 * s, 0, r(), 0, 1.5 * s, 1.1 * s, 1.5 * s), 0.12 * s, y, 3 * s);
    for (let i = 0; i < 12; i++) { const a = r() * TAU, e = r() * 1.2; L.B.add(GEO.cone3, '#2a2016', xf(x + Math.cos(a) * 1.9 * s, y + 1 * s + Math.sin(e) * 1.2 * s, z + Math.sin(a) * 1.9 * s, Math.PI / 2 - e, -a + Math.PI / 2, 0, 0.12 * s, 0.8 * s, 0.12 * s)); }
    for (let i = 0; i < 5; i++) L.B.add(GEO.ico, '#9a1a2a', xf(x + (r() - 0.5) * 3 * s, y + (1 + r()) * s, z + (r() - 0.5) * 3 * s, 0, 0, 0, 0.22 * s));
  },
  crag(L, x, y, z, s, r) {
    const n = 5 + Math.floor(r() * 4);
    for (let i = 0; i < n; i++) {
      const hh = (4 + r() * 10) * s, rad = (1.2 + r() * 0.7) * s;
      L.B.add(GEO.cyl6, pick(r, ['#5d646c', '#6c7680', '#4e555c']), xf(x + (r() - 0.5) * 6 * s, y + hh / 2 - 1 * s, z + (r() - 0.5) * 6 * s, (r() - 0.5) * 0.25, r(), (r() - 0.5) * 0.25, rad, hh, rad));
    }
  },
  oats(L, x, y, z, s, r) {
    for (let i = 0; i < 10; i++) {
      const px = x + (r() - 0.5) * 3 * s, pz = z + (r() - 0.5) * 3 * s, hh = (2.5 + r() * 1.8) * s, tilt = (r() - 0.5) * 0.4;
      L.B.add(GEO.cone3, i % 2 ? '#d9c58a' : '#c8b070', xf(px, y + hh / 2, pz, tilt, r() * TAU, 0, 0.12 * s, hh, 0.12 * s), 0.7 * s, y, hh);
      L.B.add(GEO.ico, '#a08850', xf(px + Math.sin(tilt) * 0 , y + hh * 0.95, pz + Math.sin(tilt) * hh * 0.45, 0, 0, 0, 0.16 * s, 0.4 * s, 0.16 * s), 0.7 * s, y, hh);
    }
  },
  murk(L, x, y, z, s, r) {
    for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; L.B.add(GEO.ico, '#5d646c', xf(x + Math.cos(a) * 3.6 * s, y + 0.3 * s, z + Math.sin(a) * 3.6 * s, 0, r(), 0, s, 0.7 * s, s)); }
    L.B.add(GEO.disc7, '#4a5a38', xf(x, y + 0.15 * s, z, 0, r(), 0, 3.4 * s, 0.2 * s, 3.4 * s), 0, 0, 1, 0.03);
    for (let i = 0; i < 6; i++) { const hh = (2 + r() * 2) * s; L.B.add(GEO.cone3, '#6a7a3a', xf(x + (r() - 0.5) * 5 * s, y + hh / 2, z + (r() - 0.5) * 5 * s, 0, r(), 0, 0.12 * s, hh, 0.12 * s), 0.4 * s, y, hh); }
  },
  obsidian(L, x, y, z, s, r) {
    const hh = (12 + r() * 9) * s, yaw = r() * TAU, tilt = (r() - 0.5) * 0.2;
    L.B.add(GEO.cone4, '#1a1418', xf(x, y + hh / 2 - 1 * s, z, tilt, yaw, 0, 2.3 * s, hh, 2.3 * s));
    for (let i = 0; i < 3; i++) { const h2 = hh * (0.3 + r() * 0.3); L.B.add(GEO.cone3, '#2a2028', xf(x + (r() - 0.5) * 4 * s, y + h2 / 2 - 0.5 * s, z + (r() - 0.5) * 4 * s, (r() - 0.5) * 0.6, r(), (r() - 0.5) * 0.6, 1.1 * s, h2, 1.1 * s)); }
    L.G.add(GEO.box, '#ff5a14', xf(x, y + hh * 0.28, z, tilt, yaw, 0.15, 0.25 * s, hh * 0.5, 2.0 * s), 0, 0, 1, 0.1);
  },
  fissure(L, x, y, z, s, r) {
    let m = xf(x, y + 0.08 * s, z, 0, r() * TAU, 0);
    for (let i = 0; i < 6; i++) {
      const len = (2.5 + r() * 2) * s;
      L.G.add(GEO.box, i % 2 ? '#ff5a14' : '#ffa21a', xf(0, 0, len / 2, 0, 0, 0, 0.6 * s, 0.25 * s, len, m), 0, 0, 1, 0.12);
      for (const side of [-1, 1]) L.B.add(GEO.box, '#2a2420', xf(side * 0.7 * s, 0.1 * s, len / 2, 0, 0, side * 0.3, 0.6 * s, 0.4 * s, len, m));
      m = xf(0, 0, len, 0, (r() - 0.5) * 1.2, 0, 1, 1, 1, m);
    }
  },
  fumarole(L, x, y, z, s, r) {
    L.B.add(GEO.cone5, '#5a524a', xf(x, y + 1 * s, z, 0, r(), 0, 2.8 * s, 2.4 * s, 2.8 * s));
    L.B.add(GEO.disc7, '#d9c040', xf(x, y + 1.9 * s, z, 0, 0, 0, 1.0 * s, 0.3 * s, 1.0 * s));
    L.vents.push(new THREE.Vector3(x, y + 2.2 * s, z));
  },
  ashdrift(L, x, y, z, s, r) {
    for (let i = 0; i < 3; i++) L.B.add(GEO.cone5, i % 2 ? '#8a847c' : '#9a948a', xf(x + (r() - 0.5) * 6 * s, y + 0.3 * s, z + (r() - 0.5) * 6 * s, 0, r(), 0, (3 + r() * 2) * s, 1.1 * s, (3 + r() * 2) * s));
  },
  embers(L, x, y, z, s, r) {
    for (let i = 0; i < 6; i++) {
      const a = xf(x, y, z, 0, (i / 6) * TAU + r(), 0), b = xf(0, 0, 0, 0.3 + r() * 0.5, 0, 0, 1, 1, 1, a), len = (1.8 + r() * 1.4) * s;
      L.B.add(GEO.box, '#2a2020', xf(0, len / 2, 0, 0, 0, 0, 0.14 * s, len, 0.14 * s, b));
      L.G.add(GEO.box, i % 2 ? '#ff8a2a' : '#ffcf5a', xf(0, len, 0, 0, 0, 0, 0.3 * s, 0.3 * s, 0.3 * s, b), 0, 0, 1, 0.15);
    }
  },
};

/** What grows where, per biome: [beach band, inland] weighted picks. */
const FLORA = {
  tropic: { beach: [['palm', 5], ['shells', 3], ['fern', 1], ['tidepool', 0.5]], inland: [['palm', 3], ['banana', 3], ['fern', 2], ['hibiscus', 3]] },
  jungle: { beach: [['palm', 2], ['fern', 3], ['monstera', 3]], inland: [['canopy', 5], ['monstera', 3], ['fern', 2], ['mushrooms', 1.4], ['ruin', 0.25]] },
  wilds: { beach: [['oats', 6], ['driftwood', 2.5], ['bramble', 1.5], ['murk', 0.4]], inland: [['driftwood', 3.5], ['bramble', 3.5], ['crag', 2], ['oats', 1.2]] },
  ash: { beach: [['ashdrift', 4], ['embers', 3], ['basalt', 3], ['fissure', 1], ['lavapool', 0.6]], inland: [['obsidian', 3.5], ['basalt', 3.5], ['embers', 3], ['charred', 2.2], ['fissure', 2.2], ['lavapool', 1.6], ['lavarun', 1.4], ['fumarole', 1.4], ['ashdrift', 1]] },
  frost: { beach: [['snowdrift', 4], ['icecrystal', 3], ['reeds', 1.2]], inland: [['frostpine', 4], ['snowdrift', 2.5], ['icecrystal', 2], ['frostberry', 1.6], ['reeds', 0.8]] },
};
// Island-flavour extras: each island rolls one or two of these into its mix so no two read the same.
const EXTRA = {
  tropic: ['bamboo', 'flowers', 'banana', 'monstera', 'reeds'],
  jungle: ['bamboo', 'flowers', 'banana', 'hibiscus', 'palm'],
  wilds: ['agave', 'flowers', 'reeds', 'palm', 'mushrooms'],
  ash: ['basalt', 'charred', 'lavapool', 'lavarun', 'obsidian'],
  frost: ['flowers', 'agave', 'crag'],
};
/** Seeded per-island mix: two staples are boosted, one or two island-specific extras join in. */
function islandMix(r, biome, zone) {
  const base = FLORA[biome][zone].map((e) => [e[0], e[1]]);
  for (let i = 0; i < 2; i++) base[Math.floor(r() * base.length)][1] *= 3.2;
  const ex = EXTRA[biome] || [];
  if (zone === 'inland') for (let i = 0; i < 2 && ex.length; i++) { const k = ex[Math.floor(r() * ex.length)]; if (!base.some((e) => e[0] === k)) base.push([k, 2.5 + r() * 2]); }
  return base;
}
function weighted(r, table) {
  let n = r() * table.reduce((a, e) => a + e[1], 0);
  for (const e of table) if ((n -= e[1]) < 0) return e[0];
  return table[0][0];
}

// ───────────────────────────── props ─────────────────────────────

const WOOD = '#7a5634', DWOOD = '#3e2816', STONE = '#8f887a', BONE = '#e9e0c4';

function torch(s, flames) {
  const g = new THREE.Group();
  g.add(cyl(0.18 * s, 0.24 * s, 4.2 * s, mat(DWOOD), 0, 2.1 * s, 0, 4), cyl(0.4 * s, 0.25 * s, 0.6 * s, mat('#2c2a28'), 0, 4.4 * s, 0, 5));
  const f = new THREE.Group(); f.position.y = 4.9 * s;
  f.add(cone(0.42 * s, 1.3 * s, glow('#ff7a1a'), 0, 0.3 * s, 0, 4), cone(0.22 * s, 0.8 * s, glow('#fff3c0'), 0, 0.2 * s, 0, 4));
  g.add(f); flames.push(f);
  return g;
}

/** A carved, painted totem pole: boar, shark, kraken and sun-bird faces, torches at its feet. */
export function totemPole(r, s, flames) {
  const g = new THREE.Group();
  const kinds = ['boar', 'shark', 'kraken', 'sunbird'].sort(() => r() - 0.5).slice(0, 3);
  const parts = [];
  const H = 3.2 * s;
  kinds.forEach((k, i) => {
    const y = H * (i + 0.5), body = { boar: '#7a5634', shark: '#5a6a7a', kraken: '#6a3a5a', sunbird: '#b08a2a' }[k];
    parts.push([GEO.box, body, xf(0, y, 0, 0, 0, 0, 2.6 * s, H * 0.96, 2.4 * s)]);
    parts.push([GEO.box, '#b3261e', xf(0, y - H * 0.42, 0, 0, 0, 0, 2.7 * s, 0.25 * s, 2.5 * s)]);
    parts.push([GEO.box, '#111', xf(-0.6 * s, y + 0.5 * s, -1.22 * s, 0, 0, 0, 0.5 * s, 0.4 * s, 0.1 * s)], [GEO.box, '#111', xf(0.6 * s, y + 0.5 * s, -1.22 * s, 0, 0, 0, 0.5 * s, 0.4 * s, 0.1 * s)]);
    if (k === 'boar') {
      parts.push([GEO.box, '#c98a6a', xf(0, y - 0.3 * s, -1.6 * s, 0, 0, 0, 1.3 * s, 0.9 * s, 0.9 * s)]);
      for (const x of [-0.5, 0.5]) parts.push([GEO.cone3, BONE, xf(x * s, y - 0.5 * s, -1.9 * s, 0, 0, x * 1.2, 0.15 * s, 0.8 * s, 0.15 * s)], [GEO.cone3, body, xf(x * 2.2 * s, y + 1.3 * s, 0, 0, 0, -x * 1.4, 0.5 * s, 1.1 * s, 0.3 * s)]);
    } else if (k === 'shark') {
      parts.push([GEO.cone3, '#4a5a6a', xf(1.7 * s, y, 0, 0, 0, -Math.PI / 2, 0.6 * s, 1.4 * s, 0.25 * s)], [GEO.cone3, '#4a5a6a', xf(-1.7 * s, y, 0, 0, 0, Math.PI / 2, 0.6 * s, 1.4 * s, 0.25 * s)]);
      for (let t = 0; t < 5; t++) parts.push([GEO.cone3, BONE, xf((t - 2) * 0.4 * s, y - 0.55 * s, -1.25 * s, 0, 0, Math.PI, 0.16 * s, 0.45 * s, 0.1 * s)]);
    } else if (k === 'kraken') {
      for (let t = 0; t < 4; t++) parts.push([GEO.box, '#8a4a6a', xf((t - 1.5) * 0.55 * s, y - 0.6 * s, -1.3 * s, 0.2, 0, (t - 1.5) * 0.15, 0.3 * s, 1.6 * s, 0.25 * s)]);
      parts.push([GEO.box, '#f2c84b', xf(-0.6 * s, y + 0.5 * s, -1.27 * s, 0, 0, 0, 0.3 * s, 0.3 * s, 0.05 * s)], [GEO.box, '#f2c84b', xf(0.6 * s, y + 0.5 * s, -1.27 * s, 0, 0, 0, 0.3 * s, 0.3 * s, 0.05 * s)]);
    } else {
      parts.push([GEO.cone4, '#f2c84b', xf(0, y, -1.6 * s, -Math.PI / 2, 0, Math.PI / 4, 0.45 * s, 1.2 * s, 0.45 * s)]);
      for (const x of [-1, 1]) parts.push([GEO.box, x < 0 ? '#b3261e' : '#2a6a9a', xf(x * 3 * s, y + 0.4 * s, 0, 0, 0, x * 0.25, 3.6 * s, 0.9 * s, 0.4 * s)]);
    }
  });
  g.add(merged(parts));
  for (const x of [-2.4, 2.4]) { const t = torch(s, flames); t.position.set(x * s, 0, -1.2 * s); g.add(t); }
  return g;
}

/** A weathered stone idol head on a plinth, glowing eyes and a pair of torches. */
export function stoneIdol(r, s, flames) {
  const g = new THREE.Group();
  const eye = pick(r, ['#ffd24a', '#7dffd8', '#ff5a2a']);
  g.add(merged([
    [GEO.box, '#6c6a60', xf(0, 0.8 * s, 0, 0, 0, 0, 7 * s, 1.6 * s, 6 * s)],
    [GEO.box, STONE, xf(0, 6 * s, 0, 0, 0, 0, 4.6 * s, 8.6 * s, 3.8 * s)],
    [GEO.box, '#7d786c', xf(0, 8.6 * s, -1.9 * s, 0, 0, 0, 4.8 * s, 1 * s, 1 * s)],
    [GEO.box, '#7d786c', xf(0, 6.2 * s, -2.2 * s, 0, 0, 0, 1.1 * s, 3.2 * s, 1.1 * s)],
    [GEO.box, '#5d5a52', xf(0, 3.6 * s, -1.95 * s, 0, 0, 0, 2.8 * s, 0.5 * s, 0.4 * s)],
    [GEO.box, '#5d8c48', xf(0, 10.4 * s, 0, 0, 0, 0, 4.4 * s, 0.4 * s, 3.6 * s)],
  ]));
  for (const x of [-1.1, 1.1]) g.add(box(0.8 * s, 0.5 * s, 0.1 * s, glow(eye), x * s, 7.6 * s, -1.96 * s));
  for (const x of [-4.2, 4.2]) { const t = torch(s, flames); t.position.set(x * s, 0, -1 * s); g.add(t); }
  return g;
}

/** Cliff and boulder paintings in ochre and white chalk (also referenced by riddle clues). */
export const PAINTINGS = ['sea_monster', 'constellation', 'pointing_hand', 'ship_hunt'];
function paintingTexture(kind) {
  return canvasTexture(128, 128, (ctx, S) => {
    const O = '#b0582a', C = '#efe6cc', K = '#5a2a1a';
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    switch (kind) {
      case 'sea_monster': {
        ctx.strokeStyle = O; ctx.lineWidth = 9;
        ctx.beginPath(); for (let i = 0; i < 3; i++) ctx.arc(30 + i * 28, 78, 13, Math.PI, 0); ctx.stroke();
        ctx.fillStyle = O; ctx.beginPath(); ctx.ellipse(106, 58, 14, 10, -0.4, 0, 7); ctx.fill();
        ctx.fillStyle = C; ctx.beginPath(); ctx.arc(110, 54, 3, 0, 7); ctx.fill();
        ctx.strokeStyle = C; ctx.lineWidth = 3; for (let k = 0; k < 2; k++) { ctx.beginPath(); for (let x = 8; x < 120; x += 6) ctx.lineTo(x, 96 + k * 12 + Math.sin(x / 6) * 3); ctx.stroke(); }
        break;
      }
      case 'constellation': {
        const pts = [[24, 30], [46, 22], [70, 34], [92, 24], [104, 50], [80, 70], [50, 66], [30, 56]];
        ctx.strokeStyle = C; ctx.lineWidth = 2; ctx.beginPath(); pts.forEach(([x, y]) => ctx.lineTo(x, y)); ctx.closePath(); ctx.stroke();
        ctx.fillStyle = C; for (const [x, y] of pts) { ctx.beginPath(); ctx.arc(x, y, 4, 0, 7); ctx.fill(); }
        ctx.fillStyle = O; ctx.beginPath(); ctx.arc(64, 102, 16, 0, 7); ctx.fill(); ctx.fillStyle = 'rgba(0,0,0,0)';
        ctx.globalCompositeOperation = 'destination-out'; ctx.beginPath(); ctx.arc(71, 98, 14, 0, 7); ctx.fill(); ctx.globalCompositeOperation = 'source-over';
        break;
      }
      case 'pointing_hand': {
        ctx.fillStyle = O;
        ctx.beginPath(); ctx.roundRect?.(22, 52, 40, 34, 8) ?? ctx.rect(22, 52, 40, 34); ctx.fill();
        ctx.fillRect(56, 58, 46, 11);
        for (let i = 0; i < 3; i++) ctx.fillRect(60, 70 + i * 6, 14, 5);
        ctx.fillRect(28, 42, 10, 14);
        ctx.strokeStyle = C; ctx.lineWidth = 4; ctx.setLineDash([6, 6]); ctx.beginPath(); ctx.moveTo(106, 63); ctx.lineTo(124, 63); ctx.stroke(); ctx.setLineDash([]);
        break;
      }
      default: { // ship_hunt
        ctx.fillStyle = K; ctx.beginPath(); ctx.moveTo(10, 60); ctx.lineTo(50, 60); ctx.lineTo(44, 72); ctx.lineTo(16, 72); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = K; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(30, 60); ctx.lineTo(30, 30); ctx.stroke();
        ctx.fillStyle = C; ctx.beginPath(); ctx.moveTo(31, 32); ctx.lineTo(46, 52); ctx.lineTo(31, 54); ctx.closePath(); ctx.fill();
        ctx.fillStyle = O; ctx.beginPath(); ctx.ellipse(96, 84, 24, 11, 0, 0, 7); ctx.fill(); ctx.beginPath(); ctx.moveTo(96, 74); ctx.lineTo(90, 58); ctx.lineTo(104, 74); ctx.fill();
        ctx.beginPath(); ctx.moveTo(118, 84); ctx.lineTo(128, 74); ctx.lineTo(128, 94); ctx.fill();
        ctx.strokeStyle = C; ctx.lineWidth = 2; for (const dy of [0, 8]) { ctx.beginPath(); ctx.moveTo(48, 62 + dy); ctx.lineTo(80, 80 + dy / 2); ctx.stroke(); }
        break;
      }
    }
  });
}
export function paintedBoulder(r, s, kind = pick(r, PAINTINGS)) {
  const g = new THREE.Group();
  const geo = new THREE.IcosahedronGeometry(1, 1), p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) { const z = p.getZ(i); p.setXYZ(i, p.getX(i) * (0.92 + r() * 0.16), p.getY(i) * (0.9 + r() * 0.2), z < -0.35 ? -0.62 : z * (0.9 + r() * 0.15)); }
  const rock = new THREE.Mesh(geo, mat('#9a9080')); rock.scale.set(8 * s, 5.6 * s, 5 * s); rock.position.y = 4.2 * s;
  g.add(rock);
  const art = new THREE.Mesh(new THREE.PlaneGeometry(7.6 * s, 7.6 * s), new THREE.MeshBasicMaterial({ map: paintingTexture(kind), transparent: true, polygonOffset: true, polygonOffsetFactor: -2, side: THREE.DoubleSide }));
  art.position.set(0, 4.4 * s, -3.15 * s); art.rotation.y = Math.PI;
  g.add(art);
  g.userData.painting = kind;
  return g;
}

/** Canvas lean-to, grog barrels, crate, log seats and a crackling fire. */
export function pirateCamp(r, s, flames) {
  const g = new THREE.Group();
  const parts = [
    [GEO.box, DWOOD, xf(-3 * s, 2 * s, -1.6 * s, 0, 0, 0, 0.3 * s, 4 * s, 0.3 * s)], [GEO.box, DWOOD, xf(3 * s, 2 * s, -1.6 * s, 0, 0, 0, 0.3 * s, 4 * s, 0.3 * s)],
    [GEO.box, DWOOD, xf(0, 4 * s, -1.6 * s, 0, 0, 0, 6.6 * s, 0.3 * s, 0.3 * s)],
    [GEO.box, '#d8cba8', xf(0, 2.1 * s, 0.2 * s, -0.95, 0, 0, 6.4 * s, 0.08 * s, 4.8 * s)],
    [GEO.box, '#b3a688', xf(0, 0.12 * s, 0.6 * s, 0, 0, 0, 5 * s, 0.2 * s, 2.6 * s)],
    [GEO.box, '#6a4a2a', xf(5.4 * s, 0.7 * s, 1.6 * s, 0, 0.4, 0, 1.6 * s, 1.4 * s, 1.6 * s)],
  ];
  for (let i = 0; i < 3; i++) {
    const x = 5.2 * s + (i % 2) * 1.6 * s, z = -1.2 * s + i * 0.9 * s;
    parts.push([GEO.cyl6, '#7a5230', xf(x, 0.9 * s, z, 0, 0, 0, 0.75 * s, 1.8 * s, 0.75 * s)]);
    for (const dy of [0.3, 1.5]) parts.push([GEO.cyl6, '#2c2a28', xf(x, dy * s, z, 0, 0, 0, 0.8 * s, 0.14 * s, 0.8 * s)]);
  }
  for (const [x, z, a] of [[-2.2, 6.4, 0.3], [2.6, 6.6, -0.4]]) parts.push([GEO.cyl5, '#5a4632', xf(x * s, 0.4 * s, z * s, 0, a, Math.PI / 2, 0.4 * s, 3 * s, 0.4 * s)]);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; parts.push([GEO.ico, '#6a6258', xf(Math.cos(a) * 1.3 * s, 0.2 * s, 5 * s + Math.sin(a) * 1.3 * s, 0, 0, 0, 0.42 * s)]); }
  g.add(merged(parts));
  const f = new THREE.Group(); f.position.set(0, 0, 5 * s);
  f.add(cone(0.8 * s, 2 * s, glow('#ff7a1a'), 0, 1.1 * s, 0, 5), cone(0.45 * s, 1.4 * s, glow('#ffd27a'), 0, 1.1 * s, 0, 4), cone(0.25 * s, 0.9 * s, glow('#fff3c0'), 0, 0.9 * s, 0, 4));
  g.add(f); flames.push(f);
  return g;
}

/** A beached wreck: rib-cage hull half sunk in the sand, keel, planks, a snapped mast. */
export function beachedWreck(r, s) {
  const parts = [[GEO.box, DWOOD, xf(0, 0.2 * s, 0, 0, 0, 0, 0.8 * s, 0.8 * s, 26 * s)]];
  for (let i = 0; i < 8; i++) {
    const z = (-11 + i * 3.1) * s, rr = (4.6 - Math.abs(i - 3.5) * 0.45) * s;
    if (i === 5) continue; // a gap where she broke
    parts.push([GEO.arc, i % 2 ? DWOOD : '#5a3a20', xf(0, 0, z, 0, 0, Math.PI, rr, rr * 1.1, rr * 4)]);
  }
  for (let i = 0; i < 5; i++) parts.push([GEO.box, i % 2 ? WOOD : DWOOD, xf(-3.6 * s, 1.2 * s + i * 0.55 * s, (-6 + i * 1.5) * s, 0, 0, 0.5, 0.3 * s, 0.5 * s, (9 - i) * s)]);
  parts.push([GEO.taper5, DWOOD, xf(0, 5.4 * s, -2 * s, 0, 0, 0.25, 0.55 * s, 11 * s, 0.55 * s)]);
  parts.push([GEO.cone3, '#5a3a20', xf(-1.4 * s, 11.2 * s, -2 * s, Math.PI, 0, 0.25, 0.55 * s, 1.4 * s, 0.55 * s)]);
  parts.push([GEO.taper5, DWOOD, xf(5 * s, 0.6 * s, 6 * s, 0, 0.6, Math.PI / 2 - 0.08, 0.45 * s, 10 * s, 0.45 * s)]);
  parts.push([GEO.box, '#cfc4a4', xf(5.4 * s, 0.3 * s, 2.6 * s, -1.4, 0.3, 0, 4 * s, 0.08 * s, 3 * s)]);
  const g = new THREE.Group(); const m = merged(parts); m.rotation.z = 0.3; m.position.y = -1.6 * s; g.add(m);
  return g;
}

// ───────────────────────────── waterfalls ─────────────────────────────

function waterTexture() {
  const tex = canvasTexture(32, 128, (ctx, w, h) => {
    ctx.fillStyle = '#7fc8e8'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 26; i++) { ctx.fillStyle = i % 3 ? 'rgba(255,255,255,0.55)' : 'rgba(40,110,160,0.35)'; ctx.fillRect((i * 7) % w, (i * 37) % h, 2 + (i % 3), 14 + (i % 5) * 6); }
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.magFilter = THREE.LinearFilter;
  return tex;
}
/** A cascade down a sea cliff at coast point (cx,cz) facing outward, `H` units high. */
function cascade(cx, cz, H, rock, r) {
  const g = new THREE.Group();
  g.position.set(cx, 0, cz);
  g.rotation.y = Math.atan2(cx, cz); // local +z faces out to sea
  const parts = [];
  for (let k = 0; k < 6; k++) {
    const y = (k + 0.5) * (H / 6), w = 30 - k * 2.4;
    parts.push([GEO.box, k % 2 ? rock : '#6c685e', xf((r() - 0.5) * 3, y, -7 - k * 0.6, 0, (r() - 0.5) * 0.2, 0, w, H / 6 + 3, 14)]);
  }
  for (let i = 0; i < 6; i++) parts.push([GEO.ico, '#5d5a52', xf((r() - 0.5) * 26, 1.5, 2 + r() * 4, 0, r(), 0, 2.4 + r() * 2.4)]);
  parts.push([GEO.disc7, '#5fb8d8', xf(0, H + 0.3, -6, 0, 0, 0, 5, 0.5, 4)]);
  g.add(merged(parts));
  const tex = waterTexture(); tex.repeat.set(1, Math.max(1, H / 26));
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(9, H, 1, 1), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.88, side: THREE.DoubleSide, depthWrite: false }));
  sheet.position.set(0, H / 2, 0.4); g.add(sheet);
  const foamMat = new THREE.MeshBasicMaterial({ color: '#f4fbff', transparent: true, opacity: 0.8, depthWrite: false });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(6, 1.1, 3, 12), foamMat); ring.rotation.x = Math.PI / 2; ring.position.set(0, 0.8, 4); g.add(ring);
  const mists = [];
  for (let i = 0; i < 5; i++) { const m = new THREE.Mesh(GEO.ico, foamMat); m.position.set((i - 2) * 2.2, 1.5, 3 + (i % 2) * 2); g.add(m); mists.push(m); }
  g.userData.update = (t) => {
    tex.offset.y = (t * 1.25) % 1;
    const k = 1 + Math.sin(t * 3) * 0.08; ring.scale.set(k, k, 1);
    mists.forEach((m, i) => { const ph = (t * 0.7 + i / 5) % 1; m.scale.setScalar(1 + ph * 2.6); m.position.y = 1.2 + ph * 6; });
    foamMat.opacity = 0.7 + Math.sin(t * 2) * 0.1;
  };
  return g;
}

// ───────────────────────────── wildlife ─────────────────────────────

const PIGS = { pink: ['#f2a7a0', '#e8908a', null], spotted: ['#f2b8a8', '#e8908a', '#3a2a24'], boar: ['#2a2422', '#3a302a', null] };
function pig(variant, s) {
  const [body, snout, spot] = PIGS[variant];
  const parts = [
    [GEO.box, body, xf(0, 1.5 * s, 0, 0, 0, 0, 1.7 * s, 1.4 * s, 2.7 * s)],
    [GEO.box, body, xf(0, 1.75 * s, -1.65 * s, 0, 0, 0, 1.25 * s, 1.15 * s, 1.0 * s)],
    [GEO.box, snout, xf(0, 1.55 * s, -2.25 * s, 0, 0, 0, 0.65 * s, 0.5 * s, 0.3 * s)],
    [GEO.box, '#111', xf(-0.35 * s, 2.0 * s, -2.16 * s, 0, 0, 0, 0.14 * s, 0.14 * s, 0.05 * s)], [GEO.box, '#111', xf(0.35 * s, 2.0 * s, -2.16 * s, 0, 0, 0, 0.14 * s, 0.14 * s, 0.05 * s)],
    [GEO.cone3, body, xf(-0.45 * s, 2.45 * s, -1.6 * s, 0.3, 0, 0.3, 0.3 * s, 0.6 * s, 0.15 * s)], [GEO.cone3, body, xf(0.45 * s, 2.45 * s, -1.6 * s, 0.3, 0, -0.3, 0.3 * s, 0.6 * s, 0.15 * s)],
    [GEO.ico, snout, xf(0, 1.9 * s, 1.45 * s, 0, 0, 0, 0.18 * s)],
  ];
  if (spot) for (const [x, y, z] of [[-0.86, 1.7, 0.3], [0.86, 1.4, -0.5], [0, 2.21, 0.6]]) parts.push([GEO.box, spot, xf(x * s, y * s, z * s, 0, 0, 0, x ? 0.05 * s : 0.7 * s, x ? 0.6 * s : 0.05 * s, 0.7 * s)]);
  if (variant === 'boar') {
    parts.push([GEO.box, '#1a1614', xf(0, 2.3 * s, 0, 0, 0, 0, 0.3 * s, 0.3 * s, 2.6 * s)]);
    for (const x of [-0.3, 0.3]) parts.push([GEO.cone3, BONE, xf(x * s, 1.55 * s, -2.35 * s, -0.4, 0, -x * 1.2, 0.08 * s, 0.6 * s, 0.08 * s)]);
  }
  const g = new THREE.Group(); const b = merged(parts); g.add(b);
  const legs = merged([[-0.55, -0.9], [0.55, -0.9], [-0.55, 0.9], [0.55, 0.9]].map(([x, z]) => [GEO.box, snout, xf(x * s, 0.45 * s, z * s, 0, 0, 0, 0.38 * s, 0.9 * s, 0.38 * s)]));
  g.add(legs);
  return { obj: g, body: b, legs, speed: 3.2 * s, hop: 0.12 * s };
}
function chicken(variant, s) {
  const body = variant === 'gold' ? '#ffd24a' : variant === 'speckled' ? '#b8542a' : '#f4f0e8';
  const parts = [
    [GEO.ico, body, xf(0, 0.95 * s, 0, 0, 0, 0, 0.62 * s, 0.55 * s, 0.75 * s)],
    [GEO.cone3, body, xf(0, 1.25 * s, 0.75 * s, -0.7, 0, 0, 0.35 * s, 0.8 * s, 0.2 * s)],
    [GEO.box, '#e8a83a', xf(-0.15 * s, 0.25 * s, 0, 0, 0, 0, 0.08 * s, 0.5 * s, 0.08 * s)], [GEO.box, '#e8a83a', xf(0.15 * s, 0.25 * s, 0, 0, 0, 0, 0.08 * s, 0.5 * s, 0.08 * s)],
  ];
  if (variant === 'speckled') for (let i = 0; i < 6; i++) parts.push([GEO.box, '#f4e8d0', xf(Math.sin(i * 2.4) * 0.6 * s, (0.8 + (i % 3) * 0.15) * s, Math.cos(i * 2.4) * 0.6 * s, 0, i, 0, 0.12 * s)]);
  const g = new THREE.Group(); const b = merged(parts); g.add(b);
  const head = new THREE.Group(); head.position.set(0, 1.35 * s, -0.55 * s); g.add(head);
  head.add(merged([
    [GEO.ico, body, xf(0, 0.2 * s, 0, 0, 0, 0, 0.32 * s)],
    [GEO.box, '#d82a2a', xf(0, 0.55 * s, 0, 0, 0, 0, 0.08 * s, 0.25 * s, 0.32 * s)],
    [GEO.cone4, '#f2b83a', xf(0, 0.15 * s, -0.38 * s, -Math.PI / 2, 0, 0, 0.1 * s, 0.3 * s, 0.1 * s)],
    [GEO.box, '#d82a2a', xf(0, -0.08 * s, -0.25 * s, 0, 0, 0, 0.08 * s, 0.2 * s, 0.08 * s)],
  ]));
  if (variant === 'gold') { const sp = glint(2.2 * s); sp.position.y = 1.4 * s; g.add(sp); g.userData.glint = sp; }
  return { obj: g, body: b, head, speed: 2.2 * s, hop: 0.06 * s };
}
function crab(s) {
  const c = '#d8502a';
  const g = new THREE.Group();
  const b = merged([
    [GEO.ico, c, xf(0, 0.45 * s, 0, 0, 0, 0, 0.75 * s, 0.32 * s, 0.55 * s)],
    [GEO.box, '#f2e8d0', xf(-0.25 * s, 0.85 * s, -0.4 * s, 0, 0, 0, 0.1 * s, 0.35 * s, 0.1 * s)], [GEO.box, '#f2e8d0', xf(0.25 * s, 0.85 * s, -0.4 * s, 0, 0, 0, 0.1 * s, 0.35 * s, 0.1 * s)],
    [GEO.box, '#e8682a', xf(-0.75 * s, 0.5 * s, -0.7 * s, 0, 0.4, 0, 0.45 * s, 0.3 * s, 0.6 * s)], [GEO.box, '#e8682a', xf(0.75 * s, 0.5 * s, -0.7 * s, 0, -0.4, 0, 0.45 * s, 0.3 * s, 0.6 * s)],
  ]);
  g.add(b);
  const legs = merged([-1, 1].flatMap((side) => [-0.3, 0, 0.3].map((z) => [GEO.box, '#b83a1a', xf(side * 0.8 * s, 0.25 * s, z * s, 0, 0, side * 0.6, 0.6 * s, 0.08 * s, 0.08 * s)])));
  g.add(legs);
  return { obj: g, body: b, legs, speed: 2.4 * s, hop: 0 };
}
const SNAKES = [['#5a7a2a', '#c9a227'], ['#7a5a3a', '#d8c08a'], ['#2a2a2a', '#d84a2a']];
function snake(r, s) {
  const [a, b] = pick(r, SNAKES);
  const g = new THREE.Group();
  const coils = [];
  for (let k = 0; k < 3; k++) {
    const rr = (1.1 - k * 0.25) * s;
    coils.push([new THREE.TorusGeometry(1, 0.32, 4, 10), k % 2 ? b : a, xf(0, (0.3 + k * 0.45) * s, 0, Math.PI / 2, 0, 0, rr, rr, s)]);
  }
  coils.push([GEO.cone4, '#d8c08a', xf(1.05 * s, 0.25 * s, 0, 0, 0, -1.2, 0.18 * s, 0.6 * s, 0.18 * s)]);
  g.add(merged(coils));
  const rattle = box(0.25 * s, 0.25 * s, 0.25 * s, mat('#d8c08a'), 1.35 * s, 0.4 * s, 0); g.add(rattle);
  const neck = new THREE.Group(); neck.position.set(0, 1.5 * s, 0); g.add(neck);
  const seg = [];
  let parent = neck;
  for (let i = 0; i < 3; i++) {
    const j = new THREE.Group(); j.position.y = i ? 0.7 * s : 0; parent.add(j);
    j.add(cyl(0.26 * s, 0.3 * s, 0.75 * s, mat(i % 2 ? b : a), 0, 0.35 * s, 0, 5));
    seg.push(j); parent = j;
  }
  const head = new THREE.Group(); head.position.y = 0.75 * s; parent.add(head);
  head.add(box(0.55 * s, 0.32 * s, 0.75 * s, mat(a), 0, 0.1 * s, -0.25 * s), box(0.1 * s, 0.1 * s, 0.05 * s, glow('#ffd24a'), -0.2 * s, 0.22 * s, -0.58 * s), box(0.1 * s, 0.1 * s, 0.05 * s, glow('#ffd24a'), 0.2 * s, 0.22 * s, -0.58 * s));
  const tongue = box(0.06 * s, 0.03 * s, 0.4 * s, mat('#d82a2a'), 0, 0.05 * s, -0.8 * s); head.add(tongue);
  return { obj: g, seg, head, tongue, rattle, rear: 0 };
}
const BIRDS = { scarlet: ['#d8282a', '#f2c84b', '#2a6ad8'], bluegold: ['#2a6ad8', '#f2c84b', '#2a4aa8'], green: ['#3aa04a', '#d8282a', '#2a7a3a'], gull: ['#f4f4f0', '#f4f4f0', '#9aa0a8'], flamingo: ['#f58aa8', '#f8b4c8', '#2a2226'], bat: ['#2a2226', '#3a3036', '#1a1418'], snowy: ['#f4f8ff', '#dfeaf5', '#9fb4c8'] };
function bird(variant, s) {
  const [b, belly, wing] = BIRDS[variant];
  const g = new THREE.Group();
  g.add(merged([
    [GEO.ico, b, xf(0, 0, 0, 0, 0, 0, 0.5 * s, 0.45 * s, 1.1 * s)],
    [GEO.ico, belly, xf(0, -0.15 * s, -0.1 * s, 0, 0, 0, 0.4 * s, 0.32 * s, 0.8 * s)],
    [GEO.ico, b, xf(0, 0.25 * s, -1.0 * s, 0, 0, 0, 0.38 * s)],
    [GEO.cone4, variant === 'gull' || variant === 'snowy' ? '#f2b83a' : '#2a2a2a', xf(0, 0.18 * s, -1.45 * s, -Math.PI / 2, 0, 0, 0.14 * s, 0.4 * s, 0.14 * s)],
    [GEO.box, variant === 'gull' ? '#9aa0a8' : wing, xf(0, 0, 1.6 * s, 0, 0, 0, 0.35 * s, 0.08 * s, variant === 'gull' ? 0.7 * s : 1.8 * s)],
  ]));
  const wings = [-1, 1].map((side) => {
    const w = new THREE.Group(); w.position.set(side * 0.35 * s, 0.1 * s, -0.1 * s);
    w.add(box(1.8 * s, 0.07 * s, 0.75 * s, mat(wing), side * 0.9 * s, 0, 0));
    g.add(w); return w;
  });
  return { obj: g, wings };
}


function turtle(s) {
  const g = new THREE.Group();
  const b = merged([
    [GEO.ico, '#4f7a3a', xf(0, 0.55 * s, 0, 0, 0, 0, 1.0 * s, 0.55 * s, 1.25 * s)],
    [GEO.ico, '#8a6a3a', xf(0, 0.85 * s, 0, 0, 0, 0, 0.55 * s, 0.3 * s, 0.7 * s)],
    [GEO.ico, '#9ab04a', xf(0, 0.5 * s, -1.4 * s, 0, 0, 0, 0.38 * s, 0.34 * s, 0.45 * s)],
  ]);
  g.add(b);
  const legs = merged([[-1, -0.6], [1, -0.6], [-1, 0.7], [1, 0.7]].map(([x, z]) => [GEO.box, '#9ab04a', xf(x * 1.05 * s, 0.22 * s, z * s, 0, 0, 0, 0.7 * s, 0.14 * s, 0.4 * s)]));
  g.add(legs);
  return { obj: g, body: b, legs, speed: 0.9 * s, hop: 0 };
}
function penguin(s) {
  const g = new THREE.Group();
  const b = merged([
    [GEO.ico, '#1e2430', xf(0, 1.3 * s, 0, 0, 0, 0, 0.6 * s, 1.15 * s, 0.5 * s)],
    [GEO.ico, '#f4f6fa', xf(0, 1.2 * s, -0.22 * s, 0, 0, 0, 0.45 * s, 0.9 * s, 0.34 * s)],
    [GEO.ico, '#1e2430', xf(0, 2.35 * s, -0.05 * s, 0, 0, 0, 0.4 * s)],
    [GEO.cone4, '#f2a22a', xf(0, 2.3 * s, -0.5 * s, -Math.PI / 2, 0, 0, 0.1 * s, 0.35 * s, 0.1 * s)],
    [GEO.box, '#1e2430', xf(-0.62 * s, 1.35 * s, 0, 0, 0, 0.3, 0.1 * s, 0.9 * s, 0.35 * s)], [GEO.box, '#1e2430', xf(0.62 * s, 1.35 * s, 0, 0, 0, -0.3, 0.1 * s, 0.9 * s, 0.35 * s)],
  ]);
  g.add(b);
  const legs = merged([-0.25, 0.25].map((x) => [GEO.box, '#f2a22a', xf(x * s, 0.1 * s, -0.1 * s, 0, 0, 0, 0.3 * s, 0.2 * s, 0.55 * s)]));
  g.add(legs);
  return { obj: g, body: b, legs, speed: 1.6 * s, hop: 0.05 * s };
}
function seal(s) {
  const g = new THREE.Group();
  const b = merged([
    [GEO.ico, '#8a8f98', xf(0, 0.7 * s, 0, 0, 0, 0, 0.8 * s, 0.7 * s, 2.0 * s)],
    [GEO.ico, '#a3a8b0', xf(0, 0.55 * s, -0.2 * s, 0, 0, 0, 0.62 * s, 0.45 * s, 1.5 * s)],
    [GEO.ico, '#8a8f98', xf(0, 1.15 * s, -1.9 * s, 0, 0, 0, 0.5 * s, 0.45 * s, 0.6 * s)],
    [GEO.ico, '#1a1a1e', xf(0, 1.2 * s, -2.4 * s, 0, 0, 0, 0.14 * s)],
    [GEO.box, '#6a6f78', xf(-0.55 * s, 0.25 * s, 0.9 * s, 0, 0.5, 0, 0.5 * s, 0.1 * s, 0.7 * s)], [GEO.box, '#6a6f78', xf(0.55 * s, 0.25 * s, 0.9 * s, 0, -0.5, 0, 0.5 * s, 0.1 * s, 0.7 * s)],
  ]);
  g.add(b);
  return { obj: g, body: b, speed: 0.6 * s, hop: 0.03 * s };
}
function lizard(s) {
  const g = new THREE.Group();
  const b = merged([
    [GEO.ico, '#c8502a', xf(0, 0.45 * s, 0, 0, 0, 0, 0.45 * s, 0.32 * s, 1.0 * s)],
    [GEO.ico, '#e8883a', xf(0, 0.5 * s, -1.1 * s, 0, 0, 0, 0.32 * s, 0.28 * s, 0.4 * s)],
    [GEO.cone3, '#8a2a1a', xf(0, 0.38 * s, 1.5 * s, Math.PI / 2, 0, 0, 0.26 * s, 1.4 * s, 0.14 * s)],
    [GEO.box, '#ffd24a', xf(0, 0.8 * s, -0.1 * s, 0, 0, 0, 0.12 * s, 0.12 * s, 0.9 * s)],
  ]);
  g.add(b);
  const legs = merged([[-1, -0.5], [1, -0.5], [-1, 0.5], [1, 0.5]].map(([x, z]) => [GEO.box, '#8a2a1a', xf(x * 0.55 * s, 0.18 * s, z * s, 0, 0, 0, 0.5 * s, 0.1 * s, 0.14 * s)]));
  g.add(legs);
  return { obj: g, body: b, legs, speed: 3.6 * s, hop: 0.05 * s };
}
function dolphin(s) {
  const g = new THREE.Group();
  g.add(merged([
    [GEO.ico, '#6f8fa8', xf(0, 0, 0, 0, 0, 0, 0.75 * s, 0.7 * s, 2.5 * s)],
    [GEO.ico, '#dfe9ef', xf(0, -0.25 * s, -0.1 * s, 0, 0, 0, 0.55 * s, 0.4 * s, 2.0 * s)],
    [GEO.cone4, '#6f8fa8', xf(0, 0.2 * s, -2.7 * s, -Math.PI / 2, 0, 0, 0.22 * s, 0.9 * s, 0.22 * s)],
    [GEO.cone3, '#587890', xf(0, 0.8 * s, 0.3 * s, 0.3, 0, 0, 0.5 * s, 1.0 * s, 0.1 * s)],
    [GEO.box, '#587890', xf(0, 0, 2.7 * s, 0, 0, 0, 1.6 * s, 0.1 * s, 0.6 * s)],
  ]));
  return { obj: g };
}
function fishSchool(s, n, col) {
  const g = new THREE.Group(), fish = [];
  for (let i = 0; i < n; i++) {
    const f = merged([[GEO.ico, col[i % col.length], xf(0, 0, 0, 0, 0, 0, 0.35 * s, 0.4 * s, 1.0 * s)], [GEO.cone3, col[i % col.length], xf(0, 0, 0.9 * s, Math.PI / 2, 0, 0, 0.4 * s, 0.5 * s, 0.05 * s)]]);
    g.add(f); fish.push(f);
  }
  return { obj: g, fish };
}

// ───────────────────────────── glints & wash-ups ─────────────────────────────

let glintTex = null;
function glintTexture() {
  if (glintTex) return glintTex;
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const ctx = cv.getContext('2d');
  const gr = ctx.createRadialGradient(32, 32, 0, 32, 32, 30); gr.addColorStop(0, 'rgba(255,255,240,1)'); gr.addColorStop(0.25, 'rgba(255,236,160,0.7)'); gr.addColorStop(1, 'rgba(255,220,120,0)');
  ctx.fillStyle = gr; ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.beginPath(); ctx.moveTo(32, 0); ctx.lineTo(35, 29); ctx.lineTo(64, 32); ctx.lineTo(35, 35); ctx.lineTo(32, 64); ctx.lineTo(29, 35); ctx.lineTo(0, 32); ctx.lineTo(29, 29); ctx.closePath(); ctx.fill();
  glintTex = new THREE.CanvasTexture(cv); glintTex.colorSpace = THREE.SRGBColorSpace;
  return glintTex;
}
/** Additive sun-glint sprite (shared texture; never disposed). */
export function glint(size) {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glintTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  sp.scale.setScalar(size); sp.userData.size = size; sp.userData.sharedMap = true;
  return sp;
}
export function pulseGlint(sp, t, phase = 0) {
  const k = Math.max(0, Math.sin(t * 2.2 + phase)) ** 6;
  sp.scale.setScalar(sp.userData.size * (0.45 + k * 1.1));
  sp.material.rotation = t * 0.6 + phase;
}

/** The washed-up find itself, half buried in the sand. */
export function washupMesh(kind, s) {
  const g = new THREE.Group();
  switch (kind) {
    case 'chest': {
      g.add(merged([
        [GEO.box, '#6b4426', xf(0, 0.6 * s, 0, 0, 0, 0, 2.4 * s, 1.2 * s, 1.5 * s)],
        [GEO.box, '#7a4e2a', xf(0, 1.35 * s, 0, 0, 0, 0, 2.4 * s, 0.5 * s, 1.5 * s)],
        ...[-0.9, 0, 0.9].map((x) => [GEO.box, '#c9a227', xf(x * s, 0.95 * s, 0, 0, 0, 0, 0.16 * s, 1.36 * s, 1.56 * s)]),
        [GEO.box, '#e9c86a', xf(0, 1.0 * s, -0.8 * s, 0, 0, 0, 0.36 * s, 0.42 * s, 0.12 * s)],
      ]));
      g.rotation.set(0.25, 0.6, 0.2); g.position.y = -0.7 * s;
      break;
    }
    case 'skull': g.add(merged([[GEO.ico, BONE, xf(0, 0.7 * s, 0, 0, 0, 0, 0.9 * s)], [GEO.box, BONE, xf(0, 0.1 * s, -0.4 * s, 0, 0, 0, 0.9 * s, 0.5 * s, 0.7 * s)], [GEO.ico, '#1a1610', xf(-0.35 * s, 0.75 * s, -0.75 * s, 0, 0, 0, 0.26 * s)], [GEO.ico, '#1a1610', xf(0.35 * s, 0.75 * s, -0.75 * s, 0, 0, 0, 0.26 * s)]])); g.rotation.z = 0.4; g.position.y = -0.3 * s; break;
    case 'bottle': {
      g.add(mesh(new THREE.CylinderGeometry(0.42 * s, 0.42 * s, 1.6 * s, 6), mat('#3a9a6a', { opacity: 0.65 }), 0, 0, 0));
      g.add(cyl(0.18 * s, 0.24 * s, 0.6 * s, mat('#3a9a6a', { opacity: 0.65 }), 0, 1.05 * s, 0, 6), cyl(0.2 * s, 0.2 * s, 0.25 * s, mat('#a07850'), 0, 1.45 * s, 0, 5), cyl(0.22 * s, 0.22 * s, 1.1 * s, mat('#efe6cc'), 0, 0, 0, 5));
      g.rotation.z = Math.PI / 2 - 0.3; g.position.y = 0.2 * s;
      break;
    }
    case 'crate': g.add(merged([[GEO.box, '#a07850', xf(0, 0.8 * s, 0, 0, 0, 0, 1.8 * s, 1.6 * s, 1.6 * s)], ...[-0.6, 0, 0.6].map((x) => [GEO.box, '#6a4a2a', xf(x * s, 0.8 * s, 0, 0, 0, 0, 0.16 * s, 1.66 * s, 1.66 * s)])])); g.rotation.set(0.2, 0.7, 0.15); g.position.y = -0.5 * s; break;
    default: g.add(merged([[GEO.cyl6, '#7a5230', xf(0, 0, 0, 0, 0, Math.PI / 2, 0.8 * s, 1.8 * s, 0.8 * s)], ...[-0.6, 0.6].map((x) => [GEO.cyl6, '#2c2a28', xf(x * s, 0, 0, 0, 0, Math.PI / 2, 0.84 * s, 0.14 * s, 0.84 * s)])])); g.position.y = 0.4 * s; g.rotation.y = 0.8; // keg
  }
  return g;
}

// ───────────────────────────── the Life container ─────────────────────────────

/**
 * Collects plants, props and animals for one place, then animates them.
 * @param {{scale:number, ground:(x:number,z:number)=>number, rnd:()=>number, okGround?:(h:number)=>boolean}} o
 */
export class Life {
  constructor({ scale = 1, ground, rnd, okGround = (h) => h > 3 }) {
    this.s = scale; this.ground = ground; this.rnd = rnd; this.okGround = okGround;
    this.B = new Batch(); this.G = new Batch(); this.vents = []; this.sparks = [];
    this.group = new THREE.Group(); this.group.name = 'life';
    this.critterGroup = new THREE.Group(); this.group.add(this.critterGroup);
    this.flames = []; this.anims = []; this.critters = []; this.snakes = []; this.glints = [];
    this.last = 0; this.onRattle = null;
  }
  plant(kind, x, z, k = 1) { PLANTS[kind](this, x, this.ground(x, z), z, this.s * k, this.rnd); }
  prop(obj, x, z, yaw = 0, dy = 0) { obj.position.set(x, this.ground(x, z) + dy, z); obj.rotation.y = yaw; this.group.add(obj); return obj; }
  anim(obj) { if (obj.userData.update) this.anims.push(obj); return obj; }

  /** Wanderers (pig/chicken/crab) roam around home; crabs walk sideways along `tangent`. */
  critter(kind, variant, x, z, { roam = 20, tangent = null } = {}) {
    const s = this.s * (kind === 'crab' ? 1.3 : kind === 'turtle' || kind === 'lizard' ? 1.4 : kind === 'penguin' || kind === 'seal' ? 1.5 : 1.5);
    const c = kind === 'pig' ? pig(variant, s) : kind === 'chicken' ? chicken(variant, s) : kind === 'turtle' ? turtle(s) : kind === 'penguin' ? penguin(s) : kind === 'seal' ? seal(s) : kind === 'lizard' ? lizard(s) : crab(s);
    c.kind = kind; c.home = { x, z }; c.roam = roam * this.s; c.tangent = tangent;
    c.from = { x, z, y: this.ground(x, z) }; c.to = { ...c.from }; c.t = 1; c.dur = 1; c.idle = this.rnd() * 3; c.ph = this.rnd() * 6;
    c.obj.position.set(x, c.from.y, z); c.obj.rotation.y = this.rnd() * TAU;
    this.critterGroup.add(c.obj); this.critters.push(c);
    return c;
  }
  snakeOnRock(x, z) {
    const sn = snake(this.rnd, this.s * 1.4);
    const rock = new THREE.Mesh(GEO.ico, mat('#7a7468')); rock.scale.set(2.4 * this.s, 1.4 * this.s, 2.2 * this.s);
    const y = this.ground(x, z);
    rock.position.set(x, y + 0.6 * this.s, z); this.group.add(rock);
    sn.obj.position.set(x, y + 1.7 * this.s, z); sn.obj.rotation.y = this.rnd() * TAU;
    this.critterGroup.add(sn.obj); this.snakes.push(sn);
    return sn;
  }
  flock(variant, n, cx, cz, radius, height) {
    for (let i = 0; i < n; i++) {
      const b = bird(variant, this.s * (variant === 'gull' ? 1.6 : 1.8));
      b.cx = cx; b.cz = cz; b.r = radius * (0.7 + this.rnd() * 0.5); b.h = height + this.rnd() * 10 * this.s; b.ph = (i / n) * TAU + this.rnd(); b.w = (0.25 + this.rnd() * 0.15) * (this.rnd() < 0.5 ? 1 : -1);
      this.critterGroup.add(b.obj); this.critters.push({ kind: 'bird', ...b });
    }
  }
  /** A dolphin pod that leaps and dives in a small patch of sea around (x, z). */
  dolphins(x, z, n = 2) {
    for (let i = 0; i < n; i++) {
      const d = dolphin(this.s * 2.2);
      const c = { kind: 'dolphin', obj: d.obj, cx: x + (this.rnd() - 0.5) * 30, cz: z + (this.rnd() - 0.5) * 30, ph: this.rnd() * 9, per: 5 + this.rnd() * 3, ang: this.rnd() * TAU, run: (14 + this.rnd() * 8) * this.s };
      d.obj.visible = false; this.critterGroup.add(d.obj); this.critters.push(c);
    }
  }
  /** A shimmering school of fish circling just under the surface. */
  fishSchool(x, z, n = 7) {
    const f = fishSchool(this.s * 1.4, n, pick(this.rnd, [['#ffb23a', '#ff7a3a'], ['#cfe6f2', '#9fc4d8'], ['#ff6a8a', '#ffd0a0'], ['#4ad8c8', '#2aa8d8']]));
    this.critterGroup.add(f.obj); this.critters.push({ kind: 'fish', obj: f.obj, fish: f.fish, cx: x, cz: z, r: (5 + this.rnd() * 4) * this.s, ph: this.rnd() * TAU, w: 0.5 + this.rnd() * 0.4 });
  }
  /** Finish: build the merged flora meshes and fumarole smoke. */
  finish() {
    const m = this.B.build(LIFE_MAT); if (m) this.group.add(m);
    const gm = this.G.build(LIFE_GLOW); if (gm) this.group.add(gm);
    if (this.vents.length) {
      const per = 7, n = this.vents.length * per, arr = new Float32Array(n * 3);
      const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      const pts = new THREE.Points(pg, new THREE.PointsMaterial({ color: '#a8a29a', size: 5 * this.s, transparent: true, opacity: 0.45, depthWrite: false }));
      pts.frustumCulled = false;
      this.smoke = { pts, per }; this.group.add(pts);
    }
    if (this.sparks.length) { // glowing cinders drifting up off lava
      const per = 6, n = this.sparks.length * per, arr = new Float32Array(n * 3);
      const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      const pts = new THREE.Points(pg, new THREE.PointsMaterial({ color: '#ff9a2a', size: 2.6 * this.s, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
      pts.frustumCulled = false;
      this.cinders = { pts, per }; this.group.add(pts);
    }
    return this.group;
  }
  /** @param cam  camera position in this group's parent space (null: always animate) */
  update(t, cam = null, nearDist = Infinity) {
    const dt = Math.min(0.1, this.last ? t - this.last : 0.016); this.last = t;
    for (const f of this.flames) f.scale.set(1 + Math.sin(t * 13 + f.userData.ph) * 0.1, 1 + Math.sin(t * 17 + f.userData.ph) * 0.2, 1);
    for (const a of this.anims) a.userData.update(t);
    for (const g of this.glints) pulseGlint(g, t, g.userData.ph || 0);
    if (this.smoke) {
      const a = this.smoke.pts.geometry.attributes.position.array, per = this.smoke.per;
      this.vents.forEach((v, i) => { for (let k = 0; k < per; k++) { const ph = (t * 0.25 + k / per) % 1, j = (i * per + k) * 3; a[j] = v.x + Math.sin(k * 3.1 + t * 0.6) * ph * 4 * this.s; a[j + 1] = v.y + ph * 22 * this.s; a[j + 2] = v.z + Math.cos(k * 2.3) * ph * 3 * this.s; } });
      this.smoke.pts.geometry.attributes.position.needsUpdate = true;
    }
    if (this.cinders) {
      const a = this.cinders.pts.geometry.attributes.position.array, per = this.cinders.per;
      this.sparks.forEach((v, i) => { for (let k = 0; k < per; k++) { const ph = (t * 0.32 + k / per + i * 0.37) % 1, j = (i * per + k) * 3; a[j] = v.x + Math.sin(k * 5.1 + t * 0.9 + i) * ph * 5 * this.s; a[j + 1] = v.y + ph * 16 * this.s; a[j + 2] = v.z + Math.cos(k * 3.7 + t * 0.8) * ph * 5 * this.s; } });
      this.cinders.pts.geometry.attributes.position.needsUpdate = true;
      this.cinders.pts.material.opacity = 0.75 + 0.2 * Math.sin(t * 5);
    }
    if (this.surf) this.surf.material.uniforms.uT.value = t;
    const far = cam && cam.distanceTo(this.group.position) > nearDist;
    this.critterGroup.visible = !far;
    if (far) return;
    for (const c of this.critters) this.step(c, t, dt);
    this.sparkle(t);
    for (const sn of this.snakes) {
      const wp = sn.obj.position;
      const near = cam ? Math.hypot(cam.x - wp.x, cam.z - wp.z) < 40 * this.s : false;
      const target = near || Math.sin(t * 0.21 + wp.x) > 0.93 ? 1 : 0;
      if (target && !sn.rear) this.onRattle?.();
      sn.rear += (target - sn.rear) * Math.min(1, dt * 4);
      if (sn.rear < 0.02) sn.rear = 0;
      const k = sn.rear;
      sn.seg[0].rotation.x = -1.35 * (1 - k); sn.seg[1].rotation.x = 0.4 * (1 - k) - 0.2 * k; sn.seg[2].rotation.x = 0.3 * (1 - k) + 0.5 * k;
      sn.head.rotation.x = 0.4 * k - 0.1;
      sn.tongue.scale.z = Math.sin(t * 14) > 0.4 ? 1 : 0.1;
      sn.rattle.position.y = 0.4 * this.s * 1.4 + Math.sin(t * 60) * 0.08 * k * this.s;
    }
  }
  step(c, t, dt) {
    if (c.kind === 'bird') {
      const a = c.ph + t * c.w;
      c.obj.position.set(c.cx + Math.cos(a) * c.r, c.h + Math.sin(t * 0.8 + c.ph) * 3 * this.s, c.cz + Math.sin(a) * c.r);
      c.obj.rotation.set(0, -a + (c.w > 0 ? Math.PI : 0), (c.w > 0 ? 1 : -1) * 0.35);
      const fl = Math.sin(t * 9 + c.ph) * 0.6; c.wings[0].rotation.z = fl; c.wings[1].rotation.z = -fl;
      return;
    }
    if (c.kind === 'dolphin') {
      const u = ((t + c.ph) % c.per) / c.per; // 0..0.3 is the leap, the rest it travels unseen
      if (u > 0.3) { c.obj.visible = false; if (!c.moved) { c.moved = true; c.ang = this.rnd() * TAU; c.cx += (this.rnd() - 0.5) * 24 * this.s; c.cz += (this.rnd() - 0.5) * 24 * this.s; } return; }
      c.moved = false; c.obj.visible = true;
      const k = u / 0.3, dx = Math.cos(c.ang), dz = Math.sin(c.ang);
      c.obj.position.set(c.cx + dx * (k - 0.5) * c.run, Math.sin(k * Math.PI) * 7 * this.s - 1.2 * this.s, c.cz + dz * (k - 0.5) * c.run);
      c.obj.rotation.set(0, Math.atan2(-dx, -dz), 0); c.obj.rotateX(-Math.cos(k * Math.PI) * 0.9);
      return;
    }
    if (c.kind === 'fish') {
      c.fish.forEach((f, i) => { const a = c.ph + t * c.w + i * 0.5, rr = c.r * (0.7 + 0.3 * Math.sin(i * 1.7 + t * 0.4)); f.position.set(c.cx + Math.cos(a) * rr, -0.9 * this.s + Math.sin(t * 2 + i) * 0.25 * this.s, c.cz + Math.sin(a) * rr); f.rotation.y = -a; });
      return;
    }
    if (c.t >= 1) {
      c.idle -= dt;
      if (c.kind === 'chicken') c.head.rotation.x = Math.max(0, Math.sin(t * 5 + c.ph)) * 1.1;
      if (c.legs) c.legs.rotation.x = 0;
      if (c.idle > 0) return;
      // pick a new target near home
      for (let k = 0; k < 4; k++) {
        let tx, tz;
        if (c.tangent) { const d = (this.rnd() - 0.5) * 2 * c.roam; tx = c.home.x + c.tangent.x * d; tz = c.home.z + c.tangent.z * d; }
        else { const a = this.rnd() * TAU, d = this.rnd() * c.roam; tx = c.home.x + Math.cos(a) * d; tz = c.home.z + Math.sin(a) * d; }
        const ty = this.ground(tx, tz);
        if (!this.okGround(ty)) continue;
        c.from = { x: c.obj.position.x, z: c.obj.position.z, y: c.obj.position.y };
        c.to = { x: tx, z: tz, y: ty };
        c.dur = Math.max(0.6, Math.hypot(tx - c.from.x, tz - c.from.z) / c.speed); c.t = 0;
        const yaw = Math.atan2(-(tx - c.from.x), -(tz - c.from.z));
        c.obj.rotation.y = c.kind === 'crab' ? yaw + Math.PI / 2 : yaw;
        break;
      }
      c.idle = 1 + this.rnd() * 4;
      return;
    }
    c.t = Math.min(1, c.t + dt / c.dur);
    const k = c.t;
    c.obj.position.set(c.from.x + (c.to.x - c.from.x) * k, c.from.y + (c.to.y - c.from.y) * k + Math.abs(Math.sin(t * 12 + c.ph)) * c.hop, c.from.z + (c.to.z - c.from.z) * k);
    if (c.legs) { if (c.kind === 'crab') c.legs.rotation.z = Math.sin(t * 22) * 0.18; else c.legs.rotation.x = Math.sin(t * 12) * 0.12; }
    if (c.kind === 'chicken') c.head.rotation.x = Math.sin(t * 10) * 0.2;
  }
  /** Also called while idle: the rare golden hen keeps glinting. */
  sparkle(t) { for (const c of this.critters) if (c.obj.userData.glint) pulseGlint(c.obj.userData.glint, t, c.ph); }
  addFlame(f) { f.userData.ph = this.flames.length * 1.7; this.flames.push(f); }
}


/** Animated surf: foam bands that roll in toward the beach and fade, following the coastline (one cheap ribbon mesh). */
function surfRibbon(poly, scale = 1) {
  const n = poly.length, pos = [], edge = [], along = [], idx = [];
  let acc = 0, area = 0;
  for (let i = 0; i < n; i++) { const a = poly[i], b = poly[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; }
  const sgn = area >= 0 ? 1 : -1;   // outward side of the shore whichever way the polygon winds
  for (let i = 0; i < n; i++) {
    const a = poly[(i - 1 + n) % n], b = poly[(i + 1) % n], c = poly[i];
    let tx = b[0] - a[0], tz = b[1] - a[1]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
    const nx = tz * sgn, nz = -tx * sgn;
    const nxt = poly[(i + 1) % n]; acc += Math.hypot(nxt[0] - c[0], nxt[1] - c[1]);
    for (const [off, e] of [[-4, 0], [16, 1]]) { pos.push(c[0] + nx * off * scale, 0.9, c[1] + nz * off * scale); edge.push(e); along.push(acc); }
  }
  for (let i = 0; i < n; i++) { const j = (i + 1) % n, a = i * 2, b = j * 2; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aEdge', new THREE.Float32BufferAttribute(edge, 1));
  g.setAttribute('aAlong', new THREE.Float32BufferAttribute(along, 1));
  g.setIndex(idx);
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uT: { value: 0 } },
    vertexShader: 'attribute float aEdge; attribute float aAlong; varying float vE; varying float vA; void main(){ vE = aEdge; vA = aAlong; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uT; varying float vE; varying float vA;
      void main(){
        float ph = fract(uT * 0.14 + sin(vA * 0.021) * 0.25 + vA * 0.0016);
        float band = smoothstep(0.0, 0.18, abs(vE - (1.0 - ph))) ;
        float line = (1.0 - band) * (1.0 - ph) * smoothstep(0.0, 0.12, vE + 0.001) * (1.0 - smoothstep(0.85, 1.0, vE));
        float lace = 0.55 + 0.45 * sin(vA * 0.35 + uT * 1.7);
        float a = clamp(line * (0.55 + 0.45 * lace) + (1.0 - smoothstep(0.0, 0.2, vE)) * 0.35 * (0.6 + 0.4 * sin(uT * 0.9 + vA * 0.05)), 0.0, 0.85);
        gl_FragColor = vec4(0.95, 0.99, 1.0, a);
      }`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.renderOrder = 3; mesh.frustumCulled = false;
  return mesh;
}

// ───────────────────────────── whole-island dressing ─────────────────────────────

const KEEP_CLEAR = { dock: 70, tavern: 55, merchant_stall: 55, shipwright: 55, trading_post: 50, fort_battlement: 95, dark_fortress: 140, arena_arch: 100, sea_spire: 60, sky_bridge: 0, skull_tower: 30, lantern_tower: 30, memorial_statue: 40, chalice_beacon: 40, caldera: 80, lava_flow: 40, giant_skull: 45, giant_ribcage: 80, beached_galleon: 60, cave: 40, smuggler_cave: 40, ruins: 40, lookout: 25, canyon: 90, hollow: 50, stone_arch: 45, sea_arch: 0, collapsed_tower: 40, ruined_battlement: 70, fallen_lantern: 40, geyser: 20, waterfall: 30, graveyard: 50, pirate_camp: 45, tribal_village: 55, skull_rock: 50, lighthouse_ruin: 30, cannon_battery: 40, mast_wreck: 30, stone_ring: 45, fort_keep: 95, stilt_platform: 50, obelisk: 20, shrine_gate: 30, ruin_wall: 20, wreck_hull: 40, whale_ribs: 40 };
const TOWNISH = new Set(['outpost', 'seapost', 'fort', 'sea_fort', 'guild_hideout', 'landmark']);

/**
 * Flora, waterfalls, props, wildlife and today's wash-up for one island (island-local units).
 * @param {object} loc
 * @param {object} region
 * @param {{washup?:{kind:string,x:number,z:number}|null, maxH:number}} o
 * @returns {Life}
 */
export function buildIslandLife(loc, region, { washup = null, maxH = 60, heightFn = null } = {}) {
  // GLB islands pass the baked terrain height so flora, camps and wildlife sit on the real (ridged) ground
  const heightAt = heightFn ? (_l, x, z) => heightFn(x, z) : blueprintHeightAt;
  const rnd = mulberry32(hashString(loc.id) ^ 0x11fe);
  const R = loc.blueprint.radius || 300;
  const pal = region.palette;
  const biome = biomeOf(loc);
  const feats = loc.blueprint.features || [];
  const ground = (x, z) => Math.max(0, heightAt(loc, x, z));
  const life = new Life({ scale: 1, ground, rnd, okGround: (h) => h > 4 && h < maxH * 0.8 });
  const clear = (x, z, pad = 0) => feats.some((f) => Math.hypot(x - f.dx, z - f.dz) < (KEEP_CLEAR[f.type] ?? 30) + pad);
  const spot = (lo, hi, pad = 0, tries = 40) => {
    for (let i = 0; i < tries; i++) {
      const a = rnd() * TAU, r = Math.sqrt(rnd()) * R * 0.95, x = Math.cos(a) * r, z = Math.sin(a) * r;
      const h = heightAt(loc, x, z);
      if (h >= lo && h <= hi && !clear(x, z, pad)) return { x, z, h };
    }
    return null;
  };
  const town = TOWNISH.has(loc.type);
  const fronds = biome === 'jungle' ? ['#2d5c33', '#3a7040'] : [pal.foliage || '#3e8a3e', '#5aa04a'];

  // flora (a seeded mix per island, so neighbours differ)
  const mix = { beach: islandMix(rnd, biome, 'beach'), inland: islandMix(rnd, biome, 'inland') };
  // lushness: some islands are dense forest, some open scrub, so the chart varies a lot island to island
  const lushRoll = rnd();
  const lush = biome === 'ash' ? (lushRoll < 0.4 ? 1.8 : 1.1) : biome === 'frost' ? (lushRoll < 0.4 ? 1.7 : 0.8) : lushRoll < 0.34 ? 2.4 : lushRoll < 0.72 ? 1.1 : 0.55;
  const forest = lush > 2 && (biome === 'tropic' || biome === 'jungle' || biome === 'frost');
  if (forest) { mix.inland = mix.inland.map((e) => [e[0], e[1] * (['palm', 'broadleaf', 'canopy', 'frostpine'].includes(e[0]) ? 2.5 : 0.7)]); if (biome !== 'frost') mix.inland.push(['broadleaf', 7]); }
  life.lush = lush;
  const count = Math.round((R / 4.5) * (town ? 0.45 : 1) * lush);
  for (let i = 0; i < count; i++) {
    const p = spot(4, maxH * 0.78, 0, 6);
    if (!p) continue;
    const zone = p.h < 11 ? 'beach' : 'inland';
    const kind = weighted(rnd, mix[zone]);
    if (kind === 'palm') PLANTS.palm(life, p.x, p.h, p.z, 0.8 + rnd() * 0.5, rnd, fronds);
    else life.plant(kind, p.x, p.z, 0.8 + rnd() * 0.5);
  }
  for (const f of feats) if (f.type === 'tree_grove') { // a clump of round shade trees (and the odd flowering shrub)
    const n = f.count || 7, spread = f.radius || 34;
    for (let i = 0; i < n; i++) {
      const a = rnd() * TAU, d = Math.sqrt(rnd()) * spread, x = f.dx + Math.cos(a) * d, z = f.dz + Math.sin(a) * d, h = heightAt(loc, x, z);
      if (h < 3) continue;
      if (biome === 'ash') { life.plant(rnd() < 0.7 ? 'charred' : 'basalt', x, z, 1 + rnd() * 0.5); continue; }
      if (biome === 'frost') { life.plant('frostpine', x, z, 1 + rnd() * 0.4); continue; }
      if (rnd() < 0.18) life.plant('hibiscus', x, z, 0.9 + rnd() * 0.4); else PLANTS.broadleaf(life, x, h - 0.4, z, 1 + rnd() * 0.5, rnd);
    }
  }
  for (const f of feats) if (f.type === 'palm_grove') {
    for (let i = 0; i < 8; i++) { const x = f.dx + (rnd() - 0.5) * 80, z = f.dz + (rnd() - 0.5) * 80, h = heightAt(loc, x, z); if (h > 3) { if (biome === 'ash') life.plant('charred', x, z, 1 + rnd() * 0.4); else if (biome === 'frost') life.plant('frostpine', x, z, 1); else PLANTS.palm(life, x, h - 0.5, z, 0.8 + rnd() * 0.5, rnd, fronds); } }
  }

  if (!town) {
    // waterfalls: every blueprint waterfall, plus the odd high cliff
    const main = allCoastlines(loc)[0];
    const falls = feats.filter((f) => f.type === 'waterfall' && !f.dir).map((f) => Math.atan2(f.dz, f.dx));
    if (biome !== 'ash' && maxH >= 90 && rnd() < 0.4 && !feats.some((f) => f.type === 'waterfall')) falls.push(rnd() * TAU);
    for (const ang of falls) {
      let best = main[0], bd = -Infinity;
      for (const [x, z] of main) { const d = Math.cos(ang) * x + Math.sin(ang) * z; if (d > bd) { bd = d; best = [x, z]; } }
      const len = Math.hypot(best[0], best[1]) || 1, ux = -best[0] / len, uz = -best[1] / len;
      const H = clamp(heightAt(loc, best[0] + ux * 45, best[1] + uz * 45) + 18, 38, 110);
      const fall = cascade(best[0] + ux * 6, best[1] + uz * 6, H, pal.rock || STONE, rnd); life.group.add(fall); life.anim(fall);
    }
    // totems / idols, cliff painting, camp, wreck
    const nTot = feats.some((f) => f.type === 'tribal_village') ? 0 : biome === 'jungle' ? 2 : biome === 'ash' ? 0 : 1;
    for (let i = 0; i < nTot; i++) {
      const p = spot(8, maxH * 0.6, 10); if (!p) continue;
      const fl = [];
      const t = (biome === 'jungle' && i === 1) || (biome === 'wilds' && rnd() < 0.5) ? stoneIdol(rnd, 1.4, fl) : totemPole(rnd, 1.4, fl);
      life.prop(t, p.x, p.z, Math.atan2(p.x, p.z) + Math.PI);
      fl.forEach((f) => life.addFlame(f));
    }
    if (biome !== 'ash' || rnd() < 0.5) {
      const p = spot(9, maxH * 0.7, 10);
      if (p) life.prop(paintedBoulder(rnd, 1.6), p.x, p.z, Math.atan2(p.x, p.z) + Math.PI, -1);
    }
    if (rnd() < 0.55 && !feats.some((f) => f.type === 'pirate_camp')) {
      const p = spot(6, 14, 15);
      if (p) { const fl = []; life.prop(pirateCamp(rnd, 1.3, fl), p.x, p.z, Math.atan2(p.x, p.z) + Math.PI); fl.forEach((f) => life.addFlame(f)); }
    }
    if (rnd() < 0.35 && !feats.some((f) => f.type === 'beached_galleon' || f.type === 'shipwreck_debris')) {
      const p = spot(4, 9, 20);
      if (p) life.prop(beachedWreck(rnd, 1.6), p.x, p.z, Math.atan2(p.x, p.z) + Math.PI / 2 + (rnd() - 0.5) * 0.6);
    }
    // K-9: the golden retriever's hammock camp beside the memorial
    if (loc.id === 'uncharted_k9') {
      const mem = feats.find((f) => f.type === 'memorial_statue') || { dx: 0, dz: 0 };
      const cx = mem.dx * 0.5 + 40, cz = mem.dz * 0.5 + 30, h = ground(cx, cz);
      const camp = new THREE.Group();
      const parts = [[GEO.box, DWOOD, xf(-6, 3, 0, 0, 0, 0, 0.5, 6, 0.5)], [GEO.box, DWOOD, xf(6, 3, 0, 0, 0, 0, 0.5, 6, 0.5)]];
      for (let i = 0; i < 9; i++) { const u = (i + 0.5) / 9 - 0.5; parts.push([GEO.box, i % 2 ? '#d8cba8' : '#b3261e', xf(u * 11.4, 4.4 - (1 - (2 * u) ** 2) * 1.8, 0, 0, 0, Math.atan(-8 * u * 1.8 / 11.4), 1.3, 0.15, 2.4)]); }
      camp.add(merged(parts));
      const fl = []; const fire = pirateCamp(rnd, 0.9, fl); fire.position.set(0, 0, 7); camp.add(fire); fl.forEach((f) => life.addFlame(f));
      const dog = buildPet({ species: 'dog', breed: 'retriever', colors: { primary: '#d9a441', secondary: '#e8c07a', accent: '#b07a2a' } }, { scale: 1.7 });
      dog.position.set(3.4, 0, 4.2); dog.rotation.y = -2.4; camp.add(dog);
      camp.userData.update = (t) => dog.userData.update?.(t);
      life.anim(life.prop(camp, cx, cz, -Math.atan2(cx, cz)));
      if (h <= 0) camp.position.y = 6;
    }
  }

  // wildlife (scaled down around towns, lean on volcanic rock)
  if (loc.type !== 'sunken_shrine' && loc.type !== 'sunken_treasury') {
    const n = (k) => Math.max(0, Math.round(k * (town ? 0.4 : 1) * (R / 300)));
    const pigs = biome === 'ash' || biome === 'frost' ? 0 : n(3), hens = biome === 'ash' || biome === 'frost' ? 0 : n(4);
    for (let i = 0; i < pigs; i++) { const p = spot(8, maxH * 0.6, 5); if (p) life.critter('pig', rnd() < 0.2 ? 'boar' : rnd() < 0.45 ? 'spotted' : 'pink', p.x, p.z, { roam: 26 }); }
    for (let i = 0; i < hens; i++) { const p = spot(7, maxH * 0.5, 5); if (p) life.critter('chicken', rnd() < 0.06 ? 'gold' : rnd() < 0.45 ? 'speckled' : 'white', p.x, p.z, { roam: 14 }); }
    for (let i = 0; i < n(biome === 'ash' ? 6 : 5); i++) {
      const p = spot(4, 8.5, 0); if (!p) continue;
      const len = Math.hypot(p.x, p.z) || 1;
      life.critter('crab', 'red', p.x, p.z, { roam: 9, tangent: { x: -p.z / len, z: p.x / len } });
    }
    if ((biome !== 'ash' && biome !== 'frost') || rnd() < 0.5) for (let i = 0; i < (town ? 0 : 1 + (rnd() < 0.5 ? 1 : 0)); i++) { const p = spot(10, maxH * 0.7, 10); if (p) life.snakeOnRock(p.x, p.z); }
    if (biome === 'tropic' || biome === 'jungle') life.flock(pick(rnd, ['scarlet', 'bluegold', 'green']), town ? 1 : 3, 0, 0, R * 0.55, maxH + 30);
    life.flock(biome === 'frost' ? 'snowy' : 'gull', 2 + (town ? 1 : 0), 0, 0, R * 0.8, maxH + 22);
    // island-flavoured life: each island rolls a different cast
    const beach = () => spot(4, 8, 4), seaSpot = () => {
      for (let i = 0; i < 30; i++) { const a = rnd() * TAU, d = R * (1.05 + rnd() * 0.45), x = Math.cos(a) * d, z = Math.sin(a) * d; if (heightAt(loc, x, z) <= 0.2) return { x, z }; }
      return null;
    };
    if (biome === 'tropic' || biome === 'jungle') {
      for (let i = 0, k = n(2 + Math.floor(rnd() * 2)); i < k; i++) { const p = beach(); if (p) life.critter('turtle', 'green', p.x, p.z, { roam: 8 }); }
      if (rnd() < 0.5) life.flock('flamingo', 3 + Math.floor(rnd() * 3), 0, 0, R * 0.45, maxH * 0.5 + 18);
    } else if (biome === 'wilds') {
      for (let i = 0, k = n(2); i < k; i++) { const p = beach(); if (p) life.critter('turtle', 'green', p.x, p.z, { roam: 8 }); }
      for (let i = 0, k = n(2); i < k; i++) { const p = spot(8, maxH * 0.5, 5); if (p) life.critter('lizard', 'sand', p.x, p.z, { roam: 14 }); }
    } else if (biome === 'ash') {
      for (let i = 0, k = n(4); i < k; i++) { const p = spot(6, maxH * 0.6, 5); if (p) life.critter('lizard', 'ember', p.x, p.z, { roam: 14 }); }
      life.flock('bat', 4, 0, 0, R * 0.5, maxH + 14);
    } else if (biome === 'frost') {
      for (let i = 0, k = n(5); i < k; i++) { const p = beach(); if (p) life.critter('penguin', 'emperor', p.x, p.z, { roam: 10 }); }
      for (let i = 0, k = n(2); i < k; i++) { const p = beach(); if (p) life.critter('seal', 'grey', p.x, p.z, { roam: 4 }); }
    }
    const sa = seaSpot(); if (sa && biome !== 'ash') life.dolphins(sa.x, sa.z, biome === 'frost' ? 1 : 2 + (rnd() < 0.4 ? 1 : 0));
    for (let i = 0, k = 1 + Math.floor(rnd() * 2); i < k; i++) { const p = seaSpot(); if (p) life.fishSchool(p.x, p.z, 6 + Math.floor(rnd() * 5)); }
  }

  // volcanic islands smoke from their summits and run with lava
  if (biome === 'ash' && !town) {
    for (let i = 0, k = 1 + Math.floor(rnd() * 2); i < k; i++) { const p = spot(maxH * 0.35, maxH * 0.95, 10, 60); if (p) life.vents.push(new THREE.Vector3(p.x, p.h + 2 * life.s, p.z)); }
    for (let i = 0, k = Math.round(6 + rnd() * 6); i < k; i++) { const p = spot(8, maxH * 0.8, 12); if (p) life.plant(rnd() < 0.55 ? 'lavarun' : 'lavapool', p.x, p.z, 1.2 + rnd() * 0.6); }
  }
  // surf rolling onto the beaches
  try { const coast = allCoastlines(loc)[0]; if (coast && coast.length > 5) { life.surf = surfRibbon(coast, 1); life.group.add(life.surf); } } catch (e) { /* no coastline: skip surf */ }

  // today's glinting wash-up
  if (washup) {
    const h = ground(washup.x, washup.z);
    const w = washupMesh(washup.kind, 2.2); w.position.add(new THREE.Vector3(washup.x, h, washup.z)); life.group.add(w);
    const g = glint(22); g.position.set(washup.x, h + 4, washup.z); g.userData.ph = 1.3; life.group.add(g); life.glints.push(g);
    life.washup = w; life.washupGlint = g;
  }
  return life;
}
