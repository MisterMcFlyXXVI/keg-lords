// Headless sanity checks for the sailing math and voyage engine:  npm run check
import { createServer } from 'vite';
const server = await createServer({ root: process.cwd(), logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' });
const st = await server.ssrLoadModule('/src/core/state.js');
const eng = await server.ssrLoadModule('/src/core/voyageEngine.js');
const nav = await server.ssrLoadModule('/src/core/navigation.js');
const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };

// wind-angle hull behaviour
for (const a of [0, 90, 180]) console.log(`angle ${a}:`, ['sloop', 'brigantine', 'galleon'].map((t) => `${t}=${nav.windModifier(t, a).toFixed(2)}`).join(' '));
assert(nav.windModifier('sloop', 180) > nav.windModifier('galleon', 180), 'sloop beats galleon into a headwind');
assert(nav.windModifier('galleon', 0) > nav.windModifier('sloop', 0), 'galleon beats sloop with a tailwind');
const base = (p) => 1000 / nav.SAIL_PACES[p].minutes_per_square;
assert(Math.abs(base('full_billow') - 666.7) < 1 && Math.abs(base('reefed') - 142.9) < 1, 'pace base speeds 1.5 / 7.0 min per square');

// deterministic timeline
const s = st.createDefaultState();
const wps = [{ x: s.captain.position.x, z: s.captain.position.z, location_id: 'kegholm' }, { x: 20000, z: 3000, location_id: null }];
const t0 = 1_800_000_000_000;
const a = nav.buildTimeline({ waypoints: wps, shipType: 'sloop', pace: 'half_sail', departedAt: t0 });
const b = nav.buildTimeline({ waypoints: wps, shipType: 'sloop', pace: 'half_sail', departedAt: t0 });
assert(JSON.stringify(a) === JSON.stringify(b), 'timeline is deterministic for the same departure');

// distress -> patch -> resume
eng.startVoyage(s, { waypoints: wps, pace: 'full_billow', now: t0 });
s.active_voyage.hull_hp = 1;
s.active_voyage.loot_on_board.push({ uid: 'x', item_id: 'battered_chest', name: 'B', kind: 'chest', faction: 'coin_keepers', value: 180, slots: 1, contract_id: null });
s.active_voyage.timeline[0].aground = ['gallows_rock'];
eng.advanceVoyage(s, s.active_voyage.timeline[0].t1);
assert(s.active_voyage.status === 'distressed', 'hull at 0 -> distressed');
const p1 = nav.positionAt(s.active_voyage, s.active_voyage.timeline[0].t1 + 600_000);
const p0 = nav.positionAt(s.active_voyage, s.active_voyage.timeline[0].t1);
assert(p1.x === p0.x && p1.z === p0.z, 'ship is frozen while distressed');
const etaBefore = s.active_voyage.eta_at;
eng.patchHull(s, s.active_voyage.distress_state.started_at + 300_000);
assert(s.active_voyage.status === 'sailing' && s.active_voyage.eta_at === etaBefore + 300_000, 'patch resumes and pushes ETA by the pause');

// distress -> grace expires -> sink
s.active_voyage.hull_hp = 1;
const seg = s.active_voyage.timeline[s.active_voyage.processed_index];
seg.aground = ['gallows_rock'];
eng.advanceVoyage(s, seg.t1);
const grace = s.active_voyage.distress_state.grace_until;
eng.advanceVoyage(s, grace + 1);
assert(s.active_voyage.status === 'docked' && s.captain.docked_at === 'kegholm' && s.active_voyage.loot_on_board.length === 0, 'grace expiry sinks ship, loot lost, respawn at hideout');

// lightning on kegs in storms is deterministic
const s2 = st.createDefaultState();
eng.startVoyage(s2, { waypoints: wps, pace: 'full_billow', now: t0 });
s2.active_voyage.kegs_on_board = 6;
s2.active_voyage.timeline.forEach((g) => (g.storm = true));
eng.advanceVoyage(s2, s2.active_voyage.eta_at + 1);
const strikes = s2.active_voyage.events.filter((e) => e.kind === 'lightning').length;
assert(strikes > 0, `storm with kegs produced ${strikes} lightning strike(s)`);

// no gold until sold
assert(s2.captain.gold === 500, 'loot on deck earns no gold');
server.close();
