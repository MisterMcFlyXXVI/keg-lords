// 3D presentation of a naval battle (combatEngine): skeleton ships, the translucent phantom ghost
// ship, circling megalodons (five colour variants, the albino glows), the Cinder Colossus and its
// meteors, incoming cannonball arcs, charge/slam telegraph rings, glowing weak spots, floating
// powder kegs and loot drops. Pure presentation: every outcome is decided by combatEngine.

import * as THREE from 'three';
import enc from '../data/encounters.json';
import { SHIPS } from '../core/navigation.js';
import { buildShip } from '../engine/shipMesh.js';
import { mat, glow, box, cyl, cone, ball, mesh, disposeTree } from '../engine/lowpoly.js';
import { getBattle, onBattle } from '../engine/combatEngine.js';
import * as sfx from '../engine/sfx.js';
import { clamp } from '../core/mathUtil.js';

const at = (pose, o, y = 0) => {
  const a = pose.heading + o.bearing;
  return new THREE.Vector3(pose.x + Math.sin(a) * o.range, y, pose.z - Math.cos(a) * o.range);
};

// ───────────────────────────── Meshes ─────────────────────────────

function enemyShip(e) {
  const d = e.def;
  const L = d.look;
  const set = { palette: { primaryHex: L.primaryHex, secondaryHex: L.secondaryHex, trimHex: L.trimHex, glowHex: L.glowHex }, sail_emblem: L.sail_emblem, figurehead: L.figurehead };
  const type = SHIPS[d.hull_type] ? d.hull_type : 'sloop';
  const obj = buildShip({
    type, look: { hull: set, deck_fittings: set, sails: set, figurehead: set }, shipName: d.name, flameColor: L.glowHex,
    emissaryColor: null, pet: null, cannons: SHIPS[type].cannons,
    cargo: d.has_keg ? [{ uid: 'k', def_id: 'gunpowder_keg', category: 'keg', explosive: true }] : [],
  });
  if (e.kind === 'ghost') {
    // Translucent green phantom: every material swapped for a see-through emissive copy.
    const sailCol = new THREE.Color(d.sail_color || L.secondaryHex);
    obj.group.traverse((o) => {
      if (!o.isMesh) return;
      const isSail = obj.sails.includes(o);
      const m = new THREE.MeshLambertMaterial({
        color: isSail ? sailCol : new THREE.Color(L.primaryHex).lerp(sailCol, 0.4), emissive: isSail ? sailCol.clone().multiplyScalar(0.7) : new THREE.Color(L.trimHex).multiplyScalar(0.35),
        transparent: true, opacity: isSail ? 0.5 : 0.42, flatShading: true, side: THREE.DoubleSide, depthWrite: false, map: isSail ? o.material.map : null,
      });
      o.material = m;
    });
  }
  return { group: obj.group, obj, radius: obj.dims.L / 2, width: obj.dims.W, height: obj.dims.masts[0].h };
}

function megalodonMesh(v) {
  const g = new THREE.Group();
  const body = mat(v.body_color, v.albino ? { emissive: '#3a3a36' } : {});
  const belly = mat(v.belly_color);
  const fin = mat(v.fin_color, v.albino ? { emissive: '#444' } : {});
  // torpedo body from two cones + a middle box
  const mid = cyl(4.2, 4.6, 14, body, 0, 0, 0, 7); mid.rotation.x = Math.PI / 2; g.add(mid);
  const nose = cone(4.2, 9, body, 0, 0, -11.5, 7); nose.rotation.x = -Math.PI / 2; g.add(nose);
  const tail = cone(4.6, 14, body, 0, 0, 14, 7); tail.rotation.x = Math.PI / 2; g.add(tail);
  g.add(box(6.5, 2, 18, belly, 0, -2.6, -1));
  // jaw + teeth
  const jaw = box(6, 1.4, 7, mat('#5a1a1a'), 0, -2.4, -11);
  g.add(jaw);
  for (let i = -2; i <= 2; i++) g.add(cone(0.35, 1.2, mat('#f8f4e8'), i * 1.1, -1.4, -13.6, 3));
  // eyes
  const eye = v.albino ? glow('#ff2a2a') : glow('#101010');
  g.add(ball(0.6, eye, 2.8, 1, -9, 0), ball(0.6, eye, -2.8, 1, -9, 0));
  // dorsal fin (the bit you see circling)
  const dorsal = new THREE.Mesh(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, -3), new THREE.Vector3(0, 9, 2.5), new THREE.Vector3(0, 0, 5)]), new THREE.MeshLambertMaterial({ color: v.fin_color, side: THREE.DoubleSide, flatShading: true }));
  dorsal.geometry.computeVertexNormals();
  dorsal.position.y = 3.4; g.add(dorsal);
  const tailFin = new THREE.Mesh(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 8, 5), new THREE.Vector3(0, -5, 4)]), dorsal.material);
  tailFin.geometry.computeVertexNormals();
  tailFin.position.z = 20; g.add(tailFin);
  for (const s of [-1, 1]) { const p = box(7, 0.5, 3, fin, s * 6, -1.5, -3); p.rotation.z = s * -0.35; g.add(p); }
  if (v.crest) for (let i = 0; i < 5; i++) g.add(cone(0.7, 2.6 - i * 0.3, mat(v.fin_color), 0, 4.3, -8 + i * 1.6, 4));
  if (v.scars) for (let i = 0; i < 4; i++) { const sc = box(0.25, 0.25, 5, mat('#c8c0b0'), 3.2 + (i % 2) * 0.6, 1.5 - i * 0.8, -4 + i * 2); sc.rotation.y = 0.6; g.add(sc); }
  if (v.albino) { const l = new THREE.PointLight('#fffbe8', 3, 80, 1.5); l.position.y = 6; g.add(l); }
  g.userData.tailFin = tailFin;
  return { group: g, radius: 13, width: 9, height: 8 };
}

function colossusMesh() {
  const g = new THREE.Group();
  const slag = mat('#2a201c');
  const ember = mat('#4a2a1a', { emissive: '#ff4a10' });
  g.add(box(26, 30, 16, slag, 0, 14, 0));
  g.add(box(20, 14, 14, ember, 0, 33, 0));
  g.add(box(14, 12, 12, slag, 0, 46, -1));
  g.add(box(3, 2, 1, glow('#ffcf3a'), -3.5, 47, -7), box(3, 2, 1, glow('#ffcf3a'), 3.5, 47, -7));
  for (const s of [-1, 1]) {
    const arm = box(7, 30, 7, slag, s * 18, 26, 0); arm.rotation.z = s * 0.25; g.add(arm);
    g.add(box(9, 8, 9, ember, s * 22, 10, 0));
  }
  for (let i = 0; i < 10; i++) g.add(box(2 + (i % 3), 2, 2, glow('#ff7a1a'), Math.sin(i * 1.7) * 12, 6 + i * 4, -8.2));
  const light = new THREE.PointLight('#ff6a1a', 6, 260, 1.4); light.position.set(0, 30, -14); g.add(light);
  return { group: g, radius: 18, width: 26, height: 52 };
}

function weakSpotGlow(color) {
  const s = ball(1.4, glow(color, 0.85), 0, 0, 0, 1);
  s.renderOrder = 6;
  return s;
}

function crate(color = '#b7863f') {
  const g = new THREE.Group();
  g.add(box(3.4, 2.4, 2.4, mat(color), 0, 1, 0), box(3.5, 0.45, 2.5, mat('#c9a227'), 0, 2, 0));
  g.add(ball(1.2, glow('#fff2b0', 0.35), 0, 3, 0, 0));
  return g;
}

// ───────────────────────────── Layer ─────────────────────────────

export function createCombatLayer({ scene, waveY, spawnSplash, explosion, toast = () => {} }) {
  const enemies = new Map(); // id -> {group, kind, radius, weak: [{id, mesh, local}], sinking}
  const shots = new Map();
  const kegs = new Map();
  const drops = new Map();
  const dying = [];
  let telegraph = null;
  let meteor = null;
  let pose = { x: 0, z: 0, heading: 0 };

  function ensureEnemy(e) {
    let m = enemies.get(e.id);
    if (m) return m;
    const built = e.kind === 'shark' ? megalodonMesh(e.look) : e.kind === 'colossus' ? colossusMesh() : enemyShip(e);
    const weak = (e.weak_spots || []).map((w) => {
      const s = weakSpotGlow(e.kind === 'shark' ? '#ff5a3a' : e.kind === 'ghost' ? '#c8fff4' : '#ffcf3a');
      s.position.set(w.dx, w.dy, w.dz);
      built.group.add(s);
      return { id: w.id, mesh: s };
    });
    m = { ...built, kind: e.kind, weak, yaw: null, born: performance.now() };
    built.group.position.copy(at(pose, e, 0));
    scene.add(built.group);
    enemies.set(e.id, m);
    return m;
  }
  function removeEnemy(id) {
    const m = enemies.get(id);
    if (!m) return;
    enemies.delete(id);
    dying.push({ ...m, t: 0 });
  }

  // Engine events -> one-off visuals & sounds.
  const off = onBattle((type, d) => {
    const b = getBattle();
    if (type === 'fire') { const m = enemies.get(d.enemy.id); if (m) { const p = m.group.position.clone(); p.y = 6; spawnSplash(p, '#d8d0c0', 8, 5); } sfx.boom(); setTimeout(() => sfx.whistle(), 300); }
    if (type === 'impact') {
      const s = shots.get(d.shot.id);
      const p = s ? s.mesh.position.clone() : at(pose, { bearing: d.shot.bearing, range: 8 }, 2);
      if (d.shot.hit) { explosion(p); navigator.vibrate?.([40, 30, 60]); } else { sfx.splash(); spawnSplash(p); }
      if (s) { scene.remove(s.mesh); s.mesh.geometry.dispose(); shots.delete(d.shot.id); }
    }
    if (type === 'sunk') {
      if (d.enemy.kind === 'ghost') { sfx.wail(); const m = enemies.get(d.enemy.id); if (m) for (let i = 0; i < 4; i++) spawnSplash(m.group.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 30, 10 + i * 6, (Math.random() - 0.5) * 20)), '#7dffd8', 18, 16); }
      else if (d.enemy.kind === 'shark') sfx.roar();
      else { const m = enemies.get(d.enemy.id); if (m) explosion(m.group.position.clone().setY(3)); }
      removeEnemy(d.enemy.id);
    }
    if (type === 'hit') { const m = enemies.get(d.enemy.id); if (m) { m.flash = 0.25; if (d.enemy.kind === 'ghost') sfx.wail(); } }
    if (type === 'telegraph' && d.kind === 'bite') { sfx.roar(); navigator.vibrate?.(120); }
    if (type === 'bite') { sfx.crunch(); navigator.vibrate?.([80, 40, 120]); }
    if (type === 'slam') { sfx.slam(); if (meteor) { explosion(meteor.target.clone()); scene.remove(meteor.mesh); meteor = null; } }
    if (type === 'keg_blast') {
      const p = d.keg ? at(pose, d.keg, 1) : enemies.get(d.enemy?.id)?.group.position.clone().setY(4);
      if (p) explosion(p);
      if (d.keg) { const k = kegs.get(d.keg.id); if (k) { scene.remove(k); disposeTree(k); kegs.delete(d.keg.id); } }
    }
    if (type === 'legendary') sfx.sting();
    if (type === 'harpooned') sfx.thunk();
    if (type === 'end' && b?.outcome === 'victory') sfx.coins();
  });

  function clearAll() {
    for (const id of [...enemies.keys()]) { const m = enemies.get(id); scene.remove(m.group); disposeTree(m.group); enemies.delete(id); }
    for (const [, s] of shots) { scene.remove(s.mesh); s.mesh.geometry.dispose(); } shots.clear();
    for (const [, k] of kegs) { scene.remove(k); disposeTree(k); } kegs.clear();
    for (const [, d] of drops) { scene.remove(d); disposeTree(d); } drops.clear();
    if (telegraph) { scene.remove(telegraph); disposeTree(telegraph); telegraph = null; }
    if (meteor) { scene.remove(meteor.mesh); meteor = null; }
  }

  /** Per frame. `myPose` is the player's own ship pose (the battle is always around your ship). */
  function update(dt, t, myPose, now, rough = 0) {
    pose = myPose;
    const b = getBattle();
    // sinking / dissolving wrecks
    for (let i = dying.length - 1; i >= 0; i--) {
      const m = dying[i];
      m.t += dt;
      if (m.kind === 'ghost') { m.group.scale.multiplyScalar(1 + dt * 0.6); m.group.traverse((o) => { if (o.material?.opacity != null && o.material.transparent) o.material.opacity *= 1 - dt * 1.5; }); m.group.position.y += dt * 4; }
      else if (m.kind === 'shark') m.group.position.y -= dt * 8;
      else { m.group.position.y -= dt * 3; m.group.rotation.z += dt * 0.25; }
      if (m.t > 4) { scene.remove(m.group); disposeTree(m.group); dying.splice(i, 1); }
    }
    if (!b) { if (enemies.size || drops.size) clearAll(); return; }

    for (const e of b.enemies) {
      if (!e.alive) continue;
      const m = ensureEnemy(e);
      const p = at(pose, e, 0);
      const y = waveY(p.x, p.z, t, rough);
      if (e.kind === 'shark') {
        const tele = e.state === 'telegraph';
        const sub = e.state === 'stunned' ? -9 : tele ? -1.2 : -3.2;
        p.y = y * 0.5 + sub;
        // face along the circle, or straight at the ship when charging
        const toShip = Math.atan2(pose.x - p.x, -(pose.z - p.z));
        const along = toShip + (Math.PI / 2) * (e.dir || 1) * -1;
        const want = tele ? toShip : along;
        m.yaw = m.yaw == null ? want : m.yaw + Math.atan2(Math.sin(want - m.yaw), Math.cos(want - m.yaw)) * Math.min(1, dt * 4);
        m.group.position.lerp(p, Math.min(1, dt * 8));
        m.group.rotation.set(0, -m.yaw, 0);
        m.group.userData.tailFin.rotation.y = Math.sin(t * (tele ? 14 : 6)) * 0.4;
      } else if (e.kind === 'colossus') {
        p.y = -6 + Math.sin(t * 0.8) * 0.6;
        m.group.position.copy(p);
        m.group.rotation.set(0, -Math.atan2(pose.x - p.x, -(pose.z - p.z)), 0);
      } else {
        p.y = y * 0.6 - 0.5;
        // broadside to you
        const face = pose.heading + e.bearing + (e.bearing > 0 ? -Math.PI / 2 : Math.PI / 2);
        m.yaw = m.yaw == null ? face : m.yaw + Math.atan2(Math.sin(face - m.yaw), Math.cos(face - m.yaw)) * Math.min(1, dt * 1.5);
        m.group.position.lerp(p, Math.min(1, dt * 6));
        m.group.rotation.set(0, -m.yaw, Math.sin(t * 0.9 + e.range) * 0.04);
        if (e.kind === 'ghost') m.group.position.y += Math.sin(t * 2) * 0.6;
        m.obj.update(t, { windStrength: 0.8, bilgeLevel: 1 - e.hp / e.max, breachCount: Math.ceil((1 - e.hp / e.max) * 4), furl: e.immobile_until > now ? 0.2 : 1 });
      }
      // weak spots pulse; spotted = big & bright
      const spotted = e.spotted_until > now;
      for (const w of m.weak) { const s = (spotted ? 1.8 : 0.9) + Math.sin(t * 6) * 0.25; w.mesh.scale.setScalar(s); w.mesh.visible = spotted || e.kind !== 'ship' || Math.sin(t * 3) > -0.2; }
      // hit flash
      if (m.flash > 0) { m.flash -= dt; m.group.position.y += Math.sin(m.flash * 60) * 0.3; }
      // burning
      if (e.burn_until > now && Math.random() < 0.5) spawnSplash(m.group.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 10, 6, (Math.random() - 0.5) * 10)), '#ff8a2a', 2, 3);
    }
    for (const [id] of enemies) if (!b.enemies.some((e) => e.id === id && e.alive)) removeEnemy(id);

    // incoming cannonball arcs
    for (const s of b.shots) {
      if (now < s.fired_at) continue;
      let o = shots.get(s.id);
      if (!o) {
        const from = at(pose, s, 6);
        const tgt = s.hit ? at(pose, { bearing: s.bearing, range: 4 }, 3) : at(pose, { bearing: s.bearing + (Math.random() - 0.5) * 0.5, range: 18 + Math.random() * 14 }, 0);
        const col = s.type === 'chain' ? '#5a5a60' : s.type === 'curse' ? '#9a3aff' : s.ghost ? '#7dffd8' : '#1e1e1e';
        o = { mesh: ball(0.8, s.type === 'ball' && !s.ghost ? mat(col) : glow(col), 0, 0, 0, 0), from, tgt };
        scene.add(o.mesh);
        shots.set(s.id, o);
      }
      const k = clamp((now - s.fired_at) / (s.lands_at - s.fired_at), 0, 1);
      o.mesh.position.lerpVectors(o.from, o.tgt, k);
      o.mesh.position.y += Math.sin(k * Math.PI) * (12 + s.range * 0.12);
      if ((s.type !== 'ball' || s.ghost) && Math.random() < 0.6) spawnSplash(o.mesh.position, s.type === 'curse' ? '#c08aff' : '#7dffd8', 1, 1);
    }
    for (const [id, o] of shots) if (!b.shots.some((s) => s.id === id)) { scene.remove(o.mesh); o.mesh.geometry.dispose(); shots.delete(id); }

    // floating kegs
    for (const k of b.kegs) {
      let m = kegs.get(k.id);
      if (!m) { m = new THREE.Group(); m.add(cyl(0.9, 0.9, 1.8, mat('#3a2416'), 0, 0, 0, 8), cyl(0.95, 0.95, 0.3, mat('#b3261e'), 0, 0.4, 0, 8)); m.rotation.z = Math.PI / 2; scene.add(m); kegs.set(k.id, m); }
      const p = at(pose, k, 0); p.y = waveY(p.x, p.z, t, rough) * 0.8 + 0.3;
      m.position.copy(p); m.rotation.y = t * 0.4;
    }
    for (const [id, m] of kegs) if (!b.kegs.some((k) => k.id === id)) { scene.remove(m); disposeTree(m); kegs.delete(id); }

    // loot drops bob where the enemy went down
    for (const d of b.drops) {
      let m = drops.get(d.id);
      if (!m) { m = crate(d.def_id.includes('trophy') || d.def_id.includes('wraith') ? '#e8e6dc' : d.def_id.includes('skull') ? '#efe6cc' : '#b7863f'); scene.add(m); drops.set(d.id, m); }
      const p = at(pose, d, 0); p.y = waveY(p.x, p.z, t, rough) * 0.8;
      m.position.copy(p); m.rotation.z = Math.sin(t + d.range) * 0.12;
    }
    for (const [id, m] of drops) if (!b.drops.some((d) => d.id === id)) { scene.remove(m); disposeTree(m); drops.delete(id); }

    // telegraphs: red ring under a charging megalodon, target circle + meteor for a slam
    const tele = b.outcome ? null : b.enemies.find((e) => e.alive && e.state === 'telegraph');
    if (tele && !telegraph) {
      telegraph = new THREE.Group();
      const ring = mesh(new THREE.RingGeometry(tele.kind === 'colossus' ? 20 : 9, tele.kind === 'colossus' ? 24 : 12, 24), glow('#ff2a1a', 0.7));
      ring.rotation.x = -Math.PI / 2; telegraph.add(ring);
      telegraph.userData.ring = ring;
      scene.add(telegraph);
      if (tele.kind === 'colossus') {
        const m = ball(5, glow('#ff7a1a'), 0, 0, 0, 1); scene.add(m);
        meteor = { mesh: m, from: at(pose, tele, 50), target: at(pose, { bearing: tele.slam_side * Math.PI / 2, range: 12 }, 1) };
      }
    }
    if (!tele && telegraph) { scene.remove(telegraph); disposeTree(telegraph); telegraph = null; if (meteor) { scene.remove(meteor.mesh); meteor = null; } }
    if (tele && telegraph) {
      const dur = tele.kind === 'colossus' ? tele.def.telegraph_s : enc.megalodon.telegraph_s;
      const k = clamp(1 - ((tele.kind === 'colossus' ? tele.slam_at : tele.bite_at) - now) / (dur * 1000), 0, 1);
      const p = tele.kind === 'colossus' ? at(pose, { bearing: tele.slam_side * Math.PI / 2, range: 12 }, 0.6) : enemies.get(tele.id)?.group.position.clone() || at(pose, tele, 0);
      p.y = 0.6;
      telegraph.position.copy(p);
      telegraph.userData.ring.scale.setScalar(1 + Math.sin(t * 14) * 0.12 + k * 0.5);
      telegraph.userData.ring.material.opacity = 0.4 + k * 0.5;
      if (meteor) {
        meteor.target = at(pose, { bearing: tele.slam_side * Math.PI / 2, range: 12 }, 1);
        meteor.mesh.position.lerpVectors(meteor.from, meteor.target, k);
        meteor.mesh.position.y += Math.sin(k * Math.PI) * 90;
        if (Math.random() < 0.8) spawnSplash(meteor.mesh.position, '#ff8a2a', 1, 2);
      }
    }
  }

  /** Did a player cannonball at world position `p` hit something? */
  function hitTest(p) {
    let best = null;
    for (const [id, m] of enemies) {
      const g = m.group;
      const local = g.worldToLocal(p.clone());
      // weak spots first (generous radius so it's fun on a phone)
      for (const w of m.weak) if (local.distanceTo(w.mesh.position) < 3.5) return { enemyId: id, weakId: w.id };
      const inX = Math.abs(local.x) < m.width * 0.6 + 1, inZ = Math.abs(local.z) < m.radius + 1, inY = local.y > -4 && local.y < m.height;
      if (inX && inZ && inY) best = { enemyId: id, weakId: null };
    }
    if (best) return best;
    // floating kegs can be shot too
    for (const [id, k] of kegs) if (k.position.distanceTo(p) < 4) return { kegId: id };
    return null;
  }

  /** Crow's nest: what's under the reticle (enemy, keg, drop)? */
  function pickInCone(origin, dir, coneRad) {
    let best = null;
    const test = (pos, item, size) => {
      const v = pos.clone().sub(origin);
      const d = v.length();
      const ang = v.angleTo(dir);
      if (ang < coneRad + Math.atan(size / Math.max(d, 1)) && (!best || d < best.d)) best = { ...item, d };
    };
    const b = getBattle();
    if (!b) return null;
    for (const e of b.enemies) { const m = enemies.get(e.id); if (e.alive && m) test(m.group.position.clone().setY(5), { enemy: e }, m.radius); }
    for (const d of b.drops) { const m = drops.get(d.id); if (m) test(m.position, { drop: d }, 6); }
    return best;
  }

  return { update, hitTest, pickInCone, dispose() { off(); clearAll(); } };
}
