// Island terrain + set dressing, extruded 1:1 from the same detailCoastline() the Sea Chart draws.
// Terrain: earcut triangulation of the exact coastline with interior Steiner points (single-point
// holes), heights from heightAt(), flat-shaded vertex colours from the region palette.
// Features: low-poly 3D props for every blueprint feature type, plus the K-11 hideout wings that
// grow with guild.hideout_upgrades.

import * as THREE from 'three';
import earcut from 'three/src/extras/lib/earcut.js';
import { allCoastlines, heightAt, offsetPolygon, outwardNormals, pointInPolygon } from '../core/islandShape.js';
import { hashString, mulberry32 } from '../core/mathUtil.js';
import { mat, glow, ghost, box, cyl, cone, ball, mesh, colorFaces, canvasTexture } from './lowpoly.js';
import { buildPet } from './petMesh.js';
import { buildIslandLife } from './islandLife.js';

const SUNKEN = new Set(['sunken_shrine', 'sunken_treasury']);
const vcol = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });

function terrainColor(pal, y, maxH, volcanic, x, z, profile) {
  if (y < 3) return pal.shallows;
  if (y < 11) return pal.sand;
  // patchy 60-unit colour cells (flat, blocky PS1 look) instead of long random slivers
  const cell = Math.sin(Math.floor(x / 60) * 12.9898 + Math.floor(z / 60) * 78.233) * 43758.5453;
  const n = cell - Math.floor(cell);
  const t = y / Math.max(40, maxH);
  if (volcanic) return t > 0.75 ? '#3a2a26' : t > 0.4 ? pal.rock : n < 0.5 ? '#4a3a32' : pal.grass;
  if (profile === 'tiered' && t > 0.3) return n < 0.5 ? '#9d9a8e' : '#8d8a80'; // bare rock massif
  if (t > 0.78) return pal.rock;
  if (t > 0.42) return n < 0.6 ? pal.foliage : pal.grass;
  return n < 0.15 ? pal.foliage : pal.grass;
}

/** Build the terrain mesh for one coastline polygon (dx/dz relative to island centre). */
function terrainFor(loc, poly, pal, maxH, sink) {
  // Bowyer–Watson Delaunay over the boundary plus interior samples: well-shaped triangles,
  // no fan slivers, no cracks, and real interior vertices for the peaks.
  const pts = poly.map(([x, z]) => [x, z]);
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, z] of poly) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); }
  const step = Math.max(30, Math.max(maxX - minX, maxZ - minZ) / 18);
  const jr = mulberry32(hashString(loc.id + poly.length));
  for (let x = minX + step * 0.5; x < maxX; x += step) for (let z = minZ + step * 0.5; z < maxZ; z += step) {
    const px = x + (jr() - 0.5) * step * 0.5, pz = z + (jr() - 0.5) * step * 0.5;
    if (pointInPolygon(px, pz, poly)) pts.push([px, pz]);
  }
  // peak summits and rings: the jittered grid alone misses them and the mountain flattens out
  for (const pk of loc.blueprint.peaks) {
    if (!pointInPolygon(pk.dx, pk.dz, poly)) continue;
    pts.push([pk.dx, pk.dz]);
    for (const rk of [0.45, 0.8]) for (let a = 0; a < 6; a++) {
      const ang = (a / 6) * Math.PI * 2;
      const x = pk.dx + Math.cos(ang) * pk.radius * rk, z = pk.dz + Math.sin(ang) * pk.radius * rk;
      if (pointInPolygon(x, z, poly)) pts.push([x, z]);
    }
  }
  const npts = pts.length;
  const m = Math.max(maxX - minX, maxZ - minZ) * 4;
  const scx = (minX + maxX) / 2, scz = (minZ + maxZ) / 2;
  const P = [...pts, [scx - m, scz - m], [scx + m, scz - m], [scx, scz + m]];
  let tlist = [[P.length - 3, P.length - 2, P.length - 1]];
  const inCirc = (t, p) => {
    const [ax, az] = P[t[0]], [bx, bz] = P[t[1]], [cx2, cz2] = P[t[2]];
    const d = 2 * (ax * (bz - cz2) + bx * (cz2 - az) + cx2 * (az - bz));
    if (Math.abs(d) < 1e-9) return false;
    const ux = ((ax * ax + az * az) * (bz - cz2) + (bx * bx + bz * bz) * (cz2 - az) + (cx2 * cx2 + cz2 * cz2) * (az - bz)) / d;
    const uz = ((ax * ax + az * az) * (cx2 - bx) + (bx * bx + bz * bz) * (ax - cx2) + (cx2 * cx2 + cz2 * cz2) * (bx - ax)) / d;
    const r2 = (ax - ux) ** 2 + (az - uz) ** 2;
    return (p[0] - ux) ** 2 + (p[1] - uz) ** 2 < r2 - 1e-6;
  };
  for (let i = 0; i < npts; i++) {
    const edges = new Map();
    for (let ti = tlist.length - 1; ti >= 0; ti--) {
      const t = tlist[ti];
      if (!inCirc(t, P[i])) continue;
      for (const [a, b] of [[t[0], t[1]], [t[1], t[2]], [t[2], t[0]]]) {
        const k = a < b ? `${a},${b}` : `${b},${a}`;
        if (edges.has(k)) edges.set(k, null); else edges.set(k, [a, b]);
      }
      tlist.splice(ti, 1);
    }
    for (const e of edges.values()) if (e) tlist.push([e[0], e[1], i]);
  }
  const tris = [];
  for (const t of tlist) {
    if (t.some((i) => i >= npts)) continue;
    const cx3 = (P[t[0]][0] + P[t[1]][0] + P[t[2]][0]) / 3;
    const cz3 = (P[t[0]][1] + P[t[1]][1] + P[t[2]][1]) / 3;
    if (!pointInPolygon(cx3, cz3, poly)) continue;
    tris.push(t[0], t[1], t[2]);
  }
  const hs = new Float32Array(npts);
  for (let i = 0; i < npts; i++) {
    if (i < poly.length) { hs[i] = 1.5; continue; }
    const h = heightAt(loc, pts[i][0], pts[i][1]);
    hs[i] = h < 0 ? -6 : h;
  }
  const pos = [];
  for (let i = 0; i < tris.length; i += 3) {
    // CCW in (x,z); for +y normals the (x,z)->(x,y,z) winding must be reversed
    for (const k of [tris[i], tris[i + 2], tris[i + 1]]) pos.push(pts[k][0], hs[k] - sink, pts[k][1]);
  }
  // skirt down to the seabed so the island never floats
  for (let i = 0; i < poly.length; i++) {
    const [ax, az] = poly[i], [bx, bz] = poly[(i + 1) % poly.length];
    pos.push(ax, 1.5 - sink, az, bx, -30 - sink, bz, bx, 1.5 - sink, bz);
    pos.push(ax, 1.5 - sink, az, ax, -30 - sink, az, bx, -30 - sink, bz);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  // fix any upside-down triangles (winding differs with polygon orientation)
  const a = geo.attributes.position.array;
  for (let i = 0; i < a.length - 9 * poly.length * 2; i += 9) {
    const ux = a[i + 3] - a[i], uz = a[i + 5] - a[i + 2], vx = a[i + 6] - a[i], vz = a[i + 8] - a[i + 2];
    if (ux * vz - uz * vx > 0) for (let k = 0; k < 3; k++) { const t = a[i + 3 + k]; a[i + 3 + k] = a[i + 6 + k]; a[i + 6 + k] = t; }
  }
  // Smooth per-vertex palette colours (flat-shaded normals): no hard bands or sliver stripes.
  const pp = geo.attributes.position;
  const cols = new Float32Array(pp.count * 3);
  const tint = new THREE.Color();
  for (let i = 0; i < pp.count; i++) {
    tint.set(terrainColor(pal, pp.getY(i) + sink, maxH, loc.volcanic, pp.getX(i), pp.getZ(i), loc.blueprint.profile));
    cols[i * 3] = tint.r; cols[i * 3 + 1] = tint.g; cols[i * 3 + 2] = tint.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, vcol);
}

/** Two-tone reef apron: pale turquoise sandbar flat at y = -1.5, then a deeper shelf. */
function shoalFor(poly, pal) {
  // a fixed-width band along smoothed shore normals: hugs coves and bays instead of flooding them
  const raw = outwardNormals(poly), n = poly.length;
  const nrm = raw.map((_, i) => {
    let x = 0, z = 0;
    for (let k = -3; k <= 3; k++) { const v = raw[(i + k + n) % n]; x += v[0]; z += v[1]; }
    const l = Math.hypot(x, z) || 1; return [x / l, z / l];
  });
  const flat = offsetPolygon(poly, 26, nrm);
  const outer = offsetPolygon(poly, 64, nrm);
  const pos = [];
  for (let i = 0; i < poly.length; i++) {
    const j = (i + 1) % poly.length;
    const a = [poly[i][0], -1.5, poly[i][1]], b = [poly[j][0], -1.5, poly[j][1]];
    const c = [flat[j][0], -1.5, flat[j][1]], d = [flat[i][0], -1.5, flat[i][1]];
    pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    const e = [flat[j][0], -1.5, flat[j][1]], f = [flat[i][0], -1.5, flat[i][1]];
      const g1 = [outer[j][0], -13, outer[j][1]], h1 = [outer[i][0], -13, outer[i][1]];
    pos.push(...f, ...e, ...g1, ...f, ...g1, ...h1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  // drawn after the sea (renderOrder 2) so the pale sandbar reads through the water
  const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: '#bff2e4', flatShading: true, side: THREE.DoubleSide, transparent: true, opacity: 0.36, depthWrite: false }));
  m.renderOrder = 2;
  return m;
}

/**
 * A traced sheltered lagoon: one pale turquoise sandbar sheet just under the islet aprons,
 * skirted by a sloped rim down to the deep water so the flat reads as a raised reef.
 */
function reefFlat(poly) {
  const tri = earcut(poly.flat());
  const pos = [];
  for (const i of tri) pos.push(poly[i][0], -1.7, poly[i][1]);
  let sx = 0, sz = 0;
  for (const [x, z] of poly) { sx += x; sz += z; }
  const mx = sx / poly.length, mz = sz / poly.length;
  const rim = poly.map(([x, z]) => { const d = Math.hypot(x - mx, z - mz) || 1; return [x + ((x - mx) / d) * 34, z + ((z - mz) / d) * 34]; });
  for (let i = 0; i < poly.length; i++) {
    const j = (i + 1) % poly.length;
    pos.push(poly[i][0], -1.7, poly[i][1], poly[j][0], -1.7, poly[j][1], rim[j][0], -12, rim[j][1]);
    pos.push(poly[i][0], -1.7, poly[i][1], rim[j][0], -12, rim[j][1], rim[i][0], -12, rim[i][1]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: '#9fe8d8', flatShading: true, side: THREE.DoubleSide, transparent: true, opacity: 0.3, depthWrite: false }));
  m.renderOrder = 2;
  return m;
}

// ───────────────────────────── Feature props ─────────────────────────────

const STONE = '#8f887a', DSTONE = '#4c4844', WOOD = '#7a5634', DWOOD = '#3e2816', BONE = '#e9e0c4', ROOF = '#7a2e22';

function hut(w, d, h, wall, roof) {
  const g = new THREE.Group();
  g.add(box(w, h, d, mat(wall), 0, h / 2, 0));
  const r = cone(Math.max(w, d) * 0.78, h * 0.8, mat(roof), 0, h + h * 0.4, 0, 4); r.rotation.y = Math.PI / 4; g.add(r);
  return g;
}
function tower(r, h, col, cap = true) {
  const g = new THREE.Group();
  g.add(cyl(r * 0.9, r, h, mat(col), 0, h / 2, 0, 7));
  if (cap) for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2; g.add(box(r * 0.4, r * 0.4, r * 0.4, mat(col), Math.cos(a) * r * 0.85, h + r * 0.2, Math.sin(a) * r * 0.85)); }
  return g;
}
function wallSeg(len, h, col) { return box(len, h, h * 0.35, mat(col), 0, h / 2, 0); }
function arch(span, h, thick, col) {
  const g = new THREE.Group();
  const geo = new THREE.TorusGeometry(span / 2, thick, 4, 9, Math.PI);
  g.add(mesh(geo, mat(col), 0, h - span / 2, 0));
  g.add(box(thick * 1.8, h - span / 2, thick * 1.8, mat(col), -span / 2, (h - span / 2) / 2, 0));
  g.add(box(thick * 1.8, h - span / 2, thick * 1.8, mat(col), span / 2, (h - span / 2) / 2, 0));
  return g;
}
function ribcage(len, h) {
  const g = new THREE.Group();
  for (let i = 0; i < 8; i++) {
    const z = -len / 2 + (i / 7) * len, r = h * (0.6 + 0.4 * Math.sin((i / 7) * Math.PI));
    const rib = mesh(new THREE.TorusGeometry(r, r * 0.06, 3, 8, Math.PI), mat(BONE), 0, 0, z);
    g.add(rib);
  }
  g.add(box(r0(len), len * 0.05, len, mat(BONE), 0, h * 0.95, 0));
  return g;
}
const r0 = (len) => len * 0.05;
function galleonWreck(L) {
  const g = new THREE.Group();
  g.add(box(L * 0.22, L * 0.15, L, mat(DWOOD), 0, L * 0.06, 0));
  g.add(box(L * 0.2, L * 0.12, L * 0.25, mat(WOOD), 0, L * 0.18, L * 0.35));
  const m = cyl(0.8, 1.2, L * 0.5, mat(DWOOD), 0, L * 0.3, -L * 0.1, 5); m.rotation.z = 0.7; g.add(m);
  g.rotation.z = 0.35;
  return g;
}
function lanternPost(color = '#ffb347', h = 10) {
  const g = new THREE.Group();
  g.add(cyl(0.4, 0.5, h, mat(DWOOD), 0, h / 2, 0, 4), ball(1.1, glow(color), 0, h + 0.8, 0));
  return g;
}
function dock(len = 70) {
  const g = new THREE.Group();
  g.add(box(10, 1.2, len, mat(WOOD), 0, 2.2, 0));
  for (let z = -len / 2; z <= len / 2; z += 10) for (const x of [-5, 5]) g.add(cyl(0.7, 0.7, 12, mat(DWOOD), x, -2.5, z, 4));
  g.add(lanternPost('#ffb347', 8).translateZ(len / 2 - 3).translateX(4));
  return g;
}

/** Hideout wings driven by hideout_upgrades. */
export function hideoutWings(up, pets, flameColor, slots = null) {
  const at = (k, d) => slots?.[k] || d;   // [x, z] per wing: a redesigned island supplies its own slots
  const g = new THREE.Group();
  const L = (k) => up?.[k] || 0;
  // Tavern wing: roof gains storeys and banners per level
  const tav = new THREE.Group(); tav.name = 'wing_tavern';
  const lv = L('tavern');
  tav.add(box(46, 16, 34, mat('#9a7a56'), 0, 8, 0));
  for (let i = 0; i < Math.max(1, lv); i++) {
    const r = cone(34 - i * 4, 12, mat(i % 2 ? '#8a3a2a' : ROOF), 0, 22 + i * 9, 0, 4); r.rotation.y = Math.PI / 4; tav.add(r);
  }
  for (let i = 0; i < lv; i++) {
    tav.add(cyl(0.4, 0.4, 16, mat(DWOOD), -20 + i * 10, 22, -18, 4));
    tav.add(box(0.2, 7, 4.5, mat(['#b3261e', '#c9a227', '#2a6a9a', '#3e8a3e', '#6a3a8a'][i % 5]), -20 + i * 10, 26, -15.5));
  }
  for (const x of [-12, 12]) tav.add(box(4, 4, 0.4, glow('#ffcf7a', 0.9), x, 9, -17.3));
  tav.position.set(at('tavern', [-150, 120])[0], 0, at('tavern', [-150, 120])[1]);
  g.add(tav);

  // Drydock: slipways + cranes
  const dd = new THREE.Group(); dd.name = 'wing_drydock';
  const dl = L('drydock');
  for (let i = 0; i < Math.max(1, Math.ceil(dl / 2)); i++) {
    const slip = box(14, 1.5, 80, mat(WOOD), i * 20, 1, 0); slip.rotation.x = -0.12; dd.add(slip);
    for (let k = 0; k < 4; k++) dd.add(box(1.2, 8, 1.2, mat(DWOOD), i * 20 + (k % 2 ? 6 : -6), 3, -30 + (k > 1 ? 40 : 0)));
  }
  for (let i = 0; i < dl; i++) {
    const crane = new THREE.Group();
    crane.add(box(2, 34, 2, mat(DWOOD), 0, 17, 0));
    const arm = box(30, 1.6, 1.6, mat(WOOD), 12, 33, 0); crane.add(arm);
    crane.add(box(0.2, 14, 0.2, mat('#222'), 26, 26, 0), box(3, 3, 3, mat('#5a4a3a'), 26, 18, 0));
    crane.position.set(-12 + i * 14, 0, -30 + (i % 2) * 40); crane.rotation.y = i * 0.9;
    dd.add(crane);
  }
  dd.position.set(at('drydock', [150, 140])[0], 0, at('drydock', [150, 140])[1]);
  g.add(dd);

  // Arena brazier beacon on the arena arch (size/brightness per beacon level)
  const bl = L('beacon');
  const bz = new THREE.Group(); bz.name = 'wing_beacon';
  bz.add(cyl(3, 6, 10, mat(DSTONE), 0, 5, 0, 6));
  bz.add(cyl(6 + bl, 3, 4, mat('#2a2622'), 0, 12, 0, 6));
  const fire = cone(4 + bl * 1.6, 8 + bl * 4, glow(flameColor || '#ff9a3a', 0.9), 0, 16 + bl * 2, 0, 5);
  bz.add(fire);
  const fl = new THREE.PointLight(flameColor || '#ff9a3a', 2 + bl, 160 + bl * 60, 1.4); fl.position.set(0, 22, 0); bz.add(fl);
  bz.position.set(at('beacon', [0, 40])[0], 64, at('beacon', [0, 40])[1]);
  bz.userData.fire = fire;
  g.add(bz);

  // Armory: cannon racks + forge chimney
  const ar = new THREE.Group(); ar.name = 'wing_armory';
  const al = L('armory');
  ar.add(box(30, 12, 22, mat(STONE), 0, 6, 0));
  const ch = box(5, 18 + al * 6, 5, mat(DSTONE), 10, 9 + al * 3, 6); ar.add(ch);
  ar.add(box(3, 2, 3, glow('#ff6a1a'), 10, 18 + al * 6, 6));
  for (let i = 0; i < al * 2; i++) {
    const c = cyl(0.9, 1.2, 9, mat('#2c2a28'), -14 + i * 4, 2, -16, 6); c.rotation.x = Math.PI / 2 - 0.1; ar.add(c);
    ar.add(box(3, 1.4, 6, mat(DWOOD), -14 + i * 4, 0.7, -15));
  }
  ar.position.set(at('armory', [-110, -170])[0], 0, at('armory', [-110, -170])[1]);
  g.add(ar);

  // Menagerie: perches showing unlocked pets
  const me = new THREE.Group(); me.name = 'wing_menagerie';
  const ml = L('menagerie');
  if (ml > 0) {
    me.add(cyl(28, 30, 2, mat('#7a8a5a'), 0, 1, 0, 8));
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; me.add(box(0.8, 6, 0.8, mat(DWOOD), Math.cos(a) * 28, 4, Math.sin(a) * 28)); }
    const shown = pets.slice(0, 2 + ml * 2);
    shown.forEach((p, i) => {
      const a = (i / Math.max(1, shown.length)) * Math.PI * 2;
      const perch = new THREE.Group();
      perch.add(cyl(0.5, 0.6, 5, mat(DWOOD), 0, 2.5, 0, 4), box(5, 0.6, 5, mat(WOOD), 0, 5.2, 0));
      const pet = buildPet(p, { scale: 2.2 }); pet.position.y = 5.5; pet.rotation.y = -a;
      perch.add(pet); perch.userData.pet = pet;
      perch.position.set(Math.cos(a) * 16, 2, Math.sin(a) * 16);
      me.add(perch);
    });
  } else {
    me.add(box(20, 1, 20, mat('#6a5a3a'), 0, 0.5, 0));
    for (let i = 0; i < 4; i++) me.add(box(0.6, 6, 0.6, mat(DWOOD), (i % 2 ? 9 : -9), 3, i > 1 ? 9 : -9));
  }
  me.position.set(at('menagerie', [130, -150])[0], 0, at('menagerie', [130, -150])[1]);
  g.add(me);
  return g;
}

function featureMesh(loc, f, ctx) {
  const rnd = mulberry32(hashString(`${loc.id}:${f.type}:${f.dx}:${f.dz}`));
  const g = new THREE.Group();
  const R = loc.blueprint.radius || 300;
  switch (f.type) {
    case 'sea_spire': {
      const h = f.height || 240;
      for (let i = 0; i < 4; i++) g.add(cyl(26 - i * 5, 34 - i * 5, h / 4, mat(i % 2 ? STONE : '#a49a88'), 0, -20 + (i + 0.5) * (h / 4), 0, 6));
      g.add(cyl(30, 30, 4, mat(WOOD), 0, h - 18, 0, 8));
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; g.add(box(1, 6, 1, mat(DWOOD), Math.cos(a) * 28, h - 13, Math.sin(a) * 28)); }
      g.position.y = -20 - ctx.ground;
      g.userData.top = h - 20;
      break;
    }
    case 'sky_bridge': {
      const span = f.span || 220, y = 220;
      for (let i = 0; i < 12; i++) {
        const t = i / 11, sag = Math.sin(t * Math.PI) * 14;
        g.add(box(4, 1, span / 12 + 1, mat(i % 2 ? WOOD : '#8e6a44'), 0, y - sag, -span / 2 + t * span));
      }
      for (const x of [-3, 3]) for (let i = 0; i < 6; i++) { const t = i / 5; g.add(box(0.3, 0.3, span / 5, mat('#c9b890'), x, y + 5 - Math.sin((t + 0.1) * Math.PI) * 14, -span / 2 + t * span + span / 10)); }
      g.position.y = -ctx.ground;
      break;
    }
    case 'tavern': {
      if (loc.type === 'guild_hideout') {
        const t = hut(40, 30, 14, '#9a7a56', ROOF); t.position.y = 228; g.add(t); // tavern atop the spire bridge
        g.add(box(3, 3, 0.4, glow('#ffcf7a'), -8, 234, -15.4), box(3, 3, 0.4, glow('#ffcf7a'), 8, 234, -15.4));
        for (const sx of [-26, 26]) { const b = lanternPost('#ffcf7a', 8); b.position.set(sx, 226, -4); g.add(b); }
        g.position.y = -ctx.ground;
      } else {
        g.add(hut(30, 22, 12, '#a6845e', ROOF), box(3, 3, 0.4, glow('#ffcf7a'), 0, 7, -11.3), lanternPost('#ffb347', 9).translateX(18));
      }
      break;
    }
    case 'arena_arch': {
      g.add(arch(80, 64, 6, STONE));
      for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; g.add(box(6, 10 + (i % 3) * 4, 6, mat(STONE), Math.cos(a) * 70, 5, 40 + Math.sin(a) * 40)); }
      g.add(cyl(60, 62, 2, mat('#c9b48a'), 0, 1, 40, 10));
      break;
    }
    case 'dock': g.add(dock(f.length || (R > 400 ? 90 : 60))); g.position.y = -ctx.ground; break;
    case 'pier': { // wide pier with driven pilings, handrails and an optional west side-platform shack
      const len = f.length || 80;
      g.add(box(11, 1.6, len, mat(WOOD), 0, 1.2, 0));
      for (const x of [-5, 5]) g.add(box(1.4, 1.2, len, mat(DWOOD), x, 0.1, 0));
      for (let z = -len / 2; z <= len / 2 + 1; z += 12) for (const x of [-5, 5]) g.add(box(1.6, 30, 1.6, mat(DWOOD), x, -14, z));
      const posts = Math.max(1, Math.round(len / 22));
      for (let i = 0; i <= posts; i++) {
        const z = -len / 2 + (i / posts) * len;
        for (const x of [-5.2, 5.2]) g.add(box(1.2, 7, 1.2, mat(DWOOD), x, 5.4, z));
        g.add(box(10.8, 0.7, 0.8, mat('#c9b890'), 0, 9, z));
      }
      if (f.side) {
        const sl = f.side, at = len * (f.sideAt ?? 0.16);
        g.add(box(sl + 12, 1.6, 22, mat(WOOD), -sl / 2 - 11, 1.2, at));
        for (const dx of [-sl - 14, -sl * 0.5 - 8]) for (const dz of [-9, 9]) g.add(box(1.6, 30, 1.6, mat(DWOOD), dx, -14, at + dz));
        const shack = hut(18, 16, 10, '#9a7550', ROOF); shack.position.set(-sl - 6, 2.4, at); g.add(shack);
      }
      g.add(lanternPost('#ffb347', 9).translateZ(-len / 2 + 4).translateX(3.6));
      g.position.y = -ctx.ground + 1.4;
      break;
    }
    case 'wood_bridge': { // chunky trestle walkway: wide deck, stringers, handrails, pilings to the seabed
      const len = f.length || 120, n = Math.max(4, Math.round(len / 12));
      for (let i = 0; i < n; i++) g.add(box(12, 1.6, len / n + 1.2, mat(i % 2 ? WOOD : '#8e6a44'), 0, 1.2, -len / 2 + (i + 0.5) * (len / n)));
      for (const x of [-5.4, 5.4]) g.add(box(1.6, 1.4, len, mat(DWOOD), x, 0.1, 0));
      const posts = Math.max(2, Math.round(len / 26));
      for (let i = 0; i <= posts; i++) {
        const z = -len / 2 + (i / posts) * len;
        for (const x of [-5.4, 5.4]) {
          g.add(box(1.5, 30, 1.5, mat(DWOOD), x, -14, z));
          g.add(box(1.2, 9, 1.2, mat(DWOOD), x, 6.4, z));
        }
        g.add(box(11.6, 0.8, 0.9, mat('#c9b890'), 0, 10.4, z));
      }
      g.position.y = -ctx.ground + 1.4;
      break;
    }
    case 'boulder': { // rounded granite mass; f.height lifts it into a tall vertical dome monolith
      const r = f.radius || 22, h = f.height || r * 1.35, col = f.color || '#b9b0a0';
      if (f.crag) { g.add(cragMassif(r, h, f.color || "#cfbf98", rnd)); break; }
      if (f.spire) { // jagged rock spire: tapered stacks leaning on each other
        g.add(cone(r, h * 0.56, mat(col), 0, h * 0.28, 0, 6));
        g.add(cone(r * 0.56, h * 0.46, mat(col), -r * 0.46, h * 0.17, r * 0.24, 5));
        g.add(cone(r * 0.44, h * 0.36, mat(col), r * 0.5, h * 0.12, -r * 0.26, 5));
      } else if (h > r * 2.2) {
        g.add(cyl(r * 0.82, r, h * 0.6, mat(col), 0, h * 0.3, 0, 7));
        g.add(cyl(r * 0.7, r * 0.82, h * 0.28, mat(col), 0, h * 0.74, 0, 7));
        g.add(cone(r * 0.7, h * 0.16, mat(col), 0, h * 0.96, 0, 7));
      } else {
        const b = mesh(new THREE.IcosahedronGeometry(r, 1), mat(col), 0, h * 0.5, 0);
        b.scale.set(1.05, h / (2 * r), 0.9); b.rotation.y = rnd() * 3; g.add(b);
      }
      break;
    }
    case 'lantern_post': g.add(lanternPost(ctx.flameColor || '#ffb347', 14)); break;
    case 'memorial_statue': {
      g.add(box(18, 8, 18, mat(STONE), 0, 4, 0), box(14, 3, 14, mat('#a49a88'), 0, 9.5, 0));
      const dog = buildPet({ species: 'dog', breed: 'inu', colors: { primary: '#d4a017', secondary: '#d4a017', accent: '#d4a017' } }, { scale: 6, solid: '#d4a017' });
      dog.position.y = 11; g.add(dog);
      g.add(lanternPost('#ffd86a', 8).translateX(10).translateZ(-10), lanternPost('#ffd86a', 8).translateX(-10).translateZ(-10));
      g.userData.statue = dog;
      break;
    }
    case 'dark_fortress': {
      const r = f.radius || 100;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const t = tower(14, 50 + (i % 2) * 20, '#2a2630'); t.position.set(Math.cos(a) * r * 0.7, 0, Math.sin(a) * r * 0.7); g.add(t);
        const w = wallSeg(r * 0.75, 30, '#38323c'); w.position.set(Math.cos(a + Math.PI / 6) * r * 0.6, 0, Math.sin(a + Math.PI / 6) * r * 0.6); w.rotation.y = -(a + Math.PI / 6) + Math.PI / 2; g.add(w);
      }
      const keep = tower(26, 90, '#241f2a'); g.add(keep);
      g.add(cone(30, 40, mat('#1a1620'), 0, 110, 0, 6));
      for (let i = 0; i < 8; i++) g.add(box(3, 5, 0.4, glow('#7dffd8', 0.8), Math.cos(i) * 27, 30 + (i % 4) * 14, Math.sin(i) * 27));
      break;
    }
    case 'chalice_beacon': {
      const h = f.height || 220;
      g.add(cyl(6, 10, h, mat('#2a2630'), 0, h / 2, 0, 6));
      const pts = [[0, 0], [14, 0], [4, 6], [4, 14], [26, 24], [30, 44], [26, 46], [0, 30]].map(([x, y]) => new THREE.Vector2(x, y));
      g.add(mesh(new THREE.LatheGeometry(pts, 7), mat('#6a5a2a', { emissive: '#2a1a00' }), 0, h, 0));
      const flame = cone(20, 46, glow('#7dffd8', 0.85), 0, h + 64, 0, 6); g.add(flame);
      const l = new THREE.PointLight('#7dffd8', 4, 600, 1.2); l.position.set(0, h + 60, 0); g.add(l);
      g.userData.flame = flame;
      break;
    }
    case 'ruined_battlement': for (let i = 0; i < 5; i++) { const w = wallSeg(30, 10 + rnd() * 14, STONE); w.position.set(i * 26 - 52, 0, rnd() * 10); w.rotation.y = rnd() * 0.3; g.add(w); } break;
    case 'collapsed_tower': { const t = tower(14, 34, STONE, false); t.rotation.z = 0.25; g.add(t); for (let i = 0; i < 6; i++) g.add(box(6, 4, 5, mat(STONE), 20 + i * 6, 2, (rnd() - 0.5) * 20)); break; }
    case 'fallen_lantern': { const t = lanternPost('#7a6a4a', 40); t.rotation.z = 1.35; t.position.y = 4; g.add(t); break; }
    case 'fort_battlement': {
      const r = 60;
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        const t = tower(10, 34, STONE); t.position.set(Math.cos(a) * r, 0, Math.sin(a) * r); g.add(t);
        const w = wallSeg(r * 1.3, 20, '#9a9284'); w.position.set(Math.cos(a + Math.PI / 4) * r * 0.72, 0, Math.sin(a + Math.PI / 4) * r * 0.72); w.rotation.y = -(a + Math.PI / 4) + Math.PI / 2; g.add(w);
      }
      g.add(box(30, 26, 30, mat('#8a8274'), 0, 13, 0));
      break;
    }
    case 'skull_tower': { g.add(tower(12, 40, DSTONE)); g.add(ball(10, mat(BONE), 0, 52, 0, 0)); g.add(ball(2.4, glow('#ff4a3a'), -3.5, 52, -8), ball(2.4, glow('#ff4a3a'), 3.5, 52, -8)); break; }
    case 'lantern_tower': { g.add(tower(9, 44, '#9a9284', false)); g.add(cyl(7, 7, 8, glow('#ffd27a', 0.9), 0, 48, 0, 6), cone(9, 8, mat(ROOF), 0, 56, 0, 6)); break; }
    case 'canyon': {
      for (const side of [-1, 1]) for (let i = 0; i < 5; i++) g.add(box(30, 50 + rnd() * 40, 40, mat(i % 2 ? '#b07a4a' : '#9a6a3e'), side * ((f.radius || 60) + 10), 20, -80 + i * 40));
      break;
    }
    case 'rope_bridge': for (let i = 0; i < 14; i++) g.add(box(5, 0.8, 7, mat(WOOD), 0, 70 - Math.sin((i / 13) * Math.PI) * 8, -45 + i * 7)); break;
    case 'waterfall': break; // a full cliff cascade is built by islandLife.js
    case 'cliff_path': { // stepped trail: plank treads and short posts, tilted to the bank in buildIsland
      const len = f.length || 90, n = Math.max(6, Math.round(len / 9));
      for (let i = 0; i < n; i++) {
        const z = -len / 2 + (i + 0.5) * (len / n);
        g.add(box(8, 1, len / n + 1.4, mat(i % 2 ? '#a89a7a' : '#8e8266'), 0, 0.5, z));
        if (i % 3 === 0) for (const x of [-4.2, 4.2]) g.add(box(0.6, 4, 0.6, mat(DWOOD), x, -1, z));
      }
      break;
    }
    case 'lagoon': break; // carved by heightAt
    case 'sea_arch': case 'stone_arch': {
      const k = f.scale || 1;
      const s = (f.type === 'sea_arch' ? 90 : 70) * k;
      const a = arch(s, s * 0.9, s * 0.12, '#a69a84');
      a.position.y = f.type === 'sea_arch' ? -ctx.ground - 6 : 0;
      g.add(a);
      break;
    }
    case 'hollow': g.add(mesh(new THREE.SphereGeometry(40, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2), mat('#7a6a54', { side: THREE.DoubleSide }), 0, 0, 0)); break;
    case 'giant_ribcage': g.add(ribcage(140, 40)); g.position.y = -ctx.ground - 4; break;
    case 'giant_skull': { g.add(ball(34, mat(BONE), 0, 18, 0, 1)); g.add(ball(9, mat('#1a1610'), -12, 22, -28), ball(9, mat('#1a1610'), 12, 22, -28)); g.add(box(44, 10, 30, mat(BONE), 0, -2, -26)); break; }
    case 'beached_galleon': { const w = galleonWreck(f.length || 90); w.scale.setScalar(1 + (f.length || 90) / 400); g.add(w); break; }
    case 'shipwreck_debris': for (let i = 0; i < 6; i++) { const b = box(4 + rnd() * 8, 2, 16 + rnd() * 20, mat(i % 2 ? DWOOD : WOOD), (rnd() - 0.5) * 50, 1, (rnd() - 0.5) * 50); b.rotation.set(rnd() * 0.6, rnd() * 3, rnd() * 0.4); g.add(b); } g.position.y = -ctx.ground; break;
    case 'lookout': { for (const [x, z] of [[-5, -5], [5, -5], [-5, 5], [5, 5]]) g.add(box(1.2, 28, 1.2, mat(DWOOD), x, 14, z)); g.add(box(14, 1.2, 14, mat(WOOD), 0, 28, 0)); const r = cone(11, 8, mat(ROOF), 0, 36, 0, 4); r.rotation.y = Math.PI / 4; g.add(r); break; }
    case 'caldera': {
      const r = f.radius || 70;
      g.add(mesh(new THREE.CylinderGeometry(r * 0.7, r, 26, 9, 1, true), mat('#3a2a26', { side: THREE.DoubleSide }), 0, 8, 0));
      const lava = cyl(r * 0.68, r * 0.68, 1, glow('#ff5a14'), 0, 16, 0, 9); g.add(lava);
      const l = new THREE.PointLight('#ff6a1a', 3, 500, 1.2); l.position.set(0, 40, 0); g.add(l);
      g.userData.lava = lava; g.userData.light = l;
      break;
    }
    case 'lava_flow': for (let i = 0; i < 8; i++) g.add(box(8, 1, 14, glow(i % 2 ? '#ff5a14' : '#ffa21a'), Math.sin(i * 0.6) * 8, 0.6, i * 12)); break;
    case 'geyser': { g.add(cyl(6, 8, 2, mat('#6a6058'), 0, 1, 0, 6)); const p = cone(4, 30, mat('#e8f4ff', { opacity: 0.6 }), 0, 16, 0, 5); g.add(p); g.userData.geyser = p; break; }
    case 'ash_field': for (let i = 0; i < 10; i++) g.add(cone(6 + rnd() * 6, 4 + rnd() * 6, mat('#5a524a'), (rnd() - 0.5) * 80, 2, (rnd() - 0.5) * 80, 5)); break;
    case 'merchant_stall': for (let i = 0; i < 3; i++) { const s = new THREE.Group(); s.add(box(10, 4, 6, mat(WOOD), 0, 2, 0)); for (const [x, z] of [[-5, -3], [5, -3], [-5, 3], [5, 3]]) s.add(box(0.5, 9, 0.5, mat(DWOOD), x, 4.5, z)); s.add(box(12, 0.4, 8, mat(['#b3261e', '#2a6a9a', '#c9a227'][i]), 0, 9, 0)); s.position.x = i * 16 - 16; g.add(s); } break;
    case 'trading_post': { // timber store with a porch, red roof, crates and barrels out front
      const k = f.small ? 0.8 : 1;
      const t = hut(24 * k, 18 * k, 10 * k, '#a07850', ROOF); g.add(t);
      g.add(box(24 * k, 0.8, 7 * k, mat(WOOD), 0, 0.4, -12.5 * k));
      for (const x of [-11 * k, 11 * k]) g.add(box(0.9, 7 * k, 0.9, mat(DWOOD), x, 3.5 * k, -15.5 * k));
      g.add(box(26 * k, 0.6, 8 * k, mat('#8a3a2a'), 0, 7.2 * k, -13 * k));
      for (let i = 0; i < 3; i++) g.add(box(3.4, 3.4, 3.4, mat(i % 2 ? '#8a6a3a' : '#a07a44'), -8 + i * 4.2, 1.7, -19 * k));
      g.add(cyl(1.8, 1.8, 4, mat('#6a4a2a'), 9 * k, 2, -19 * k, 7));
      break;
    }
    case 'shipwright': g.add(hut(28, 20, 12, '#8e7050', loc.type === 'outpost' ? '#6e3420' : '#4a5a6a')); g.add(box(10, 1, 40, mat(WOOD), 24, 1, 0)); break;
    case 'harbor': case 'bay': break;
    case 'palm_grove': break; // merged into the island's flora batch (islandLife.js)
    case 'cave': { g.add(ball(26, mat('#6a6052'), 0, 8, 0, 0)); g.add(box(14, 14, 4, mat('#120e0a'), 0, 6, -24)); break; }
    case 'smuggler_cave': { g.add(ball(22, mat('#5a5246'), 0, 6, 0, 0)); g.add(box(12, 12, 4, mat('#120e0a'), 0, 5, -20)); g.add(lanternPost('#ffb347', 6).translateZ(-26).translateX(8)); break; }
    case 'ruins': for (let i = 0; i < 6; i++) g.add(box(5, 6 + rnd() * 16, 5, mat(STONE), (rnd() - 0.5) * 60, 4, (rnd() - 0.5) * 60)); break;
    case 'skull_rock': { g.add(ball(26, mat('#a49a88'), 0, 18, 0, 0)); g.add(ball(7, mat('#1a1610'), -9, 22, -21), ball(7, mat('#1a1610'), 9, 22, -21)); break; }
    case 'tidepool': g.add(cyl(14, 14, 0.6, mat('#3fb0c0', { opacity: 0.8 }), 0, 0.5, 0, 7)); break;
    case 'shrine_entrance': case 'treasury_door': {
      const gold = f.type === 'treasury_door';
      g.add(box(22, 26, 10, mat(gold ? '#7a6a3a' : '#6a8a8a'), 0, 13, 0), box(10, 16, 2, glow(gold ? '#ffd86a' : '#7affd8', 0.8), 0, 8, -5.2));
      for (const x of [-14, 14]) g.add(cyl(2.5, 3, 30, mat(gold ? '#9a8a4a' : '#7aa0a0'), x, 15, -2, 6));
      g.position.y = -ctx.ground;
      break;
    }
    case 'mer_statue': { g.add(cyl(3, 4, 16, mat('#6a9a9a'), 0, 8, 0, 6), ball(4, mat('#6a9a9a'), 0, 20, 0), cone(5, 10, mat('#5a8a8a'), 0, 2, 4, 4).rotateX(0.6)); g.add(cyl(0.4, 0.4, 24, mat('#c9a227'), 5, 12, 0, 4)); g.position.y = -ctx.ground; break; }
    default: g.add(box(6, 6, 6, mat(STONE), 0, 3, 0));
  }
  // Outpost buildings read at island scale: tavern, shipwright, stalls and watchtowers x2.5
  if (loc.type === 'outpost' && (f.type === 'tavern' || f.type === 'shipwright' || f.type === 'merchant_stall' || f.type === 'lookout' || f.type === 'trading_post')) g.scale.setScalar(2.5);
  return g;
}

/**
 * Build a full island group in world coordinates.
 * @param {object} loc  worldMap location
 * @param {object} region worldMap region (palette)
 * @param {object} opts { hideout: {upgrades, pets[], flameColor}, washup: {kind,x,z}|null }
 */
// Faceted rock slab: base ring -> shoulder ring -> top ring (leaning, tapered) -> sloped cap. Flat-shaded, jittered.
function rockSlab(rb, h, taper, lean, rnd, col, n = 7, aspect = 1) {
  const rings = [[0, 1, 0], [h * 0.55, 1 - (1 - taper) * 0.45, 0.5], [h, taper, 1]];
  const pos = [], ring = (y, rs, lf) => {
    const out = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + (rnd() - 0.5) * 0.35, j = 0.82 + rnd() * 0.36;
      out.push([Math.cos(a) * rb * rs * j * aspect + lean[0] * lf, y + (rnd() - 0.5) * h * 0.04, Math.sin(a) * rb * rs * j + lean[1] * lf]);
    }
    return out;
  };
  const R = rings.map(([y, rs, lf]) => ring(y, rs, lf));
  const tri = (a, b, c) => pos.push(...a, ...b, ...c);
  for (let r = 0; r < 2; r++) for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, a = R[r][i], b = R[r][j], c = R[r + 1][j], d = R[r + 1][i];
    tri(a, b, c); tri(a, c, d);
  }
  const top = R[2], apex = [lean[0] + (rnd() - 0.5) * rb * taper * 0.3, h * (1.03 + rnd() * 0.05), lean[1] + (rnd() - 0.5) * rb * taper * 0.3];
  for (let i = 0; i < n; i++) tri(top[(i + 1) % n], top[i], apex);
  const bot = R[0], cen = [0, 0, 0];
  for (let i = 0; i < n; i++) tri(bot[(i + 1) % n], bot[i], cen);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.computeVertexNormals();
  return new THREE.Mesh(geo, mat(col));
}

/** Tall crag massif: a leaning main spire, a slimmer twin, a blocky butte, shoulder slabs and a vine ledge. */
function cragMassif(r, h, col, rnd) {
  const g = new THREE.Group();
  const shade = (k) => '#' + new THREE.Color(col).multiplyScalar(k).getHexString();
  const add = (m, x, y, z, ry = 0) => { m.position.set(x, y, z); m.rotation.y = ry; g.add(m); };
  add(rockSlab(r * 0.62, h, 0.3, [r * 0.1, -r * 0.06], rnd, shade(1.0), 7), r * 0.05, -h * 0.04, -r * 0.05);
  add(rockSlab(r * 0.4, h * 0.7, 0.34, [-r * 0.14, r * 0.04], rnd, shade(1.08), 6), -r * 0.62, -h * 0.04, r * 0.08);
  add(rockSlab(r * 0.42, h * 0.5, 0.72, [r * 0.05, 0], rnd, shade(0.95), 6), r * 0.72, -h * 0.04, -r * 0.08);
  for (let i = 0; i < 5; i++) {
    const a = 0.5 + i * 1.15 + rnd() * 0.3, d = r * (0.5 + rnd() * 0.18), hh = h * (0.28 + rnd() * 0.16);
    add(rockSlab(r * (0.26 + rnd() * 0.12), hh, 0.32, [Math.cos(a) * r * 0.05, Math.sin(a) * r * 0.05], rnd, shade(0.92 + rnd() * 0.2), 6), Math.cos(a) * d, -h * 0.04, Math.sin(a) * d, rnd() * 3);
  }
  return g;
}

export function buildIsland(loc, region, opts = {}) {
  const root = new THREE.Group();
  root.name = `island:${loc.id}`;
  root.position.set(loc.x, 0, loc.z);
  const pal = region.palette;
  const sunken = SUNKEN.has(loc.type);
  const sink = sunken ? 28 : 0;
  const maxH = Math.max(20, ...loc.blueprint.peaks.map((p) => p.height));
  const animated = [];

  for (const poly of allCoastlines(loc)) {
    root.add(terrainFor(loc, poly, pal, maxH, sink));
    root.add(shoalFor(poly, pal));
  }
  for (const flat of loc.blueprint.reef_flats || []) root.add(reefFlat(flat));

  for (const f of loc.blueprint.features) {
    let ground = heightAt(loc, f.dx, f.dz);
    ground = ground < 0 ? 0 : ground - sink;
    let build = f;
    let span = null;
    if (f.from && f.to) {
      // walk each end outward until it meets land: the fractal shoreline pulls back from the
      // traced pixel, so a deck that stops at the pixel floats over open water
      const dx = f.to[0] - f.from[0], dz = f.to[1] - f.from[1];
      const raw = Math.hypot(dx, dz) || 1, ux = dx / raw, uz = dz / raw;
      const reach = (p, sign) => {
        for (let k = 0; k <= 110; k += 4) {
          const x = p[0] + ux * sign * k, z = p[1] + uz * sign * k;
          if (heightAt(loc, x, z) >= 1.5) return [x + ux * sign * 4, z + uz * sign * 4];
        }
        return [p[0], p[1]];
      };
      const from = reach(f.from, -1), to = reach(f.to, 1);
      span = { length: Math.hypot(to[0] - from[0], to[1] - from[1]) + 2, from, to, ha: Math.max(0, heightAt(loc, from[0], from[1])), hb: Math.max(0, heightAt(loc, to[0], to[1])) };
      build = { ...f, length: Math.round(span.length), from, to };
    }
    const m = featureMesh(loc, build, { ground: Math.max(0, ground), flameColor: opts.hideout?.flameColor });
    // a span sits midway between its walked-out ends (they can move by different amounts)
    if (span) { m.position.x += (span.from[0] + span.to[0]) / 2; m.position.z += (span.from[1] + span.to[1]) / 2; }
    else { m.position.x += f.dx; m.position.z += f.dz; }
    if (span) {
      // local +Z must point at `to`, so the span ends land on the traced endpoints
      m.rotation.y = Math.atan2(f.to[0] - f.from[0], f.to[1] - f.from[1]);
      if (f.type === 'cliff_path') {
        // a trail lies on the slope: tilt it so the treads meet both ends
        m.rotation.x = -Math.atan2(span.hb - span.ha, span.length);
        m.position.y = (span.ha + span.hb) / 2 + 0.4;
      } else {
      // a deck between two banks follows the higher one; a deck that runs out to open water
      // stays low (a trestle, not a bridge on stilts), so it never rides up a dune
      const bothLand = span.ha > 1 && span.hb > 1;
      const deckTop = (bothLand ? Math.max(span.ha, span.hb) : Math.min(Math.max(span.ha, span.hb), 6)) + 0.8;
      m.position.y = deckTop - 2; // the deck surface is built at local y = 2
      // sloped landing at every bank end that does not meet the deck surface
      for (const [side, hgt] of [[-1, span.ha], [1, span.hb]]) {
        if (hgt < 0.5) continue; // open water: the pilings carry the deck
        const drop = deckTop - hgt;
        if (Math.abs(drop) < 1.2) continue;
        const run = Math.min(span.length * 0.45, Math.max(12, Math.min(40, Math.abs(drop) * 2.4)));
        const ground = 2 - drop; // bank height in group space
        const ramp = box(9.8, 1.1, Math.hypot(run, drop) + 3, mat(WOOD), 0, (2 + ground) / 2 - 0.5, side * (span.length / 2 - run / 2 + 1));
        ramp.rotation.x = Math.atan2(drop, run) * side;
        m.add(ramp);
        for (const x of [-4.2, 4.2]) m.add(box(0.9, 6, 0.9, mat(DWOOD), x, ground - 1.5, side * (span.length / 2 + 1)));
      }
      }
    } else {
      m.position.y += Math.max(0, ground);
      m.rotation.y = -(f.heading || 0);
    }
    // palms sit on the terrain individually
    m.children.forEach((c) => { if (c.userData.relGround) c.position.y = Math.max(0, heightAt(loc, f.dx + c.position.x, f.dz + c.position.z)) - Math.max(0, ground); });
    if (m.userData.flame || m.userData.lava || m.userData.water || m.userData.geyser || m.userData.statue) animated.push(m);
    root.add(m);
  }

  // region flora, waterfalls, wildlife, totems, paintings, camps, wrecks and today's wash-up
  const life = buildIslandLife(loc, region, { washup: opts.washup || null, maxH });
  if (sunken) life.group.position.y = -sink;
  root.add(life.finish());
  root.userData.life = life;
  const R = loc.blueprint.radius || 300;
  const camLocal = new THREE.Vector3();
  const rnd = mulberry32(hashString(loc.id) ^ 0x51);
  // low boulders breaking the surface across the reef flats
  const wet = Math.round(R / 40);
  const coast = allCoastlines(loc);
  for (let i = 0; i < wet; i++) {
    const a = rnd() * Math.PI * 2, rr = R * (1.02 + rnd() * 0.18); // reef heads hug the shore
    const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
    if (coast.some((c) => pointInPolygon(x, z, c))) continue;
    const s2 = 4 + rnd() * 8;
    // tops break the surface by about a unit: no boulder floating free of the seabed
    const rk = mesh(new THREE.IcosahedronGeometry(s2, 0), mat(pal.rock || '#8a867a'), x, 0.9 - s2 * 0.72, z);
    rk.scale.set(1, 0.72, 1);
    rk.rotation.set(rnd() * 0.4, rnd() * 6.28, rnd() * 0.4);
    root.add(rk);
  }


  if (loc.type === 'guild_hideout') {
    const wings = hideoutWings(opts.hideout?.upgrades, opts.hideout?.pets || [], opts.hideout?.flameColor, loc.blueprint.wing_slots);
    wings.children.forEach((w) => { w.position.y += Math.max(0, heightAt(loc, w.position.x, w.position.z)); });
    root.add(wings);
    root.userData.wings = wings;
  }

  /** @param camWorld  camera world position: wildlife only animates when you're close */
  root.userData.update = (t, camWorld = null) => {
    if (camWorld) camLocal.copy(camWorld).sub(root.position);
    life.update(t, camWorld ? camLocal : null, R + 900);
    for (const m of animated) {
      const u = m.userData;
      if (u.flame) u.flame.scale.set(1 + Math.sin(t * 5) * 0.08, 1 + Math.sin(t * 7) * 0.12, 1);
      if (u.lava) { u.lava.material.color.setHSL(0.04 + Math.sin(t) * 0.01, 1, 0.5 + Math.sin(t * 2) * 0.06); u.light.intensity = 2.5 + Math.sin(t * 3) * 0.8; }
      if (u.geyser) { const k = (Math.sin(t * 0.8) + 1) / 2; u.geyser.scale.y = 0.1 + k * k * 1.6; }
      if (u.statue) u.statue.userData.update?.(t * 0.25);
      if (u.water) {
        u.water.tex.offset.y = -((t * 0.5) % 1);
        u.water.pool.scale.setScalar(1 + Math.sin(t * 3) * 0.06);
        u.water.pool.material.opacity = 0.45 + Math.sin(t * 4) * 0.12;
        u.water.drops.children.forEach((d, i) => { d.position.y = 3 + ((t * 16 + i * 9) % 52); d.scale.y = 1 + Math.sin(t * 12 + i) * 0.35; });
      }
    }
    const w = root.userData.wings;
    if (w) w.traverse((o) => { if (o.userData.fire) o.userData.fire.scale.y = 1 + Math.sin(t * 6) * 0.15; if (o.userData.pet) o.userData.pet.userData.update?.(t); });
  };
  return root;
}

/** One blueprint feature prop on its own (island-scale units), for the landfall shore scenes. */
export function featureProp(loc, f) {
  return featureMesh(loc, { dx: 0, dz: 0, ...f }, { ground: 0 });
}
