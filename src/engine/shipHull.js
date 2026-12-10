// Multi-zone PBR hull liveries: upper trim band, mid planking, lower waterline/antifoul. Each set paints
// colour + bump + packed roughness/metalness (+ emissive fissures) into one 1024x512 atlas whose v axis
// runs around the hull section (port keel-up mirrored to starboard) and u runs bow to stern.
import * as THREE from 'three';
import { makePaint, mix, lighten, darken, hashStr, poly, rect, circ, ell } from './shipPaint.js';
import { paintCrestDisc } from './shipCrests.js';

const METAL = { gold: [0.92, 0.26], brass: [0.8, 0.34], iron: [0.7, 0.5], obsidian: [0.9, 0.12], silver: [0.95, 0.2], bone: [0.0, 0.62], wood: [0.05, 0.8] };

// up: upper-band ornament, mid: planking, low: lower-hull finish
export const HULL_SPEC = {
  deckhand: { up: 'rope', mid: 'planks', low: 'antifoul', metal: 'wood', medal: false },
  bilgewater: { up: 'rope', mid: 'patched', low: 'weed', metal: 'iron', medal: false },
  commodore: { up: 'filigree', mid: 'panels', low: 'antifoul', metal: 'gold', medal: true },
  crowned_regent: { up: 'filigree', mid: 'panels', low: 'verdigris', metal: 'gold', medal: true },
  old_salt: { up: 'rope', mid: 'planks', low: 'barnacles', metal: 'brass', medal: true },
  spire_laurel: { up: 'laurel', mid: 'panels', low: 'antifoul', metal: 'gold', medal: true },
  victors_spire: { up: 'battlement', mid: 'panels', low: 'antifoul', metal: 'gold', medal: true },
  nightwake: { up: 'runes', mid: 'charred', low: 'obsidian', metal: 'obsidian', medal: true, veins: true },
  keg_legend: { up: 'wisps', mid: 'ghostplank', low: 'ghostly', metal: 'silver', medal: true, veins: true },
  hushed_limpet: { up: 'scales', mid: 'planks', low: 'barnacles', metal: 'bone', medal: true },
  spiny_limpet: { up: 'thorns', mid: 'planks', low: 'barnacles', metal: 'iron', medal: true },
  inkwell_leviathan: { up: 'scales', mid: 'riveted', low: 'obsidian', metal: 'obsidian', medal: true },
  marrowgrinder: { up: 'bones', mid: 'bonework', low: 'antifoul', metal: 'bone', medal: true },
  veiled_sharkstalker: { up: 'waves', mid: 'riveted', low: 'sharkskin', metal: 'iron', medal: true },
  cinderwyrm: { up: 'scales', mid: 'charred', low: 'lava', metal: 'iron', medal: true, veins: true },
  wickfire_soul: { up: 'wisps', mid: 'charred', low: 'ghostly', metal: 'iron', medal: true, veins: true },
  ashbound_exile: { up: 'chains', mid: 'charred', low: 'ash', metal: 'iron', medal: true, veins: true },
  briar_bloom: { up: 'thorns', mid: 'panels', low: 'verdigris', metal: 'brass', medal: true },
  regal_tide: { up: 'waves', mid: 'panels', low: 'pearl', metal: 'gold', medal: true },
  aurum_firebird: { up: 'feathers', mid: 'panels', low: 'gilt', metal: 'gold', medal: true },
  saltpine_ranger: { up: 'laurel', mid: 'planks', low: 'weed', metal: 'wood', medal: true },
  coral_reef: { up: 'waves', mid: 'coral', low: 'coral', metal: 'brass', medal: true },
  midnight_corsair: { up: 'chains', mid: 'riveted', low: 'obsidian', metal: 'silver', medal: true },
  ochre_trader: { up: 'rope', mid: 'planks', low: 'antifoul', metal: 'brass', medal: true },
  lanternkeeper: { up: 'filigree', mid: 'planks', low: 'verdigris', metal: 'brass', medal: true },
  stormcaller: { up: 'waves', mid: 'riveted', low: 'sharkskin', metal: 'iron', medal: true },
  brass_clockwork: { up: 'gears', mid: 'riveted', low: 'gilt', metal: 'brass', medal: true },
  sunken_pearl: { up: 'waves', mid: 'ghostplank', low: 'pearl', metal: 'silver', medal: true },
  tidecaller: { up: 'waves', mid: 'planks', low: 'weed', metal: 'silver', medal: true },
  gallowglass: { up: 'chains', mid: 'charred', low: 'ash', metal: 'iron', medal: true },
  emerald_smuggler: { up: 'filigree', mid: 'panels', low: 'verdigris', metal: 'gold', medal: true },
  frostbite: { up: 'ice', mid: 'ice', low: 'ice', metal: 'silver', medal: true },
  keg_lords_colours: { up: 'rope', mid: 'riveted', low: 'antifoul', metal: 'iron', medal: true },
  blackchalice_pact: { up: 'thorns', mid: 'charred', low: 'obsidian', metal: 'obsidian', medal: true, veins: true },
};

const cache = new Map();
const tex = (cv, srgb) => { const t = new THREE.CanvasTexture(cv); t.flipY = false; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 4; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.userData.keep = true; return t; };

/** Paint the port half (keel at bottom row 256) in a 1024x256 session, then mirror to starboard. */
export function paintHull(setId, pal) {
  if (cache.has(setId)) return cache.get(setId);
  const sp = HULL_SPEC[setId], [mt, mr] = METAL[sp.metal];
  const W = 1024, HH = 256, Z = 85;
  const P = makePaint(256, pal, hashStr('hull' + setId), 'hull', W, HH), { c, b, e, rg, r } = P;
  const prim = pal.primaryHex, trim = pal.trimHex, glowC = pal.glowHex;
  const g3 = Z * 2, gy = (k) => k * Z;
  // ── base colour per zone
  const upperBase = mix(trim, prim, 0.35), lowBase = { antifoul: mix(prim, '#5a1a14', 0.5), obsidian: '#14101a', lava: '#1a0e0a', ash: '#2a2624', ghostly: mix(prim, '#8affd0', 0.2), sharkskin: darken(mix(prim, '#6a7a88', 0.5), 0.3), pearl: mix(prim, '#f0e8f8', 0.4), gilt: mix(prim, trim, 0.5), verdigris: mix(prim, '#2a7a64', 0.5), weed: mix(prim, '#2a4a24', 0.55), coral: mix(prim, '#f08060', 0.35), ice: '#aad0e4', barnacles: darken(prim, 0.5), ghostlyplank: prim }[sp.low] || darken(prim, 0.5);
  c.fillStyle = upperBase; c.fillRect(0, 0, W, Z);
  c.fillStyle = sp.mid === 'ghostplank' ? lighten(prim, 0.25) : sp.mid === 'ice' ? '#bcdcea' : sp.mid === 'charred' ? mix(prim, '#140c08', 0.55) : prim; c.fillRect(0, Z, W, Z);
  c.fillStyle = lowBase; c.fillRect(0, g3, W, HH - g3);
  // base roughness: wood matte, waterline wet sheen below the mid zone's lower third
  rg.fillStyle = 'rgb(0,210,0)'; rg.fillRect(0, 0, W, HH);
  const wg = rg.createLinearGradient(0, Z + Z * 0.55, 0, g3 + 18); wg.addColorStop(0, 'rgb(0,200,0)'); wg.addColorStop(1, 'rgb(0,60,0)'); rg.fillStyle = wg; rg.fillRect(0, Z + Z * 0.55, W, g3 + 18 - Z - Z * 0.55);
  // ── planking: horizontal strakes + staggered butt joints with grain flecks (bump + colour)
  const planks = (y0, y1, step, tone) => {
    for (let y = y0; y < y1; y += step) {
      b.fillStyle = 'rgba(0,0,0,0.55)'; b.fillRect(0, y, W, 2); c.fillStyle = 'rgba(0,0,0,0.30)'; c.fillRect(0, y, W, 1.6);
      for (let x = (y / step * 137) % 160; x < W; x += 120 + (r() * 60)) { b.fillStyle = 'rgba(0,0,0,0.5)'; b.fillRect(x, y, 2, step); c.fillStyle = 'rgba(0,0,0,0.26)'; c.fillRect(x, y, 1.5, step); for (let k = 0; k < 3; k++) { c.fillStyle = 'rgba(255,230,190,0.10)'; c.fillRect(x + 5 + r() * 90, y + 2 + r() * (step - 4), 20 + r() * 40, 1); } }
      c.fillStyle = `rgba(${tone},${0.05 + r() * 0.06})`; c.fillRect(0, y, W, step);
    }
  };
  const metalBand = (y, h, col = trim) => { P.f(col, rect(0, y, W, h), { h: 0.8, rough: mr, metal: mt }); P.f('rgba(255,255,255,0.18)', rect(0, y, W, 2), { h: 0.9 }); P.f('rgba(0,0,0,0.3)', rect(0, y + h - 2, W, 2), { h: 0.3 }); };
  // upper band
  const upper = {
    rope() { for (let x = 0; x < W; x += 12) P.s(darken(trim, 0.35), 3, poly([[x, 14], [x + 9, 70]], false), { h: 0.85 }); metalBand(0, 10); metalBand(Z - 12, 12); },
    filigree() { metalBand(0, 12); metalBand(Z - 14, 14); for (let x = 0; x < W; x += 56) { P.s(trim, 4, (g) => { g.moveTo(x, 54); g.bezierCurveTo(x + 8, 22, x + 38, 22, x + 28, 46); g.bezierCurveTo(x + 22, 62, x + 6, 56, x + 14, 44); }, { h: 0.9, rough: mr, metal: mt }); P.f(trim, circ(x + 42, 40, 3.4), { h: 1, metal: mt, rough: mr }); } },
    laurel() { metalBand(0, 10); for (let x = 0; x < W; x += 22) { P.f(x % 44 ? '#7aa84a' : '#4a7a3a', ell(x + 10, 44 + (x % 44 ? 4 : -4), 12, 5, x % 44 ? 0.5 : -0.5), { h: 0.7 }); } P.s(trim, 3, poly([[0, 44], [W, 44]], false), { h: 0.9, metal: mt, rough: mr }); metalBand(Z - 10, 10); },
    battlement() { metalBand(Z - 14, 14); for (let x = 0; x < W; x += 40) P.f(trim, rect(x + 4, 22, 24, 48), { h: 0.9, metal: mt, rough: mr }); },
    runes() { metalBand(0, 8); for (let x = 0; x < W; x += 46) { const i = (x / 46) | 0; P.s(glowC, 4, (g) => { g.moveTo(x + 8, 24); g.lineTo(x + 8, 66); if (i % 3) { g.moveTo(x + 8, 34); g.lineTo(x + 28, 24); } if (i % 2) { g.moveTo(x + 8, 52); g.lineTo(x + 28, 62); } }, { glow: glowC, gw: 6, h: 0.7 }); } },
    wisps() { for (let x = 0; x < W; x += 34) P.s('rgba(220,255,240,0.55)', 5, (g) => { g.moveTo(x, 80); g.quadraticCurveTo(x + 10, 40 + (x % 3) * 8, x + 24, 10); }, { glow: glowC, gw: 7, h: 0.4 }); metalBand(0, 8, mix(trim, '#fff', 0.2)); },
    scales() { for (let y = 0; y < Z; y += 14) for (let x = (y / 14) % 2 ? 14 : 0; x < W; x += 28) P.s(darken(trim, 0.25), 2.4, (g) => g.arc(x, y + 4, 14, 0.15, Math.PI - 0.15), { h: 0.8 }); metalBand(Z - 10, 10); },
    thorns() { metalBand(Z - 12, 12); for (let x = 0; x < W; x += 30) P.f(darken(trim, 0.3), poly([[x, Z - 12], [x + 22, Z - 12], [x + 11, 14 + (x % 60 ? 6 : 0)]]), { h: 0.95, metal: mt * 0.7, rough: mr }); },
    bones() { for (let x = 0; x < W; x += 38) { P.f('#e6dcc4', ell(x + 8, 22, 9, 8), { h: 0.8 }); P.f('#e6dcc4', rect(x + 2, 28, 14, 36), { h: 0.6 }); P.f('#2a2218', circ(x + 8, 22, 3), { h: -0.4 }); } metalBand(Z - 8, 8, '#a8987a'); },
    waves() { for (let k = 0; k < 4; k++) P.s(trim, 4, (g) => { for (let x = 0; x <= W; x += 6) g.lineTo(x, 22 + k * 15 + Math.sin(x * 0.07 + k * 1.2) * 8); }, { h: 0.7 - k * 0.1, metal: mt, rough: mr }); metalBand(0, 7); },
    chains() { for (let x = 0; x < W; x += 28) { P.s('#34302c', 5, ell(x + 14, 46, 12, 7), { h: 0.9, metal: 0.8, rough: 0.5 }); P.s(trim, 1.8, ell(x + 14, 46, 12, 7), { h: 1 }); } metalBand(0, 8, '#4a4642'); metalBand(Z - 8, 8, '#4a4642'); },
    feathers() { for (let x = 0; x < W; x += 24) for (let k = 0; k < 2; k++) P.f(k ? trim : lighten(trim, 0.25), (g) => { g.moveTo(x + k * 12, 6 + k * 24); g.quadraticCurveTo(x + k * 12 + 14, 30 + k * 24, x + k * 12, 56 + k * 18); g.quadraticCurveTo(x + k * 12 - 14, 30 + k * 24, x + k * 12, 6 + k * 24); }, { h: 0.6 + k * 0.2, metal: mt, rough: mr, glow: k ? null : darken(glowC, 0.82) }); },
    gears() { metalBand(0, 8); for (let x = 20; x < W; x += 74) { const rr = 24 + (x % 3) * 4; P.f(x % 148 ? darken(trim, 0.1) : trim, (g) => { for (let i = 0; i < 20; i++) { const a = (i / 20) * Math.PI * 2, q = i % 2 ? rr - 6 : rr; g.lineTo(x + Math.cos(a) * q, 48 + Math.sin(a) * q * 0.9); } g.closePath(); }, { h: 0.9, metal: mt, rough: mr }); P.f('#201408', circ(x, 48, 6), { h: -0.6 }); } },
    ice() { metalBand(Z - 8, 8, '#e8f6ff'); for (let x = 0; x < W; x += 20) P.f('rgba(230,248,255,0.85)', poly([[x, 0], [x + 14, 0], [x + 7, 24 + ((x * 7) % 46)]]), { h: 0.9, glow: darken(glowC, 0.8), rough: 0.1 }); },
  };
  (upper[sp.up] || upper.rope)();
  // mid zone
  const mid = {
    planks() { planks(Z + 4, g3 - 2, 14, '40,26,10'); },
    patched() { planks(Z + 4, g3 - 2, 14, '40,26,10'); for (let i = 0; i < 9; i++) { const x = r() * (W - 90), y = Z + 8 + r() * 40, w = 50 + r() * 50, h = 24 + r() * 24; P.f(['#5a4a2a', '#3a3a30', '#6a5a3a'][i % 3], rect(x, y, w, h), { h: 0.6 }); P.s('#c8b890', 2, (g) => { g.setLineDash([5, 4]); g.rect(x + 3, y + 3, w - 6, h - 6); }, { h: 0.8 }); } },
    panels() { planks(Z + 4, g3 - 2, 28, '30,20,8'); for (let x = 10; x < W; x += 90) { P.s(trim, 4, rect(x, Z + 8, 78, 62), { h: 0.9, metal: mt, rough: mr }); P.s(darken(trim, 0.4), 2, rect(x + 6, Z + 14, 66, 50), { h: 0.4 }); } },
    riveted() { for (let x = 0; x < W; x += 82) { P.f(mix(prim, '#222', 0.3 + ((x / 82) % 2) * 0.1), rect(x, Z + 2, 80, Z - 4), { h: 0.45, metal: mt * 0.5, rough: 0.5 }); for (let k = 0; k < 4; k++) for (const yy of [Z + 10, g3 - 10]) P.f(lighten(prim, 0.4), circ(x + 10 + k * 20, yy, 3), { h: 1, metal: 0.9, rough: 0.3 }); } },
    charred() { planks(Z + 4, g3 - 2, 14, '0,0,0'); for (let i = 0; i < 60; i++) P.f('rgba(0,0,0,0.35)', ell(r() * W, Z + r() * Z, 20 + r() * 50, 4 + r() * 12), { h: -0.1 }); },
    ghostplank() { planks(Z + 4, g3 - 2, 14, '200,255,240'); c.fillStyle = 'rgba(180,255,235,0.14)'; c.fillRect(0, Z, W, Z); },
    bonework() { planks(Z + 4, g3 - 2, 14, '40,30,18'); for (let x = 20; x < W; x += 70) { P.s('#e6dcc4', 7, poly([[x, Z + 6], [x + 20, g3 - 8]], false), { h: 0.9 }); P.f('#e6dcc4', circ(x, Z + 6, 7), { h: 0.9 }); P.f('#e6dcc4', circ(x + 20, g3 - 8, 7), { h: 0.9 }); } },
    coral() { planks(Z + 4, g3 - 2, 14, '60,20,10'); for (let i = 0; i < 40; i++) { const x = r() * W, y = Z + 10 + r() * (Z - 12); P.f(['#f08060', '#f4c0a8', '#e8508a'][i % 3], poly([[x, y], [x + 5, y - 14 - r() * 14], [x + 10, y]]), { h: 0.8 }); } },
    ice() { for (let i = 0; i < 70; i++) { const x = r() * W, y = Z + r() * Z; P.s('rgba(235,250,255,0.6)', 2, poly([[x, y], [x + (r() - 0.5) * 80, y + (r() - 0.5) * 40]], false), { h: 0.4 }); } c.fillStyle = 'rgba(220,245,255,0.2)'; c.fillRect(0, Z, W, Z); },
  };
  (mid[sp.mid] || mid.planks)();
  // gun-port line on the mid zone: shuttered ports with metal rims
  for (let x = 40; x < W - 40; x += 92) { P.f('rgba(10,6,4,0.78)', rect(x, Z + 30, 32, 24), { h: -0.7 }); P.s(trim, 3, rect(x - 1, Z + 29, 34, 26), { h: 0.9, metal: mt, rough: mr }); }
  // medallion: this set's own heraldic crest, one on each flank amidships
  if (sp.medal) { const d = paintCrestDisc(setId, pal, 256); c.drawImage(d.cv, 440, Z + 2, 80, 80); e.drawImage(d.ev, 440, Z + 2, 80, 80); b.save(); b.beginPath(); b.arc(480, Z + 42, 40, 0, 7); b.fillStyle = 'rgb(210,210,210)'; b.fill(); b.restore(); rg.save(); rg.beginPath(); rg.arc(480, Z + 42, 40, 0, 7); rg.fillStyle = `rgb(0,${Math.round(mr * 255)},${Math.round(mt * 255 * 0.8)})`; rg.fill(); rg.restore(); }
  // waterline boot-stripe in trim
  P.f(darken(trim, 0.15), rect(0, g3 - 14, W, 8), { h: 0.55, rough: 0.3, metal: mt * 0.7 });
  // lower zone
  const low = {
    antifoul() { for (let i = 0; i < 90; i++) P.f('rgba(120,20,16,0.18)', ell(r() * W, g3 + r() * 70, 30 + r() * 60, 5 + r() * 10), { h: -0.1 }); planks(g3 + 2, HH, 18, '0,0,0'); },
    barnacles() { for (let i = 0; i < 700; i++) { const x = r() * W, y = g3 - 6 + Math.pow(r(), 0.7) * (HH - g3 + 6), s = 2 + r() * 5; P.f(r() > 0.5 ? '#c8c4a8' : '#9a9680', circ(x, y, s), { h: 0.85, rough: 0.9 }); P.f('#2a2a22', circ(x, y, s * 0.35), { h: -0.5 }); } },
    weed() { for (let i = 0; i < 160; i++) { const x = r() * W, y = g3 + r() * 20; P.s(r() > 0.5 ? '#2f6a2c' : '#4a8a3a', 3, (g) => { g.moveTo(x, y); g.quadraticCurveTo(x + 8, y + 22, x - 4, y + 40 + r() * 20); }, { h: 0.4 }); } planks(g3 + 2, HH, 18, '0,30,0'); },
    verdigris() { for (let i = 0; i < 160; i++) P.f(`rgba(70,200,170,${0.1 + r() * 0.2})`, ell(r() * W, g3 + r() * 70, 8 + r() * 40, 3 + r() * 8), { h: 0.3 }); planks(g3 + 2, HH, 18, '0,20,16'); },
    obsidian() { for (let i = 0; i < 40; i++) { const x = r() * W; P.s('rgba(150,120,220,0.25)', 2, poly([[x, g3], [x + (r() - 0.5) * 90, HH]], false), { h: 0.6 }); } P.f('rgba(0,0,0,0)', rect(0, g3, W, 2), {}); rg.fillStyle = `rgb(0,40,${Math.round(mt * 255)})`; rg.fillRect(0, g3 + 4, W, HH - g3); },
    lava() { for (let i = 0; i < 70; i++) { const x = r() * W, y = g3 + r() * 70; P.s('#ff6a1a', 4, (g) => { g.moveTo(x, y); for (let k = 0; k < 5; k++) g.lineTo(x + (r() - 0.5) * 70, y + (r() - 0.2) * 40); }, { glow: '#ff6a1a', gw: 4, h: -0.4 }); } for (let i = 0; i < 120; i++) P.f('rgba(10,4,2,0.5)', poly([[r() * W, g3 + r() * 80], [r() * W, g3 + r() * 80], [r() * W, g3 + r() * 80]]), { h: 0.5 }); },
    ash() { for (let i = 0; i < 160; i++) P.f(`rgba(${r() > 0.5 ? '10,8,8' : '150,146,142'},0.25)`, ell(r() * W, g3 + r() * 80, 10 + r() * 40, 3 + r() * 6), { h: 0.2 }); planks(g3 + 2, HH, 18, '0,0,0'); },
    ghostly() { for (let i = 0; i < 60; i++) P.s('rgba(200,255,235,0.35)', 3, (g) => { const x = r() * W; g.moveTo(x, g3 + 70); g.quadraticCurveTo(x + 20, g3 + 40, x - 10, g3); }, { glow: glowC, gw: 5, h: 0.2 }); planks(g3 + 2, HH, 18, '180,255,230'); },
    sharkskin() { for (let y = g3; y < HH; y += 6) for (let x = (y / 6) % 2 ? 3 : 0; x < W; x += 6) P.s('rgba(0,0,0,0.25)', 1.2, (g) => g.arc(x, y, 3, 0, Math.PI), { h: 0.55 }); },
    pearl() { for (let i = 0; i < 180; i++) { const x = r() * W, y = g3 + r() * 80, hue = ['#ffd8f0', '#d8f4ff', '#fff4d0'][i % 3]; P.f(hue, circ(x, y, 3 + r() * 6), { h: 0.7, rough: 0.12, metal: 0.4 }); } rg.fillStyle = 'rgb(0,35,60)'; rg.fillRect(0, g3 + 4, W, HH - g3); },
    gilt() { for (let y = g3 + 6; y < HH; y += 20) { P.s(trim, 4, (g) => { for (let x = 0; x <= W; x += 8) g.lineTo(x, y + Math.sin(x * 0.05) * 5); }, { h: 0.8, metal: mt, rough: mr }); } },
    coral() { for (let i = 0; i < 300; i++) { const x = r() * W, y = g3 + r() * 80; P.f(['#f08060', '#f4c0a8', '#e8508a', '#f0a030'][i % 4], star5(x, y, 3 + r() * 6), { h: 0.85 }); } },
    ice() { for (let i = 0; i < 80; i++) P.f('rgba(235,250,255,0.7)', poly([[r() * W, g3 + r() * 70], [r() * W, g3 + r() * 70], [r() * W, g3 + r() * 70]]), { h: 0.8, rough: 0.1, glow: darken(glowC, 0.85) }); },
  };
  function star5(x, y, s) { return poly([[x, y - s], [x + s * 0.6, y - s * 0.2], [x + s, y + s], [x, y + s * 0.4], [x - s, y + s], [x - s * 0.6, y - s * 0.2]]); }
  (low[sp.low] || low.antifoul)();
  // glowing fissures / veins (pulsed by material emissiveIntensity)
  if (sp.veins) for (let i = 0; i < 46; i++) { const x = r() * W, y = Z + 10 + r() * (HH - Z - 20); P.s(glowC, 3 + r() * 2, (g) => { g.moveTo(x, y); for (let k = 0; k < 6; k++) g.lineTo(x + (k + 1) * (10 + r() * 14) * (r() > 0.2 ? 1 : -1), y + (r() - 0.5) * 30); }, { glow: glowC, gw: 5, h: -0.5 }); }
  // wet-wood grime near the waterline + salt streaks at the rail
  P.stain(W / 2, g3 - 10, 600, 0.12);
  // mirror the port half onto starboard (canvas rows HH..2HH), keel at the shared seam
  const mk = (src, srgb, small) => { const w = src.width, h = src.height; const cv = document.createElement('canvas'); cv.width = w; cv.height = h * 2; const g = cv.getContext('2d'); g.drawImage(src, 0, 0); g.save(); g.translate(0, h * 2); g.scale(1, -1); g.drawImage(src, 0, 0); g.restore(); return tex(cv, srgb); };
  const mk2 = (src, srgb) => { const half = document.createElement('canvas'); half.width = W / 2; half.height = HH; half.getContext('2d').drawImage(src, 0, 0, W / 2, HH); return mk(half, srgb, true); };
  const out = { map: mk(P.cv, true), bump: mk2(P.bv, false), rough: mk2(P.rv, false), emissive: mk2(P.ev, true), veins: !!sp.veins };
  cache.set(setId, out);
  return out;
}
