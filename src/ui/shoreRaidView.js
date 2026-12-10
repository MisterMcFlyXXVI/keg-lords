// "Make Landfall": 45-60 second shore mini-games at a contract's target island, fort, sea fort or
// sunken shrine. A full-screen overlay over a lazily loaded low-poly 3D scene (views/shoreScene.js).
//   • dig          - match a torn north-up map sketch to the (rotated) island seen from the air, tap
//                    where the X lies, dig the sand mound down to the chest, then beat the skeletons
//                    that burst out of the sand
//   • riddle       - two verses name two landmarks: find the first, then dig halfway to the second
//   • bounty /     - first-person four-weapon fight: Cutlass lunge + Block, Flintlock, Longsight Rifle
//     phantom_raid   snipe, Blunderbuss knockback; waves end in a Skeleton Captain or the Lantern Warden
//   • shrine_dive  - rotate coral-channel totems to carry the current from the shrine door to the
//                    reliquary before your breath runs out
// Every name (foes, weapons, landmarks, verses) comes from encounters.json; the island geometry
// comes from the same worldMap blueprint as the Sea Chart and the 3D islands.

import enc from '../data/encounters.json';
import { pointInPolygon } from '../core/islandShape.js';
import { mulberry32, hashString, clamp } from '../core/mathUtil.js';
import { getCaptain } from '../core/state.js';
import { SHIPS } from '../core/navigation.js';
import { equippedLook, flameColor, washupAt, collectWashup } from '../core/shipyard.js';
import * as sfx from '../engine/sfx.js';
import { icon, iconImage, LANDMARK_ICON } from './icons.js';

const SH = enc.shore;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

/** Points of interest on an island: blueprint features, peaks and a few seeded decor props. */
export function landmarksFor(loc, rnd) {
  const bp = loc.blueprint;
  const out = [];
  for (const f of bp.features || []) if (SH.landmarks[f.type] && f.type !== 'harbor') out.push({ type: f.type, x: f.dx, z: f.dz });
  (bp.peaks || []).forEach((p, i) => { if (i < 2) out.push({ type: 'peak', x: p.dx, z: p.dz }); });
  const poly = bp.coastline;
  for (const type of SH.decor) {
    for (let k = 0; k < 40; k++) {
      const a = rnd() * Math.PI * 2, r = rnd() * bp.radius * 0.75;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (pointInPolygon(x, z, poly) && out.every((o) => Math.hypot(o.x - x, o.z - z) > bp.radius * 0.28)) { out.push({ type, x, z }); break; }
    }
  }
  return out.map((o) => {
    if (o.type !== 'painting') return { ...o, name: SH.landmarks[o.type], icon: LANDMARK_ICON[o.type] || 'pointer' };
    const arts = Object.keys(SH.paintings), art = arts[Math.floor(rnd() * arts.length)];
    return { ...o, art, name: SH.paintings[art], icon: LANDMARK_ICON.painting };
  });
}

function randomInside(loc, rnd, avoid = []) {
  const bp = loc.blueprint;
  for (let k = 0; k < 200; k++) {
    const x = (rnd() * 2 - 1) * bp.radius * 0.8, z = (rnd() * 2 - 1) * bp.radius * 0.8;
    if (!pointInPolygon(x, z, bp.coastline)) continue;
    if (avoid.some((a) => Math.hypot(a.x - x, a.z - z) < bp.radius * 0.18)) continue;
    // keep away from the beach so the X is "inland"
    if (!pointInPolygon(x * 1.15, z * 1.15, bp.coastline)) continue;
    return { x, z };
  }
  return { x: 0, z: 0 };
}

function playerShip() {
  try {
    const c = getCaptain();
    if (!c) return null;
    const type = SHIPS[c.active_ship_type] ? c.active_ship_type : 'sloop';
    return { type, look: equippedLook({ ...c, ship_cosmetics: c.ship_cosmetics || {} }), shipName: c.ship_name, flameColor: flameColor(c), emissaryColor: null, pet: null, cargo: [] };
  } catch { return null; }
}

const SCOPE_SVG = `<svg viewBox="0 0 200 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <defs><mask id="scope-hole"><rect width="200" height="200" fill="#fff"/><circle cx="100" cy="100" r="62" fill="#000"/></mask>
  <radialGradient id="scope-vig" cx="50%" cy="50%" r="50%"><stop offset="78%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="#000" stop-opacity=".55"/></radialGradient></defs>
  <rect width="200" height="200" fill="#0b0703" mask="url(#scope-hole)"/>
  <circle cx="100" cy="100" r="62" fill="url(#scope-vig)"/>
  <circle cx="100" cy="100" r="63.5" fill="none" stroke="#c9a227" stroke-width="3"/>
  <circle cx="100" cy="100" r="67" fill="none" stroke="#6e5212" stroke-width="3"/>
  <circle cx="100" cy="100" r="70" fill="none" stroke="#e9c86a" stroke-width="1"/>
  <path d="M100 40V88M100 112V160M40 100H88M112 100H160" stroke="#1c130a" stroke-width="1.2"/>
  <path d="M96 128H104M94 140H106M98 116H102" stroke="#1c130a" stroke-width="1"/>
  <circle cx="100" cy="100" r="1.6" fill="#9e1b16"/>
</svg>`;

/**
 * Open a landfall mini-game.
 * @param {{kind:string, loc:object, seed?:string|number, onDone:(ok:boolean)=>void}} o
 */
export function openLandfall({ kind, loc, seed = Date.now(), onDone = () => {} }) {
  const K = SH.kinds[kind];
  if (!K) { onDone(false); return null; }
  const seedN = typeof seed === 'number' ? seed : hashString(String(seed));
  const rnd = mulberry32(seedN);
  const el = document.createElement('div');
  el.className = `shore shore--${kind}`;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', K.name);
  el.innerHTML = `
    <div class="shore__head">
      <div><b>${esc(K.name)}</b><span>${esc(loc.name)} · ${esc(loc.grid)}</span></div>
      <div class="shore__timer"><i data-ref="time"></i><span data-ref="time-txt"></span></div>
      <button class="shore__x" data-act="quit" aria-label="Give up">${icon('close')}</button>
    </div>
    <p class="shore__msg" data-ref="msg">${esc(K.intro)}</p>
    <div class="shore__stage"><canvas></canvas>
      <div class="shore__scope" data-ref="scope" hidden>${SCOPE_SVG}</div>
      <div class="shore__hurt" data-ref="hurt"></div>
      <div class="shore__glint" data-ref="glint" hidden></div>
      <div class="shore__loading" data-ref="loading"><span>Rowing ashore…</span></div>
      <div class="shore__sketch" data-ref="sketch" hidden><canvas></canvas><span>Torn map</span></div>
    </div>
    <div class="shore__bar" data-ref="bar"></div>`;
  document.body.appendChild(el);
  document.body.classList.add('shore-open');
  const ref = (n) => el.querySelector(`[data-ref="${n}"]`);
  const [cv, sketchCv] = el.querySelectorAll('canvas');
  const sg = sketchCv.getContext('2d');
  const msg = (t, cls = '') => { const m = ref('msg'); m.textContent = t; m.className = `shore__msg ${cls}`; };

  const st = {
    kind, phase: 'start', started: performance.now(), duration: K.duration_s, done: false,
    rot: Math.floor(rnd() * 4) * (Math.PI / 2) + (rnd() - 0.5) * 0.5, marks: landmarksFor(loc, rnd),
    target: null, stage: 1, digs: 0, foes: [], wave: 0, waves: null, hp: 100, weapon: 'cutlass', reload: {}, block: false,
    grid: null, breath: 1, W: 0, H: 0,
  };
  st.wash = washupAt(loc);
  if (st.wash) { ref('glint').hidden = false; ref('glint').textContent = `${st.wash.entry.spy}. Tap the glint to pick it up.`; }
  if (import.meta.env.DEV) el.__state = st; // dev-only handle for the e2e test
  const R = loc.blueprint.radius;
  let scene = null;

  // ───────── geometry: island local (x,z) <-> screen, through the 3D camera ─────────
  const toLocal = (px, py) => scene?.pickGround(px, py) || null;
  st.toScreen = (x, z) => scene.toScreen(x, z);
  st.foeScreen = (f) => scene.foeScreen(f);
  st.tileScreen = (c, r) => scene.tileScreen(c, r);

  function resize() {
    const r = cv.parentElement.getBoundingClientRect();
    st.W = r.width; st.H = r.height;
    scene?.resize(r.width, r.height);
    sketchCv.width = 220; sketchCv.height = 220;
  }

  // ───────── the torn parchment sketch (always north-up) ─────────
  async function drawSketch() {
    const Wd = 220, Hd = 220, pad = 0.8;
    const s = (Wd / 2 / R) * pad;
    const P = (x, z) => ({ x: Wd / 2 + x * s, y: Hd / 2 + z * s });
    sg.fillStyle = '#e8d6a8'; sg.fillRect(0, 0, Wd, Hd);
    sg.strokeStyle = 'rgba(106,74,42,.18)';
    for (let i = 0; i < 6; i++) { sg.beginPath(); sg.moveTo(0, 20 + i * 36); sg.lineTo(Wd, 14 + i * 36); sg.stroke(); }
    const poly = loc.blueprint.coastline.map(([x, z]) => P(x, z));
    sg.beginPath(); poly.forEach((p, i) => (i ? sg.lineTo(p.x, p.y) : sg.moveTo(p.x, p.y))); sg.closePath();
    sg.fillStyle = '#d8c08a'; sg.fill(); sg.lineWidth = 2; sg.strokeStyle = '#6a4a2a'; sg.stroke();
    const imgs = await Promise.all(st.marks.map((m) => iconImage(m.icon)));
    sg.save(); sg.filter = 'sepia(1) saturate(.6) brightness(.55)';
    st.marks.forEach((m, i) => { const p = P(m.x, m.z); sg.drawImage(imgs[i], p.x - 11, p.y - 11, 22, 22); });
    sg.restore();
    // compass: the sketch is north-up
    sg.fillStyle = '#6a2a10'; sg.font = 'bold 14px Georgia'; sg.textAlign = 'center'; sg.textBaseline = 'middle'; sg.fillText('N', Wd - 16, 18);
    sg.beginPath(); sg.moveTo(Wd - 16, 26); sg.lineTo(Wd - 20, 40); sg.lineTo(Wd - 12, 40); sg.closePath(); sg.fill();
    // the X and a torn, sea-stained edge
    const p = P(st.target.x, st.target.z);
    sg.strokeStyle = '#a01010'; sg.lineWidth = 4;
    sg.beginPath(); sg.moveTo(p.x - 8, p.y - 8); sg.lineTo(p.x + 8, p.y + 8); sg.moveTo(p.x + 8, p.y - 8); sg.lineTo(p.x - 8, p.y + 8); sg.stroke();
    sg.fillStyle = '#123a48';
    sg.beginPath(); sg.moveTo(0, 220); for (let x = 0; x <= 220; x += 11) sg.lineTo(x, 206 + Math.sin(x * 1.3) * 6); sg.lineTo(220, 220); sg.fill();
  }

  // ───────── phases ─────────
  function startDig() {
    st.phase = 'find';
    st.target = randomInside(loc, rnd, st.marks);
    scene.setMode('island');
    ref('sketch').hidden = false;
    ref('sketch').onclick = () => ref('sketch').classList.toggle('is-big');
    drawSketch();
  }
  function startRiddle() {
    st.phase = 'riddle1';
    scene.setMode('island');
    const pool = [...st.marks];
    const a = pool.splice(Math.floor(rnd() * pool.length), 1)[0];
    const b = pool.length ? pool[Math.floor(rnd() * pool.length)] : { x: 0, z: 0, name: SH.landmarks.peak };
    const v1s = a.type === 'painting' ? SH.riddles.stage1_painting : SH.riddles.stage1;
    st.riddle = { a, b, v1: v1s[Math.floor(rnd() * v1s.length)].replace('{a}', a.name), v2: SH.riddles.stage2[Math.floor(rnd() * SH.riddles.stage2.length)].replace('{b}', b.name) };
    st.target = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
    msg(`Verse I: ${st.riddle.v1}`);
    renderBar();
  }
  function startFight(waves) {
    st.phase = 'fight';
    st.waves = waves.map((w) => [...w]);
    st.wave = 0;
    ref('sketch').hidden = true;
    scene.setMode('arena');
    scene.setWeapon(st.weapon);
    spawnWave();
    renderBar();
  }
  function spawnWave() {
    const list = st.waves[st.wave] || [];
    st.foes = list.map((id, i) => {
      const f = SH.foes[id];
      return { id: `${id}${st.wave}_${i}`, type: id, ...f, hp: f.hp, max: f.hp, dist: 1 + i * 0.12, lane: list.length === 1 ? 1 : i % 3, atk: f.attack_s, phaseT: rnd() * 3, flash: 0 };
    });
    if (st.foes.some((f) => f.boss)) msg(`${st.foes.find((f) => f.boss).name} steps forward!`, 'is-bad');
    sfx.rattle();
  }
  function startShrine() {
    st.phase = 'shrine';
    const N = K.grid;
    // carve a random path from the door (left, row r0) to the reliquary (right, row r1)
    const r0 = Math.floor(rnd() * N), r1 = Math.floor(rnd() * N);
    const path = [[0, r0]];
    const seen = new Set([`0,${r0}`]);
    let [c, r] = [0, r0];
    while (!(c === N - 1 && r === r1)) {
      const opts = [[c + 1, r], [c, r + 1], [c, r - 1]].filter(([cc, rr]) => cc < N && rr >= 0 && rr < N && !seen.has(`${cc},${rr}`));
      const toward = opts.filter(([cc, rr]) => (cc === N - 1 ? rr === r1 || Math.abs(rr - r1) < Math.abs(r - r1) : true));
      const pickFrom = toward.length ? toward : opts;
      if (!pickFrom.length) break;
      [c, r] = pickFrom[Math.floor(rnd() * pickFrom.length)];
      if (c === N - 1 && r !== r1) { // walk down the last column
        while (r !== r1) { path.push([c, r]); seen.add(`${c},${r}`); r += Math.sign(r1 - r); }
      }
      path.push([c, r]); seen.add(`${c},${r}`);
    }
    // tiles: bitmask N=1 E=2 S=4 W=8
    const grid = Array.from({ length: N }, () => Array(N).fill(0));
    const link = (a, b) => {
      const [ac, ar] = a, [bc, br] = b;
      if (bc > ac) { grid[ar][ac] |= 2; grid[br][bc] |= 8; } else if (bc < ac) { grid[ar][ac] |= 8; grid[br][bc] |= 2; }
      else if (br > ar) { grid[ar][ac] |= 4; grid[br][bc] |= 1; } else { grid[ar][ac] |= 1; grid[br][bc] |= 4; }
    };
    for (let i = 1; i < path.length; i++) link(path[i - 1], path[i]);
    grid[r0][0] |= 8; grid[r1][N - 1] |= 2;
    for (let rr = 0; rr < N; rr++) for (let cc = 0; cc < N; cc++) {
      if (!grid[rr][cc]) grid[rr][cc] = [5, 10, 3, 6, 12, 9, 7, 14][Math.floor(rnd() * 8)];
      const turns = 1 + Math.floor(rnd() * 3);
      for (let t = 0; t < turns; t++) grid[rr][cc] = rotTile(grid[rr][cc]);
    }
    st.grid = { N, tiles: grid, r0, r1, solution: path };
    scene.grid = st.grid;
    scene.setMode('shrine');
    renderBar();
  }
  const rotTile = (m) => ((m << 1) | (m >> 3)) & 15;
  /** Cells the current reaches, with their step distance from the door (for the travelling surge). */
  function flowCells() {
    const { N, tiles, r0 } = st.grid;
    const wet = new Map();
    if (!(tiles[r0][0] & 8)) return wet;
    const q = [[0, r0]];
    wet.set(`0,${r0}`, 0);
    while (q.length) {
      const [c, r] = q.shift();
      const m = tiles[r][c];
      const d = wet.get(`${c},${r}`);
      for (const [bit, dc, dr, back] of [[1, 0, -1, 4], [2, 1, 0, 8], [4, 0, 1, 1], [8, -1, 0, 2]]) {
        if (!(m & bit)) continue;
        const cc = c + dc, rr = r + dr;
        if (cc < 0 || rr < 0 || cc >= N || rr >= N) continue;
        if (!(tiles[rr][cc] & back) || wet.has(`${cc},${rr}`)) continue;
        wet.set(`${cc},${rr}`, d + 1); q.push([cc, rr]);
      }
    }
    return wet;
  }
  const shrineSolved = (wet = flowCells()) => wet.has(`${st.grid.N - 1},${st.grid.r1}`) && !!(st.grid.tiles[st.grid.r1][st.grid.N - 1] & 2);

  // ───────── finishing ─────────
  function finish(ok, why) {
    if (st.done) return;
    st.done = true;
    msg(why || (ok ? 'Done!' : 'Failed.'), ok ? 'is-good' : 'is-bad');
    if (ok) sfx.coins();
    ref('scope').hidden = true;
    ref('bar').innerHTML = `<button class="btn-brass btn-brass--go" data-act="close">${ok ? 'Haul it aboard' : 'Row back to the ship'}</button>`;
    st.result = ok;
    // keep the scene alive a few seconds (bones tumbling, reliquary opening), then stop drawing
    setTimeout(() => { cancelAnimationFrame(raf); raf = 0; }, 4000);
  }
  function close() {
    if (st.closed) return;
    st.closed = true;
    cancelAnimationFrame(raf);
    window.removeEventListener('resize', resize);
    try { scene?.dispose(); } catch { /* context already gone */ }
    el.remove();
    if (!document.querySelector('.shore')) document.body.classList.remove('shore-open');
    onDone(!!st.result);
  }

  // ───────── input ─────────
  cv.addEventListener('pointerdown', (e) => {
    sfx.audio();
    if (st.done || !scene) return;
    const r = cv.getBoundingClientRect();
    const px = e.clientX - r.left, py = e.clientY - r.top;
    if (st.wash && scene.pickWashup(px, py)) {
      const res = collectWashup(st.wash);
      msg(res.ok ? res.message : res.reason, res.ok ? 'is-good' : 'is-bad');
      if (res.ok) { sfx.chime(); scene.hideWashup(); st.wash = null; ref('glint').hidden = true; }
      return;
    }
    if (st.phase === 'find' || st.phase === 'riddle2' || st.phase === 'digging') return tapDig(px, py);
    if (st.phase === 'riddle1') {
      const l = toLocal(px, py);
      if (!l) return;
      const near = st.marks.map((m) => ({ m, d: Math.hypot(m.x - l.x, m.z - l.z) })).sort((a, b) => a.d - b.d)[0];
      if (near && near.d < R * 0.16) {
        if (near.m === st.riddle.a) { st.phase = 'riddle2'; sfx.chime(); scene.markFound(near.m); msg(`Found ${near.m.name}! Verse II: ${st.riddle.v2}`, 'is-good'); renderBar(); }
        else { msg(`That's ${near.m.name}. Verse I: ${st.riddle.v1}`); st.penalty = (st.penalty || 0) + 3; }
      }
      return;
    }
    if (st.phase === 'fight') return tapFoe(px, py);
    if (st.phase === 'shrine') {
      const t = scene.pickTile(px, py);
      if (!t) return;
      const [c, rr] = t;
      st.grid.tiles[rr][c] = rotTile(st.grid.tiles[rr][c]);
      sfx.bubble();
      if (shrineSolved()) { st.phase = 'shrine_done'; finish(true, 'The current rushes through! The reliquary drifts out into your arms.'); }
    }
  });
  function tapDig(px, py) {
    const l = toLocal(px, py);
    if (!l) return;
    const d = Math.hypot(l.x - st.target.x, l.z - st.target.z) / R;
    if (st.phase !== 'digging') {
      if (d > K.radius * 2) { sfx.dig(); scene.hole(l.x, l.z); msg('Nothing but sand and crabs. Check the sketch again.'); st.penalty = (st.penalty || 0) + 2; return; }
      st.phase = 'digging';
      st.digAt = { x: l.x, z: l.z };
      scene.startDigAt(l.x, l.z);
      ref('sketch').hidden = true;
      msg(`The sand gives! Keep digging (${K.dig_taps} strokes).`, 'is-good');
      renderBar();
    }
    if (Math.hypot(l.x - st.digAt.x, l.z - st.digAt.z) / R > K.radius * 2.5) return;
    st.digs += 1;
    sfx.dig();
    scene.dig(st.digs, K.dig_taps);
    navigator.vibrate?.(15);
    if (st.digs >= K.dig_taps) {
      msg('CLUNK! A brass-bound chest... and the sand around it starts to rattle.', 'is-bad');
      scene.unearth();
      setTimeout(() => !st.done && startFight([K.ambush]), 1500);
      st.phase = 'unearthed';
    }
  }
  const phased = (f, t) => f.phase_every_s && ((t / 1000 + f.phaseT) % f.phase_every_s) < 1.1;
  function tapFoe(px, py) {
    if (st.block) return;
    const now = performance.now();
    const w = SH.weapons[st.weapon];
    if ((st.reload[st.weapon] || 0) > now) return msg(`${w.name} reloading…`);
    const target = scene.pickFoe(px, py, st.foes);
    if (!target) return;
    st.reload[st.weapon] = now + w.reload_s * 1000;
    if (st.weapon === 'cutlass') sfx.clang(); else sfx.gunshot(st.weapon === 'flintlock' ? 0.7 : st.weapon === 'longsight' ? 1.4 : 1.8);
    let d = target.dist;
    // Cutlass lunge: dash a little further than you could reach standing still.
    if (st.weapon === 'cutlass' && d > w.range[1] && d < w.range[1] + 0.12) d = w.range[1];
    if (d < w.range[0] || d > w.range[1]) { scene.fire(st.weapon, null); return msg(d < w.range[0] ? `Too close for the ${w.name}!` : `Out of ${w.name} range.`); }
    if (phased(target, now)) { scene.fire(st.weapon, null); return msg(`${target.name} flickers: your strike passes through!`); }
    target.hp -= w.damage;
    target.flash = 0.2;
    scene.fire(st.weapon, target);
    if (w.knockback) target.dist = Math.min(1, target.dist + w.knockback);
    if (st.weapon === 'cutlass') target.dist = Math.min(1, target.dist + 0.04);
    if (target.hp <= 0) { sfx.rattle(); msg(`${target.name} falls to pieces!`, 'is-good'); }
  }

  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.weapon) { st.weapon = b.dataset.weapon; scene?.setWeapon(st.weapon); renderBar(); return; }
    if (b.dataset.act === 'quit') { if (!st.done) finish(false, 'You row back to the ship empty-handed.'); close(); }
    if (b.dataset.act === 'close') close();
  });
  el.addEventListener('pointerdown', (e) => { if (e.target.closest('[data-act="block"]')) { st.block = true; e.target.closest('button').classList.add('is-on'); } });
  const unblock = () => { st.block = false; el.querySelector('[data-act="block"]')?.classList.remove('is-on'); };
  el.addEventListener('pointerup', unblock);
  el.addEventListener('pointercancel', unblock);

  function renderBar() {
    const bar = ref('bar');
    if (st.done) return;
    if (st.phase === 'fight') {
      bar.innerHTML = `<div class="shore__hp"><i style="width:${st.hp}%"></i><span>Health</span></div>
        <div class="shore__weapons">${Object.entries(SH.weapons).map(([id, w]) => `<button data-weapon="${id}" class="${st.weapon === id ? 'is-on' : ''}" title="${esc(w.blurb)}"><span>${icon(w.icon)}</span>${esc(w.name)}</button>`).join('')}
        <button data-act="block" class="shore__block"><span>${icon('block')}</span>Block</button></div>`;
    } else if (st.phase === 'shrine') {
      bar.innerHTML = `<div class="shore__hp shore__hp--breath"><i style="width:${Math.round(st.breath * 100)}%"></i><span>Breath</span></div><p class="shore__hint">Tap a totem to turn its coral channels. Carry the current from the shrine door (left) to the sealed reliquary (right).</p>`;
    } else if (st.phase === 'digging') bar.innerHTML = '<p class="shore__hint">Tap the mound to dig!</p>';
    else if (st.phase === 'riddle1') bar.innerHTML = '<p class="shore__hint">Tap the landmark the first verse names.</p>';
    else if (st.phase === 'riddle2') bar.innerHTML = '<p class="shore__hint">Tap where you would dig.</p>';
    else bar.innerHTML = st.phase === 'find' ? '<p class="shore__hint">Turn the sketch in your head: the island below is NOT north-up.</p>' : '';
  }

  // ───────── loop ─────────
  let raf = 0, last = performance.now();
  const t0 = performance.now();
  function frame() {
    raf = requestAnimationFrame(frame);
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!st.done) {
      const left = st.duration - (now - st.started) / 1000 - (st.penalty || 0);
      ref('time').style.width = `${clamp(left / st.duration, 0, 1) * 100}%`;
      ref('time-txt').textContent = `${Math.max(0, Math.ceil(left))}s`;
      if (left <= 0) finish(false, st.phase === 'shrine' ? 'Your lungs burn: you kick for the surface empty-handed.' : 'Time is up: the tide (and the dead) drive you back to the boats.');
    }
    if (st.phase === 'fight' && !st.done) stepFight(now, dt);
    if (st.phase === 'shrine') {
      st.breath = Math.max(0, 1 - (now - st.started) / 1000 / st.duration);
      const bi = el.querySelector('.shore__hp--breath i'); if (bi) bi.style.width = `${Math.round(st.breath * 100)}%`;
    }
    for (const f of st.foes) if (f.flash > 0) f.flash = Math.max(0, f.flash - dt);
    ref('scope').hidden = !(st.phase === 'fight' && !st.done && scene.scoped);
    const wet = st.grid ? flowCells() : null;
    scene.render((now - t0) / 1000, dt, { st, phased, wet, solved: st.phase === 'shrine_done' });
  }
  function stepFight(now, dt) {
    let alive = 0;
    for (const f of st.foes) {
      if (f.hp <= 0) continue;
      alive++;
      f.dist = Math.max(0.04, f.dist - f.speed * dt);
      if (f.dist <= 0.06) {
        f.atk -= dt;
        if (f.atk <= 0) {
          f.atk = f.attack_s;
          const dmg = st.block ? Math.round(f.damage * 0.15) : f.damage;
          st.hp = Math.max(0, st.hp - dmg);
          scene.playerHit(st.block);
          if (st.block) sfx.clang(); else { sfx.thunk(); navigator.vibrate?.(40); const h = ref('hurt'); h.classList.remove('is-on'); void h.offsetWidth; h.classList.add('is-on'); }
          renderBar();
          if (st.hp <= 0) return finish(false, `${f.name} cuts you down. You wake up back aboard, empty-handed.`);
        }
      }
    }
    if (!alive) {
      st.wave += 1;
      if (st.wave >= st.waves.length) {
        const boss = st.waves.flat().map((id) => SH.foes[id]).find((f) => f.boss);
        return finish(true, boss ? `${boss.name} falls! The spoils are yours.` : 'The bones lie still. The chest is yours!');
      }
      msg(`Wave ${st.wave + 1}!`, 'is-bad');
      spawnWave();
    }
  }

  window.addEventListener('resize', resize);
  requestAnimationFrame(() => {
    resize();
    import('../views/shoreScene.js').then(({ createShoreScene }) => {
      if (st.closed) return;
      scene = createShoreScene({ canvas: cv, loc, kind, marks: st.marks, ship: playerShip(), seed: seedN, washup: st.wash });
      scene.onRattle = () => sfx.rattle();
      scene.rot = st.rot;
      if (import.meta.env.DEV) el.__scene = scene;
      resize();
      ref('loading').hidden = true;
      st.started = performance.now();
      if (kind === 'dig') startDig();
      else if (kind === 'riddle') startRiddle();
      else if (kind === 'shrine_dive') startShrine();
      else startFight(K.waves);
      renderBar();
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }).catch((err) => {
      console.warn('[landfall] 3D scene unavailable', err);
      ref('loading').hidden = true;
      finish(false, 'The shore is lost in fog (3D graphics unavailable on this device).');
    });
  });
  return { el, state: st, close };
}
