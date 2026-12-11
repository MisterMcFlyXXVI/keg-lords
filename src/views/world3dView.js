// The "3D Deck" tab: a 1990s low-poly world that mirrors the deterministic voyage simulation.
//   • animated flat-shaded ocean (polar grid that follows the ship), region sky/fog/water palettes
//   • islands within 5,500 units, extruded 1:1 from the Sea Chart coastlines
//   • K-11 hideout wings driven by guild.hideout_upgrades
//   • horizon sky beacons for active world events (+ the Sky Lord's taunts)
//   • flotsam, wrecks and circling gulls
//   • the player's ship with all four cosmetic slots, pet, lanterns and physical deck cargo
//   • four camera stations (Helm / Cannons / Below Deck / Crow's Nest) with 0.4 s glides
//   • Phase 3: guildmates' customised ships sailing live within 6,000 units, boarding a
//     crewmate's ship (your stations then work on THEIR vessel as assists), floating wrecks
// All gameplay effects go through core modules; this file is presentation + input only.

import * as THREE from 'three';
import worldMap from '../data/worldMap.json';
import npcsData from '../data/npcs.json';
import { getCaptain, getGuild, getActiveVoyage } from '../core/state.js';
import { getWeatherSnapshot, getWorldEvents, relativeWindAngle, pointOfSail } from '../core/weather.js';
import { headingToCompass, SHIPS } from '../core/navigation.js';
import {
  currentPosition, getVoyageStatus, setPace, predictKegStrikes, findPet, petPerk, COMPANIES,
  steerVoyage, boardCrewmate, returnToMyShip, salvageWreck,
} from '../core/voyageEngine.js';
import * as crewSync from '../core/crewSync.js';
import {
  equippedLook, flameColor, AMMO, FOODS, breachCount, plankBreach, bailBucket,
  dropKegOverStern, fireCannon, flotsamNear, harpoonFlotsam, sendFlare, startCooking, eatFood, cookState, spendSupply, washupAt,
} from '../core/shipyard.js';
import { buildShip } from '../engine/shipMesh.js';
import { buildIslandAuto, isManifestLoaded } from '../engine/islandLoader.js';
import { tickLife } from '../engine/islandLife.js';
import { mat, glow, box, cyl, cone, ball, mesh, disposeTree } from '../engine/lowpoly.js';
import * as sfx from '../engine/sfx.js';
import { icon } from '../ui/icons.js';
import * as combat from '../engine/combatEngine.js';
import { createCombatLayer } from './combatLayer.js';
import { chopAt } from '../core/seaState.js';
import { dayState, hourLabel } from '../core/dayCycle.js';
import { createSkyCycle } from './skyCycle.js';
import { clamp, lerp, wrapAngle, dist, worldToGrid, CELL } from '../core/mathUtil.js';

const LOAD_RADIUS = 5500;
const UNLOAD_RADIUS = 6800;
const CREW_SIGHT = 6000;
const GLIDE = 0.4;
const STATIONS = [
  { id: 'helm', label: 'Helm' },
  { id: 'cannons', label: 'Cannons' },
  { id: 'bilge', label: 'Below Deck' },
  { id: 'crows_nest', label: "Crow's Nest" },
];
const HOLD_DARK = new THREE.Color('#120a05');
const SKY_LORD = npcsData.npcs.find((n) => n.sky_lord);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const dirVec = (h, pitch = 0) => new THREE.Vector3(Math.sin(h) * Math.cos(pitch), Math.sin(pitch), -Math.cos(h) * Math.cos(pitch));
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

function regionAt(x, z) {
  const col = Math.floor(x / CELL), row = Math.floor(z / CELL);
  for (const [id, r] of Object.entries(worldMap.regions)) {
    if (col >= r.bounds.col[0] && col <= r.bounds.col[1] && row >= r.bounds.row[0] && row <= r.bounds.row[1]) return { id, ...r };
  }
  return { id: Object.keys(worldMap.regions)[0], ...Object.values(worldMap.regions)[0] };
}

/** Sea surface height — shared by ocean mesh, ship bob, flotsam and projectiles. */
function waveY(x, z, t, rough = 0) {
  const c = chopAt(x, z, t, rough);              // 0 calm shallows .. 1 storm-tossed open ocean
  const a = (0.4 + c * 0.95) * (1 + rough * 1.1);
  const swell = 1.1 * Math.sin(x * 0.011 + t * 1.05) + 0.8 * Math.sin(z * 0.016 - t * 0.85) + 0.45 * Math.sin((x + z) * 0.031 + t * 1.6);
  const chop = 0.55 * Math.sin(x * 0.047 + z * 0.021 + t * 2.3) + 0.4 * Math.sin(z * 0.061 - x * 0.019 - t * 2.9) + 0.25 * Math.sin((x - z) * 0.093 + t * 3.7);
  return a * swell + c * c * 1.5 * chop;
}

// ───────────────────────────── Ocean (polar grid, dense near the ship) ─────────────────────────────

function buildOcean() {
  const SEG = 40, radii = [0];
  let r = 8;
  while (r < 9000) { radii.push(r); r = r * 1.24 + 6; }
  radii.push(9000);
  const pos = [];
  for (let i = 0; i < radii.length - 1; i++) for (let s = 0; s < SEG; s++) {
    const a0 = (s / SEG) * Math.PI * 2 + (i % 2) * (Math.PI / SEG), a1 = ((s + 1) / SEG) * Math.PI * 2 + (i % 2) * (Math.PI / SEG);
    const r0 = radii[i], r1 = radii[i + 1];
    const p = (rr, a) => [Math.cos(a) * rr, 0, Math.sin(a) * rr];
    if (i === 0) { pos.push(...p(0, 0), ...p(r1, a1), ...p(r1, a0)); continue; }
    pos.push(...p(r0, a0), ...p(r1, a1), ...p(r1, a0), ...p(r0, a0), ...p(r0, a1), ...p(r1, a1));
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  // no depth write: reef aprons and sandbar flats (renderOrder 2) are tinted over the water from below
  const m = new THREE.MeshLambertMaterial({ color: '#13708a', flatShading: true, transparent: true, opacity: 0.84, depthWrite: false });
  // Light on the water: sun glitter, a fresnel sheen that mirrors the sky at grazing angles, rippling
  // highlights, crest foam, and translucence that clears when you look straight down. All in the fragment
  // shader (the wave geometry stays on the CPU), so it is a handful of ALU ops per pixel on phones.
  const wu = {
    uTime: { value: 0 }, uSunView: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color('#fff3d0') },
    uSky: { value: new THREE.Color('#b4e1e6') }, uFoam: { value: 0.25 },
  };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, wu);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aChop;\nvarying vec3 vWPos;\nvarying float vH;\nvarying float vChop;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvH = transformed.y;\nvChop = aChop;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWPos;
varying float vH;
varying float vChop;
uniform float uTime, uFoam;
uniform vec3 uSunView, uSunCol, uSky;
float wHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float wNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(wHash(i), wHash(i + vec2(1.0, 0.0)), f.x), mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), f.x), f.y);
}`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
{
  vec2 w = vWPos.xz;
  vec3 V = normalize(vViewPosition);
  float ndv = clamp(dot(normal, V), 0.0, 1.0);
  float fres = pow(1.0 - ndv, 3.0);
  float rip = sin(w.x * 0.09 + uTime * 1.7) + sin(w.y * 0.11 - uTime * 1.3) + sin((w.x + w.y) * 0.17 + uTime * 2.3);
  vec3 Np = normalize(normal + vec3(rip * 0.05, rip * 0.02, rip * 0.04));
  vec3 H = normalize(uSunView + V);
  float spec = pow(max(dot(Np, H), 0.0), 60.0);
  float tw = wHash(floor(w * 0.45) + floor(uTime * 2.5));
  spec *= 0.55 + 0.9 * step(0.82, tw);
  vec3 col = gl_FragColor.rgb;
  col *= 1.0 + rip * 0.035;
  col = mix(col, uSky, fres * 0.38);
  col += uSunCol * (spec * 1.1 + pow(max(dot(Np, H), 0.0), 14.0) * 0.12);
  // white water: breaking crests, streaky spindrift advected along the wind, and a scatter of foam flecks.
  // All of it scales with local chop (calm in the shallows, heavy in the deep and in storms).
  float ch = clamp(vChop, 0.0, 1.0);
  float crest = smoothstep(1.2 + (1.0 - ch) * 3.2, 2.6 + (1.0 - ch) * 3.6, vH);
  float brk = wNoise(vec2(w.x * 0.22, w.y * 0.45) + vec2(uTime * 0.35, -uTime * 0.2)) * 0.55 + wNoise(w * 0.95 - vec2(uTime * 0.5, uTime * 0.3)) * 0.45;
  crest *= smoothstep(0.4, 0.78, brk);
  float streak = smoothstep(0.62, 0.9, wNoise(vec2(w.x * 0.05 + uTime * 0.12, w.y * 0.28 - uTime * 0.2)) * wNoise(w * 0.14 + uTime * 0.18) * 2.1);
  float fleck = smoothstep(0.7, 0.86, wNoise(w * 1.1 + vec2(uTime * 0.6, uTime * 0.4)) * 0.5 + wNoise(w * 2.7 - vec2(uTime * 0.5, 0.0)) * 0.5) * smoothstep(0.35, 0.9, ch);
  float foam = clamp(crest * (0.35 + ch * 0.75) + streak * ch * ch * 0.55 + fleck * 0.4, 0.0, 1.0) * clamp(uFoam * 2.4 + ch * 0.35, 0.0, 1.0);
  col = mix(col, vec3(0.94, 0.98, 1.0), foam * 0.88);
  col *= 1.0 - ch * 0.12 * (1.0 - foam);   // deeper, darker troughs when it is rough
  float a = mix(opacity * 0.8, min(1.0, opacity + 0.14), fres) + spec * 0.25 + foam * 0.3;
  gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
}`);
  };
  geo.setAttribute('aChop', new THREE.BufferAttribute(new Float32Array(pos.length / 3), 1));
  const ocean = new THREE.Mesh(geo, m);
  ocean.userData.water = wu;
  ocean.userData.base = Float32Array.from(pos);
  ocean.frustumCulled = false;
  ocean.renderOrder = 1;
  return ocean;
}

function buildSky() {
  const geo = new THREE.SphereGeometry(10000, 16, 10);
  geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 3), 3));
  const sky = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
  sky.renderOrder = -10;
  return sky;
}
function paintSky(sky, top, horizon) {
  const p = sky.geometry.attributes.position, c = sky.geometry.attributes.color, a = new THREE.Color(top), b = new THREE.Color(horizon), t = new THREE.Color();
  for (let i = 0; i < p.count; i++) { const k = clamp(p.getY(i) / 10000, 0, 1); t.copy(b).lerp(a, Math.pow(k, 0.6)); c.setXYZ(i, t.r, t.g, t.b); }
  c.needsUpdate = true;
}

// ───────────────────────────── Event sky beacons ─────────────────────────────

function buildBeacon(kind) {
  const g = new THREE.Group();
  const nf = (m) => { m.fog = false; return m; };
  const M = (c, o = 1) => nf(new THREE.MeshBasicMaterial({ color: c, transparent: o < 1, opacity: o }));
  const cloud = (col, n = 7, w = 160) => { for (let i = 0; i < n; i++) g.add(ball(70 + (i % 3) * 30, M(col, 0.92), (i - n / 2) * (w / n) * 1.6, 520 + Math.sin(i * 2) * 30, Math.cos(i) * 40, 0)); };
  switch (kind) {
    case 'skull_cloud': cloud('#2a3a32'); g.add(ball(110, M('#7dffd8', 0.9), 0, 560, -60, 0)); g.add(ball(26, M('#0a1a14'), -38, 580, -150), ball(26, M('#0a1a14'), 38, 580, -150)); break;
    case 'lantern_column': g.add(cyl(30, 60, 900, M('#ffcf7a', 0.55), 0, 450, 0, 6)); g.add(ball(80, M('#fff0b0', 0.9), 0, 900, 0)); break;
    case 'spectral_head': {
      g.add(ball(220, M('#3a1004', 0.85), 0, 620, 0, 1));
      g.add(ball(40, M('#fff0a0'), -80, 660, -190), ball(40, M('#fff0a0'), 80, 660, -190));
      for (let i = 0; i < 7; i++) g.add(cone(40, 220, M(i % 2 ? '#ff7a1a' : '#ffd060', 0.9), -150 + i * 50, 380, -120, 4).rotateX(Math.PI));
      for (let i = 0; i < 9; i++) g.add(cone(36, 180, M('#ff9a3a', 0.85), Math.cos(i) * 180, 840, Math.sin(i) * 60, 4));
      break;
    }
    case 'whirl_column': for (let i = 0; i < 10; i++) { const r = cyl(200 - i * 14, 210 - i * 14, 70, M(i % 2 ? '#2a8a9a' : '#9ae0e8', 0.5), 0, i * 80, 0, 7); r.userData.spin = 0.4 + i * 0.1; g.add(r); } break;
    case 'galleon_cloud': cloud('#e8e0c8'); g.add(box(300, 60, 80, M('#c9a227'), 0, 480, 0), box(10, 220, 10, M('#c9a227'), 0, 600, 0), box(200, 140, 6, M('#f4ead2', 0.9), 0, 620, 0)); break;
    case 'ashen_tornado': default: for (let i = 0; i < 12; i++) { const r = cyl(40 + i * 18, 30 + i * 18, 70, M(i % 3 ? '#3a2a26' : '#ff6a1a', 0.8), Math.sin(i) * 12, i * 70, 0, 6); r.userData.spin = 1.4 - i * 0.05; g.add(r); } break;
  }
  g.traverse((o) => { if (o.isMesh) o.renderOrder = -5; });
  return g;
}

// ───────────────────────────── Flotsam & gulls ─────────────────────────────

function flotsamMesh(f) {
  const g = new THREE.Group();
  const kind = f.entry.kind;
  if (f.wreck) {
    for (let i = 0; i < 5; i++) { const b = box(3, 1, 14 + i * 3, mat(i % 2 ? '#4a2e18' : '#7a5634'), (i - 2) * 5, 0.4, Math.sin(i) * 6); b.rotation.y = i * 0.7; g.add(b); }
    const m = cyl(0.8, 1, 24, mat('#3e2816'), 0, 9, 0, 5); m.rotation.z = 0.5; g.add(m);
    g.add(box(10, 7, 0.2, mat('#d8cfb0', { side: THREE.DoubleSide }), 4, 14, 0).rotateZ(0.5));
  }
  if (kind === 'ammo') g.add(box(4, 3, 4, mat('#5a4a2a'), 0, 1, 0), ball(1.2, mat('#2a2a2a'), 0, 3, 0));
  else if (kind === 'pantry') g.add(box(4.5, 2.4, 3, mat('#8a6a3a'), 0, 0.8, 0), box(2, 0.8, 1, mat('#d88a8a'), 0, 2.4, 0));
  else if (kind === 'loot') g.add(box(4, 2.6, 2.6, mat('#b7863f'), 0, 1, 0), box(4.1, 0.5, 2.7, mat('#c9a227'), 0, 2, 0));
  else g.add(cyl(1.6, 1.6, 3.6, mat('#7a5230'), 0, 1, 0, 7), cyl(1.65, 1.65, 0.4, mat('#2c2a28'), 0, 2.2, 0, 7));
  return g;
}
function gull() {
  const g = new THREE.Group();
  const w = new THREE.MeshLambertMaterial({ color: '#f4f4f0', flatShading: true, side: THREE.DoubleSide });
  g.add(box(0.8, 0.8, 3, w, 0, 0, 0));
  const tri = (s) => { const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.8, s * 5, 0.4, 0.6, 0, 0, 1.2], 3)); geo.computeVertexNormals(); return new THREE.Mesh(geo, w); };
  const l = tri(-1), r = tri(1); g.add(l, r);
  g.add(box(0.3, 0.3, 0.8, mat('#e0a020'), 0, 0, -1.8));
  g.userData.wings = [l, r];
  return g;
}

// ───────────────────────────── The view ─────────────────────────────

export function createWorld3D(container, { toast = () => {} } = {}) {
  container.innerHTML = `
    <canvas class="deck3d__canvas"></canvas>
    <div class="deck3d__hud">
      <div class="deck3d__top">
        <div class="deck3d__chip" data-ref="where"></div>
        <button class="deck3d__chip deck3d__btn deck3d__btn--home" data-act="disembark" hidden>${icon('ship')} My ship</button>
        <button class="deck3d__chip deck3d__btn" data-act="tod" data-ref="tod">Time</button>
        <button class="deck3d__chip deck3d__btn" data-act="retro" aria-pressed="false">Retro px</button>
        <button class="deck3d__chip deck3d__btn" data-act="mute">${sfx.isMuted() ? 'Sound off' : 'Sound on'}</button>
      </div>
      <div class="deck3d__taunt" data-ref="taunt" hidden></div>
      <div class="deck3d__panel" data-panel="helm">
        <div class="trim" data-ref="trim"><div class="trim__dial"><i class="trim__wind"></i><i class="trim__ship"></i></div><div class="trim__txt"></div></div>
        <div class="wheel" data-ref="wheel" aria-label="Ship's wheel: drag to steer"><svg viewBox="-60 -60 120 120"><circle r="44" fill="none" stroke="#c9a227" stroke-width="7"/><circle r="12" fill="#6b4423" stroke="#c9a227" stroke-width="3"/>${Array.from({ length: 8 }, (_, i) => `<g transform="rotate(${i * 45})"><rect x="-3" y="-58" width="6" height="46" rx="2" fill="#8a5a2b"/><circle cy="-56" r="5" fill="#6b4423"/></g>`).join('')}</svg></div>
        <div class="sail-trim" data-ref="sail-trim" aria-label="Sail trim">
          <span>Sails</span>
          <button data-sail="full_billow">Full</button><button data-sail="half_sail">Half</button><button data-sail="reefed">Reefed</button>
        </div>
        <div class="deck3d__row">
          <button class="btn-oak" data-act="set-course" hidden>Set course</button>
          <button class="btn-brass btn-brass--danger" data-act="keg-drop">Keg Drop ⤓</button>
        </div>
      </div>
      <div class="deck3d__panel" data-panel="cannons">
        <div class="deck3d__row"><div class="seg" data-ref="side"><button data-side="port" class="is-on">Port</button><button data-side="starboard">Starboard</button></div></div>
        <div class="ammo" data-ref="ammo"></div>
        <div class="crosshair"></div>
        <p class="deck3d__hint">Drag to aim</p>
        <button class="btn-round btn-fire" data-act="fire" aria-label="Fire">FIRE</button>
      </div>
      <div class="deck3d__panel" data-panel="bilge">
        <div class="bilge-meter"><i data-ref="bilge-fill"></i><span data-ref="bilge-txt"></span></div>
        <p class="deck3d__hint">Tap a breach to nail a plank · swipe up to bail</p>
        <div class="galley" data-ref="galley"></div>
      </div>
      <div class="deck3d__panel" data-panel="crows_nest">
        <div class="spyglass"><div class="spyglass__reticle"></div></div>
        <div class="spy-id" data-ref="spy-id"></div>
        <input type="range" class="spy-zoom" data-ref="zoom" min="1" max="8" step="0.1" value="1" aria-label="Spyglass zoom">
        <div class="deck3d__row deck3d__row--nest">
          <button class="btn-oak" data-act="harpoon" disabled>Harpoon</button>
          <button class="btn-brass" data-act="spot" hidden>Spot weak spots</button>
          <button class="btn-brass btn-brass--danger" data-act="snipe" hidden>Snipe keg</button>
          <button class="btn-brass btn-brass--go" data-act="board" hidden>Board</button>
          <button class="btn-brass btn-brass--danger" data-act="flare">Flare</button>
        </div>
      </div>
      <nav class="stations" data-ref="stations">${STATIONS.map((s) => `<button data-station="${s.id}">${s.label}</button>`).join('')}</nav>
    </div>`;
  const $ = (s) => container.querySelector(s);
  const canvas = $('.deck3d__canvas');
  const ref = (n) => container.querySelector(`[data-ref="${n}"]`);

  // renderer
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'low-power' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  let retro = localStorage.getItem('keglords.retro') === '1';
  const applyDpr = () => {
    renderer.setPixelRatio(retro ? 0.33 : Math.min(window.devicePixelRatio || 1, 2));
    canvas.classList.toggle('is-retro', retro);
    $('[data-act="retro"]').setAttribute('aria-pressed', String(retro));
    resize();
  };
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog('#b4e1e6', 500, LOAD_RADIUS);
  const camera = new THREE.PerspectiveCamera(62, 1, 0.3, 12000);
  const hemi = new THREE.HemisphereLight('#ffffff', '#204050', 1.3);
  const sun = new THREE.DirectionalLight('#fff3d0', 2.0); // the key light: the sun by day, the moon by night
  sun.position.set(-0.5, 1, 0.3);
  scene.add(hemi, sun, sun.target);
  const sky = buildSky();
  const skyCycle = createSkyCycle(sky);
  const ocean = buildOcean();
  scene.add(sky, ocean);

  // ── shadows: one moving shadow map that follows the ship (small on phones; drops out if the device struggles)
  const phone = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 700;
  const SH = { on: true, extent: phone ? 190 : 300, slow: 0 };
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = phone ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  sun.castShadow = true;
  sun.shadow.mapSize.set(phone ? 1024 : 2048, phone ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -SH.extent, right: SH.extent, top: SH.extent, bottom: -SH.extent, near: 1, far: 1400 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.5;
  ocean.receiveShadow = true;
  const shade = (root) => root.traverse((o) => { if (o.isMesh && !o.userData.noShadow && !(o.material && o.material.transparent && o.material.opacity < 0.6)) { o.castShadow = true; o.receiveShadow = true; } });
  // time of day: live (12 real hours per day) or a pinned preview hour
  const TOD = [null, 6.3, 12, 17.7, 0];
  const TOD_NAME = ['Live', 'Dawn', 'Noon', 'Dusk', 'Night'];
  let todIdx = 0, todHour = (() => { const q = new URLSearchParams(location.search).get('hour'); return q != null && q !== '' ? Number(q) : null; })();
  if (todHour != null && Number.isFinite(todHour)) { todIdx = -1; } else todHour = null;
  const cycleTod = () => { todIdx = (todIdx + 1) % TOD.length; todHour = TOD[todIdx]; };
  let dayNow = dayState(Date.now(), null), baseHemi = 1.3, todTxt = '';
  const todEl = container.querySelector('[data-ref="tod"]');
  const keyDir = new THREE.Vector3(0, 1, 0), keyCol = new THREE.Color(), skyTop = new THREE.Color(), skyHor = new THREE.Color();
  const NIGHT_TOP = new THREE.Color('#050a1e'), NIGHT_HOR = new THREE.Color('#1a2848'), DUSK_HOR = new THREE.Color('#f08a50'), DUSK_TOP = new THREE.Color('#5a4a7a');
  const NIGHT_AMB = new THREE.Color('#4d65a8'), NIGHT_GND = new THREE.Color('#0a1220'), DUSK_SUN = new THREE.Color('#ff9a52'), MOON_COL = new THREE.Color('#aebfff');
  const battleLayer = createCombatLayer({ scene, waveY, spawnSplash: (...a) => spawnSplash(...a), explosion: (...a) => explosion(...a), toast });
  const inBattle = () => combat.isLive() && hostKey === 'me';

  // palette state (lerped toward the current region)
  const cur = { top: new THREE.Color(), horizon: new THREE.Color(), fog: new THREE.Color(), water: new THREE.Color(), ambient: new THREE.Color(), sun: new THREE.Color() };
  let palInit = false;

  // world content
  const islands = new Map();
  const buildQueue = [];
  let hideoutSig = '';
  const beacons = new Map();
  const flots = new Map();
  const projectiles = [];
  const fx = [];
  const fleet = new Map(); // 'me' | crewmate captain id -> { obj, sig, yaw, label }
  let shipObj = null;       // the ship the camera stations are on (yours, or the crewmate's you boarded)
  let hostKey = 'me';
  let hostCrew = null;      // crewmate row while aboard their ship
  const aboard = () => (hostKey !== 'me' ? hostCrew : null);
  const assistAt = {};

  // control state
  const ui = {
    station: localStorage.getItem('keglords.station') || 'helm', side: 'port', ammo: 'cannonball',
    aimYaw: 0, aimPitch: 0.08, nestYaw: 0, nestPitch: -0.04, zoom: 1, wheel: 0, steer: 0,
    glideFrom: null, glideT: 1, cooking: null, warned: new Set(), lastTaunt: 0, visible: false,
  };
  let lastPose = { x: 0, z: 0, heading: 0 };

  function resize() {
    const r = container.getBoundingClientRect();
    if (!r.width || !r.height) return;
    renderer.setSize(r.width, r.height, false);
    camera.aspect = r.width / r.height;
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(container);

  // ───────── ships: yours + live guildmates (rebuilt when their look or cargo changes) ─────────
  function nameTag(text, color = '#ffe2a0') {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 48;
    const x = cv.getContext('2d');
    x.fillStyle = 'rgba(26,16,8,.75)'; x.fillRect(0, 0, 256, 48);
    x.fillStyle = color; x.font = "bold 26px Georgia, serif"; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(text.slice(0, 20), 128, 25, 240);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, fog: false }));
    sp.scale.set(26, 4.9, 1); sp.renderOrder = 20;
    return sp;
  }
  function shipFor(key, cap, cargo, label) {
    const sig = JSON.stringify([cap.active_ship_type, cap.ship_cosmetics, cap.lantern_flame, cap.pet, cap.emissary_flag, cap.ship_name, cargo.map((i) => i.uid || i.def_id), label]);
    let e = fleet.get(key);
    if (e && e.sig === sig) return e;
    if (e) { scene.remove(e.obj.group); disposeTree(e.obj.group); }
    const pet = cap.pet ? findPet(cap.pet) : null;
    const type = SHIPS[cap.active_ship_type] ? cap.active_ship_type : 'sloop';
    const obj = buildShip({
      type,
      look: equippedLook({ ...cap, ship_cosmetics: cap.ship_cosmetics || {} }),
      shipName: cap.ship_name,
      flameColor: flameColor(cap),
      emissaryColor: cap.emissary_flag ? COMPANIES[cap.emissary_flag]?.color : null,
      pet: pet ? { species: pet.species, breed: pet.breed, colors: pet.colors, special: pet.special } : null,
      cargo,
      cannons: SHIPS[type].cannons,
    });
    if (label) { const tag = nameTag(label); tag.position.set(0, obj.dims.masts[0].h + 12, 0); obj.group.add(tag); }
    shade(obj.group);
    scene.add(obj.group);
    e = { obj, sig, yaw: e?.yaw ?? null };
    fleet.set(key, e);
    return e;
  }
  const hullFrac = (cap) => (cap.hull_hp == null ? 1 : clamp(cap.hull_hp / (SHIPS[cap.active_ship_type]?.hull_hp || 600), 0, 1));

  /** Decide who's visible and which ship hosts the camera. Returns poses keyed like `fleet`. */
  function syncFleet(now) {
    const me = getCaptain();
    const myPose = currentPosition();
    if (myPose.heading == null) myPose.heading = me.position.heading || 0;
    const crew = crewSync.getCrewmates(now);
    const boardId = crewSync.getBoarding();
    const host = boardId ? crew.find((c) => c.id === boardId) : null;
    const newKey = host ? host.id : 'me';
    if (newKey !== hostKey && shipObj) { ui.glideFrom = { pos: camera.position.clone(), look: camLook.clone() }; ui.glideT = 0; ui.cooking?.mesh?.parent?.remove(ui.cooking.mesh); ui.cooking = null; }
    hostKey = newKey; hostCrew = host || null;
    const hostPose = host ? { x: host.x, z: host.z, heading: host.heading } : myPose;
    const poses = new Map();
    const seen = new Set(['me']);
    shipFor('me', me, me.deck_cargo, host ? `${me.ship_name} (yours)` : null);
    poses.set('me', { ...myPose, docked: !!me.docked_at, frac: null, sailing: !!getActiveVoyage() && getActiveVoyage().status === 'sailing' });
    for (const c of crew) {
      if (c.id !== hostKey && dist(c.x, c.z, hostPose.x, hostPose.z) > CREW_SIGHT) continue;
      seen.add(c.id);
      const label = c.id === hostKey ? null : `${c.name}${c.distress ? ' · SOS!' : ''}`;
      shipFor(c.id, c, c.cargo, label);
      poses.set(c.id, { x: c.x, z: c.z, heading: c.heading, docked: !!c.docked_at && !c.sailing, frac: hullFrac(c), sailing: c.sailing, crew: c });
    }
    for (const [k, e] of fleet) if (!seen.has(k)) { scene.remove(e.obj.group); disposeTree(e.obj.group); fleet.delete(k); }
    shipObj = fleet.get(hostKey).obj;
    return { poses, hostPose };
  }

  // ───────── islands ─────────
  function hideoutOpts() {
    const c = getCaptain(), g = getGuild();
    const pets = (c.unlocked_pets || []).map(findPet).filter(Boolean).map((p) => ({ species: p.species, breed: p.breed, colors: p.colors, special: p.special }));
    return { upgrades: g.hideout_upgrades, pets, flameColor: flameColor(c) };
  }
  function syncIslands(x, z) {
    const hs = JSON.stringify(hideoutOpts());
    if (hs !== hideoutSig) {
      hideoutSig = hs;
      const id = worldMap.home_outpost_id;
      if (islands.has(id)) { const old = islands.get(id); scene.remove(old); disposeTree(old); islands.delete(id); }
    }
    for (const l of worldMap.locations) {
      const d = dist(x, z, l.x, l.z);
      if (d < LOAD_RADIUS + (l.blueprint.radius || 300)) { if (!islands.has(l.id) && !buildQueue.includes(l)) buildQueue.push(l); }
      else if (d > UNLOAD_RADIUS && islands.has(l.id)) { const o = islands.get(l.id); scene.remove(o); disposeTree(o); islands.delete(l.id); }
    }
    buildQueue.sort((a, b) => dist(x, z, a.x, a.z) - dist(x, z, b.x, b.z));
    for (const l of worldMap.locations) {
      const g = islands.get(l.id);
      if (!g) continue;
      const key = washupAt(l)?.key || null;
      if (key !== g.userData.washKey) { scene.remove(g); disposeTree(g); islands.delete(l.id); buildQueue.unshift(l); }
    }
  }
  function pumpBuilds(budgetMs = 10) {
    if (!isManifestLoaded()) return; // islands.json says which islands have a Blender-built .glb
    const t0 = performance.now();
    while (buildQueue.length && performance.now() - t0 < budgetMs) {
      const l = buildQueue.shift();
      if (islands.has(l.id)) continue;
      const wash = washupAt(l);
      const g = buildIslandAuto(l, worldMap.regions[l.region], { ...(l.type === 'guild_hideout' ? { hideout: hideoutOpts() } : {}), washup: wash });
      g.userData.washKey = wash?.key || null;
      shade(g);
      islands.set(l.id, g);
      scene.add(g);
    }
  }

  // ───────── world events -> sky beacons ─────────
  function syncBeacons(x, z, now) {
    const { active } = getWorldEvents(now);
    const keys = new Set(active.map((e) => e.key));
    for (const [k, b] of beacons) if (!keys.has(k)) { scene.remove(b.group); disposeTree(b.group); beacons.delete(k); }
    for (const e of active) if (!beacons.has(e.key)) { const group = buildBeacon(e.beacon); scene.add(group); beacons.set(e.key, { group, ev: e }); }
    // pet: parrot warns of nearby events
    const perk = petPerk(getCaptain());
    if (perk?.type === 'event_warning') for (const e of active) {
      if (dist(x, z, e.x, e.z) < perk.radius && !ui.warned.has(`ev:${e.key}`)) { ui.warned.add(`ev:${e.key}`); sfx.squawk(); toast(`${petName()} ${perk.message} (${e.name}, ${e.grid})`); }
    }
    // Sky Lord taunts during his event
    const lord = active.find((e) => e.sky_lord);
    if (lord && now - ui.lastTaunt > 25_000 && SKY_LORD) {
      ui.lastTaunt = now;
      const line = SKY_LORD.taunts[Math.floor(now / 25_000) % SKY_LORD.taunts.length];
      const el = ref('taunt');
      el.innerHTML = `<strong>${esc(SKY_LORD.name)}</strong> ${esc(line)}`;
      el.hidden = false;
      setTimeout(() => (el.hidden = true), 6000);
    }
  }
  const petName = () => findPet(getCaptain().pet)?.name || 'Your pet';

  // ───────── flotsam ─────────
  function syncFlotsam(x, z, now) {
    const list = flotsamNear(x, z, LOAD_RADIUS, now);
    const keys = new Set(list.map((f) => f.key));
    for (const w of crewSync.getWrecks(now)) {
      if (dist(w.x, w.z, x, z) > LOAD_RADIUS) continue;
      const mins = Math.max(0, Math.round((new Date(w.expires_at).getTime() - now) / 60000));
      list.push({ key: `wk:${w.id}`, x: w.x, z: w.z, wreck: true, wreckRow: w, d: dist(w.x, w.z, x, z),
        entry: { kind: 'loot', name: `${w.dropped_by_name}'s wreck · ${w.loot.length} item${w.loot.length === 1 ? '' : 's'} · sinks in ${mins} min` } });
      keys.add(`wk:${w.id}`);
    }
    for (const [k, o] of flots) if (!keys.has(k)) { scene.remove(o.group); disposeTree(o.group); flots.delete(k); }
    for (const f of list) {
      if (flots.has(f.key)) { flots.get(f.key).f = f; continue; }
      const group = flotsamMesh(f);
      const gulls = [];
      if (f.wreck || f.entry.kind === 'pantry' || f.entry.kind === 'loot') for (let i = 0; i < 3; i++) { const gg = gull(); gulls.push(gg); group.add(gg); }
      group.position.set(f.x, 0, f.z);
      scene.add(group);
      flots.set(f.key, { group, f, gulls, seed: Math.random() * 10 });
    }
    const perk = petPerk(getCaptain());
    if (perk?.type === 'flotsam_spotter') {
      const near = list.find((f) => f.d < perk.radius && !ui.warned.has(`fl:${f.key}`));
      if (near) { ui.warned.add(`fl:${near.key}`); toast(`${petName()} ${perk.message} ${near.entry.name}, ${headingToCompass(Math.atan2(near.x - x, -(near.z - z)))}.`); }
    }
  }

  // ───────── dog: lightning warnings via the deterministic hazard predictor ─────────
  function petHazards(now) {
    const perk = petPerk(getCaptain());
    if (perk?.type !== 'lightning_warning') return;
    for (const s of predictKegStrikes((perk.lead_seconds || 45) * 1000, now)) {
      const k = `ks:${s.keg.uid}:${s.at}`;
      if (ui.warned.has(k)) continue;
      ui.warned.add(k);
      sfx.bark();
      toast(`${petName()} ${perk.message} (${Math.max(1, Math.round((s.at - now) / 1000))}s, Keg Drop it!)`, 'is-bad');
    }
  }

  // ───────── stations & camera ─────────
  function setStation(id, instant = false) {
    ui.station = id;
    localStorage.setItem('keglords.station', id);
    container.querySelectorAll('[data-station]').forEach((b) => b.classList.toggle('is-on', b.dataset.station === id));
    container.querySelectorAll('[data-panel]').forEach((p) => (p.hidden = p.dataset.panel !== id));
    ui.glideFrom = instant ? null : { pos: camera.position.clone(), look: camLook.clone() };
    ui.glideT = instant ? 1 : 0;
    if (id !== 'crows_nest') { ui.zoom = 1; ref('zoom').value = 1; }
    if (id !== 'bilge') sfx.sizzle(false);
    renderPanels();
  }
  const camLook = new THREE.Vector3();
  function stationPose(h) {
    // the hold is below the waterline: hide the sea (and sky) once the camera is mostly inside
    const below = ui.station === 'bilge' && ui.glideT > 0.5;
    ocean.visible = !below; sky.visible = !below;
    scene.background = below ? HOLD_DARK : null;
    const s = shipObj.stations, g = shipObj.group;
    const w = (v) => g.localToWorld(v.clone());
    switch (ui.station) {
      case 'cannons': {
        // sit behind the active broadside gun's breech and sight down its barrel
        const aim = shipObj.cannonPose(ui.side, ui.aimYaw, ui.aimPitch);
        return { pos: aim.pos, look: aim.look };
      }
      case 'bilge': return { pos: w(s.bilge.pos), look: w(s.bilge.look) };
      case 'crows_nest': {
        const pos = w(s.crows_nest.pos);
        return { pos, look: pos.clone().add(dirVec(h + ui.nestYaw, ui.nestPitch).multiplyScalar(100)) };
      }
      default: {
        const pos = w(s.helm.pos);
        const look = w(s.helm.look);
        return { pos, look: look.add(dirVec(h + ui.steer, 0).multiplyScalar(30 * Math.abs(Math.sin(ui.steer)))) };
      }
    }
  }

  // ───────── input ─────────
  const drag = { id: null, x: 0, y: 0, startX: 0, startY: 0, t: 0, target: null, pinch: null };
  const pointers = new Map();
  const ndc = new THREE.Vector2();
  const ray = new THREE.Raycaster();

  canvas.addEventListener('pointerdown', (e) => {
    sfx.audio();
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) { const [a, b] = [...pointers.values()]; drag.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: ui.zoom }; return; }
    Object.assign(drag, { id: e.pointerId, x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, t: performance.now() });
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (drag.pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      ui.zoom = clamp(drag.pinch.z * (Math.hypot(a.x - b.x, a.y - b.y) / drag.pinch.d), 1, 8);
      ref('zoom').value = ui.zoom;
      return;
    }
    if (drag.id !== e.pointerId) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.x = e.clientX; drag.y = e.clientY;
    const k = 0.005 / (ui.station === 'crows_nest' ? ui.zoom : 1);
    if (ui.station === 'cannons') { ui.aimYaw = clamp(ui.aimYaw - dx * k * (ui.side === 'port' ? -1 : 1), -0.6, 0.6); ui.aimPitch = clamp(ui.aimPitch - dy * k, -0.1, 0.45); }
    if (ui.station === 'crows_nest') { ui.nestYaw = wrapAngle(ui.nestYaw + dx * k); ui.nestPitch = clamp(ui.nestPitch - dy * k, -0.6, 0.3); }
  });
  const endPointer = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) drag.pinch = null;
    if (drag.id !== e.pointerId) return;
    drag.id = null;
    const moved = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
    const dy = e.clientY - drag.startY, dtm = performance.now() - drag.t;
    if (ui.station === 'bilge') {
      if (dy < -60 && dtm < 700) return bail();
      if (moved < 10) tapBilge(e);
    } else if (moved < 10) tapDeck(e);
  };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);

  function tapBilge(e) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(shipObj.breaches.filter((b) => b.visible), true)[0];
    if (!hit) return;
    if (aboard()) {
      if (!spendSupply('planks', 1)) return toast('You are out of planks.', 'is-bad');
      sfx.thunk();
      helpCrew('plank').then((r) => r.ok && toast(`Plank nailed on ${aboard()?.name || 'their'} hull. Savior's Multiplier earned!`));
      return renderPanels();
    }
    const res = inBattle() ? combat.plank() : plankBreach();
    if (res.ok) { sfx.thunk(); toast('Plank nailed over the breach.'); } else toast(res.reason || 'Can\'t patch that.', 'is-bad');
    renderPanels();
  }
  /** Tap the ship's bell on deck: ring it and play the metallic clang. */
  function tapDeck(e) {
    if (!shipObj?.bell) return;
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObject(shipObj.bell, true)[0];
    if (!hit) return;
    shipObj.ring();
    sfx.bell();
    toast('The ship\'s bell rings out over the deck.');
  }
  function bail() {
    const crew = aboard();
    if (crew) {
      if (hullFrac(crew) >= 1) return toast('Their bilge is dry.', 'is-bad');
      sfx.splash(); spawnSplash(shipObj.group.localToWorld(new THREE.Vector3(shipObj.dims.W * 0.6, 1, 0)), '#bfe8ff');
      helpCrew('bail', {}, 1500);
      return;
    }
    if (inBattle()) combat.bail();
    const res = inBattle() ? { ok: true } : bailBucket();
    if (res.ok) { sfx.splash(); spawnSplash(shipObj.group.localToWorld(new THREE.Vector3(shipObj.dims.W * 0.6, 1, 0)), '#bfe8ff'); }
    else toast(res.reason, 'is-bad');
    renderPanels();
  }

  // wheel steering (helm): drag around the wheel, release to set a new heading
  const wheelEl = ref('wheel');
  let wheelDrag = null;
  wheelEl.addEventListener('pointerdown', (e) => {
    sfx.audio();
    wheelEl.setPointerCapture(e.pointerId);
    const r = wheelEl.getBoundingClientRect();
    wheelDrag = { cx: r.left + r.width / 2, cy: r.top + r.height / 2, a: Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) };
  });
  wheelEl.addEventListener('pointermove', (e) => {
    if (!wheelDrag) return;
    const a = Math.atan2(e.clientY - wheelDrag.cy, e.clientX - wheelDrag.cx);
    ui.wheel = clamp(ui.wheel + wrapAngle(a - wheelDrag.a), -Math.PI * 1.5, Math.PI * 1.5);
    wheelDrag.a = a;
    ui.steer = ui.wheel / (Math.PI * 1.5) * (Math.PI / 2); // full lock = 90° turn
    wheelEl.style.transform = `rotate(${ui.wheel}rad)`;
    if (inBattle()) { combat.steer(ui.wheel / (Math.PI * 1.5)); return; } // in battle the wheel is a live rudder
    const btn = $('[data-act="set-course"]');
    btn.hidden = Math.abs(ui.steer) < 0.09;
    btn.textContent = `Set course ${headingToCompass(lastPose.heading + ui.steer)} (${Math.round(((lastPose.heading + ui.steer) * 180) / Math.PI + 360) % 360}°)`;
  });
  wheelEl.addEventListener('pointerup', () => (wheelDrag = null));
  wheelEl.addEventListener('pointercancel', () => (wheelDrag = null));

  async function setCourse() {
    const h = lastPose.heading + ui.steer;
    const crew = aboard();
    if (crew) {
      const r = await crewSync.assist('steer', { heading: h });
      toast(r.ok ? `You swung ${crew.name}'s helm to ${headingToCompass(h)}.` : r.reason, r.ok ? '' : 'is-bad');
    } else {
      const r = steerVoyage(h, ui.sailPace);
      toast(r.ok ? `Helm over! Bearing ${headingToCompass(h)}${r.resumed ? ', then back on the plotted course' : ''}.` : r.reason, r.ok ? '' : 'is-bad');
    }
    ui.wheel = 0; ui.steer = 0; wheelEl.style.transform = '';
    $('[data-act="set-course"]').hidden = true;
  }

  /** Assists that would spam the crew queue are throttled (bailing, cannon practice). */
  async function helpCrew(kind, payload = {}, everyMs = 0) {
    const now = Date.now();
    if (everyMs && now - (assistAt[kind] || 0) < everyMs) return { ok: true, throttled: true };
    assistAt[kind] = now;
    const r = await crewSync.assist(kind, payload);
    if (!r.ok) toast(r.reason, 'is-bad');
    return r;
  }

  // ───────── sail trim: raise sails to see under them (and set the voyage pace) ─────────
  const FURL = { full_billow: 1, half_sail: 0.55, reefed: 0.18 };
  ui.sailPace = localStorage.getItem('keglords.sailTrim') || 'half_sail';
  function currentTrim() {
    const crew = aboard();
    if (crew) return ui.hostTrim || crew.voyage?.pace || crew.sail_pace || 'half_sail';
    return getActiveVoyage()?.pace || ui.sailPace;
  }
  function trimSails(pace) {
    const crew = aboard();
    if (crew) {
      ui.hostTrim = pace;
      helpCrew('trim', { pace }).then((r) => r.ok && toast(`You trimmed ${crew.name}'s sails.`));
      setTimeout(() => (ui.hostTrim = null), 15_000);
      return renderTrim();
    }
    ui.sailPace = pace;
    localStorage.setItem('keglords.sailTrim', pace);
    const v = getActiveVoyage();
    if (v && v.pace !== pace) { setPace(pace); toast(`Sails ${pace === 'full_billow' ? 'let down to full billow' : pace === 'half_sail' ? 'set at half' : 'reefed up'}.`); }
    renderTrim();
  }
  function renderTrim() {
    const p = currentTrim();
    ref('sail-trim').querySelectorAll('[data-sail]').forEach((b) => b.classList.toggle('is-on', b.dataset.sail === p));
  }

  // ───────── actions ─────────
  function kegDrop() {
    const crew = aboard();
    if (inBattle()) {
      const r = combat.dropKeg();
      if (!r.ok) return toast(r.reason, 'is-bad');
      sfx.thunk();
      return toast('Keg over the stern! It blows when something comes close, or shoot it.');
    }
    if (crew) {
      if (!crew.cargo.some((i) => i.explosive)) return toast('No powder kegs on their deck.', 'is-bad');
      helpCrew('keg_drop');
    } else {
      const r = dropKegOverStern();
      if (!r.ok) return toast(r.reason, 'is-bad');
    }
    const p = shipObj.group.localToWorld(shipObj.stern.clone().add(new THREE.Vector3(0, 0, 4)));
    const keg = cyl(0.8, 0.8, 1.7, mat('#3a2416'), 0, 0, 0, 8);
    keg.position.copy(p); scene.add(keg);
    const back = dirVec(lastPose.heading + Math.PI).multiplyScalar(8);
    projectiles.push({ mesh: keg, vel: new THREE.Vector3(back.x, 6, back.z), life: 0, keg: true, fuse: 2.4 });
    toast('Keg away! Get clear of the stern!');
  }
  function fire() {
    const battle = inBattle();
    const r = battle ? combat.fire(ui.ammo) : fireCannon(ui.ammo);
    if (!r.ok) return toast(r.reason, 'is-bad');
    // fire the gun the camera is sighted down: its live aim sets the shot
    const gunIndex = Math.floor(shipObj.cannons[ui.side].length / 2);
    const aim = shipObj.cannonPose(ui.side, ui.aimYaw, ui.aimPitch, gunIndex);
    const muzzle = aim.muzzle.clone();
    const wob = (r.wobble || 0) * (Math.random() - 0.5) * 2; // grog curse: the deck sways under your aim
    const shotDir = aim.look.clone().sub(muzzle).normalize();
    shotDir.y += 0.02 + wob * 0.2;
    shotDir.applyAxisAngle(new THREE.Vector3(0, 1, 0), wob * 0.5).normalize();
    const v = shotDir.clone().multiplyScalar(r.ammo.speed * 0.32);
    const ballMesh = ball(0.7, r.ammo.trail ? glow(r.ammo.color) : mat(r.ammo.color), 0, 0, 0, 0);
    ballMesh.position.copy(muzzle);
    scene.add(ballMesh);
    projectiles.push({ mesh: ballMesh, vel: v, life: 0, trail: r.ammo.trail, color: r.ammo.color, battle, ammo: ui.ammo });
    shipObj.kick(ui.side, gunIndex);
    // muzzle flash and a puff of white powder smoke
    const flash = ball(1.0, glow('#ffe3a0'), 0, 0, 0, 0);
    flash.position.copy(muzzle); scene.add(flash);
    fx.push({ mesh: flash, grow: 7, life: 0, max: 0.13 });
    for (let i = 0; i < 8; i++) {
      const puff = box(0.9, 0.9, 0.9, glow('#f4f2e8', 0.75), muzzle.x, muzzle.y, muzzle.z);
      scene.add(puff);
      fx.push({
        mesh: puff, grow: 1.2, life: 0, max: 0.7 + Math.random() * 0.5,
        vel: shotDir.clone().multiplyScalar(2 + i * 0.6).add(new THREE.Vector3((Math.random() - 0.5) * 2, 1.6 + Math.random() * 2, (Math.random() - 0.5) * 2)),
      });
    }
    if (aboard()) helpCrew('cannon', { ammo: ui.ammo }, 20_000);
    sfx.boom();
    spawnSplash(muzzle, '#d8d0c0', 10, 4);
    navigator.vibrate?.(30);
    renderPanels();
  }
  async function harpoon() {
    if (spyTarget?.drop) {
      const r = combat.harpoonDrop(spyTarget.drop.id);
      toast(r.ok ? `Harpooned ${r.name} aboard. Worth nothing until sold!` : r.reason, r.ok ? '' : 'is-bad');
      return;
    }
    const f = spyTarget?.flot;
    if (!f) return;
    if (f.wreckRow) {
      const r = await salvageWreck(f.wreckRow);
      if (r.ok) { sfx.thunk(); toast(`Salvaged ${r.loaded} item${r.loaded === 1 ? '' : 's'} from ${f.wreckRow.dropped_by_name}'s wreck!${r.lost ? ` ${r.lost} sank (deck full).` : ''}`); removeFlot(f.key); }
      else toast(r.reason, 'is-bad');
      return;
    }
    const res = harpoonFlotsam(f);
    if (res.ok) { sfx.thunk(); toast(res.message); const o = flots.get(f.key); if (o) { scene.remove(o.group); disposeTree(o.group); flots.delete(f.key); } }
    else toast(res.reason, 'is-bad');
  }
  function removeFlot(key) { const o = flots.get(key); if (o) { scene.remove(o.group); disposeTree(o.group); flots.delete(key); } }
  function boardTarget() {
    const c = spyTarget?.crew;
    if (!c) return;
    if (c.id === 'me') { returnToMyShip(); toast('Back aboard your own ship.'); return; }
    const r = boardCrewmate(c.id, c.name);
    toast(r.ok ? `You rowed over and climbed aboard ${c.name}'s ${c.ship_name}. Your ship holds at anchor.` : r.reason, r.ok ? '' : 'is-bad');
  }
  function flare() {
    sendFlare(lastPose.x, lastPose.z);
    sfx.flareSfx();
    const p = shipObj.group.localToWorld(new THREE.Vector3(0, 30, 0));
    const fl = ball(1.6, glow('#ff3a2a'), 0, 0, 0, 0); fl.position.copy(p); scene.add(fl);
    const l = new THREE.PointLight('#ff3a2a', 6, 900, 1); fl.add(l);
    projectiles.push({ mesh: fl, vel: new THREE.Vector3(0, 70, 0), life: 0, flare: true });
    toast(`Flare up over ${worldToGrid(lastPose.x, lastPose.z)}. Your crew will see it.`);
  }

  // galley
  function galleyStart(foodId) {
    const res = startCooking(foodId);
    if (!res.ok) return toast(res.reason, 'is-bad');
    if (ui.cooking?.mesh) { shipObj.stove.remove(ui.cooking.mesh); }
    const m = box(1.2, 0.35, 0.6, mat(FOODS[foodId].raw), 0, 1.95, 0);
    shipObj.stove.add(m);
    ui.cooking = { id: foodId, start: performance.now(), mesh: m };
    renderPanels();
  }
  function galleyServe() {
    if (!ui.cooking) return;
    const secs = (performance.now() - ui.cooking.start) / 1000;
    const st = cookState(ui.cooking.id, secs);
    const crew = aboard();
    if (crew && st === 'cooked') {
      helpCrew('feed', { food_id: ui.cooking.id }).then((r) => r.ok && toast(`You served ${crew.name} a perfect ${FOODS[ui.cooking?.id || '']?.name || 'meal'}. Their crew is fed!`));
    } else {
      const res = eatFood(ui.cooking.id, st);
      toast(res.message, st === 'cooked' ? '' : 'is-bad');
    }
    shipObj.stove.remove(ui.cooking.mesh);
    ui.cooking = null;
    sfx.sizzle(false);
    renderPanels();
  }

  container.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !container.contains(b)) return;
    sfx.audio();
    if (b.dataset.station) return setStation(b.dataset.station);
    if (b.dataset.side) { ui.side = b.dataset.side; ui.aimYaw = 0; container.querySelectorAll('[data-side]').forEach((x) => x.classList.toggle('is-on', x === b)); ui.glideFrom = { pos: camera.position.clone(), look: camLook.clone() }; ui.glideT = 0; return; }
    if (b.dataset.ammo) { ui.ammo = b.dataset.ammo; return renderPanels(); }
    if (b.dataset.cook) return galleyStart(b.dataset.cook);
    if (b.dataset.sail) return trimSails(b.dataset.sail);
    switch (b.dataset.act) {
      case 'tod': cycleTod(); break;
      case 'retro': retro = !retro; localStorage.setItem('keglords.retro', retro ? '1' : '0'); applyDpr(); break;
      case 'mute': { const m = !sfx.isMuted(); sfx.setMuted(m); b.textContent = m ? 'Sound off' : 'Sound on'; if (m) sfx.sizzle(false); break; }
      case 'set-course': setCourse(); break;
      case 'keg-drop': kegDrop(); break;
      case 'fire': fire(); break;
      case 'harpoon': harpoon(); break;
      case 'spot': { const e = spyTarget?.enemy; if (!e) break; const r = combat.spotWeakSpots(e.id); if (r.ok) { sfx.chime(); toast(`Weak spots marked on the ${e.name}: ${r.names.join(', ')}. Aim there!`); } break; }
      case 'snipe': { const e = spyTarget?.enemy; if (!e) break; const r = combat.snipeKeg(e.id); sfx.gunshot(1.4); if (!r.ok) toast(r.reason, 'is-bad'); break; }
      case 'flare': flare(); break;
      case 'board': boardTarget(); break;
      case 'disembark': returnToMyShip(); toast('Back aboard your own ship.'); break;
      case 'serve': galleyServe(); break;
      default: break;
    }
  });
  ref('zoom').addEventListener('input', (e) => (ui.zoom = Number(e.target.value)));

  // ───────── DOM panels ─────────
  const lastHtml = new Map();
  const setHtml = (el, html) => { if (lastHtml.get(el) !== html) { lastHtml.set(el, html); el.innerHTML = html; } };
  function renderPanels() {
    const c = getCaptain();
    if (ui.station === 'cannons') {
      setHtml(ref('ammo'), Object.entries(AMMO).map(([id, a]) => `<button data-ammo="${id}" class="${ui.ammo === id ? 'is-on' : ''}" ${c.supplies.ammo?.[id] ? '' : 'disabled'}><i style="background:${a.color}"></i>${esc(a.name)}<b>${c.supplies.ammo?.[id] || 0}</b></button>`).join(''));
    }
    if (ui.station === 'bilge') {
      const pantry = c.supplies.pantry || {};
      setHtml(ref('galley'), ui.cooking
        ? `<div class="galley__head">Galley stove · <span data-ref="cook-state"></span></div><div class="cookbar"><i data-ref="cook-fill"></i><b class="cookbar__ok" data-ref="cook-ok"></b></div><button class="btn-brass" data-act="serve">Take off &amp; eat</button>`
        : `<div class="galley__head">Galley stove · pantry</div><div class="galley__foods">${Object.entries(FOODS).map(([id, f]) => `<button data-cook="${id}" ${pantry[id] > 0 ? '' : 'disabled'}><i style="background:${f.raw}"></i>${esc(f.name)} <b>×${pantry[id] || 0}</b></button>`).join('')}</div>${c.food_buff && c.food_buff.expires_at > Date.now() ? `<p class="galley__buff">${esc(c.food_buff.label)} · ${Math.ceil((c.food_buff.expires_at - Date.now()) / 60000)} min</p>` : ''}`);
    }
  }
  function renderLive(now, w, pose) {
    const c = getCaptain();
    const st = getVoyageStatus(now);
    const crew = aboard();
    const loc = c.docked_at ? worldMap.locations.find((l) => l.id === c.docked_at) : null;
    ref('where').textContent = crew
      ? `Aboard ${crew.name}'s ${crew.ship_name} · ${worldToGrid(pose.x, pose.z)}${crew.distress ? ' · SINKING!' : ''}`
      : `${worldToGrid(pose.x, pose.z)} · ${headingToCompass(pose.heading)} · ${loc ? `Moored at ${loc.name}` : st ? st.voyage.status : 'At anchor'}`;
    $('[data-act="disembark"]').hidden = !crew;
    if (ui.station === 'helm') {
      const rel = relativeWindAngle(pose.heading, w.wind.heading);
      const pos = pointOfSail(rel);
      const dial = ref('trim').querySelector('.trim__wind');
      dial.style.transform = `rotate(${wrapAngle(w.wind.heading + Math.PI - pose.heading)}rad)`;
      ref('trim').querySelector('.trim__txt').innerHTML = `<b>${pos === 'tailwind' ? 'Running free' : pos === 'crosswind' ? 'Beam reach' : 'Close-hauled'}</b><span>Wind from ${headingToCompass(w.wind.heading + Math.PI)} · ${Math.round(w.wind.knots || w.wind.strength * 30)} kn${st ? ` · ${esc(st.voyage.pace.replace('_', ' '))}` : ''}</span>`;
      ref('trim').dataset.pos = pos;
      $('[data-act="keg-drop"]').disabled = !(crew ? crew.cargo : c.deck_cargo).some((i) => i.explosive);
      renderTrim();
    }
    if (ui.station === 'bilge') {
      const frac = crew ? 1 - hullFrac(crew) : st ? 1 - st.hull / st.hull_max : 1 - (c.hull_hp == null ? 1 : c.hull_hp / (SHIPS[c.active_ship_type].hull_hp));
      const br = crew ? Math.max(0, Math.min(5, Math.ceil(frac * 5 - 0.15))) : breachCount();
      const flood = inBattle() ? combat.getBattle().player.flood : null;
      ref('bilge-fill').style.height = `${Math.round(clamp(flood ?? frac, 0, 1) * 100)}%`;
      ref('bilge-fill').classList.toggle('is-flood', flood != null);
      ref('bilge-txt').textContent = `${crew ? `${crew.name}'s bilge` : flood != null ? 'Flooding' : 'Bilge'} ${Math.round((flood ?? frac) * 100)}% · ${br} breach${br === 1 ? '' : 'es'} · ${c.supplies.planks || 0} planks${crew?.distress ? ` · ${Math.max(0, Math.round((crew.distress.grace_until - now) / 1000))}s to save her!` : ''}`;
      if (ui.cooking) {
        const secs = (performance.now() - ui.cooking.start) / 1000, f = FOODS[ui.cooking.id], state = cookState(ui.cooking.id, secs);
        const s = ref('cook-state'); if (s) { s.textContent = state === 'underdone' ? 'Underdone' : state === 'cooked' ? 'Cooked!' : 'Burnt'; s.className = `cook--${state}`; }
        const fill = ref('cook-fill'); if (fill) fill.style.width = `${Math.min(100, (secs / f.burn_s) * 100)}%`;
        const ok = ref('cook-ok'); if (ok) { ok.style.left = `${(f.cook_s / f.burn_s) * 100}%`; ok.style.width = `${((f.burn_s - f.cook_s) / f.burn_s) * 100}%`; }
      }
    }
  }

  // ───────── spyglass identification ─────────
  let spyTarget = null;
  function identify(pose) {
    const fwd = dirVec(pose.heading + ui.nestYaw, 0);
    const spot = $('[data-act="spot"]'), snipe = $('[data-act="snipe"]');
    spot.hidden = true; snipe.hidden = true;
    if (combat.getBattle() && hostKey === 'me') {
      const dir = new THREE.Vector3(); camera.getWorldDirection(dir);
      const hit = battleLayer.pickInCone(camera.position.clone(), dir, Math.max(0.03, (camera.fov * Math.PI) / 180 / 5));
      if (hit) {
        spyTarget = hit;
        const hb = $('[data-act="harpoon"]');
        if (hit.enemy) {
          const e = hit.enemy;
          ref('spy-id').innerHTML = `<b>${esc(e.name)}</b><span>${e.kind === 'ghost' ? `${e.hp} hit${e.hp === 1 ? '' : 's'} from bursting` : `${Math.round((e.hp / e.max) * 100)}% hull`} · ${Math.round(hit.d)} m${e.spotted_until > Date.now() ? ' · weak spots marked' : ''}</span>`;
          spot.hidden = false; snipe.hidden = !e.keg;
          hb.disabled = true; hb.textContent = 'Harpoon';
        } else {
          ref('spy-id').innerHTML = `<b>${esc(hit.drop.name)}</b><span>Floating loot · ${Math.round(hit.d)} m</span>`;
          hb.disabled = false; hb.textContent = 'Harpoon it!';
        }
        $('[data-act="board"]').hidden = true;
        return;
      }
    }
    const cone = Math.max(0.03, (camera.fov * Math.PI) / 180 / 4);
    const cands = [];
    for (const l of worldMap.locations) cands.push({ x: l.x, z: l.z, label: `${l.name}`, sub: `${l.grid} · ${l.type.replace(/_/g, ' ')}`, size: l.blueprint.radius || 200 });
    // a sun-glint on the sand: only the spyglass (zoomed in) picks out what it is
    for (const [id, g] of islands) {
      const life = g.userData.life;
      if (!life?.washup) continue;
      const l = worldMap.locations.find((q) => q.id === id), wash = washupAt(l);
      if (wash && ui.zoom >= 2) cands.push({ x: l.x + wash.x, z: l.z + wash.z, label: `Glint on ${l.name}`, sub: `${wash.entry.spy}. Make landfall to pick it up`, size: 26 });
    }
    for (const [, b] of beacons) cands.push({ x: b.ev.x, z: b.ev.z, label: b.ev.name, sub: `World event at ${b.ev.location_name} (${b.ev.grid})`, size: 900 });
    for (const [, o] of flots) cands.push({ x: o.f.x, z: o.f.z, label: o.f.wreckRow ? 'Crew wreck!' : o.f.wreck ? 'Shipwreck flotsam' : 'Flotsam', sub: o.f.entry.name, size: 30, flot: o.f });
    for (const c of crewSync.getCrewmates()) if (c.id !== hostKey) cands.push({ x: c.x, z: c.z, label: `${c.name}'s ${c.ship_name}`, sub: `Guildmate${c.distress ? ' · SOS, sinking!' : c.online ? ' · online' : ''}`, size: 40, crew: c });
    if (hostKey !== 'me') { const me = getCaptain(), p = currentPosition(); cands.push({ x: p.x, z: p.z, label: `${me.ship_name} (yours)`, sub: 'At anchor, waiting for you', size: 40, crew: { id: 'me' } }); }
    const w = getWeatherSnapshot(pose.x, pose.z);
    cands.push({ x: w.storm.x, z: w.storm.z, label: 'The Roaming Storm', sub: `Radius ${Math.round(w.storm.radius)}`, size: w.storm.radius });
    let best = null;
    for (const c of cands) {
      const dx = c.x - pose.x, dz = c.z - pose.z, d = Math.hypot(dx, dz);
      if (d < 40 || d > 9000 * Math.sqrt(ui.zoom)) continue;
      const ang = Math.acos(clamp((dx * fwd.x + dz * fwd.z) / (d * Math.hypot(fwd.x, fwd.z)), -1, 1));
      const allow = cone + Math.atan(c.size / d);
      if (ang < allow && (!best || d < best.d)) best = { ...c, d };
    }
    spyTarget = best;
    ref('spy-id').innerHTML = best ? `<b>${esc(best.label)}</b><span>${esc(best.sub)} · ${(best.d / CELL).toFixed(1)} sq · ${headingToCompass(Math.atan2(best.x - pose.x, -(best.z - pose.z)))}</span>` : '<span>Nothing but sea…</span>';
    const hb = $('[data-act="harpoon"]');
    hb.disabled = !(best?.flot && best.d < 600);
    hb.textContent = best?.flot ? (best.d < 600 ? (best.flot.wreckRow ? 'Salvage wreck!' : 'Harpoon it!') : 'Too far to harpoon') : 'Harpoon';
    const bb = $('[data-act="board"]');
    bb.hidden = !best?.crew;
    if (best?.crew) bb.textContent = best.crew.id === 'me' ? 'Return to my ship' : `Board ${best.crew.name}'s ship`;
    $('[data-act="flare"]').hidden = !!best?.crew;
  }

  // ───────── fx ─────────
  function spawnSplash(p, color = '#e8f8ff', n = 14, spread = 6) {
    for (let i = 0; i < n; i++) {
      const m = box(0.6, 0.6, 0.6, glow(color), p.x, p.y, p.z);
      scene.add(m);
      fx.push({ mesh: m, vel: new THREE.Vector3((Math.random() - 0.5) * spread, 6 + Math.random() * 10, (Math.random() - 0.5) * spread), life: 0, max: 1.2 });
    }
  }
  function explosion(p) {
    sfx.boom();
    const fl = ball(6, glow('#ffb347', 0.9), p.x, p.y + 3, p.z, 0); scene.add(fl);
    fx.push({ mesh: fl, grow: 5, life: 0, max: 0.6 });
    spawnSplash(p, '#ff8a2a', 24, 20);
    spawnSplash(p, '#e8f8ff', 20, 14);
  }

  // ───────── main loop ─────────
  let raf = 0, lastT = performance.now(), slowAt = 0, paintAt = 0, regionTarget = null, nightK = 0;

  function frame() {
    raf = requestAnimationFrame(frame);
    const nowP = performance.now();
    const dt = Math.min(0.05, (nowP - lastT) / 1000);
    lastT = nowP;
    const t = nowP / 1000;
    const now = Date.now();
    const { poses, hostPose: pose } = syncFleet(now);
    lastPose = pose;
    const w = getWeatherSnapshot(pose.x, pose.z, now);
    const rough = typeof window.__kegRough === "number" ? window.__kegRough : w.stormHere; // __kegRough: test override
    const override = typeof window.__kegHour === 'number' ? window.__kegHour : todHour;
    dayNow = dayState(now, override);
    SH.avg = (SH.avg ?? 0.016) * 0.97 + (nowP - (SH.last ?? nowP - 16)) / 1000 * 0.03; SH.last = nowP; // frame-time average: shadows drop out on a struggling device
    SH.slow = SH.avg > 0.05 ? SH.slow + dt : 0; if (SH.slow > 4 && SH.on) SH.on = false;
    nightK = dayNow.night;
    const darkK = Math.max(rough * 0.9, nightK);

    // slow work (≈ 2 Hz)
    if (nowP > slowAt) {
      slowAt = nowP + 500;
      syncIslands(pose.x, pose.z);
      for (const [, g] of islands) { let n = 0; g.traverse(() => { n++; }); if (n !== g.userData.shadeN) { g.userData.shadeN = n; shade(g); } } // island life and the baked GLB arrive after the group is added
      syncBeacons(pose.x, pose.z, now);
      syncFlotsam(pose.x, pose.z, now);
      petHazards(now);
      regionTarget = regionAt(pose.x, pose.z).sky;
      renderLive(now, w, pose);
      nightK = dayNow.night; // glowing livery runes follow the real night
      if (ui.station === 'crows_nest') identify(pose);
    }
    pumpBuilds();

    // palette lerp
    if (regionTarget) {
      const k = palInit ? Math.min(1, dt * 0.6) : 1;
      palInit = true;
      const storm = new THREE.Color('#3a4048');
      const tgt = (hex) => new THREE.Color(hex).lerp(storm, rough * 0.7);
      cur.top.lerp(tgt(regionTarget.top), k); cur.horizon.lerp(tgt(regionTarget.horizon), k); cur.fog.lerp(tgt(regionTarget.fog), k);
      cur.water.lerp(tgt(regionTarget.water_deep), k); cur.ambient.lerp(tgt(regionTarget.ambient), k); cur.sun.lerp(tgt(regionTarget.sun), k);
    }
    {
      // light the world from wherever the sun or moon is: region palette -> night blue, warm at the horizon
      const st = dayNow, nk = st.night, dk = 1 - st.day;
      skyTop.copy(cur.top).lerp(NIGHT_TOP, nk * 0.95); skyHor.copy(cur.horizon).lerp(NIGHT_HOR, nk * 0.92);
      skyHor.lerp(DUSK_HOR, st.twilight * 0.7 * (1 - rough * 0.6)); skyTop.lerp(DUSK_TOP, st.twilight * 0.22);
      scene.fog.color.copy(cur.fog).lerp(NIGHT_HOR, nk * 0.92).lerp(DUSK_HOR, st.twilight * 0.55 * (1 - rough * 0.6));
      scene.fog.far = LOAD_RADIUS * (1 - rough * 0.55) * (1 - 0.25 * nk);
      ocean.material.color.copy(cur.water).multiplyScalar(1 - 0.35 * nk);
      hemi.color.copy(cur.ambient).lerp(NIGHT_AMB, nk * 0.85); hemi.groundColor.set('#204050').lerp(NIGHT_GND, nk);
      const sunCol = keyCol.copy(cur.sun).lerp(DUSK_SUN, clamp(1 - st.sunY * 3.2, 0, 1) * 0.8);
      const dirv = st.useSun ? st.sun : st.moon;
      sun.color.copy(st.useSun ? sunCol : MOON_COL);
      sun.intensity = st.keyI * (1 - rough * 0.55);
      // shadow frustum follows the ship, snapped to texels so the shadows do not shimmer
      const fwd = new THREE.Vector3(); camera.getWorldDirection(fwd); const ahead = SH.extent * 0.45, tx = pose.x * 0.5 + camera.position.x * 0.5 + fwd.x * ahead, tz = pose.z * 0.5 + camera.position.z * 0.5 + fwd.z * ahead, q = (SH.extent * 2) / sun.shadow.mapSize.x;
      sun.target.position.set(Math.round(tx / q) * q, 0, Math.round(tz / q) * q);
      sun.position.set(sun.target.position.x + dirv[0] * 700, dirv[1] * 700, sun.target.position.z + dirv[2] * 700);
      sun.target.updateMatrixWorld();
      sun.castShadow = SH.on && sun.intensity > 0.05 && dirv[1] > 0.04 && !retro;
      skyCycle.update(st, rough);
      if (nowP > paintAt) { paintAt = nowP + 250; paintSky(sky, skyTop, skyHor); }
      keyDir.set(dirv[0], dirv[1], dirv[2]);
      baseHemi = 0.28 + 1.02 * st.day + 0.12 * nk;
      const lab = typeof window.__kegHour === 'number' ? 'Set' : todIdx === 0 ? 'Live' : todIdx > 0 ? TOD_NAME[todIdx] : 'Set';
      const txt = `${lab} ${hourLabel(st.hour)}`;
      if (txt !== todTxt) { todTxt = txt; if (todEl) todEl.textContent = txt; }
    }
    // lightning flicker in storms
    hemi.intensity = baseHemi + (rough > 0.3 && Math.sin(t * 0.7) > 0.995 ? 3 : 0);

    // ships: yours and every guildmate in sight bob on the same waves
    const stat = getVoyageStatus(now);
    const c = getCaptain();
    for (const [key, e] of fleet) {
      const p = poses.get(key);
      if (!p) continue;
      const g = e.obj.group;
      const bob = waveY(p.x, p.z, t, rough);
      const pitchW = (waveY(p.x + Math.sin(p.heading) * 15, p.z - Math.cos(p.heading) * 15, t, rough) - waveY(p.x - Math.sin(p.heading) * 15, p.z + Math.cos(p.heading) * 15, t, rough)) / 30;
      if (e.yaw == null) e.yaw = p.heading;
      e.yaw += wrapAngle(p.heading - e.yaw) * Math.min(1, dt * 2);
      g.position.set(p.x, (p.docked ? 0.4 : bob * 0.6) - 0.5, p.z);
      g.rotation.set(0, 0, 0);
      g.rotateY(-e.yaw);
      g.rotateX(-pitchW * 0.8);
      const wob = key === 'me' ? (stat?.wobble_deg || 0) : 0;
      g.rotateZ(Math.sin(t * 0.9 + (key === 'me' ? 0 : 1.7)) * (0.03 + rough * 0.08) + wob * (Math.PI / 180) * Math.sin(t * 0.5));
      g.updateMatrixWorld(true);
      const isHost = key === hostKey;
      let dmg, br, furl;
      if (key === 'me') {
        dmg = stat ? 1 - stat.hull / stat.hull_max : (c.hull_hp == null ? 0 : 1 - c.hull_hp / SHIPS[c.active_ship_type].hull_hp);
        br = breachCount();
        furl = hostKey === 'me' ? FURL[currentTrim()] ?? 1 : FURL.reefed; // your ship holds reefed at anchor while you're away
      } else {
        dmg = 1 - p.frac;
        br = Math.max(0, Math.min(5, Math.ceil(dmg * 5 - 0.15)));
        furl = isHost ? FURL[currentTrim()] ?? 1 : FURL[p.crew.voyage?.pace || p.crew.sail_pace] ?? 0.55;
      }
      e.obj.update(t, { windStrength: p.sailing ? w.wind.strength : 0.15, bilgeLevel: clamp(dmg, 0, 1), breachCount: br, furl, anchored: !p.sailing, hullFrac: clamp(1 - dmg, 0, 1), dark: darkK, lod: clamp(1 - (camera.position.distanceTo(g.position) - 140) / 260, 0, 1) });
      if (isHost) e.obj.wheel.rotation.z += wrapAngle(ui.wheel - e.obj.wheel.rotation.z) * Math.min(1, dt * 9);
    }

    // naval battle around your own ship
    if (combat.isLive()) combat.stepBattle(now);
    if (inBattle() && !wheelDrag && ui.wheel) {
      ui.wheel *= Math.max(0, 1 - dt * 0.7); // the wheel drifts back to centre when you let go
      if (Math.abs(ui.wheel) < 0.02) ui.wheel = 0;
      ui.steer = ui.wheel / (Math.PI * 1.5) * (Math.PI / 2);
      wheelEl.style.transform = ui.wheel ? `rotate(${ui.wheel}rad)` : '';
      combat.steer(ui.wheel / (Math.PI * 1.5));
    }
    battleLayer.update(dt, t, poses.get('me'), now, rough);

    // ocean follows the ship (snap to 4u to keep the polar grid from swimming)
    const ox = Math.round(pose.x / 4) * 4, oz = Math.round(pose.z / 4) * 4;
    ocean.position.set(ox, 0, oz);
    { const wu = ocean.userData.water;
      wu.uTime.value = t;
      wu.uSunView.value.copy(keyDir).transformDirection(camera.matrixWorldInverse);
      wu.uSunCol.value.copy(sun.color).multiplyScalar(Math.min(1, dayNow.keyI / 1.6) * (dayNow.useSun ? 1 : 1.25) * (1 - rough * 0.6)); wu.uSky.value.copy(cur.horizon); wu.uFoam.value = 0.22 + rough * 0.6; }
    const op = ocean.geometry.attributes.position, base = ocean.userData.base;
    const ac = ocean.geometry.attributes.aChop;
    for (let i = 0; i < op.count; i++) { const bx = base[i * 3], bz = base[i * 3 + 2]; op.array[i * 3 + 1] = waveY(ox + bx, oz + bz, t, rough); ac.array[i] = chopAt(ox + bx, oz + bz, t, rough); }
    op.needsUpdate = true; ac.needsUpdate = true;
    ocean.geometry.computeVertexNormals();

    // islands animate
    tickLife(t);
    for (const [, isl] of islands) isl.userData.update?.(t, camera.position);

    // beacons on the horizon (bearing true, distance clamped)
    for (const [, b] of beacons) {
      const dx = b.ev.x - pose.x, dz = b.ev.z - pose.z, d = Math.hypot(dx, dz) || 1;
      const k = Math.min(d, 4600) / d;
      b.group.position.set(pose.x + dx * k, -40, pose.z + dz * k);
      const s = d < 4600 ? 1 : 1;
      b.group.scale.setScalar(s);
      b.group.lookAt(pose.x, -40, pose.z);
      b.group.children.forEach((o) => { if (o.userData.spin) o.rotation.y += o.userData.spin * dt; });
    }

    // flotsam bob & gulls
    for (const [, o] of flots) {
      o.group.position.y = waveY(o.f.x, o.f.z, t, rough) * 0.8;
      o.group.rotation.z = Math.sin(t + o.seed) * 0.1;
      o.gulls.forEach((gg, i) => {
        const a = t * 0.5 + (i / o.gulls.length) * Math.PI * 2 + o.seed, r = 28 + i * 9;
        gg.position.set(Math.cos(a) * r, 34 + i * 6 + Math.sin(t * 2 + i) * 2, Math.sin(a) * r);
        gg.rotation.set(0, -a, 0.35);
        const fl = Math.sin(t * 9 + i) * 0.5;
        gg.userData.wings[0].rotation.z = -fl; gg.userData.wings[1].rotation.z = fl;
      });
    }

    // projectiles
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const p = projectiles[i];
      p.life += dt;
      p.vel.y -= (p.flare ? 12 : 30) * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      if (p.trail && Math.random() < 0.7) {
        const m = box(0.5, 0.5, 0.5, glow(p.trail === 'fire' ? '#ffa21a' : '#7dffd8', 0.8), p.mesh.position.x, p.mesh.position.y, p.mesh.position.z);
        scene.add(m); fx.push({ mesh: m, vel: new THREE.Vector3(0, 1, 0), life: 0, max: 0.6 });
      }
      if (p.battle) {
        const hit = battleLayer.hitTest(p.mesh.position);
        if (hit?.kegId) { combat.detonateKeg(hit.kegId); scene.remove(p.mesh); p.mesh.geometry.dispose(); projectiles.splice(i, 1); continue; }
        if (hit?.enemyId) {
          const r = combat.registerHit(hit.enemyId, p.ammo, hit.weakId);
          explosion(p.mesh.position.clone());
          if (r.ok) toast(r.cancelled ? 'Direct hit! The charge is broken!' : r.weak ? `Weak spot! ${r.dmg} damage` : `Hit! ${r.dmg} damage`);
          scene.remove(p.mesh); p.mesh.geometry.dispose(); projectiles.splice(i, 1);
          continue;
        }
      }
      const sea = waveY(p.mesh.position.x, p.mesh.position.z, t, rough);
      const done = p.flare ? p.life > 4 : p.keg ? p.life > p.fuse : p.mesh.position.y < sea;
      if (p.keg && p.mesh.position.y < sea) { p.vel.set(0, 0, 0); p.mesh.position.y = sea; }
      if (done) {
        if (p.keg) explosion(p.mesh.position);
        else if (!p.flare) { sfx.splash(); spawnSplash(p.mesh.position); }
        scene.remove(p.mesh); p.mesh.geometry.dispose();
        projectiles.splice(i, 1);
      }
    }
    for (let i = fx.length - 1; i >= 0; i--) {
      const f = fx[i];
      f.life += dt;
      if (f.vel) { f.vel.y -= 18 * dt; f.mesh.position.addScaledVector(f.vel, dt); }
      if (f.grow) f.mesh.scale.multiplyScalar(1 + f.grow * dt);
      if (f.life > f.max) { scene.remove(f.mesh); f.mesh.geometry.dispose(); fx.splice(i, 1); }
    }

    // galley cooking visuals + sizzle
    if (ui.cooking) {
      const secs = (performance.now() - ui.cooking.start) / 1000, f = FOODS[ui.cooking.id], state = cookState(ui.cooking.id, secs);
      const col = new THREE.Color(f.raw).lerp(new THREE.Color('#8a4a1e'), clamp(secs / f.cook_s, 0, 1)).lerp(new THREE.Color('#141010'), clamp((secs - f.burn_s) / 4, 0, 1));
      ui.cooking.mesh.material = mat(`#${col.getHexString()}`);
      if (ui.station === 'bilge') sfx.sizzle(true, state === 'burnt' ? 1 : state === 'cooked' ? 0.6 : 0.35);
      if (state === 'burnt' && Math.random() < 0.3) {
        const p = shipObj.stove.localToWorld(new THREE.Vector3(0, 2.4, 0));
        const m = box(0.5, 0.5, 0.5, mat('#3a3a3a', { opacity: 0.6 }), p.x, p.y, p.z); scene.add(m);
        fx.push({ mesh: m, vel: new THREE.Vector3(0, 10, 0), life: 0, max: 0.8 });
      }
    }

    // camera
    const target = stationPose(fleet.get(hostKey).yaw ?? lastPose.heading);
    if (ui.glideT < 1 && ui.glideFrom) {
      ui.glideT = Math.min(1, ui.glideT + dt / GLIDE);
      const k = ease(ui.glideT);
      camera.position.lerpVectors(ui.glideFrom.pos, target.pos, k);
      camLook.lerpVectors(ui.glideFrom.look, target.look, k);
    } else { camera.position.copy(target.pos); camLook.copy(target.look); }
    camera.lookAt(camLook);
    const fov = ui.station === 'crows_nest' ? 60 / ui.zoom : ui.station === 'bilge' ? 75 : ui.station === 'cannons' ? 52 : 62;
    if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = lerp(camera.fov, fov, Math.min(1, dt * 10)); camera.updateProjectionMatrix(); }
    sky.position.copy(camera.position);

    renderer.render(scene, camera);
  }

  // public
  function show() {
    if (ui.visible) return;
    ui.visible = true;
    resize();
    lastT = performance.now();
    raf = requestAnimationFrame(frame);
  }
  function hide() {
    ui.visible = false;
    cancelAnimationFrame(raf);
    sfx.sizzle(false);
  }
  syncFleet(Date.now());
  applyDpr();
  setStation(STATIONS.some((s) => s.id === ui.station) ? ui.station : 'helm', true);
  return { show, hide, refresh: renderPanels, setStation, destroy() { hide(); battleLayer.dispose(); ro.disconnect(); renderer.dispose(); } };
}
