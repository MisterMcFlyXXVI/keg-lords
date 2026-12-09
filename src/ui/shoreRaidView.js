// "Make Landfall": 45–60 second shore mini-games at a contract's target island, fort, sea fort or
// sunken shrine. Canvas + DOM overlay, touch-first.
//   • dig          — match a torn north-up map sketch to the (rotated) shore, tap where the X lies, dig,
//                    then beat the skeletons that burst out of the sand
//   • riddle       — two verses name two landmarks: find the first, then dig halfway to the second
//   • bounty /     — four-weapon lane fight: Cutlass lunge + Block, Flintlock, Longsight Rifle snipe,
//     phantom_raid   Blunderbuss knockback; waves end in a Skeleton Captain or the Lantern Warden
//   • shrine_dive  — rotate coral channels to link the shrine door to the reliquary before your
//                    breath runs out
// Every name (foes, weapons, landmarks, verses) comes from encounters.json; the island geometry
// comes from the same worldMap blueprint as the Sea Chart and the 3D islands.

import enc from '../data/encounters.json';
import { pointInPolygon } from '../core/islandShape.js';
import { mulberry32, hashString, clamp } from '../core/mathUtil.js';
import * as sfx from '../engine/sfx.js';

const SH = enc.shore;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
// Map glyphs (pictograms, not names).
const GLYPH = { peak: '▲', palm: '🌴', boulder: '🪨', wreck_mast: '⚓', palm_grove: '🌴', dock: '⚓', harbor: '⚓', cave: '🕳', smuggler_cave: '🕳', skull_rock: '💀', giant_skull: '💀', waterfall: '💧', geyser: '💨', lagoon: '🌊', tidepool: '🌊', ruins: '🏛', lookout: '🗼', lantern_tower: '🗼', lantern_post: '🏮', shipwreck_debris: '⛵', beached_galleon: '⛵', mer_statue: '🗿', memorial_statue: '🗿', caldera: '🌋', lava_flow: '🌋', ash_field: '🌋', sea_arch: '⛩', stone_arch: '⛩', tavern: '🍺', merchant_stall: '⚖' };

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
  return out.map((o) => ({ ...o, name: SH.landmarks[o.type], glyph: GLYPH[o.type] || '◆' }));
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

/**
 * Open a landfall mini-game.
 * @param {{kind:string, loc:object, seed?:string|number, onDone:(ok:boolean)=>void}} o
 */
export function openLandfall({ kind, loc, seed = Date.now(), onDone = () => {} }) {
  const K = SH.kinds[kind];
  if (!K) { onDone(false); return null; }
  const rnd = mulberry32(typeof seed === 'number' ? seed : hashString(String(seed)));
  const el = document.createElement('div');
  el.className = 'shore';
  el.innerHTML = `
    <div class="shore__head">
      <div><b>${esc(K.name)}</b><span>${esc(loc.name)} · ${esc(loc.grid)}</span></div>
      <div class="shore__timer"><i data-ref="time"></i><span data-ref="time-txt"></span></div>
      <button class="shore__x" data-act="quit" aria-label="Give up">✕</button>
    </div>
    <p class="shore__msg" data-ref="msg">${esc(K.intro)}</p>
    <div class="shore__stage"><canvas></canvas><div class="shore__sketch" data-ref="sketch" hidden><canvas></canvas><span>Torn map</span></div></div>
    <div class="shore__bar" data-ref="bar"></div>`;
  document.body.appendChild(el);
  const ref = (n) => el.querySelector(`[data-ref="${n}"]`);
  const [cv, sketchCv] = el.querySelectorAll('canvas');
  const g = cv.getContext('2d');
  const sg = sketchCv.getContext('2d');
  const msg = (t, cls = '') => { const m = ref('msg'); m.textContent = t; m.className = `shore__msg ${cls}`; };

  const st = {
    kind, phase: 'start', started: performance.now(), duration: K.duration_s, done: false,
    rot: Math.floor(rnd() * 4) * (Math.PI / 2) + (rnd() - 0.5) * 0.5, marks: landmarksFor(loc, rnd),
    target: null, stage: 1, digs: 0, foes: [], wave: 0, waves: null, hp: 100, weapon: 'cutlass', reload: {}, block: false,
    grid: null, breath: 1, W: 0, H: 0,
  };
  if (import.meta.env.DEV) el.__state = st; // dev-only handle for the e2e test

  // ───────── geometry: island local (x,z) → screen ─────────
  const R = loc.blueprint.radius;
  const PAD = 0.8;
  function toScreen(x, z, rot = st.rot, W = st.W, H = st.H, pad = PAD) {
    const s = (Math.min(W, H) / 2 / R) * pad;
    const c = Math.cos(rot), sn = Math.sin(rot);
    return { x: W / 2 + (x * c - z * sn) * s, y: H / 2 + (x * sn + z * c) * s, s };
  }
  function toLocal(px, py) {
    const s = (Math.min(st.W, st.H) / 2 / R) * PAD;
    const dx = (px - st.W / 2) / s, dy = (py - st.H / 2) / s;
    const c = Math.cos(-st.rot), sn = Math.sin(-st.rot);
    return { x: dx * c - dy * sn, z: dx * sn + dy * c };
  }
  st.toScreen = (x, z) => toScreen(x, z);
  st.foeScreen = (f) => foeScreen(f);

  function resize() {
    const r = cv.parentElement.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = r.width * dpr; cv.height = r.height * dpr;
    cv.style.width = `${r.width}px`; cv.style.height = `${r.height}px`;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    st.W = r.width; st.H = r.height;
    sketchCv.width = 220; sketchCv.height = 220;
  }

  function drawIsland(ctx, W, H, rot, { parchment = false, showMarks = true } = {}) {
    ctx.save();
    ctx.fillStyle = parchment ? '#e8d6a8' : '#1d6f87';
    ctx.fillRect(0, 0, W, H);
    if (!parchment) {
      ctx.strokeStyle = 'rgba(255,255,255,.12)';
      for (let i = 0; i < 9; i++) { ctx.beginPath(); ctx.arc(W / 2, H / 2, (Math.min(W, H) / 2) * (0.92 + i * 0.07), 0, 7); ctx.stroke(); }
    }
    const poly = loc.blueprint.coastline.map(([x, z]) => toScreen(x, z, rot, W, H));
    ctx.beginPath(); poly.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath();
    ctx.fillStyle = parchment ? '#d8c08a' : '#e8d49a'; ctx.fill();
    ctx.lineWidth = parchment ? 2 : 3; ctx.strokeStyle = parchment ? '#6a4a2a' : '#f6ecc8'; ctx.stroke();
    if (!parchment) {
      // grassy interior
      ctx.save(); ctx.clip();
      const inner = loc.blueprint.coastline.map(([x, z]) => toScreen(x * 0.8, z * 0.8, rot, W, H));
      ctx.beginPath(); inner.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath();
      ctx.fillStyle = '#5f9a4a'; ctx.fill(); ctx.restore();
    }
    if (showMarks) for (const m of st.marks) {
      const p = toScreen(m.x, m.z, rot, W, H);
      ctx.font = `${parchment ? 16 : 24}px serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      if (parchment) { ctx.fillStyle = '#4a2a10'; ctx.globalAlpha = 0.85; }
      ctx.fillText(m.glyph, p.x, p.y);
      ctx.globalAlpha = 1;
    }
    if (parchment) {
      // compass: the sketch is north-up
      ctx.fillStyle = '#6a2a10'; ctx.font = 'bold 14px Georgia'; ctx.fillText('N', W - 16, 18);
      ctx.beginPath(); ctx.moveTo(W - 16, 26); ctx.lineTo(W - 20, 40); ctx.lineTo(W - 12, 40); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  // ───────── phases ─────────
  function startDig() {
    st.phase = 'find';
    st.target = randomInside(loc, rnd, st.marks);
    ref('sketch').hidden = false;
    drawIsland(sg, 220, 220, 0, { parchment: true });
    ref('sketch').onclick = () => ref('sketch').classList.toggle('is-big');
    // the X and a torn edge on the sketch
    const p = toScreen(st.target.x, st.target.z, 0, 220, 220);
    sg.strokeStyle = '#a01010'; sg.lineWidth = 4;
    sg.beginPath(); sg.moveTo(p.x - 8, p.y - 8); sg.lineTo(p.x + 8, p.y + 8); sg.moveTo(p.x + 8, p.y - 8); sg.lineTo(p.x - 8, p.y + 8); sg.stroke();
    sg.fillStyle = '#123a48';
    sg.beginPath(); sg.moveTo(0, 220); for (let x = 0; x <= 220; x += 11) sg.lineTo(x, 206 + Math.sin(x * 1.3) * 6); sg.lineTo(220, 220); sg.fill();
  }
  function startRiddle() {
    st.phase = 'riddle1';
    const pool = [...st.marks];
    const a = pool.splice(Math.floor(rnd() * pool.length), 1)[0];
    const b = pool.length ? pool[Math.floor(rnd() * pool.length)] : { x: 0, z: 0, name: SH.landmarks.peak };
    st.riddle = { a, b, v1: SH.riddles.stage1[Math.floor(rnd() * SH.riddles.stage1.length)].replace('{a}', a.name), v2: SH.riddles.stage2[Math.floor(rnd() * SH.riddles.stage2.length)].replace('{b}', b.name) };
    st.target = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
    msg(`Verse I: ${st.riddle.v1}`);
    renderBar();
  }
  function startFight(waves) {
    st.phase = 'fight';
    st.waves = waves.map((w) => [...w]);
    st.wave = 0;
    ref('sketch').hidden = true;
    spawnWave();
    renderBar();
  }
  function spawnWave() {
    const list = st.waves[st.wave] || [];
    st.foes = list.map((id, i) => {
      const f = SH.foes[id];
      return { id: `${id}${i}`, type: id, ...f, hp: f.hp, max: f.hp, dist: 1 + i * 0.12, lane: list.length === 1 ? 1 : i % 3, atk: f.attack_s, phaseT: rnd() * 3, flash: 0 };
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
    renderBar();
  }
  const rotTile = (m) => ((m << 1) | (m >> 3)) & 15;
  function flowCells() {
    const { N, tiles, r0 } = st.grid;
    const wet = new Set();
    if (!(tiles[r0][0] & 8)) return wet;
    const q = [[0, r0]];
    wet.add(`0,${r0}`);
    while (q.length) {
      const [c, r] = q.shift();
      const m = tiles[r][c];
      for (const [bit, dc, dr, back] of [[1, 0, -1, 4], [2, 1, 0, 8], [4, 0, 1, 1], [8, -1, 0, 2]]) {
        if (!(m & bit)) continue;
        const cc = c + dc, rr = r + dr;
        if (cc < 0 || rr < 0 || cc >= N || rr >= N) continue;
        if (!(tiles[rr][cc] & back) || wet.has(`${cc},${rr}`)) continue;
        wet.add(`${cc},${rr}`); q.push([cc, rr]);
      }
    }
    return wet;
  }
  const shrineSolved = (wet = flowCells()) => wet.has(`${st.grid.N - 1},${st.grid.r1}`) && (st.grid.tiles[st.grid.r1][st.grid.N - 1] & 2);
  function shrineGeom() {
    const N = st.grid.N;
    const size = Math.min(st.W - 60, st.H - 40) / N;
    return { N, size, ox: (st.W - size * N) / 2, oy: (st.H - size * N) / 2 };
  }

  // ───────── finishing ─────────
  function finish(ok, why) {
    if (st.done) return;
    st.done = true;
    cancelAnimationFrame(raf);
    msg(why || (ok ? 'Done!' : 'Failed.'), ok ? 'is-good' : 'is-bad');
    if (ok) sfx.coins();
    ref('bar').innerHTML = `<button class="btn-brass btn-brass--go" data-act="close">${ok ? 'Haul it aboard' : 'Row back to the ship'}</button>`;
    st.result = ok;
  }
  function close() {
    window.removeEventListener('resize', resize);
    el.remove();
    onDone(!!st.result);
  }

  // ───────── input ─────────
  cv.addEventListener('pointerdown', (e) => {
    sfx.audio();
    if (st.done) return;
    const r = cv.getBoundingClientRect();
    const px = e.clientX - r.left, py = e.clientY - r.top;
    if (st.phase === 'find' || st.phase === 'riddle2' || st.phase === 'digging') return tapDig(px, py);
    if (st.phase === 'riddle1') {
      const l = toLocal(px, py);
      const near = st.marks.map((m) => ({ m, d: Math.hypot(m.x - l.x, m.z - l.z) })).sort((a, b) => a.d - b.d)[0];
      if (near && near.d < R * 0.16) {
        if (near.m === st.riddle.a) { st.phase = 'riddle2'; sfx.chime(); msg(`Found ${near.m.name}! Verse II: ${st.riddle.v2}`, 'is-good'); }
        else { msg(`That's ${near.m.name}. Verse I: ${st.riddle.v1}`); st.penalty = (st.penalty || 0) + 3; }
      }
      return;
    }
    if (st.phase === 'fight') return tapFoe(px, py);
    if (st.phase === 'shrine') {
      const { N, size, ox, oy } = shrineGeom();
      const c = Math.floor((px - ox) / size), rr = Math.floor((py - oy) / size);
      if (c < 0 || rr < 0 || c >= N || rr >= N) return;
      st.grid.tiles[rr][c] = rotTile(st.grid.tiles[rr][c]);
      sfx.bubble();
      if (shrineSolved()) { st.phase = 'shrine_done'; finish(true, 'The current rushes through! The reliquary drifts out into your arms.'); }
    }
  });
  function tapDig(px, py) {
    const l = toLocal(px, py);
    const d = Math.hypot(l.x - st.target.x, l.z - st.target.z) / R;
    if (st.phase !== 'digging') {
      if (d > K.radius * 2) { sfx.dig(); st.holes = [...(st.holes || []), { x: l.x, z: l.z }]; msg('Nothing but sand and crabs. Check the sketch again.'); st.penalty = (st.penalty || 0) + 2; return; }
      st.phase = 'digging';
      st.digAt = { x: l.x, z: l.z };
      msg(`The sand gives! Keep digging (${K.dig_taps} strokes).`, 'is-good');
    }
    if (Math.hypot(l.x - st.digAt.x, l.z - st.digAt.z) / R > K.radius * 2.5) return;
    st.digs += 1;
    sfx.dig();
    navigator.vibrate?.(15);
    if (st.digs >= K.dig_taps) {
      msg('CLUNK — a chest! And the sand around it starts to rattle...', 'is-bad');
      setTimeout(() => !st.done && startFight([K.ambush]), 700);
      st.phase = 'unearthed';
    }
  }
  function foeScreen(f) {
    const y = st.H * 0.28 + (1 - clamp(f.dist, 0, 1)) * st.H * 0.55;
    const s = 0.45 + (1 - clamp(f.dist, 0, 1)) * 0.9;
    const laneX = st.W / 2 + (f.lane - 1) * st.W * 0.28 * (0.6 + (1 - f.dist) * 0.5);
    return { x: laneX, y, s };
  }
  const phased = (f, t) => f.phase_every_s && ((t / 1000 + f.phaseT) % f.phase_every_s) < 1.1;
  function tapFoe(px, py) {
    if (st.block) return;
    const now = performance.now();
    const w = SH.weapons[st.weapon];
    if ((st.reload[st.weapon] || 0) > now) return msg(`${w.name} reloading…`);
    const target = st.foes.filter((f) => f.hp > 0).map((f) => ({ f, p: foeScreen(f) }))
      .filter(({ p }) => Math.abs(px - p.x) < 40 * p.s + 14 && py > p.y - 110 * p.s && py < p.y + 14)
      .sort((a, b) => a.f.dist - b.f.dist)[0]?.f;
    if (!target) return;
    st.reload[st.weapon] = now + w.reload_s * 1000;
    if (st.weapon === 'cutlass') sfx.clang(); else sfx.gunshot(st.weapon === 'flintlock' ? 0.7 : st.weapon === 'longsight' ? 1.4 : 1.8);
    let d = target.dist;
    // Cutlass lunge: dash a little further than you could reach standing still.
    if (st.weapon === 'cutlass' && d > w.range[1] && d < w.range[1] + 0.12) d = w.range[1];
    if (d < w.range[0] || d > w.range[1]) return msg(d < w.range[0] ? `Too close for the ${w.name}!` : `Out of ${w.name} range.`);
    if (phased(target, now)) return msg(`${target.name} flickers: your strike passes through!`);
    target.hp -= w.damage;
    target.flash = 0.2;
    if (w.knockback) target.dist = Math.min(1, target.dist + w.knockback);
    if (st.weapon === 'cutlass') target.dist = Math.min(1, target.dist + 0.04);
    if (target.hp <= 0) { sfx.rattle(); msg(`${target.name} falls to pieces!`, 'is-good'); }
  }

  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.weapon) { st.weapon = b.dataset.weapon; renderBar(); return; }
    if (b.dataset.act === 'quit') { if (!st.done) finish(false, 'You row back to the ship empty-handed.'); close(); }
    if (b.dataset.act === 'close') close();
  });
  el.addEventListener('pointerdown', (e) => { if (e.target.closest('[data-act="block"]')) { st.block = true; e.target.closest('button').classList.add('is-on'); } });
  const unblock = () => { st.block = false; el.querySelector('[data-act="block"]')?.classList.remove('is-on'); };
  el.addEventListener('pointerup', unblock);
  el.addEventListener('pointercancel', unblock);

  function renderBar() {
    const bar = ref('bar');
    if (st.phase === 'fight') {
      bar.innerHTML = `<div class="shore__hp"><i style="width:${st.hp}%"></i><span>Health</span></div>
        <div class="shore__weapons">${Object.entries(SH.weapons).map(([id, w]) => `<button data-weapon="${id}" class="${st.weapon === id ? 'is-on' : ''}" title="${esc(w.blurb)}"><span>${w.icon}</span>${esc(w.name)}</button>`).join('')}
        <button data-act="block" class="shore__block">🛡 Block</button></div>`;
    } else if (st.phase === 'shrine') {
      bar.innerHTML = `<div class="shore__hp shore__hp--breath"><i style="width:${Math.round(st.breath * 100)}%"></i><span>Breath</span></div><p class="shore__hint">Tap coral to turn it. Link the shrine door ◀ to the reliquary ▶.</p>`;
    } else bar.innerHTML = st.phase === 'find' ? '<p class="shore__hint">Turn the sketch in your head: the island below is NOT north-up.</p>' : '';
  }

  // ───────── loop ─────────
  let raf = 0, last = performance.now();
  function frame() {
    raf = requestAnimationFrame(frame);
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const left = st.duration - (now - st.started) / 1000 - (st.penalty || 0);
    ref('time').style.width = `${clamp(left / st.duration, 0, 1) * 100}%`;
    ref('time-txt').textContent = `${Math.max(0, Math.ceil(left))}s`;
    if (left <= 0) {
      return finish(false, st.phase === 'shrine' ? 'Your lungs burn: you kick for the surface empty-handed.' : 'Time is up: the tide (and the dead) drive you back to the boats.');
    }
    const W = st.W, H = st.H;
    g.clearRect(0, 0, W, H);
    if (st.phase === 'fight') drawFight(now, dt);
    else if (st.phase === 'shrine' || st.phase === 'shrine_done') drawShrine(dt);
    else {
      drawIsland(g, W, H, st.rot);
      for (const h of st.holes || []) { const p = toScreen(h.x, h.z); g.fillStyle = 'rgba(90,60,30,.6)'; g.beginPath(); g.ellipse(p.x, p.y, 7, 4, 0, 0, 7); g.fill(); }
      if (st.digAt) {
        const p = toScreen(st.digAt.x, st.digAt.z);
        g.fillStyle = '#5a3a1a'; g.beginPath(); g.ellipse(p.x, p.y, 10 + st.digs * 4, 6 + st.digs * 2.5, 0, 0, 7); g.fill();
        if (st.phase === 'unearthed') { g.fillStyle = '#b7863f'; g.fillRect(p.x - 12, p.y - 10, 24, 14); g.fillStyle = '#c9a227'; g.fillRect(p.x - 12, p.y - 6, 24, 3); }
      }
      if (st.phase === 'riddle1' || st.phase === 'riddle2') {
        g.fillStyle = 'rgba(26,16,8,.55)'; g.fillRect(0, H - 26, W, 26);
        g.fillStyle = '#ffe2a0'; g.font = 'italic 13px Georgia'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(st.phase === 'riddle1' ? 'Tap the landmark the first verse names.' : 'Tap where you would dig.', W / 2, H - 13);
      }
    }
  }
  function drawFight(now, dt) {
    const W = st.W, H = st.H;
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, kind === 'phantom_raid' ? '#0e2a2a' : '#3a5a7a'); sky.addColorStop(0.3, kind === 'phantom_raid' ? '#1a3a34' : '#d8c08a'); sky.addColorStop(1, '#a88a5a');
    g.fillStyle = sky; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 3; i++) { g.strokeStyle = 'rgba(0,0,0,.08)'; g.beginPath(); g.moveTo(W / 2 + (i - 1) * 30, H * 0.28); g.lineTo(W / 2 + (i - 1) * W * 0.45, H); g.stroke(); }
    let alive = 0;
    const sorted = [...st.foes].sort((a, b) => b.dist - a.dist);
    for (const f of sorted) {
      if (f.hp <= 0) continue;
      alive++;
      f.dist = Math.max(0.04, f.dist - f.speed * dt);
      if (f.dist <= 0.06) {
        f.atk -= dt;
        if (f.atk <= 0) {
          f.atk = f.attack_s;
          const dmg = st.block ? Math.round(f.damage * 0.15) : f.damage;
          st.hp = Math.max(0, st.hp - dmg);
          if (st.block) sfx.clang(); else { sfx.thunk(); navigator.vibrate?.(40); }
          renderBar();
          if (st.hp <= 0) return finish(false, `${f.name} cuts you down. You wake up back aboard, empty-handed.`);
        }
      }
      const p = foeScreen(f);
      const ph = phased(f, now);
      g.globalAlpha = ph ? 0.25 : 1;
      if (f.flash > 0) { f.flash -= dt; g.globalAlpha = 0.5; }
      drawSkeleton(p.x, p.y, p.s * (f.boss ? 1.35 : 1), f.color, f.boss);
      g.globalAlpha = 1;
      g.fillStyle = '#1a0a04'; g.fillRect(p.x - 22 * p.s, p.y - 118 * p.s * (f.boss ? 1.35 : 1), 44 * p.s, 5);
      g.fillStyle = '#e04030'; g.fillRect(p.x - 22 * p.s, p.y - 118 * p.s * (f.boss ? 1.35 : 1), 44 * p.s * (f.hp / f.max), 5);
    }
    // range ruler for the current weapon
    const w = SH.weapons[st.weapon];
    const yA = st.H * 0.28 + (1 - w.range[1]) * st.H * 0.55, yB = st.H * 0.28 + (1 - w.range[0]) * st.H * 0.55;
    g.fillStyle = 'rgba(255,226,160,.12)'; g.fillRect(0, yA, 10, yB - yA);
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
  function drawSkeleton(x, y, s, color, boss) {
    g.save(); g.translate(x, y); g.scale(s, s);
    g.strokeStyle = color; g.fillStyle = color; g.lineWidth = 5; g.lineCap = 'round';
    g.beginPath(); g.moveTo(0, -30); g.lineTo(0, -70); g.stroke(); // spine
    g.beginPath(); g.moveTo(-14, 0); g.lineTo(0, -30); g.lineTo(14, 0); g.stroke(); // legs
    g.beginPath(); g.moveTo(-20, -50); g.lineTo(0, -62); g.lineTo(22, -44); g.stroke(); // arms
    for (let i = 0; i < 3; i++) { g.beginPath(); g.moveTo(-9, -62 + i * 8); g.lineTo(9, -62 + i * 8); g.lineWidth = 3; g.stroke(); }
    g.beginPath(); g.arc(0, -84, 12, 0, 7); g.fill();
    g.fillStyle = '#100808'; g.fillRect(-7, -88, 5, 5); g.fillRect(2, -88, 5, 5);
    g.strokeStyle = '#8a8a90'; g.lineWidth = 3; g.beginPath(); g.moveTo(22, -44); g.lineTo(34, -76); g.stroke(); // blade
    if (boss) { g.fillStyle = '#2a1a10'; g.fillRect(-16, -100, 32, 6); g.fillRect(-9, -112, 18, 12); }
    g.restore();
  }
  function drawShrine(dt) {
    const W = st.W, H = st.H;
    g.fillStyle = '#0a3a4a'; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 14; i++) { g.fillStyle = 'rgba(160,230,255,.15)'; g.beginPath(); g.arc((i * 97 + performance.now() / 30) % W, H - ((i * 53 + performance.now() / 12) % H), 3, 0, 7); g.fill(); }
    if (st.phase === 'shrine') {
      st.breath = Math.max(0, 1 - (performance.now() - st.started) / 1000 / st.duration);
      const bi = el.querySelector('.shore__hp--breath i'); if (bi) bi.style.width = `${Math.round(st.breath * 100)}%`;
    }
    const { N, size, ox, oy } = shrineGeom();
    const wet = flowCells();
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const x = ox + c * size, y = oy + r * size, m = st.grid.tiles[r][c];
      g.fillStyle = '#1f5a5a'; g.fillRect(x + 2, y + 2, size - 4, size - 4);
      g.strokeStyle = wet.has(`${c},${r}`) ? '#7dffd8' : '#e07a6a'; g.lineWidth = size * 0.22; g.lineCap = 'round';
      const cx = x + size / 2, cy = y + size / 2;
      for (const [bit, dx, dy] of [[1, 0, -1], [2, 1, 0], [4, 0, 1], [8, -1, 0]]) if (m & bit) { g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + (dx * size) / 2, cy + (dy * size) / 2); g.stroke(); }
    }
    g.fillStyle = '#c9a227'; g.font = `${size * 0.4}px serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('◀', ox - 18, oy + st.grid.r0 * size + size / 2);
    g.fillText('▶', ox + N * size + 18, oy + st.grid.r1 * size + size / 2);
  }

  window.addEventListener('resize', resize);
  requestAnimationFrame(() => {
    resize();
    if (kind === 'dig') startDig();
    else if (kind === 'riddle') startRiddle();
    else if (kind === 'shrine_dive') startShrine();
    else startFight(K.waves);
    renderBar();
    raf = requestAnimationFrame(frame);
  });
  return { el, state: st, close };
}
