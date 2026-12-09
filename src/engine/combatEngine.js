// Naval combat engine: 60-second battles against skeleton ships, phantom ghost ships, circling
// megalodons and world-event bosses. Pure game logic, no rendering: the 3D Deck view and the HUD
// both drive it (60 fps and 1 Hz respectively) and listen to its events.
//
// Geometry is relative to the player's ship: every enemy sits at a bearing (0 = dead ahead,
// +PI/2 = starboard beam, -PI/2 = port beam) and a range in metres. Turning the wheel swings
// every bearing; enemy volleys decide hit-or-miss when fired and land after a flight time, so
// the outcome is the same whatever the frame rate. All names and numbers live in encounters.json.

import enc from '../data/encounters.json';
import npcsData from '../data/npcs.json';
import { getCaptain, getGuild, getActiveVoyage, update, insertLog } from '../core/state.js';
import {
  applyHullDamage, setCombatHooks, markEncounter, loadCargo, pickMegVariant, markEventCleared,
  currentHull, maxHull, depositTreasuryBonus, ITEM_DEFS,
} from '../core/voyageEngine.js';
import { breachCount, AMMO, fireCannon, dropKegOverStern, plankBreach } from '../core/shipyard.js';
import { mulberry32, wrapAngle, clamp, hashString, TAU } from '../core/mathUtil.js';

const C = enc.combat;
const SHARK = enc.megalodon;
let battle = null;
let seq = 0;
const listeners = new Set();

export const getBattle = () => battle;
export const isLive = () => !!battle && !battle.outcome;
export function onBattle(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit(type, data = {}) { for (const fn of listeners) { try { fn(type, data, battle); } catch (e) { console.error(e); } } }
function say(text, kind = 'info') { if (text) emit('message', { text, kind }); }

const randIn = (rnd, [a, b]) => a + (b - a) * rnd();
const pick = (rnd, arr) => arr[Math.floor(rnd() * arr.length)];

/** Display name of any archetype id (ships, megalodon variants, bosses). */
export function archeName(arche, variant) {
  if (arche === 'megalodon') return SHARK.variants.find((v) => v.id === variant)?.name || SHARK.name;
  return enc.naval[arche]?.name || enc.bosses[arche]?.name || arche;
}

// ───────────────────────────── Spawning ─────────────────────────────

function makeEnemy(arche, b, i, opts = {}) {
  const rnd = b.rnd;
  const now = b.now;
  const side = i % 2 === 0 ? 1 : -1;
  const base = { id: `e${++seq}`, arche, alive: true, spotted_until: 0, burn_until: 0, immobile_until: 0, cursed_until: 0 };
  if (arche === 'megalodon') {
    const v = SHARK.variants.find((x) => x.id === opts.variant) || pickMegVariant(rnd());
    const hp = Math.round(SHARK.hp * (v.hp_mult || 1));
    return {
      ...base, kind: 'shark', name: v.name, variant: v.id, legendary: !!v.legendary, look: v,
      hp, max: hp, bearing: side * (0.6 + rnd() * 1.6), range: SHARK.circle_radius * 1.6, target_range: SHARK.circle_radius,
      state: 'circle', dir: rnd() < 0.5 ? 1 : -1, next_charge_at: now + randIn(rnd, SHARK.charge_every_s) * 1000 * 0.7,
      weak_spots: SHARK.weak_spots,
    };
  }
  if (enc.bosses[arche]?.kind === 'colossus') {
    const d = enc.bosses[arche];
    return {
      ...base, kind: 'colossus', name: d.name, def: d, hp: d.hp, max: d.hp,
      bearing: d.preferred_bearing, range: d.range, target_range: d.range,
      state: 'idle', next_slam_at: now + randIn(rnd, d.slam_every_s) * 1000 * 0.6, weak_spots: d.weak_spots,
    };
  }
  const d = enc.naval[arche];
  const hpMult = opts.hp_mult || 1;
  const hp = d.kind === 'ghost' ? d.hits_to_burst : Math.round(d.hp * hpMult);
  return {
    ...base, kind: d.kind, name: d.name, def: d, hp, max: hp, hits: 0,
    bearing: side * (d.preferred_bearing + (rnd() - 0.5) * 0.8) + (i > 1 ? side * 0.5 : 0),
    range: d.range * 2.1 + i * 25, target_range: d.range + i * 18, side,
    reload_at: now + (2.5 + rnd() * d.reload_s) * 1000, mast_down_until: 0, keg: !!d.has_keg,
    weak_spots: d.weak_spots,
  };
}

function spawnWave(b, list, hpMult) {
  b.now = Date.now();
  const es = list.map((a, i) => makeEnemy(a, b, i + b.enemies.filter((e) => e.alive).length, { hp_mult: hpMult, variant: b.variant }));
  b.enemies.push(...es);
  for (const e of es) emit('spawn', { enemy: e });
  return es;
}

/**
 * Start a battle.
 * @param {string} arche  naval id, 'megalodon', or a boss id from encounters.bosses
 * @param {object} opts   {variant, seed, source:'ambush'|'event'|'contract'|'siege'|'test', event_key,
 *                         location_id, duration_s, onVictory(battle)}
 */
export function startBattle(arche, opts = {}) {
  if (isLive()) return battle;
  const now = Date.now();
  const seed = opts.seed ?? (hashString(`${arche}:${now}`) ^ (Math.random() * 1e9));
  const rnd = mulberry32(seed);
  const boss = enc.bosses[arche];
  const duration = opts.duration_s || boss?.duration_s || C.duration_s;
  const v = getActiveVoyage();
  battle = {
    id: `b${now.toString(36)}`, arche, source: opts.source || 'ambush', seed, rnd, now,
    variant: opts.variant || null, event_key: opts.event_key || null, location_id: opts.location_id || null,
    started_at: now, ends_at: now + duration * 1000, duration_s: duration, last_step: now,
    enemies: [], waves: boss?.waves ? boss.waves.slice(1) : [], wave: 1, wave_total: boss?.waves?.length || 1,
    hp_mult: boss?.hp_mult || 1, shots: [], drops: [], kegs: [],
    player: { rudder: 0, turn_acc: 0, reload_at: 0, mast_down_until: 0, curse: null, flood: 0 },
    pace: v?.pace || null, outcome: null, onVictory: opts.onVictory || null, kills: 0,
  };
  if (boss?.waves) spawnWave(battle, boss.waves[0], battle.hp_mult);
  else if (boss?.kind === 'colossus') spawnWave(battle, [arche]);
  else spawnWave(battle, [arche]);
  const lead = battle.enemies[0];
  battle.title = boss?.name || lead.name;
  battle.legendary = !!lead.legendary;
  battle.intro = boss?.intro || (lead.kind === 'shark' ? SHARK.intro : pick(rnd, enc.naval[arche]?.taunts || ['']));
  if (boss?.taunt_npc) {
    const npc = npcsData.npcs.find((n) => n.id === boss.taunt_npc);
    if (npc) battle.taunt = `${npc.name}: "${pick(rnd, npc.taunts || npc.lines || [''])}"`;
  }
  markEncounter({ arche, name: battle.title, ends_at: battle.ends_at, started_at: now });
  emit('start', { battle });
  say(battle.intro, 'warn');
  if (battle.taunt) say(battle.taunt, 'warn');
  if (battle.legendary) {
    const v2 = lead.look;
    emit('legendary', { banner: v2.banner, sub: v2.banner_sub, enemy: lead });
  }
  return battle;
}

// ───────────────────────────── Simulation ─────────────────────────────

const flightTime = (range) => 1.1 + range / 160;
/** Seconds between your shots: galley food speeds it up, a leaden curse slows it down. */
function reloadSeconds(now) {
  const fb = getCaptain().food_buff?.combat;
  let s = fb && fb.expires_at > now && fb.reload_mult ? C.buffed_reload_s : C.player_reload_s;
  const cu = battle?.player.curse;
  if (cu && cu.until > now) s *= enc.curses[cu.id].reload_mult || 1;
  return s;
}
export const aimWobble = (now = Date.now()) => {
  const cu = battle?.player.curse;
  return cu && cu.until > now ? enc.curses[cu.id].aim_wobble || 0 : 0;
};

/** Advance the battle to `now`. Safe at any rate (HUD 1 Hz, 3D view per frame). */
export function stepBattle(now = Date.now()) {
  const b = battle;
  if (!b || b.outcome) return b;
  const dt = clamp((now - b.last_step) / 1000, 0, 1.5);
  if (dt <= 0) return b;
  b.last_step = now;
  b.now = now;
  const P = b.player;
  const rnd = b.rnd;

  // Helm: the wheel swings every bearing. A downed mast makes her sluggish.
  const steerRate = C.steer_rate * (P.mast_down_until > now ? 0.4 : 1);
  const turn = P.rudder * steerRate * dt;
  P.turn_acc += Math.abs(turn);
  for (const e of b.enemies) e.bearing = wrapAngle(e.bearing - turn);
  for (const k of b.kegs) { k.bearing = wrapAngle(k.bearing - turn); k.range += 6 * dt; }

  for (const e of b.enemies) {
    if (!e.alive) continue;
    if (e.kind === 'ship' || e.kind === 'ghost') stepShip(b, e, now, dt, rnd);
    else if (e.kind === 'shark') stepShark(b, e, now, dt, rnd);
    else if (e.kind === 'colossus') stepColossus(b, e, now, dt, rnd);
    if (b.outcome) return b;
  }

  // Incoming fire lands.
  for (const s of b.shots.filter((x) => x.lands_at <= now)) {
    b.shots.splice(b.shots.indexOf(s), 1);
    emit('impact', { shot: s });
    if (!s.hit) continue;
    if (s.type === 'chain') {
      P.mast_down_until = now + C.mast_down_s * 1000;
      say(`${AMMO.chainshot?.name || 'Chain'}! The mast is shredded: steering is sluggish.`, 'warn');
      emit('mast', {});
    } else if (s.type === 'curse') {
      const id = pick(rnd, Object.keys(enc.curses));
      P.curse = { id, until: now + C.curse_s * 1000 };
      say(enc.curses[id].message, 'warn');
      emit('curse', { id });
    }
    if (hurt(s.dmg, s.from_name)) return b;
  }

  // Floating kegs: armed after a moment, they blow when anything comes close.
  for (const k of [...b.kegs]) {
    if (now > k.expires_at) { b.kegs.splice(b.kegs.indexOf(k), 1); continue; }
    if (now < k.armed_at) continue;
    const near = b.enemies.find((e) => e.alive && polarDist(e, k) < C.keg_blast_radius * 0.6);
    if (near) detonateKeg(k.id);
  }

  // Below deck: every open breach lets the sea in. Bail before it reaches 100%.
  const breaches = breachCount();
  P.flood = clamp(P.flood + breaches * C.flood_per_breach_s * dt, 0, 1);
  if (P.flood >= 1) {
    say(C.foundered_message, 'bad');
    if (hurt(currentHull(), null, true)) return b;
  }

  // Drops bob away after a while.
  b.drops = b.drops.filter((d) => d.expires_at > now);

  // Waves, victory, time-out.
  if (!b.enemies.some((e) => e.alive)) {
    if (b.waves.length) {
      const next = b.waves.shift();
      b.wave += 1;
      spawnWave(b, next, b.hp_mult);
      say(`Wave ${b.wave} of ${b.wave_total}!`, 'warn');
      emit('wave', { wave: b.wave });
    } else return endBattle('victory');
  }
  if (now >= b.ends_at) return endBattle('escaped');
  return b;
}

function stepShip(b, e, now, dt, rnd) {
  const d = e.def;
  const stuck = e.immobile_until > now;
  if (!stuck) {
    const want = Math.sign(e.bearing || e.side) * d.preferred_bearing;
    e.bearing = wrapAngle(e.bearing + clamp(wrapAngle(want - e.bearing), -1, 1) * d.drift * dt * 3);
  }
  e.range += clamp(e.target_range - e.range, -14, 14) * dt * (stuck ? 0 : 1);
  if (e.burn_until > now) {
    damageEnemy(b, e, C.burn_dps * dt, { silent: true });
    if (!e.alive) return;
  }
  if (now >= e.reload_at && e.range < e.target_range * 1.35) {
    const slow = e.cursed_until > now ? 1.8 : 1;
    e.reload_at = now + d.reload_s * 1000 * slow * (0.85 + rnd() * 0.3);
    const evade = (b.pace === 'full_billow' ? C.full_billow_evasion : 0) + (Math.abs(b.player.rudder) > 0.6 ? 0.1 : 0);
    const shots = [];
    for (let i = 0; i < d.volley; i++) {
      const r = rnd();
      const type = r < d.chainshot_chance ? 'chain' : r < d.chainshot_chance + d.cursed_chance ? 'curse' : 'ball';
      const hit = rnd() < d.accuracy * (1 - evade);
      shots.push({
        id: `s${++seq}`, from: e.id, from_name: e.name, type, hit, dmg: type === 'chain' ? d.ball_damage * 0.5 : d.ball_damage,
        bearing: e.bearing, range: e.range, fired_at: now + i * 180, lands_at: now + i * 180 + flightTime(e.range) * 1000,
        ghost: e.kind === 'ghost',
      });
    }
    b.shots.push(...shots);
    emit('fire', { enemy: e, shots });
  }
}

function stepShark(b, e, now, dt, rnd) {
  const S = SHARK;
  if (e.state === 'stunned') {
    e.range += clamp(S.circle_radius * 1.4 - e.range, -20, 20) * dt;
    e.bearing = wrapAngle(e.bearing + e.dir * S.circle_speed * 0.5 * dt);
    if (now >= e.stun_until) { e.state = 'circle'; e.next_charge_at = now + randIn(rnd, S.charge_every_s) * 1000; }
    return;
  }
  if (e.state === 'circle') {
    e.bearing = wrapAngle(e.bearing + e.dir * S.circle_speed * dt);
    e.range += clamp(S.circle_radius - e.range, -16, 16) * dt;
    if (now >= e.next_charge_at) {
      e.state = 'telegraph';
      e.bite_at = now + S.telegraph_s * 1000;
      e.charge_from = e.range;
      emit('telegraph', { enemy: e, kind: 'bite', at: e.bite_at });
      say(`${e.name} turns and charges!`, 'bad');
    }
    return;
  }
  if (e.state === 'telegraph') {
    // A keg dropped off the stern while she charges draws her in: it blows on contact.
    const keg = b.kegs.find((k) => now >= k.armed_at);
    if (keg) e.bearing = wrapAngle(e.bearing + clamp(wrapAngle(keg.bearing - e.bearing), -2.5 * dt, 2.5 * dt));
    const p = clamp(1 - (e.bite_at - now) / (S.telegraph_s * 1000), 0, 1);
    e.range = e.charge_from + (6 - e.charge_from) * p * p;
    if (now >= e.bite_at) {
      e.state = 'circle';
      e.range = 14;
      e.next_charge_at = now + randIn(rnd, S.charge_every_s) * 1000;
      emit('bite', { enemy: e });
      say(S.bite_message, 'bad');
      hurt(S.bite_damage, e.name);
    }
  }
}

function stepColossus(b, e, now, dt, rnd) {
  const d = e.def;
  if (e.state === 'idle' && now >= e.next_slam_at) {
    e.state = 'telegraph';
    e.slam_at = now + d.telegraph_s * 1000;
    e.turn_start = b.player.turn_acc;
    e.slam_side = rnd() < 0.5 ? 1 : -1;
    emit('telegraph', { enemy: e, kind: 'slam', side: e.slam_side, at: e.slam_at });
    say(`${e.name} hurls a meteor! Turn the wheel ${e.slam_side > 0 ? 'to port' : 'to starboard'}!`, 'bad');
  } else if (e.state === 'telegraph' && now >= e.slam_at) {
    e.state = 'idle';
    e.next_slam_at = now + randIn(rnd, d.slam_every_s) * 1000;
    const dodged = b.player.turn_acc - e.turn_start >= C.dodge_turn_rad;
    emit('slam', { enemy: e, dodged, side: e.slam_side });
    if (dodged) say(d.dodge_message, 'good');
    else { say(d.slam_message, 'bad'); hurt(d.slam_damage, e.name); }
  }
}

/** Hull damage to the player. Returns true if the battle ended because of it. */
function hurt(dmg, cause, sinkNow = false) {
  const b = battle;
  if (!b || b.outcome) return true;
  const r = applyHullDamage(dmg, cause ? { arche: null, name: cause } : null);
  emit('hurt', { dmg: r.dmg, armor: r.armor, hull: r.hull });
  if (r.hull > 0 && !sinkNow) return false;
  if (r.distressed || getActiveVoyage()?.status === 'distressed') { endBattle('distressed'); return true; }
  // Not on a voyage (fighting at anchor): she limps away with a sliver of hull.
  update((s) => { s.captains[s.session.captain_id].hull_hp = 1; }, 'combat');
  endBattle('defeat');
  return true;
}

const polarXY = (o) => ({ x: Math.sin(o.bearing) * o.range, z: -Math.cos(o.bearing) * o.range });
function polarDist(a, b2) {
  const p = polarXY(a), q = polarXY(b2);
  return Math.hypot(p.x - q.x, p.z - q.z);
}

// ───────────────────────────── Damage to enemies ─────────────────────────────

function damageEnemy(b, e, dmg, { silent = false, cause = 'shot' } = {}) {
  if (!e.alive) return;
  e.hp = Math.max(0, e.hp - dmg);
  if (!silent) emit('hit', { enemy: e, dmg: Math.round(dmg), cause });
  if (e.hp <= 0) killEnemy(b, e);
}

function killEnemy(b, e) {
  e.alive = false;
  b.kills += 1;
  const now = Date.now();
  if (e.kind === 'ghost') say(e.def.burst_message, 'good');
  else if (e.kind === 'shark') say(`${e.name} is slain!`, 'good');
  else say(`${e.name} is going down!`, 'good');
  emit('sunk', { enemy: e });
  // Loot floats where she went down.
  const table = e.kind === 'shark' ? [...SHARK.loot, { id: e.look.trophy, n: 1, chance: 1 }]
    : e.kind === 'colossus' ? [] : e.def.loot;
  const ids = [];
  for (const l of table) if (b.rnd() < l.chance) for (let i = 0; i < l.n; i++) ids.push(l.id);
  ids.forEach((id, i) => b.drops.push({
    id: `d${++seq}`, def_id: id, name: ITEM_DEFS[id]?.name || id,
    bearing: wrapAngle(e.bearing + (i - ids.length / 2) * 0.08), range: Math.max(18, e.range + (i % 2 ? 6 : -6)),
    expires_at: now + C.drop_float_s * 1000,
  }));
  if (e.legendary) legendaryKill(e);
}

function legendaryKill(e) {
  const v = e.look;
  const c = getCaptain();
  const msg = v.log.replace('{captain}', c.name).replace('{bonus}', v.treasury_bonus);
  depositTreasuryBonus(v.treasury_bonus, msg);
  emit('legendary_kill', { enemy: e, bonus: v.treasury_bonus, message: msg });
}

function hitMultiplier(e, weakId, now) {
  if (!weakId || !e.weak_spots?.some((w) => w.id === weakId)) return 1;
  return e.spotted_until > now ? C.spotted_weak_spot_multiplier : C.weak_spot_multiplier;
}

/**
 * A player cannonball connected (decided by the 3D view's collision test, or by resolveShot()).
 * @returns {{ok, dmg, weak, cancelled}}
 */
export function registerHit(enemyId, ammoId = 'cannonball', weakId = null) {
  const b = battle;
  if (!b || b.outcome) return { ok: false };
  const e = b.enemies.find((x) => x.id === enemyId && x.alive);
  if (!e) return { ok: false };
  const now = Date.now();
  const ammo = AMMO[ammoId] || AMMO.cannonball;
  const armory = getGuild().hideout_upgrades.armory || 0;
  const mult = hitMultiplier(e, weakId, now);
  let cancelled = false;
  if (e.kind === 'ghost') {
    e.hits += ammoId === 'wraithball' ? C.wraith_ghost_hits : 1;
    emit('hit', { enemy: e, dmg: 1, weak: mult > 1, ammo: ammoId });
    e.hp = Math.max(0, e.max - e.hits);
    if (e.hp <= 0) killEnemy(b, e);
    return { ok: true, dmg: 1, weak: mult > 1 };
  }
  if (e.kind === 'shark' && e.state === 'telegraph') {
    e.state = 'stunned';
    e.stun_until = now + SHARK.stun_s * 1000;
    cancelled = true;
    emit('cancel', { enemy: e });
    say(SHARK.cancel_message, 'good');
  }
  const dmg = ammo.damage * (1 + C.armory_damage_per_level * armory) * mult * (ammoId === 'wraithball' ? 1.5 : 1);
  if (e.kind === 'ship') {
    if (ammoId === 'chainshot') { e.immobile_until = now + C.chain_immobilize_s * 1000; e.mast_down_until = e.immobile_until; }
    if (ammoId === 'firebomb') e.burn_until = now + C.burn_s * 1000;
    if (ammoId === 'wraithball') e.cursed_until = now + C.curse_s * 1000;
  }
  damageEnemy(b, e, dmg, { cause: ammoId });
  return { ok: true, dmg: Math.round(dmg), weak: mult > 1, cancelled };
}

// ───────────────────────────── Player actions ─────────────────────────────

/** Rudder −1 (hard to port) … +1 (hard to starboard). */
export function steer(r) { if (battle) battle.player.rudder = clamp(r, -1, 1); }

export function reloadRemaining(now = Date.now()) {
  return battle ? Math.max(0, battle.player.reload_at - now) / 1000 : 0;
}

/** Spend a shot and start the reload. The caller decides whether it connects. */
export function fire(ammoId = 'cannonball') {
  const b = battle;
  if (!b || b.outcome) return { ok: false, reason: 'No battle' };
  const now = Date.now();
  if (now < b.player.reload_at) return { ok: false, reason: 'Reloading…' };
  const r = fireCannon(ammoId);
  if (!r.ok) return r;
  const reload = reloadSeconds(now);
  b.player.reload_at = now + reload * 1000;
  return { ok: true, ammo: r.ammo, reload_s: reload, wobble: aimWobble(now) };
}

/**
 * Fire a broadside without a 3D view: picks the enemy best lined up with that beam and rolls
 * to hit (worse with a grog curse). side: 1 = starboard, -1 = port.
 */
export function resolveShot(ammoId = 'cannonball', side = 1) {
  const r = fire(ammoId);
  if (!r.ok) return r;
  const b = battle;
  const beam = side * Math.PI / 2;
  const target = b.enemies.filter((e) => e.alive && Math.abs(wrapAngle(e.bearing - beam)) < C.arc_hit_rad)
    .sort((x, y) => Math.abs(wrapAngle(x.bearing - beam)) - Math.abs(wrapAngle(y.bearing - beam)))[0];
  if (!target) { emit('miss', { side }); return { ...r, hit: false, reason: 'Nothing on that beam' }; }
  const hit = b.rnd() < 0.8 - r.wobble * 2 - target.range / 900;
  if (!hit) { emit('miss', { side, enemy: target }); return { ...r, hit: false }; }
  const weak = target.spotted_until > Date.now() ? target.weak_spots?.[0]?.id : null;
  return { ...r, hit: true, ...registerHit(target.id, ammoId, weak), enemy: target };
}

/** Roll a powder keg off the stern: it floats behind the ship and blows when something comes close. */
export function dropKeg() {
  const b = battle;
  if (!b || b.outcome) return dropKegOverStern();
  const r = dropKegOverStern();
  if (!r.ok) return r;
  const now = Date.now();
  const k = { id: `k${++seq}`, bearing: Math.PI, range: 10, armed_at: now + 600, expires_at: now + 25_000 };
  b.kegs.push(k);
  emit('keg', { keg: k });
  return { ok: true, keg: k };
}

/** A floating keg blows (contact, or shot by the player). */
export function detonateKeg(kegId) {
  const b = battle;
  const k = b?.kegs.find((x) => x.id === kegId);
  if (!k) return { ok: false };
  b.kegs.splice(b.kegs.indexOf(k), 1);
  emit('keg_blast', { keg: k });
  const now = Date.now();
  for (const e of b.enemies.filter((x) => x.alive)) {
    if (polarDist(e, k) > C.keg_blast_radius) continue;
    if (e.kind === 'shark' && e.state === 'telegraph') {
      e.state = 'stunned';
      e.stun_until = now + SHARK.stun_s * 1000;
      emit('cancel', { enemy: e });
      say(SHARK.cancel_message, 'good');
    }
    if (e.kind === 'ghost') { e.hits += 1; e.hp = Math.max(0, e.max - e.hits); if (!e.hp) killEnemy(b, e); }
    else damageEnemy(b, e, C.keg_blast_damage, { cause: 'keg' });
  }
  return { ok: true };
}

/** Crow's nest spyglass: mark an enemy's weak spots (bigger multiplier while marked). */
export function spotWeakSpots(enemyId) {
  const e = battle?.enemies.find((x) => x.id === enemyId && x.alive);
  if (!e) return { ok: false };
  e.spotted_until = Date.now() + C.spot_duration_s * 1000;
  emit('spotted', { enemy: e });
  return { ok: true, names: (e.weak_spots || []).map((w) => w.name) };
}

/** Crow's nest rifle: snipe the powder keg on an enemy deck. */
export function snipeKeg(enemyId) {
  const b = battle;
  const e = b?.enemies.find((x) => x.id === enemyId && x.alive);
  if (!e || !e.keg) return { ok: false, reason: 'No keg to hit' };
  e.keg = false;
  emit('keg_blast', { enemy: e });
  say(`Sniped the powder keg on the ${e.name}!`, 'good');
  damageEnemy(b, e, C.snipe_keg_damage, { cause: 'snipe' });
  return { ok: true };
}

/** Bilge bucket: throw water over the side. */
export function bail() {
  if (!battle) return { ok: false };
  battle.player.flood = Math.max(0, battle.player.flood - C.bail_amount);
  return { ok: true, flood: battle.player.flood };
}
export function plank() {
  const r = plankBreach();
  if (r.ok && battle) battle.player.flood = Math.max(0, battle.player.flood - C.bail_amount / 2);
  return r;
}

/** Harpoon a floating drop onto the deck. Works during and after the battle. */
export function harpoonDrop(dropId) {
  const b = battle;
  const d = b?.drops.find((x) => x.id === dropId);
  if (!d) return { ok: false, reason: 'Gone' };
  if (d.range > C.harpoon_range) return { ok: false, reason: 'Out of harpoon range' };
  const left = loadCargo([d.def_id]);
  if (left.length) return { ok: false, reason: 'Deck is full' };
  b.drops.splice(b.drops.indexOf(d), 1);
  emit('harpooned', { drop: d });
  return { ok: true, name: d.name };
}

// ───────────────────────────── Ending ─────────────────────────────

export function endBattle(outcome = 'escaped') {
  const b = battle;
  if (!b || b.outcome) return b;
  b.outcome = outcome;
  b.ended_at = Date.now();
  b.shots = [];
  b.player.rudder = 0;
  markEncounter(null);
  const c = getCaptain();
  if (outcome === 'victory') {
    const boss = enc.bosses[b.arche];
    // Boss spoils float with the rest.
    if (boss?.loot) {
      for (const l of boss.loot) if (b.rnd() < l.chance) for (let i = 0; i < l.n; i++) b.drops.push({
        id: `d${++seq}`, def_id: l.id, name: ITEM_DEFS[l.id]?.name || l.id,
        bearing: (b.rnd() - 0.5) * 2, range: 40 + b.rnd() * 40, expires_at: b.ended_at + C.drop_float_s * 1000,
      });
    }
    if (b.event_key) markEventCleared(b.event_key);
    const msg = boss?.log ? boss.log.replace('{captain}', c.name) : `${c.name} defeated ${b.title}!`;
    insertLog({ kind: b.source === 'siege' ? 'siege' : 'encounter', message: msg });
    say(C.victory_message, 'good');
    try { b.onVictory?.(b); } catch (e) { console.error(e); }
  } else if (outcome === 'escaped') {
    const sharkLeft = b.enemies.some((e) => e.alive && e.kind === 'shark');
    say(sharkLeft ? SHARK.flee_message : C.escape_message, 'info');
    insertLog({ kind: 'encounter', message: `${c.name} fought off ${b.title} (${b.kills} sunk).` });
  } else if (outcome === 'distressed') {
    insertLog({ kind: 'encounter', message: `${b.title} holed ${c.ship_name}! Crew needed.` });
  }
  emit('end', { outcome });
  return b;
}

/** Forget a finished battle (drops it from the HUD). */
export function dismissBattle() {
  if (battle && !battle.outcome) endBattle('escaped');
  battle = null;
  emit('dismiss', {});
}

/** Relative (bearing, range) -> world offset from the ship at `heading`. */
export function toWorld(o, heading) {
  const a = heading + o.bearing;
  return { x: Math.sin(a) * o.range, z: -Math.cos(a) * o.range };
}
export { TAU };

// Ambushes rolled by the voyage tick start here when the app is open and visible.
setCombatHooks({
  isLive,
  start: (p) => startBattle(p.arche, { variant: p.variant, seed: p.seed, source: 'ambush' }),
});
