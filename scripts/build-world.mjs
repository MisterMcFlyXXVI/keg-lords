// Generates src/data/worldMap.json deterministically.
// Run: node scripts/build-world.mjs   (the JSON is committed; this script just makes it reproducible)
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { makeDesigner } from './island-designs.mjs';

const CELL = 1000;
const N = 26;
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const TAU = Math.PI * 2;

function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const slug = (s) => s.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
const cellOf = (g) => { const [L, n] = g.split('-'); return { col: LETTERS.indexOf(L), row: Number(n) - 1 }; };
const gridName = (col, row) => `${LETTERS[col]}-${row + 1}`;
const r1 = (v) => Math.round(v);
// Heading convention shared with the game: 0 = north (-z), clockwise; dx = sin(h)*r, dz = -cos(h)*r
const polar = (h, r) => [Math.sin(h) * r, -Math.cos(h) * r];

// ───────────────────────────── Regions ─────────────────────────────
const REGIONS = {
  rimeglass_reach: {
    sky: { top: '#7fb4d8', horizon: '#e4f1f7', fog: '#cfe3ec', water_deep: '#14587a', water_shallow: '#7fe0e6', sun: '#f4fbff', ambient: '#bcd6e4' },
    name: 'The Rimeglass Reach', quadrant: 'NE', bounds: { col: [19, 25], row: [0, 7] },
    chart_tint: 'rgba(150, 205, 235, 0.22)', label_color: '#2c5a74',
    palette: { sand: '#e9f1f5', grass: '#cfe0e6', foliage: '#6f8f90', rock: '#7d8a94', shallows: '#9fe6ee', deep: '#1b6a8e', accent: '#8fe9ff', ice: '#9fd3e6', snow: '#f3f8fb' },
  },
  jadewater_shallows: {
    sky: { top: '#3f9fd8', horizon: '#bfe8ef', fog: '#b4e1e6', water_deep: '#13708a', water_shallow: '#3fd0c0', sun: '#fff3d0', ambient: '#9fd6e0' },
    name: 'Shores of Bounty', quadrant: 'NW', bounds: { col: [0, 12], row: [0, 12] },
    chart_tint: 'rgba(54, 186, 182, 0.17)', label_color: '#1f5f5c',
    palette: { sand: '#eadcae', grass: '#86c48c', foliage: '#3e9a62', rock: '#a99f8a', shallows: '#5fd6c8', deep: '#1d6f8a', accent: '#f2c84b' },
  },
  mossback_isles: {
    sky: { top: '#4f8fb0', horizon: '#cfe3c0', fog: '#b9d1ac', water_deep: '#145a58', water_shallow: '#4fb88f', sun: '#ffeec0', ambient: '#a9c79a' },
    name: 'The Elder Isles', quadrant: 'SW', bounds: { col: [0, 12], row: [13, 25] },
    chart_tint: 'rgba(62, 132, 74, 0.17)', label_color: '#2c4f2a',
    palette: { sand: '#d8c99c', grass: '#5d8c48', foliage: '#2d5c33', rock: '#7b7f6c', shallows: '#69c3a1', deep: '#1c5859', accent: '#b9d36a' },
  },
  ochre_wilds: {
    sky: { top: '#5d7890', horizon: '#d9c9a4', fog: '#bfb49a', water_deep: '#24485c', water_shallow: '#6aa3a0', sun: '#ffe2b0', ambient: '#a8a08a' },
    name: 'The Wilds', quadrant: 'NE', bounds: { col: [13, 25], row: [0, 12] },
    chart_tint: 'rgba(132, 118, 92, 0.19)', label_color: '#4a4031',
    palette: { sand: '#d5bb82', grass: '#999858', foliage: '#5b683a', rock: '#6c7680', shallows: '#80b2ae', deep: '#2b4e62', accent: '#d08a2e' },
  },
  cinder_reach: {
    sky: { top: '#3a2a2e', horizon: '#a0583a', fog: '#6e4a3e', water_deep: '#2a2422', water_shallow: '#6a6a60', sun: '#ffb070', ambient: '#8a5a48' },
    name: 'The Cinder Roar', quadrant: 'SE', bounds: { col: [13, 25], row: [13, 25] },
    chart_tint: 'rgba(150, 58, 36, 0.17)', label_color: '#5a1d10',
    palette: { sand: '#4a403a', grass: '#6a5a3a', foliage: '#3c3a2a', rock: '#3a3230', shallows: '#8a9a96', deep: '#3a2f2c', accent: '#ff5a1f', lava: '#ff5a1f', ash: '#8a8480' },
  },
};
const regionAt = (col, row) => (col >= 19 && row <= 7 ? 'rimeglass_reach' : col < 13 ? (row < 13 ? 'jadewater_shallows' : 'mossback_isles') : (row < 13 ? 'ochre_wilds' : 'cinder_reach'));

// ───────────────────────────── Shape archetypes ─────────────────────────────
function blob(rnd, R, { elong = 1, rot = 0, pts = 22, wobble = 1 } = {}) {
  const p1 = rnd() * TAU, p2 = rnd() * TAU, p3 = rnd() * TAU;
  const out = [];
  for (let i = 0; i < pts; i++) {
    const t = (i / pts) * TAU;
    const r = R * (1 + wobble * (0.16 * Math.sin(2 * t + p1) + 0.09 * Math.sin(3 * t + p2) + 0.05 * Math.sin(5 * t + p3))) / (1 + 0.3 * wobble);
    let [x, z] = polar(t, r);
    x /= elong; // elongate along z by squashing x, so the shape always stays within radius R
    const c = Math.cos(rot), s = Math.sin(rot);
    out.push([r1(x * c - z * s), r1(x * s + z * c)]);
  }
  return out;
}
// Crescent / horseshoe: a thick arc of land with an opening facing `openHeading`.
function crescent(rnd, R, openHeading, { gap = 0.5, inner = 0.55, innerShift = 0.22, pts = 26 } = {}) {
  const out = [];
  const half = Math.floor(pts / 2);
  const a0 = openHeading + gap, a1 = openHeading + TAU - gap;
  for (let i = 0; i <= half; i++) {
    const t = a0 + (a1 - a0) * (i / half);
    const r = R * (0.95 + 0.08 * Math.sin(t * 3 + rnd()));
    out.push(polar(t, r));
  }
  const [cx, cz] = polar(openHeading, R * innerShift);
  const b0 = openHeading + TAU - gap * 1.25, b1 = openHeading + gap * 1.25;
  for (let i = 0; i <= half; i++) {
    const t = b0 + (b1 - b0) * (i / half);
    const [x, z] = polar(t, R * inner * (0.96 + 0.06 * rnd()));
    out.push([x + cx, z + cz]);
  }
  return out.map(([x, z]) => [r1(x), r1(z)]);
}
function twinLobe(rnd, R, rot) {
  const out = [];
  for (let i = 0; i < 26; i++) {
    const t = (i / 26) * TAU;
    const r = R * (0.5 + 0.5 * Math.abs(Math.cos(t - rot))) * (0.94 + 0.1 * rnd());
    out.push(polar(t, r).map(r1));
  }
  return out;
}
function octagon(R) {
  return Array.from({ length: 8 }, (_, i) => polar((i / 8) * TAU + Math.PI / 8, R).map(r1));
}
// L-shaped headland with a south-east sand spit (Daggerfang style).
function lShape(R) {
  const pts = [[-0.8, -0.8], [-0.1, -0.8], [-0.05, -0.15], [0.9, -0.15], [0.9, 0.45], [-0.05, 0.5], [-0.05, 0.85], [-0.8, 0.85]];
  return pts.map(([x, z]) => [r1(x * R), r1(z * R)]);
}
// Squared island footprint for naval sea forts: four bevelled corners.
function squareIsle(R) {
  const pts = [[-1, -0.62], [-0.62, -1], [0.62, -1], [1, -0.62], [1, 0.62], [0.62, 1], [-0.62, 1], [-1, 0.62]];
  return pts.map(([x, z]) => [r1(x * R), r1(z * R)]);
}

// ───────────────────────────── Location table (original names, fixed grid squares) ─────────────────────────────
// [grid, id|null, name, type, archetype?]
const TABLE = [
  // Central crew hideout & special landmarks
  ['K-11', 'guild_arena_k11', 'The Glorious Sea Dog Tavern', 'guild_hideout', 'crescent_haven'],
  ['I-12', 'blackchalice_keep', 'The Reaper\'s Chalice Hideout', 'landmark', 'chalice'],
  ['L-14', null, 'The Broken Crown Bastion', 'landmark', 'ruined_sea_fort'],
  ['K-9', 'uncharted_k9', 'Uncharted Islet (K-9)', 'uncharted', 'memorial'],
  // Outposts
  ['D-10', 'port_halyard', 'Gilded Sands Outpost', 'outpost', 'gilded_sands'], ['F-7', 'tallow_harbor', 'Sanctuary Cove', 'outpost', 'sanctuary_cove'],
  ['J-18', 'brasswick_landing', 'Plunderer\'s Outpost', 'outpost', 'plunderers_peak'],
  // The Rimeglass Reach (ice region, built island by island)
  ['U-4', 'frostgate_anchorage', 'Frostgate Anchorage', 'outpost', 'frostgate'],
  ['Q-17', 'saltmarrow_port', 'Elder Spire Outpost', 'outpost', 'twin_spires_outpost'], ['R-8', 'grimtide_haven', 'Galleon\'s Rest', 'outpost', 'galleon_perch'],
  ['M-8', 'lanternmoor', 'Daggerfang Outpost', 'outpost', 'daggerfang_ridge'],
  ['V-17', 'ember_quay', 'Morrow\'s Crest Outpost', 'outpost', 'basalt_island'],
  // Seaposts
  ['B-7', null, 'The Barrel & Bell', 'seapost'], ['H-10', null, 'Gully\'s Goods', 'seapost'], ['F-17', null, 'Fathom Supply', 'seapost'],
  ['L-15', null, 'The Driftwood Exchange', 'seapost'], ['S-10', null, 'Quartermaster\'s Rest', 'seapost'], ['O-4', null, 'The Salted Ledger', 'seapost'],
  ['Y-12', null, 'Bilgewick\'s Wares', 'seapost'], ['U-20', null, 'Cinderbark Traders', 'seapost'],
  // Skeleton forts
  ['C-6', null, 'Fort Gallowmere', 'fort', 'fort_hill'], ['I-8', null, 'Ironjaw Keep', 'fort', 'fort_hill'], ['E-14', null, 'Blackpowder Redoubt', 'fort', 'fort_hill'],
  ['H-17', null, 'Gravelmaw Hold', 'fort', 'fort_hill'], ['O-17', null, 'Hookhand Keep', 'fort', 'fort_hill'], ['P-9', null, 'Fort Rattlebones', 'fort', 'fort_hill'],
  ['L-6', null, 'Stormwatch Keep', 'fort', 'fort_hill'], ['P-5', null, 'Fort Tallowskull', 'fort', 'fort_hill'], ['Z-11', null, 'Ashfang Citadel', 'fort', 'fort_hill'],
  // Phantom sea forts
  ['J-6', null, 'Brinewatch Bastion', 'sea_fort', 'sea_platform'], ['B-11', null, 'Greywake Bastion', 'sea_fort', 'sea_platform'], ['A-21', null, 'Mournwater Bastion', 'sea_fort', 'sea_platform'],
  ['F-21', null, 'Gloamtide Bastion', 'sea_fort', 'sea_platform'], ['S-6', null, 'Drowned Crown Bastion', 'sea_fort', 'sea_platform'], ['P-14', null, 'Lantern Rock Bastion', 'sea_fort', 'sea_platform'],
  // Large islands
  ['F-3', 'gullwing_bay', 'Crescent Lagoon', 'large_island', 'crescent_harbor'],
  ['C-4', 'saltpine_isle', 'Wanderers\' Refuge', 'large_island', 'three_lobed'],
  ['G-10', 'parrots_perch', 'Cannonball Cove', 'large_island', 'twin_headland'],
  ['H-6', 'ivory_bluffs', 'Old Faithful Isle', 'large_island', 'terraced_isle'],
  ['B-9', 'horseshoe_key', 'Smuggler\'s Bay', 'large_island', 'deep_cove'],
  ['B-13', null, 'Windlass Point', 'large_island', 'promontory'],
  ['F-12', null, 'Mosswood Isle', 'large_island', 'mossy_peak'],
  ['E-17', 'fernback_island', 'Lookout Point', 'large_island', 'twin'],
  ['G-16', 'cleavers_gorge', 'Cutlass Canyon', 'large_island', 'split_canyon'],
  ['H-19', null, 'The Four Sisters', 'large_island', 'four_islet_ring'],
  ['L-20', 'ringwater_atoll', 'Smugglers\' Haven', 'large_island', 'ring'],
  ['K-16', 'old_tortoise', 'Shark Bait Cove', 'large_island', 'isthmus'],
  ['M-16', 'archstone_hollow', 'Crooked Hollow', 'large_island', 'hollow_hill'],
  ['P-19', 'sulfur_spine', 'Devil\'s Thirst', 'large_island', 'volcano_ridge'],
  ['M-10', 'wreckers_strand', 'Wreckage Bay', 'large_island', 'wreck_bay'],
  ['O-11', 'copperhead_isle', 'Cursed Hollow', 'large_island', 'ringed_basin'],
  ['R-12', 'leviathans_rest', 'Kraken\'s Fall', 'large_island', 'ribcage'],
  ['Q-3', 'cutthroat_ridge', 'Black Water Ridge', 'large_island', 'basalt_spine'],
  ['P-7', 'thornwater_isle', 'Fetcher\'s Rest', 'large_island', 'dark_crag'],
  ['M-4', 'rumblecrag', 'Marauder\'s Arch', 'large_island', 'cliff_arch'],
  ['V-12', 'hangmans_hook', 'The Sunken Grove', 'large_island', 'sunken_grove'],
  ['Y-16', null, 'Duskfire Isle', 'large_island', 'volcano'],
  ['W-14', 'charwood_peninsula', 'Old Grumbler Isle', 'large_island', 'volcano_ridge'],
  ['W-21', null, 'Obsidian Throat', 'large_island', 'volcano'],
  ['V-23', null, 'Brimfire Caldera', 'large_island', 'volcano'],
  // Small islands
  ...[
    ['D-5', 'Gull Rock Cay'], ['G-8', 'Biscuit Isle'], ['D-8', 'Tumbledown Cay'], ['H-9', 'Parley Rock'], ['H-11', 'Lantern Key'],
    ['G-5', 'Crabclaw Cay'], ['G-3', 'Pelican Spit'], ['I-4', 'Grog Isle'], ['D-12', 'Driftwood Key'], ['C-11', 'Starfish Shoal'],
    ['K-14', 'Marooner\'s Cay'], ['I-14', 'Coconut Cay'], ['I-16', 'Splinter Isle'], ['I-20', 'Hermit\'s Knob'], ['L-17', 'Shellback Isle'],
    ['M-18', 'Bosun\'s Whistle'], ['N-19', 'Bramble Key'], ['O-15', 'Dead Man\'s Thumb'], ['R-5', 'Sabre Isle'], ['O-3', 'Scupper Cay'],
    ['N-6', 'Kettle Rock'], ['O-9', 'Doubloon Cay'], ['S-11', 'Squall Isle'], ['X-11', 'Gallows Cay'], ['X-18', 'Sootfall Islet'],
    ['U-14', 'Ember Cay'], ['Y-13', 'Ashfall Key'], ['U-16', 'Blackglass Islet'], ['Z-18', 'Sizzling Shoal'], ['Y-20', 'Clinker Cay'],
    ['U-21', 'Smolder Rock'],
  ].map(([g, n]) => [g, null, n, 'small_island']),
  // Sunken shrines & treasuries
  ['H-5', null, 'Shrine of Pearls', 'sunken_shrine'], ['D-14', null, 'Shrine of Echoes', 'sunken_shrine'],
  ['N-20', null, 'Shrine of the Tidecaller', 'sunken_shrine'], ['G-18', null, 'Shrine of Lost Bells', 'sunken_shrine'],
  ['Q-5', null, 'Shrine of the Hungry Deep', 'sunken_shrine'], ['N-12', null, 'Shrine of Drowned Lanterns', 'sunken_shrine'],
  ['D-3', null, 'Treasury of the Coral King', 'sunken_treasury'], ['H-15', null, 'Treasury of Forgotten Kings', 'sunken_treasury'],
  ['L-3', null, 'Treasury of the Wild Tide', 'sunken_treasury'],
];

const ICONS = {
  guild_hideout: 'twin_spire_arch', landmark: 'landmark', uncharted: 'memorial',
  outpost: 'outpost_anchor', seapost: 'seapost_barrel', fort: 'skull_battlement', sea_fort: 'green_lantern_tower',
  sunken_shrine: 'shrine_shell', sunken_treasury: 'sunken_treasury', large_island: 'island', small_island: 'islet',
};
const LANDMARK_ICONS = { chalice: 'dark_chalice', ruined_sea_fort: 'ruined_sea_fort' };
const SIZE = { large_island: [370, 430], small_island: [165, 235], outpost: [290, 330], seapost: [80, 95], fort: [200, 235],
  sea_fort: [95, 115], sunken_shrine: [110, 130], sunken_treasury: [140, 160] };

// Decorations live in open water; the generator refuses to build if any location sits inside one.
const DECORATIONS = [
  { type: 'compass_rose', grid: 'C-22', radius_cells: 1 },
  { type: 'kraken_sketch', grid: 'X-3', radius_cells: 1 },
  { type: 'sea_serpent_sketch', grid: 'X-25', radius_cells: 0 },
  { type: 'sea_serpent_sketch', grid: 'B-25', radius_cells: 0, mirror: true },
];

// World events reference location TYPES; their display names live here, not in JS.
const WORLD_EVENTS = [
  { id: 'ghostfire_fort', name: 'Ghostfire over the Fort', target_types: ['fort'], reward_hint: 'Warden\'s skull & vault key', icon: 'skull_cloud', beacon: 'skull_cloud' },
  { id: 'bastion_lit', name: 'The Bastion Lanterns Burn', target_types: ['sea_fort'], reward_hint: 'Bastion Lord\'s skull', icon: 'green_lantern', beacon: 'lantern_column' },
  { id: 'phantom_armada', name: 'Phantom Armada', target_types: ['large_island', 'small_island'], offset: true, reward_hint: 'Ghostly ballast chests', icon: 'ghost_ship', beacon: 'spectral_head', sky_lord: 'sky_lord_ashmaw' },
  { id: 'leviathan_stirring', name: 'The Leviathan Stirs', target_types: ['small_island'], offset: true, reward_hint: 'Leviathan ink & megalodon tooth', icon: 'tentacle', beacon: 'whirl_column' },
  { id: 'golden_convoy', name: 'Golden Convoy', target_types: ['outpost'], reward_hint: 'Escort a silk & spice flotilla', icon: 'convoy', beacon: 'galleon_cloud' },
  { id: 'ashen_reckoning', name: 'The Ashen Reckoning', target_types: ['large_island'], target_regions: ['cinder_reach'], reward_hint: 'Ashen strongboxes & cinderwyrm scales', icon: 'skull_cloud', beacon: 'ashen_tornado' },
];

// ───────────────────────────── Blueprints ─────────────────────────────
function pickFeatures(rnd, list, n) {
  const pool = [...list]; const out = [];
  while (out.length < n && pool.length) out.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0]);
  return out;
}
function innerPoint(rnd, R, f = 0.45) { const [x, z] = polar(rnd() * TAU, R * f * Math.sqrt(rnd())); return [r1(x), r1(z)]; }
function feature(type, dx, dz, heading = 0, extra = {}) { return { type, dx: r1(dx), dz: r1(dz), heading: +heading.toFixed(3), ...extra }; }
function peak(dx, dz, height, radius) { return { dx: r1(dx), dz: r1(dz), height: r1(height), radius: r1(radius) }; }

// Design kind per location (scripts/island-designs.mjs). Everything not listed keeps its hand-traced archetype.
// Status rule (Pheylan): outposts are the only settled harbours (2 per region, 1 each in Cinder Roar and the Rimeglass Reach),
// plus forts and seaposts; every other island is wild.
const DESIGN = {
  // Jadewater Shallows
  'F-3': 'horseshoe_lagoon', 'C-4': 'ruin_hill', 'M-4': 'stack_arch', 'H-6': 'cave_dome', 'G-10': 'wreck_cove', 'M-10': 'wreck_cove', 'B-9': 'gorge', 'F-12': 'cave_dome', 'B-13': 'spire_crag',
  'D-5': 'sandbar_chain', 'G-8': 'atoll', 'D-8': 'stack_arch', 'H-9': 'spire_crag', 'H-11': 'cave_dome', 'G-5': 'horseshoe_lagoon', 'G-3': 'bone_spit', 'I-4': 'twin_bridge', 'D-12': 'wreck_cove', 'C-11': 'atoll',
  'K-9': 'cave_dome', 'I-12': 'stack_arch', 'L-14': 'seafort',
  'C-6': 'fort', 'L-6': 'fort', 'I-8': 'fort', 'J-6': 'seafort', 'B-11': 'seafort', 'B-7': 'seapost', 'H-10': 'seapost', 'H-5': 'shrine', 'D-3': 'treasury', 'L-3': 'treasury',
  // Ochre Wilds
  'R-8': 'outpost_wide', 'P-7': 'outpost', 'Q-3': 'spire_crag', 'O-11': 'ruin_hill', 'R-12': 'bone_spit', 'V-12': 'gorge',
  'O-3': 'stack_arch', 'R-5': 'cave_dome', 'N-6': 'sandbar_chain', 'O-9': 'spire_crag', 'S-11': 'wreck_cove', 'X-11': 'ruin_hill', 'Y-13': 'horseshoe_lagoon',
  'P-5': 'fort', 'P-9': 'fort', 'Z-11': 'fort', 'S-6': 'seafort', 'O-4': 'seapost', 'S-10': 'seapost', 'Y-12': 'seapost', 'Q-5': 'shrine', 'N-12': 'shrine',
  // Mossback Isles
  'E-17': 'outpost_tree', 'G-16': 'gorge', 'K-16': 'wreck_cove', 'M-16': 'stack_arch', 'H-19': 'atoll', 'L-20': 'horseshoe_lagoon',
  'I-14': 'cave_dome', 'K-14': 'sandbar_chain', 'I-16': 'twin_bridge', 'L-17': 'atoll', 'M-18': 'spire_crag', 'I-20': 'bone_spit',
  'E-14': 'fort', 'H-17': 'fort', 'A-21': 'seafort', 'F-21': 'seafort', 'L-15': 'seapost', 'F-17': 'seapost', 'D-14': 'shrine', 'G-18': 'shrine', 'H-15': 'treasury',
  // The Cinder Roar
  'V-17': 'outpost', 'Q-17': 'spire_crag', 'W-14': 'vent_isle', 'Y-16': 'vent_isle', 'P-19': 'stack_arch', 'W-21': 'vent_isle', 'V-23': 'ruin_hill',
  'U-14': 'vent_isle', 'O-15': 'spire_crag', 'U-16': 'sandbar_chain', 'X-18': 'cave_dome', 'Z-18': 'vent_isle', 'N-19': 'bone_spit', 'Y-20': 'gorge', 'U-21': 'stack_arch',
  'O-17': 'fort', 'U-20': 'seapost', 'P-14': 'seafort', 'N-20': 'shrine',
};
const EXTRA_HOOKS = {
  tallow_harbor: [
    { id: 'satellite_count', kind: 'count', at: [0, 0], clue: 'Three islets keep the cove company. Count the palms on the nearest, then the planks of the longest pier, and subtract. That many paces from the sandhorn tip, dig.' },
    { id: 'hornspit_line', kind: 'align', at: [0, 0], clue: 'Sight from the harbourmaster\'s door over the tip of the sandhorn. The line ends in a hollow on the far islet where a keg was left.' },
    { id: 'tide_stone', kind: 'secret', at: [0, 0], clue: 'At the lowest tide a flat stone shows beside the longest pier. It is hollow beneath.' },
  ],
  port_halyard: [
    { id: 'four_sands', kind: 'count', at: [0, 0], clue: 'Four sand islets ring the lagoon. The trader marks each with a pole; the highest pole stands over the buried coin.' },
    { id: 'lagoon_centre', kind: 'dig', at: [0, 0], clue: 'At low tide the lagoon floor is pale in a ring. Dig in the middle of the ring.' },
    { id: 'dune_line', kind: 'align', at: [0, 0], clue: 'From the top of the biggest dune, the second pier and the westmost palm stand in line. Follow it to the water\'s edge.' },
  ],
  brasswick_landing: [
    { id: 'massif_terraces', kind: 'count', at: [0, 0], clue: 'Count the terraces of the great massif. That many strides north of the sand neck, among the roots of the old palm, dig.' },
    { id: 'neck_palm', kind: 'dig', at: [0, 0], clue: 'On the sand neck the oldest palm leans toward the dock. What it leans toward is under it.' },
    { id: 'steps_cave', kind: 'secret', at: [0, 0], clue: 'Follow the trail to the second switchback. A cleft in the rock hides a shelf where the plunderers kept their share.' },
  ],
};
const SIG = {
  // Jadewater
  'F-3': 'graveyard', 'C-4': 'waterfall', 'M-4': 'lighthouse_ruin', 'H-6': 'waterfall', 'G-10': 'pirate_camp', 'M-10': 'graveyard', 'B-9': 'waterfall', 'F-12': 'tribal_village', 'B-13': 'skull_rock',
  'D-5': 'pirate_camp', 'G-8': 'tribal_village', 'D-8': 'mast_wreck', 'H-9': 'cannon_battery', 'H-11': 'graveyard', 'G-5': 'lighthouse_ruin', 'G-3': 'skull_rock', 'I-4': 'tribal_village', 'D-12': 'cannon_battery',
  'C-11': 'mast_wreck', 'K-9': 'pirate_camp', 'I-12': 'skull_rock',
  // Ochre
  'Q-3': 'lighthouse_ruin', 'O-11': 'graveyard', 'R-12': 'skull_rock', 'V-12': 'tribal_village', 'O-3': 'mast_wreck', 'R-5': 'pirate_camp', 'N-6': 'cannon_battery', 'O-9': 'tribal_village', 'S-11': 'graveyard',
  'X-11': 'lighthouse_ruin', 'Y-13': 'pirate_camp',
  // Mossback
  'G-16': 'waterfall', 'K-16': 'tribal_village', 'M-16': 'waterfall', 'H-19': 'mast_wreck', 'L-20': 'lighthouse_ruin', 'I-14': 'waterfall', 'K-14': 'graveyard', 'I-16': 'pirate_camp', 'L-17': 'tribal_village', 'M-18': 'waterfall', 'I-20': 'cannon_battery',
  // Cinder
  'Q-17': 'lighthouse_ruin', 'W-14': 'tribal_village', 'Y-16': 'skull_rock', 'P-19': 'cannon_battery', 'W-21': 'graveyard', 'V-23': 'pirate_camp', 'U-14': 'mast_wreck', 'O-15': 'skull_rock', 'U-16': 'graveyard',
  'X-18': 'tribal_village', 'Z-18': 'pirate_camp', 'N-19': 'lighthouse_ruin', 'Y-20': 'cannon_battery', 'U-21': 'mast_wreck',
  // forts keep a second landmark
  'C-6': 'graveyard', 'L-6': 'cannon_battery', 'I-8': 'skull_rock', 'P-5': 'graveyard', 'P-9': 'mast_wreck', 'Z-11': 'cannon_battery', 'E-14': 'graveyard', 'H-17': 'pirate_camp', 'O-17': 'skull_rock',
};
const designer = makeDesigner({ feature, peak, polar, blob });

function blueprintFor(loc, rnd) {
  const [lo, hi] = SIZE[loc.type] || [240, 280];
  let R = lo + rnd() * (hi - lo);
  const peaks = [], features = [];
  let coastline;
  let extraIslets = null;
  let reefFlats = null;
  let ridges = null;
  let wingSlots = null;
  let hooks = null;
  let signature = null;
  let profile = null;
  let rough = 1;
  const dockHeading = Math.floor(rnd() * 8) * (TAU / 8);
  const dock = (r = R) => { const [x, z] = polar(dockHeading, r * 0.92); return feature('dock', x, z, dockHeading); };

  const dkind = loc.archetype && loc.archetype.startsWith('d:') ? loc.archetype.slice(2) : null;
  switch (dkind ? '__design' : loc.archetype) {
    case '__design': {
      const d = designer(dkind, R, rnd, 1, SIG[loc.grid]);
      if (!d) throw new Error(`unknown design kind ${dkind} for ${loc.id}`);
      R = d.R; coastline = d.coastline; extraIslets = d.extraIslets; reefFlats = d.reefFlats; ridges = d.ridges;
      peaks.push(...d.peaks); features.push(...d.features); hooks = d.hooks; profile = d.profile; rough = d.rough; signature = d.signature;
      break;
    }
    case 'frostgate': { // original ice-region outpost: a glacier-capped fjord island, harbour deep in the fjord, puzzle landmarks all round
      R = 430;
      coastline = [[-170, -250], [-60, -300], [60, -290], [170, -240], [250, -150], [272, -30], [245, 70], [215, 150], [195, 250], [150, 290], [112, 252], [98, 170],
        [84, 92], [44, 40], [-8, 20], [-50, 50], [-86, 112], [-100, 192], [-122, 262], [-166, 292], [-216, 256], [-242, 170], [-266, 60], [-280, -60], [-252, -170], [-212, -226]];
      const octa = (cx, cz, rr) => Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * TAU + 0.2; const q = rr * (0.8 + rnd() * 0.4); return [r1(cx + Math.cos(a) * q), r1(cz + Math.sin(a) * q)]; });
      // drifting pack-ice floes across the fjord mouth; the biggest carries the frozen wreck
      extraIslets = [octa(-40, 338, 56), octa(112, 362, 24), octa(-160, 384, 28), octa(205, 334, 21), octa(22, 434, 18)];
      reefFlats = [Array.from({ length: 24 }, (_, i) => { const t = (i / 24) * TAU; return [r1(300 * Math.cos(t)), r1(360 + 150 * Math.sin(t))]; })];
      peaks.push(peak(0, -200, 150, 100), peak(215, -90, 70, 60));
      const ice = (pts, h, w, soft) => ({ pts: pts.map((q) => q.map(r1)), h, w, ...(soft ? { soft: true } : {}) });
      ridges = [
        ice([[-130, -170], [-10, -205], [110, -175]], [105, 150, 115], [85, 105, 80]),           // the glacier tongue (terraced ice)
        ice([[200, -125], [232, -35]], [62, 72], [48, 48]),                                      // snow shoulder to the east
        ice([[-195, -35], [-205, 95]], [22, 26], [56, 56], true),                                // rolling drifts on the west beach side
      ];
      const span = (type, x1, z1, x2, z2, extra = {}) => feature(type, (x1 + x2) / 2, (z1 + z2) / 2, Math.atan2(x2 - x1, z2 - z1), { length: r1(Math.hypot(x2 - x1, z2 - z1)), from: [x1, z1], to: [x2, z2], ...extra });
      const west = Math.PI / 2 * -1, east = Math.PI / 2;
      features.push(
        feature('tavern', 176, -5, west), feature('shipwright', -150, 150, east), feature('lookout', -168, 58, 0),
        feature('trading_post', 142, 105, west, { small: true }), feature('trading_post', 150, 165, west, { small: true }), feature('merchant_stall', 128, 215, west),
        feature('lantern_post', 124, 262, 0, { beacon: true }), feature('lantern_post', -124, 268, 0, { beacon: true }),   // aurora beacons at the fjord lips
        span('pier', 112, 205, 28, 205), span('pier', -114, 232, -50, 232),
        span('cliff_path', 150, 30, 126, -50), span('cliff_path', 126, -50, 96, -112),
        feature('cave', 0, -135, 0),                                                              // ice-cave mouth in the glacier toe
        feature('hot_spring', -98, -58, 0, { radius: 13 }),
        feature('whale_ribs', -234, 5, 0, { from: [-232, -42], to: [-237, 52], count: 9 }),
        feature('wreck_hull', -40, 338, 0.5, { length: 62, beam: 16 }),
        feature('boulder', 150, -150, 0, { radius: 6, height: 34 }), feature('boulder', 186, -115, 0, { radius: 6, height: 34 }), feature('boulder', 222, -80, 0, { radius: 6, height: 34 }), // three standing ice pillars, in line
        feature('boulder', -232, 332, 0, { radius: 30, height: 70 }), feature('boulder', 236, 322, 0, { radius: 26, height: 58 }), feature('boulder', 0, 428, 0, { radius: 22, height: 46 }),
        feature('boulder', -122, 420, 0, { radius: 18, height: 34 }), feature('boulder', 150, 412, 0, { radius: 16, height: 30 }),
        feature('tree_grove', -150, -100, 0, { count: 5, radius: 20 }), feature('tree_grove', -195, 20, 0, { count: 4, radius: 18 }), feature('tree_grove', 190, 118, 0, { count: 4, radius: 18 }),
      );
      for (let i = 0; i < 14; i++) { // loose ice chunks in the mouth: a nervous last approach
        const x = (rnd() - 0.5) * 380, z = 300 + rnd() * 170;
        if (Math.abs(x - 22 * Math.sin(z / 50)) < 30) continue;
        features.push(feature('boulder', x, z, 0, { radius: r1(4 + rnd() * 5), height: r1(4 + rnd() * 8) }));
      }
      hooks = [
        { id: 'pillar_line', kind: 'align', at: [186, -115], clue: 'Three ice pillars stand in a row on the east shoulder. Sight along them, toward the glacier toe, and dig where the line meets the steaming water.' },
        { id: 'whale_count', kind: 'count', at: [-237, 52], clue: 'Count the ribs of the beached leviathan. Pace out that many strides from its tail, inland, and dig.' },
        { id: 'frozen_wreck', kind: 'dig', at: [-40, 338], clue: 'The bell-ship froze in the floe with her strongbox still aboard. Chip the ice under the listing hull.' },
        { id: 'glacier_cave', kind: 'secret', at: [0, -95], clue: 'Follow the cliff trail to the glacier toe; the ice cave mouth hides a ledge behind the first pillar of ice.' },
        { id: 'hot_spring', kind: 'dig', at: [-98, -58], clue: 'Where the snow will not lie, the ground gives up its warmth. Dig in the ring of dark stones.' },
        { id: 'aurora_beacons', kind: 'align', at: [0, 265], clue: 'Two cold flames mark the fjord lips. Midway between them, in line with the lookout, the old harbourmaster buried his strongbox.' },
      ];
      profile = 'tiered'; rough = 0.3;
      break;
    }
    case 'crescent_haven': { // original layout: a crescent curled round a sheltered lagoon, harbour inside the curve, sea arch at the west tip
      R = 430;
      const C = [0, 40], RI = 170, RO = 290, A0 = 150;
      const pol = (aDeg, r) => { const a = (aDeg * Math.PI) / 180; return [C[0] + r * Math.sin(a), C[1] - r * Math.cos(a)]; };
      const jit = (pt, a) => [r1(pt[0] + (rnd() - 0.5) * a), r1(pt[1] + (rnd() - 0.5) * a)];
      const shore = [];
      for (let a = -A0; a <= A0; a += 10) shore.push(jit(pol(a, RO + Math.sin(a * 0.09) * 10), 8));
      shore.push(jit(pol(A0 + 7, (RO + RI) / 2 + 16), 4));                 // rounded east tip
      for (let a = A0; a >= -A0; a -= 10) shore.push(jit(pol(a, RI + Math.cos(a * 0.13) * 7), 6));
      shore.push(jit(pol(-A0 - 7, (RO + RI) / 2 + 16), 4));                // rounded west tip
      coastline = shore;
      const oct = (cx, cz, rr) => Array.from({ length: 9 }, (_, i) => { const a = (i / 9) * TAU + 0.3; const q = rr * (0.85 + rnd() * 0.3); return [r1(cx + Math.cos(a) * q), r1(cz + Math.sin(a) * q)]; });
      // the lagoon-mouth gate islets, and the rock that carries the far leg of the sea arch
      extraIslets = [oct(-62, 322, 26), oct(62, 322, 26), oct(-195, 319, 32)];
      reefFlats = [Array.from({ length: 28 }, (_, i) => { const t = (i / 28) * TAU; return [r1(285 * Math.cos(t) * (1 + 0.06 * Math.sin(3 * t))), r1(440 + 225 * Math.sin(t) * (1 + 0.05 * Math.cos(4 * t)))]; })];
      peaks.push(peak(-140, 205, 60, 70), peak(0, -230, 40, 100));
      const soft = (pts, h, w) => ({ pts: pts.map((q) => q.map(r1)), h, w, soft: true });
      ridges = [
        soft([pol(-148, 232), pol(-128, 232), pol(-110, 232)], [46, 44, 34], [60, 56, 48]),   // the rise under the arch
        soft([-80, -40, 0, 40, 80].map((a) => pol(a, 250)), [34, 38, 36, 38, 34], [46, 46, 46, 46, 46]), // wooded outer rim
      ];
      const face = (p) => Math.atan2(C[0] - p[0], -(C[1] - p[1]));  // heading that turns a building's front toward the lagoon
      const at = (a, r) => pol(a, r);
      const shopRow = [[-105, 'trading_post'], [-72, 'merchant_stall'], [-40, 'trading_post'], [40, 'trading_post'], [72, 'merchant_stall'], [105, 'shipwright']];
      for (const [a, type] of shopRow) { const p = at(a, 214); features.push(feature(type, ...p, face(p), type === 'trading_post' ? { small: true } : {})); }
      // tavern on the rise, the sea arch + its lookout at the west tip, quay piers inside the curve
      const tv = [-140, 200];
      features.push(feature('tavern', ...tv, face(tv)));
      features.push(feature('sea_arch', -152, 287, 2.498, { inner: 40, rise: 66, thick: 24 }));
      features.push(feature('lantern_post', -88, 262, 0), feature('lantern_post', 106, 262, 0));
      const quay = (x) => feature('pier', x, -71, Math.PI, { length: 82, from: [x, -112], to: [x, -30] });
      features.push(quay(-22), quay(22));
      // gate islets with one rope bridge between them and a half-sunk wreck beyond
      features.push(feature('wood_bridge', 0, 322, Math.PI / 2, { length: 100, from: [-50, 322], to: [50, 322] }));
      features.push(feature('wreck_hull', 6, 352, 1.35, { length: 64, beam: 17 }));
      features.push(feature('boulder', -62, 322, 0, { radius: 9, height: 16 }), feature('boulder', 64, 318, 0, { radius: 8, height: 13 }));
      // shallows and scattered rocks across the approach
      for (let i = 0; i < 22; i++) {
        const z = 380 + rnd() * 230, x = (rnd() - 0.5) * 460;
        if (Math.abs(x - 40 * Math.sin(z / 60)) < 28) continue;   // keep a winding, tricky channel
        features.push(feature('boulder', x, z, 0, { radius: r1(4 + rnd() * 6), height: r1(3 + rnd() * 9) }));
      }
      for (const [x, z, rr, hh] of [[-125, 335, 12, 17], [128, 325, 11, 15], [-210, 330, 10, 12], [210, 300, 9, 10], [-95, 400, 8, 8], [95, 405, 7, 8]]) features.push(feature('boulder', x, z, 0, { radius: rr, height: hh }));
      for (const a of [-125, -88, -56, 56, 88, 125]) features.push(feature('palm_grove', ...at(a, 190), 0));
      for (const a of [-60, -20, 20, 60]) features.push(feature('tree_grove', ...at(a, 262), 0, { count: 6, radius: 22 }));
      hooks = [
        { id: 'arch_shadow', kind: 'align', at: [-92, 200], clue: 'When the low sun threads the sea arch, the lookout\'s shadow falls across the inner beach. Dig where the shadow of its roof ends.' },
        { id: 'wreck_ribs', kind: 'count', at: [6, 352], clue: 'Eight ribs still stand in the half-sunk wreck between the gate islets. Walk that many planks west along the bridge and look below the deck.' },
        { id: 'gate_islets', kind: 'dig', at: [62, 322], clue: 'Two gates guard the lagoon, but only the eastern one remembers. Its rock hides what the western one forgot.' },
        { id: 'quay_pair', kind: 'align', at: [0, -60], clue: 'Between the twin quays, in line with the arch and the far tip lantern, the harbourmaster sank his strongbox in the shallows.' },
        { id: 'shop_row', kind: 'riddle', at: [160, 10], clue: 'Six doors face the water. Count from the tavern side; the fourth shopkeeper keeps a spade behind the palm.' },
      ];
      wingSlots = { tavern: [-77, -198], armory: [-217, -85], menagerie: [217, -85], beacon: [0, -232], drydock: [118, 215] };
      profile = 'tiered'; rough = 0.3;
      break;
    }
    case 'hideout': { // twin sheer spires over a reef ring, catwalks high, crescent harbor below
      R = 430;
      coastline = blob(rnd, R, { wobble: 0.5, pts: 28 });
      peaks.push(peak(-110, -70, 225, 105), peak(110, -70, 225, 105), peak(0, 120, 60, 200));
      const reefs = [];
      for (let k = 0; k < 3; k++) {
        const h = Math.PI * 0.08 + k * (TAU / 3);
        const [cx, cz] = polar(h, R * 0.88);
        reefs.push(blob(rnd, R * 0.15, { wobble: 1.3, pts: 10 }).map(([x, z]) => [r1(x + cx), r1(z + cz)]));
      }
      extraIslets = reefs;
      features.push(feature('sea_spire', -110, -70, 0, { height: 280 }), feature('sea_spire', 110, -70, 0, { height: 280 }),
        feature('sky_bridge', 0, -70, Math.PI / 2, { span: 220 }), feature('tavern', 0, -70, Math.PI),
        feature('lantern_post', -110, -70, 0), feature('lantern_post', 110, -70, 0),
        feature('arena_arch', 0, 40, Math.PI), feature('dock', 0, R * 0.92, Math.PI),
        feature('lantern_post', -60, 300, 0), feature('lantern_post', 60, 300, 0));
      profile = 'spires'; rough = 0.45;
      break;
    }
    case 'memorial': {
      R = 250; coastline = blob(rnd, R, { wobble: 0.8 });
      peaks.push(peak(0, -40, 70, 130));
      features.push(feature('memorial_statue', 0, -20, Math.PI), feature('palm_grove', 90, 60, 0), feature('dock', 0, R * 0.9, Math.PI));
      break;
    }
    case 'chalice': { // twin jagged peaks split by a narrow channel, arch and red pavilion between them
      R = 300;
      coastline = crescent(rnd, R, Math.PI * 0.5, { gap: 0.16, inner: 0.18, innerShift: 0.0, pts: 34 });
      peaks.push(peak(-R * 0.46, 0, 265, R * 0.27), peak(R * 0.46, 0, 245, R * 0.25));
      features.push(feature('stone_arch', 0, 0, Math.PI / 2, { span: r1(R * 0.62), height: 190, scale: 2.6 }),
        feature('chalice_beacon', 0, -R * 0.14, 0, { height: 230 }), feature('dark_fortress', -R * 0.46, 0, Math.PI / 2, { radius: r1(R * 0.24) }),
        feature('tavern', 0, R * 0.16, Math.PI), feature('dock', R * 0.86, 0, Math.PI / 2), feature('cave', -R * 0.6, -R * 0.45, 0));
      profile = 'spires'; rough = 1.15;
      break;
    }
    case 'ruined_sea_fort': {
      R = 210; coastline = blob(rnd, R, { wobble: 1.2, pts: 14 });
      peaks.push(peak(0, 0, 70, 150));
      features.push(feature('ruined_battlement', 0, 0, 0, { radius: 150 }), feature('collapsed_tower', 50, -40, 0.7),
        feature('fallen_lantern', -60, 50, 2.1), feature('dock', 0, R * 0.95, Math.PI));
      break;
    }
    case 'split_canyon': { // an island cleaved by a narrow sea gorge from the south-west
      const open = Math.PI * 1.25;
      coastline = crescent(rnd, R, open, { gap: 0.14, inner: 0.16, innerShift: 0.0, pts: 30 });
      peaks.push(peak(...polar(open + 1.2, R * 0.5).map(r1), 190, 170), peak(...polar(open - 1.2, R * 0.5).map(r1), 170, 160));
      features.push(feature('canyon', ...polar(open, R * 0.45), open, { length: r1(R * 0.9), width: 70 }),
        feature('rope_bridge', ...polar(open, R * 0.35), open + Math.PI / 2, { span: 160 }),
        feature('rope_bridge', ...polar(open, -R * 0.2), open + Math.PI / 2, { span: 160 }),
        feature('waterfall', ...polar(open, R * 0.1), open), feature('waterfall', ...polar(open + Math.PI, R * 0.2), open + Math.PI));
      profile = 'terrace';
      break;
    }
    case 'four_islet_ring': { // four islets around a shared shallow lagoon
      R = 420;
      const islets = [];
      for (let k = 0; k < 4; k++) {
        const h = k * (TAU / 4) + Math.PI / 4;
        const [cx, cz] = polar(h, R * 0.62);
        islets.push(blob(rnd, R * 0.3, { wobble: 1, elong: 1.4, rot: h + Math.PI / 2, pts: 14 }).map(([x, z]) => [r1(x + cx), r1(z + cz)]));
        peaks.push(peak(cx, cz, 60 + rnd() * 50, R * 0.2));
        if (k === 2) features.push(feature('dock', cx * 0.7, cz * 0.7, h + Math.PI));
      }
      coastline = islets[0];
      extraIslets = islets.slice(1);
      features.push(feature('lagoon', 0, 0, 0, { radius: r1(R * 0.45), open: true }), feature('palm_grove', ...polar(Math.PI / 4, R * 0.62), 0));
      break;
    }
    case 'crescent_south': { // low lush crescent wrapping a sheltered south lagoon
      coastline = crescent(rnd, R, Math.PI, { gap: 0.6, inner: 0.5, innerShift: 0.3 });
      peaks.push(peak(-R * 0.55, -R * 0.35, 95, 160), peak(R * 0.55, -R * 0.35, 80, 150), peak(0, -R * 0.75, 55, 110));
      features.push(feature('tavern', 0, -R * 0.32, Math.PI), feature('dock', 0, R * 0.02, Math.PI),
        feature('smuggler_cave', -R * 0.6, R * 0.3, Math.PI), feature('palm_grove', R * 0.55, R * 0.05, 0),
        feature('palm_grove', -R * 0.55, -R * 0.1, 0), feature('merchant_stall', R * 0.3, -R * 0.35, 0));
      rough = 0.45;
      break;
    }
    case 'horseshoe': { // broad white-sand horseshoe around a shallow bay, low central ridge
      const open = Math.PI;
      coastline = crescent(rnd, R, open, { gap: 0.78, inner: 0.46, innerShift: 0.0 });
      peaks.push(peak(-R * 0.62, -R * 0.35, 70, 180), peak(R * 0.62, -R * 0.35, 62, 170), peak(0, -R * 0.72, 50, 150));
      features.push(feature('tavern', 0, -R * 0.45, Math.PI), feature('dock', 0, R * 0.02, Math.PI),
        feature('merchant_stall', R * 0.35, -R * 0.1, 0), feature('palm_grove', -R * 0.45, R * 0.05, 0),
        feature('palm_grove', R * 0.15, -R * 0.3, 0));
      rough = 0.35;
      break;
    }
    case 'terraced_mountain': { // high steep terraced peak behind a wide southern beach
      R = 380;
      coastline = blob(rnd, R, { wobble: 1.0, elong: 1.12, pts: 22 });
      peaks.push(peak(0, -R * 0.14, 460, R * 0.52), peak(0, R * 0.44, 140, R * 0.3), peak(-R * 0.44, R * 0.06, 220, R * 0.25));
      features.push(feature('tavern', 0, -R * 0.34, Math.PI), feature('lookout', 0, -R * 0.08, 0),
        feature('dock', 0, R * 0.88, Math.PI), feature('palm_grove', -R * 0.34, R * 0.58, 0),
        feature('merchant_stall', R * 0.3, R * 0.3, 0), feature('cave', R * 0.5, -R * 0.2, 0));
      profile = 'terrace'; rough = 0.7;
      break;
    }
    case 'daggerfang_ridge': { // hand-traced from the Daggerfang Outpost top-down chart + aerial: dark ridge, tower spire, south-west bay, long south pier
      // P() maps chart pixels (1455x1060 reference, north up) to island units
      R = 420;
      const k = R / 400, cx = 700, cz = 540;
      const P = ([x, z]) => [r1((x - cx) * k), r1((z - cz) * k)];
      const tr = (pts) => pts.map(P);
      const span = (type, x1, z1, x2, z2, extra = {}) => {
        const [ax, az] = P([x1, z1]), [bx, bz] = P([x2, z2]);
        return feature(type, (ax + bx) / 2, (az + bz) / 2, Math.atan2(bx - ax, bz - az), { length: r1(Math.hypot(bx - ax, bz - az)), from: [ax, az], to: [bx, bz], ...extra });
      };
      const rock = (x, z, rPx, hPx, extra = {}) => feature('boulder', ...P([x, z]), 0, { radius: r1(rPx * k * 0.55), height: r1(hPx * k * 0.85), ...extra });
      coastline = tr([[560, 430], [590, 400], [640, 375], [680, 365], [715, 350], [722, 300], [735, 262], [765, 262], [770, 300], [790, 330],
        [825, 322], [855, 335], [880, 360], [900, 395], [905, 440], [912, 470], [895, 480], [870, 470], [850, 490], [870, 510], [900, 540],
        [915, 580], [912, 620], [890, 650], [860, 670], [840, 690], [800, 700], [770, 715], [740, 715], [715, 722], [690, 735], [670, 750],
        [650, 785], [625, 790], [615, 760], [630, 735], [660, 715], [685, 690], [700, 660], [695, 630], [670, 600], [640, 585], [600, 580],
        [570, 595], [550, 620], [520, 635], [490, 640], [482, 610], [490, 580], [515, 555], [535, 530], [550, 490], [552, 450]]);
      reefFlats = [tr([[535, 410], [580, 365], [650, 335], [700, 320], [710, 250], [770, 240], [800, 300], [860, 300], [915, 350], [945, 430],
        [945, 500], [975, 580], [960, 650], [905, 700], [840, 735], [770, 760], [715, 790], [680, 820], [640, 830], [590, 800], [590, 760],
        [630, 720], [650, 690], [600, 655], [540, 670], [470, 665], [440, 610], [455, 540], [500, 480]])];
      extraIslets = [
        tr([[580, 225], [600, 198], [630, 215], [640, 262], [625, 295], [595, 265]]),
        tr([[915, 335], [945, 320], [990, 322], [985, 355], [950, 378], [920, 365]]),
        tr([[925, 660], [960, 650], [1000, 660], [995, 700], [965, 720], [930, 695]]),
      ];
      // one unified massif sculpted into the terrain from directional ridge splines (chart px -> units, heights in units):
      // a spine sweeping from the south-west up to the north-central summit, an eastern lobe, a southern spur and the northern finger
      const ridge = (pts, h, w) => ({ pts: tr(pts), h, w: w.map((v) => r1(v * k)) });
      ridges = [
        ridge([[585, 485], [630, 455], [690, 435], [735, 420], [775, 405]], [70, 135, 190, 205, 185], [55, 72, 88, 90, 85]),
        ridge([[775, 405], [830, 395], [880, 425]], [170, 130, 95], [85, 75, 50]),
        ridge([[725, 435], [745, 505], [790, 565], [830, 605]], [170, 140, 105, 60], [70, 65, 55, 40]),
        ridge([[738, 372], [742, 300]], [150, 215], [40, 30]),
      ];
      peaks.push(peak(...P([735, 425]), 185, 90), peak(...P([742, 300]), 215, 30), peak(...P([880, 425]), 95, 50), peak(...P([790, 565]), 105, 55));
      features.push(
        // outpost on the sand north of the bay: tavern under the cliff, shops and shipwright round it
        feature('tavern', ...P([655, 560]), -0.3), feature('shipwright', ...P([580, 540]), 0.5),
        feature('trading_post', ...P([705, 605]), 0.4, { small: true }), feature('trading_post', ...P([603, 568]), 0.2, { small: true }),
        feature('merchant_stall', ...P([690, 572]), 0.1), feature('lookout', ...P([765, 612]), 0),
        // arched cavern portal in the south face of the ridge, above the bay
        feature('cave', ...P([728, 478]), 0),
        // the two fire-brazier beacons flanking the bay mouth, and the broken wreck ribs standing between them
        feature('lantern_post', ...P([530, 658]), 0, { beacon: true }), feature('lantern_post', ...P([595, 727]), 0, { beacon: true }),
        span('wreck_ribs', 543, 671, 584, 716),
        // detached sea-stack islets (NW, NE, SE) and the rocky tip of the south-west spit, plus shoulder crags
        rock(605, 245, 36, 130, { crag: true }), rock(955, 350, 38, 85), rock(960, 690, 38, 75), rock(640, 768, 32, 95, { crag: true }),
        rock(508, 606, 34, 62), rock(790, 650, 42, 85, { crag: true }),
        rock(880, 325, 8, 8), rock(925, 410, 8, 8), rock(620, 815, 8, 8), rock(1000, 255, 8, 8),
        // south-east pier with its perpendicular T-dock, and the west pier running out from the ridge foot
        span('pier', 722, 722, 872, 892, { branch: { at: 0.45, len: 62 } }), span('pier', 538, 548, 452, 498),
        // winding trails up the ridge face
        span('cliff_path', 640, 545, 700, 585), span('cliff_path', 700, 585, 745, 615), span('cliff_path', 820, 470, 838, 520),
        feature('tree_grove', ...P([570, 470]), 0, { count: 5, radius: 20 }), feature('tree_grove', ...P([890, 420]), 0, { count: 5, radius: 20 }),
        feature('tree_grove', ...P([840, 640]), 0, { count: 5, radius: 20 }), feature('tree_grove', ...P([740, 690]), 0, { count: 4, radius: 18 }),
        feature('palm_grove', ...P([600, 548]), 0), feature('palm_grove', ...P([690, 615]), 0), feature('palm_grove', ...P([760, 635]), 0),
        feature('palm_grove', ...P([870, 600]), 0), feature('palm_grove', ...P([700, 700]), 0),
      );
      // wild now: no town, piers or beacons. The old tower spire stays as a bare crag; the arched cavern, ribs and stacks remain.
      for (let i = features.length - 1; i >= 0; i--) if (['tavern', 'shipwright', 'trading_post', 'merchant_stall', 'pier', 'lookout', 'lantern_post', 'dock', 'wood_bridge'].includes(features[i].type)) features.splice(i, 1);
      {
        const cv = features.find((f) => f.type === 'cave'), rb = features.find((f) => f.type === 'wreck_ribs');
        hooks = [
          cv && { id: 'arched_cavern', kind: 'secret', at: [cv.dx, cv.dz], clue: 'The ridge is hollow. An arched cavern opens at its foot, and the dry shelf inside is the only flat ground for a mile.' },
          rb && { id: 'ship_ribs', kind: 'dig', at: [rb.dx, rb.dz], clue: 'A ship died on the south-west spit. Count her ribs, then pace that many steps up the beach toward the ridge, and dig.' },
          { id: 'four_stacks', kind: 'align', at: [0, 0], clue: 'Four sea stacks stand off the ridge. Stand on the spit where two of them hide the others; the chest is under the sand in that line.' },
        ].filter(Boolean);
      }
      profile = 'tiered'; rough = 0.2;
      break;
    }
    case 'l_headland': { // L-shaped rocky headland and spit enclosing an eastern harbor
      R = 340;
      coastline = lShape(R);
      peaks.push(peak(-R * 0.46, -R * 0.34, 230, R * 0.3), peak(-R * 0.5, R * 0.14, 190, R * 0.26), peak(R * 0.15, R * 0.5, 70, R * 0.28));
      features.push(feature('harbor', R * 0.12, R * 0.12, Math.PI / 2, { radius: r1(R * 0.36) }),
        feature('dock', R * 0.72, R * 0.28, Math.PI / 2), feature('tavern', -R * 0.46, -R * 0.12, Math.PI),
        feature('merchant_stall', -R * 0.4, R * 0.2, 0), feature('palm_grove', R * 0.2, R * 0.62, 0));
      rough = 0.55;
      break;
    }
    case 'plunderers_peak': { // hand-traced from the Plunderer's Outpost top-down chart + aerial: sand neck north-west, one steep tiered massif east
      // P() maps chart pixels (1455x1060 reference, north up) to island units
      R = 430;
      const k = R / 410, cx = 770, cz = 495;
      const P = ([x, z]) => [r1((x - cx) * k), r1((z - cz) * k)];
      const tr = (pts) => pts.map(P);
      // endpoint-to-endpoint props: deck length and heading come from the two traced points
      const span = (type, x1, z1, x2, z2, extra = {}) => {
        const [ax, az] = P([x1, z1]), [bx, bz] = P([x2, z2]);
        return feature(type, (ax + bx) / 2, (az + bz) / 2, Math.atan2(bx - ax, bz - az), { length: r1(Math.hypot(bx - ax, bz - az)), from: [ax, az], to: [bx, bz], ...extra });
      };
      const rock = (x, z, rPx, hPx, extra = {}) => feature('boulder', ...P([x, z]), 0, { radius: r1(rPx * k), height: r1(hPx * k), ...extra });
      coastline = tr([[440, 98], [500, 92], [545, 108], [575, 140], [610, 170], [645, 215], [690, 255], [725, 298], [760, 285], [785, 235],
        [810, 185], [835, 155], [880, 145], [930, 158], [975, 200], [1010, 250], [1045, 300], [1060, 350], [1075, 410], [1100, 460],
        [1140, 500], [1170, 555], [1178, 610], [1160, 660], [1120, 700], [1085, 740], [1040, 785], [1000, 815], [950, 835],
        [900, 835], [850, 850], [800, 870], [740, 895], [680, 902], [620, 885], [580, 850], [555, 800], [542, 740], [545, 670],
        [540, 600], [528, 540], [500, 490], [455, 462], [425, 430], [425, 380], [428, 335], [418, 300], [385, 270], [365, 225],
        [372, 175], [395, 130]]);
      // pale turquoise apron hugging the whole island, widest off the western neck and the southern beach
      reefFlats = [tr([[395, 60], [500, 50], [580, 95], [640, 150], [700, 210], [745, 245], [790, 175], [860, 105], [940, 110],
        [1010, 160], [1065, 235], [1105, 320], [1125, 420], [1175, 470], [1225, 540], [1235, 640], [1195, 720], [1135, 780],
        [1070, 835], [990, 880], [900, 895], [830, 930], [740, 955], [650, 950], [570, 915], [520, 850], [495, 770], [488, 690],
        [485, 600], [470, 545], [420, 510], [370, 470], [365, 400], [345, 330], [320, 270], [315, 200], [335, 120]])];
      // sheltered rock stack off the south-east and a dark platform at the end of the north-east pier
      extraIslets = [tr([[868, 855], [895, 843], [925, 855], [930, 890], [905, 912], [875, 905]])];
      peaks.push(peak(...P([900, 560]), 150, 170), peak(...P([865, 410]), 120, 110), peak(...P([1000, 480]), 90, 90),
        peak(...P([880, 240]), 80, 90), peak(...P([700, 740]), 70, 90), peak(...P([800, 650]), 100, 100),
        peak(...P([585, 365]), 70, 100), peak(...P([500, 200]), 34, 90), peak(...P([600, 700]), 40, 90));
      features.push(
        // buildings (drawn 2.5x for outposts): high tavern at the heart of the neck, beach shops round it
        feature('tavern', ...P([585, 365]), Math.PI * 0.1), feature('shipwright', ...P([480, 340]), 0.3),
        feature('trading_post', ...P([485, 190]), 0.2, { small: true }), feature('trading_post', ...P([540, 215]), -0.3, { small: true }),
        feature('trading_post', ...P([585, 265]), 0.1, { small: true }), feature('merchant_stall', ...P([450, 275]), 0.2),
        feature('lookout', ...P([640, 395]), 0), feature('lantern_post', ...P([420, 420]), 0),
        // craggy faces of the massif: tall spires down to shore rocks
        feature('boulder', ...P([900, 560]), 0, { radius: 150, height: 270, crag: true }), feature('boulder', ...P([870, 300]), 0, { radius: 92, height: 190, crag: true }),
        feature('boulder', ...P([1020, 500]), 0, { radius: 66, height: 140, crag: true }), feature('boulder', ...P([690, 735]), 0, { radius: 88, height: 130, crag: true }),
        feature('boulder', ...P([1000, 700]), 0, { radius: 34, height: 70 }),
        rock(1135, 610, 30, 36), rock(1070, 610, 22, 28), rock(895, 880, 24, 30), rock(905, 855, 14, 16),
        rock(350, 305, 8, 8), rock(440, 130, 8, 8), rock(425, 175, 6, 6), rock(1000, 255, 10, 12), rock(1100, 455, 12, 14),
        // piers: the long north-east pier to its dark platform, the south-west landing pier with its side shack
        span('pier', 745, 298, 895, 40), span('pier', 415, 360, 252, 492, { side: 36, sideAt: 0.5 }),
        span('wood_bridge', 430, 322, 528, 310),
        // winding cliff trails up the massif from the neck and the south
        span('cliff_path', 640, 470, 720, 560), span('cliff_path', 720, 560, 760, 650), span('cliff_path', 760, 650, 720, 740),
        span('cliff_path', 790, 300, 830, 380), span('cliff_path', 830, 380, 800, 470),
        // dense shade trees on the neck and along the massif's west flank
        feature('tree_grove', ...P([480, 190]), 0, { count: 6, radius: 24 }), feature('tree_grove', ...P([560, 240]), 0, { count: 6, radius: 22 }),
        feature('tree_grove', ...P([520, 430]), 0, { count: 7, radius: 26 }), feature('tree_grove', ...P([640, 440]), 0, { count: 6, radius: 24 }),
        feature('tree_grove', ...P([620, 580]), 0, { count: 7, radius: 26 }), feature('tree_grove', ...P([600, 700]), 0, { count: 6, radius: 24 }),
        feature('tree_grove', ...P([980, 280]), 0, { count: 5, radius: 22 }),
        feature('palm_grove', ...P([450, 160]), 0), feature('palm_grove', ...P([500, 330]), 0), feature('palm_grove', ...P([560, 490]), 0),
        feature('palm_grove', ...P([640, 330]), 0), feature('palm_grove', ...P([580, 800]), 0), feature('palm_grove', ...P([1090, 640]), 0),
        feature('cave', ...P([960, 600]), 0),
      );
      profile = 'tiered'; rough = 0.2;
      break;
    }
    case 'twin_spires_outpost': { // two narrow spires wired together high above a small dock
      R = 330;
      coastline = blob(rnd, R, { wobble: 0.5, pts: 20 });
      peaks.push(peak(-R * 0.34, -R * 0.08, 230, R * 0.22), peak(R * 0.36, R * 0.08, 210, R * 0.2));
      features.push(feature('sea_spire', -R * 0.34, -R * 0.08, 0, { height: 330 }), feature('sea_spire', R * 0.36, R * 0.08, 0, { height: 310 }),
        feature('sky_bridge', 0, 0, Math.PI / 2, { span: r1(R * 0.72) }), feature('rope_bridge', 0, -R * 0.26, 0, { span: r1(R * 0.5) }),
        feature('tavern', -R * 0.34, -R * 0.08, Math.PI), feature('dock', 0, R * 0.9, Math.PI), feature('lantern_post', -R * 0.2, R * 0.5, 0));
      profile = 'spires'; rough = 0.5;
      break;
    }
    case 'galleon_perch': { // jagged grey outcrop with a wrecked galleon hull perched on the ridge
      R = 270;
      coastline = blob(rnd, R, { wobble: 1.5, pts: 16 });
      peaks.push(peak(0, 0, 340, R * 0.55), peak(R * 0.42, -R * 0.28, 210, R * 0.28));
      features.push(feature('beached_galleon', 0, 0, Math.PI * 0.18, { length: 150 }), feature('lantern_post', -R * 0.24, R * 0.4, 0),
        feature('palm_grove', R * 0.2, R * 0.5, 0), feature('dock', 0, R * 0.9, Math.PI));
      profile = 'basalt'; rough = 1.25;
      break;
    }
    case 'basalt_island': { // dark volcanic rock, glowing fissures, charred stone tavern
      R = 330;
      coastline = blob(rnd, R, { wobble: 1.35, pts: 18 });
      peaks.push(peak(-R * 0.16, -R * 0.22, 320, R * 0.4), peak(R * 0.38, R * 0.18, 230, R * 0.28));
      for (let i = 0; i < 3; i++) { const h = rnd() * TAU; const [x, z] = polar(h, R * 0.4); features.push(feature('lava_flow', x, z, h, { length: r1(R * 0.45) })); }
      features.push(feature('caldera', 0, -R * 0.2, 0, { radius: r1(R * 0.16) }), feature('tavern', -R * 0.12, -R * 0.1, 0),
        feature('lantern_post', R * 0.2, R * 0.06, 0), feature('geyser', R * 0.1, -R * 0.4, 0), feature('dock', 0, R * 0.9, Math.PI));
      profile = 'basalt'; rough = 1.2;
      break;
    }
    case 'fort_hill': { // steep ringed hill, palisade, flanking watchtowers, central keep
      R = 300;
      coastline = octagon(R);
      peaks.push(peak(0, 0, 260, R * 0.85));
      features.push(feature('fort_battlement', 0, 0, 0, { radius: r1(R * 0.66) }), feature('skull_tower', 0, -R * 0.18, 0),
        feature('lookout', R * 0.52, R * 0.22, 0), feature('lookout', -R * 0.52, R * 0.18, 0),
        feature('tavern', 0, R * 0.42, Math.PI), feature('dock', 0, R * 0.95, Math.PI));
      profile = 'fort_hill'; rough = 0.3;
      break;
    }
    case 'sea_platform': { // square naval bastion on stone foundations rising from shallow water
      R = 120;
      coastline = squareIsle(R);
      peaks.push(peak(0, 0, 22, R * 1.2));
      features.push(feature('fort_battlement', 0, 0, 0, { radius: r1(R * 0.9) }),
        feature('lantern_tower', -R * 0.55, -R * 0.55, 0, { height: 150 }), feature('lantern_tower', R * 0.55, R * 0.55, 0, { height: 150 }),
        feature('dock', 0, R * 1.05, Math.PI));
      rough = 0.25;
      break;
    }
    case 'ring': { // hollow ring around a lagoon, pierced by two navigable sea arches, interior dock
      R = 430;
      coastline = blob(rnd, R, { wobble: 0.3, pts: 30 });
      peaks.push(peak(R * 0.78, 0, 95, 130), peak(-R * 0.78, 0, 110, 130), peak(0, R * 0.78, 85, 120), peak(0, -R * 0.78, 90, 120));
      features.push(feature('lagoon', 0, 0, 0, { radius: r1(R * 0.6) }),
        feature('sea_arch', 0, -R * 0.82, 0, { span: 200, scale: 1.8 }), feature('sea_arch', 0, R * 0.82, Math.PI, { span: 200, scale: 1.8 }),
        feature('dock', 0, 0, 0), feature('palm_grove', R * 0.72, R * 0.3, 0), feature('cave', -R * 0.7, -R * 0.2, 0));
      rough = 0.35;
      break;
    }
    case 'arch': {
      coastline = blob(rnd, R, { wobble: 1 });
      peaks.push(peak(-R * 0.3, -R * 0.2, 170, 180), peak(R * 0.35, R * 0.25, 110, 130));
      features.push(feature('stone_arch', R * 0.05, -R * 0.05, 0.8, { span: 160, height: 140 }), feature('hollow', -R * 0.1, R * 0.3, 0), dock());
      break;
    }
    case 'ribcage': {
      coastline = blob(rnd, R, { elong: 1.75, rot: 0.35, wobble: 0.7 });
      peaks.push(peak(-R * 0.28, -R * 0.1, 150, 150), peak(R * 0.3, R * 0.05, 120, 140));
      features.push(feature('giant_ribcage', 0, -R * 0.08, 0, { length: 420, ribs: 9 }), feature('giant_skull', 0, R * 0.55, 0.35),
        feature('palm_grove', -R * 0.4, R * 0.2, 0), feature('cave', R * 0.45, -R * 0.35, 0), dock());
      break;
    }
    case 'beached_galleon': {
      coastline = blob(rnd, R, { wobble: 0.9 });
      peaks.push(peak(-R * 0.25, -R * 0.25, 140, 170));
      const h = 2.2; const [x, z] = polar(h, R * 0.72);
      features.push(feature('beached_galleon', x, z, h + Math.PI / 2, { length: 140 }), feature('shipwreck_debris', x * 1.15, z * 1.15, h), dock());
      break;
    }
    case 'peninsula': {
      coastline = blob(rnd, R, { elong: 2.4, rot: rnd() * Math.PI, wobble: 0.7 });
      peaks.push(peak(0, 0, 130, 150));
      features.push(feature('lookout', 0, 0, 0), dock());
      break;
    }
    case 'twin': { // twin jungle ridges joined by a high rope bridge over a mossy ravine
      const rot = rnd() * Math.PI;
      coastline = twinLobe(rnd, R, rot);
      const [ax, az] = polar(rot, R * 0.55);
      peaks.push(peak(ax, az, 290, R * 0.3), peak(-ax, -az, 260, R * 0.29));
      features.push(feature('rope_bridge', 0, 0, rot, { span: r1(R * 0.9) }), feature('waterfall', 0, R * 0.1, rot + Math.PI),
        feature('lookout', ax * 0.9, az * 0.9, 0), feature('palm_grove', -ax * 0.8, -az * 0.8, 0), feature('cave', 0, -R * 0.2, 0), dock());
      rough = 1.05;
      break;
    }
    case 'sanctuary_cove': { // hand-traced from the Sanctuary Cove top-down chart + aerial: main island, hooked NE sandhorn, three satellite islets
      // P() maps chart pixels (1455x1060 reference, north up) to island units
      R = 400;
      const k = R / 430, cx = 705, cz = 500;
      const P = ([x, z]) => [r1((x - cx) * k), r1((z - cz) * k)];
      const tr = (pts) => pts.map(P);
      // endpoint-to-endpoint props: deck length and heading come from the two traced points
      const span = (type, x1, z1, x2, z2, extra = {}) => {
        const [ax, az] = P([x1, z1]), [bx, bz] = P([x2, z2]);
        return feature(type, (ax + bx) / 2, (az + bz) / 2, Math.atan2(bx - ax, bz - az), { length: r1(Math.hypot(bx - ax, bz - az)), from: [ax, az], to: [bx, bz], ...extra });
      };
      const rock = (x, z, rPx, hPx, extra = {}) => feature('boulder', ...P([x, z]), 0, { radius: r1(rPx * k), height: r1(hPx * k), color: '#cdbf9f', ...extra });
      const granite = (x, z, rPx, hUnits, extra = {}) => feature('boulder', ...P([x, z]), 0, { radius: r1(rPx * k), height: hUnits, color: '#b9b0a0', ...extra });
      // main island: broad body with the hooked sandhorn reaching north-east
      coastline = tr([[432, 490], [462, 458], [505, 435], [545, 428], [585, 410], [630, 398], [680, 403], [715, 425], [745, 442],
        [775, 425], [795, 392], [808, 350], [825, 312], [860, 288], [915, 284], [960, 298], [992, 322], [1006, 352], [998, 384],
        [972, 408], [952, 432], [946, 470], [942, 515], [938, 560], [926, 600], [905, 630], [878, 652], [860, 676], [828, 694],
        [798, 716], [768, 734], [728, 752], [690, 762], [640, 770], [590, 778], [548, 790], [508, 782], [472, 760], [444, 728],
        [422, 690], [412, 640], [412, 590], [418, 540]]);
      extraIslets = [
        // NW islet: long teardrop with a dark ring pit and a small red hut
        tr([[487, 270], [490, 235], [510, 190], [540, 140], [560, 105], [600, 95], [650, 93], [685, 100], [690, 130], [672, 170],
          [650, 205], [620, 235], [590, 262], [555, 285], [520, 295], [495, 290]]),
        // NE rock islet: boulder cluster on a thin sand shelf
        tr([[910, 150], [925, 115], [955, 85], [995, 85], [1025, 105], [1010, 140], [985, 165], [975, 200], [955, 200], [925, 190]]),
        // SE islet: rounded sandbar with the big bluff
        tr([[920, 880], [930, 840], [970, 810], [1010, 800], [1050, 815], [1075, 845], [1070, 890], [1045, 935], [1000, 955], [960, 960], [930, 935]]),
      ];
      // turquoise sandbar aprons: main island + horn, each islet, and a long tongue toward the south pier
      reefFlats = [
        tr([[395, 500], [440, 425], [520, 385], [600, 358], [690, 370], [745, 385], [775, 330], [800, 262], [870, 232], [960, 245],
          [1032, 292], [1050, 360], [1018, 430], [996, 500], [990, 580], [965, 650], [930, 720], [860, 760], [780, 800], [700, 815],
          [620, 825], [540, 840], [470, 820], [420, 770], [380, 690], [372, 590]]),
        tr([[455, 285], [470, 215], [500, 140], [540, 78], [610, 50], [690, 55], [730, 100], [715, 170], [680, 225], [640, 270],
          [590, 310], [520, 335], [470, 320]]),
        tr([[880, 900], [890, 820], [940, 770], [1020, 755], [1090, 790], [1120, 860], [1100, 940], [1040, 1000], [960, 1005], [905, 965]]),
        tr([[895, 150], [910, 95], [960, 60], [1040, 70], [1065, 120], [1040, 175], [1000, 215], [950, 225], [905, 200]]),
      ];
      // low dunes carry the grass lawns; the granite mass is raised by the boulders below
      peaks.push(peak(...P([700, 470]), 16, 44), peak(...P([770, 500]), 15, 36), peak(...P([880, 560]), 14, 32), peak(...P([730, 660]), 15, 34),
        peak(...P([500, 650]), 14, 30), peak(...P([870, 350]), 15, 36), peak(...P([580, 170]), 14, 32), peak(...P([610, 210]), 12, 24),
        peak(...P([1000, 870]), 12, 30));
      features.push(
        // buildings (drawn 2.5x for outposts): the big red-roofed tavern at the heart, granite behind
        feature('tavern', ...P([682, 590]), 0), feature('shipwright', ...P([880, 532]), -0.5),
        feature('trading_post', ...P([858, 580]), 0.5), feature('trading_post', ...P([812, 632]), 0.2, { small: true }),
        feature('trading_post', ...P([845, 415]), -0.4, { small: true }), feature('trading_post', ...P([603, 130]), 0, { small: true }),
        feature('lookout', ...P([930, 325]), 0),
        // tall vertical dome monoliths: the granite mass beside the tavern, the horn rock, the SE bluff, the NE cluster
        granite(548, 592, 74, 165), granite(598, 545, 50, 150), granite(520, 640, 40, 142), granite(574, 640, 34, 130),
        granite(885, 352, 30, 96), granite(1010, 880, 48, 100), granite(985, 905, 28, 62), granite(960, 120, 32, 90), granite(935, 150, 22, 60),
        // shore-to-shore plank bridges: long N-S link to the NW islet, split segments out to the SE islet
        span('wood_bridge', 566, 292, 556, 430),
        span('wood_bridge', 735, 744, 800, 792), span('wood_bridge', 872, 822, 928, 858),
        // piers: east pier with its southern spur, long south pier with a west side-platform, islet stubs
        span('pier', 950, 437, 1155, 437), span('pier', 1125, 440, 1125, 510),
        span('pier', 572, 745, 572, 1040, { side: 60, sideAt: 0.9 }),
        span('pier', 682, 152, 740, 140), span('pier', 1012, 750, 1026, 802),
        // scattered rocks breaking the surface offshore
        rock(420, 305, 22, 26), rock(410, 350, 7, 8), rock(448, 358, 6, 6), rock(630, 328, 7, 8), rock(500, 160, 8, 8), rock(653, 45, 6, 6),
        rock(1065, 617, 10, 12), rock(880, 765, 6, 8), rock(925, 750, 6, 6), rock(755, 855, 9, 12), rock(868, 942, 20, 24), rock(1070, 850, 10, 12),
        rock(525, 510, 14, 14), rock(645, 650, 10, 12), rock(835, 535, 9, 10), rock(930, 520, 9, 12),
        // palm clusters and dark shade-tree clumps on the lawns
        feature('palm_grove', ...P([455, 600]), 0), feature('palm_grove', ...P([490, 675]), 0), feature('palm_grove', ...P([700, 450]), 0),
        feature('palm_grove', ...P([780, 495]), 0), feature('palm_grove', ...P([720, 665]), 0), feature('palm_grove', ...P([780, 690]), 0),
        feature('palm_grove', ...P([830, 372]), 0), feature('palm_grove', ...P([950, 870]), 0), feature('palm_grove', ...P([565, 150]), 0),
        feature('tree_grove', ...P([545, 220]), 0, { count: 6, radius: 22 }), feature('tree_grove', ...P([610, 180]), 0, { count: 5, radius: 20 }),
        feature('tree_grove', ...P([620, 440]), 0, { count: 6, radius: 24 }), feature('tree_grove', ...P([870, 545]), 0, { count: 4, radius: 18 }),
        feature('tree_grove', ...P([500, 700]), 0, { count: 5, radius: 22 }), feature('tree_grove', ...P([740, 690]), 0, { count: 5, radius: 20 }),
        feature('tree_grove', ...P([960, 870]), 0, { count: 4, radius: 16 }),
      );
      rough = 0.08;
      break;
    }
    case 'gilded_sands': { // hand-traced from the Gilded Sands chart + aerial: four sand islets round a sheltered lagoon
      // P() maps chart pixels (1080x607 reference, north up) to island units; k sets R = 400 across the ring
      R = 400;
      const k = R / 360, cx = 545, cz = 300;
      const P = ([x, z]) => [r1((x - cx) * k), r1((z - cz) * k)];
      const tr = (pts) => pts.map(P);
      // endpoint-to-endpoint props: deck length and heading come from the two traced points
      const span = (type, x1, z1, x2, z2, extra = {}) => {
        const [ax, az] = P([x1, z1]), [bx, bz] = P([x2, z2]);
        return feature(type, (ax + bx) / 2, (az + bz) / 2, Math.atan2(bx - ax, bz - az), { length: r1(Math.hypot(bx - ax, bz - az)), from: [ax, az], to: [bx, bz], ...extra });
      };
      const rock = (x, z, rPx, hPx, extra = {}) => feature('boulder', ...P([x, z]), 0, { radius: r1(rPx * k), height: r1(hPx * k), color: '#cdb38a', ...extra });
      // NW islet (largest): tall rounded block, harbour pier off its north-west corner
      coastline = tr([[280, 75], [320, 57], [355, 60], [380, 75], [395, 100], [400, 130], [400, 160], [385, 185], [365, 200],
        [362, 225], [360, 260], [352, 290], [340, 310], [320, 325], [295, 332], [265, 332], [245, 320], [222, 310],
        [205, 295], [202, 270], [205, 235], [204, 200], [205, 165], [205, 135], [215, 117], [240, 107], [265, 95]]);
      extraIslets = [
        // central islet: round, tavern plaza ringed by sandstone
        tr([[430, 330], [450, 300], [480, 287], [520, 280], [555, 282], [590, 295], [612, 320], [625, 350], [622, 380],
          [610, 410], [590, 435], [565, 447], [530, 450], [500, 440], [475, 425], [455, 405], [437, 380], [429, 355]]),
        // SW islet: leaning teardrop, narrow top, fat south end
        tr([[230, 390], [260, 372], [295, 370], [325, 382], [335, 410], [340, 450], [350, 480], [365, 500], [380, 520],
          [380, 550], [365, 570], [340, 575], [320, 565], [300, 540], [280, 520], [262, 500], [247, 470], [235, 440], [225, 410]]),
        // east islet: peanut with a pinched waist, T-dock on its east side
        tr([[780, 209], [817, 203], [861, 206], [880, 225], [886, 262], [880, 287], [874, 312], [867, 337], [874, 362],
          [883, 394], [886, 425], [874, 450], [855, 469], [817, 481], [780, 491], [752, 487], [741, 469], [749, 437],
          [761, 412], [771, 381], [771, 350], [771, 319], [771, 287], [774, 250], [772, 225]]),
      ];
      // the sheltered lagoon between the four islets reads as one pale reef flat
      reefFlats = [tr([[392, 150], [470, 250], [560, 262], [650, 285], [762, 290], [760, 420], [740, 480], [640, 450],
        [560, 470], [470, 470], [385, 525], [345, 440], [330, 380], [300, 350], [345, 320], [365, 240]])];
      // low dunes: 6-unit berm is sand, these swells carry the grass lawns
      peaks.push(peak(...P([330, 112]), 18, 44), peak(...P([300, 182]), 15, 32), peak(...P([302, 272]), 17, 38), peak(...P([240, 150]), 14, 26),
        peak(...P([530, 372]), 18, 62),
        peak(...P([287, 424]), 16, 30), peak(...P([318, 492]), 17, 44), peak(...P([348, 532]), 15, 26),
        peak(...P([812, 256]), 13, 30), peak(...P([808, 332]), 16, 32), peak(...P([796, 418]), 17, 38));
      features.push(
        // buildings (drawn 2.5x for outposts): tavern on the central plaza, shipwright by the NW harbour
        feature('tavern', ...P([530, 376]), Math.PI * 0.03), feature('shipwright', ...P([332, 104]), -0.45),
        feature('trading_post', ...P([262, 188]), 0.15), feature('trading_post', ...P([303, 270]), -0.2, { small: true }),
        feature('lookout', ...P([366, 168]), 0),
        // shore-to-shore plank bridges
        span('wood_bridge', 350, 195, 495, 300), span('wood_bridge', 257, 328, 262, 368),
        span('wood_bridge', 350, 487, 470, 400), span('wood_bridge', 612, 372, 774, 437),
        // piers: NW harbour (side shack near its head), SW pier and boardwalk, east T-dock, central stub
        span('pier', 270, 95, 195, 7, { side: 34, sideAt: 0.36 }),
        span('pier', 232, 412, 152, 455), span('pier', 222, 424, 272, 503), span('pier', 276, 497, 243, 518),
        span('pier', 874, 366, 996, 356), span('pier', 898, 372, 900, 455),
        span('pier', 566, 298, 577, 270),
        // sandstone clusters on each islet
        rock(250, 270, 25, 34), rock(282, 212, 15, 22), rock(340, 222, 14, 20), rock(352, 148, 10, 14), rock(285, 305, 15, 20),
        rock(210, 300, 10, 12), rock(325, 322, 10, 12), rock(395, 130, 8, 10),
        rock(480, 310, 14, 18), rock(530, 318, 12, 16), rock(580, 312, 14, 18), rock(440, 345, 12, 14), rock(540, 428, 16, 18),
        rock(582, 430, 14, 16), rock(607, 392, 10, 12), rock(455, 400, 10, 12),
        rock(262, 425, 20, 28), rock(300, 385, 12, 14), rock(360, 560, 10, 12), rock(280, 545, 8, 10),
        rock(805, 337, 22, 30), rock(864, 216, 12, 16), rock(786, 287, 10, 12), rock(858, 460, 8, 10), rock(745, 470, 8, 10),
        // rocks breaking the surface in the lagoon and offshore
        rock(592, 175, 12, 22), rock(720, 178, 9, 16), rock(461, 131, 5, 8), rock(489, 144, 5, 8),
        rock(455, 515, 9, 16), rock(527, 462, 5, 8), rock(608, 500, 5, 8), rock(420, 365, 6, 10),
        // palm clusters as in the aerial
        feature('palm_grove', ...P([380, 98]), 0), feature('palm_grove', ...P([215, 222]), 0), feature('palm_grove', ...P([335, 300]), 0),
        feature('palm_grove', ...P([452, 330]), 0), feature('palm_grove', ...P([608, 352]), 0),
        feature('palm_grove', ...P([242, 396]), 0), feature('palm_grove', ...P([332, 548]), 0),
        feature('palm_grove', ...P([786, 226]), 0), feature('palm_grove', ...P([868, 244]), 0),
        feature('palm_grove', ...P([762, 462]), 0), feature('palm_grove', ...P([862, 420]), 0),
        // dark shade-tree clumps on the lawns
        feature('tree_grove', ...P([360, 120]), 0, { count: 6, radius: 26 }), feature('tree_grove', ...P([300, 165]), 0, { count: 5, radius: 22 }),
        feature('tree_grove', ...P([225, 290]), 0, { count: 4, radius: 18 }), feature('tree_grove', ...P([330, 260]), 0, { count: 5, radius: 22 }),
        feature('tree_grove', ...P([470, 365]), 0, { count: 5, radius: 22 }), feature('tree_grove', ...P([590, 372]), 0, { count: 5, radius: 20 }),
        feature('tree_grove', ...P([312, 455]), 0, { count: 7, radius: 26 }), feature('tree_grove', ...P([330, 510]), 0, { count: 6, radius: 24 }),
        feature('tree_grove', ...P([800, 250]), 0, { count: 6, radius: 26 }), feature('tree_grove', ...P([830, 360]), 0, { count: 5, radius: 22 }),
        feature('tree_grove', ...P([800, 455]), 0, { count: 6, radius: 24 }),
      );
      rough = 0.08;
      break;
    }
    case 'crescent_harbor': { // tight C enclosing a deep harbor, high west horn, low east spit
      R = 410;
      coastline = crescent(rnd, R, Math.PI, { gap: 0.34, inner: 0.36, innerShift: 0.22, pts: 34 });
      peaks.push(peak(-R * 0.6, -R * 0.1, 310, R * 0.3), peak(R * 0.66, -R * 0.02, 75, R * 0.26), peak(0, -R * 0.72, 130, R * 0.24));
      features.push(feature('harbor', 0, R * 0.12, Math.PI, { radius: r1(R * 0.34) }), feature('dock', 0, -R * 0.02, Math.PI),
        feature('cave', -R * 0.6, -R * 0.35, 0), feature('palm_grove', R * 0.45, R * 0.2, 0),
        feature('waterfall', -R * 0.5, -R * 0.55, Math.PI), feature('ruins', -R * 0.5, -R * 0.1, 0));
      rough = 0.45;
      break;
    }
    case 'three_lobed': { // three lobes joined by sandy trails, ruined watchtowers north and south
      R = 430;
      coastline = blob(rnd, R, { wobble: 1.45, pts: 30 });
      peaks.push(peak(0, -R * 0.42, 190, R * 0.3), peak(-R * 0.44, R * 0.22, 165, R * 0.28), peak(R * 0.44, R * 0.26, 150, R * 0.28));
      features.push(feature('ruins', 0, -R * 0.4, 0), feature('ruins', R * 0.1, R * 0.45, 0), feature('lookout', -R * 0.45, R * 0.12, 0),
        feature('palm_grove', R * 0.24, R * 0.05, 0), feature('cave', R * 0.5, -R * 0.3, 0), feature('waterfall', 0, -R * 0.2, Math.PI * 0.2), dock());
      rough = 1.1;
      break;
    }
    case 'twin_headland': { // deep horseshoe between twin rocky headlands, lookout rock at the back
      R = 410;
      coastline = crescent(rnd, R, Math.PI, { gap: 0.42, inner: 0.4, innerShift: 0.24, pts: 30 });
      peaks.push(peak(-R * 0.56, -R * 0.12, 300, R * 0.26), peak(R * 0.56, -R * 0.12, 280, R * 0.25), peak(R * 0.05, -R * 0.58, 140, R * 0.2));
      features.push(feature('harbor', 0, R * 0.05, Math.PI, { radius: r1(R * 0.34) }), feature('lookout', 0, -R * 0.45, 0),
        feature('palm_grove', R * 0.18, R * 0.28, 0), feature('palm_grove', -R * 0.2, R * 0.3, 0), feature('cave', -R * 0.55, -R * 0.4, 0), dock());
      rough = 0.6;
      break;
    }
    case 'terraced_isle': { // stepped grassy plateaus, cliff walkways, waterfall and tidepools
      R = 430;
      coastline = blob(rnd, R, { wobble: 1.0, elong: 1.1, pts: 24 });
      peaks.push(peak(0, -R * 0.06, 390, R * 0.55), peak(-R * 0.4, R * 0.34, 210, R * 0.26));
      features.push(feature('sky_bridge', 0, -R * 0.08, 0, { span: r1(R * 0.55) }), feature('waterfall', R * 0.42, 0, Math.PI / 2),
        feature('tidepool', -R * 0.48, R * 0.22, 0), feature('tidepool', R * 0.5, R * 0.35, 0), feature('cave', 0, R * 0.42, 0),
        feature('palm_grove', -R * 0.3, R * 0.4, 0), feature('lookout', R * 0.18, -R * 0.4, 0), dock());
      profile = 'terrace'; rough = 0.9;
      break;
    }
    case 'deep_cove': { // circular cove behind a narrow north channel, tiered jungle cliffs
      R = 410;
      coastline = crescent(rnd, R, Math.PI * 0.02, { gap: 0.1, inner: 0.2, innerShift: 0.0, pts: 36 });
      peaks.push(peak(-R * 0.42, R * 0.2, 310, R * 0.3), peak(R * 0.42, R * 0.24, 280, R * 0.28), peak(0, R * 0.56, 180, R * 0.3));
      features.push(feature('waterfall', 0, R * 0.22, Math.PI), feature('palm_grove', -R * 0.2, R * 0.5, 0),
        feature('cave', R * 0.45, R * 0.05, 0), feature('dock', 0, R * 0.02, Math.PI), feature('ruins', -R * 0.35, R * 0.35, 0));
      profile = 'terrace'; rough = 0.75;
      break;
    }
    case 'mossy_peak': { // lush central peak, west waterfall and a skull-shaped outcrop
      R = 400;
      coastline = blob(rnd, R, { wobble: 0.95, pts: 22 });
      peaks.push(peak(0, -R * 0.06, 360, R * 0.48), peak(R * 0.42, R * 0.3, 170, R * 0.24));
      features.push(feature('waterfall', -R * 0.5, 0, -Math.PI / 2), feature('skull_rock', R * 0.3, R * 0.42, 0.6),
        feature('palm_grove', -R * 0.28, R * 0.28, 0), feature('cave', 0, -R * 0.4, 0), dock());
      rough = 0.8;
      break;
    }
    case 'promontory': { // steep promontory tapering to a sandy southern spit with a lookout
      R = 440;
      coastline = blob(rnd, R, { elong: 2.3, rot: Math.PI * 0.5, wobble: 0.5, pts: 22 });
      peaks.push(peak(0, -R * 0.42, 340, R * 0.28), peak(0, R * 0.06, 130, R * 0.22));
      features.push(feature('lookout', 0, -R * 0.4, 0), feature('palm_grove', 0, R * 0.62, 0), feature('cave', 0, -R * 0.15, 0), dock());
      profile = 'spires'; rough = 0.4;
      break;
    }
    case 'isthmus': { // twin lobes joined by a sandy isthmus, ruined pillars and a wreck on the reef
      R = 440;
      const rot = Math.PI / 2;
      coastline = twinLobe(rnd, R, rot);
      const [ax, az] = polar(rot, R * 0.55), [bx, bz] = polar(rot + Math.PI, R * 0.55);
      peaks.push(peak(ax, az, 210, R * 0.3), peak(bx, bz, 190, R * 0.28));
      features.push(feature('ruins', 0, 0, 0), feature('ruins', bx * 0.6, bz * 0.6, 0),
        feature('beached_galleon', ...polar(rot + Math.PI * 0.7, R * 0.98), 0.4, { length: 130 }),
        feature('palm_grove', 0, R * 0.3, 0), feature('cave', ax * 0.8, az * 0.8, 0), dock());
      rough = 0.55;
      break;
    }
    case 'hollow_hill': { // tall limestone hill with a sea arch into a grassy grotto
      R = 400;
      coastline = blob(rnd, R, { wobble: 0.9, pts: 24 });
      peaks.push(peak(0, -R * 0.1, 350, R * 0.6), peak(R * 0.44, R * 0.2, 190, R * 0.26));
      features.push(feature('stone_arch', 0, R * 0.34, Math.PI, { span: 200, scale: 1.7 }), feature('cave', 0, R * 0.34, Math.PI),
        feature('palm_grove', 0, -R * 0.02, 0), feature('waterfall', -R * 0.45, -R * 0.1, -Math.PI / 2), feature('ruins', R * 0.3, -R * 0.3, 0), dock());
      profile = 'terrace'; rough = 0.8;
      break;
    }
    case 'wreck_bay': { // wide sandbar bay with a huge tilted galleon in the shallows
      R = 420;
      coastline = crescent(rnd, R, Math.PI, { gap: 0.72, inner: 0.5, innerShift: 0.0, pts: 30 });
      peaks.push(peak(-R * 0.6, -R * 0.42, 170, R * 0.3), peak(R * 0.6, -R * 0.42, 150, R * 0.28));
      features.push(feature('bay', 0, R * 0.05, Math.PI, { radius: r1(R * 0.44) }),
        feature('beached_galleon', 0, R * 0.06, 0.45, { length: 170 }), feature('shipwreck_debris', R * 0.2, R * 0.28, 0.8),
        feature('palm_grove', -R * 0.35, -R * 0.1, 0), feature('dock', R * 0.5, -R * 0.1, Math.PI / 2));
      rough = 0.4;
      break;
    }
    case 'ringed_basin': { // ringed rocky rim around a sunken overgrown basin with ruins
      R = 420;
      coastline = blob(rnd, R, { wobble: 0.45, pts: 28 });
      peaks.push(peak(0, 0, 210, R * 0.95), peak(-R * 0.6, 0, 240, R * 0.22), peak(R * 0.6, 0, 230, R * 0.22));
      features.push(feature('lagoon', 0, 0, 0, { radius: r1(R * 0.34) }), feature('ruins', 0, 0, 0),
        feature('palm_grove', -R * 0.22, -R * 0.14, 0), feature('cave', R * 0.62, 0, 0), feature('lookout', 0, -R * 0.62, 0), dock());
      rough = 0.55;
      break;
    }
    case 'cliff_arch': { // jagged northern ridge, sweeping arch over the eastern cove, catwalks
      R = 410;
      coastline = blob(rnd, R, { wobble: 1.15, pts: 22 });
      peaks.push(peak(-R * 0.12, -R * 0.44, 340, R * 0.32), peak(R * 0.24, -R * 0.18, 265, R * 0.28), peak(-R * 0.4, 0, 180, R * 0.26));
      features.push(feature('stone_arch', R * 0.5, R * 0.12, Math.PI * 0.55, { span: 220, scale: 1.9 }),
        feature('sky_bridge', 0, -R * 0.28, 0, { span: r1(R * 0.6) }), feature('rope_bridge', -R * 0.2, -R * 0.05, 0, { span: r1(R * 0.4) }),
        feature('palm_grove', R * 0.15, R * 0.35, 0), feature('cave', -R * 0.45, -R * 0.2, 0), dock());
      profile = 'spires'; rough = 1.1;
      break;
    }
    case 'basalt_spine': { // steep north-south basalt spine, sheer east cliffs, western landing
      R = 430;
      coastline = blob(rnd, R, { wobble: 0.6, elong: 1.55, rot: 0, pts: 22 });
      peaks.push(peak(0, -R * 0.4, 390, R * 0.28), peak(0, 0, 340, R * 0.27), peak(0, R * 0.4, 310, R * 0.25));
      features.push(feature('lookout', 0, -R * 0.4, 0), feature('palm_grove', -R * 0.62, 0, 0),
        feature('cave', R * 0.5, -R * 0.1, 0), feature('geyser', R * 0.2, R * 0.3, 0), feature('dock', -R * 0.86, R * 0.05, -Math.PI / 2));
      profile = 'basalt'; rough = 0.5;
      break;
    }
    case 'dark_crag': { // jagged dark rock, high central crag, skull cliff and windy flats
      R = 400;
      coastline = blob(rnd, R, { wobble: 1.4, pts: 18 });
      peaks.push(peak(0, -R * 0.1, 350, R * 0.28), peak(R * 0.35, R * 0.3, 150, R * 0.24));
      features.push(feature('skull_rock', 0, -R * 0.1, 0), feature('ruins', R * 0.42, R * 0.28, 0),
        feature('shipwreck_debris', -R * 0.45, R * 0.42, 0), feature('cave', -R * 0.3, -R * 0.4, 0), dock());
      profile = 'basalt'; rough = 1.3;
      break;
    }
    case 'sunken_grove': { // hollowed basin ringed by overhanging rims, gnarled grove inside
      R = 410;
      coastline = blob(rnd, R, { wobble: 1.05, pts: 24 });
      peaks.push(peak(-R * 0.58, 0, 310, R * 0.3), peak(R * 0.58, 0, 290, R * 0.3), peak(0, R * 0.52, 200, R * 0.28));
      features.push(feature('hollow', 0, 0, 0), feature('palm_grove', 0, 0.0, 0), feature('ruins', R * 0.28, -R * 0.18, 0),
        feature('cave', 0, R * 0.5, 0), feature('waterfall', -R * 0.5, -R * 0.2, Math.PI * 0.5), dock());
      profile = 'spires'; rough = 1.0;
      break;
    }
    case 'volcano':
    case 'volcano_ridge': {
      const ridge = loc.archetype === 'volcano_ridge';
      coastline = blob(rnd, R, { elong: ridge ? 1.9 : 1, rot: rnd() * Math.PI, wobble: 1 });
      peaks.push(peak(0, 0, 300 + rnd() * 120, R * 0.55));
      if (ridge) peaks.push(peak(R * 0.34, R * 0.2, 210, 130), peak(-R * 0.3, -R * 0.26, 180, 110));
      features.push(feature('caldera', 0, 0, 0, { radius: r1(R * 0.2) }));
      const n = 3 + Math.floor(rnd() * 3);
      for (let i = 0; i < n; i++) { const h = rnd() * TAU; const [x, z] = polar(h, R * 0.45); features.push(feature('lava_flow', x, z, h, { length: r1(R * 0.4) })); }
      features.push(feature('geyser', ...innerPoint(rnd, R, 0.6), 0), feature('geyser', ...innerPoint(rnd, R, 0.5), 0),
        feature('ash_field', ...innerPoint(rnd, R, 0.7), 0), dock());
      rough = 1.15;
      break;
    }
    case 'volcanic_small': {
      coastline = blob(rnd, R, { wobble: 1 });
      peaks.push(peak(0, 0, 120 + rnd() * 80, R * 0.5));
      if (rnd() < 0.55) features.push(feature('caldera', 0, 0, 0, { radius: r1(R * 0.18) }));
      features.push(feature(rnd() < 0.5 ? 'geyser' : 'ash_field', ...innerPoint(rnd, R), 0));
      break;
    }
    default: {
      if (loc.type === 'seapost') {
        coastline = octagon(R);
        features.push(feature('merchant_stall', 0, 0, 0), feature('dock', 0, R, Math.PI), feature('lantern_post', R * 0.6, -R * 0.6, 0));
      } else if (loc.type === 'sea_fort') {
        coastline = blob(rnd, R, { wobble: 1.2, pts: 12 });
        peaks.push(peak(0, 0, 60, R * 0.8));
        features.push(feature('lantern_tower', 0, 0, 0, { height: 180 }), feature('fort_battlement', 0, 0, 0, { radius: r1(R * 0.8) }), feature('dock', 0, R, Math.PI));
      } else if (loc.type === 'sunken_shrine' || loc.type === 'sunken_treasury') {
        coastline = blob(rnd, R, { wobble: 1.3, pts: 14 });
        peaks.push(peak(0, 0, 70, R * 0.7));
        features.push(feature(loc.type === 'sunken_shrine' ? 'shrine_entrance' : 'treasury_door', 0, R * 0.6, Math.PI), feature('mer_statue', 0, -R * 0.3, 0));
      } else if (loc.type === 'fort') {
        coastline = blob(rnd, R, { wobble: 0.7 });
        peaks.push(peak(0, 0, 110, R * 0.6));
        features.push(feature('fort_battlement', 0, 0, 0, { radius: r1(R * 0.5) }), feature('skull_tower', 0, -R * 0.15, 0), dock());
      } else if (loc.type === 'outpost') {
        coastline = blob(rnd, R, { wobble: 0.8, elong: 1 + rnd() * 0.6, rot: rnd() * Math.PI });
        peaks.push(peak(...innerPoint(rnd, R, 0.35), 140, 170));
        features.push(feature('tavern', ...innerPoint(rnd, R, 0.3), 0), feature('merchant_stall', ...innerPoint(rnd, R, 0.4), 0),
          feature('shipwright', ...innerPoint(rnd, R, 0.4), 0), dock());
      } else {
        const big = loc.type === 'large_island';
        coastline = blob(rnd, R, { wobble: 1, elong: 1 + rnd() * (big ? 0.8 : 0.5), rot: rnd() * Math.PI, pts: big ? 24 : 16 });
        const np = big ? 2 + Math.floor(rnd() * 2) : 1;
        for (let i = 0; i < np; i++) peaks.push(peak(...innerPoint(rnd, R, 0.4), (big ? 90 : 40) + rnd() * (big ? 110 : 50), R * (0.3 + rnd() * 0.2)));
        const extras = pickFeatures(rnd, ['palm_grove', 'cave', 'waterfall', 'ruins', 'skull_rock', 'shipwreck_debris', 'lookout', 'tidepool'], big ? 3 : 1);
        for (const t of extras) features.push(feature(t, ...innerPoint(rnd, R, t === 'shipwreck_debris' ? 0.9 : 0.5), rnd() * TAU));
        if (big) features.push(dock());
      }
    }
  }
  if (!hooks && EXTRA_HOOKS[loc.id]) hooks = EXTRA_HOOKS[loc.id];
  const bp = { radius: r1(R), coastline, peaks, features };
  if (extraIslets) bp.islets = extraIslets;
  if (reefFlats) bp.reef_flats = reefFlats;
  if (ridges) bp.ridges = ridges;
  if (wingSlots) bp.wing_slots = wingSlots;
  if (hooks) bp.hooks = hooks;
  if (signature) bp.signature = signature;
  if (profile) bp.profile = profile;
  if (rough !== 1) bp.rough = rough;
  return bp;
}

// ───────────────────────────── Build ─────────────────────────────
const reserved = new Map();
for (const d of DECORATIONS) {
  const { col, row } = cellOf(d.grid);
  for (let dc = -d.radius_cells; dc <= d.radius_cells; dc++)
    for (let dr = -d.radius_cells; dr <= d.radius_cells; dr++) reserved.set(`${col + dc},${row + dr}`, d.type);
}
const locations = [];
const ids = new Set();
const cells = new Set();
// Conversions (settled <-> wild) that bring each region to its outpost quota.
const RETYPE = { 'M-8': { type: 'large_island', name: 'Daggerfang Ridge' }, 'Q-17': { type: 'large_island', name: 'Elder Spires' }, 'P-7': { type: 'outpost' }, 'E-17': { type: 'outpost' } };
for (const row of TABLE) { const rt = RETYPE[row[0]]; if (rt) { row[3] = rt.type; if (rt.name) row[2] = rt.name; } }
for (const [grid, fixedId, name, type, archetype0] of TABLE) {
  const archetype = DESIGN[grid] ? `d:${DESIGN[grid]}` : archetype0;
  const id = fixedId || slug(name);
  if (ids.has(id)) throw new Error(`Duplicate id ${id}`);
  ids.add(id);
  const { col, row } = cellOf(grid);
  const key = `${col},${row}`;
  if (cells.has(key)) throw new Error(`Duplicate grid square ${grid}`);
  if (reserved.has(key)) throw new Error(`${grid} collides with decoration ${reserved.get(key)}`);
  cells.add(key);
  const region = regionAt(col, row);
  let arch = archetype;
  if (!arch && region === 'cinder_reach' && type === 'small_island') arch = 'volcanic_small';
  const loc = { id, name, type, region, archetype: arch, grid };
  const rnd = mulberry32(hashString(id));
  const bp = blueprintFor(loc, rnd);
  locations.push({
    id, name, type,
    grid: gridName(col, row), col, row,
    x: col * CELL + CELL / 2,
    z: row * CELL + CELL / 2,
    region,
    icon: (arch && LANDMARK_ICONS[arch]) || ICONS[type],
    volcanic: bp.features.some((f) => f.type === 'caldera'),
    tradeable: ['guild_hideout', 'outpost', 'seapost'].includes(type),
    blueprint: bp,
  });
}
// Redesigned islands are nudged off their cell centres so the chart layout changes too (kept well inside the cell).
const MOVES = { 'K-11': [190, -150], 'F-7': [-170, 130], 'D-10': [150, 170], 'J-18': [-130, -170], 'M-8': [210, 110] };
for (const l of locations) { const m = MOVES[l.grid]; if (m) { l.x += m[0]; l.z += m[1]; } }
// Every other island drifts off its cell centre too (seeded, up to ~170 units), shrunk until no island edge comes within 60 of another.
{
  const rad = (l) => l.blueprint.radius || 300;
  const gapTo = (l, x, z) => Math.min(...locations.filter((o) => o !== l).map((o) => Math.hypot(o.x - x, o.z - z) - rad(l) - rad(o)));
  for (const l of locations) {
    if (MOVES[l.grid]) continue;
    const r = mulberry32(hashString(`${l.id}:drift`));
    let dx = (r() - 0.5) * 340, dz = (r() - 0.5) * 340;
    for (let k = 0; k < 6 && gapTo(l, l.x + dx, l.z + dz) < 60 && gapTo(l, l.x + dx, l.z + dz) < gapTo(l, l.x, l.z); k++) { dx /= 2; dz /= 2; }
    if (gapTo(l, l.x + dx, l.z + dz) >= Math.min(60, gapTo(l, l.x, l.z))) { l.x += r1(dx); l.z += r1(dz); }
  }
}
locations.sort((a, b) => a.row - b.row || a.col - b.col);

const world = {
  meta: {
    title: 'Keg Lords Archipelago',
    guild_name: "Keg Legend's Fortune",
    version: 1,
    grid: { columns: LETTERS.split(''), rows: N, cell_size: CELL },
    world_size: { x: N * CELL, z: N * CELL },
    units: 'world units (1 grid square = 1000)',
    heading_convention: '0 rad = north (-z), clockwise positive; dx = sin(h)*r, dz = -cos(h)*r',
    origin: 'A-1 top-left corner is (0,0); +x east, +z south',
    blueprint_notes: 'coastline is a closed polygon (optional islets[] holds extra polygons) of [dx,dz] offsets from the location centre. Renderers apply src/core/islandShape.js detailCoastline() for identical seeded fractal shorelines in 2D and 3D.',
  },
  home_outpost_id: 'guild_arena_k11',
  world_events: WORLD_EVENTS,
  regions: REGIONS,
  decorations: DECORATIONS.map((d) => { const { col, row } = cellOf(d.grid); return { ...d, x: col * CELL + CELL / 2, z: row * CELL + CELL / 2 }; }),
  locations,
};

const outPath = fileURLToPath(new URL('../src/data/worldMap.json', import.meta.url));
writeFileSync(outPath, JSON.stringify(world, null, 1) + '\n');
const counts = locations.reduce((m, l) => ((m[l.type] = (m[l.type] || 0) + 1), m), {});
console.log(`Wrote ${locations.length} locations`, counts);
