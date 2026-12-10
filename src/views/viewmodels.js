// First-person weapon models for the landfall arena (lazy-loaded with three, alongside shoreScene).
// Smooth extruded silhouettes with bevelled edges and shiny Phong metals, held in a gloved hand:
//   cutlass      curved bevelled saber blade with a fuller, brass shell-and-bar basket hilt,
//                wire-wrapped leather grip, knuckle bow and pommel cap
//   flintlock    walnut stock with a bird's-head butt, octagonal-to-round barrel, lock plate,
//                cock with flint, frizzen and pan, brass trigger guard, ramrod and butt cap
//   longsight    long rifle: shoulder stock with brass butt plate, barrel bands and a brass
//                spyglass scope on rings
//   blunderbuss  short brass barrel flaring into a wide bell
// Weapon local space: barrel/blade forward is -z, up is +y, the grip sits at the origin.

import * as THREE from 'three';

const phong = (color, shininess = 30, specular = '#333333', extra = {}) => new THREE.MeshPhongMaterial({ color, shininess, specular, flatShading: true, ...extra });
const M = {
  steel: phong('#c3ccd2', 90, '#ffffff'),
  steelDark: phong('#5d666c', 60, '#9aa4aa'),
  brass: phong('#c9a227', 70, '#fff0b0'),
  brassDark: phong('#8a6a18', 50, '#d8c070'),
  wood: phong('#6b4426', 18, '#2a1a10'),
  woodDark: phong('#4a2c16', 14, '#1a0e08'),
  leather: phong('#3a2414', 8, '#111111'),
  glove: phong('#5a3a22', 10, '#1a1208'),
  linen: phong('#e6dcc4', 4, '#111111'),
  coat: phong('#6a1c18', 8, '#220808'),
  flint: phong('#4a4a50', 30, '#888888'),
  lens: new THREE.MeshBasicMaterial({ color: '#7ad0ff', transparent: true, opacity: 0.85 }),
};

const m = (geo, mat, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); return o; };
const V2 = (pts) => pts.map(([x, y]) => new THREE.Vector2(x, y));
/** Side-profile shape (x = forward, y = up) extruded to `width`, centred on x = 0 of the weapon. */
function profile(pts, width, mat, bevel = 0.006) {
  const geo = new THREE.ExtrudeGeometry(new THREE.Shape(V2(pts)), { depth: width - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelSegments: 1, curveSegments: 6 });
  geo.translate(0, 0, -(width - bevel * 2) / 2);
  geo.rotateY(Math.PI / 2); // shape x -> -z (forward), extrusion -> weapon x
  return new THREE.Mesh(geo, mat);
}
/** A tube along a smooth curve (knuckle bows, basket bars, trigger guards). */
function tube(points, r, mat, seg = 12) {
  return new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z))), seg, r, 5, false), mat);
}
const along = (geo) => { geo.rotateX(Math.PI / 2); return geo; }; // cylinder axis y -> z

// ───────────────────────────── the hand ─────────────────────────────

// smooth-shaded leathers and cloth so the hand reads as a hand, not a stack of boxes
const soft = (color, shininess = 10, specular = '#1a1a1a', extra = {}) => new THREE.MeshPhongMaterial({ color, shininess, specular, ...extra });
const H = {
  glove: soft('#3b2c25', 22, '#5a4a40'),
  gloveDark: soft('#2a1f1a', 12, '#3a2e28', { side: THREE.DoubleSide }),
  coat: soft('#7e211b', 8, '#2a0a08'),
  coatDark: soft('#5a1511', 8, '#220806'),
  linen: soft('#efe6d0', 4, '#111111'),
};
const UP = new THREE.Vector3(0, -1, 0);

/**
 * A gloved fist closed round a grip that runs along the hand's local +y (index finger at the top),
 * with a flared gauntlet, lace frill, turned-back coat cuff and sleeve trailing off along `armDir`
 * (given in the hand's parent space, so each weapon can point the arm back at the camera).
 */
function fist(gripR, { pos = [0, 0, 0], tilt = 0, armDir = [0.2, -1, 0.6] } = {}) {
  const g = new THREE.Group();
  g.position.set(...pos); g.rotation.x = tilt;
  // four curled fingers: partial tori hugging the grip, gap on +x where the palm presses
  for (let i = 0; i < 4; i++) {
    const r = 0.0118 * (1 - i * 0.07), R = gripR + r * 0.92, y = 0.034 - i * 0.0228;
    const tor = new THREE.TorusGeometry(R, r, 7, 16, Math.PI * 2 - 1.1);
    tor.rotateX(Math.PI / 2); tor.rotateY(-0.55);
    g.add(m(tor, H.glove, 0, y, 0));
    for (const a of [0.55, -0.55]) g.add(m(new THREE.SphereGeometry(r, 8, 6), H.glove, Math.cos(a) * R, y, Math.sin(a) * R));
  }
  // back of the hand and the heel of the palm
  const back = m(new THREE.SphereGeometry(1, 12, 9), H.glove, gripR + 0.012, 0.004, -0.002); back.scale.set(0.022, 0.054, 0.036); g.add(back);
  const heel = m(new THREE.SphereGeometry(1, 10, 8), H.glove, gripR * 0.55 + 0.006, 0.012, gripR * 0.75); heel.scale.set(0.02, 0.034, 0.02); g.add(heel);
  // thumb wrapped over the top of the fingers on the near side
  const thumb = m(new THREE.CapsuleGeometry(0.0115, 0.034, 4, 10), H.glove, -0.002, 0.044, gripR + 0.01);
  thumb.rotation.set(0, -0.35, Math.PI / 2 - 0.15); g.add(thumb);
  // forearm: gauntlet, frill, cuff, sleeve
  const arm = new THREE.Group(); arm.position.set(gripR * 0.6 + 0.008, -0.03, 0.008); g.add(arm);
  const d = new THREE.Vector3(...armDir).normalize().applyQuaternion(g.quaternion.clone().invert());
  arm.quaternion.setFromUnitVectors(UP, d);
  arm.add(m(new THREE.CylinderGeometry(0.027, 0.03, 0.05, 12), H.glove, 0, -0.012, 0));
  arm.add(m(new THREE.CylinderGeometry(0.034, 0.052, 0.075, 14, 1, true), H.gloveDark, 0, -0.065, 0));
  arm.add(m(new THREE.TorusGeometry(0.052, 0.004, 4, 16).rotateX(Math.PI / 2), H.gloveDark, 0, -0.102, 0));
  arm.add(m(new THREE.CylinderGeometry(0.05, 0.064, 0.03, 12, 1, true), H.linen, 0, -0.11, 0));
  arm.add(m(new THREE.CylinderGeometry(0.066, 0.072, 0.075, 14), H.coatDark, 0, -0.15, 0));
  arm.add(m(new THREE.TorusGeometry(0.067, 0.005, 4, 18).rotateX(Math.PI / 2), M.brass, 0, -0.113, 0));
  for (let i = 0; i < 3; i++) arm.add(m(new THREE.SphereGeometry(0.008, 6, 4), M.brass, 0.068, -0.13 - i * 0.02, 0.0));
  arm.add(m(new THREE.CylinderGeometry(0.058, 0.068, 0.5, 12), H.coat, 0, -0.43, 0));
  return g;
}

// ───────────────────────────── cutlass ─────────────────────────────

export function cutlass() {
  const g = new THREE.Group();
  // blade outline (x = curve sweeping back, y = along the blade): broad, gently widening, clipped point
  const L = 0.6, N = 16, y0 = 0.042, edge = [], spine = [];
  const curve = (u) => 0.1 * u * u, width = (u) => 0.05 + 0.014 * Math.sin(u * Math.PI * 0.85);
  for (let i = 0; i <= N; i++) {
    const u = (i / N) * 0.88, c = curve(u), w = width(u);
    edge.push([c - w * 0.5, y0 + u * L]); spine.push([c + w * 0.5, y0 + u * L]);
  }
  const cT = curve(1), tipY = y0 + L;
  const outline = [...edge, [cT - 0.01, tipY - 0.03], [cT + 0.012, tipY], [cT + 0.024, tipY - 0.07], ...spine.reverse()];
  const blade = new THREE.ExtrudeGeometry(new THREE.Shape(V2(outline)), { depth: 0.003, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.009, bevelSegments: 1 });
  blade.translate(0, 0, -0.0015); blade.rotateY(-Math.PI / 2); // edge forward (-z), curving back
  g.add(new THREE.Mesh(blade, phong('#d6dee4', 110, '#ffffff')));
  // fuller: a dark groove running two-thirds up the spine side, both faces
  const ful = [];
  for (let i = 0; i <= 12; i++) { const u = 0.03 + (i / 12) * 0.6; ful.push([curve(u) + width(u) * 0.18, y0 + u * L]); }
  const fulBack = ful.map(([x, y], i) => [x + 0.009 * (1 - (i / 12) * 0.5), y]).reverse();
  const fg = new THREE.ExtrudeGeometry(new THREE.Shape(V2([...ful, ...fulBack])), { depth: 0.0118, bevelEnabled: false });
  fg.translate(0, 0, -0.0059); fg.rotateY(-Math.PI / 2);
  g.add(new THREE.Mesh(fg, M.steelDark));
  // ricasso collar
  g.add(m(new THREE.BoxGeometry(0.018, 0.02, 0.062), M.brassDark, 0, 0.04, 0.004));
  // guard plate: a brass oval lying under the blade, swelling forward over the knuckles
  const plate = new THREE.Shape(); plate.absellipse(0, -0.022, 0.034, 0.058, 0, Math.PI * 2);
  const pg = new THREE.ExtrudeGeometry(plate, { depth: 0.004, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.003, bevelSegments: 1, curveSegments: 18 });
  pg.rotateX(Math.PI / 2);
  g.add(m(pg, M.brass, 0, 0.034, 0));
  // broad knuckle band sweeping from the front of the plate down to the pommel
  const bandPath = new THREE.CatmullRomCurve3([[0, 0.03, -0.076], [0, -0.01, -0.088], [0, -0.07, -0.082], [0, -0.125, -0.058], [0, -0.158, -0.02], [0, -0.162, 0.0]].map((p) => new THREE.Vector3(...p)));
  const band = new THREE.Shape(V2([[-0.018, -0.0025], [0.018, -0.0025], [0.018, 0.0025], [-0.018, 0.0025]]));
  g.add(new THREE.Mesh(new THREE.ExtrudeGeometry(band, { steps: 24, extrudePath: bandPath, bevelEnabled: false }), M.brass));
  // a pair of slim basket bars on the outer side
  g.add(tube([[0.03, 0.03, -0.05], [0.042, -0.03, -0.066], [0.034, -0.1, -0.062], [0.012, -0.15, -0.03]], 0.0042, M.brass, 14));
  // quillon curling back towards the wrist, ball finial
  g.add(tube([[0, 0.031, 0.03], [0, 0.03, 0.058], [0, 0.046, 0.074], [0, 0.064, 0.07]], 0.0055, M.brass, 10), m(new THREE.SphereGeometry(0.01, 8, 6), M.brass, 0, 0.066, 0.068));
  // wire-wrapped leather grip, ferrule and pommel cap
  g.add(m(new THREE.CylinderGeometry(0.018, 0.021, 0.15, 10), M.leather, 0, -0.06, 0));
  for (let i = 0; i < 9; i++) { const r = m(new THREE.TorusGeometry(0.0205, 0.0022, 3, 12), M.brassDark, 0, -0.128 + i * 0.016, 0); r.rotation.set(Math.PI / 2 + 0.22, 0, 0); g.add(r); }
  g.add(m(new THREE.CylinderGeometry(0.022, 0.019, 0.012, 10), M.brass, 0, 0.022, 0));
  const pom = m(new THREE.SphereGeometry(0.024, 10, 7), M.brass, 0, -0.148, 0); pom.scale.set(1, 0.8, 1.1); g.add(pom);
  g.add(m(new THREE.CylinderGeometry(0.005, 0.009, 0.018, 8), M.brass, 0, -0.172, 0));
  g.add(fist(0.02, { pos: [0, -0.04, 0], armDir: [0.3, -1, 0.55] }));
  g.rotation.set(-0.7, 0.85, 0.32); g.scale.setScalar(0.88);
  return g;
}

// ───────────────────────────── guns ─────────────────────────────

function lock(g, x, y, z) {
  g.add(m(new THREE.BoxGeometry(0.006, 0.036, 0.11), M.steelDark, x, y, z));                        // lock plate
  const cock = profile([[0, 0], [0.012, 0.03], [0.002, 0.052], [0.022, 0.06], [0.024, 0.048], [0.012, 0.044], [0.018, 0.02], [0.012, 0]], 0.012, M.steel, 0.002);
  cock.position.set(x + 0.004, y + 0.006, z + 0.03); g.add(cock);
  g.add(m(new THREE.BoxGeometry(0.012, 0.012, 0.016), M.flint, x + 0.004, y + 0.06, z + 0.012));   // flint in the jaws
  g.add(m(new THREE.BoxGeometry(0.01, 0.04, 0.008), M.steel, x + 0.002, y + 0.042, z - 0.022));   // frizzen
  g.add(m(new THREE.BoxGeometry(0.016, 0.008, 0.026), M.steelDark, x + 0.002, y + 0.024, z - 0.016)); // pan
}
function triggerGuard(g, y, z, len = 0.07) {
  g.add(tube([[0, y, z - len * 0.6], [0, y - 0.032, z - len * 0.25], [0, y - 0.03, z + len * 0.35], [0, y - 0.004, z + len * 0.7]], 0.0045, M.brass, 10));
  const trig = profile([[0, 0], [-0.004, -0.02], [0.002, -0.03], [0.006, -0.018], [0.006, 0]], 0.006, M.steel, 0.001);
  trig.position.set(0, y, z); g.add(trig);
}

export function flintlock() {
  const g = new THREE.Group();
  // walnut stock: forestock under the barrel, swelling at the lock, grip curving down to a bird's-head butt
  const stock = profile([
    [0.36, 0.0], [0.36, -0.022], [0.06, -0.03], [0.02, -0.05], [-0.03, -0.1], [-0.07, -0.16], [-0.06, -0.19], [-0.1, -0.2],
    [-0.14, -0.17], [-0.13, -0.13], [-0.09, -0.06], [-0.07, -0.01], [-0.05, 0.012], [0.08, 0.012],
  ], 0.05, M.wood);
  g.add(stock);
  // barrel: octagonal breech, round body, brass muzzle ring and sight
  g.add(m(along(new THREE.CylinderGeometry(0.019, 0.02, 0.12, 8)), M.steelDark, 0, 0.022, -0.04));
  g.add(m(along(new THREE.CylinderGeometry(0.015, 0.017, 0.34, 10)), M.steel, 0, 0.022, -0.26));
  g.add(m(along(new THREE.CylinderGeometry(0.019, 0.019, 0.02, 10)), M.brass, 0, 0.022, -0.425));
  g.add(m(new THREE.BoxGeometry(0.004, 0.012, 0.01), M.brass, 0, 0.042, -0.41));
  g.add(m(along(new THREE.CylinderGeometry(0.005, 0.005, 0.3, 5)), M.woodDark, 0, -0.016, -0.24), m(along(new THREE.CylinderGeometry(0.007, 0.006, 0.02, 6)), M.brass, 0, -0.016, -0.395)); // ramrod
  for (const z of [-0.18, -0.32]) g.add(m(new THREE.BoxGeometry(0.054, 0.01, 0.012), M.brass, 0, -0.005, z)); // barrel pins
  lock(g, 0.028, 0.0, 0.02);
  triggerGuard(g, -0.03, 0.02);
  const cap = m(new THREE.SphereGeometry(0.034, 8, 5), M.brass, 0, -0.18, 0.115); cap.scale.set(0.85, 0.65, 1.1); g.add(cap); // butt cap
  g.add(fist(0.024, { pos: [0, -0.1, 0.05], tilt: -0.62, armDir: [0.25, -0.4, 1] }));
  g.rotation.set(0.03, 0.16, 0);
  g.userData.muzzle = new THREE.Vector3(0, 0.022, -0.45);
  return g;
}

export function longsight() {
  const g = new THREE.Group();
  const stock = profile([
    [0.62, 0.0], [0.62, -0.02], [0.08, -0.032], [0.03, -0.055], [-0.02, -0.1], [-0.06, -0.12], [-0.2, -0.12], [-0.34, -0.15],
    [-0.36, -0.06], [-0.2, -0.03], [-0.07, -0.01], [-0.04, 0.012], [0.1, 0.014],
  ], 0.052, M.wood);
  g.add(stock);
  g.add(m(new THREE.BoxGeometry(0.056, 0.1, 0.014), M.brass, 0, -0.105, 0.355)); // butt plate
  g.add(m(along(new THREE.CylinderGeometry(0.017, 0.019, 0.9, 8)), M.steelDark, 0, 0.026, -0.42));
  g.add(m(along(new THREE.CylinderGeometry(0.02, 0.02, 0.022, 8)), M.brass, 0, 0.026, -0.86));
  for (const z of [-0.2, -0.42, -0.6]) g.add(m(along(new THREE.CylinderGeometry(0.026, 0.026, 0.016, 8)), M.brass, 0, 0.018, z)); // barrel bands
  lock(g, 0.029, 0.0, 0.03);
  triggerGuard(g, -0.034, 0.03);
  // brass spyglass scope on two rings, with eyepiece and objective bells
  const sc = new THREE.Group(); sc.position.set(0, 0.085, -0.17); g.add(sc);
  sc.add(m(along(new THREE.CylinderGeometry(0.02, 0.02, 0.32, 10)), M.brass));
  sc.add(m(along(new THREE.CylinderGeometry(0.031, 0.022, 0.05, 10)), M.brass, 0, 0, -0.18), m(along(new THREE.CylinderGeometry(0.024, 0.028, 0.045, 10)), M.brass, 0, 0, 0.17));
  sc.add(m(along(new THREE.CylinderGeometry(0.023, 0.023, 0.004, 10)), M.lens, 0, 0, -0.207));
  for (const z of [-0.08, 0.08]) { sc.add(m(along(new THREE.CylinderGeometry(0.024, 0.024, 0.016, 10)), M.brassDark, 0, 0, z), m(new THREE.BoxGeometry(0.012, 0.05, 0.016), M.brassDark, 0, -0.035, z)); }
  g.add(fist(0.024, { pos: [0, -0.07, 0.06], tilt: -0.75, armDir: [0.25, -0.4, 1] }));
  g.rotation.set(0.02, 0.12, 0);
  g.userData.muzzle = new THREE.Vector3(0, 0.026, -0.88);
  return g;
}

export function blunderbuss() {
  const g = new THREE.Group();
  const stock = profile([
    [0.3, 0.0], [0.3, -0.028], [0.06, -0.036], [0.02, -0.06], [-0.04, -0.12], [-0.1, -0.15], [-0.2, -0.2],
    [-0.22, -0.11], [-0.12, -0.05], [-0.06, -0.012], [-0.04, 0.014], [0.08, 0.014],
  ], 0.064, M.wood);
  g.add(stock);
  g.add(m(new THREE.BoxGeometry(0.068, 0.095, 0.014), M.brass, 0, -0.152, 0.215).rotateX(-0.55));
  // brass barrel flaring into the bell
  const prof = [[0.026, 0], [0.024, 0.18], [0.028, 0.28], [0.04, 0.33], [0.07, 0.37], [0.082, 0.38], [0.078, 0.39], [0.03, 0.33]];
  const bell = new THREE.LatheGeometry(V2(prof), 12); bell.rotateX(-Math.PI / 2);
  const b = new THREE.Mesh(bell, new THREE.MeshPhongMaterial({ color: '#c9a227', shininess: 70, specular: '#fff0b0', flatShading: true, side: THREE.DoubleSide }));
  b.position.set(0, 0.028, -0.02); g.add(b);
  for (const z of [-0.06, -0.16]) g.add(m(along(new THREE.CylinderGeometry(0.03, 0.03, 0.014, 10)), M.brassDark, 0, 0.028, z));
  g.add(m(new THREE.BoxGeometry(0.004, 0.014, 0.012), M.steel, 0, 0.058, -0.3));
  lock(g, 0.035, 0.002, 0.03);
  triggerGuard(g, -0.036, 0.03, 0.08);
  g.add(fist(0.028, { pos: [0, -0.1, 0.07], tilt: -0.7, armDir: [0.25, -0.4, 1] }));
  g.rotation.set(0.03, 0.16, 0);
  g.userData.muzzle = new THREE.Vector3(0, 0.028, -0.42);
  return g;
}

/** A proper digging spade for the dig site (island units ≈ metres). */
export function spade() {
  const g = new THREE.Group();
  g.add(m(new THREE.CylinderGeometry(0.06, 0.07, 2.6, 6), M.wood, 0, 1.3, 0));
  g.add(m(new THREE.BoxGeometry(0.62, 0.1, 0.12), M.woodDark, 0, 2.62, 0), m(new THREE.CylinderGeometry(0.07, 0.07, 0.5, 6), M.woodDark, 0, 2.62, 0).rotateZ(Math.PI / 2));
  g.add(m(new THREE.CylinderGeometry(0.09, 0.075, 0.3, 6), M.steelDark, 0, 0.05, 0));
  const blade = profile([[-0.32, 0], [0.32, 0], [0.3, -0.62], [0.12, -0.86], [0, -0.9], [-0.12, -0.86], [-0.3, -0.62]], 0.04, M.steel, 0.01);
  blade.rotation.y = Math.PI / 2; blade.position.y = -0.08; g.add(blade);
  return g;
}
