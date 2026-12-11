// Exports one island's exact world data for the headless Blender generators.
//   node scripts/export-island-blender.mjs <locationId|grid> [slug]
// Writes scripts/blender/data/island_<slug>.json: the seeded fractal coastlines the Sea Chart and the
// procedural terrain already use (so the Blender model has the identical silhouette), plus peaks,
// features, reef flats and the blueprint switches heightAt() reads. Island units are world units
// (the island root sits at loc.x, loc.z); x east, z south.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { allCoastlines } from '../src/core/islandShape.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const world = JSON.parse(fs.readFileSync(path.join(here, '../src/data/worldMap.json'), 'utf8'));
const key = process.argv[2];
if (!key) { console.error('usage: node scripts/export-island-blender.mjs <locationId|grid> [slug]'); process.exit(1); }
const loc = world.locations.find((l) => l.id === key || l.grid === key);
if (!loc) { console.error(`no location ${key}`); process.exit(1); }
const slug = process.argv[3] || loc.grid.toLowerCase().replace('-', '');
const r2 = (n) => Math.round(n * 100) / 100;
const bp = loc.blueprint;
const out = {
  id: loc.id, grid: loc.grid, name: loc.name, type: loc.type, region: loc.region, x: loc.x, z: loc.z,
  radius: bp.radius, rough: bp.rough ?? 1, profile: bp.profile || null,
  coastlines: allCoastlines(loc).map((c) => c.map(([x, z]) => [r2(x), r2(z)])), // [0] main landmass, rest islets
  peaks: bp.peaks, features: bp.features, reef_flats: bp.reef_flats || [], ridges: bp.ridges || null, hooks: bp.hooks || null,
};
const file = path.join(here, 'blender/data', `island_${slug}.json`);
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, JSON.stringify(out));
console.log(`wrote ${path.relative(process.cwd(), file)} (${out.coastlines.length} coastlines, ${out.features.length} features)`);
