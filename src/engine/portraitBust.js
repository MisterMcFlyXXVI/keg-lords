// Low-poly NPC portrait busts rendered once by a small offscreen Three.js renderer and cached as
// data URLs (so the HUD can show them as plain <img> elements in dialogue boxes).
import * as THREE from 'three';
import { mat, glow, box, cyl, cone, ball } from './lowpoly.js';

const cache = new Map();
let renderer = null;

function head(spec, eyeGlow) {
  const g = new THREE.Group();
  const skinM = spec.skull ? mat('#e9e0c4') : mat(spec.skin || '#c99a74');
  const hairM = mat(spec.hair || '#2a1a0a');
  // shoulders / coat
  g.add(box(4.2, 1.6, 2.2, mat(spec.coat || '#4a3a2a'), 0, -2.6, 0));
  g.add(cone(0.9, 1.2, mat('#e8dcc0'), 0, -1.9, -0.9, 3).rotateX(Math.PI));
  g.add(cyl(0.55, 0.65, 0.9, skinM, 0, -1.6, 0, 6));
  // head
  const hd = ball(1.25, skinM, 0, 0, 0, 1); hd.scale.set(0.95, 1.12, 1); g.add(hd);
  g.add(box(0.28, 0.5, 0.4, skinM, 0, -0.05, -1.2)); // nose
  const eyeM = eyeGlow ? glow(eyeGlow) : mat('#151515');
  g.add(ball(0.14, eyeM, -0.42, 0.25, -1.08), ball(0.14, eyeM, 0.42, 0.25, -1.08));
  g.add(box(0.5, 0.1, 0.1, hairM, -0.42, 0.5, -1.1), box(0.5, 0.1, 0.1, hairM, 0.42, 0.5, -1.1));
  if (spec.eyepatch) { g.add(box(0.55, 0.45, 0.1, mat('#111'), 0.42, 0.25, -1.13)); g.add(box(2.6, 0.08, 0.08, mat('#111'), 0, 0.5, -0.9).rotateZ(-0.3)); }
  // hair
  if (spec.hat !== 'hood') {
    const cap = ball(1.3, hairM, 0, 0.35, 0.15, 1); cap.scale.set(1, 0.8, 1); g.add(cap);
    if (spec.long_hair) for (const x of [-1.1, 1.1]) g.add(box(0.5, 2.2, 1, hairM, x, -0.7, 0.3));
  }
  // beard
  switch (spec.beard) {
    case 'stubble': g.add(box(1.7, 0.7, 1.0, mat(new THREE.Color(spec.skin).lerp(new THREE.Color(spec.hair), 0.45).getStyle()), 0, -0.8, -0.55)); break;
    case 'mutton': for (const x of [-0.95, 0.95]) g.add(box(0.5, 1.1, 0.9, hairM, x, -0.45, -0.4)); break;
    case 'goatee': g.add(cone(0.35, 0.9, hairM, 0, -1.25, -0.85, 4).rotateX(Math.PI)); break;
    case 'full': g.add(cone(1.0, 1.9, hairM, 0, -1.35, -0.55, 5).rotateX(Math.PI)); break;
    case 'flames': for (let i = 0; i < 5; i++) g.add(cone(0.35, 1.6 + (i % 2) * 0.6, glow(i % 2 ? '#ff8a2a' : '#ffd24a', 0.9), -0.8 + i * 0.4, -1.4, -0.7, 4).rotateX(Math.PI)); break;
    default: break;
  }
  g.add(box(0.6, 0.08, 0.1, mat('#5a2a22'), 0, -0.55, -1.12)); // mouth
  // hats
  const HC = mat(spec.hat_color || '#2a1a0a');
  switch (spec.hat) {
    case 'bandana': { const b = ball(1.32, HC, 0, 0.5, 0.05, 1); b.scale.set(1, 0.7, 1); g.add(b); g.add(cone(0.3, 1.0, HC, 0.9, 0.2, 1.1, 3).rotateZ(-1)); break; }
    case 'tricorn': { const brim = cyl(2.0, 2.0, 0.18, HC, 0, 1.05, 0, 3); brim.rotation.y = Math.PI; g.add(brim, cyl(1.0, 1.25, 0.9, HC, 0, 1.5, 0, 6)); break; }
    case 'cap': g.add(cyl(1.25, 1.35, 0.6, HC, 0, 1.15, 0, 7), box(1.4, 0.1, 0.8, HC, 0, 0.9, -1.2)); break;
    case 'hood': { const h = ball(1.65, HC, 0, 0.3, 0.3, 1); h.scale.set(1, 1.15, 1); g.add(h); g.add(box(2.6, 3.2, 0.2, mat('#0a0a0a'), 0, 0.1, -1.25).translateZ(0.05)); break; }
    case 'crown': for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; g.add(cone(0.28, 0.8, glow(spec.hat_color || '#ffb347'), Math.cos(a) * 1, 1.6, Math.sin(a) * 1, 4)); } g.add(cyl(1.15, 1.15, 0.3, HC, 0, 1.2, 0, 6)); break;
    default: break;
  }
  // accessories
  switch (spec.accessory) {
    case 'earring': g.add(mesh2(new THREE.TorusGeometry(0.18, 0.05, 3, 6), mat('#e0b23a'), -1.2, -0.3, 0)); break;
    case 'monocle': g.add(mesh2(new THREE.TorusGeometry(0.22, 0.05, 3, 8), mat('#e0b23a'), 0.42, 0.25, -1.15)); break;
    case 'lantern': g.add(box(0.5, 0.7, 0.5, glow('#ffcf7a'), 1.8, -2.1, -0.9)); break;
    case 'pipe': g.add(box(0.12, 0.12, 0.8, mat('#3a2a1a'), 0.3, -0.65, -1.4), cyl(0.18, 0.15, 0.4, mat('#3a2a1a'), 0.3, -0.5, -1.85, 5)); break;
    default: break;
  }
  return g;
}
function mesh2(geo, m, x, y, z) { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); return o; }

/** Return a data URL portrait for an npc (spec = npc.portrait). bg = backdrop colour. */
export function renderBust(key, spec, { size = 160, bg = '#2a1b10', spec2 = null } = {}) {
  const ck = `${key}:${size}`;
  if (cache.has(ck)) return cache.get(ck);
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
  }
  renderer.setSize(size, size, false);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(bg);
  scene.add(new THREE.HemisphereLight('#fff4dc', '#3a2a1a', 1.4));
  const key1 = new THREE.DirectionalLight('#ffe2b0', 2.2); key1.position.set(-3, 3, -5); scene.add(key1);
  const eye = spec.glowing_eyes ? (spec.skull ? '#7dffd8' : '#ff7a2a') : null;
  const a = head(spec, eye);
  a.rotation.y = Math.PI + 0.35;
  scene.add(a);
  if (spec2) { a.position.x = -1.5; a.rotation.y = Math.PI + 0.5; const b = head(spec2, null); b.position.x = 1.6; b.rotation.y = Math.PI - 0.5; scene.add(b); }
  const cam = new THREE.PerspectiveCamera(spec2 ? 42 : 30, 1, 0.1, 100);
  cam.position.set(0, 0.4, spec2 ? 10.5 : 10.4);
  cam.lookAt(0, -0.25, 0);
  renderer.render(scene, cam);
  const url = renderer.domElement.toDataURL('image/png');
  cache.set(ck, url);
  scene.traverse((o) => o.geometry?.dispose());
  return url;
}

export const npcBust = (npc, size) => renderBust(npc.id, npc.portrait, { size, spec2: npc.portrait_b || null });
