// Generates src/data/worldMap.json deterministically.
// Every location gets a geometry blueprint (coastline, inner_waters, peaks, features)
// in world units relative to its centre, shared by the 2D chart and the Phase 2 3D mesh.
//   node scripts/buildWorld.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const SQUARE = 1000;
const COLS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

// ---------- deterministic helpers ----------
function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const r1 = (n) => Math.round(n);
const DEG = Math.PI / 180;
// heading: 0 = north (-z), 90 = east (+x)
const dir = (h) => [Math.sin(h * DEG), -Math.cos(h * DEG)];

// smooth radial noise from a few sine harmonics
function radialNoise(rand, rough) {
  const harmonics = [2, 3, 5, 7].map((k) => ({ k, p: rand() * Math.PI * 2, a: (rand() * 0.6 + 0.4) / k }));
  const norm = harmonics.reduce((s, h) => s + h.a, 0);
  return (t) => 1 + (rough * harmonics.reduce((s, h) => s + h.a * Math.sin(h.k * t + h.p), 0)) / norm;
}

function polar(r, rand, { n = 32, rough = 0.2, profile = () => 1, rot = 0 } = {}) {
  const noise = radialNoise(rand, rough);
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    const rr = r * noise(t) * profile(t);
    const a = t + rot * DEG;
    pts.push([r1(Math.sin(a) * rr), r1(-Math.cos(a) * rr)]);
  }
  return pts;
}

// Crescent / horseshoe: an arc of land whose open mouth faces `heading`.
function arcLand(r, rand, { heading = 180, gap = 100, thickness = 0.45, n = 22, rough = 0.12 } = {}) {
  const noise = radialNoise(rand, rough);
  const start = heading + gap / 2;
  const end = heading + 360 - gap / 2;
  const outer = [];
  const inner = [];
  for (let i = 0; i <= n; i++) {
    const h = start + ((end - start) * i) / n;
    const [sx, sz] = dir(h);
    const rr = r * noise(h * DEG);
    // taper the horns of the crescent
    const edge = Math.min(i, n - i) / n;
    const th = thickness * (0.35 + 0.65 * Math.min(1, edge * 3));
    outer.push([r1(sx * rr), r1(sz * rr)]);
    inner.push([r1(sx * rr * (1 - th)), r1(sz * rr * (1 - th))]);
  }
  return outer.concat(inner.reverse());
}

function peaksFor(r, rand, count, maxH, spread = 0.45) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const a = rand() * Math.PI * 2;
    const d = rand() * r * spread;
    out.push({ dx: r1(Math.sin(a) * d), dz: r1(-Math.cos(a) * d), height: r1(maxH * (0.45 + rand() * 0.55)), radius: r1(r * (0.25 + rand() * 0.2)) });
  }
  return out.sort((a, b) => b.height - a.height);
}

const at = (heading, dist, type, extra = {}) => {
  const [x, z] = dir(heading);
  return { type, dx: r1(x * dist), dz: r1(z * dist), heading, ...extra };
};

// ---------- shape builders ----------
function buildBlueprint(loc, rand) {
  const r = loc.radius;
  const s = loc.shape;
  const bp = { coastline: [], inner_waters: [], peaks: [], features: [] };
  const h = loc.heading ?? 180;
  switch (s) {
    case 'crescent':
      bp.coastline = arcLand(r, rand, { heading: h, gap: 110, thickness: 0.42 });
      bp.peaks = [{ ...at(h + 180, r * 0.72, 'peak'), height: r1(60 + rand() * 90), radius: r1(r * 0.25) }].map(({ dx, dz, height, radius }) => ({ dx, dz, height, radius }));
      bp.features.push(at(h, r * 0.35, 'harbor_mouth'));
      break;
    case 'horseshoe':
      bp.coastline = arcLand(r, rand, { heading: h, gap: 64, thickness: 0.52 });
      bp.peaks = [h + 120, h + 180, h + 240].map((hh) => { const p = at(hh, r * 0.74, 'p'); return { dx: p.dx, dz: p.dz, height: r1(50 + rand() * 80), radius: r1(r * 0.18) }; });
      bp.features.push(at(h, r * 0.2, 'sheltered_bay'));
      break;
    case 'ring': {
      bp.coastline = polar(r, rand, { n: 36, rough: 0.12 });
      bp.inner_waters.push({ kind: 'lagoon', points: polar(r * 0.55, rand, { n: 24, rough: 0.15 }) });
      bp.peaks = [60, 200, 300].map((hh) => { const p = at(hh, r * 0.8, 'p'); return { dx: p.dx, dz: p.dz, height: r1(40 + rand() * 70), radius: r1(r * 0.14) }; });
      break;
    }
    case 'twin':
      bp.coastline = polar(r, rand, { n: 36, rough: 0.12, rot: h, profile: (t) => 0.5 + 0.5 * Math.pow(Math.abs(Math.cos(t)), 0.55) });
      bp.peaks = [0, 180].map((hh) => { const p = at(h + hh, r * 0.6, 'p'); return { dx: p.dx, dz: p.dz, height: r1(80 + rand() * 90), radius: r1(r * 0.25) }; });
      break;
    case 'peninsula':
      bp.coastline = polar(r, rand, { n: 34, rough: 0.16, rot: h, profile: (t) => 0.42 + 0.58 * Math.pow(Math.abs(Math.cos(t)), 0.8) });
      bp.peaks = peaksFor(r, rand, 2, 140, 0.35);
      break;
    case 'caldera':
      bp.coastline = polar(r, rand, { n: 30, rough: 0.22 });
      bp.inner_waters.push({ kind: loc.volcano ? 'lava' : 'lagoon', points: polar(r * 0.28, rand, { n: 14, rough: 0.2 }) });
      bp.peaks = [0, 120, 240].map((hh) => { const p = at(hh + rand() * 40, r * 0.42, 'p'); return { dx: p.dx, dz: p.dz, height: r1(150 + rand() * 120), radius: r1(r * 0.22) }; });
      if (loc.volcano) bp.features.push({ type: 'volcano_vent', dx: 0, dz: 0, heading: 0 });
      break;
    case 'fort':
      bp.coastline = polar(r, rand, { n: 10, rough: 0.12 });
      bp.peaks = [{ dx: 0, dz: 0, height: r1(50 + rand() * 30), radius: r1(r * 0.4) }];
      bp.features.push({ type: 'fort_keep', dx: 0, dz: 0, heading: r1(rand() * 360) }, at(r1(rand() * 360), r * 0.6, 'watchtower'), at(r1(rand() * 360), r * 0.7, 'cannon_battery'));
      break;
    case 'phantom':
      bp.coastline = polar(r, rand, { n: 9, rough: 0.35 });
      bp.peaks = [{ dx: 0, dz: 0, height: 60, radius: r1(r * 0.5) }];
      bp.features.push({ type: 'phantom_tower', dx: 0, dz: 0, heading: 0 });
      break;
    case 'rock':
      bp.coastline = polar(r, rand, { n: 9, rough: 0.3 });
      bp.peaks = [{ dx: 0, dz: 0, height: r1(25 + rand() * 20), radius: r1(r * 0.6) }];
      break;
    case 'spire':
      bp.coastline = polar(r, rand, { n: 14, rough: 0.28 });
      bp.peaks = [{ dx: 0, dz: 0, height: r1(140 + rand() * 60), radius: r1(r * 0.35) }];
      break;
    case 'blob':
    default:
      bp.coastline = polar(r, rand, { n: 30, rough: loc.type === 'small_island' ? 0.28 : 0.22, rot: rand() * 360 });
      bp.peaks = peaksFor(r, rand, loc.type === 'small_island' ? 1 : 3, loc.type === 'small_island' ? 45 : 150);
  }
  return bp;
}

// ---------- regions ----------
const REGIONS = {
  verdant_shallows: {
    name: 'The Verdant Shallows',
    description: 'Warm turquoise shallows, white-sand cays and palm-crowned hills.',
    palette: { sea: '#bfe0d4', shallows: '#9fd6c4', sand: '#ead9a6', grass: '#8fbf6a', rock: '#a99c7c', peak: '#6f8f4e', tint: 'rgba(110,190,160,0.10)' },
  },
  elder_isles: {
    name: 'The Elder Isles',
    description: 'Cold grey-green waters and ruin-strewn granite isles of an older age.',
    palette: { sea: '#c6d3d6', shallows: '#a9c1c4', sand: '#d8cca6', grass: '#7f9a72', rock: '#8e8c80', peak: '#6a6d62', tint: 'rgba(120,140,150,0.10)' },
  },
  thornwilds: {
    name: 'The Thornwilds',
    description: 'Murky jade channels, mangrove jungles and twisted bone-white rock.',
    palette: { sea: '#bccbb2', shallows: '#a3b892', sand: '#cdbd8a', grass: '#5d7f45', rock: '#8a7f66', peak: '#46613a', tint: 'rgba(80,120,60,0.11)' },
  },
  cinder_reach: {
    name: 'The Cinder Reach',
    description: 'Ash-choked red seas, black-sand shores and erupting calderas.',
    palette: { sea: '#d4bfb2', shallows: '#c4a99a', sand: '#5b4b45', grass: '#6b5e4a', rock: '#3f3431', peak: '#2b2220', lava: '#e0582a', tint: 'rgba(170,70,40,0.12)' },
  },
};
function regionFor(col, row) {
  if (col >= 20) return 'cinder_reach';
  if (col <= 8) return 'verdant_shallows';
  return row <= 12 ? 'elder_isles' : 'thornwilds';
}

const RADIUS = { guild_hideout: 360, landmark: 220, uncharted: 200, outpost: 330, seapost: 110, fort: 170, phantom_fort: 110, large_island: 380, small_island: 170, sunken_shrine: 60, sunken_vault: 70 };
const DEFAULT_SHAPE = { fort: 'fort', phantom_fort: 'phantom', seapost: 'rock', sunken_shrine: 'rock', sunken_vault: 'rock', small_island: 'blob', large_island: 'blob', outpost: 'blob', landmark: 'blob', uncharted: 'blob' };

// [id, name, type, grid, { shape, heading, volcano, features, description }]
const L = [
  // Crew hideout
  ['kegholm', 'Kegholm Hideout', 'guild_hideout', 'K-11', { shape: 'crescent', heading: 180,
    description: 'The Keg Lords\' walled harbour: a keg-stacked lighthouse tavern, drydock slips and the guild treasury vault.',
    features: [at(0, 230, 'keg_lighthouse'), at(0, 80, 'tavern'), at(90, 210, 'drydock'), at(270, 210, 'armory'), at(180, 140, 'dock', { heading: 180 }), at(330, 250, 'signal_beacon')] }],
  // Special & uncharted landmarks
  ['gallows_rock', 'Gallows Rock', 'landmark', 'I-12', { shape: 'spire', description: 'A lone basalt needle crowned by an old gibbet and a bounty board.', features: [at(0, 40, 'gallows'), at(200, 120, 'bounty_board')] }],
  ['rusted_anchor_redoubt', 'Rusted Anchor Redoubt', 'landmark', 'L-14', { shape: 'blob', description: 'A collapsed shore battery wrapped around a colossal rusted anchor.', features: [at(45, 60, 'giant_anchor'), at(220, 120, 'ruin')] }],
  ['uncharted_k9', 'Uncharted Island (K-9)', 'uncharted', 'K-9', { shape: 'blob', description: 'Missing from every chart. A weathered stone hound keeps watch over a buried something.', features: [at(30, 60, 'hound_memorial', { heading: 210 })] }],
  // Outposts
  ['port_halyard', 'Port Halyard', 'outpost', 'D-10', { shape: 'crescent', heading: 90, features: [at(90, 120, 'dock', { heading: 90 }), at(270, 150, 'tavern'), at(300, 200, 'shipwright')] }],
  ['mossgate', 'Mossgate Outpost', 'outpost', 'F-6', { shape: 'blob', features: [at(180, 300, 'dock', { heading: 180 }), at(0, 60, 'tavern'), at(80, 150, 'windmill')] }],
  ['brineward', 'Brineward Outpost', 'outpost', 'J-19', { shape: 'horseshoe', heading: 270, features: [at(270, 60, 'dock', { heading: 270 }), at(90, 200, 'tavern'), at(0, 220, 'lighthouse')] }],
  ['copperbell', 'Copperbell Outpost', 'outpost', 'Q-17', { shape: 'blob', features: [at(0, 300, 'dock', { heading: 0 }), at(180, 80, 'bell_tower'), at(120, 150, 'tavern')] }],
  ['gullwatch', 'Gullwatch Outpost', 'outpost', 'R-7', { shape: 'crescent', heading: 0, features: [at(0, 100, 'dock', { heading: 0 }), at(180, 220, 'lighthouse'), at(140, 180, 'tavern')] }],
  ['sablecrest', 'Sablecrest Outpost', 'outpost', 'M-7', { shape: 'twin', heading: 90, features: [at(180, 200, 'dock', { heading: 180 }), at(90, 200, 'tavern'), at(270, 200, 'shipwright')] }],
  ['emberfall', 'Emberfall Outpost', 'outpost', 'V-17', { shape: 'caldera', features: [at(270, 300, 'dock', { heading: 270 }), at(90, 200, 'forge'), at(30, 220, 'tavern')] }],
  // Seaposts
  ...[['driftwood_exchange', 'Driftwood Exchange', 'B-7'], ['lodestar_post', 'Lodestar Post', 'H-10'], ['tidewrack_trading', 'Tidewrack Trading Post', 'E-18'], ['saltpenny_stall', 'Saltpenny Stall', 'L-16'],
      ['bellbuoy_post', 'Bellbuoy Post', 'S-10'], ['fernwhistle_store', 'Fernwhistle Store', 'O-4'], ['cinderlamp_bazaar', 'Cinderlamp Bazaar', 'Y-12'], ['ashmarket_post', 'Ashmarket Post', 'U-20']]
    .map(([id, name, g]) => [id, name, 'seapost', g, { features: [{ type: 'stilt_shop', dx: 0, dz: 0, heading: 0 }, at(180, 90, 'dock', { heading: 180 })] }]),
  // Skeleton forts
  ...[['gravelmouth_fort', 'Gravelmouth Fort', 'C-6'], ['thornkeep', 'Thornkeep', 'I-8'], ['limpet_bastion', 'Limpet Bastion', 'E-14'], ['rookspire_keep', 'Rookspire Keep', 'H-17'],
      ['gullskull_hold', 'Gullskull Hold', 'O-17'], ['ironjaw_keep', 'Ironjaw Keep', 'P-9'], ['wraithwatch_tower', 'Wraithwatch Tower', 'L-6'], ['saltfang_redoubt', 'Saltfang Redoubt', 'P-5'], ['slagwall_fortress', 'Slagwall Fortress', 'Z-11']]
    .map(([id, name, g]) => [id, name, 'fort', g, {}]),
  // Phantom sea forts
  ...[['pale_crown_fort', 'Pale Crown Fortress', 'J-5'], ['frostjaw_fort', 'Frostjaw Fortress', 'B-11'], ['gloomharbor_fort', 'Gloomharbor Fortress', 'A-21'], ['hollowgold_fort', 'Hollowgold Fortress', 'F-21'],
      ['turncoat_fort', 'Turncoat\'s Fortress', 'S-5'], ['lastmercy_fort', 'Last Mercy Fortress', 'P-13']]
    .map(([id, name, g]) => [id, name, 'phantom_fort', g, {}]),
  // Large islands
  ['corsairs_crescent', 'Corsair\'s Crescent', 'large_island', 'F-3', { shape: 'crescent', heading: 180, description: 'A south-facing crescent harbour hiding a waterfall cave.', features: [at(0, 260, 'waterfall'), at(300, 280, 'cave')] }],
  ['hammock_isle', 'Hammock Isle', 'large_island', 'C-3', { features: [at(100, 200, 'camp')] }],
  ['foghorn_cove', 'Foghorn Cove', 'large_island', 'G-11', { shape: 'horseshoe', heading: 270, features: [at(90, 300, 'lighthouse')] }],
  ['mistral_point', 'Mistral Point', 'large_island', 'H-6', { shape: 'peninsula', heading: 45, features: [at(45, 330, 'windmill')] }],
  ['horseshoe_haven', 'Horseshoe Haven', 'large_island', 'B-9', { shape: 'horseshoe', heading: 90, description: 'A deep horseshoe bay that shelters ships from every wind but the east.', features: [at(270, 280, 'shipwreck')] }],
  ['pearlwind_isle', 'Pearlwind Isle', 'large_island', 'B-14', { features: [at(0, 150, 'grotto')] }],
  ['lanternfall_ridge', 'Lanternfall Ridge', 'large_island', 'F-12', { shape: 'peninsula', heading: 135, features: [at(135, 320, 'lighthouse')] }],
  ['bramble_bluffs', 'Bramble Bluffs', 'large_island', 'E-16', { shape: 'twin', heading: 30, features: [at(30, 0, 'rope_bridge')] }],
  ['gullhaven', 'Gullhaven', 'large_island', 'G-15', { features: [at(200, 200, 'ruin')] }],
  ['mangrove_maw', 'Mangrove Maw', 'large_island', 'H-21', { shape: 'crescent', heading: 0, features: [at(180, 250, 'mangrove')] }],
  ['ringtide_lagoon', 'Ringtide Lagoon', 'large_island', 'L-21', { shape: 'ring', description: 'A ring of land around a still lagoon, pierced by sea arches to the north and south.', features: [at(0, 300, 'sea_arch', { heading: 0 }), at(180, 300, 'sea_arch', { heading: 180 })] }],
  ['serpents_coil', 'Serpent\'s Coil', 'large_island', 'K-17', { shape: 'twin', heading: 120, features: [at(300, 250, 'serpent_statue')] }],
  ['hollowstone_arch', 'Hollowstone Arch', 'large_island', 'M-17', { description: 'A great natural stone arch spans its western cove.', features: [at(270, 330, 'stone_arch', { heading: 270 })] }],
  ['thornback_ridge', 'Thornback Ridge', 'large_island', 'P-20', { shape: 'peninsula', heading: 160, features: [at(160, 200, 'bone_spires')] }],
  ['leviathans_rest', 'Leviathan\'s Rest', 'large_island', 'R-12', { description: 'Bleached ribs of something enormous arch across its beaches.', features: [at(60, 150, 'giant_ribcage', { heading: 60 })] }],
  ['wreckers_beach', 'Wreckers\' Beach', 'large_island', 'M-11', { shape: 'crescent', heading: 270, description: 'A merchant carrack lies beached and broken across the bay.', features: [at(270, 120, 'beached_wreck', { heading: 300 })] }],
  ['crookspine_isle', 'Crookspine Isle', 'large_island', 'O-12', { shape: 'peninsula', heading: 70, features: [at(250, 200, 'leaning_masts')] }],
  ['windgap_arch', 'Windgap Arch', 'large_island', 'Q-3', { shape: 'horseshoe', heading: 0, features: [at(0, 320, 'stone_arch', { heading: 0 })] }],
  ['drowned_grove', 'The Drowned Grove', 'large_island', 'P-8', { shape: 'ring', features: [at(0, 0, 'flooded_grove')] }],
  ['geyser_isle', 'Geyser Isle', 'large_island', 'M-3', { features: [at(0, 60, 'geyser')] }],
  ['smokestack_isle', 'Smokestack Isle', 'large_island', 'V-11', { shape: 'caldera', volcano: true }],
  ['obsidian_crown', 'Obsidian Crown', 'large_island', 'Y-16', { shape: 'caldera', volcano: true, features: [at(90, 300, 'obsidian_shards')] }],
  ['searcoal_peninsula', 'Searcoal Peninsula', 'large_island', 'W-14', { shape: 'peninsula', heading: 20, volcano: true, features: [{ type: 'volcano_vent', dx: 0, dz: 0, heading: 0 }] }],
  ['parchtongue_isle', 'Parchtongue Isle', 'large_island', 'W-22', { shape: 'caldera', volcano: true }],
  ['cinderveil_isle', 'Cinderveil Isle', 'large_island', 'V-24', { shape: 'caldera', volcano: true }],
  // Small islands
  ...[['pebble_cay', 'Pebble Cay', 'D-5'], ['lonesome_shoal', 'Lonesome Shoal', 'G-8'], ['needle_cay', 'Needle Cay', 'D-8'], ['grogrunner_isle', 'Grogrunner Isle', 'H-9'],
      ['twin_palms_cay', 'Twin Palms Cay', 'H-12'], ['cobble_cay', 'Cobble Cay', 'G-5'], ['saltcrust_sands', 'Saltcrust Sands', 'G-2'], ['palmshade_isle', 'Palmshade Isle', 'I-4'],
      ['whisperreef', 'Whisperreef', 'D-12'], ['hounds_rest', 'Hound\'s Rest', 'C-12'], ['driftwood_isle', 'Driftwood Isle', 'J-14'], ['jesters_lagoon', 'Jester\'s Lagoon', 'I-15'],
      ['hen_island', 'Hen Island', 'I-17'], ['spyglass_point', 'Spyglass Point', 'I-20'], ['spring_hollow', 'Spring Hollow', 'L-18'], ['dirk_cay', 'Dirk Cay', 'M-19'],
      ['bilgewater_rock', 'Bilgewater Rock', 'N-19'], ['limpet_reef', 'Limpet Reef', 'O-15'], ['inkwater_cove', 'Inkwater Cove', 'R-4'], ['ashgrain_atoll', 'Ashgrain Atoll', 'O-2'],
      ['sightless_lagoon', 'Sightless Lagoon', 'N-6'], ['quietus_rock', 'Quietus Rock', 'O-9'], ['fibbers_spine', 'Fibber\'s Spine', 'S-12'], ['charcoal_pass', 'Charcoal Pass', 'X-10'],
      ['sulfur_rock', 'Sulfur Rock', 'X-18'], ['embertip_islet', 'Embertip Islet', 'U-14'], ['hexwater_shore', 'Hexwater Shore', 'Y-13'], ['bleakbrink', 'Bleakbrink', 'U-16'],
      ['lumen_cay', 'Lumen Cay', 'Z-18'], ['slagtide', 'Slagtide', 'Y-20'], ['howling_sands', 'Howling Sands', 'U-22']]
    .map(([id, name, g]) => [id, name, 'small_island', g, {}]),
  // Sunken shrines & vaults
  ...[['coral_choir_shrine', 'Shrine of the Coral Choir', 'H-4'], ['tidecaller_shrine', 'Shrine of the Tidecaller', 'D-15'], ['weeping_well_shrine', 'Shrine of the Weeping Well', 'N-21'],
      ['offering_shrine', 'Shrine of Offerings', 'G-19'], ['gullet_shrine', 'Shrine of the Gullet', 'Q-6'], ['drowned_hall_shrine', 'Shrine of the Drowned Hall', 'N-13']]
    .map(([id, name, g]) => [id, name, 'sunken_shrine', g, { features: [{ type: 'shrine_entrance', dx: 0, dz: 0, heading: 0 }] }]),
  ...[['vault_of_the_shallows', 'Vault of the Sunken Shallows', 'D-2'], ['vault_of_the_elders', 'Vault of the Drowned Elders', 'H-14'], ['vault_of_the_wilds', 'Vault of the Hidden Wilds', 'L-2']]
    .map(([id, name, g]) => [id, name, 'sunken_vault', g, { features: [{ type: 'vault_door', dx: 0, dz: 0, heading: 0 }] }]),
];

const SERVICES = {
  guild_hideout: ['contracts', 'sell_all', 'repair', 'shipwright', 'hideout_upgrades', 'guild_log'],
  outpost: ['contracts', 'sell_all', 'repair', 'shipwright'],
  seapost: ['contracts', 'sell_trade', 'repair'],
};

const seenIds = new Set();
const seenCells = new Map();
const locations = L.map(([id, name, type, grid, opts]) => {
  if (seenIds.has(id)) throw new Error(`duplicate id ${id}`);
  seenIds.add(id);
  if (seenCells.has(grid)) throw new Error(`duplicate grid ${grid}: ${id} vs ${seenCells.get(grid)}`);
  seenCells.set(grid, id);
  const [c, rs] = grid.split('-');
  const col = COLS.indexOf(c);
  const row = Number(rs);
  if (col < 0 || row < 1 || row > 26) throw new Error(`bad grid ${grid}`);
  const rand = rng(hashStr(id));
  // jitter inside the square so the chart doesn't look like a lattice
  const jx = r1((rand() - 0.5) * 220);
  const jz = r1((rand() - 0.5) * 220);
  const loc = {
    id, name, type, grid,
    region: regionFor(col, row),
    x: col * SQUARE + SQUARE / 2 + jx,
    z: (row - 1) * SQUARE + SQUARE / 2 + jz,
    radius: RADIUS[type],
    shape: opts.shape ?? DEFAULT_SHAPE[type],
    heading: opts.heading,
    volcano: !!opts.volcano,
  };
  const bp = buildBlueprint(loc, rand);
  bp.features.push(...(opts.features ?? []));
  if ((type === 'outpost') && !bp.features.some((f) => f.type === 'dock')) bp.features.push(at(180, loc.radius * 0.9, 'dock'));
  const out = { id, name, type, grid, region: loc.region, x: loc.x, z: loc.z, radius: loc.radius, shape: loc.shape };
  if (opts.description) out.description = opts.description;
  if (loc.volcano) out.volcano = { eruption_period_min: 24, eruption_duration_min: 4, danger_radius: 1400 };
  if (SERVICES[type]) out.services = SERVICES[type];
  out.blueprint = bp;
  return out;
});

const world = {
  name: 'The Keg Lords Archipelago',
  version: 1,
  square_size: SQUARE,
  columns: COLS.split(''),
  rows: 26,
  width: SQUARE * 26,
  height: SQUARE * 26,
  axes: { x: 'east (columns A-Z)', z: 'south (rows 1-26)', heading: 'degrees clockwise from north' },
  regions: REGIONS,
  region_rule: 'columns U-Z: cinder_reach; columns A-I: verdant_shallows; columns J-T rows 1-12: elder_isles; columns J-T rows 13-26: thornwilds',
  location_types: {
    guild_hideout: 'Crew hideout (home port)', landmark: 'Landmark', uncharted: 'Uncharted island', outpost: 'Outpost', seapost: 'Seapost',
    fort: 'Skeleton fort', phantom_fort: 'Phantom sea fort', large_island: 'Large island', small_island: 'Small island', sunken_shrine: 'Sunken shrine', sunken_vault: 'Sunken vault',
  },
  locations,
};

const outPath = resolve(dirname(fileURLToPath(import.meta.url)), '../src/data/worldMap.json');
writeFileSync(outPath, JSON.stringify(world, null, 1) + '\n');
const counts = locations.reduce((m, l) => ((m[l.type] = (m[l.type] || 0) + 1), m), {});
console.log(`wrote ${locations.length} locations`, counts);
