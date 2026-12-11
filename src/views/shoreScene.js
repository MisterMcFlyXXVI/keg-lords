// Landfall 3D scenes (lazy-loaded with three): flat-shaded low-poly, in the region palette of the
// island the contract points at.
//   • island  — the real island mesh (same blueprint as the Sea Chart and the 3D Deck), seen from a
//               rotated aerial pass for the map-matching dig/riddle, then a close-up dig site
//               where a sand mound gives way to a half-buried brass-bound chest
//   • arena   — first-person beach (or sea-fort courtyard): dunes, bluffs, palms or basalt and lava
//               cracks, a campfire, island landmarks, an animated ocean with your own ship at anchor,
//               articulated skeletons/phantoms that telegraph, strike and shatter, and a weapon
//               viewmodel with slash arcs, muzzle flash, smoke, recoil and hit-stop
//   • shrine  — an underwater chamber: mossy pillars, coral arches, light shafts, bubbles,
//               jellyfish and fish; rotating coral-channel totems carry an energy surge from the
//               shrine door to a sealed reliquary
// The scene only draws and hit-tests; all game rules stay in shoreRaidView.js.

import * as THREE from 'three';
import worldMap from '../data/worldMap.json';
import { featureProp } from '../engine/islandMesh.js';
import { buildIslandAuto } from '../engine/islandLoader.js';
import { buildShip } from '../engine/shipMesh.js';
import * as VM from './viewmodels.js';
import { allCoastlines, heightAt } from '../core/islandShape.js';
import { mat, glow, box, cyl, cone, ball, mesh, colorFaces, disposeTree } from '../engine/lowpoly.js';
import { mulberry32, hashString, clamp } from '../core/mathUtil.js';
import { Life, biomeOf, tickLife, totemPole, stoneIdol, paintedBoulder, pirateCamp, washupMesh, glint } from '../engine/islandLife.js';

const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const lerp = (a, b, t) => a + (b - a) * t;
const STONE = '#8f887a', DSTONE = '#4c4844', WOOD = '#7a5634', DWOOD = '#3e2816', BRASS = '#c9a227', STEEL = '#a3acb1';

function skyDome(top, horizon, r) {
  const geo = new THREE.SphereGeometry(r, 16, 10);
  const cols = [], c = new THREE.Color(), a = new THREE.Color(top), b = new THREE.Color(horizon);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) { const k = clamp(p.getY(i) / r, 0, 1) ** 0.6; c.copy(b).lerp(a, k); cols.push(c.r, c.g, c.b); }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
}

/** Animated flat-shaded sea: a vertex grid whose heights roll each frame. */
function ocean(size, seg, color, amp, opacity = 0.92) {
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color, flatShading: true, transparent: opacity < 1, opacity }));
  const base = Float32Array.from(geo.attributes.position.array);
  const k = 25 / (size / seg); // ~5 grid cells per swell, whatever the scale
  m.userData.update = (t) => {
    const a = geo.attributes.position.array;
    for (let i = 0; i < a.length; i += 3) {
      const x = base[i] + m.position.x, z = base[i + 2] + m.position.z;
      a[i + 1] = (Math.sin(x * 0.05 * k + t * 1.3) * 0.55 + Math.cos(z * 0.07 * k + t * 0.9) * 0.45 + Math.sin((x + z) * 0.11 * k - t * 1.7) * 0.25) * amp;
    }
    geo.attributes.position.needsUpdate = true;
  };
  return m;
}

function palmTree(rnd, s = 1, frond = '#3e8a3e', frond2 = '#5aa04a') {
  const g = new THREE.Group();
  const h = (7 + rnd() * 4) * s, lean = (rnd() - 0.5) * 0.5;
  const trunk = new THREE.Group(); g.add(trunk);
  const segs = 5;
  for (let i = 0; i < segs; i++) {
    const t = i / segs;
    const sg = cyl(0.32 * s * (1 - t * 0.35), 0.38 * s * (1 - t * 0.35), h / segs * 1.05, mat(i % 2 ? '#7a5a3a' : '#8a6a44'), Math.sin(lean) * h * t * t, h * t + h / segs / 2, 0, 5);
    sg.rotation.z = -lean * t * 1.4;
    trunk.add(sg);
  }
  const top = new THREE.Group(); top.position.set(Math.sin(lean) * h, h, 0); g.add(top);
  for (let i = 0; i < 7; i++) {
    const f = new THREE.Group(); f.rotation.y = (i / 7) * Math.PI * 2 + rnd() * 0.3; top.add(f);
    const leaf = cone(0.7 * s, 4.6 * s, mat(i % 2 ? frond : frond2), 0, 0, 0, 3);
    leaf.scale.z = 0.25; leaf.rotation.x = Math.PI / 2 + 0.5; leaf.position.set(0, -0.6 * s, 2.0 * s);
    f.add(leaf);
  }
  top.add(ball(0.45 * s, mat('#5a3a1a'), 0.3 * s, -0.4 * s, 0.2 * s), ball(0.4 * s, mat('#5a3a1a'), -0.3 * s, -0.5 * s, -0.1 * s));
  g.userData.sway = top; g.userData.phase = rnd() * 6;
  return g;
}

function mossyBoulder(rnd, r, rock = '#7a7468', moss = '#5d8c48') {
  const geo = new THREE.IcosahedronGeometry(r, 0);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * (0.8 + rnd() * 0.4), p.getY(i) * (0.6 + rnd() * 0.3), p.getZ(i) * (0.8 + rnd() * 0.4));
  return new THREE.Mesh(colorFaces(geo, (x, y) => (y > r * 0.25 ? moss : rock)), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
}

function chestMesh() {
  const g = new THREE.Group();
  g.add(box(2.4, 1.2, 1.5, mat('#6b4426'), 0, 0.6, 0));
  const lid = new THREE.Group(); lid.position.set(0, 1.2, -0.75); g.add(lid);
  const top = mesh(new THREE.CylinderGeometry(0.75, 0.75, 2.4, 6, 1, false, 0, Math.PI), mat('#7a4e2a'), 0, 0, 0.75);
  top.rotation.z = Math.PI / 2; lid.add(top);
  for (const x of [-0.9, 0, 0.9]) {
    g.add(box(0.16, 1.24, 1.56, mat(BRASS), x, 0.6, 0));
    const band = mesh(new THREE.CylinderGeometry(0.78, 0.78, 0.16, 6, 1, false, 0, Math.PI), mat(BRASS), x, 0, 0.75);
    band.rotation.z = Math.PI / 2; lid.add(band);
  }
  g.add(box(0.36, 0.42, 0.12, mat('#e9c86a'), 0, 0.95, 0.8));
  g.userData.lid = lid;
  return g;
}

function campfire(flameColor = '#ffb347') {
  const g = new THREE.Group();
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; g.add(ball(0.42, mat('#6a6258'), Math.cos(a) * 1.3, 0.2, Math.sin(a) * 1.3)); }
  for (let i = 0; i < 4; i++) { const l = cyl(0.16, 0.18, 2.2, mat(DWOOD), 0, 0.35, 0, 5); l.rotation.set(Math.PI / 2 - 0.35, (i / 4) * Math.PI * 2, 0); g.add(l); }
  const fl = new THREE.Group(); g.add(fl);
  fl.add(cone(0.8, 2.0, glow('#ff7a1a'), 0, 1.2, 0, 5), cone(0.5, 1.6, glow(flameColor), 0.1, 1.3, 0.1, 4), cone(0.3, 1.1, glow('#fff3c0'), 0, 1.1, 0, 4));
  const light = new THREE.PointLight('#ffae5a', 18, 26, 1.6); light.position.y = 2.2; g.add(light);
  g.userData.flame = fl; g.userData.light = light;
  return g;
}

/**
 * @param {{canvas:HTMLCanvasElement, loc:object, kind:string, marks:object[], ship:object|null, seed:number}} o
 */
export function createShoreScene({ canvas, loc, kind, marks = [], ship = null, seed = 1, washup = null }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const region = worldMap.regions[loc.region] || Object.values(worldMap.regions)[0];
  const sky = region.sky, pal = region.palette;
  const volcanic = !!loc.volcanic || loc.region === 'cinder_reach';
  const fort = kind === 'phantom_raid';
  const R = loc.blueprint.radius || 300;
  const rnd = mulberry32(seed ^ hashString(loc.id));
  const W = { w: 1, h: 1 };
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const tmp = new THREE.Vector3();
  let mode = null, cam = null, scn = null;
  const shipObj = () => (ship ? buildShip(ship) : null);

  // ═══════════════════════════ ISLAND (aerial map + dig site) ═══════════════════════════
  const I = { scene: null, cam: null, island: null, sea: null, dig: null, rings: [], holes: [], fly: null, ship: null };
  function buildIslandScene(rot) {
    const s = new THREE.Scene();
    s.background = new THREE.Color(sky.horizon);
    s.fog = new THREE.Fog(sky.fog, R * 5, R * 11);
    s.add(skyDome(sky.top, sky.horizon, R * 10));
    s.add(new THREE.HemisphereLight(sky.ambient, '#204050', 1.4));
    const sun = new THREE.DirectionalLight(sky.sun, 2.2); sun.position.set(R, R * 2, R * 0.6); s.add(sun);
    const island = buildIslandAuto(loc, region, { washup });
    island.position.set(0, 0, 0);
    s.add(island);
    I.island = island;
    I.sea = ocean(R * 9, 56, sky.water_deep, R / 140, 0.88); s.add(I.sea);
    // landmark props for the decor marks (scaled up so they read from the air)
    const sc = Math.max(2.2, R / 48);
    for (const m of marks) {
      const h = Math.max(0, heightAt(loc, m.x, m.z));
      let p = null;
      if (m.type === 'palm') p = palmTree(rnd, sc * 1.3);
      else if (m.type === 'painting') { p = paintedBoulder(rnd, sc * 0.45, m.art); p.rotation.y = rot + Math.PI; }
      else if (m.type === 'boulder') p = mossyBoulder(rnd, 5 * sc, pal.rock || '#7a7468', pal.foliage || '#5d8c48');
      else if (m.type === 'wreck_mast') {
        p = new THREE.Group();
        const mast = cyl(0.6 * sc, 0.8 * sc, 16 * sc, mat(DWOOD), 0, 6 * sc, 0, 5); mast.rotation.z = 0.5; p.add(mast);
        const yard = box(9 * sc, 0.5 * sc, 0.5 * sc, mat(DWOOD), -3.4 * sc, 11 * sc, 0); yard.rotation.z = 0.5; p.add(yard);
        const sail = box(6 * sc, 5 * sc, 0.2 * sc, mat('#cfc4a4'), -4.6 * sc, 8 * sc, 0.4 * sc); sail.rotation.z = 0.5; p.add(sail);
        p.add(box(10 * sc, 2 * sc, 4 * sc, mat(WOOD), 2 * sc, 0, 0));
      }
      if (p) { p.position.set(m.x, h, m.z); s.add(p); }
    }
    // the player's ship at anchor off the dock (or the windward side)
    const dock = (loc.blueprint.features || []).find((f) => f.type === 'dock');
    const a = dock ? Math.atan2(dock.dz, dock.dx) : rnd() * Math.PI * 2;
    const sh = shipObj();
    if (sh) {
      const sr = R * 1.22;
      sh.group.position.set(Math.cos(a) * sr, 0, Math.sin(a) * sr);
      sh.group.rotation.y = -a;
      sh.group.scale.setScalar(Math.max(1, R / 200));
      s.add(sh.group); I.ship = sh;
    }
    const c = new THREE.PerspectiveCamera(40, 1, 1, R * 14);
    I.scene = s; I.cam = c; I.rot = rot;
    aerialPose();
  }
  function aerialPose() {
    const el = 1.08;
    const fovMin = Math.min(I.cam.fov, (2 * Math.atan(Math.tan((I.cam.fov * Math.PI) / 360) * I.cam.aspect) * 180) / Math.PI);
    // Frame from the real layout extent (all coastlines), so ring islands sit tight and reefs stay in shot.
    let extent = R * 0.9;
    for (const poly of allCoastlines(loc)) for (const [x, z] of poly) extent = Math.max(extent, Math.hypot(x, z));
    const d = (extent * 1.16) / Math.sin((fovMin * Math.PI) / 360);
    I.pose = { pos: new THREE.Vector3(Math.sin(I.rot) * d * Math.cos(el), d * Math.sin(el), Math.cos(I.rot) * d * Math.cos(el)), look: new THREE.Vector3(0, 0, 0) };
    if (!I.fly && !I.dig) { I.cam.position.copy(I.pose.pos); I.cam.lookAt(I.pose.look); }
  }
  function digSite(x, z) {
    const h = Math.max(0, heightAt(loc, x, z));
    const g = new THREE.Group(); g.position.set(x, h, z);
    const mound = cone(2.8, 1.5, mat(pal.sand || '#e8d49a'), 0, 0.6, 0, 8); g.add(mound);
    const pit = mesh(new THREE.CircleGeometry(1, 9), mat('#5a3a1a'), 0, 0.08, 0); pit.rotation.x = -Math.PI / 2; pit.scale.setScalar(0.01); g.add(pit);
    const pile = cone(1.6, 1, mat(pal.sand || '#e8d49a'), 3.6, 0.3, 1, 7); pile.scale.setScalar(0.2); g.add(pile);
    const spade = new THREE.Group(); spade.position.set(-1.2, 3, 0.8); g.add(spade);
    const sp = VM.spade(); sp.scale.setScalar(1.15); sp.position.y = -0.3; spade.add(sp);
    spade.rotation.z = 0.3;
    const chest = chestMesh(); chest.position.y = -1.6; chest.rotation.set(0.22, 0.5, -0.14); chest.visible = false; g.add(chest);
    const glint = new THREE.PointLight('#ffd27a', 0, 10); glint.position.y = 1.5; g.add(glint);
    // set dressing around the dig: a sandy patch, a torch, rocks, tufts and a lone palm
    const patch = mesh(new THREE.CircleGeometry(6.5, 10), mat(pal.sand || '#e8d49a'), 0, 0.05, 0); patch.rotation.x = -Math.PI / 2; g.add(patch);
    const torch = new THREE.Group(); torch.position.set(3.4, 0, -2.2); g.add(torch);
    const tflame = new THREE.Group(); tflame.position.y = 3.3;
    tflame.add(cone(0.32, 0.9, glow('#ff7a1a'), 0, 0.3, 0, 5), cone(0.18, 0.6, glow('#fff3c0'), 0, 0.25, 0, 4));
    torch.add(cyl(0.08, 0.11, 3.2, mat(DWOOD), 0, 1.6, 0, 4), cyl(0.18, 0.14, 0.35, mat('#3a2a1a'), 0, 3.2, 0, 5), tflame);
    const tl = new THREE.PointLight('#ffae5a', 8, 14, 1.6); tl.position.y = 3.6; torch.add(tl);
    for (let i = 0; i < 7; i++) {
      const a = rnd() * Math.PI * 2, r = 5 + rnd() * 5;
      const o = i % 3 === 0 ? mossyBoulder(rnd, 0.6 + rnd() * 0.8, pal.rock, pal.foliage) : cone(0.35, 1.1, mat(i % 2 ? pal.grass : pal.foliage), 0, 0.5, 0, 3);
      o.position.set(Math.cos(a) * r, (o.position.y || 0) + Math.max(0, heightAt(loc, x + Math.cos(a) * r, z + Math.sin(a) * r)) - h, Math.sin(a) * r); g.add(o);
    }
    const lone = palmTree(rnd, 0.9, pal.foliage, pal.grass); lone.position.set(-5.5, 0, -4.5); g.add(lone);
    I.torch = { flame: tflame, light: tl };
    // a rattlesnake coiled on a rock between you and the hole, rearing as you walk up
    const dl = new Life({ scale: 0.35, ground: (qx, qz) => Math.max(0, heightAt(loc, qx, qz)), rnd });
    const toward = new THREE.Vector3(Math.sin(I.rot), 0, Math.cos(I.rot)), side = new THREE.Vector3(toward.z, 0, -toward.x);
    dl.snakeOnRock(x + toward.x * 6 + side.x * 3.5, z + toward.z * 6 + side.z * 3.5);
    for (let i = 0; i < 2; i++) dl.critter('crab', 'red', x - side.x * (4 + i * 2) + toward.x * 2, z - side.z * (4 + i * 2) + toward.z * 2, { roam: 6, tangent: { x: side.x, z: side.z } });
    dl.onRattle = () => api.onRattle?.();
    I.scene.add(dl.finish()); I.life = dl;
    I.scene.add(g);
    I.dig = { g, mound, pit, pile, spade, chest, glint, digs: 0, stroke: 0, unearth: 0, sand: [] };
    // fly the camera down to the site
    // approach from the side with the clearest sky line, so the camera never ends up inside a hill
    let best = null;
    for (let k = 0; k < 12; k++) {
      const a = I.rot + ((k % 2 ? 1 : -1) * Math.ceil(k / 2) * Math.PI) / 6;
      let top = -Infinity;
      for (let i = 1; i <= 8; i++) { const f = (i / 8) * 19; top = Math.max(top, heightAt(loc, x + Math.sin(a) * f, z + Math.cos(a) * f) - (h + (i / 8) * 9)); }
      if (!best || top < best.top - 0.5) best = { a, top };
    }
    const dir = new THREE.Vector3(Math.sin(best.a), 0, Math.cos(best.a));
    I.digY = h;
    I.fly = { t: 0, from: I.cam.position.clone(), fromLook: new THREE.Vector3(0, 0, 0), to: new THREE.Vector3(x, h, z).addScaledVector(dir, 17).setY(h + 9 + Math.max(0, best.top + 2)), look: new THREE.Vector3(x, h + 0.6, z) };
  }
  function updateIsland(t, dt) {
    I.sea.userData.update(t);
    I.island.userData.update?.(t, I.cam.position);
    I.life?.update(t, I.cam.position);
    I.ship?.update(t, { windStrength: 0.3, furl: 0 });
    if (I.ship) { I.ship.group.position.y = Math.sin(t * 0.9) * 0.6; I.ship.group.rotation.z = Math.sin(t * 0.7) * 0.03; }
    if (I.fly) {
      I.fly.t = Math.min(1, I.fly.t + dt / 1.2);
      const k = ease(I.fly.t);
      I.cam.position.lerpVectors(I.fly.from, I.fly.to, k);
      tmp.lerpVectors(I.fly.fromLook, I.fly.look, k); I.cam.lookAt(tmp);
    } else if (!I.dig) {
      // a slow drift so the island feels alive (raycasts follow it exactly)
      const a = Math.sin(t * 0.25) * 0.02;
      I.cam.position.copy(I.pose.pos).applyAxisAngle(THREE.Object3D.DEFAULT_UP, a);
      I.cam.lookAt(I.pose.look);
    }
    for (const r of I.rings) { r.rotation.z += dt; const k = 1 + Math.sin(t * 4) * 0.12; r.scale.set(k, k, k); }
    if (I.torch) { I.torch.flame.scale.set(1 + Math.sin(t * 13) * 0.12, 1 + Math.sin(t * 17) * 0.2, 1); I.torch.light.intensity = 7 + Math.sin(t * 19) * 2; }
    const d = I.dig;
    if (d) {
      if (d.stroke > 0) {
        d.stroke = Math.max(0, d.stroke - dt);
        const k = d.stroke / 0.35;
        d.spade.position.y = 3 - Math.sin(k * Math.PI) * 2.4;
        d.spade.rotation.z = 0.3 + Math.sin(k * Math.PI) * 0.5;
      }
      const prog = clamp(d.digs / Math.max(1, d.total || 5), 0, 1);
      d.mound.scale.set(1 - prog * 0.55, Math.max(0.05, 1 - prog * 0.95), 1 - prog * 0.55);
      d.pit.scale.setScalar(lerp(d.pit.scale.x, 0.2 + prog * 1.9, 0.2));
      d.pile.scale.setScalar(lerp(d.pile.scale.x, 0.2 + prog * 1.3, 0.2));
      if (d.unearth > 0) {
        d.chest.visible = true;
        d.unearth = Math.min(1, d.unearth + dt / 0.9);
        d.chest.position.y = lerp(-1.6, -0.35, ease(d.unearth));
        d.glint.intensity = 6 + Math.sin(t * 9) * 3;
        d.spade.visible = false;
      }
      for (let i = d.sand.length - 1; i >= 0; i--) {
        const p = d.sand[i];
        p.v.y -= 18 * dt; p.m.position.addScaledVector(p.v, dt); p.m.rotation.x += dt * 6;
        if ((p.life -= dt) <= 0 || p.m.position.y < 0) { d.g.remove(p.m); d.sand.splice(i, 1); }
      }
    }
  }

  // ═══════════════════════════ ARENA (first-person fight) ═══════════════════════════
  const A = { scene: null, cam: null, foes: new Map(), debris: [], puffs: [], anim: [], sea: null, ship: null, fire: null, vm: null };
  const shoreX = (z) => -11.5 + Math.sin(z * 0.035) * 2 + Math.sin(z * 0.11) * 0.8;
  const noise = (x, z) => Math.sin(x * 0.13 + 1.7) * Math.cos(z * 0.11) * 1.3 + Math.sin(x * 0.31 + z * 0.17) * 0.55 + Math.cos(x * 0.07 - z * 0.05) * 1.1;
  function groundY(x, z) {
    if (fort) {
      // the bastion sits on a rock shelf with open sea on every side
      const o = Math.max(Math.abs(x) - 23, -76 - z, z - 30);
      return o > 0 ? Math.max(-9, 0.6 - o * 0.45) : 0.6;
    }
    const sx = shoreX(z);
    if (x < sx) return Math.max(-9, 0.9 - (sx - x) * 0.24);
    const path = clamp((Math.abs(x) - 7) / 10, 0, 1);
    let y = 0.9 + Math.min(x - sx, 10) * 0.04;
    const dune = Math.max(0, x - 9);
    y += Math.min(dune * 0.22, 6 + dune * 0.08) + noise(x, z) * path;
    y += Math.max(0, -z - 70) * 0.3 * clamp((x - sx) / 20, 0, 1);
    if (volcanic) y += Math.max(0, -z - 140) * 0.2;
    return y;
  }
  function terrainColor(x, y, z, i) {
    const r = mulberry32(i * 2654435761)();
    if (fort) {
      if (Math.abs(x) < 21 && z > -72 && z < 28) return ((Math.floor(x / 4) + Math.floor(z / 4)) & 1) ? '#6e6a62' : '#7c776c';
      return y > 0.2 ? (r < 0.5 ? '#5c5850' : '#4c4844') : '#3a4a48';
    }
    if (volcanic) {
      if (y < 0.4) return '#3a3430';
      if (y < 2.4) return r < 0.5 ? '#4a403a' : '#433a34';
      return y > 14 ? '#2a2420' : r < 0.3 ? '#5a3a2a' : '#3a3230';
    }
    if (y < 0.35) return pal.shallows || '#c9b98a';
    if (y < 4.2) return r < 0.6 ? pal.sand : '#e2d2a2';
    if (y > 16) return pal.rock || '#8a8274';
    return r < 0.45 ? pal.foliage : pal.grass;
  }
  function buildArena() {
    const s = new THREE.Scene();
    const night = fort;
    const topC = night ? '#0c1f22' : sky.top, horC = night ? '#2f5a4e' : sky.horizon, fogC = night ? '#1e3a34' : sky.fog;
    s.background = new THREE.Color(horC);
    s.fog = new THREE.Fog(fogC, night ? 30 : 70, night ? 240 : 430);
    s.add(skyDome(topC, horC, 600));
    s.add(new THREE.HemisphereLight(night ? '#9affe0' : sky.ambient, night ? '#2a3a34' : '#3a3020', night ? 1.25 : 1.3));
    const sun = new THREE.DirectionalLight(night ? '#9affe0' : sky.sun, night ? 0.9 : 2.0); sun.position.set(-60, 90, 40); s.add(sun);

    // terrain
    const geo = new THREE.PlaneGeometry(520, 520, 96, 96); geo.rotateX(-Math.PI / 2); geo.translate(0, 0, -110);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, groundY(p.getX(i), p.getZ(i)));
    const tg = colorFaces(geo, (x, y, z, i) => terrainColor(x, y, z, i));
    s.add(new THREE.Mesh(tg, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })));

    // sea + foam + ship at anchor
    A.sea = ocean(900, 60, night ? '#123a3a' : sky.water_deep, 0.55, 0.9); A.sea.position.set(fort ? 0 : -300, 0, -100); s.add(A.sea);
    const foamPts = [];
    for (let z = -300; z <= 60; z += 5) foamPts.push(z);
    const fpos = [];
    for (let i = 0; i < foamPts.length - 1; i++) {
      const z0 = foamPts[i], z1 = foamPts[i + 1], x0 = shoreX(z0), x1 = shoreX(z1);
      fpos.push(x0 - 1.5, 0.25, z0, x1 - 1.5, 0.25, z1, x1 + 0.6, 0.25, z1, x0 - 1.5, 0.25, z0, x1 + 0.6, 0.25, z1, x0 + 0.6, 0.25, z0);
    }
    if (!fort) {
      const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.Float32BufferAttribute(fpos, 3)); fg.computeVertexNormals();
      const foam = new THREE.Mesh(fg, new THREE.MeshBasicMaterial({ color: '#f4fbff', transparent: true, opacity: 0.7, side: THREE.DoubleSide }));
      s.add(foam); A.foam = foam;
    }
    const sh = shipObj();
    if (sh) { sh.group.position.set(fort ? -70 : -40, 0, fort ? -150 : -118); sh.group.rotation.y = 1.1; s.add(sh.group); A.ship = sh; }

    // set dressing
    const props = new THREE.Group(); s.add(props);
    const at = (o, x, z, dy = 0) => { o.position.set(x, groundY(x, z) + dy, z); props.add(o); return o; };
    if (fort) buildFort(props, at);
    else if (volcanic) {
      for (let i = 0; i < 9; i++) {
        const cx = 11 + rnd() * 40, cz = -14 - rnd() * 120;
        const cl = new THREE.Group();
        for (let k = 0; k < 6; k++) cl.add(cyl(1.1, 1.2, 3 + rnd() * 7, mat(k % 2 ? '#2e2a28' : '#3a3532'), (rnd() - 0.5) * 4, 2, (rnd() - 0.5) * 4, 6));
        at(cl, cx, cz, -0.5);
      }
      for (let i = 0; i < 14; i++) {
        const crack = box(0.5, 0.15, 6 + rnd() * 9, glow(i % 2 ? '#ff5a14' : '#ffa21a'));
        crack.rotation.y = rnd() * Math.PI;
        at(crack, 6 + rnd() * 30, -14 - rnd() * 90, 0.05); A.anim.push({ lava: crack, ph: rnd() * 6 });
      }
      const vol = new THREE.Group();
      vol.add(cone(70, 85, mat('#3a2e2a'), 0, 42, 0, 9), cyl(14, 18, 4, glow('#ff6a1a'), 0, 84, 0, 9));
      at(vol, 34, -290, -4);
      A.embers = [];
      for (let i = 0; i < 40; i++) { const e = box(0.25, 0.25, 0.25, glow(i % 2 ? '#ffb347' : '#ff5a14')); e.position.set((rnd() - 0.5) * 80, rnd() * 30, -rnd() * 90); s.add(e); A.embers.push(e); }
      for (let i = 0; i < 7; i++) at(mossyBoulder(rnd, 1.5 + rnd() * 2.2, '#3a3230', '#4a403a'), 11 + rnd() * 14, -18 - rnd() * 70);
    } else {
      for (let i = 0; i < 10; i++) at(mossyBoulder(rnd, 1.2 + rnd() * 2.4, pal.rock, pal.foliage), 11 + rnd() * 16, -18 - rnd() * 90);
      for (let i = 0; i < 30; i++) { const tuft = cone(0.45, 1.3, mat(i % 2 ? pal.grass : pal.foliage), 0, 0.6, 0, 3); at(tuft, 6.5 + rnd() * 20, -4 - rnd() * 80); }
    }
    // region flora and wildlife (one merged, swaying mesh) — see engine/islandLife.js
    A.waterfalls = [];
    const life = new Life({ scale: 0.45, ground: groundY, rnd, okGround: (h) => h > 0.6 });
    life.onRattle = () => api.onRattle?.();
    A.life = life;
    const biome = fort ? 'fort' : biomeOf(loc);
    const inland = (fn, n, x0 = 10, xs = 28) => { for (let i = 0; i < n; i++) { const z = -10 - rnd() * 130; fn(x0 + rnd() * xs + Math.max(0, -z) * 0.04, z); } };
    const strand = (fn, n, z0 = -8) => { for (let i = 0; i < n; i++) { const z = z0 - rnd() * 70; fn(shoreX(z) + 1.2 + rnd() * 3, z); } };
    const P = (k, sc = 1) => (x, z) => life.plant(k, x, z, sc * (0.8 + rnd() * 0.5));
    if (biome === 'tropic') { inland(P('palm', 1.05), 14); inland(P('banana'), 6); inland(P('hibiscus'), 7, 7, 14); inland(P('fern'), 8, 7, 18); strand(P('shells'), 7); strand(P('palm'), 3, -45); life.plant('tidepool', shoreX(-22) + 3, -22); }
    else if (biome === 'jungle') { inland(P('canopy'), 9, 14, 30); inland(P('monstera'), 9, 8, 16); inland(P('fern'), 10, 7, 18); inland(P('mushrooms'), 6, 9, 10); life.plant('ruin', 30, -70); strand(P('palm'), 3, -45); }
    else if (biome === 'wilds') { inland(P('driftwood'), 8); inland(P('bramble'), 9, 8, 18); inland(P('crag'), 5, 14, 26); strand(P('oats'), 10); inland(P('oats'), 8, 7, 14); life.plant('murk', shoreX(-30) + 4, -30); }
    else if (biome === 'ash') { inland(P('obsidian'), 7, 14, 26); inland(P('embers'), 8, 7, 18); inland(P('fumarole'), 3, 12, 20); strand(P('ashdrift'), 6); inland(P('fissure'), 4, 7, 16); }
    else if (biome === 'frost') { inland(P('frostpine'), 9, 14, 28); inland(P('icecrystal'), 6, 8, 18); inland(P('snowdrift'), 6, 7, 20); strand(P('snowdrift'), 6); inland(P('frostberry'), 4, 8, 14); }
    if (!fort) {
      for (let i = 0; i < 4; i++) { const z = -8 - i * 7 - rnd() * 4; life.critter('crab', 'red', shoreX(z) + 1.4, z, { roam: 5, tangent: { x: 0, z: 1 } }); }
      life.snakeOnRock(5.6, -14);
      if (biome === 'frost') { for (let i = 0; i < 4; i++) life.critter('penguin', 'emperor', shoreX(-16 - i * 9) + 3, -16 - i * 9, { roam: 5 }); life.critter('seal', 'grey', shoreX(-30) + 2.5, -30, { roam: 2 }); }
      if (biome !== 'ash' && biome !== 'frost') {
        for (let i = 0; i < 3; i++) life.critter('chicken', rnd() < 0.08 ? 'gold' : i % 2 ? 'speckled' : 'white', 14 + rnd() * 8, -22 - rnd() * 20, { roam: 6 });
        life.critter('pig', rnd() < 0.3 ? 'boar' : rnd() < 0.5 ? 'spotted' : 'pink', 22 + rnd() * 6, -40 - rnd() * 12, { roam: 8 });
        if (biome === 'tropic' || biome === 'jungle') life.flock(['scarlet', 'bluegold', 'green'][Math.floor(rnd() * 3)], 3, 0, -60, 34, 26);
        const fl = []; const tot = biome === 'jungle' ? stoneIdol(rnd, 0.55, fl) : totemPole(rnd, 0.55, fl);
        life.prop(tot, 15, -48, Math.PI - 0.4); fl.forEach((f) => life.addFlame(f));
        const camp = []; life.prop(pirateCamp(rnd, 0.6, camp), 21, -36, Math.PI * 0.8); camp.forEach((f) => life.addFlame(f));
      }
      life.prop(paintedBoulder(rnd, 0.5), 10.5, -31, Math.PI - 0.3, -0.8);
    }
    life.flock('gull', 3, -30, -90, 50, 30);
    s.add(life.finish());
    // today's glinting wash-up, half buried just above the surf line
    if (washup && !fort) {
      const wz = -21, wx = shoreX(wz) + 3.4, w = washupMesh(washup.kind, 0.75);
      w.position.add(new THREE.Vector3(wx, groundY(wx, wz), wz)); s.add(w);
      const g = glint(3.2); g.position.set(wx, groundY(wx, wz) + 1.6, wz); g.userData.ph = 0.4; s.add(g); life.glints.push(g);
      A.wash = { mesh: w, glint: g, pos: new THREE.Vector3(wx, groundY(wx, wz) + 0.6, wz) };
    }
    // landmark from this island's blueprint (sea arch, ruined battlements, beached galleon...)
    const LM = ['sea_arch', 'stone_arch', 'ruined_battlement', 'beached_galleon', 'shipwreck_debris', 'skull_rock', 'lookout', 'fort_battlement', 'collapsed_tower', 'giant_skull', 'lantern_tower', 'skull_tower', 'ruins'];
    const feats = (loc.blueprint.features || []).filter((f) => LM.includes(f.type));
    if (!feats.length && !volcanic) feats.push({ type: 'sea_arch' });
    if (!feats.some((f) => f.type === 'beached_galleon' || f.type === 'shipwreck_debris') && !fort) feats.push({ type: 'shipwreck_debris' });
    const spots = { water: [[-62, -175], [-95, -265]], land: [[32, -165], [-2, -190], [50, -235]] };
    for (const f of feats.slice(0, 3)) {
      const prop = featureProp(loc, f);
      const inWater = f.type === 'sea_arch' || f.type === 'shipwreck_debris' || f.type === 'beached_galleon';
      const [x, z] = (inWater ? spots.water : spots.land).shift() || [80, -200];
      if (f.type === 'beached_galleon' || f.type === 'shipwreck_debris') { prop.position.set(shoreX(-80) - 5, -1, -80); prop.scale.setScalar(0.32); prop.rotation.y = 0.4; props.add(prop); continue; }
      prop.position.set(x, inWater ? -6 : groundY(x, z), z);
      prop.scale.setScalar(inWater ? 0.9 : 0.6);
      prop.rotation.y = rnd() * Math.PI;
      props.add(prop);
      if (prop.userData.water) A.waterfalls.push(prop);
    }
    // campfire
    A.fire = campfire(fort ? '#7dffd8' : '#ffd27a');
    at(A.fire, fort ? 9 : -7.5, fort ? -26 : -28);

    // camera + viewmodel
    const c = new THREE.PerspectiveCamera(70, 1, 0.05, 900);
    c.position.set(0, groundY(0, 2) + 3.1, 2);
    // a few degrees to port so the surf, your ship and the sea landmarks share the frame
    c.lookAt(-2.6, groundY(0, -30) + 1.6, -30);
    A.baseQuat = c.quaternion.clone();
    A.basePos = c.position.clone();
    s.add(c);
    A.vm = buildViewmodel(c);
    const muzzle = new THREE.PointLight('#ffd27a', 0, 14, 1.4); c.add(muzzle); A.muzzleLight = muzzle;
    A.foeLight = new THREE.PointLight('#7dffd8', 0, 18, 1.4); s.add(A.foeLight);
    A.scene = s; A.cam = c; A.shake = 0; A.hitStop = 0; A.kick = 0;
  }
  function buildFort(props, at) {
    const wallM = mat('#8f887a'), dark = mat('#5c5850');
    const wall = (x0, z0, x1, z1, h) => {
      const len = Math.hypot(x1 - x0, z1 - z0), g = new THREE.Group();
      g.add(box(len, h, 3, wallM, 0, h / 2, 0));
      for (let i = -len / 2 + 1.5; i < len / 2; i += 3.2) g.add(box(1.6, 1.4, 3.2, dark, i, h + 0.7, 0));
      g.position.set((x0 + x1) / 2, 0.4, (z0 + z1) / 2); g.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
      props.add(g);
    };
    wall(23, 20, 23, -74, 9); wall(-23, -20, -23, -74, 4.5); wall(-23, 20, -23, 2, 3.5);
    wall(-23, -74, -6, -74, 10); wall(6, -74, 23, -74, 10);
    const gate = new THREE.Group();
    gate.add(box(3, 13, 4, wallM, -6, 6.5, 0), box(3, 13, 4, wallM, 6, 6.5, 0), box(15, 3, 4, wallM, 0, 13, 0));
    gate.add(box(9, 9, 0.6, mat('#2a2018'), 0, 4.5, -1));
    at(gate, 0, -74);
    for (const [x, z] of [[23, -74], [-23, -74], [23, 20]]) {
      const t = new THREE.Group();
      t.add(cyl(4, 4.5, 16, wallM, 0, 8, 0, 8));
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; t.add(box(1.4, 1.6, 1.4, dark, Math.cos(a) * 3.8, 16.8, Math.sin(a) * 3.8)); }
      at(t, x, z);
    }
    for (const [x, z] of [[-18, -10], [18, -30], [-18, -50], [18, -60], [16, 0]]) {
      const post = new THREE.Group();
      post.add(cyl(0.2, 0.25, 5, mat(DWOOD), 0, 2.5, 0, 4), box(0.9, 1.1, 0.9, glow('#7dffd8', 0.9), 0, 5.4, 0), box(1.1, 0.2, 1.1, mat(DWOOD), 0, 6.05, 0));
      at(post, x, z);
    }
    for (let i = 0; i < 6; i++) at(box(1.6, 1.4, 1.6, mat(i % 2 ? '#7a5634' : '#5a3a20')), 14 + rnd() * 6, -20 - rnd() * 40).rotation.y = rnd();
    for (let i = 0; i < 4; i++) { const cn = new THREE.Group(); cn.add(cyl(0.45, 0.6, 4, mat('#2a2a2e'), 0, 0, 0, 7).rotateX(Math.PI / 2 - 0.1), box(1.6, 0.7, 2.2, mat(WOOD), 0, -0.6, 0.6)); cn.rotation.y = -Math.PI / 2; at(cn, 20, -10 - i * 15, 1.2); }
  }

  // ───── skeleton & phantom models ─────
  const EYE = { skeleton: '#ff5a2a', gold_skeleton: '#ffd24a', skeleton_captain: '#ff2a1a', phantom: '#b4ffe8', lantern_warden: '#ffffff' };
  const CLOTH = ['#9e1b16', '#2a4a7a', '#3a6a3a', '#5a2a6a', '#b0702a'];
  function buildFoe(f) {
    const ghostly = f.type === 'phantom' || f.type === 'lantern_warden';
    const gold = f.type === 'gold_skeleton';
    const bone = new THREE.MeshLambertMaterial({
      color: f.color, flatShading: true,
      emissive: new THREE.Color(ghostly ? f.color : gold ? '#5a4410' : '#000000'), emissiveIntensity: ghostly ? 0.7 : 1,
      transparent: ghostly, opacity: ghostly ? 0.5 : 1, depthWrite: !ghostly,
    });
    const dark = ghostly ? new THREE.MeshBasicMaterial({ color: '#0a3a30', transparent: true, opacity: 0.6 }) : mat('#1a1410');
    const eyeM = new THREE.MeshBasicMaterial({ color: EYE[f.type] || '#ff5a2a' });
    const cloth = ghostly ? new THREE.MeshLambertMaterial({ color: '#2a8a6a', emissive: new THREE.Color('#1a6a50'), transparent: true, opacity: 0.45, flatShading: true, depthWrite: false })
      : mat(CLOTH[Math.floor(rnd() * CLOTH.length)]);
    const root = new THREE.Group();
    const body = new THREE.Group(); root.add(body);
    const S = f.boss ? 1.35 : 1;
    body.scale.setScalar(S);
    // legs
    const hips = new THREE.Group(); hips.position.y = 1.62; body.add(hips);
    hips.add(box(0.78, 0.24, 0.4, bone, 0, 0, 0));
    const leg = (side) => {
      const hip = new THREE.Group(); hip.position.set(side * 0.26, -0.08, 0); hips.add(hip);
      hip.add(box(0.15, 0.78, 0.15, bone, 0, -0.39, 0), ball(0.1, bone, 0, -0.78, 0));
      const knee = new THREE.Group(); knee.position.y = -0.78; hip.add(knee);
      knee.add(box(0.13, 0.74, 0.13, bone, 0, -0.37, 0), box(0.22, 0.1, 0.42, bone, 0, -0.77, 0.1));
      return { hip, knee };
    };
    const L = leg(1), Rl = leg(-1);
    // torso
    const torso = new THREE.Group(); torso.position.y = 1.62; body.add(torso);
    torso.add(cyl(0.07, 0.07, 0.78, bone, 0, 0.38, 0, 5));
    for (let i = 0; i < 4; i++) {
      const g = new THREE.TorusGeometry(0.36 - Math.abs(i - 1.5) * 0.04, 0.045, 3, 9, Math.PI * 1.5);
      g.rotateZ(-Math.PI / 4); g.rotateX(Math.PI / 2);
      torso.add(mesh(g, bone, 0, 0.45 + i * 0.15, 0));
    }
    torso.add(box(0.08, 0.46, 0.06, bone, 0, 0.68, 0.36), box(0.95, 0.09, 0.12, bone, 0, 1.08, 0));
    if (f.type === 'skeleton_captain') {
      const coat = mat('#5a1410');
      torso.add(box(0.22, 1.25, 0.5, coat, 0.38, 0.5, 0), box(0.22, 1.25, 0.5, coat, -0.38, 0.5, 0), box(0.95, 1.1, 0.12, coat, 0, 0.55, -0.26));
      torso.add(box(0.3, 0.08, 0.3, mat(BRASS), 0.5, 1.14, 0), box(0.3, 0.08, 0.3, mat(BRASS), -0.5, 1.14, 0), box(0.9, 0.12, 0.46, mat('#2a1a10'), 0, 0.02, 0));
    } else if (!ghostly) {
      torso.add(box(0.86, 0.16, 0.44, cloth, 0, 0.06, 0)); // sash
    } else {
      const cloak = mesh(new THREE.ConeGeometry(0.75, 2.1, 7, 1, true), cloth, 0, -0.2, 0); torso.add(cloak);
    }
    const arm = (side) => {
      const sh = new THREE.Group(); sh.position.set(side * 0.5, 1.06, 0); torso.add(sh);
      sh.add(ball(0.1, bone, 0, 0, 0), box(0.13, 0.66, 0.13, bone, 0, -0.33, 0));
      const el = new THREE.Group(); el.position.y = -0.66; sh.add(el);
      el.add(box(0.11, 0.6, 0.11, bone, 0, -0.3, 0));
      const hand = new THREE.Group(); hand.position.y = -0.62; el.add(hand);
      hand.add(box(0.15, 0.16, 0.13, bone, 0, -0.03, 0));
      return { sh, el, hand };
    };
    const RA = arm(-1), LA = arm(1);
    // weapon in the right hand: cutlass, or a flintlock for some deckhands
    const gun = !f.boss && !ghostly && rnd() < 0.35;
    const wpn = new THREE.Group(); wpn.position.y = -0.08; RA.hand.add(wpn);
    if (gun) {
      wpn.add(box(0.1, 0.24, 0.12, mat(WOOD), 0, 0, 0), cyl(0.045, 0.055, 0.6, mat(STEEL), 0, -0.12, 0.3, 6).rotateX(Math.PI / 2), box(0.06, 0.1, 0.06, mat(BRASS), 0, 0.08, -0.04));
      wpn.userData.muzzle = new THREE.Vector3(0, -0.12, 0.62);
    } else {
      wpn.add(box(0.06, 0.2, 0.06, mat(WOOD), 0, 0.02, 0), box(0.3, 0.05, 0.1, mat(BRASS), 0, -0.1, 0));
      for (let i = 0; i < 5; i++) { const sg = box(0.04, 0.12, 0.26, mat(ghostly ? '#bfffee' : STEEL), 0, -0.1 - i * i * 0.012, 0.16 + i * 0.24); sg.rotation.x = -i * 0.07; wpn.add(sg); }
    }
    wpn.rotation.x = -0.25;
    // head
    torso.add(cyl(0.06, 0.06, 0.3, bone, 0, 1.2, 0, 4));
    const head = new THREE.Group(); head.position.y = 1.34; torso.add(head);
    head.add(box(0.52, 0.46, 0.5, bone, 0, 0.22, 0), box(0.42, 0.14, 0.36, bone, 0, -0.06, 0.05));
    const jaw = new THREE.Group(); jaw.position.set(0, -0.1, -0.12); head.add(jaw);
    jaw.add(box(0.38, 0.1, 0.38, bone, 0, -0.04, 0.16));
    for (let i = -2; i <= 2; i++) head.add(box(0.05, 0.06, 0.03, mat('#f4eedc'), i * 0.07, -0.13, 0.24));
    head.add(box(0.14, 0.13, 0.04, dark, 0.12, 0.22, 0.24), box(0.14, 0.13, 0.04, dark, -0.12, 0.22, 0.24), box(0.06, 0.08, 0.03, dark, 0, 0.1, 0.25));
    const eyes = new THREE.Group(); head.add(eyes);
    eyes.add(box(0.07, 0.07, 0.03, eyeM, 0.12, 0.22, 0.27), box(0.07, 0.07, 0.03, eyeM, -0.12, 0.22, 0.27));
    if (f.type === 'skeleton_captain') {
      const hat = new THREE.Group(); hat.position.y = 0.5; head.add(hat);
      const tri = cone(0.62, 0.32, mat('#1e1610'), 0, 0.12, 0, 3); tri.rotation.y = Math.PI; hat.add(tri);
      hat.add(cyl(0.34, 0.36, 0.22, mat('#1e1610'), 0, 0.12, 0, 6), box(0.5, 0.04, 0.04, mat(BRASS), 0, 0.02, 0.3));
      const feather = box(0.05, 0.05, 0.6, mat('#e9e0c4'), 0.25, 0.28, -0.1); feather.rotation.set(0.5, 0.3, 0); hat.add(feather);
    } else if (f.type === 'lantern_warden') {
      head.add(mesh(new THREE.ConeGeometry(0.42, 0.75, 6, 1, true), cloth, 0, 0.42, -0.04));
    } else if (!ghostly) {
      head.add(box(0.56, 0.14, 0.54, cloth, 0, 0.4, 0));
      const tail = box(0.08, 0.24, 0.05, cloth, 0.06, 0.28, -0.3); tail.rotation.z = 0.4; head.add(tail);
    }
    // lantern for the warden (lights the courtyard green)
    if (f.type === 'lantern_warden') {
      const lan = new THREE.Group(); lan.position.y = -0.2; LA.hand.add(lan);
      lan.add(cyl(0.02, 0.02, 0.2, mat(DWOOD), 0, 0, 0, 3), box(0.3, 0.38, 0.3, glow('#7dffd8', 0.85), 0, -0.3, 0), box(0.36, 0.05, 0.36, mat(DWOOD), 0, -0.1, 0), box(0.36, 0.05, 0.36, mat(DWOOD), 0, -0.5, 0));
      root.userData.lantern = lan;
    }
    // health bar
    const bar = new THREE.Group(); bar.position.y = 4.15 * S; root.add(bar);
    const bg = box(1.3, 0.14, 0.02, new THREE.MeshBasicMaterial({ color: '#1a0a04' })); bg.userData.bar = true; bar.add(bg);
    const fg = box(1.24, 0.09, 0.03, new THREE.MeshBasicMaterial({ color: ghostly ? '#7dffd8' : '#e04030' }), 0, 0, 0.01); fg.userData.bar = true; bar.add(fg);
    const v = { root, body, hips, torso, head, jaw, eyes, L, R: Rl, RA, LA, wpn, gun, bone, eyeM, bar, barFg: fg, ghostly, S, walk: rnd() * 6, rise: 0, swing: 0, lastAtk: f.atk, flash: 0, dead: false };
    root.traverse((m) => { m.userData.foeId = f.id; });
    return v;
  }
  const laneX = (f) => (f.lane - 1) * (0.85 + clamp(f.dist, 0, 1) * 4.4);
  const distZ = (f) => -(4.2 + clamp(f.dist, 0, 1) * 44);
  function syncFoes(foes, dt, now, phased) {
    const seen = new Set();
    const fdt = A.hitStop > 0 ? 0 : dt;
    let warden = null;
    for (const f of foes) {
      seen.add(f.id);
      let v = A.foes.get(f.id);
      if (!v && f.hp > 0) { v = buildFoe(f); A.foes.set(f.id, v); A.scene.add(v.root); }
      if (!v || v.dead) continue;
      if (f.hp <= 0) { shatter(v, f); continue; }
      const x = laneX(f), z = distZ(f), gy = groundY(x, z);
      v.rise = Math.min(1, v.rise + fdt / (v.ghostly ? 0.6 : 0.9));
      v.root.position.set(x, gy - (v.ghostly ? 0 : (1 - ease(v.rise)) * 4.2 * v.S) + (v.ghostly ? 0.25 + Math.sin(now / 400 + v.walk) * 0.15 : 0), z);
      v.root.rotation.y = Math.atan2(A.cam.position.x - x, A.cam.position.z - z);
      const near = f.dist <= 0.06;
      const tele = near && f.atk < 0.6;
      if (near && f.atk > v.lastAtk + 0.25) { v.swing = 0.22; if (v.gun) gunFlash(v); }
      v.lastAtk = f.atk;
      // legs
      if (!near) {
        v.walk += fdt * (4 + f.speed * 40);
        const s = Math.sin(v.walk);
        v.L.hip.rotation.x = s * 0.55; v.R.hip.rotation.x = -s * 0.55;
        v.L.knee.rotation.x = Math.max(0, -s) * 0.8; v.R.knee.rotation.x = Math.max(0, s) * 0.8;
        v.body.position.y = Math.abs(Math.cos(v.walk)) * 0.08;
        v.LA.sh.rotation.x = -s * 0.5;
      } else {
        v.L.hip.rotation.x = lerp(v.L.hip.rotation.x, -0.35, 0.2); v.R.hip.rotation.x = lerp(v.R.hip.rotation.x, 0.3, 0.2);
        v.L.knee.rotation.x = lerp(v.L.knee.rotation.x, 0.3, 0.2); v.R.knee.rotation.x = lerp(v.R.knee.rotation.x, 0.15, 0.2);
        v.LA.sh.rotation.x = lerp(v.LA.sh.rotation.x, -0.6, 0.2);
      }
      // weapon arm: ready, telegraph (raised high / pistol levelled), strike
      let armX = -0.75, elX = -0.6, lean = 0;
      if (v.gun) { armX = near ? -1.45 : -0.5; elX = near ? -0.1 : -0.4; }
      if (tele) {
        if (v.gun) { armX = -1.58 + Math.sin(now / 30) * 0.04; elX = 0; } else { armX = -2.8; elX = -0.5; lean = -0.15; }
      }
      if (v.swing > 0) {
        v.swing = Math.max(0, v.swing - fdt);
        const k = 1 - v.swing / 0.22;
        if (v.gun) { armX = -1.58 - Math.sin(k * Math.PI) * 0.5; } else { armX = lerp(-2.8, -0.4, ease(k)); elX = lerp(-0.5, -0.1, k); lean = lerp(-0.15, 0.3, k); }
      }
      v.RA.sh.rotation.x = lerp(v.RA.sh.rotation.x, armX, v.swing > 0 ? 0.7 : 0.22);
      v.RA.el.rotation.x = lerp(v.RA.el.rotation.x, elX, 0.3);
      v.torso.rotation.x = lerp(v.torso.rotation.x, lean, 0.25);
      v.jaw.rotation.x = tele ? 0.45 : Math.max(0, Math.sin(now / 160 + v.walk)) * 0.18;
      v.eyes.scale.setScalar(tele ? 1.7 + Math.sin(now / 40) * 0.3 : 1);
      v.head.rotation.z = Math.sin(now / 500 + v.walk) * 0.08;
      // hit flash / phasing
      if (f.flash > 0) v.flash = 0.18;
      v.flash = Math.max(0, v.flash - dt);
      v.bone.emissive.set(v.flash > 0 ? '#ff5a3a' : v.ghostly ? f.color : f.type === 'gold_skeleton' ? '#5a4410' : '#000000');
      const ph = phased(f, now);
      if (v.ghostly) v.bone.opacity = ph ? 0.12 + Math.random() * 0.08 : 0.5;
      // bar
      v.barFg.scale.x = Math.max(0.001, f.hp / f.max); v.barFg.position.x = -0.62 * (1 - v.barFg.scale.x);
      v.bar.quaternion.copy(v.root.quaternion).invert().multiply(A.cam.quaternion);
      if (v.root.userData.lantern) warden = v.root.userData.lantern;
    }
    for (const [id, v] of A.foes) if (!seen.has(id) && !v.dead) { A.scene.remove(v.root); A.foes.delete(id); }
    if (warden) { warden.getWorldPosition(A.foeLight.position); A.foeLight.intensity = 14 + Math.sin(now / 90) * 4; } else A.foeLight.intensity = 0;
  }
  function gunFlash(v) {
    const p = v.wpn.localToWorld(v.wpn.userData.muzzle.clone());
    for (let i = 0; i < 4; i++) puff(p, new THREE.Vector3((Math.random() - 0.5) * 0.6, 0.6, 0.6), '#b8b0a4');
    const fl = ball(0.25, glow('#ffd27a'), p.x, p.y, p.z); A.scene.add(fl);
    A.debris.push({ m: fl, v: new THREE.Vector3(), w: new THREE.Vector3(), life: 0.07, spark: true });
  }
  function shatter(v, f) {
    v.dead = true;
    v.root.updateMatrixWorld(true);
    const parts = [];
    v.root.traverse((m) => { if (m.isMesh && !m.userData.bar) parts.push(m); });
    const away = new THREE.Vector3().subVectors(v.root.position, A.cam.position).setY(0).normalize();
    v.bone.transparent = true; v.bone.depthWrite = !v.ghostly;
    for (const m of parts) {
      const c = new THREE.Mesh(m.geometry, m.material);
      m.matrixWorld.decompose(c.position, c.quaternion, c.scale);
      A.scene.add(c);
      const sp = v.ghostly ? 2 : 5;
      A.debris.push({
        m: c, life: v.ghostly ? 1.0 : 2.4, ghost: v.ghostly, mat: v.bone,
        v: new THREE.Vector3((Math.random() - 0.5) * sp + away.x * 3, v.ghostly ? 1.5 + Math.random() * 2 : 3 + Math.random() * 5, (Math.random() - 0.5) * sp + away.z * 3),
        w: new THREE.Vector3((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12),
      });
    }
    if (v.ghostly) for (let i = 0; i < 14; i++) {
      const w = ball(0.12 + Math.random() * 0.15, glow('#9affe0', 0.8), v.root.position.x + (Math.random() - 0.5) * 1.5, v.root.position.y + 0.5 + Math.random() * 3, v.root.position.z + (Math.random() - 0.5) * 1.5);
      A.scene.add(w);
      A.debris.push({ m: w, v: new THREE.Vector3((Math.random() - 0.5) * 1.5, 2 + Math.random() * 3, (Math.random() - 0.5) * 1.5), w: new THREE.Vector3(), life: 1.4, wisp: true });
    }
    A.scene.remove(v.root);
    A.hitStop = 0.09; A.shake = Math.max(A.shake, 0.12);
  }
  function puff(p, vel, color = '#d8d2c8') {
    const m = ball(0.09 + Math.random() * 0.05, new THREE.MeshLambertMaterial({ color, transparent: true, opacity: 0.5, flatShading: true, depthWrite: false, emissive: new THREE.Color('#5a5650') }), p.x + (Math.random() - 0.5) * 0.3, p.y + (Math.random() - 0.5) * 0.2, p.z + (Math.random() - 0.5) * 0.3);
    A.scene.add(m);
    A.puffs.push({ m, v: vel, life: 1.1, max: 1.1 });
  }
  function updateDebris(dt) {
    for (let i = A.debris.length - 1; i >= 0; i--) {
      const d = A.debris[i];
      d.life -= dt;
      if (!d.spark) {
        if (!d.wisp) d.v.y -= (d.ghost ? 2 : 20) * dt;
        d.m.position.addScaledVector(d.v, dt);
        d.m.rotation.x += d.w.x * dt; d.m.rotation.y += d.w.y * dt; d.m.rotation.z += d.w.z * dt;
        if (!d.ghost && !d.wisp) {
          const gy = groundY(d.m.position.x, d.m.position.z) + 0.06;
          if (d.m.position.y < gy) { d.m.position.y = gy; d.v.y *= -0.35; d.v.x *= 0.55; d.v.z *= 0.55; d.w.multiplyScalar(0.5); }
        }
        if (d.wisp) d.m.scale.setScalar(Math.max(0.01, d.life / 1.4));
        if (d.mat && d.life < 0.6) d.mat.opacity = Math.max(0, d.life / 0.6) * (d.ghost ? 0.5 : 1);
      }
      if (d.life <= 0) { A.scene.remove(d.m); A.debris.splice(i, 1); }
    }
    for (let i = A.puffs.length - 1; i >= 0; i--) {
      const p = A.puffs[i];
      p.life -= dt;
      p.m.position.addScaledVector(p.v, dt); p.v.multiplyScalar(0.97); p.v.y += 0.3 * dt;
      const k = 1 - p.life / p.max;
      p.m.scale.setScalar(0.7 + k * 2.4);
      p.m.material.opacity = 0.45 * (1 - k) * Math.min(1, p.m.position.distanceTo(A.cam.position) / 3);
      if (p.life <= 0) { A.scene.remove(p.m); p.m.material.dispose(); A.puffs.splice(i, 1); }
    }
  }

  // ───── first-person weapon viewmodel ─────
  function buildViewmodel(c) {
    const root = new THREE.Group(); root.position.set(0.42, -0.44, -0.85); c.add(root);
    const W = {};
    W.cutlass = VM.cutlass();
    W.flintlock = VM.flintlock();
    W.longsight = VM.longsight();
    W.blunderbuss = VM.blunderbuss();
    for (const k of Object.keys(W)) { W[k].visible = false; root.add(W[k]); }
    // slash arc
    const arc = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.5, 18, 1, 0, 2.3), new THREE.MeshBasicMaterial({ color: '#e8f6ff', transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    arc.position.set(0, -0.2, -2.2); c.add(arc);
    // muzzle flash
    const flash = new THREE.Group();
    flash.add(cone(0.09, 0.42, glow('#ffb347'), 0, 0, -0.21, 6).rotateX(-Math.PI / 2), ball(0.08, glow('#fff3c0'), 0, 0, 0));
    flash.visible = false; root.add(flash);
    return { root, W, arc, flash, weapon: 'cutlass', t: 0, swing: 0, kick: 0, flashT: 0, swap: 0, block: 0, blocking: false };
  }
  function setWeapon(w) {
    const v = A.vm; if (!v) return;
    if (v.weapon !== w) v.swap = 0.25;
    v.weapon = w;
    for (const [k, g] of Object.entries(v.W)) g.visible = k === w;
  }
  function updateViewmodel(t, dt) {
    const v = A.vm;
    v.t += dt;
    const bob = Math.sin(v.t * 2) * 0.012;
    // anchor the weapon to the lower-right of whatever frame we have (portrait phones are narrow)
    const halfW = 0.85 * Math.tan((70 * Math.PI) / 360) * A.cam.aspect, halfH = 0.85 * Math.tan((70 * Math.PI) / 360);
    const bx = Math.min(0.42, halfW * 0.62), by = -Math.min(0.44, halfH * 0.62);
    let px = bx, py = by + bob, pz = -0.85, rx = 0, ry = 0, rz = 0;
    if (v.swap > 0) { v.swap = Math.max(0, v.swap - dt); py -= Math.sin((v.swap / 0.25) * Math.PI) * 0.35; }
    if (v.swing > 0) {
      v.swing = Math.max(0, v.swing - dt);
      const k = 1 - v.swing / 0.26;
      rz = lerp(0.9, -1.4, ease(k)); rx = -Math.sin(k * Math.PI) * 0.6; px = lerp(bx + 0.08, -bx * 0.4, ease(k)); py += Math.sin(k * Math.PI) * 0.15;
      v.arc.material.opacity = Math.sin(k * Math.PI) * 0.85;
      v.arc.rotation.z = lerp(0.8, -1.0, k);
    } else v.arc.material.opacity = 0;
    if (v.kick > 0) { v.kick = Math.max(0, v.kick - dt); const k = v.kick / 0.3; pz += k * 0.22; rx += k * 0.45; }
    v.blocking = A.block;
    v.block = lerp(v.block, v.blocking ? 1 : 0, 0.3);
    // Block is a cutlass parry: whatever is drawn, the blade comes up across the body
    const parry = v.block > 0.02;
    for (const [k, g] of Object.entries(v.W)) g.visible = parry ? k === 'cutlass' : k === v.weapon;
    if (parry) { const b = ease(v.block); px = lerp(px, bx * 0.25, b); py = lerp(py, by * 0.55, b); rz += b * 1.25; rx += b * 0.25; }
    v.root.position.set(px, py, pz);
    v.root.scale.setScalar(clamp(halfW / 0.42, 0.55, 1));
    v.root.rotation.set(rx, ry, rz);
    const scoped = v.weapon === 'longsight' && !v.blocking;
    v.root.visible = !scoped || v.kick > 0;
    A.cam.fov = lerp(A.cam.fov, scoped ? 36 : 70, 0.15);
    A.cam.updateProjectionMatrix();
    if (v.flashT > 0) { v.flashT -= dt; v.flash.visible = true; v.flash.scale.setScalar(0.8 + Math.random() * 0.8); v.flash.rotation.z = Math.random() * 6; A.muzzleLight.intensity = 30 * Math.max(0, v.flashT / 0.07); } else { v.flash.visible = false; A.muzzleLight.intensity = 0; }
  }
  function fire(weapon, target) {
    const v = A.vm;
    setWeapon(weapon);
    if (weapon === 'cutlass') { v.swing = 0.26; A.shake = Math.max(A.shake, 0.04); }
    else {
      v.kick = 0.3; v.flashT = 0.07;
      const g = v.W[weapon];
      v.flash.position.copy(g.userData.muzzle);
      A.kick = weapon === 'blunderbuss' ? 0.07 : weapon === 'longsight' ? 0.05 : 0.03;
      A.shake = Math.max(A.shake, weapon === 'blunderbuss' ? 0.14 : 0.06);
      v.root.updateMatrixWorld(true);
      const mp = g.localToWorld(g.userData.muzzle.clone());
      const fwd = new THREE.Vector3(); A.cam.getWorldDirection(fwd);
      mp.addScaledVector(fwd, 1.4);
      for (let i = 0; i < (weapon === 'blunderbuss' ? 7 : 4); i++) puff(mp, fwd.clone().multiplyScalar(2.2 + Math.random() * 1.5).add(new THREE.Vector3((Math.random() - 0.5) * 0.5, 0.3 + Math.random() * 0.3, (Math.random() - 0.5) * 0.5)));
    }
    if (target) {
      A.hitStop = 0.07;
      const fv = A.foes.get(target.id);
      if (fv) {
        const p = new THREE.Vector3(); fv.torso.getWorldPosition(p); p.y += 0.8 * fv.S;
        for (let i = 0; i < 6; i++) {
          const ch = box(0.1, 0.1, 0.1, fv.ghostly ? glow('#9affe0') : mat('#f4eedc'), p.x, p.y, p.z); A.scene.add(ch);
          A.debris.push({ m: ch, life: 0.6, v: new THREE.Vector3((Math.random() - 0.5) * 6, 2 + Math.random() * 4, (Math.random() - 0.5) * 6), w: new THREE.Vector3(9, 7, 5) });
        }
      }
    }
  }
  function playerHit(blocked) {
    A.shake = Math.max(A.shake, blocked ? 0.08 : 0.3);
    if (blocked) {
      const p = A.vm.W.cutlass.localToWorld(new THREE.Vector3(0, 0.36, 0));
      for (let i = 0; i < 8; i++) { const s = box(0.04, 0.04, 0.04, glow('#ffd27a'), p.x, p.y, p.z); A.scene.add(s); A.debris.push({ m: s, life: 0.35, v: new THREE.Vector3((Math.random() - 0.5) * 5, Math.random() * 4, (Math.random() - 0.5) * 5), w: new THREE.Vector3(), ghost: true }); }
    }
  }
  function updateArena(t, dt, st, phased) {
    A.sea.userData.update(t);
    if (A.foam) { A.foam.position.x = Math.sin(t * 0.8) * 1.4; A.foam.material.opacity = 0.45 + Math.sin(t * 0.8 + 1) * 0.25; }
    if (A.ship) { A.ship.update(t, { windStrength: 0.25, furl: 0 }); A.ship.group.position.y = Math.sin(t * 0.8) * 0.35; A.ship.group.rotation.z = Math.sin(t * 0.6) * 0.04; }
    A.scene.traverse((o) => { if (o.userData.sway) o.userData.sway.rotation.z = Math.sin(t * 1.1 + o.userData.phase) * 0.06; });
    A.life?.update(t, A.cam.position);
    const f = A.fire; f.userData.flame.scale.set(1 + Math.sin(t * 13) * 0.1, 1 + Math.sin(t * 17) * 0.18, 1); f.userData.light.intensity = 16 + Math.sin(t * 23) * 4 + Math.sin(t * 7) * 3;
    for (const a of A.anim) if (a.lava) a.lava.material.color.setHSL(0.05 + Math.sin(t * 2 + a.ph) * 0.02, 1, 0.5 + Math.sin(t * 3 + a.ph) * 0.08);
    for (const wf of A.waterfalls) {
      const u = wf.userData.water;
      u.tex.offset.y = -((t * 0.5) % 1);
      u.pool.scale.setScalar(1 + Math.sin(t * 3) * 0.06);
      u.pool.material.opacity = 0.45 + Math.sin(t * 4) * 0.12;
      u.drops.children.forEach((d, i) => { d.position.y = 3 + ((t * 16 + i * 9) % 52); d.scale.y = 1 + Math.sin(t * 12 + i) * 0.35; });
    }
    if (A.embers) for (const e of A.embers) { e.position.y += dt * 2.4; e.position.x += Math.sin(t + e.position.z) * dt; if (e.position.y > 30) e.position.y = 0; }
    A.hitStop = Math.max(0, A.hitStop - dt);
    syncFoes(st.foes, dt, performance.now(), phased);
    updateDebris(A.hitStop > 0 ? dt * 0.25 : dt);
    A.block = st.block;
    updateViewmodel(t, dt);
    // camera: recoil kick + shake, then settle
    A.kick = Math.max(0, A.kick - dt * 0.3);
    A.shake = Math.max(0, A.shake - dt * 0.9);
    A.cam.quaternion.copy(A.baseQuat);
    A.cam.rotateX(A.kick + Math.sin(t * 0.7) * 0.006);
    A.cam.rotateY(Math.sin(t * 0.5) * 0.008);
    A.cam.position.copy(A.basePos).add(new THREE.Vector3((Math.random() - 0.5) * A.shake, (Math.random() - 0.5) * A.shake, 0));
  }

  // ═══════════════════════════ SHRINE (underwater puzzle) ═══════════════════════════
  const SP = 4; // tile pitch
  const S = { scene: null, cam: null, tiles: [], bubbles: [], jellies: [], fish: [], shafts: [], weeds: [], grid: null };
  const tilePos = (c, r, N) => new THREE.Vector3((c - (N - 1) / 2) * SP, 0, (r - (N - 1) / 2) * SP);
  function buildShrine(grid) {
    const s = new THREE.Scene();
    s.background = new THREE.Color('#06303a');
    s.fog = new THREE.FogExp2('#0a4450', 0.03);
    s.add(new THREE.HemisphereLight('#8af0ff', '#1a3a3a', 1.7));
    const sun = new THREE.DirectionalLight('#bff6ff', 1.4); sun.position.set(-10, 40, 6); s.add(sun);
    const N = grid.N;
    // sandy floor with drifts
    const fg = new THREE.PlaneGeometry(120, 120, 40, 40); fg.rotateX(-Math.PI / 2);
    const fp = fg.attributes.position;
    for (let i = 0; i < fp.count; i++) { const x = fp.getX(i), z = fp.getZ(i); const d = Math.hypot(x, z); fp.setY(i, -0.9 + Math.sin(x * 0.4 + z * 0.15) * 0.25 + Math.max(0, d - 14) * 0.12 + Math.sin(z * 0.7) * 0.1); }
    s.add(new THREE.Mesh(colorFaces(fg, (x, y, z, i) => (y > 0.6 ? '#6a8a7a' : mulberry32(i)() < 0.5 ? '#c9b98a' : '#b5a578')), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })));
    // carved dais under the grid
    s.add(box(N * SP + 1.4, 0.6, N * SP + 1.4, mat('#5c6a64'), 0, -0.55, 0));
    for (let i = 0; i <= N; i++) { s.add(box(0.14, 0.08, N * SP, mat('#3a4a44'), (i - N / 2) * SP, -0.22, 0), box(N * SP, 0.08, 0.14, mat('#3a4a44'), 0, -0.22, (i - N / 2) * SP)); }
    // mossy pillars & coral arches ringing the chamber
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.2, r = 15 + (i % 2) * 3;
      const p = new THREE.Group(); const h = 7 + rnd() * 9;
      p.add(cyl(1.0, 1.2, h, mat('#6e7a72'), 0, h / 2 - 1, 0, 7), cyl(1.15, 1.15, 0.5, mat('#4a6a4a'), 0, h * 0.35, 0, 7), cyl(1.4, 1.4, 0.6, mat('#5c6a64'), 0, -0.6, 0, 7));
      p.add(cyl(1.1, 0.9, 0.6, mat('#3f7a4a'), 0, h - 1.2, 0, 7));
      if (rnd() < 0.5) { const top = box(1.6, 0.8, 1.6, mat('#6e7a72'), 0.6, h - 0.6, 0); top.rotation.z = 0.5; p.add(top); }
      p.position.set(Math.cos(a) * r, 0, Math.sin(a) * r); s.add(p);
    }
    for (const [x, z, ry] of [[-11, -14, 0.3], [12, -13, -0.4], [0, -18, 0]]) {
      const g = new THREE.TorusGeometry(4, 0.6, 5, 10, Math.PI);
      const arch = mesh(g, mat('#e07a6a'), 0, 0, 0);
      const grp = new THREE.Group(); grp.add(arch);
      for (let k = 0; k < 7; k++) { const a = (k / 6) * Math.PI; grp.add(cone(0.35, 1.4, mat(k % 2 ? '#ff9a7a' : '#d8608a'), Math.cos(a) * 4, Math.sin(a) * 4 + 0.6, 0, 4)); }
      grp.position.set(x, -0.6, z); grp.rotation.y = ry; s.add(grp);
    }
    // coral clusters & swaying weed
    for (let i = 0; i < 26; i++) {
      const a = rnd() * Math.PI * 2, r = 11 + rnd() * 10;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (rnd() < 0.5) {
        const c = new THREE.Group();
        for (let k = 0; k < 4; k++) { const b = cone(0.25, 1 + rnd() * 1.6, mat(['#ff7a6a', '#d8608a', '#ffb06a', '#b060d8'][k]), (rnd() - 0.5), 0.4, (rnd() - 0.5), 4); b.rotation.z = (rnd() - 0.5) * 0.8; c.add(b); }
        c.position.set(x, -0.8, z); s.add(c);
      } else {
        const wd = new THREE.Group(); const h = 2 + rnd() * 3;
        for (let k = 0; k < 4; k++) wd.add(box(0.12, h / 4, 0.04, mat(k % 2 ? '#2f7a4a' : '#4a9a5a'), 0, (k + 0.5) * (h / 4), 0));
        wd.position.set(x, -0.8, z); wd.userData.ph = rnd() * 6; s.add(wd); S.weeds.push(wd);
      }
    }
    // light shafts
    for (let i = 0; i < 6; i++) {
      const sh = mesh(new THREE.ConeGeometry(2 + rnd() * 2, 40, 6, 1, true), new THREE.MeshBasicMaterial({ color: '#9ff4ff', transparent: true, opacity: 0.07, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }), (rnd() - 0.5) * 30, 18, (rnd() - 0.5) * 24);
      sh.rotation.z = Math.PI + (rnd() - 0.5) * 0.3; sh.userData.ph = rnd() * 6; s.add(sh); S.shafts.push(sh);
    }
    // bubbles
    for (let i = 0; i < 46; i++) { const b = ball(0.08 + rnd() * 0.14, new THREE.MeshBasicMaterial({ color: '#d8fbff', transparent: true, opacity: 0.55 }), (rnd() - 0.5) * 34, rnd() * 20, (rnd() - 0.5) * 30); b.userData.v = 1 + rnd() * 2; s.add(b); S.bubbles.push(b); }
    // jellyfish
    for (let i = 0; i < 5; i++) {
      const j = new THREE.Group(); const col = i % 2 ? '#ff7ae0' : '#7affea';
      const dome = mesh(new THREE.SphereGeometry(0.8, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.6, depthWrite: false }), 0, 0, 0);
      j.add(dome, ball(0.3, glow('#ffffff', 0.7), 0, 0.2, 0));
      for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; j.add(box(0.04, 1.6, 0.04, glow(col, 0.6), Math.cos(a) * 0.5, -0.8, Math.sin(a) * 0.5)); }
      j.position.set((rnd() - 0.5) * 26, 4 + rnd() * 8, -6 - rnd() * 14); j.userData.ph = rnd() * 6; s.add(j); S.jellies.push(j);
    }
    // fish
    for (let i = 0; i < 14; i++) {
      const f = new THREE.Group(); const col = ['#ffb347', '#7ad0e0', '#ffe27a', '#ff7a6a'][i % 4];
      const body = cone(0.22, 0.8, mat(col, { emissive: col }), 0, 0, 0, 4); body.rotation.x = Math.PI / 2; f.add(body);
      const tail = cone(0.2, 0.3, mat(col), 0, 0, 0.5, 3); tail.rotation.x = -Math.PI / 2; f.add(tail);
      f.userData = { r: 9 + rnd() * 9, y: 2 + rnd() * 7, sp: (0.3 + rnd() * 0.4) * (i % 2 ? 1 : -1), ph: rnd() * 6 };
      s.add(f); S.fish.push(f);
    }
    // shrine door (west of row r0) and sealed reliquary (east of row r1)
    const dp = tilePos(0, grid.r0, N); dp.x -= SP * 0.5 + 1.6;
    const door = new THREE.Group(); door.position.copy(dp);
    door.add(box(0.8, 4.4, 1, mat('#6e7a72'), 0, 1.6, -1.6), box(0.8, 4.4, 1, mat('#6e7a72'), 0, 1.6, 1.6), box(0.9, 0.9, 4.4, mat('#5c6a64'), 0, 3.9, 0));
    door.add(box(0.3, 3.4, 2.4, glow('#38e8ff', 0.85), 0.1, 1.4, 0));
    const stubD = cyl(0.3, 0.3, 1.6, glow('#38e8ff'), 0.8, 0, 0, 6); stubD.rotation.z = Math.PI / 2; door.add(stubD);
    s.add(door);
    const rp = tilePos(N - 1, grid.r1, N); rp.x += SP * 0.5 + 2;
    const rel = new THREE.Group(); rel.position.copy(rp);
    rel.add(cyl(1.6, 2, 1, mat('#d8608a'), 0, -0.2, 0, 7));
    for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; rel.add(cone(0.3, 1.2, mat('#ff9a7a'), Math.cos(a) * 1.7, 0.4, Math.sin(a) * 1.7, 4)); }
    const chest = chestMesh(); chest.scale.setScalar(0.7); chest.position.y = 0.3; chest.rotation.y = -Math.PI / 2; rel.add(chest);
    const seal = ball(1.9, new THREE.MeshBasicMaterial({ color: '#ff4ad8', transparent: true, opacity: 0.25, depthWrite: false, wireframe: true }), 0, 1, 0, 1);
    rel.add(seal);
    const stubR = cyl(0.3, 0.3, 1.8, mat('#8a3a6a', { emissive: '#3a0a2a' }), -2.1, 0, 0, 6); stubR.rotation.z = Math.PI / 2; rel.add(stubR);
    const relLight = new THREE.PointLight('#ffd27a', 0, 16); relLight.position.y = 2.5; rel.add(relLight);
    s.add(rel);
    S.rel = { g: rel, chest, seal, stub: stubR, light: relLight, open: 0 };
    // totems
    S.grid = grid;
    S.tiles = [];
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const base = new THREE.Group(); base.position.copy(tilePos(c, r, N)); s.add(base);
      const ped = cyl(1.75, 1.85, 0.5, mat('#7a8a82'), 0, 0, 0, 8); ped.userData.tile = [c, r]; base.add(ped);
      base.add(cyl(1.5, 1.6, 0.06, mat('#4a7a5a'), 0, 0.27, 0, 8));
      const spin = new THREE.Group(); spin.position.y = 0.55; base.add(spin);
      const conduit = new THREE.MeshLambertMaterial({ color: '#b04a7a', emissive: new THREE.Color('#c02a8a'), emissiveIntensity: 0.35, flatShading: true });
      const tile = { c, r, base, spin, ped, mask: -1, mat: conduit, anim: 0 };
      S.tiles.push(tile);
      buildTotem(tile, grid.tiles[r][c]);
    }
    const c = new THREE.PerspectiveCamera(48, 1, 0.1, 200);
    S.scene = s; S.cam = c;
    shrinePose();
  }
  function buildTotem(tile, m) {
    const sp = tile.spin;
    while (sp.children.length) sp.remove(sp.children[0]);
    sp.add(cyl(0.5, 0.65, 1.2, mat('#6e7a72'), 0, 0.3, 0, 6), cone(0.55, 0.5, mat('#e07a6a'), 0, 1.15, 0, 6), ball(0.42, tile.mat, 0, 0.1, 0, 0));
    const hit = cyl(1.9, 1.9, 1.6, new THREE.MeshBasicMaterial({ visible: false }), 0, 0.2, 0, 8); hit.userData.tile = [tile.c, tile.r]; sp.add(hit);
    for (const [bit, dx, dz] of [[1, 0, -1], [2, 1, 0], [4, 0, 1], [8, -1, 0]]) {
      if (!(m & bit)) continue;
      const arm = cyl(0.42, 0.42, SP / 2, tile.mat, dx * SP / 4, 0.1, dz * SP / 4, 6);
      if (dx) arm.rotation.z = Math.PI / 2; else arm.rotation.x = Math.PI / 2;
      sp.add(arm);
      for (let k = 1; k <= 2; k++) { const ring = cyl(0.5, 0.5, 0.12, mat('#e07a6a'), dx * SP * k / 6, 0.1, dz * SP * k / 6, 6); if (dx) ring.rotation.z = Math.PI / 2; else ring.rotation.x = Math.PI / 2; sp.add(ring); }
    }
    tile.mask = m;
  }
  function shrinePose() {
    const N = S.grid.N;
    const halfW = (N * SP) / 2 + 5, halfH = (N * SP) / 2 + 2.5;
    const vf = (S.cam.fov * Math.PI) / 360, hf = Math.atan(Math.tan(vf) * S.cam.aspect);
    const d = Math.max(halfW / Math.tan(hf), (halfH * 1.15) / Math.tan(vf)) * 1.04;
    const el = 1.0;
    S.cam.position.set(0, Math.sin(el) * d, Math.cos(el) * d + 0.5);
    S.cam.lookAt(0, 0, 0.8);
  }
  function updateShrine(t, dt, wet, solved) {
    const N = S.grid.N;
    // BFS distance along the flow for the travelling surge
    for (const tile of S.tiles) {
      const m = S.grid.tiles[tile.r][tile.c];
      if (m !== tile.mask) { buildTotem(tile, m); tile.anim = 1; }
      if (tile.anim > 0) { tile.anim = Math.max(0, tile.anim - dt / 0.22); tile.spin.rotation.y = (Math.PI / 2) * ease(tile.anim); }
      const d = wet.get(`${tile.c},${tile.r}`);
      if (d != null) {
        const k = 0.5 + 0.5 * Math.sin(t * 5 - d * 0.9);
        tile.mat.color.set('#3ad8e8');
        tile.mat.emissive.setRGB(lerp(0.1, 1.0, k * (solved ? 1 : 0.6)), lerp(0.85, 0.25, k), lerp(1, 0.85, k));
        tile.mat.emissiveIntensity = 0.9 + k * 0.6;
      } else {
        tile.mat.color.set('#b04a7a'); tile.mat.emissive.set('#c02a8a'); tile.mat.emissiveIntensity = 0.3 + Math.sin(t * 2 + tile.c + tile.r) * 0.08;
      }
    }
    const rel = S.rel;
    rel.seal.rotation.y += dt * 0.6; rel.seal.rotation.x += dt * 0.2;
    if (solved) {
      rel.open = Math.min(1, rel.open + dt / 1.2);
      rel.seal.scale.setScalar(1 + rel.open * 1.5); rel.seal.material.opacity = 0.25 * (1 - rel.open);
      rel.chest.userData.lid.rotation.x = -ease(rel.open) * 1.2;
      rel.chest.position.y = 0.3 + ease(rel.open) * 1.2;
      rel.light.intensity = 30 * rel.open;
      rel.stub.material = glow('#38e8ff');
    }
    for (const b of S.bubbles) { b.position.y += b.userData.v * dt; b.position.x += Math.sin(t * 2 + b.position.z) * dt * 0.3; if (b.position.y > 22) b.position.y = -0.5; }
    for (const j of S.jellies) { const p = Math.sin(t * 1.6 + j.userData.ph); j.scale.set(1 + p * 0.12, 1 - p * 0.1, 1 + p * 0.12); j.position.y += Math.max(0, p) * dt * 0.9 - dt * 0.25; if (j.position.y > 16) j.position.y = 3; if (j.position.y < 2) j.position.y = 2; }
    for (const f of S.fish) { const u = f.userData; const a = t * u.sp + u.ph; f.position.set(Math.cos(a) * u.r, u.y + Math.sin(t + u.ph) * 0.5, Math.sin(a) * u.r - 4); f.rotation.y = -a + (u.sp > 0 ? Math.PI : 0); }
    for (const w of S.weeds) w.rotation.z = Math.sin(t * 1.2 + w.userData.ph) * 0.2;
    for (const sh of S.shafts) sh.material.opacity = 0.05 + Math.sin(t * 0.6 + sh.userData.ph) * 0.03;
    S.cam.position.x = Math.sin(t * 0.3) * 0.25;
    void N;
  }

  // ═══════════════════════════ shared plumbing ═══════════════════════════
  function resize(w, h) {
    W.w = Math.max(1, w); W.h = Math.max(1, h);
    renderer.setSize(W.w, W.h, false);
    for (const c of [I.cam, A.cam, S.cam]) if (c) { c.aspect = W.w / W.h; c.updateProjectionMatrix(); }
    if (I.cam) aerialPose();
    if (S.cam) shrinePose();
  }
  function setNdc(px, py) { ndc.set((px / W.w) * 2 - 1, -(py / W.h) * 2 + 1); ray.setFromCamera(ndc, cam); }
  function project(v) { const p = v.clone().project(cam); return { x: ((p.x + 1) / 2) * W.w, y: ((1 - p.y) / 2) * W.h, behind: p.z > 1 }; }

  const api = {
    renderer,
    get debugScene() { return scn; },
    get debugCam() { return cam; },
    setMode(m) {
      mode = m;
      if (m === 'island' && !I.scene) buildIslandScene(api.rot || 0);
      if (m === 'arena' && !A.scene) buildArena();
      if (m === 'shrine' && !S.scene) buildShrine(api.grid);
      cam = m === 'island' ? I.cam : m === 'arena' ? A.cam : S.cam;
      scn = m === 'island' ? I.scene : m === 'arena' ? A.scene : S.scene;
      resize(W.w, W.h);
    },
    resize,
    /** Island-local ground point under a tap (island mode). */
    pickGround(px, py) {
      setNdc(px, py);
      // skip flora, critters and props (island life) so taps land on the terrain behind them
      const decor = (o) => { for (; o; o = o.parent) if (o.name === 'life') return true; return false; };
      const hit = ray.intersectObject(I.island, true).find((h) => !decor(h.object));
      if (hit) return { x: hit.point.x, z: hit.point.z };
      const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(I.digY || 0));
      const p = ray.ray.intersectPlane(plane, new THREE.Vector3());
      return p ? { x: p.x, z: p.z } : null;
    },
    /** Screen position of an island-local point (island mode). */
    toScreen(x, z) { return project(new THREE.Vector3(x, Math.max(0, heightAt(loc, x, z)) + 0.3, z)); },
    markFound(m) {
      const ring = mesh(new THREE.TorusGeometry(R * 0.07, R * 0.006, 4, 24), glow('#ffd27a', 0.9), m.x, Math.max(0, heightAt(loc, m.x, m.z)) + R * 0.02, m.z);
      ring.rotation.x = -Math.PI / 2; I.scene.add(ring); I.rings.push(ring);
    },
    hole(x, z) {
      const h = Math.max(0, heightAt(loc, x, z));
      const g = new THREE.Group(); g.position.set(x, h + 0.4, z);
      const pit = mesh(new THREE.CircleGeometry(R * 0.018, 8), mat('#5a3a1a'), 0, 0.2, 0); pit.rotation.x = -Math.PI / 2;
      const rim = mesh(new THREE.TorusGeometry(R * 0.022, R * 0.007, 3, 9), mat(pal.sand || '#e8d49a'), 0, 0, 0); rim.rotation.x = -Math.PI / 2;
      g.add(pit, rim); I.scene.add(g);
    },
    dig(n, total) {
      if (!I.dig) return;
      const d = I.dig; d.digs = n; d.total = total; d.stroke = 0.35;
      for (let i = 0; i < 10; i++) {
        const p = box(0.25, 0.25, 0.25, mat(pal.sand || '#e8d49a'), (Math.random() - 0.5), 0.6, (Math.random() - 0.5));
        d.g.add(p); d.sand.push({ m: p, v: new THREE.Vector3((Math.random() - 0.5) * 6 + 3, 5 + Math.random() * 5, (Math.random() - 0.5) * 6), life: 1.2 });
      }
    },
    startDigAt(x, z) { digSite(x, z); },
    unearth() { if (I.dig) I.dig.unearth = 0.001; },
    // arena
    setWeapon,
    fire,
    playerHit,
    pickFoe(px, py, foes) {
      setNdc(px, py);
      const alive = foes.filter((f) => f.hp > 0 && A.foes.get(f.id) && !A.foes.get(f.id).dead);
      const roots = alive.map((f) => A.foes.get(f.id).root);
      const hit = ray.intersectObjects(roots, true)[0];
      if (hit) return alive.find((f) => f.id === hit.object.userData.foeId) || null;
      // forgiving fallback for fat fingers: nearest foe silhouette on screen
      let best = null, bd = Infinity;
      for (const f of alive) {
        const s = api.foeScreen(f);
        const dx = Math.abs(px - s.x), dy = py - s.y;
        if (dx < Math.max(34, s.h * 0.35) && dy > -s.h * 0.7 && dy < s.h * 0.6 && f.dist < bd) { best = f; bd = f.dist; }
      }
      return best;
    },
    /** Screen position (chest height) and on-screen height of a foe. */
    foeScreen(f) {
      const v = A.foes.get(f.id);
      const x = laneX(f), z = distZ(f), gy = groundY(x, z);
      const S2 = v?.S || (f.boss ? 1.35 : 1);
      const top = project(new THREE.Vector3(x, gy + 3.7 * S2, z)), mid = project(new THREE.Vector3(x, gy + 2.1 * S2, z)), bot = project(new THREE.Vector3(x, gy, z));
      return { x: mid.x, y: mid.y, h: Math.abs(bot.y - top.y), s: Math.abs(bot.y - top.y) / 120 };
    },
    get scoped() { return mode === 'arena' && A.vm?.weapon === 'longsight' && !A.block; },
    // shrine
    pickTile(px, py) {
      setNdc(px, py);
      const objs = [];
      for (const t of S.tiles) objs.push(t.ped, ...t.spin.children.filter((c) => c.userData.tile));
      const hit = ray.intersectObjects(objs, false)[0];
      if (hit) return hit.object.userData.tile;
      let best = null, bd = Infinity;
      for (const t of S.tiles) { const p = project(t.base.position); const d = Math.hypot(p.x - px, p.y - py); if (d < bd) { bd = d; best = [t.c, t.r]; } }
      const p0 = project(tilePos(0, 0, S.grid.N)), p1 = project(tilePos(1, 0, S.grid.N));
      return bd < Math.hypot(p1.x - p0.x, p1.y - p0.y) * 0.6 ? best : null;
    },
    tileScreen(c, r) { return project(tilePos(c, r, S.grid.N).setY(0.6)); },
    /** Did this tap land on today's glinting wash-up (arena beach, or the island seen from above)? */
    pickWashup(px, py) {
      let p = null;
      if (mode === 'arena' && A.wash?.mesh.visible) p = A.wash.pos;
      else if (mode === 'island' && I.island?.userData.life?.washup?.visible) { p = new THREE.Vector3(); I.island.userData.life.washup.getWorldPosition(p); }
      if (!p) return false;
      const sp = project(p);
      return !sp.behind && Math.hypot(sp.x - px, sp.y - py) < 46;
    },
    hideWashup() {
      if (A.wash) { A.wash.mesh.visible = false; A.wash.glint.visible = false; }
      const l = I.island?.userData.life;
      if (l?.washup) { l.washup.visible = false; l.washupGlint.visible = false; }
    },
    onRattle: null,
    render(t, dt, ctx) {
      if (!scn) return;
      tickLife(t);
      // keep the camera aspect locked to the real canvas box (layout can settle after first resize)
      const cv = renderer.domElement;
      if (cv.clientWidth && cv.clientHeight && (cv.clientWidth !== W.w || cv.clientHeight !== W.h)) resize(cv.clientWidth, cv.clientHeight);
      if (mode === 'island') updateIsland(t, dt);
      else if (mode === 'arena') updateArena(t, dt, ctx.st, ctx.phased);
      else if (mode === 'shrine') updateShrine(t, dt, ctx.wet, ctx.solved);
      renderer.render(scn, cam);
    },
    dispose() {
      for (const s of [I.scene, A.scene, S.scene]) if (s) disposeTree(s);
      renderer.dispose();
      renderer.forceContextLoss?.();
    },
  };
  return api;
}
