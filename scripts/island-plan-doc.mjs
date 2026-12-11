// Writes docs/island-plan.md from src/data/worldMap.json: status (settled / fort / wild), design and hooks per island.
import fs from 'node:fs';
const w = JSON.parse(fs.readFileSync(new URL('../src/data/worldMap.json', import.meta.url), 'utf8'));
const status = (t) => (['outpost', 'guild_hideout', 'seapost'].includes(t) ? 'settled' : ['fort', 'sea_fort'].includes(t) ? 'fort' : 'wild');
const regions = Object.entries(w.regions);
let md = `# Island plan\n\nStatus rule: outposts are the only settled harbours (two per region; one each in the Cinder Roar and the Rimeglass Reach), plus forts and seaposts. Every other island is wild: nature, rock formations, caves, ruins, wrecks and treasure spots, no town.\n\n`;
md += `## Conversions made to meet the rule\n\n- Daggerfang Outpost (M-8) became **Daggerfang Ridge**, a wild island: shops, piers and beacons removed, arched cavern and sea stacks kept.\n- Elder Spire Outpost (Q-17) became **Elder Spires**, a wild island of rock spires.\n- Fetcher's Rest (P-7), previously a wild crag, became an outpost (Ochre Wilds).\n- Lookout Point (E-17), previously a wild island, became an outpost (Mossback Isles).\n- Galleon's Rest (R-8) and Morrow's Crest (V-17) are redesigned as outposts.\n\n`;
for (const [rid, r] of regions) {
  const locs = w.locations.filter((l) => l.region === rid);
  const n = (t) => locs.filter((l) => l.type === t).length;
  md += `## ${r.name}\n\nOutposts: ${n('outpost')}${rid === 'jadewater_shallows' ? ' (plus the K-11 home hideout)' : ''}. Forts: ${n('fort')}, sea forts: ${n('sea_fort')}, seaposts: ${n('seapost')}.\n\n| Grid | Name | Type | Status | Hooks |\n|---|---|---|---|---|\n`;
  for (const l of locs) md += `| ${l.grid} | ${l.name} | ${l.type.replace(/_/g, ' ')} | ${status(l.type)} | ${(l.blueprint.hooks || []).map((h) => h.id).join(', ')} |\n`;
  md += '\n';
}
fs.writeFileSync(new URL('../docs/island-plan.md', import.meta.url), md);
console.log('wrote docs/island-plan.md');
