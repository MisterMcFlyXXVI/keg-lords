// Procedural low-poly pets (dog, monkey, parrot, cat, fox) built from primitives.
// Also used for the Menagerie perches at the hideout and the golden dog memorial at K-9.
import * as THREE from 'three';
import { mat, ghost, glow, box, cyl, cone, ball } from './lowpoly.js';

/**
 * @param {{species:string, breed?:string, colors:{primary,secondary,accent}, special?:'ghost'|'ashen'}} pet
 * @param {{scale?:number, solid?:string}} opts  solid: override all colours (e.g. gold statue)
 */
export function buildPet(pet, { scale = 1, solid = null } = {}) {
  const g = new THREE.Group();
  const col = solid ? { primary: solid, secondary: solid, accent: solid } : pet.colors;
  const special = solid ? null : pet.special;
  const M = (c) => (special === 'ghost' ? ghost(c) : special === 'ashen' ? mat(c, { emissive: '#3a1004' }) : mat(c, solid ? { emissive: '#4a3000' } : {}));
  const p = M(col.primary), s = M(col.secondary), a = M(col.accent);
  const eye = special === 'ghost' ? glow('#5affe0') : special === 'ashen' ? glow('#ff7a2a') : mat('#111111');
  const parts = { tail: null, head: null, wings: [] };

  switch (pet.species) {
    case 'dog':
    case 'fox': {
      const fox = pet.species === 'fox';
      const lean = pet.breed === 'whippet' ? 0.75 : pet.breed === 'alsatian' ? 1.15 : 1;
      g.add(box(0.9 * lean, 0.8, 1.8, p, 0, 1.1, 0));
      g.add(box(0.7 * lean, 0.5, 1.1, s, 0, 0.85, 0.1));
      for (const [x, z] of [[-0.3, -0.6], [0.3, -0.6], [-0.3, 0.6], [0.3, 0.6]]) g.add(cyl(0.12, 0.1, 0.9, p, x * lean, 0.45, z, 5));
      const head = new THREE.Group();
      head.position.set(0, 1.75, -0.95);
      head.add(box(0.75, 0.65, 0.7, p, 0, 0, 0));
      head.add(box(0.4, 0.32, fox ? 0.75 : 0.5, s, 0, -0.12, -0.5));
      head.add(box(0.14, 0.12, 0.1, a, 0, -0.02, fox ? -0.9 : -0.78));
      const earH = fox ? 0.55 : pet.breed === 'alsatian' ? 0.5 : 0.35;
      head.add(cone(0.16, earH, p, -0.22, 0.45, 0.05, 4), cone(0.16, earH, p, 0.22, 0.45, 0.05, 4));
      head.add(ball(0.07, eye, -0.18, 0.1, -0.36), ball(0.07, eye, 0.18, 0.1, -0.36));
      g.add(head); parts.head = head;
      const tail = new THREE.Group();
      tail.position.set(0, 1.4, 0.95);
      if (fox) { tail.add(cyl(0.12, 0.32, 1.1, p, 0, 0.1, 0.5, 5).rotateX(1.2)); tail.add(cone(0.22, 0.4, s, 0, 0.35, 1.05, 5).rotateX(1.2)); }
      else tail.add(cyl(0.07, 0.1, 0.8, p, 0, 0.3, 0.2, 4).rotateX(pet.breed === 'inu' ? -0.4 : 0.7));
      g.add(tail); parts.tail = tail;
      break;
    }
    case 'cat': {
      g.add(box(0.7, 0.65, 1.4, p, 0, 0.75, 0));
      for (const [x, z] of [[-0.22, -0.45], [0.22, -0.45], [-0.22, 0.45], [0.22, 0.45]]) g.add(cyl(0.09, 0.08, 0.5, s, x, 0.25, z, 4));
      const head = new THREE.Group(); head.position.set(0, 1.25, -0.75);
      head.add(box(0.62, 0.55, 0.55, p, 0, 0, 0));
      head.add(cone(0.14, 0.3, p, -0.2, 0.38, 0, 3), cone(0.14, 0.3, p, 0.2, 0.38, 0, 3));
      head.add(ball(0.07, special ? eye : glow(col.accent), -0.15, 0.05, -0.28), ball(0.07, special ? eye : glow(col.accent), 0.15, 0.05, -0.28));
      head.add(box(0.2, 0.15, 0.1, s, 0, -0.12, -0.29));
      g.add(head); parts.head = head;
      const tail = new THREE.Group(); tail.position.set(0, 0.9, 0.7);
      tail.add(cyl(0.07, 0.09, 1.1, p, 0, 0.55, 0.1, 4));
      g.add(tail); parts.tail = tail;
      if (pet.breed === 'ragdoll') g.add(box(0.75, 0.3, 0.5, s, 0, 0.95, -0.4));
      break;
    }
    case 'monkey': {
      const torso = ball(0.55, p, 0, 1.0, 0, 0); torso.scale.set(1, 1.2, 0.9); g.add(torso);
      g.add(ball(0.38, s, 0, 0.95, -0.35, 0));
      const head = new THREE.Group(); head.position.set(0, 1.85, -0.05);
      head.add(ball(0.42, p, 0, 0, 0, 0));
      head.add(ball(0.28, s, 0, -0.08, -0.25, 0));
      head.add(ball(0.14, s, -0.42, 0.05, 0, 0), ball(0.14, s, 0.42, 0.05, 0, 0));
      head.add(ball(0.06, eye, -0.12, 0.08, -0.4), ball(0.06, eye, 0.12, 0.08, -0.4));
      if (pet.breed === 'capuchin') head.add(box(0.5, 0.15, 0.4, a, 0, 0.35, 0));
      g.add(head); parts.head = head;
      for (const x of [-0.5, 0.5]) g.add(cyl(0.09, 0.08, 0.9, p, x, 1.05, -0.1, 4).rotateZ(x * 0.8));
      for (const x of [-0.25, 0.25]) g.add(cyl(0.1, 0.09, 0.6, p, x, 0.35, 0, 4));
      const tail = new THREE.Group(); tail.position.set(0, 0.7, 0.45);
      for (let i = 0; i < 5; i++) tail.add(box(0.12, 0.12, 0.3, p, 0, i * 0.18, 0.2 + Math.sin(i * 0.9) * 0.25));
      g.add(tail); parts.tail = tail;
      break;
    }
    case 'parrot': {
      const body = ball(0.45, p, 0, 1.0, 0, 0); body.scale.set(0.9, 1.3, 0.9); g.add(body);
      g.add(ball(0.32, s, 0, 0.9, -0.25, 0));
      const head = new THREE.Group(); head.position.set(0, 1.75, -0.08);
      head.add(ball(0.33, p, 0, 0, 0, 0));
      head.add(cone(0.12, 0.35, mat('#2a2420'), 0, -0.05, -0.38, 4).rotateX(-1.9));
      head.add(ball(0.06, eye, -0.2, 0.08, -0.18), ball(0.06, eye, 0.2, 0.08, -0.18));
      if (pet.breed === 'cockatoo') head.add(cone(0.12, 0.6, s, 0, 0.45, 0.1, 4).rotateX(0.5));
      g.add(head); parts.head = head;
      for (const x of [-0.42, 0.42]) { const w = box(0.12, 0.8, 0.6, a, x, 1.05, 0.05); parts.wings.push(w); g.add(w); }
      const tail = new THREE.Group(); tail.position.set(0, 0.55, 0.3);
      tail.add(box(0.25, 0.08, 0.9, a, 0, -0.1, 0.35).rotateX(0.5));
      g.add(tail); parts.tail = tail;
      for (const x of [-0.15, 0.15]) g.add(cyl(0.04, 0.04, 0.35, mat('#3a3028'), x, 0.25, 0, 3));
      break;
    }
    default: g.add(ball(0.5, p, 0, 0.5, 0));
  }
  g.scale.setScalar(scale);
  g.userData.update = (t) => {
    if (parts.tail) parts.tail.rotation.y = Math.sin(t * (pet.species === 'dog' ? 9 : 3)) * 0.35;
    if (parts.head) parts.head.rotation.y = Math.sin(t * 0.7) * 0.25;
    parts.wings.forEach((w, i) => (w.rotation.z = (i ? -1 : 1) * (0.1 + Math.max(0, Math.sin(t * 2.3)) * 0.25)));
  };
  return g;
}
