// Crew sync: keeps a 4-captain guild in step through Supabase, and degrades to solo play when
// Supabase isn't configured (or the network is down).
//
// What is shared, and who owns it:
//   guilds row        server-owned. Treasury & hideout only change through atomic RPCs.
//   my captain row    my device pushes it (debounced on change + 10 s heartbeat).
//   my active voyage  my device pushes it, including the timestamped route plan, so crewmates
//                     interpolate my ship exactly with positionOnPlan(), between heartbeats too.
//   floating_wrecks   inserted when someone sinks; first harpoon claims it (RPC).
//   guild_logs        the Tavern Logbook.
//   crew_actions      assists from boarded crewmates and Savior's Cuts, queued for MY device to apply.
//
// No game rules live here; voyageEngine registers the handler that applies incoming crew actions.

import { ONLINE, getBackend } from './supabaseClient.js';
import { getState, getGuild, getCaptain, getActiveVoyage, update, subscribe, uid } from './state.js';
import { positionOnPlan } from './navigation.js';

const HEARTBEAT_MS = 10_000;
const REFRESH_MS = 30_000;
const ONLINE_WINDOW_MS = 45_000;
const WRECK_LIFETIME_MS = 2 * 3_600_000;
// Local log kinds worth sharing in the Tavern Logbook (sales & upgrades are logged by the server RPCs).
const SHARED_LOG_KINDS = new Set(['sunk', 'distress', 'patched', 'rescue', 'board', 'event_clear', 'flare', 'lightning', 'salvage', 'emissary', 'encounter', 'legendary', 'landfall', 'siege']);

const crew = new Map();      // captain id -> captain row (excluding me)
const voyages = new Map();   // captain id -> active_voyages row
let wrecks = [];             // floating_wrecks rows
let logs = [];               // guild_logs rows (newest first)
const processed = new Set(); // crew_action ids already applied
const listeners = new Set();
let actionHandler = null;
let backend = null;
let unsubRealtime = null;
let timers = [];
let pushTimer = 0;
let lastVoyageSig = '';
let status = { mode: ONLINE ? 'connecting' : 'solo', error: null, realtime: null };

export { ONLINE };
export const getStatus = () => status;
export const remote = () => getState().session.remote || null;
export const inGuild = () => !!remote()?.guild_id && status.mode === 'online';
export const myCrewId = () => remote()?.captain_id || null;
export function onCrewEvent(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const emit = (type, data = {}) => { for (const l of listeners) { try { l({ type, ...data }); } catch (e) { console.warn(e); } } };
export function setActionHandler(fn) { actionHandler = fn; }
const setStatus = (patch) => { status = { ...status, ...patch }; emit('status'); };

// ───────────────────────────── Startup ─────────────────────────────

export async function initCrewSync() {
  if (!ONLINE) return;
  try {
    backend = await getBackend();
    const me = await backend.rpc('ensure_captain', { p_name: getCaptain().name });
    if (!me.guild_id) {
      setRemote(null);
      setStatus({ mode: 'online', error: null });
      return;
    }
    setRemote({ guild_id: me.guild_id, captain_id: me.id, invite_code: remote()?.invite_code || null });
    setStatus({ mode: 'online', error: null });
    await connectGuild();
  } catch (e) {
    console.warn('[crew] offline, playing solo:', e);
    setStatus({ mode: 'error', error: e.message || String(e) });
  }
}

function setRemote(r) {
  update((s) => { s.session.remote = r; }, 'remote');
}

async function connectGuild() {
  stopGuild();
  const r = remote();
  if (!r) return;
  await refreshAll();
  unsubRealtime = backend.subscribe(`guild-${r.guild_id}`, [
    { table: 'guilds', filter: `id=eq.${r.guild_id}` },
    { table: 'captains', filter: `guild_id=eq.${r.guild_id}` },
    { table: 'active_voyages', filter: `guild_id=eq.${r.guild_id}` },
    { table: 'floating_wrecks', filter: `guild_id=eq.${r.guild_id}` },
    { table: 'guild_logs', filter: `guild_id=eq.${r.guild_id}` },
    { table: 'crew_actions', filter: `target_captain_id=eq.${r.captain_id}` },
  ], onRealtime, (st) => setStatus({ realtime: st }));
  timers.push(setInterval(pushNow, HEARTBEAT_MS));
  timers.push(setInterval(() => refreshAll().catch(() => {}), REFRESH_MS));
  timers.push(setInterval(() => backend.rpc('sweep_wrecks').catch(() => {}), 5 * 60_000));
  pushNow();
}

function stopGuild() {
  unsubRealtime?.(); unsubRealtime = null;
  timers.forEach(clearInterval); timers = [];
  crew.clear(); voyages.clear(); wrecks = []; logs = []; lastVoyageSig = '';
}

async function refreshAll() {
  const r = remote();
  if (!r || !backend) return;
  const [g, caps, voys, wr, lg, acts] = await Promise.all([
    backend.select('guilds', { eq: { id: r.guild_id } }),
    backend.select('captains', { eq: { guild_id: r.guild_id } }),
    backend.select('active_voyages', { eq: { guild_id: r.guild_id } }),
    backend.select('floating_wrecks', { eq: { guild_id: r.guild_id }, gt: { expires_at: new Date().toISOString() } }),
    backend.select('guild_logs', { eq: { guild_id: r.guild_id }, order: { column: 'created_at', ascending: false }, limit: 60 }),
    backend.select('crew_actions', { eq: { target_captain_id: r.captain_id }, order: { column: 'created_at', ascending: true } }),
  ]);
  if (!g?.length) { // guild vanished (or we were removed)
    setRemote(null); stopGuild(); emit('guild'); return;
  }
  applyGuildRow(g[0]);
  crew.clear(); for (const c of caps) if (c.id !== r.captain_id) crew.set(c.id, c);
  voyages.clear(); for (const v of voys) voyages.set(v.captain_id, v);
  wrecks = wr; logs = lg;
  emit('crew'); emit('wrecks'); emit('logs');
  for (const a of acts) await applyAction(a);
}

function onRealtime(table, type, row, old) {
  const r = remote();
  if (!r) return;
  switch (table) {
    case 'guilds': if (row?.id) applyGuildRow(row); break;
    case 'captains':
      if (type === 'DELETE' || (row && row.guild_id !== r.guild_id)) crew.delete((row || old).id);
      else if (row.id !== r.captain_id) crew.set(row.id, row);
      emit('crew'); break;
    case 'active_voyages':
      if (type === 'DELETE') { for (const [k, v] of voyages) if (v.id === old?.id) voyages.delete(k); }
      else voyages.set(row.captain_id, row);
      emit('crew'); break;
    case 'floating_wrecks':
      if (type === 'DELETE') wrecks = wrecks.filter((w) => w.id !== old?.id);
      else wrecks = [...wrecks.filter((w) => w.id !== row.id), row];
      emit('wrecks'); break;
    case 'guild_logs':
      if (type === 'INSERT') { logs = [row, ...logs.filter((l) => l.id !== row.id)].slice(0, 80); emit('logs', { row }); }
      break;
    case 'crew_actions': if (type === 'INSERT') applyAction(row); break;
    default: break;
  }
}

function applyGuildRow(g) {
  update((s) => {
    const local = s.guilds[s.session.guild_id];
    local.name = g.name;
    local.invite_code = g.invite_code;
    local.treasury_gold = Number(g.treasury_gold);
    local.hideout_upgrades = g.hideout_upgrades;
    local.home_outpost_id = g.home_outpost_id;
    if (s.session.remote) s.session.remote.invite_code = g.invite_code;
  }, 'remote-guild');
  emit('guild');
}

async function applyAction(a) {
  if (processed.has(a.id)) return;
  processed.add(a.id);
  try {
    const msg = actionHandler?.(a);
    emit('action', { action: a, message: msg });
  } finally {
    backend.remove('crew_actions', { id: a.id }).catch(() => {});
  }
}

// ───────────────────────────── Pushing my captain & voyage ─────────────────────────────

/** Debounced push after any local state change. */
subscribe((_s, reason) => {
  if (!backend || !remote() || reason.startsWith('remote')) return;
  if (reason === 'log') shareLatestLog();
  clearTimeout(pushTimer);
  pushTimer = setTimeout(pushNow, 1200);
});
window.addEventListener('pagehide', () => { if (backend && remote()) backend.update('captains', { is_online: false }, { id: remote().captain_id }).catch(() => {}); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && backend && remote()) { pushNow(); refreshAll().catch(() => {}); } });

function myPose() {
  const c = getCaptain();
  const v = getActiveVoyage();
  if (!v) return c.position;
  if (v.status === 'distressed' && v.frozen) return v.frozen;
  return positionOnPlan(v.plan, Date.now());
}

async function pushNow() {
  const r = remote();
  if (!backend || !r) return;
  const c = getCaptain();
  const v = getActiveVoyage();
  const p = myPose();
  try {
    await backend.update('captains', {
      name: c.name, gold: Math.round(c.gold), reputation: c.reputation, active_ship_type: c.active_ship_type,
      ship_name: c.ship_name, ship_cosmetics: { ...c.ship_cosmetics, tavern_shanty: localStorage.getItem('keglords.shanty') || null }, lantern_flame: c.lantern_flame,
      emissary_flag: c.emissary_flag ?? null, pet: c.pet, x: p.x, z: p.z, heading: p.heading ?? 0,
      sail_pace: v?.pace || null, hull_hp: c.hull_hp, docked_at: c.docked_at,
      distress_state: v?.status === 'distressed' ? { status: 'distressed', grace_until: v.grace_until } : null,
      is_online: !document.hidden, last_seen_at: new Date().toISOString(),
    }, { id: r.captain_id });
    await pushVoyage(v, c);
  } catch (e) {
    setStatus({ error: e.message });
  }
}

async function pushVoyage(v, c) {
  const r = remote();
  const live = v && (v.status === 'sailing' || v.status === 'distressed');
  const cargo = c.deck_cargo.map((i) => ({ def_id: i.def_id, category: i.category, curse: i.curse || null, explosive: !!i.explosive, uid: i.uid }));
  const sig = live ? JSON.stringify([v.id, v.plan.departed_at, v.status, v.pace, cargo.map((i) => i.uid)]) : 'none';
  if (sig === lastVoyageSig) return;
  lastVoyageSig = sig;
  if (!live) { await backend.remove('active_voyages', { captain_id: r.captain_id }); return; }
  await backend.upsert('active_voyages', {
    captain_id: r.captain_id, guild_id: r.guild_id, waypoints: v.waypoints,
    departed_at: new Date(v.plan.departed_at).toISOString(), eta_at: new Date(v.plan.eta).toISOString(),
    loot_on_board: cargo.filter((i) => !i.explosive), kegs_on_board: cargo.filter((i) => i.explosive),
    status: v.status, pace: v.pace, plan: v.plan, updated_at: new Date().toISOString(),
  }, 'captain_id');
}

function shareLatestLog() {
  const row = getState().guild_logs[getState().guild_logs.length - 1];
  if (!row || !SHARED_LOG_KINDS.has(row.kind) || row.shared) return;
  row.shared = true;
  backend.insert('guild_logs', {
    guild_id: remote().guild_id, captain_name: getCaptain().name, event_type: row.kind,
    message: row.message.slice(0, 400), gold_delta: row.gold_delta || 0,
  }).catch(() => {});
}

// ───────────────────────────── Guild membership ─────────────────────────────

export async function createGuild(name) {
  if (!backend) throw new Error('Not connected');
  const g = getGuild();
  const res = await backend.rpc('create_guild', {
    p_name: name, p_captain_name: getCaptain().name, p_treasury: g.treasury_gold, p_upgrades: g.hideout_upgrades,
  });
  setRemote({ guild_id: res.guild.id, captain_id: res.captain.id, invite_code: res.guild.invite_code });
  applyGuildRow(res.guild);
  await connectGuild();
  return res.guild;
}

export async function joinGuild(code) {
  if (!backend) throw new Error('Not connected');
  const clean = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (clean.length !== 6) throw new Error('Invite codes are 6 characters');
  const res = await backend.rpc('join_guild', { p_code: clean, p_captain_name: getCaptain().name });
  setRemote({ guild_id: res.guild.id, captain_id: res.captain.id, invite_code: res.guild.invite_code });
  applyGuildRow(res.guild);
  await connectGuild();
  return res.guild;
}

export async function leaveGuild() {
  if (!backend) return;
  await backend.rpc('leave_guild');
  disembark();
  stopGuild();
  setRemote(null);
  emit('guild');
}

// ───────────────────────────── Shared treasury (atomic RPCs) ─────────────────────────────

/** Bank a sale's guild cut + mint Savior's Cuts. Resolves with the authoritative guild row. */
export async function recordSale({ total, personal, guildCut, message, saviors }) {
  const g = await backend.rpc('record_sale', { p_total: total, p_personal: personal, p_guild_cut: guildCut, p_message: message, p_saviors: saviors });
  applyGuildRow(g);
  return g;
}

export async function upgradeHideoutRemote(wing, expectedLevel, cost, maxLevel) {
  const g = await backend.rpc('upgrade_hideout', { p_wing: wing, p_expected_level: expectedLevel, p_cost: cost, p_max_level: maxLevel });
  applyGuildRow(g);
  return g;
}

export async function resyncGuild() { await refreshAll(); }

// ───────────────────────────── Crewmates ─────────────────────────────

/** Live crewmates with an interpolated pose (exact along their plan while sailing). */
export function getCrewmates(now = Date.now()) {
  if (!inGuild()) return [];
  const out = [];
  for (const c of crew.values()) {
    const v = voyages.get(c.id);
    let pose = { x: c.x, z: c.z, heading: c.heading };
    let sailing = false;
    if (v?.plan && v.status === 'sailing') {
      const p = positionOnPlan(v.plan, now);
      if (!p.arrived) { pose = p; sailing = true; }
    }
    const distress = c.distress_state?.status === 'distressed' && c.distress_state.grace_until > now ? c.distress_state : null;
    out.push({
      ...c, ...pose, sailing, voyage: v || null, distress,
      online: now - new Date(c.last_seen_at).getTime() < ONLINE_WINDOW_MS && c.is_online,
      emissary_flag: typeof c.emissary_flag === 'string' ? c.emissary_flag : c.emissary_flag?.company || null,
      cargo: v ? [...(v.loot_on_board || []), ...(v.kegs_on_board || [])] : [],
      assisted_by: v?.assisted_by || [],
    });
  }
  return out;
}
export const getCrewmate = (id, now) => getCrewmates(now).find((c) => c.id === id) || null;
export const crewName = (id) => crew.get(id)?.name || 'A crewmate';
export const crewCount = () => crew.size;

// ───────────────────────────── Boarding ─────────────────────────────

const BOARD_KEY = 'keglords.boarding';
export const getBoarding = () => (inGuild() ? localStorage.getItem(BOARD_KEY) : null);
export function board(captainId) { localStorage.setItem(BOARD_KEY, captainId); emit('boarding'); }
export function disembark() { localStorage.removeItem(BOARD_KEY); emit('boarding'); }

/** Help the boarded crewmate: queues the effect and stamps me onto their assisted_by. */
export async function assist(kind, payload = {}) {
  const target = getBoarding();
  if (!target || !backend) return { ok: false, reason: 'Not aboard a crewmate\'s ship' };
  try {
    const r = await backend.rpc('crew_assist', { p_target: target, p_kind: kind, p_payload: payload });
    const v = voyages.get(target);
    if (v) v.assisted_by = r.assisted_by;
    return { ok: true, assisted_by: r.assisted_by };
  } catch (e) {
    return { ok: false, reason: e.message };
  }
}

// ───────────────────────────── Floating wrecks ─────────────────────────────

/** Wrecks still afloat: the guild's when online, this device's own when solo. */
export function getWrecks(now = Date.now()) {
  if (inGuild()) return wrecks.filter((w) => new Date(w.expires_at).getTime() > now);
  return (getState().wrecks || []).filter((w) => new Date(w.expires_at).getTime() > now);
}

export function addWreck({ x, z, loot, name }) {
  const row = { x, z, loot, dropped_by_name: name, expires_at: new Date(Date.now() + WRECK_LIFETIME_MS).toISOString() };
  if (inGuild()) {
    backend.insert('floating_wrecks', { ...row, guild_id: remote().guild_id }).catch((e) => console.warn('[crew] wreck', e));
  } else {
    update((s) => { s.wrecks = [...(s.wrecks || []).filter((w) => new Date(w.expires_at).getTime() > Date.now()), { id: uid('w_'), ...row }]; }, 'wreck');
  }
}

/** First harpoon wins. Resolves {ok, loot} */
export async function claimWreck(wreck) {
  if (inGuild()) {
    try {
      const loot = await backend.rpc('claim_wreck', { p_wreck: wreck.id });
      wrecks = wrecks.filter((w) => w.id !== wreck.id);
      emit('wrecks');
      return { ok: true, loot };
    } catch (e) { return { ok: false, reason: e.message }; }
  }
  const w = (getState().wrecks || []).find((x) => x.id === wreck.id);
  if (!w || new Date(w.expires_at).getTime() <= Date.now()) return { ok: false, reason: 'The wreck has sunk' };
  update((s) => { s.wrecks = s.wrecks.filter((x) => x.id !== wreck.id); }, 'wreck');
  return { ok: true, loot: w.loot };
}

// ───────────────────────────── Tavern Logbook ─────────────────────────────

/** Newest first: the guild's shared log when online, the local log when solo. */
export function getLogbook(limit = 30) {
  if (inGuild()) return logs.slice(0, limit).map((l) => ({ kind: l.event_type, message: l.message, created_at: l.created_at, captain_name: l.captain_name, gold_delta: l.gold_delta }));
  return getState().guild_logs.slice(-limit).reverse();
}
