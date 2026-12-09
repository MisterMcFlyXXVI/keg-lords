// Port & Hideout NPCs: who is standing around here, low-poly portrait busts (rendered lazily by the
// Three.js bust renderer), and a typewriter dialogue box whose topics read live game data.
// Every NPC name, line and location comes from /src/data/*.json.

import npcsData from '../data/npcs.json';
import worldMap from '../data/worldMap.json';
import contractsData from '../data/contracts.json';
import { getCaptain, getGuild } from '../core/state.js';
import { getWorldEvents } from '../core/weather.js';
import { formatDuration } from '../core/navigation.js';
import { icon } from './icons.js';
import {
  COMPANIES, HIDEOUT_UPGRADES, reputationLevel, getBilgeRatOffers, findPet, upgradeCost,
} from '../core/voyageEngine.js';
import { FLAMES, FOODS, legendProgress, meetsRequirement, raiseEmissary } from '../core/shipyard.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const NPCS = npcsData.npcs;

/** NPCs present at a location right now (the Sky Lord appears anywhere while his event burns). */
export function npcsAt(loc, now = Date.now()) {
  const active = getWorldEvents(now).active;
  return NPCS.filter((n) => {
    const a = n.appears_at || {};
    if (a.events) return active.some((e) => a.events.includes(e.type));
    if (!loc) return false;
    if (a.ids) return a.ids.includes(loc.id);
    return (a.types || []).includes(loc.type);
  });
}

/** Lazily rendered portrait (three.js only loads when a portrait is first needed). */
let bustMod = null;
async function portraitUrl(npc, size = 160) {
  bustMod ||= await import('../engine/portraitBust.js');
  return bustMod.npcBust(npc, size);
}
export function hydratePortraits(root) {
  root.querySelectorAll('img[data-npc-portrait]').forEach(async (img) => {
    const npc = NPCS.find((n) => n.id === img.dataset.npcPortrait);
    if (!npc || img.dataset.done) return;
    img.dataset.done = '1';
    try { img.src = await portraitUrl(npc, Number(img.dataset.size) || 160); } catch { /* WebGL unavailable -> keep the silhouette */ }
  });
}

/** The list of faces at this port. */
export function npcListHtml(loc) {
  const here = npcsAt(loc);
  if (!here.length) return '';
  return `<div class="npc-list">${here.map((n) => `
    <button class="npc-chip${n.sky_lord ? ' npc-chip--lord' : ''}" data-npc="${esc(n.id)}">
      <img alt="" data-npc-portrait="${esc(n.id)}" data-size="96" src="${SILHOUETTE}"/>
      <span><strong>${esc(n.name)}</strong><small>${esc(n.title)}</small></span>
    </button>`).join('')}</div>`;
}
const SILHOUETTE = `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#2a1b10"/><circle cx="5" cy="4" r="2.2" fill="#4a3424"/><rect x="2" y="6.6" width="6" height="3.4" rx="1.4" fill="#4a3424"/></svg>')}`;

// ───────────────────────────── Topics (live data) ─────────────────────────────

const TOPIC_LABEL = {
  world_events: 'Any rumours?', lantern_flames: 'Lantern flames?', bilge_rat: "What's on the board?",
  hideout_upgrades: 'How are the wings?', crew_milestones: 'How is the crew doing?', legend: `Am I a ${contractsData.meta.legend_title} yet?`,
  company: 'How do you rate me?', galley: 'Cooking tips?', emissary: 'Emissary flags?',
};

function topicText(npc, topic) {
  const c = getCaptain(), g = getGuild(), now = Date.now();
  switch (topic) {
    case 'world_events': {
      const { active, upcoming } = getWorldEvents(now);
      const a = active.map((e) => `${e.name} at ${e.location_name} (${e.grid}), ${formatDuration(e.ends_at - now)} left. Word is: ${e.reward_hint}.`);
      const u = upcoming.slice(0, 2).map((e) => `${e.name} near ${e.grid} in ${formatDuration(e.starts_at - now)}.`);
      if (npc.sky_lord) return active.length ? `${a[0].toUpperCase()} COME AND TAKE IT, IF YOU DARE.` : 'THE SKY IS QUIET. FOR NOW.';
      return [a.length ? `Right now: ${a.join(' ')}` : 'Nothing burning on the horizon right now.', u.length ? `Coming up: ${u.join(' ')}` : ''].join(' ');
    }
    case 'lantern_flames': {
      const owned = c.unlocked_flames || [];
      const next = Object.values(FLAMES).filter((f) => !owned.includes(f.id));
      return next.length
        ? `You burn ${FLAMES[c.lantern_flame]?.name || 'plain'} flames. Collectors also trade in ${next.map((f) => `${f.name} (${f.price_gold}g${meetsRequirement(f.requires).ok ? '' : `, needs ${meetsRequirement(f.requires).reason}`})`).join(', ')}. Ask at the Shipwright in your Ship & Crew tab.`
        : 'Every flame colour I know of, you own already. Show-off.';
    }
    case 'bilge_rat': {
      const offers = getBilgeRatOffers(now);
      return `Today's notes: ${offers.map((o) => `"${o.template.title}" for ${o.template.reward_gold}g`).join('; ')}. Board turns over in ${formatDuration(offers[0]?.expires_at - now)}.`;
    }
    case 'hideout_upgrades': {
      const rows = Object.entries(HIDEOUT_UPGRADES).map(([k, d]) => {
        const lv = g.hideout_upgrades[k] ?? 0;
        return `${d.label} Lv ${lv}/${d.max_level}${lv < d.max_level ? ` (next ${upgradeCost(k, lv).toLocaleString()}g)` : ' (finished!)'}`;
      });
      return `Treasury holds ${g.treasury_gold.toLocaleString()}g. ${rows.join(', ')}.`;
    }
    case 'crew_milestones': {
      const pets = (c.unlocked_pets || []).map(findPet).filter(Boolean);
      return `You've ${c.unlocked_cosmetics.length} ship sets in the drydock, ${pets.length} pet${pets.length === 1 ? '' : 's'} in the menagerie${pets.length ? ` (${pets.map((p) => p.name).join(', ')})` : ''}, and ${c.gold.toLocaleString()}g in your own purse.`;
    }
    case 'legend': {
      const lp = legendProgress(c);
      if (lp.isLegend) return `The tally is complete. You are a ${contractsData.meta.legend_title}. The ghostlight flames and ${contractsData.meta.legend_title} set are yours to claim.`;
      return `The tally says: ${lp.rows.map((r) => `${r.name} ${r.level}/${r.required}`).join(', ')}. Reach level ${lp.required} with all three and return to me.`;
    }
    case 'company': {
      const co = COMPANIES[npc.company];
      const lv = reputationLevel(c.reputation[npc.company]);
      return `${co.name}: you stand at level ${lv} with us (${c.reputation[npc.company] || 0} rep). We buy ${co.buys.join(', ').replace(/_/g, ' ')}.${c.emissary_flag === npc.company ? ' And you fly our flag! Good.' : ''}`;
    }
    case 'galley': {
      const p = c.supplies.pantry || {};
      return `Your pantry: ${Object.entries(FOODS).map(([id, f]) => `${p[id] || 0}× ${f.name}`).join(', ')}. Pull it off the stove between cooked and burnt, never before. Underdone fish is a fortnight in the head.`;
    }
    case 'emissary':
      return c.emissary_flag
        ? `You fly the ${COMPANIES[c.emissary_flag]?.name} flag: their goods sell for more. Lower it whenever you like.`
        : 'Raise a company flag and they pay you more for their goods. Pick one below.';
    default: return '';
  }
}

// ───────────────────────────── Dialogue box ─────────────────────────────

let typer = 0;
export function openDialogue(host, npcId, { toast = () => {}, onChange = () => {} } = {}) {
  const npc = NPCS.find((n) => n.id === npcId);
  if (!npc) return;
  let lineIx = 0;
  const greeting = npc.greeting[Math.floor(Date.now() / 60000) % npc.greeting.length];
  host.innerHTML = `
    <div class="dialogue${npc.sky_lord ? ' dialogue--lord' : ''}" role="dialog" aria-label="${esc(npc.name)}">
      <div class="dialogue__head">
        <img class="dialogue__bust" alt="" data-npc-portrait="${esc(npc.id)}" data-size="192" src="${SILHOUETTE}"/>
        <div><div class="port-head__kicker">${esc(npc.title)}</div><h3>${esc(npc.name)}</h3><p class="muted">${esc(npc.spot)}</p></div>
        <button class="btn-link" data-dlg="close" aria-label="Close dialogue">${icon('close')}</button>
      </div>
      <p class="dialogue__text" aria-live="polite"></p>
      <div class="dialogue__topics">
        ${npc.tracks.map((t) => `<button class="btn-oak" data-topic="${t}">${esc(npc.sky_lord ? 'WHAT DO YOU WANT?' : TOPIC_LABEL[t] || t)}</button>`).join('')}
        <button class="btn-oak" data-dlg="gossip">${npc.sky_lord ? 'Taunt him back' : 'Anything else?'}</button>
      </div>
      ${npc.tracks.includes('emissary') ? `<div class="dialogue__flags">${Object.values(COMPANIES).map((co) => `<button class="flag-btn${getCaptain().emissary_flag === co.id ? ' is-on' : ''}" data-flag="${co.id}" style="--flag:${co.color}">${esc(co.name)}</button>`).join('')}<button class="flag-btn" data-flag="">Lower flag</button></div>` : ''}
    </div>`;
  const text = host.querySelector('.dialogue__text');
  const say = (s) => {
    clearInterval(typer);
    text.textContent = '';
    let i = 0;
    typer = setInterval(() => { i += 2; text.textContent = s.slice(0, i); if (i >= s.length) clearInterval(typer); }, 18);
    text.onclick = () => { clearInterval(typer); text.textContent = s; };
  };
  say(greeting);
  hydratePortraits(host);
  host.querySelectorAll('[data-topic]').forEach((b) => (b.onclick = () => say(topicText(npc, b.dataset.topic))));
  host.querySelector('[data-dlg="gossip"]').onclick = () => {
    const pool = npc.sky_lord ? npc.taunts : npc.lines;
    say(pool[lineIx++ % pool.length]);
  };
  host.querySelector('[data-dlg="close"]').onclick = () => { clearInterval(typer); host.innerHTML = ''; };
  host.querySelectorAll('[data-flag]').forEach((b) => (b.onclick = () => {
    raiseEmissary(b.dataset.flag || null);
    toast(b.dataset.flag ? `${COMPANIES[b.dataset.flag].name} flag raised!` : 'Flag lowered.');
    onChange();
    openDialogue(host, npcId, { toast, onChange });
  }));
  host.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

/** Text description of what each hideout wing looks like at its level (matches islandMesh.js). */
export function wingVisual(key, lv) {
  const pets = (getCaptain().unlocked_pets || []).map(findPet).filter(Boolean);
  switch (key) {
    case 'tavern': return `${Math.max(1, lv)} roof tier${lv > 1 ? 's' : ''}, ${lv} crew banner${lv === 1 ? '' : 's'} flying`;
    case 'drydock': return `${lv} crane${lv === 1 ? '' : 's'} over ${Math.max(1, Math.ceil(lv / 2))} slipway${Math.ceil(lv / 2) > 1 ? 's' : ''}`;
    case 'beacon': return `Arena brazier burning at strength ${lv}, lit in your lantern colour`;
    case 'armory': return `${lv * 2} cannons racked, forge chimney ${18 + lv * 6} ft`;
    case 'menagerie': return lv > 0 ? `${Math.min(pets.length, 2 + lv * 2)} of ${pets.length} adopted pets on perches${pets.length ? `: ${pets.slice(0, 2 + lv * 2).map((p) => p.name).join(', ')}` : ''}` : 'An empty pen, waiting to be built';
    default: return '';
  }
}

export const homeName = () => worldMap.locations.find((l) => l.id === worldMap.home_outpost_id)?.name;
export const COMPANY_IDS = Object.keys(contractsData.trading_companies);
