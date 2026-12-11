// Original island designs for every non-hand-traced location. Each motif returns a full blueprint:
// coastline, islets, ridges, features (no buildings on wild islands), puzzle/treasure hooks.
// Display strings (hook clues) live here with the rest of the world data; the JS engine never hard-codes them.
//
// Status tags: 'settled' (outposts, seaposts), 'fort', 'wild'. Only settled islands get taverns, shops and piers.
// Coordinates: island-local, +x east, +z south, heading 0 = north, clockwise (dx = sin h, dz = -cos h).

const TAU = Math.PI * 2;
const r1 = (v) => Math.round(v);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function pip(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
/** Distance from the origin to the polygon boundary along heading h (0 = north). */
function polyRadius(poly, h) {
  const dx = Math.sin(h), dz = -Math.cos(h);
  let best = 0;
  for (let i = 0; i < poly.length; i++) {
    const [ax, az] = poly[i], [bx, bz] = poly[(i + 1) % poly.length];
    const ex = bx - ax, ez = bz - az, den = dx * ez - dz * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = (ax * ez - az * ex) / den, u = (ax * dz - az * dx) / den;
    if (t > 0 && u >= 0 && u <= 1 && t > best) best = t;
  }
  return best || 100;
}

export function makeDesigner(H) {
  const { feature, peak, polar, blob } = H;

  /** Star-shaped coastline from radial harmonics, optional inlets (bays / fjords / coves). */
  function radial(rnd, R, { harm = [[2, 0.16], [3, 0.1], [5, 0.05]], pts = 28, elong = 1, rot = 0, inlets = [] } = {}) {
    const ph = harm.map(() => rnd() * TAU);
    const out = [];
    for (let i = 0; i < pts; i++) {
      const t = (i / pts) * TAU;
      let k = 1;
      harm.forEach(([n, a], j) => { k += a * Math.sin(n * t + ph[j]); });
      for (const { a, w, d } of inlets) {
        let dt = Math.abs(((t - a + Math.PI) % TAU + TAU) % TAU - Math.PI);
        k -= d * Math.exp(-(dt * dt) / (2 * w * w));
      }
      const r = R * clamp(k, 0.14, 1.5) / 1.12;
      let [x, z] = polar(t, r);
      x /= elong;
      const c = Math.cos(rot), s = Math.sin(rot);
      out.push([r1(x * c - z * s), r1(x * s + z * c)]);
    }
    return out;
  }
  const ridge = (pts, h, w, soft = false) => ({ pts: pts.map((q) => q.map(r1)), h, w, ...(soft ? { soft: true } : {}) });
  const span = (type, x1, z1, x2, z2, extra = {}) => feature(type, (x1 + x2) / 2, (z1 + z2) / 2, Math.atan2(x2 - x1, z2 - z1), { length: r1(Math.hypot(x2 - x1, z2 - z1)), from: [r1(x1), r1(z1)], to: [r1(x2), r1(z2)], ...extra });
  const hook = (id, kind, at, clue) => ({ id, kind, at: [r1(at[0]), r1(at[1])], clue });
  const pick = (rnd, arr) => arr[Math.floor(rnd() * arr.length)];
  const octa = (rnd, cx, cz, rr, n = 9) => Array.from({ length: n }, (_, i) => { const a = (i / n) * TAU + 0.2; const q = rr * (0.78 + rnd() * 0.44); return [r1(cx + Math.cos(a) * q), r1(cz + Math.sin(a) * q)]; });
  const boulder = (x, z, radius, height, extra = {}) => feature('boulder', x, z, 0, { radius: r1(radius), height: r1(height), ...extra });
  /** Scattered shallows rocks outside the shoreline (ring between rmin*edge and rmax*edge). */
  function offshoreRocks(rnd, coast, n, rmin = 1.12, rmax = 1.7, size = [6, 16], skip = []) {
    const out = [];
    for (let i = 0, tries = 0; i < n && tries < n * 12; tries++) {
      const h = rnd() * TAU, e = polyRadius(coast, h), r = e * (rmin + (rmax - rmin) * rnd());
      const [x, z] = polar(h, r);
      if (pip(x, z, coast) || skip.some(([sx, sz, sr]) => Math.hypot(x - sx, z - sz) < sr)) continue;
      const s = size[0] + rnd() * (size[1] - size[0]);
      out.push(boulder(x, z, s, s * (0.8 + rnd() * 1.2)));
      i++;
    }
    return out;
  }
  /** Reef-flat ellipse around the island, so the approach shows pale shallows. */
  const reefAround = (R, k = 1.35, cx = 0, cz = 0) => [Array.from({ length: 26 }, (_, i) => { const t = (i / 26) * TAU; return [r1(cx + R * k * Math.cos(t) * (1 + 0.05 * Math.sin(3 * t))), r1(cz + R * k * Math.sin(t) * (1 + 0.05 * Math.cos(4 * t)))]; })];
  /** A dry spot on the island: nudged inward from the shore along heading h. */
  const onLand = (coast, h, frac = 0.55) => polar(h, polyRadius(coast, h) * frac);
  const groves = (rnd, coast, n, trees, climate) => {
    const out = [];
    for (let i = 0; i < n; i++) {
      const [x, z] = onLand(coast, rnd() * TAU, 0.35 + rnd() * 0.35);
      out.push(feature(trees ? 'tree_grove' : 'palm_grove', x, z, 0, { count: 4 + Math.floor(rnd() * 3), radius: 18 }));
    }
    return out;
  };

  // ───────────────────────── wild motifs ─────────────────────────
  const WILD = {};

  WILD.stack_arch = (rnd, R, c) => { // a rocky isle ringed by sea stacks, one wearing a natural arch
    const coast = radial(rnd, R, { elong: 1.25, rot: rnd() * TAU, harm: [[2, 0.18], [3, 0.12], [4, 0.06]] });
    const a = rnd() * TAU, [tx, tz] = polar(a, R * 1.12);
    const feats = [feature('sea_arch', tx, tz, a + Math.PI / 2, { inner: 34, rise: 56, thick: 22 })];
    const isl = [octa(rnd, tx, tz, 34, 10)];
    const feats2 = [];
    for (let i = 0; i < 4; i++) { const h = a + (rnd() - 0.5) * 2.6, [x, z] = polar(h, R * (1.3 + rnd() * 0.5)); feats2.push(boulder(x, z, 12 + rnd() * 10, 60 + rnd() * 70, { crag: true })); }
    const top = polar(a + Math.PI, R * 0.28);
    const ridges = [ridge([polar(a + Math.PI * 0.8, R * 0.45), polar(a + Math.PI, R * 0.1), polar(a - Math.PI * 0.6, R * 0.5)], [70 * c, 95 * c, 62 * c], [R * 0.4, R * 0.45, R * 0.35])];
    const cave = onLand(coast, a + Math.PI * 0.65, 0.58);
    const hooks = [
      hook('arch_shadow', 'align', [tx, tz], 'At low sun the arch throws a bright oval on the sand. Dig where its centre falls.'),
      hook('stack_count', 'count', polar(a + 0.5, R * 1.35), `Count the ${4} stacks that stand off the island, then the stones on the beach. Add the numbers, step that many paces inland from the arch.`),
      hook('hidden_cave', 'secret', cave, 'A cave mouth faces away from the sea. You only see it from the top of the ridge.'),
    ];
    return { coast, islets: isl, ridges, peaks: [peak(top[0], top[1], 80, R * 0.5)], reef: reefAround(R, 1.3), features: [...feats, ...feats2, feature('cave', ...cave, a + Math.PI), ...offshoreRocks(rnd, coast, 8, 1.12, 1.5), ...groves(rnd, coast, 2, true)], hooks, profile: 'tiered', rough: 1.1 };
  };

  WILD.cave_dome = (rnd, R, c) => { // grassy dome, standing-stone ring on top, a hidden cave round the back
    const coast = radial(rnd, R, { elong: 1.1, rot: rnd() * TAU });
    const a = rnd() * TAU, top = polar(a, R * 0.12);
    const cliffA = a + Math.PI * 0.7;
    const ridges = [ridge([top, polar(cliffA, R * 0.42)], [50 * c, 100 * c], [R * 0.6, R * 0.3], false)];
    const cave = onLand(coast, cliffA, 0.52);
    const feats = [
      feature('stone_ring', top[0], top[1], 0, { radius: 36, count: 8 + Math.floor(rnd() * 3) }),
      feature('cave', cave[0], cave[1], cliffA + Math.PI),
      boulder(...polar(cliffA - 0.4, R * 0.5), 20, 70, { crag: true }), boulder(...polar(cliffA + 0.5, R * 0.46), 16, 54),
      ...groves(rnd, coast, 3, false), ...offshoreRocks(rnd, coast, 6, 1.1, 1.6),
    ];
    const hooks = [
      hook('stone_count', 'count', top, 'Count the standing stones on the dome. That many paces from the altar slab, toward the cave, the ground is soft.'),
      hook('altar_slab', 'secret', top, 'The altar slab is hollow beneath. Strike it at noon, when the stones shade it evenly.'),
      hook('back_cave', 'secret', cave, 'The cave faces the open sea, not the shore. Wade in at low tide to find the dry ledge.'),
    ];
    return { coast, islets: null, ridges, peaks: [peak(top[0], top[1], 70, R * 0.55)], reef: reefAround(R, 1.25), features: feats, hooks, profile: 'dome', rough: 0.9 };
  };

  WILD.ruin_hill = (rnd, R, c) => { // terraced hill carrying a toppled temple: broken walls, columns, an obelisk
    const coast = radial(rnd, R, { elong: 1.15, rot: rnd() * TAU, harm: [[2, 0.1], [3, 0.1], [6, 0.04]] });
    const a = rnd() * TAU, top = polar(a, R * 0.08);
    const ridges = [ridge([polar(a, R * 0.25), top, polar(a + Math.PI, R * 0.2)], [96 * c, 100 * c, 70 * c], [R * 0.34, R * 0.38, R * 0.3])];
    const W = 44, w = (dx, dz) => [top[0] + dx, top[1] + dz];
    const feats = [
      span('ruin_wall', ...w(-W, -W), ...w(W, -W), { height: 14 }), span('ruin_wall', ...w(W, -W), ...w(W, W), { height: 12 }),
      span('ruin_wall', ...w(W, W), ...w(-W, W), { height: 14 }), span('ruin_wall', ...w(-W, W), ...w(-W, -W * 0.2), { height: 10 }),
      feature('stone_ring', top[0], top[1], 0, { radius: 22, count: 6, columns: true }),
      feature('obelisk', ...polar(a + Math.PI * 0.9, R * 0.5), 0, { height: 40 }),
      span('cliff_path', ...polar(a + Math.PI, R * 0.82), ...polar(a + Math.PI * 1.04, R * 0.5)), span('cliff_path', ...polar(a + Math.PI * 1.04, R * 0.5), ...w(0, W)),
      ...groves(rnd, coast, 2, true), ...offshoreRocks(rnd, coast, 5, 1.1, 1.5),
    ];
    const ob = polar(a + Math.PI * 0.9, R * 0.5);
    const hooks = [
      hook('column_count', 'count', top, 'Six columns still stand in the old court. Count the toppled ones too: the sum is the number of steps from the altar to the buried door.'),
      hook('obelisk_line', 'align', ob, 'The obelisk points at the temple gate. Walk its line to the far wall and dig at the third block.'),
      hook('gate_wall', 'dig', w(0, W), 'The south wall hides a fallen lintel. Treasure is buried under the stone that carries the carved eye.'),
    ];
    return { coast, islets: null, ridges, peaks: [peak(top[0], top[1], 90, R * 0.5)], reef: reefAround(R, 1.25), features: feats, hooks, profile: 'tiered', rough: 0.9 };
  };

  WILD.wreck_cove = (rnd, R, c) => { // horseshoe beach round a cove where a great hull lies aground
    const open = rnd() * TAU;
    const coast = radial(rnd, R, { elong: 1.05, rot: rnd() * 0.3, inlets: [{ a: open, w: 0.5, d: 0.62 }], harm: [[2, 0.08], [3, 0.08]] });
    const cv = polar(open, R * 0.46);
    const ridges = [ridge([polar(open + Math.PI, R * 0.48), polar(open + Math.PI * 0.62, R * 0.4)], [74 * c, 56 * c], [R * 0.3, R * 0.3]), ridge([polar(open + Math.PI * 1.4, R * 0.42)], [48 * c], [R * 0.36], true)];
    const hull = polar(open, R * 0.72);
    const ribs = [polar(open + 0.55, R * 0.56), polar(open + 0.78, R * 0.66)];
    const feats = [
      feature('wreck_hull', hull[0], hull[1], open + 0.5, { length: 70, beam: 18 }),
      feature('wreck_ribs', ribs[0][0], ribs[0][1], 0, { from: ribs[0], to: ribs[1] }),
      ...groves(rnd, coast, 3, false), ...offshoreRocks(rnd, coast, 8, 1.15, 1.55, [6, 14]),
      boulder(...polar(open + Math.PI * 1.1, R * 0.55), 18, 64, { crag: true }),
    ];
    const hooks = [
      hook('hull_chest', 'dig', hull, 'The captain locked his chest in the stern and the sea took the stern first. Dig the sand under the broken rudder.'),
      hook('rib_count', 'count', ribs[0], 'Count the ribs of the second wreck on the beach. Walk that many paces up the slope from its bow and dig between two palms.'),
      hook('tide_mark', 'secret', cv, 'At the lowest tide a flat stone shows in the cove. Lift it.'),
    ];
    return { coast, islets: null, ridges, peaks: [peak(...polar(open + Math.PI, R * 0.4), 60, R * 0.45)], reef: reefAround(R, 1.3, ...polar(open, R * 0.3)), features: feats, hooks, profile: 'dome', rough: 1 };
  };

  WILD.spire_crag = (rnd, R, c) => { // a narrow island of sharp rock spires, caves in their feet
    const rot = rnd() * TAU;
    const coast = radial(rnd, R, { elong: 1.9, rot, harm: [[2, 0.12], [4, 0.1], [7, 0.05]] });
    const ax = polar(rot + Math.PI / 2, R * 0.58);
    const spires = [[-0.55, 150, 20], [-0.18, 190, 24], [0.2, 130, 18], [0.55, 165, 20]].map(([t, h, rr]) => {
      const [x, z] = [ax[0] * t * 1.5 + (rnd() - 0.5) * 20, ax[1] * t * 1.5 + (rnd() - 0.5) * 20];
      return { x, z, h: h * c, rr };
    });
    const ridges = [ridge(spires.map((s) => [s.x, s.z]), spires.map((s) => s.h * 0.82), spires.map((s) => s.rr * 2.2))];
    const cav = polar(rot + Math.PI * 0.05, R * 0.38);
    const feats = [
      ...spires.map((s) => boulder(s.x, s.z, s.rr, s.h, { crag: true })),
      feature('cave', cav[0], cav[1], rot + Math.PI / 2),
      ...offshoreRocks(rnd, coast, 10, 1.1, 1.6, [6, 18]),
    ];
    const hooks = [
      hook('spire_shadow', 'align', [spires[1].x, spires[1].z], 'Four spires stand along the ridge. At dusk the tallest throws its shadow onto the shorter. Dig where the tips touch.'),
      hook('foot_cave', 'secret', cav, 'A low cave opens under the second spire. The wet sand inside is the only soft ground on the isle.'),
      hook('spire_count', 'count', [spires[0].x, spires[0].z], 'Count the spires, then the rocks in the surf. Subtract: that is how many strides west of the shortest spire.'),
    ];
    return { coast, islets: null, ridges, peaks: [peak(spires[1].x, spires[1].z, 120, R * 0.5)], reef: reefAround(R, 1.4), features: feats, hooks, profile: 'spire', rough: 1.3 };
  };

  WILD.atoll = (rnd, R, c) => { // a ring of low islets round a shallow lagoon, with one hill
    const n = 5 + Math.floor(rnd() * 2), rr = R * 0.78;
    const islets = [];
    const parts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + (rnd() - 0.5) * 0.2, [x, z] = polar(a, rr);
      const q = R * (0.2 + rnd() * 0.12);
      (i === 0 ? parts : islets).push(octa(rnd, x, z, q, 12));
    }
    const coast = parts[0];
    const c0 = polar(0, rr);
    const ridges = [ridge([c0], [58 * c], [R * 0.2], true)];
    const feats = [
      feature('stone_ring', c0[0], c0[1], 0, { radius: 20, count: 6 }),
      ...islets.map((p, i) => { const q = p.reduce((s, v) => [s[0] + v[0] / p.length, s[1] + v[1] / p.length], [0, 0]); return feature(i % 2 ? 'palm_grove' : 'tree_grove', q[0], q[1], 0, { count: 5, radius: 14 }); }),
      feature('palm_grove', c0[0] + 30, c0[1] + 20, 0, { count: 5, radius: 16 }),
      ...offshoreRocks(rnd, parts[0], 4, 1.2, 1.6, [5, 9]),
    ];
    const hooks = [
      hook('islet_count', 'count', [0, 0], `Count the islets of the ring (${n}). The lagoon floor hides a ring of stones; the middle of the gap between the highest two is where the old pearl divers buried their haul.`),
      hook('center_pearl', 'dig', [0, 0], 'Wade out to the middle of the lagoon at the lowest tide. The sand there is pale and soft.'),
      hook('stone_ring', 'align', c0, 'The ring of stones on the hill islet points at its twin across the lagoon. Dig between them.'),
    ];
    return { coast, islets, ridges, peaks: [], reef: reefAround(R, 1.1), features: feats, hooks, profile: 'low', rough: 0.7, radiusOverride: R * 1.1 };
  };

  WILD.bone_spit = (rnd, R, c) => { // a long, low spit of dunes with a leviathan skeleton laid along it
    const rot = rnd() * TAU;
    const coast = radial(rnd, R, { elong: 2.6, rot, harm: [[2, 0.06], [3, 0.08], [6, 0.05]] });
    const [bx, bz] = polar(rot + Math.PI / 2, R * 0.9), [ex, ez] = polar(rot - Math.PI / 2, R * 0.9);
    const ridges = [ridge([[bx * 0.8, bz * 0.8], [0, 0], [ex * 0.5, ez * 0.5]], [40 * c, 55 * c, 30 * c], [R * 0.3, R * 0.34, R * 0.26], true)];
    const rib1 = [bx * 0.55 - ez * 0.02, bz * 0.55], rib2 = [-bx * 0.05, -bz * 0.05];
    const count = 8 + Math.floor(rnd() * 4);
    const feats = [
      feature('whale_ribs', ...rib1, 0, { from: [r1(bx * 0.6), r1(bz * 0.6)], to: [r1(bx * 0.15), r1(bz * 0.15)], count }),
      feature('palm_grove', ex * 0.4, ez * 0.4, 0, { count: 5, radius: 16 }),
      boulder(ex * 0.95, ez * 0.95, 20, 54, { crag: true }), boulder(ex * 1.15, ez * 1.15, 14, 34),
      ...offshoreRocks(rnd, coast, 7, 1.15, 1.6),
    ];
    const hooks = [
      hook('rib_count', 'count', [bx * 0.35, bz * 0.35], `Count the ribs of the great skeleton (${count}). From the last rib, pace that many strides toward the stacks and dig.`),
      hook('skull_end', 'dig', [bx * 0.7, bz * 0.7], 'The beast died head-first into the sand. Dig beneath where its jaw ends.'),
      hook('stack_line', 'align', [ex * 0.95, ez * 0.95], 'Sight from the first rib through the stack at the tail. The line crosses the dunes at the buried keg.'),
    ];
    return { coast, islets: null, ridges, peaks: [], reef: reefAround(R, 1.3), features: feats, hooks, profile: 'low', rough: 0.8 };
  };

  WILD.vent_isle = (rnd, R, c) => { // volcanic cone with a broken crater rim and steaming vents
    const coast = radial(rnd, R, { elong: 1.05, rot: rnd() * TAU, harm: [[2, 0.1], [3, 0.12], [6, 0.06]] });
    const a = rnd() * TAU;
    const rim = Array.from({ length: 7 }, (_, i) => polar(a + i * 0.75, R * 0.3));
    const ridges = [ridge(rim, rim.map((_, i) => (i === 3 ? 70 : 112 + (i % 2) * 22) * c), rim.map(() => R * 0.2))];
    const vents = [polar(a + 3.1, R * 0.12), polar(a + 3.1 + 1.9, R * 0.18), polar(a + 3.1 - 1.9, R * 0.16)];
    const feats = [
      ...vents.map((v) => feature('hot_spring', v[0], v[1], 0, { radius: 11 })),
      boulder(...polar(a + 0.4, R * 0.62), 20, 80, { crag: true }), boulder(...polar(a - 1.2, R * 0.58), 16, 52),
      feature('cave', ...polar(a + 3.1, R * 0.52), a),
      ...offshoreRocks(rnd, coast, 7, 1.12, 1.55, [6, 15]),
    ];
    const hooks = [
      hook('vent_triangle', 'align', [0, 0], 'Three vents steam inside the broken rim. Where the lines between them cross, the ground is warm and loose.'),
      hook('rim_gap', 'secret', polar(a + 2.25, R * 0.3), 'The crater rim has one gap. Through it you can see the cave mouth far below; the way is not marked.'),
      hook('cinder_chest', 'dig', polar(a + 3.1, R * 0.52), 'Black glass lines the cave floor. A chest sits under the largest slab, cooked but unopened.'),
    ];
    return { coast, islets: null, ridges, peaks: [peak(0, 0, 90, R * 0.4)], reef: reefAround(R, 1.25), features: feats, hooks, profile: 'cone', rough: 1.1 };
  };

  WILD.twin_bridge = (rnd, R, c) => { // two hills across a narrow channel, joined by one rope bridge
    const a = rnd() * TAU, d = R * 0.7;
    const [ax, az] = polar(a, d), [bx, bz] = polar(a + Math.PI, d);
    const ca = octa(rnd, ax, az, R * 0.52, 14), cb = octa(rnd, bx, bz, R * 0.44, 14);
    const ridges = [ridge([[ax, az]], [86 * c], [R * 0.42]), ridge([[bx, bz]], [70 * c], [R * 0.36])];
    const mid = [0, 0];
    const p1 = polar(a, R * 0.1), p2 = polar(a + Math.PI, R * 0.08);
    const feats = [
      span('wood_bridge', ...polar(a, R * 0.18), ...polar(a + Math.PI, R * 0.16)),
      ...groves(rnd, ca, 2, true), boulder(bx * 1.3, bz * 1.3, 16, 52, { crag: true }),
      feature('cave', ...polar(a + Math.PI, R * 0.9), a), feature('stone_ring', ax * 0.9, az * 0.9, 0, { radius: 22, count: 6 }),
      ...offshoreRocks(rnd, ca, 6, 1.15, 1.6),
    ];
    const hooks = [
      hook('bridge_planks', 'count', mid, 'Count the planks of the rope bridge. Cross, turn left, and pace out that many steps from the far post.'),
      hook('far_hill_cave', 'secret', polar(a + Math.PI, R * 0.9), 'A cave pierces the lower hill, reachable only across the bridge and down the goat track.'),
      hook('ring_line', 'align', [ax * 0.9, az * 0.9], 'The stone ring on the high hill sights across the bridge to the cave. The strongbox is on that line, on the shore.'),
    ];
    return { coast: ca, islets: [cb], ridges, peaks: [], reef: reefAround(R, 1.5), features: feats, hooks, profile: 'tiered', rough: 1, radiusOverride: R * 1.25 };
  };

  WILD.gorge = (rnd, R, c) => { // an island split nearly in two by a narrow sea gorge
    const g = rnd() * TAU;
    const coast = radial(rnd, R, { elong: 1.1, rot: rnd() * TAU, inlets: [{ a: g, w: 0.11, d: 0.78 }] });
    const sides = [g + 0.7, g - 0.7].map((t) => polar(t, R * 0.45));
    const ridges = [ridge([sides[0], polar(g + Math.PI, R * 0.3), sides[1]], [96 * c, 80 * c, 96 * c], [R * 0.3, R * 0.34, R * 0.3])];
    const inner = polar(g, R * 0.32);
    const feats = [
      span('wood_bridge', ...polar(g - 0.18, R * 0.34), ...polar(g + 0.18, R * 0.34)),
      boulder(...polar(g + 1.2, R * 0.6), 18, 60, { crag: true }), boulder(...polar(g - 1.3, R * 0.55), 16, 48),
      feature('cave', ...inner, g + Math.PI), ...groves(rnd, coast, 3, true), ...offshoreRocks(rnd, coast, 6, 1.12, 1.5),
    ];
    const hooks = [
      hook('gorge_end', 'secret', inner, 'Row to the very end of the gorge at slack tide. A cave opens at the waterline, the only dry ground within a mile.'),
      hook('bridge_count', 'count', polar(g, R * 0.34), 'The span is old rope and plank. Cross and count the planks; the same count of stones lies in a line from the bridge end.'),
      hook('twin_crag', 'align', sides[0], 'A crag on each side of the gorge faces its twin. A chest lies where their shadows meet at noon.'),
    ];
    return { coast, islets: null, ridges, peaks: [], reef: reefAround(R, 1.25), features: feats, hooks, profile: 'tiered', rough: 1 };
  };

  WILD.horseshoe_lagoon = (rnd, R, c) => { // a closed horseshoe of low land with a pale lagoon and a lone tower of rock
    const open = rnd() * TAU;
    const coast = radial(rnd, R, { elong: 1, rot: rnd() * 0.2, inlets: [{ a: open, w: 0.62, d: 0.66 }], harm: [[2, 0.06], [3, 0.05]] });
    const ridges = [ridge([polar(open + Math.PI * 0.55, R * 0.5), polar(open + Math.PI, R * 0.55), polar(open + Math.PI * 1.45, R * 0.5)], [48 * c, 66 * c, 48 * c], [R * 0.28, R * 0.3, R * 0.28], true)];
    const stack = polar(open + 0.3, R * 0.46);
    const feats = [
      boulder(stack[0], stack[1], 14, 70, { crag: true }), feature('wreck_ribs', ...polar(open + Math.PI * 0.6, R * 0.8), 0, { from: polar(open + Math.PI * 0.55, R * 0.8), to: polar(open + Math.PI * 0.7, R * 0.84) }),
      ...groves(rnd, coast, 4, false), ...offshoreRocks(rnd, coast, 6, 1.15, 1.6),
    ];
    const hooks = [
      hook('lone_stack', 'dig', stack, 'A single rock rises from the lagoon. At midday its shadow falls on the sand: dig at the tip.'),
      hook('rib_arc', 'count', polar(open + Math.PI * 0.62, R * 0.8), 'Old ribs on the east beach. The count is the number of palm-lengths from the stack to the buried keg.'),
      hook('horn_tips', 'align', polar(open + Math.PI, R * 0.55), 'Stand on the high dune and sight along the horns; where the line meets the stack, the chest is a stride to the left.'),
    ];
    return { coast, islets: null, ridges, peaks: [], reef: reefAround(R, 1.3, ...polar(open, R * 0.3)), features: feats, hooks, profile: 'dome', rough: 0.9 };
  };

  WILD.sandbar_chain = (rnd, R, c) => { // a string of dunes and rocks along a shoal
    const rot = rnd() * TAU, n = 4 + Math.floor(rnd() * 2);
    const parts = [];
    for (let i = 0; i < n; i++) {
      const t = (i / (n - 1) - 0.5) * 2, [x, z] = polar(rot, t * R * 0.95);
      const bend = Math.sin(t * 2) * R * 0.25, [px, pz] = polar(rot + Math.PI / 2, bend);
      parts.push(octa(rnd, x + px, z + pz, R * (i === Math.floor(n / 2) ? 0.34 : 0.17 + rnd() * 0.07), 10));
    }
    const mid = parts[Math.floor(n / 2)];
    const cen = mid.reduce((s, v) => [s[0] + v[0] / mid.length, s[1] + v[1] / mid.length], [0, 0]);
    const ridges = [ridge([cen], [52 * c], [R * 0.26], true)];
    const feats = [
      feature('palm_grove', cen[0] - 14, cen[1], 0, { count: 5, radius: 14 }), feature('stone_ring', cen[0] + 4, cen[1] + 6, 0, { radius: 16, count: 5 }),
      ...parts.slice(0, n).filter((_, i) => i !== Math.floor(n / 2)).map((p, i) => boulder(p[0][0], p[0][1], 10 + i * 2, 22 + i * 6)),
    ];
    const hooks = [
      hook('chain_count', 'count', cen, `Count the dunes of the chain (${n}). The one the sea cuts through at high water holds the box.`),
      hook('shoal_stone', 'dig', cen, 'The ring of low stones points along the chain. Dig at its far end, in the sand the tide never reaches.'),
      hook('end_rocks', 'align', [parts[0][0][0], parts[0][0][1]], 'The two end rocks and the highest dune stand in line only from one place on the shoal. Dig there.'),
    ];
    return { coast: mid, islets: parts.filter((p) => p !== mid), ridges, peaks: [], reef: reefAround(R, 1.2), features: feats, hooks, profile: 'low', rough: 0.7, radiusOverride: R * 1.1 };
  };

  // ───────────────────────── forts, sea forts, seaposts, shrines, treasuries ─────────────────────────
  const FORT = (rnd, R, c) => { // a skeleton fort: walled keep on a ringed hill, steep path, hidden sally cave
    const coast = radial(rnd, R, { elong: 1.1, rot: rnd() * TAU, harm: [[2, 0.1], [3, 0.1], [5, 0.04]] });
    const a = rnd() * TAU, kp = polar(a + Math.PI, R * 0.08), land = a; // gate faces the landing side
    const ridges = [ridge([polar(a + Math.PI, R * 0.28), kp, polar(a, R * 0.3)], [102 * c, 106 * c, 62 * c], [R * 0.4, R * 0.42, R * 0.36])];
    const land0 = polar(a, polyRadius(coast, a) * 0.96);
    const feats = [
      feature('fort_keep', kp[0], kp[1], land + Math.PI, { radius: 46, towers: 4 }),
      span('cliff_path', ...polar(a, R * 0.86), ...polar(a + 0.15, R * 0.55)), span('cliff_path', ...polar(a + 0.15, R * 0.55), ...polar(a + 0.04, R * 0.3)),
      span('pier', land0[0] * 0.9, land0[1] * 0.9, land0[0] * 1.4, land0[1] * 1.4),
      boulder(...polar(a + 2.1, R * 0.7), 18, 60, { crag: true }), boulder(...polar(a - 2.0, R * 0.65), 14, 44),
      feature('cave', ...polar(a + Math.PI * 0.55, R * 0.5), a + Math.PI * 1.55),
      ...groves(rnd, coast, 2, true), ...offshoreRocks(rnd, coast, 6, 1.1, 1.5),
    ];
    const hooks = [
      hook('banner_line', 'align', kp, 'The black banner on the keep and the landing pier line up with a notch in the north wall. Dig where the line leaves the wall.'),
      hook('sally_cave', 'secret', polar(a + Math.PI * 0.55, R * 0.5), 'A cave below the cliff came out under the fort, once. Its far end is sealed with fallen stone and a locked chest.'),
      hook('tower_count', 'count', kp, 'Four towers guard the yard. Count the steps of the steepest path to the gate; that many paces inside the north wall, dig.'),
    ];
    return { coast, islets: null, ridges, peaks: [peak(kp[0], kp[1], 90, R * 0.5)], reef: reefAround(R, 1.25), features: feats, hooks, profile: 'tiered', rough: 1 };
  };

  const SEAFORT = (rnd, R, c) => { // a bastion platform standing in the shallows, tied to a rock by a rope bridge
    const a = rnd() * TAU, rk = polar(a, R * 0.62), pl = polar(a + Math.PI, R * 0.34);
    const coast = octa(rnd, rk[0], rk[1], R * 0.42, 11);
    const ridges = [ridge([rk], [46 * c], [R * 0.5])];
    const hd = Math.atan2(pl[0] - rk[0], pl[1] - rk[1]);
    const feats = [
      feature('stilt_platform', pl[0], pl[1], a, { w: 58, d: 40, tower: true, battlements: true }),
      span('wood_bridge', ...polar(a, R * 0.3), ...polar(a + Math.PI, R * 0.12)),
      boulder(...polar(a + 1.3, R * 0.95), 10, 36, { crag: true }), boulder(...polar(a - 1.2, R * 0.9), 8, 24),
      ...offshoreRocks(rnd, coast, 6, 1.4, 2.4, [4, 9], [[pl[0], pl[1], 48]]),
    ];
    const hooks = [
      hook('lantern_cycle', 'secret', pl, 'The bastion lantern blinks on the hour. Row under it and look down: the lower pilings carry a locked sea-chest.'),
      hook('rock_line', 'align', rk, 'The anchor rock, the bridge post and the lantern stand in one line. Dig on the rock where that line ends.'),
    ];
    return { coast, islets: null, ridges, peaks: [], reef: reefAround(R, 2.0, pl[0] * 0.4, pl[1] * 0.4), features: feats, hooks, profile: 'low', rough: 0.9, radiusOverride: R * 1.1 };
  };

  const SEAPOST = (rnd, R, c) => { // a tiny settled rock: one stall, a lantern, a short pier
    const a = rnd() * TAU;
    const coast = radial(rnd, R, { elong: 1.2, rot: rnd() * TAU, harm: [[2, 0.12], [3, 0.08]] });
    const stall = polar(a + Math.PI, R * 0.2), pr = polar(a, polyRadius(coast, a) * 0.78), pe = polar(a, polyRadius(coast, a) * 0.78 + 78);
    const ridges = [ridge([polar(a + Math.PI, R * 0.2)], [34 * c], [R * 0.55], true)];
    const feats = [
      feature('merchant_stall', stall[0], stall[1], a + Math.PI),
      feature('lantern_post', ...polar(a + 0.7, R * 0.45), 0),
      span('pier', pr[0], pr[1], pe[0], pe[1]),
      boulder(...polar(a + Math.PI * 0.6, R * 1.25), 9, 30), boulder(...polar(a - Math.PI * 0.6, R * 1.2), 7, 22),
    ];
    const hooks = [hook('tally_stone', 'dig', polar(a - 1.4, R * 0.5), 'The trader scratches his tally on a stone behind the stall. The coin he does not count is under it.')];
    return { coast, islets: null, ridges, peaks: [], reef: reefAround(R, 1.5), features: feats, hooks, profile: 'low', rough: 0.9 };
  };

  const SHRINE = (rnd, R, c, gold) => { // a lonely rock island with a carved doorway cut into its cliff, columns toppled before it
    const coast = radial(rnd, R, { elong: 1.15, rot: rnd() * TAU, harm: [[2, 0.1], [3, 0.08]] });
    const a = rnd() * TAU, face = polar(a + Math.PI, R * 0.45);
    const ridges = [ridge([polar(a + Math.PI, R * 0.55), polar(a + Math.PI * 1.1, R * 0.22)], [78 * c, 60 * c], [R * 0.5, R * 0.4])];
    const door = polar(a + Math.PI, R * 0.28), court = polar(a, R * 0.15);
    const feats = [
      feature('shrine_gate', door[0], door[1], a + Math.PI, { gold }),
      feature('stone_ring', court[0], court[1], 0, { radius: 26, count: 6, columns: true }),
      ...(gold ? [feature('obelisk', ...polar(a + 0.9, R * 0.5), 0, { height: 30 }), feature('obelisk', ...polar(a - 0.9, R * 0.5), 0, { height: 30 })] : [feature('obelisk', ...polar(a + 1.3, R * 0.55), 0, { height: 28 })]),
      boulder(...polar(a + Math.PI * 0.75, R * 0.62), 14, 46, { crag: true }),
      ...offshoreRocks(rnd, coast, 5, 1.1, 1.5, [6, 12]),
    ];
    const hooks = [
      hook('door_glow', 'secret', door, gold ? 'The golden doorway only gleams from the sea. Row to the gate at low water and the lintel opens a crack.' : 'The carved doorway glows at dusk. The glow shows the way down; the door itself is only a picture.'),
      hook('column_ring', 'count', court, 'Count the columns of the court, standing and fallen alike. That is the number of stones to lift on the first step.'),
      hook('obelisk_shadow', 'align', polar(a + 1.1, R * 0.5), 'The obelisk shadow touches the door at the turn of the tide. Dig where it first reaches the court.'),
    ];
    return { coast, islets: null, ridges, peaks: [], reef: reefAround(R, 1.4), features: feats, hooks, profile: 'tiered', rough: 1 };
  };

  // ───────────────────────── settled harbour outposts ─────────────────────────
  const OUTPOST = (rnd, R, c, variant) => { // bay-front harbour: tavern on the rise, shops facing the water, two piers, a lookout
    const bay = rnd() * TAU, w = variant === 'wide' ? 0.62 : 0.46, d = variant === 'wide' ? 0.62 : 0.74;
    const coast = radial(rnd, R, { elong: 1.1, rot: rnd() * 0.2, inlets: [{ a: bay, w, d }], harm: [[2, 0.1], [3, 0.08], [5, 0.04]] });
    const edge = (off, k = 0.88) => polar(bay + off, Math.max(30, polyRadius(coast, bay + off) * k));
    const face = (p, toward) => { const ux = toward[0] - p[0], uz = toward[1] - p[1], L = Math.hypot(ux, uz) || 1; return Math.atan2(ux / L, -uz / L); };
    const mouth = polar(bay, polyRadius(coast, bay) * 0.5);
    const rise = polar(bay + Math.PI, R * 0.2);
    const ridges = [ridge([polar(bay + Math.PI * 0.62, R * 0.4), polar(bay + Math.PI, R * 0.32), polar(bay + Math.PI * 1.38, R * 0.4)], [82 * c, 96 * c, 80 * c], [R * 0.3, R * 0.34, R * 0.3]), ridge([polar(bay + Math.PI, R * 0.55)], [30], [R * 0.4], true)];
    const spots = [-0.55, -0.3, 0.3, 0.55].map((o) => edge(o, 0.86));
    const tav = polar(bay + Math.PI * 0.82, R * 0.34);
    const pierA = edge(-0.14, 0.98), pierB = edge(0.16, 0.98);
    const out = (p, L) => { const u = Math.hypot(p[0], p[1]) || 1; return [p[0] - (p[0] / u) * 0 + Math.sin(bay) * L, p[1] - Math.cos(bay) * L]; };
    const feats = [
      feature('tavern', tav[0], tav[1], face(tav, mouth)),
      feature('shipwright', spots[0][0], spots[0][1], face(spots[0], mouth)),
      feature('trading_post', spots[1][0], spots[1][1], face(spots[1], mouth), { small: true }),
      feature('trading_post', spots[2][0], spots[2][1], face(spots[2], mouth), { small: true }),
      feature('merchant_stall', spots[3][0], spots[3][1], face(spots[3], mouth)),
      feature('lookout', ...polar(bay + Math.PI * 1.25, R * 0.42), face(polar(bay + Math.PI * 1.25, R * 0.42), mouth)),
      span('pier', pierA[0] - Math.sin(bay) * 6, pierA[1] + Math.cos(bay) * 6, pierA[0] + Math.sin(bay) * 80, pierA[1] - Math.cos(bay) * 80),
      span('pier', pierB[0] - Math.sin(bay) * 6, pierB[1] + Math.cos(bay) * 6, pierB[0] + Math.sin(bay) * 74, pierB[1] - Math.cos(bay) * 74),
      feature('lantern_post', ...edge(-0.9, 0.97), 0, { beacon: true }), feature('lantern_post', ...edge(0.9, 0.97), 0, { beacon: true }),
      boulder(...polar(bay + Math.PI * 0.7, R * 0.78), 18, 58, { crag: true }),
      ...groves(rnd, coast, 3, variant === 'tree', variant === 'tree'), ...offshoreRocks(rnd, coast, 8, 1.2, 1.7, [5, 12], [[mouth[0], mouth[1], 95]]),
    ];
    const hooks = [
      hook('harbour_bell', 'secret', edge(0, 0.9), 'The harbour bell rings once when the tide turns. The old harbourmaster kept his strongbox under the post it hangs from.'),
      hook('tavern_cellar', 'dig', tav, 'Under the tavern there is a cellar nobody opens. Dig behind the rain barrel on the uphill side.'),
      hook('lookout_line', 'align', polar(bay + Math.PI * 1.25, R * 0.42), 'From the lookout, the two lantern posts mark a line across the bay. Midway along it, a stride inshore, the smugglers hid their haul.'),
    ];
    return { coast, islets: null, ridges, peaks: [peak(rise[0], rise[1], 80, R * 0.45)], reef: reefAround(R, 1.3, ...polar(bay, R * 0.4)), features: feats, hooks, profile: 'tiered', rough: 1 };
  };


  // ───────────────────────── signature structures (the headline of each wild island; never a town) ─────────────────────────
  /** A dry spot inside the coast, away from every placed feature, at fraction [lo,hi] of the shore radius. */
  function freeSpot(rnd, coast, feats, lo, hi, clear = 55, avoid = null) {
    let best = null, bestD = -1;
    for (let i = 0; i < 80; i++) {
      const h = rnd() * TAU, e = polyRadius(coast, h), r = e * (lo + (hi - lo) * rnd());
      const p = polar(h, r);
      if (!pip(p[0], p[1], coast)) continue;
      const d = Math.min(1e9, ...feats.filter((f) => f.dx !== undefined).map((f) => Math.hypot(p[0] - f.dx, p[1] - f.dz) - (f.radius || 0)));
      if (avoid && Math.hypot(p[0] - avoid[0], p[1] - avoid[1]) < 70) continue;
      if (d > clear) return { p, h, e };
      if (d > bestD) { bestD = d; best = { p, h, e }; }
    }
    return best;
  }
  const SIGS = {
    graveyard(rnd, coast, d) {
      const s = freeSpot(rnd, coast, d.features, 0.25, 0.5, 70); if (!s) return;
      const n = 12 + Math.floor(rnd() * 6);
      d.features.push(feature('graveyard', s.p[0], s.p[1], s.h + Math.PI, { count: n }));
      d.hooks.unshift(
        hook('epitaph_count', 'count', s.p, `Count the headstones in the burial ground (${n}). The one that leans the other way marks the grave; dig at its foot, ${Math.max(3, n - 7)} paces from the crypt door.`),
        hook('crypt_door', 'secret', s.p, 'The crypt door is iron, the lock is rust. Behind it, a coffin with the wrong name carved on it.'));
      return 'burial ground';
    },
    pirate_camp(rnd, coast, d) {
      const s = freeSpot(rnd, coast, d.features, 0.52, 0.72, 60); if (!s) return;
      d.features.push(feature('pirate_camp', s.p[0], s.p[1], s.h, { tents: 3 }));
      d.hooks.unshift(
        hook('cold_fire', 'dig', s.p, 'The fire ring is cold, but the ash is not what it seems. Dig under the ring, between the log seats, where the crew hid its share.'),
        hook('rum_casks', 'count', s.p, 'Three casks stand by the tents. Only one is full; the other two sit on the loot. Tap the heaviest.'));
      return 'abandoned pirate camp';
    },
    tribal_village(rnd, coast, d) {
      const s = freeSpot(rnd, coast, d.features, 0.2, 0.42, 70); if (!s) return;
      d.features.push(feature('tribal_village', s.p[0], s.p[1], s.h, { huts: 5 }));
      d.hooks.unshift(
        hook('totem_faces', 'align', s.p, 'The totem carries five faces, bottom to top. Turn each hut door toward its face in order; the last door points at the offering stone.'),
        hook('hut_count', 'count', s.p, 'The village keeps a hut for each season of their calendar. The empty hut is the one with its thatch unburned: look under its floor.'));
      return 'tribal village';
    },
    waterfall(rnd, coast, d) {
      const h = rnd() * TAU, e = polyRadius(coast, h);
      const top = polar(h, e * 0.34), toward = polar(h, 1);
      d.ridges = [...(d.ridges || []), { pts: [polar(h, e * 0.15), polar(h, e * 0.42)].map((q) => q.map(r1)), h: [84, 70], w: [e * 0.3, e * 0.26] }];
      d.features.push(feature('waterfall', top[0], top[1], 0, { dir: [toward[0], toward[1]], width: 8 }));
      const foot = polar(h, e * 0.8);
      d.hooks.unshift(
        hook('behind_falls', 'secret', foot, 'The water hides a ledge. Row to the plunge pool and look behind the white curtain at low tide.'),
        hook('pool_stones', 'count', foot, 'Count the foam rings at the foot of the falls. That many strides along the stream bed, upstream, is the dry hollow.'));
      return 'waterfall';
    },
    skull_rock(rnd, coast, d) {
      const h = rnd() * TAU, e = polyRadius(coast, h);
      const p = polar(h, e * 0.62);
      d.ridges = [...(d.ridges || []), { pts: [p.map(r1)], h: [58], w: [46] }];
      d.features.push(feature('skull_rock', p[0], p[1], h + Math.PI, { size: 1.0 }));
      d.hooks.unshift(
        hook('skull_gaze', 'align', p, 'The skull stares at one point of the sea. Row along its line of sight to where the water turns pale: that is the wreck of the ship that made it.'),
        hook('skull_gems', 'secret', p, 'One eye socket holds a gem, the other holds a dark. Only the dark one opens.'));
      return 'giant skull rock';
    },
    lighthouse_ruin(rnd, coast, d) {
      const h = rnd() * TAU, e = polyRadius(coast, h);
      const p = polar(h, e * 0.8);
      d.features.push(feature('lighthouse_ruin', p[0], p[1], 0, {}));
      d.hooks.unshift(
        hook('dead_beam', 'align', p, 'The sheared lantern points at a gap in the reef. Follow it out to the third rock and dig into its shadow side.'),
        hook('keeper_cellar', 'dig', p, 'The keeper dug a cellar under the lamp house; the stair collapsed but the cellar did not.'));
      return 'ruined lighthouse';
    },
    cannon_battery(rnd, coast, d) {
      const h = rnd() * TAU, e = polyRadius(coast, h);
      const p = polar(h, e * 0.7);
      d.features.push(feature('cannon_battery', p[0], p[1], h, { count: 4 }));
      d.hooks.unshift(
        hook('gun_line', 'align', p, 'Four old guns aim at the same patch of sea. The ship they sank still holds its strongbox; the guns keep the bearing.'),
        hook('shot_pile', 'dig', p, 'Count the cannonballs in the shot pile; the powder store is that many paces behind the parapet.'));
      return 'cannon battery';
    },
    mast_wreck(rnd, coast, d) {
      const s = freeSpot(rnd, coast, d.features, 0.4, 0.62, 60); if (!s) return;
      d.features.push(feature('mast_wreck', s.p[0], s.p[1], 0, {}));
      d.hooks.unshift(
        hook('mast_shadow', 'align', s.p, 'The mast was driven in by a storm. At noon its shadow touches the buried hatch cover.'),
        hook('torn_sail', 'secret', s.p, 'Read the shredded sail: the stitched marks are a route, not rot.'));
      return 'wrecked mast on the headland';
    },
  };

  const KINDS = { ...WILD, fort: FORT, seafort: SEAFORT, seapost: SEAPOST, shrine: (r, R, c) => SHRINE(r, R, c, false), treasury: (r, R, c) => SHRINE(r, R, c, true), outpost: (r, R, c) => OUTPOST(r, R, c, 'bay'), outpost_wide: (r, R, c) => OUTPOST(r, R, c, 'wide'), outpost_tree: (r, R, c) => OUTPOST(r, R, c, 'tree') };

  /** @returns {{R:number, coastline, extraIslets, reefFlats, ridges, peaks, features, hooks, profile, rough} | null} */
  return function design(kind, R, rnd, climate = 1, sig = null) {
    const f = KINDS[kind];
    if (!f) return null;
    const d = f(rnd, R, climate);
    d.hooks = d.hooks || [];
    const signature = sig && SIGS[sig] ? SIGS[sig](rnd, d.coast, d) : null;
    return {
      signature: signature || null,
      R: d.radiusOverride || R, coastline: d.coast, extraIslets: d.islets || null, reefFlats: d.reef || null, ridges: d.ridges || null,
      peaks: d.peaks || [], features: d.features, hooks: d.hooks || null, profile: d.profile || null, rough: d.rough ?? 1,
    };
  };
}

export const DESIGN_KINDS = ['stack_arch', 'cave_dome', 'ruin_hill', 'wreck_cove', 'spire_crag', 'atoll', 'bone_spit', 'vent_isle', 'twin_bridge', 'gorge', 'horseshoe_lagoon', 'sandbar_chain',
  'fort', 'seafort', 'seapost', 'shrine', 'treasury', 'outpost', 'outpost_wide', 'outpost_tree'];
