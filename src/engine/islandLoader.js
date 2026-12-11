// Island loader: any island with a Blender-built public/assets/generated/island_<slug>.glb (listed in
// islands.json by scripts/blender/build_island_*.py) loads that model; every other island falls back to the
// procedural islandMesh.js. The GLB's named sub-meshes are bound into root.userData.glb:
//   Terrain_Ground  -> walkable ground (groundY / walkable)
//   Cliffs_Obstacle -> blockers (blocked)
//   Dock_Pier       -> deck surface ships snap to (dockY)
//   DockSlip_<n>    -> ship berths beside the pier tips (slips / nearestSlip / snapToDock)
// All coordinates the API takes and returns are island-local (the island root sits at loc.x, loc.z).

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { buildIsland, hideoutWings } from './islandMesh.js';
import { buildIslandLife } from './islandLife.js';

const BASE = `${import.meta.env?.BASE_URL || '/'}assets/generated/`;
let manifest = null;
const manifestPromise = fetch(`${BASE}islands.json`)
  .then((r) => (r.ok ? r.json() : { islands: {} }))
  .catch(() => ({ islands: {} }))
  .then((m) => (manifest = m.islands || {}));

/** Resolves once islands.json has been read (until then buildIslandAuto can't know which islands are converted). */
export const islandManifestReady = () => manifestPromise;
export const isManifestLoaded = () => manifest !== null;

const gridSlug = (loc) => String(loc.grid || '').toLowerCase().replace('-', '');
export function glbEntryFor(loc) {
  if (!manifest) return null;
  return manifest[loc.id] || manifest[gridSlug(loc)] || Object.values(manifest).find((e) => e.id === loc.id) || null;
}

const buffers = new Map();
function fetchBuffer(file) {
  if (!buffers.has(file)) {
    buffers.set(file, fetch(`${BASE}${file}`).then((r) => { if (!r.ok) throw new Error(`${file}: ${r.status}`); return r.arrayBuffer(); }));
    buffers.get(file).catch(() => buffers.delete(file));
  }
  return buffers.get(file);
}

const loader = new GLTFLoader();
const parse = (buf) => new Promise((res, rej) => loader.parse(buf, BASE, res, rej));

/** Stylised flat-shaded vertex-colour materials, matching the rest of the low-poly world. */
function restyle(scene) {
  scene.traverse((o) => {
    if (!o.isMesh) return;
    const water = o.name === 'Shoals_Water';
    o.material = water
      ? new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide })
      : new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    o.material.userData.own = true;
    if (water) o.renderOrder = 1;
    o.castShadow = o.receiveShadow = false;
  });
}

/** Bilinear terrain height from a baked grid { x0, z0, step, nx, nz, q } (q: base64 bytes, 0 = open water, else height + 1). */
function heightFnFrom(hm) {
  const raw = atob(hm.q), q = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) q[i] = raw.charCodeAt(i);
  const at = (i, j) => { const v = q[Math.max(0, Math.min(hm.nz - 1, j)) * hm.nx + Math.max(0, Math.min(hm.nx - 1, i))]; return v === 0 ? -1 : v - 1; };
  return (x, z) => {
    const fx = (x - hm.x0) / hm.step, fz = (z - hm.z0) / hm.step;
    const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j;
    const a = at(i, j), b = at(i + 1, j), c = at(i, j + 1), d = at(i + 1, j + 1);
    if (a < 0 && b < 0 && c < 0 && d < 0) return -1;
    const h = (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
    return h < 0.4 ? -1 : h;
  };
}

function bind(scene, root) {
  const part = (n) => scene.getObjectByName(n);
  const ground = part('Terrain_Ground'), cliffs = part('Cliffs_Obstacle'), dock = part('Dock_Pier');
  const props = part('Props_Structures'), water = part('Shoals_Water');
  const rc = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0);
  const world = (x, y, z) => root.localToWorld(new THREE.Vector3(x, y, z));
  const hits = (targets, from, dir, far) => {
    rc.set(from, dir); rc.far = far;
    return rc.intersectObjects(targets.filter(Boolean), false);
  };
  const slips = [];
  scene.traverse((o) => {
    if (!o.name.startsWith('DockSlip_')) return;
    const yaw = new THREE.Euler().setFromQuaternion(o.quaternion, 'YXZ').y;
    slips.push({ name: o.name, position: o.position.clone(), yaw, berthLength: o.userData.berth_length || 60 });
  });
  const api = {
    ground, cliffs, dock, props, water, slips,
    /** Island-local ground height under (x, z): beach / dune ground or pier deck; null over open water. */
    groundY(x, z) {
      const h = hits([ground, dock], world(x, 600, z), down, 1200)[0];
      return h ? h.point.y : null;
    },
    /** Walkable = ground (or deck) above the waterline, and not inside a cliff. */
    walkable(x, z) {
      const y = api.groundY(x, z);
      return y !== null && y > 0.4 && !api.blocked(x, z, 0);
    },
    /** True if (x, z) is on a cliff, or a cliff face lies within `r` units horizontally at chest height. */
    blocked(x, z, r = 6) {
      const top = hits([cliffs, ground], world(x, 600, z), down, 1200)[0];
      if (top && top.object === cliffs) return true;
      if (r <= 0) return false;
      const y = (top ? top.point.y : 0) + 6;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        if (hits([cliffs], world(x, y, z), new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), r).length) return true;
      }
      return false;
    },
    /** Pier / bridge deck height under (x, z), or null when no deck is there. */
    dockY(x, z) {
      const h = hits([dock], world(x, 600, z), down, 1200)[0];
      return h ? h.point.y : null;
    },
    nearestSlip(x, z) {
      let best = null, bd = Infinity;
      for (const s of slips) { const d = Math.hypot(s.position.x - x, s.position.z - z); if (d < bd) { bd = d; best = s; } }
      return best;
    },
    /** Where a ship at island-local (x, z) should berth: the nearest slip's position and heading. */
    snapToDock(x, z) {
      const s = api.nearestSlip(x, z);
      return s ? { x: s.position.x, y: 0, z: s.position.z, yaw: s.yaw, slip: s } : null;
    },
  };
  return api;
}

/**
 * Drop-in replacement for buildIsland(): returns the island root immediately. A converted island fills
 * itself with the GLB once it is parsed (await root.userData.ready); if the load fails, the procedural
 * island is built into the same root instead. Unconverted islands are built procedurally as before.
 */
export function buildIslandAuto(loc, region, opts = {}) {
  const entry = glbEntryFor(loc);
  if (!entry) return buildIsland(loc, region, opts);
  const root = new THREE.Group();
  root.name = `island:${loc.id}`;
  root.position.set(loc.x, 0, loc.z);
  root.userData.source = 'glb';
  const maxH = Math.max(20, ...loc.blueprint.peaks.map((p) => p.height));
  // features the model already contains (e.g. baked palms) are dropped so the procedural flora doesn't double them
  const baked = new Set(entry.bakedFeatures || []);
  const lifeLoc = baked.size ? { ...loc, blueprint: { ...loc.blueprint, features: loc.blueprint.features.filter((f) => !baked.has(f.type)) } } : loc;
  let life = null;
  const R = loc.blueprint.radius || 300;
  const camLocal = new THREE.Vector3();
  root.userData.update = (t, camWorld = null) => {
    if (camWorld) camLocal.copy(camWorld).sub(root.position);
    life?.update(t, camWorld ? camLocal : null, R + 900);
    const w = root.userData.wings;
    if (w) w.traverse((o) => { if (o.userData.fire) o.userData.fire.scale.y = 1 + Math.sin(t * 6) * 0.15; if (o.userData.pet) o.userData.pet.userData.update?.(t); });
  };
  const hmapP = entry.hmap ? fetch(`${BASE}${entry.hmap}`).then((r) => (r.ok ? r.json() : null)).catch(() => null) : Promise.resolve(null);
  root.userData.ready = Promise.all([fetchBuffer(entry.file).then(parse), hmapP]).then(([gltf, hm]) => {
    // flora, wildlife, camps and wreckage are placed on the model's own terrain (baked height map), once it exists
    life = buildIslandLife(lifeLoc, region, { washup: opts.washup || null, maxH, heightFn: hm ? heightFnFrom(hm) : null });
    root.add(life.finish());
    root.userData.life = life;
    restyle(gltf.scene);
    root.add(gltf.scene);
    root.updateMatrixWorld(true);
    root.userData.glb = bind(gltf.scene, root);
    if (loc.type === 'guild_hideout') { // upgradeable hideout wings stand on the model's own ground, at the blueprint's slots
      const wings = hideoutWings(opts.hideout?.upgrades, opts.hideout?.pets || [], opts.hideout?.flameColor, loc.blueprint.wing_slots);
      wings.children.forEach((w) => { w.position.y += Math.max(0, root.userData.glb.groundY(w.position.x, w.position.z) ?? 0); });
      root.add(wings);
      root.userData.wings = wings;
    }
    return root;
  }).catch((err) => {
    console.warn(`[island] ${entry.file} failed (${err?.message || err}); using the procedural island`);
    const proc = buildIsland(loc, region, opts);
    root.clear();
    proc.children.slice().forEach((c) => root.add(c));
    Object.assign(root.userData, proc.userData, { source: 'procedural-fallback' });
    return root;
  });
  return root;
}
