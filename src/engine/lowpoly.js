// Shared 1990s low-poly building blocks: flat-shaded Lambert materials (cached), primitive helpers
// with few segments, and a vertex-colour helper for faceted terrain.
import * as THREE from 'three';

const matCache = new Map();

/** Flat-shaded lit material, cached by colour/options. */
export function mat(color, { emissive = null, transparent = false, opacity = 1, side = THREE.FrontSide } = {}) {
  const key = `${color}|${emissive}|${opacity}|${side}`;
  if (!matCache.has(key)) {
    matCache.set(key, new THREE.MeshLambertMaterial({
      color, flatShading: true, transparent: transparent || opacity < 1, opacity, side,
      emissive: emissive ? new THREE.Color(emissive) : new THREE.Color(0x000000),
    }));
  }
  return matCache.get(key);
}
/** Unlit glowing material (lanterns, lava, ghost light). */
export function glow(color, opacity = 1) {
  const key = `glow|${color}|${opacity}`;
  if (!matCache.has(key)) matCache.set(key, new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, fog: true }));
  return matCache.get(key);
}
/** Ghostly see-through material for ghost variants. */
export const ghost = (color) => mat(color, { emissive: color, opacity: 0.55 });

export function mesh(geo, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  return m;
}
export const box = (w, h, d, m, x, y, z) => mesh(new THREE.BoxGeometry(w, h, d), m, x, y, z);
export const cyl = (rt, rb, h, m, x, y, z, seg = 6) => mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m, x, y, z);
export const cone = (r, h, m, x, y, z, seg = 5) => mesh(new THREE.ConeGeometry(r, h, seg), m, x, y, z);
export const ball = (r, m, x, y, z, detail = 0) => mesh(new THREE.IcosahedronGeometry(r, detail), m, x, y, z);

/** Paint a non-indexed geometry's faces with colours chosen per face. */
export function colorFaces(geo, pick) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const pos = g.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i += 3) {
    const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
    const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
    const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
    c.set(pick(cx, cy, cz, i / 3));
    for (let k = 0; k < 3; k++) { cols[(i + k) * 3] = c.r; cols[(i + k) * 3 + 1] = c.g; cols[(i + k) * 3 + 2] = c.b; }
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  g.computeVertexNormals();
  return g;
}
export const vcolMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });

/** A tiny canvas -> texture helper (nearest filtering for crisp retro pixels). */
export function canvasTexture(w, h, draw) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(cv);
  tex.magFilter = THREE.NearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function disposeTree(obj) {
  obj.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    const m = o.material;
    if (m?.map && !m.map.userData.keep) m.map.dispose();
    // ship-owned PBR/FX materials: free their maps and the material itself (cached livery textures are kept)
    if (m?.userData?.own || m?.isShaderMaterial) { m.dispose(); }
  });
}
