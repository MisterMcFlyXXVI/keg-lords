// Mobile-first HUD: iOS-style bottom tab bar, voyage telemetry drawer, course
// plotting sheet, location inspector, Port/Hideout modal and Ship & Crew view.

import world from '../data/worldMap.json';
import shipsData from '../data/ships.json';
import contracts from '../data/contracts.json';
import { getState, update, resetState } from '../core/state.js';
import { windAt, compassName, stormAt, eruptionState, worldEvents } from '../core/weather.js';
import {
  SAIL_PACES, SHIPS, locationsById, PORT_TYPES, positionAt, previewRoute, formatDuration, toKnots,
  windCategory, gridLabel, relativeWindAngleDeg,
} from '../core/navigation.js';
import {
  advanceVoyage, startVoyage, dropAnchor, patchHull, generateOffers, acceptContract, abandonContract,
  sellCargo, sellableAt, jettison, changeShip, buyHideoutUpgrade, buyShipUpgrade, hideoutUpgradeCost,
  HIDEOUT_MAX, HIDEOUT_INFO, maxHull, cargoCapacity, cargoUsed, currentPosition, isPort, MAX_ACTIVE_CONTRACTS, repFactions, graceWindowMs,
} from '../core/voyageEngine.js';

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const gold = (n) => `${Math.round(n).toLocaleString()}`;
const FACTIONS = contracts.factions;
const TYPE_LABEL = world.location_types;
// Minimal DOM morph: patches only changed nodes so per-second refreshes keep
// scroll position and never swallow a tap mid-press.
function morph(from, to) {
  for (const a of [...from.attributes]) if (!to.hasAttribute(a.name)) from.removeAttribute(a.name);
  for (const a of [...to.attributes]) if (from.getAttribute(a.name) !== a.value) from.setAttribute(a.name, a.value);
  const fc = [...from.childNodes];
  const tc = [...to.childNodes];
  tc.forEach((t, i) => {
    const f = fc[i];
    if (!f) from.appendChild(t);
    else if (f.nodeType !== t.nodeType || f.nodeName !== t.nodeName) from.replaceChild(t, f);
    else if (f.nodeType === 3 || f.nodeType === 8) { if (f.nodeValue !== t.nodeValue) f.nodeValue = t.nodeValue; }
    else if (f.nodeType === 1) morph(f, t);
  });
  for (let i = tc.length; i < fc.length; i++) fc[i].remove();
}
function setHtml(el, html) {
  const next = el.cloneNode(false);
  next.innerHTML = html;
  morph(el, next);
}
const ITEM_ICON = { chest: '🧰', skull: '💀', crate: '📦', fish: '🐟', flag: '🏴', relic: '🧭', trinket: '🍾', cursed: '☠️', keg: '🛢️' };

export function initHud({ chart }) {
  const ui = {
    view: 'chart',
    pace: getState().active_voyage.sail_pace || 'full_billow',
    drawerOpen: false,
    preview: null,
    inspected: null,
    portModal: null, // { id, tab }
  };

  // ---------------- toasts ----------------
  const toastRoot = $('#toasts');
  function toast(text, kind = 'info') {
    const el = document.createElement('div');
    el.className = `toast toast-${kind}`;
    el.textContent = text;
    toastRoot.appendChild(el);
    setTimeout(() => el.classList.add('out'), 3800);
    setTimeout(() => el.remove(), 4300);
  }
  const haptic = () => navigator.vibrate?.(8);

  // ---------------- tab bar ----------------
  const tabs = [
    { id: 'chart', label: 'Sea Chart', icon: '🗺️' },
    { id: 'deck', label: '3D Deck', icon: '⚓' },
    { id: 'port', label: 'Port & Hideout', icon: '🍺' },
    { id: 'ship', label: 'Ship & Crew', icon: '⛵' },
  ];
  const tabbar = $('#tabbar');
  tabbar.innerHTML = tabs.map((t) => `<button class="tab" data-tab="${t.id}" aria-label="${t.label}"><span class="tab-icon">${t.icon}</span><span class="tab-label">${t.label}</span></button>`).join('');
  tabbar.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    haptic();
    setView(b.dataset.tab);
  });
  function setView(v) {
    ui.view = v;
    document.querySelectorAll('.view').forEach((el) => el.classList.toggle('active', el.id === `view-${v}`));
    tabbar.querySelectorAll('.tab').forEach((el) => el.classList.toggle('active', el.dataset.tab === v));
    chart.setVisible(v === 'chart');
    renderViews();
    renderDrawer();
  }

  // ---------------- top bar ----------------
  function renderTopbar() {
    const s = getState();
    $('#topbar').innerHTML = `
      <div class="brand"><span class="brand-keg">🛢️</span><span>KEG LORDS</span></div>
      <div class="purse">
        <span title="Personal gold">🪙 ${gold(s.captain.gold)}</span>
        <span title="Guild treasury" class="treasury">🏦 ${gold(s.guild.treasury_gold)}</span>
      </div>`;
  }

  // ---------------- chart overlay tools ----------------
  const tools = $('#chart-tools');
  tools.innerHTML = `
    <button class="fab" data-act="zoom-in" aria-label="Zoom in">＋</button>
    <button class="fab" data-act="zoom-out" aria-label="Zoom out">－</button>
    <button class="fab" data-act="center" aria-label="Center on ship">⛵</button>
    <button class="fab fab-wide" data-act="plot" aria-label="Plot course">🧭 Plot</button>`;
  tools.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    haptic();
    const act = b.dataset.act;
    if (act === 'zoom-in') chart.zoom(1.5);
    if (act === 'zoom-out') chart.zoom(1 / 1.5);
    if (act === 'center') chart.centerOnShip();
    if (act === 'plot') togglePlot();
  });

  function togglePlot(force) {
    const s = getState();
    const on = force ?? !chart.isPlotMode();
    if (on && (s.active_voyage.status === 'sailing' || s.active_voyage.status === 'distressed')) {
      toast('Already under way. Drop anchor to plot a new course.', 'warn');
      return;
    }
    chart.setPlotMode(on);
    if (!on) chart.clearWaypoints();
    ui.inspected = null;
    chart.select(null);
    tools.querySelector('[data-act="plot"]').classList.toggle('on', on);
    renderSheet();
  }

  // ---------------- bottom sheet: plot panel or inspector ----------------
  const sheet = $('#sheet');
  function renderSheet() {
    if (ui.view !== 'chart') { sheet.hidden = true; return; }
    if (chart.isPlotMode()) return renderPlotSheet();
    if (ui.inspected) return renderInspector(ui.inspected);
    sheet.hidden = true;
  }

  function renderPlotSheet() {
    const s = getState();
    const wps = chart.getWaypoints();
    const p = ui.preview;
    const warnings = [];
    if (p?.warnings.length) warnings.push(`⚠ Leg ${p.warnings.map((w) => w.leg).join(', ')} runs aground on ${[...new Set(p.warnings.flatMap((w) => w.aground))].map((id) => locationsById[id].name).join(', ')}.`);
    if (p?.stormSegments) warnings.push(`⛈ Course passes through the storm${s.active_voyage.kegs_on_board ? ', with kegs on deck!' : '.'}`);
    if (p?.eruptionSegments) warnings.push('🌋 Course passes an erupting volcano.');
    const last = wps[wps.length - 1];
    const dest = last ? (last.location_id ? locationsById[last.location_id].name : `open water ${gridLabel(last.x, last.z)}`) : null;
    sheet.hidden = false;
    setHtml(sheet, `
      <div class="sheet-grip"></div>
      <div class="sheet-head">
        <div>
          <div class="eyebrow">Plotting course</div>
          <div class="sheet-title">${wps.length ? `${wps.length - 1} waypoint${wps.length === 2 ? '' : 's'} → ${esc(dest)}` : 'Tap the chart to drop waypoints'}</div>
        </div>
        <button class="btn-ghost" data-act="plot-cancel">Cancel</button>
      </div>
      <div class="seg" role="radiogroup" aria-label="Sail pace">
        ${Object.values(SAIL_PACES).map((pc) => `<button role="radio" aria-checked="${ui.pace === pc.id}" class="seg-btn ${ui.pace === pc.id ? 'on' : ''}" data-pace="${pc.id}"><b>${pc.label}</b><small>${pc.minutes_per_square} min/sq</small></button>`).join('')}
      </div>
      ${p ? `<div class="stats-row">
          <div><small>Distance</small><b>${(p.distance / 1000).toFixed(1)} sq</b></div>
          <div><small>Sailing time</small><b>${formatDuration(p.duration)}</b></div>
          <div><small>Arrive</small><b>${new Date(p.eta).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</b></div>
        </div>` : '<p class="muted">Waypoints snap to islands, outposts and forts. Plot around land and the storm.</p>'}
      ${warnings.map((w) => `<div class="warn">${esc(w)}</div>`).join('')}
      <div class="btn-row">
        <button class="btn" data-act="undo" ${wps.length ? '' : 'disabled'}>Undo</button>
        <button class="btn" data-act="clear" ${wps.length ? '' : 'disabled'}>Clear</button>
        <button class="btn btn-primary" data-act="weigh" ${wps.length >= 2 ? '' : 'disabled'}>⚓ Weigh Anchor</button>
      </div>`);
  }

  function renderInspector(loc) {
    const s = getState();
    const now = Date.now();
    const region = world.regions[loc.region];
    const targeting = s.captain.active_contracts.filter((c) => c.target_location_id === loc.id);
    const ev = worldEvents(now).active.find((e) => e.location_id === loc.id);
    const er = loc.volcano ? eruptionState(loc, now) : null;
    const featureNames = [...new Set(loc.blueprint.features.map((f) => f.type.replace(/_/g, ' ')))];
    const port = PORT_TYPES.has(loc.type);
    const here = s.captain.at_location === loc.id;
    sheet.hidden = false;
    setHtml(sheet, `
      <div class="sheet-grip"></div>
      <div class="sheet-head">
        <div>
          <div class="eyebrow">${esc(TYPE_LABEL[loc.type])} · ${esc(loc.grid)} · ${esc(region.name)}</div>
          <div class="sheet-title">${esc(loc.name)}</div>
        </div>
        <button class="btn-ghost" data-act="close-inspect" aria-label="Close">✕</button>
      </div>
      ${loc.description ? `<p class="desc">${esc(loc.description)}</p>` : ''}
      ${featureNames.length ? `<div class="chips">${featureNames.map((f) => `<span class="chip">${esc(f)}</span>`).join('')}</div>` : ''}
      ${here ? `<div class="ok">${port ? '⚓ Docked here' : '⚓ Anchored here'}</div>` : ''}
      ${er ? `<div class="${er.erupting ? 'warn' : 'muted'}">🌋 ${er.erupting ? `Erupting! Calms in ${formatDuration(er.ends_at - now)}` : `Next eruption in ${formatDuration(er.next_eruption_at - now)}`}</div>` : ''}
      ${ev ? `<div class="event">⚑ ${esc(ev.name)}: ${esc(ev.blurb)} Ends in ${formatDuration(ev.ends_at - now)}.</div>` : ''}
      ${targeting.map((c) => `<div class="contract-tag">✖ Contract: ${esc(c.title)} (${esc(c.status)})</div>`).join('')}
      <div class="btn-row">
        ${port ? `<button class="btn btn-primary" data-act="open-port" data-id="${loc.id}">${loc.type === 'guild_hideout' ? '🍺 Enter Hideout' : '📜 Open Port'}</button>` : ''}
        ${here ? '' : `<button class="btn" data-act="course-here" data-id="${loc.id}">🧭 Set Course Here</button>`}
      </div>`);
  }

  sheet.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act],[data-pace]');
    if (!b) return;
    haptic();
    if (b.dataset.pace) { ui.pace = b.dataset.pace; refreshPreview(); return; }
    const act = b.dataset.act;
    if (act === 'plot-cancel') togglePlot(false);
    if (act === 'undo') chart.undoWaypoint();
    if (act === 'clear') chart.clearWaypoints();
    if (act === 'weigh') weighAnchor();
    if (act === 'close-inspect') { ui.inspected = null; chart.select(null); renderSheet(); }
    if (act === 'open-port') openPort(b.dataset.id);
    if (act === 'course-here') {
      const id = b.dataset.id;
      togglePlot(true);
      chart.addWaypointAt(id);
    }
  });

  function refreshPreview() {
    const s = getState();
    const wps = chart.getWaypoints();
    ui.preview = wps.length >= 2 ? previewRoute({ waypoints: wps, shipType: s.captain.active_ship_type, pace: ui.pace, upgrades: s.captain.ship_upgrades }) : null;
    renderSheet();
  }

  function weighAnchor() {
    const wps = chart.getWaypoints();
    const res = update((s) => startVoyage(s, { waypoints: wps, pace: ui.pace }));
    if (!res.ok) { toast(res.reason, 'warn'); return; }
    toast(`Anchor up! ETA ${formatDuration(res.eta - Date.now())}. Safe to close Safari, the voyage keeps sailing.`, 'good');
    chart.setPlotMode(false);
    chart.clearWaypoints();
    tools.querySelector('[data-act="plot"]').classList.remove('on');
    ui.drawerOpen = false;
    renderSheet();
    renderDrawer();
  }

  // ---------------- telemetry drawer ----------------
  const drawer = $('#drawer');
  drawer.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) { if (e.target.closest('.drawer-summary')) { ui.drawerOpen = !ui.drawerOpen; renderDrawer(); } return; }
    haptic();
    const act = b.dataset.act;
    if (act === 'toggle-drawer') { ui.drawerOpen = !ui.drawerOpen; renderDrawer(); }
    if (act === 'patch') { update((s) => patchHull(s, Date.now())); toast('Hull patched. Under way again!', 'good'); }
    if (act === 'anchor') { if (confirm('Drop anchor here and abandon the rest of this course?')) update((s) => dropAnchor(s, Date.now())); }
    if (act === 'jettison') { if (confirm('Throw this overboard?')) update((s) => jettison(s, b.dataset.uid)); }
    if (act === 'sell-here') openPort(getState().captain.docked_at, 'sell');
  });

  function cargoListHtml(s, allowJettison) {
    const v = s.active_voyage;
    if (!v.loot_on_board.length && !v.kegs_on_board) return '<p class="muted">Deck is empty.</p>';
    return `<ul class="cargo">${v.loot_on_board.map((it) => `<li><span>${ITEM_ICON[it.kind] || '•'} ${esc(it.name)}</span><span class="muted">${gold(it.value)}g${it.slots > 1 ? ` · ${it.slots} slots` : ''}</span>${allowJettison ? `<button class="mini" data-act="jettison" data-uid="${it.uid}" aria-label="Jettison">✕</button>` : ''}</li>`).join('')}
      ${v.kegs_on_board ? `<li><span>🛢️ Gunpowder Keg × ${v.kegs_on_board}</span><span class="muted">volatile</span>${allowJettison ? '<button class="mini" data-act="jettison" data-uid="keg" aria-label="Jettison a keg">✕</button>' : ''}</li>` : ''}</ul>`;
  }

  function renderDrawer() {
    const s = getState();
    const v = s.active_voyage;
    const now = Date.now();
    if (ui.view === 'deck') { drawer.hidden = true; return; }
    drawer.hidden = false;
    const mh = maxHull(s);
    const hullPct = Math.max(0, Math.min(100, (v.hull_hp / mh) * 100));
    const used = cargoUsed(v), cap = cargoCapacity(s);
    const under = v.status === 'sailing' || v.status === 'distressed';
    let summary, body = '';
    if (under) {
      const p = positionAt(v, now);
      const dest = v.waypoints[v.waypoints.length - 1];
      const destName = dest.location_id ? locationsById[dest.location_id].name : gridLabel(dest.x, dest.z);
      const seg = p?.segment;
      const liveWind = windAt(now, p.x, p.z);
      const angle = relativeWindAngleDeg(p.heading, liveWind.dir);
      const nextWpIdx = seg ? seg.leg : 1;
      const nextWp = v.waypoints[nextWpIdx];
      summary = `
        <div class="drawer-line">
          <span class="status-dot ${v.status}"></span>
          <b>${v.status === 'distressed' ? 'IN DISTRESS' : `→ ${esc(destName)}`}</b>
          <span class="eta">${v.status === 'distressed' ? '' : `ETA ${formatDuration(v.eta_at - now)}`}</span>
        </div>
        <div class="progress"><div style="width:${((p?.progress ?? 0) * 100).toFixed(1)}%"></div></div>`;
      body = `
        ${v.status === 'distressed' ? `<div class="distress">
            <b>🚨 Hull breached!</b> The ship sinks in <b>${formatDuration(v.distress_state.grace_until - now)}</b> unless someone bails and patches.
            <button class="btn btn-danger" data-act="patch">🪣 Bail &amp; Patch</button>
          </div>` : ''}
        <div class="grid4">
          <div><small>Speed</small><b>${seg ? toKnots(seg.speed).toFixed(1) : '0'} kn</b></div>
          <div><small>Wind</small><b>${windCategory(angle)}</b><small>${Math.round(angle)}° · from ${compassName(liveWind.dir + Math.PI)}</small></div>
          <div><small>Pace</small><b>${SAIL_PACES[v.sail_pace].label}</b></div>
          <div><small>Position</small><b>${gridLabel(p.x, p.z)}</b><small>${seg?.storm ? '⛈ storm' : ''}</small></div>
        </div>
        <div class="meter"><small>Hull ${v.hull_hp}/${mh}</small><div class="bar hull"><div style="width:${hullPct}%"></div></div></div>
        <div class="meter"><small>Next waypoint</small><b>${nextWp ? esc(nextWp.location_id ? locationsById[nextWp.location_id].name : gridLabel(nextWp.x, nextWp.z)) : '-'} (${nextWpIdx}/${v.waypoints.length - 1})</b></div>
        <h4>Deck cargo <span class="muted">${used}/${cap} slots</span></h4>
        ${cargoListHtml(s, true)}
        <h4>Ship's log</h4>
        <ul class="log">${v.events.slice(-8).reverse().map((e) => `<li class="ev-${e.kind}"><time>${new Date(e.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time> ${esc(e.text)}</li>`).join('')}</ul>
        ${v.status === 'sailing' ? '<button class="btn" data-act="anchor">Drop Anchor Here</button>' : ''}`;
    } else {
      const where = s.captain.at_location ? locationsById[s.captain.at_location].name : `open water ${gridLabel(s.captain.position.x, s.captain.position.z)}`;
      summary = `
        <div class="drawer-line">
          <span class="status-dot ${v.status}"></span>
          <b>${v.status === 'docked' ? 'Docked' : 'Anchored'} · ${esc(where)}</b>
          <span class="eta">🛢️ ${used}/${cap}</span>
        </div>
        <div class="bar hull thin"><div style="width:${hullPct}%"></div></div>`;
      const sellable = s.captain.docked_at ? sellableAt(s, s.captain.docked_at) : null;
      body = `
        <div class="meter"><small>Hull ${v.hull_hp}/${mh}</small><div class="bar hull"><div style="width:${hullPct}%"></div></div></div>
        <h4>Deck cargo <span class="muted">${used}/${cap} slots</span></h4>
        ${cargoListHtml(s, true)}
        ${sellable && (sellable.items.length || sellable.kegs) ? '<button class="btn btn-primary" data-act="sell-here">💰 Sell cargo here</button>' : ''}
        ${v.events.length ? `<h4>Last voyage</h4><ul class="log">${v.events.slice(-5).reverse().map((e) => `<li class="ev-${e.kind}">${esc(e.text)}</li>`).join('')}</ul>` : ''}`;
    }
    drawer.className = `drawer ${ui.drawerOpen ? 'open' : ''} ${v.status}`;
    setHtml(drawer, `
      <button class="drawer-summary" data-act="toggle-drawer" aria-expanded="${ui.drawerOpen}">${summary}</button>
      <div class="drawer-body">${body}</div>`);
  }

  // ---------------- port / hideout modal ----------------
  const modalRoot = $('#modal-root');
  function openPort(id, tab = 'contracts') {
    ui.portModal = { id, tab };
    renderPortModal();
  }
  function closePort() { ui.portModal = null; modalRoot.innerHTML = ''; modalRoot.hidden = true; }

  function renderPortModal() {
    if (!ui.portModal) return;
    const s = getState();
    const now = Date.now();
    const loc = locationsById[ui.portModal.id];
    const hideout = loc.type === 'guild_hideout';
    const dockedHere = s.captain.docked_at === loc.id && s.active_voyage.status === 'docked';
    const tabsDef = [['contracts', '📜 Contracts'], ['sell', '💰 Sell'], ...(loc.type !== 'seapost' ? [['shipwright', '🔨 Shipwright']] : []), ...(hideout ? [['hideout', '🍺 Hideout']] : [])];
    const tab = ui.portModal.tab;
    let content = '';

    if (tab === 'contracts') {
      const offers = generateOffers(loc.id, now, s.guild.hideout_upgrades.tavern);
      const active = s.captain.active_contracts;
      content = `
        <h4>Your contracts <span class="muted">${active.length}/${MAX_ACTIVE_CONTRACTS}</span></h4>
        ${active.length ? active.map((c) => contractCard(c, true)).join('') : '<p class="muted">No contracts. Pick one from the board below.</p>'}
        <h4>Board <span class="muted">new postings in ${formatDuration(offers[0]?.expires_at - now)}</span></h4>
        ${offers.map((o) => contractCard(o, false, active.some((a) => a.id === o.id))).join('')}`;
    } else if (tab === 'sell') {
      const { items, kegs } = sellableAt(s, loc.id);
      const mult = contracts.selling[loc.type].price_multiplier;
      const emissary = (f) => (s.captain.emissary_flag === f ? 1.25 : 1);
      const sellUids = new Set(items.map((i) => i.uid));
      const bonus = s.captain.active_contracts
        .filter((c) => c.status === 'loaded' && s.active_voyage.loot_on_board.filter((i) => i.contract_id === c.id).every((i) => sellUids.has(i.uid)))
        .reduce((t, c) => t + c.bonus, 0);
      const total = bonus + items.reduce((t, it) => t + Math.round(it.value * mult * emissary(it.faction)), 0) + kegs * Math.round(contracts.kegs.gunpowder_keg.value * mult * emissary('tradewind_company'));
      content = dockedHere ? `
        <p class="muted">${loc.type === 'seapost' ? 'Seaposts buy trade goods only (crates, fish, kegs, trinkets).' : 'Every faction trader is here.'} Gold is split <b>70% to you</b>, <b>30% to the Keg Lords treasury</b>.</p>
        ${items.length || kegs ? `<ul class="cargo">${items.map((it) => `<li><span>${ITEM_ICON[it.kind] || '•'} ${esc(it.name)}</span><span>${gold(it.value * mult * emissary(it.faction))}g</span></li>`).join('')}
          ${kegs ? `<li><span>🛢️ Gunpowder Keg × ${kegs}</span><span>${gold(kegs * contracts.kegs.gunpowder_keg.value * mult)}g</span></li>` : ''}</ul>
          <div class="split"><div><small>You</small><b>🪙 ${gold(total * 0.7)}</b></div><div><small>Guild</small><b>🏦 ${gold(total - Math.round(total * 0.7))}</b></div><div><small>Contract bonus</small><b>${bonus ? `+${gold(bonus)}` : '-'}</b></div></div>
          <button class="btn btn-primary btn-block" data-act="sell">💰 Sell All (${gold(total)}g)</button>` : '<p class="muted">Nothing on deck this port will buy.</p>'}` : `
        <p>You must be <b>docked at ${esc(loc.name)}</b> to sell. Loot is cargo, not gold, until it's handed over here.</p>
        <button class="btn btn-primary" data-act="course-to" data-id="${loc.id}">🧭 Plot a course here</button>`;
    } else if (tab === 'shipwright') {
      content = `
        <h4>Ships</h4>
        <div class="ship-cards">${Object.values(SHIPS).map((sh) => `
          <div class="card ${s.captain.active_ship_type === sh.id ? 'selected' : ''}">
            <b>${sh.name}</b><small>${sh.crew.min}-${sh.crew.max} crew · ${sh.cannons} cannons · ${sh.cargo_slots} slots · ${sh.hull_hp} HP</small>
            ${windProfile(sh)}
            ${s.captain.active_ship_type === sh.id ? '<span class="ok">Current ship</span>' : `<button class="btn" data-act="ship" data-type="${sh.id}" ${dockedHere ? '' : 'disabled'}>Take the ${sh.name}</button>`}
          </div>`).join('')}</div>
        ${dockedHere ? '' : '<p class="muted">Dock here to change ships or buy upgrades.</p>'}
        <h4>Upgrades <span class="muted">paid from your gold</span></h4>
        ${Object.entries(shipsData.upgrades).map(([k, u]) => {
          const lvl = s.captain.ship_upgrades[k] || 0;
          return `<div class="row"><div><b>${u.label}</b> <span class="muted">Lv ${lvl}/${u.max}</span><br><small>${u.effect}</small></div>${lvl < u.max ? `<button class="btn" data-act="ship-up" data-key="${k}" ${dockedHere ? '' : 'disabled'}>🪙 ${gold(u.cost[lvl])}</button>` : '<span class="ok">Max</span>'}</div>`;
        }).join('')}`;
    } else if (tab === 'hideout') {
      content = `
        <div class="split"><div><small>Guild</small><b>${esc(s.guild.name)}</b></div><div><small>Treasury</small><b>🏦 ${gold(s.guild.treasury_gold)}</b></div><div><small>Invite code</small><b class="mono">${esc(s.guild.invite_code)}</b></div></div>
        <h4>Hideout upgrades <span class="muted">paid from the treasury</span></h4>
        ${Object.entries(s.guild.hideout_upgrades).map(([k, lvl]) => `
          <div class="row"><div><b>${k[0].toUpperCase() + k.slice(1)}</b> <span class="muted">Lv ${lvl}/${HIDEOUT_MAX}</span><br><small>${HIDEOUT_INFO[k]}</small></div>
          ${lvl < HIDEOUT_MAX ? `<button class="btn" data-act="hideout-up" data-key="${k}" ${dockedHere ? '' : 'disabled'}>🏦 ${gold(hideoutUpgradeCost(lvl))}</button>` : '<span class="ok">Max</span>'}</div>`).join('')}
        ${dockedHere ? '' : '<p class="muted">Dock at the hideout to commission upgrades.</p>'}
        <h4>Guild log</h4>
        <ul class="log">${s.guild_logs.slice(-25).reverse().map((l) => `<li><time>${new Date(l.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</time> ${esc(l.text)}</li>`).join('')}</ul>`;
    }

    modalRoot.hidden = false;
    setHtml(modalRoot, `
      <div class="modal-backdrop" data-act="close"></div>
      <div class="modal" role="dialog" aria-label="${esc(loc.name)}">
        <div class="sheet-grip"></div>
        <div class="sheet-head">
          <div><div class="eyebrow">${esc(TYPE_LABEL[loc.type])} · ${esc(loc.grid)}${dockedHere ? ' · ⚓ docked' : ''}</div><div class="sheet-title">${esc(loc.name)}</div></div>
          <button class="btn-ghost" data-act="close" aria-label="Close">✕</button>
        </div>
        <div class="seg tabs">${tabsDef.map(([id, label]) => `<button class="seg-btn ${tab === id ? 'on' : ''}" data-ptab="${id}">${label}</button>`).join('')}</div>
        <div class="modal-body">${content}</div>
      </div>`);
  }

  function windProfile(sh) {
    const bar = (label, v) => `<div class="wbar"><small>${label}</small><div class="bar"><div style="width:${Math.round((v / 1.2) * 100)}%"></div></div><small>${Math.round(v * 100)}%</small></div>`;
    return `<div class="wind-profile">${bar('Head', sh.wind.headwind)}${bar('Cross', sh.wind.crosswind)}${bar('Tail', sh.wind.tailwind)}</div>`;
  }

  function contractCard(c, mine, taken = false) {
    const f = FACTIONS[c.faction];
    const target = locationsById[c.target_location_id];
    const lootCounts = c.loot.reduce((m, id) => ((m[id] = (m[id] || 0) + 1), m), {});
    const allItems = { ...contracts.loot, ...contracts.cursed_chests };
    return `<div class="contract" style="--fc:${f.color}">
      <div class="contract-head"><b>${esc(c.title)}</b><span class="muted">${esc(f.name)}</span></div>
      <div class="contract-target">→ ${esc(target.name)} <span class="muted">${target.grid}</span>${mine ? ` · <span class="status-${c.status}">${c.status}</span>` : ''}</div>
      <div class="contract-loot">${Object.entries(lootCounts).map(([id, n]) => `<span>${ITEM_ICON[allItems[id].kind]} ${esc(allItems[id].name)}${n > 1 ? ` ×${n}` : ''}</span>`).join('')}${c.kegs ? `<span>🛢️ Keg ×${c.kegs}</span>` : ''}</div>
      <div class="contract-foot"><span>≈ ${gold(c.est_value)}g <small class="muted">incl. ${gold(c.bonus)}g bonus</small></span>
        ${mine ? `<span><button class="mini-btn" data-act="course-to" data-id="${target.id}">🧭 Course</button> ${c.status === 'accepted' ? `<button class="mini-btn" data-act="abandon" data-id="${esc(c.id)}">Abandon</button>` : ''}</span>`
          : `<button class="btn btn-small ${taken ? '' : 'btn-primary'}" data-act="accept" data-id="${esc(c.id)}" ${taken ? 'disabled' : ''}>${taken ? 'Accepted' : 'Accept'}</button>`}
      </div>
    </div>`;
  }

  modalRoot.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act],[data-ptab]');
    if (!b || !ui.portModal) return;
    haptic();
    if (b.dataset.ptab) { ui.portModal.tab = b.dataset.ptab; renderPortModal(); return; }
    const act = b.dataset.act;
    const portId = ui.portModal.id;
    if (act === 'close') return closePort();
    if (act === 'accept') {
      const offer = generateOffers(portId, Date.now(), getState().guild.hideout_upgrades.tavern).find((o) => o.id === b.dataset.id);
      if (!offer) return toast('That posting has expired.', 'warn');
      const r = update((s) => acceptContract(s, offer));
      toast(r.ok ? `Contract accepted: ${offer.title}. Target marked ✖ on your chart.` : r.reason, r.ok ? 'good' : 'warn');
    }
    if (act === 'abandon') update((s) => abandonContract(s, b.dataset.id));
    if (act === 'sell') {
      const r = update((s) => sellCargo(s, portId));
      if (r.ok) toast(`Sold ${r.count} for ${gold(r.total)}g: 🪙 ${gold(r.personal)} to you, 🏦 ${gold(r.guild)} to the guild${r.completed.length ? `. ${r.completed.length} contract${r.completed.length > 1 ? 's' : ''} complete!` : ''}`, 'good');
      else toast(r.reason, 'warn');
    }
    if (act === 'ship') { const r = update((s) => changeShip(s, b.dataset.type)); if (!r.ok) toast(r.reason, 'warn'); }
    if (act === 'ship-up') { const r = update((s) => buyShipUpgrade(s, b.dataset.key)); if (!r.ok) toast(r.reason, 'warn'); }
    if (act === 'hideout-up') { const r = update((s) => buyHideoutUpgrade(s, b.dataset.key)); toast(r.ok ? 'Upgrade commissioned!' : r.reason, r.ok ? 'good' : 'warn'); }
    if (act === 'course-to') {
      closePort();
      const s = getState();
      if (s.active_voyage.status === 'sailing' || s.active_voyage.status === 'distressed') return toast('Already under way. Drop anchor first.', 'warn');
      setView('chart');
      togglePlot(true);
      chart.addWaypointAt(b.dataset.id);
      const l = locationsById[b.dataset.id];
      chart.centerOn(l.x, l.z);
    }
    renderPortModal();
  });

  // ---------------- views: port list, ship & crew, deck ----------------
  function renderPortView() {
    const s = getState();
    const now = Date.now();
    const pos = currentPosition(s, now);
    const home = locationsById[s.guild.home_outpost_id];
    const ports = world.locations.filter((l) => PORT_TYPES.has(l.type) && l.type !== 'guild_hideout')
      .map((l) => ({ l, d: Math.hypot(l.x - pos.x, l.z - pos.z) })).sort((a, b) => a.d - b.d);
    const ev = worldEvents(now);
    const storm = stormAt(now);
    $('#view-port').innerHTML = `
      <div class="page">
        <div class="hero-card" data-open="${home.id}">
          <div class="eyebrow">Crew hideout · ${home.grid}</div>
          <div class="sheet-title">🍺 ${esc(home.name)}</div>
          <p class="desc">${esc(home.description)}</p>
          <div class="split"><div><small>Treasury</small><b>🏦 ${gold(s.guild.treasury_gold)}</b></div><div><small>Tavern</small><b>Lv ${s.guild.hideout_upgrades.tavern}</b></div><div><small>Drydock</small><b>Lv ${s.guild.hideout_upgrades.drydock}</b></div></div>
          <button class="btn btn-primary btn-block" data-open="${home.id}">Enter Hideout</button>
        </div>
        <h3>Sea rumours</h3>
        <ul class="list">
          <li>⛈ Storm over <b>${gridLabel(storm.x, storm.z)}</b>, drifting ${compassName(storm.heading)}</li>
          ${ev.active.map((e) => `<li class="event">⚑ <b>${esc(e.name)}</b> at ${esc(locationsById[e.location_id].name)} (${locationsById[e.location_id].grid}), ends in ${formatDuration(e.ends_at - now)}</li>`).join('')}
          ${ev.upcoming.map((e) => `<li class="muted">⚑ ${esc(e.name)} at ${esc(locationsById[e.location_id].name)} in ${formatDuration(e.starts_at - now)}</li>`).join('')}
        </ul>
        <h3>Outposts &amp; seaposts</h3>
        <ul class="list ports">${ports.map(({ l, d }) => `
          <li data-open="${l.id}"><span>${l.type === 'outpost' ? '⚓' : '◆'} <b>${esc(l.name)}</b> <small class="muted">${l.grid}</small></span><span class="muted">${(d / 1000).toFixed(1)} sq ›</span></li>`).join('')}</ul>
      </div>`;
  }

  function renderShipView() {
    const s = getState();
    const c = s.captain;
    const sh = SHIPS[c.active_ship_type];
    const opt = (list, cur) => list.map((x) => `<option ${x === cur ? 'selected' : ''}>${esc(x)}</option>`).join('');
    const pets = shipsData.pets.slice(0, 3 + s.guild.hideout_upgrades.menagerie);
    const repLevel = (r) => Math.floor(Math.sqrt(r / 25)) + 1;
    $('#view-ship').innerHTML = `
      <div class="page">
        <div class="hero-card">
          <div class="eyebrow">${sh.name} · ${sh.cannons} cannons · ${sh.cargo_slots} cargo slots · ${maxHull(s)} HP</div>
          <input class="title-input" data-field="ship_name" value="${esc(c.ship_name)}" aria-label="Ship name" maxlength="40">
          ${windProfile(sh)}
          <p class="desc">${esc(sh.description)}</p>
          <p class="muted">Change hulls at any outpost's shipwright.</p>
        </div>
        <h3>Captain</h3>
        <label class="field"><span>Name</span><input data-field="name" value="${esc(c.name)}" maxlength="24"></label>
        <div class="split"><div><small>Gold</small><b>🪙 ${gold(c.gold)}</b></div><div><small>Guild</small><b>${esc(s.guild.name)}</b></div><div><small>Invite</small><b class="mono">${esc(s.guild.invite_code)}</b></div></div>
        <h3>Reputation</h3>
        ${repFactions.map((f) => `<div class="rep"><span style="color:${FACTIONS[f].color}">●</span> <b>${esc(FACTIONS[f].name)}</b><span class="muted">Lv ${repLevel(c.reputation[f])} · ${gold(c.reputation[f])}</span></div>`).join('')}
        <h3>Cosmetics</h3>
        ${Object.entries(shipsData.cosmetics).map(([k, list]) => `<label class="field"><span>${k.replace('_', ' ')}</span><select data-cos="${k}">${opt(list, c.ship_cosmetics[k])}</select></label>`).join('')}
        <label class="field"><span>Lantern flame</span><select data-field="lantern_flame">${opt(shipsData.lantern_flames, c.lantern_flame)}</select></label>
        <label class="field"><span>Emissary flag</span><select data-field="emissary_flag"><option value="">None</option>${repFactions.map((f) => `<option value="${f}" ${c.emissary_flag === f ? 'selected' : ''}>${esc(FACTIONS[f].name)}</option>`).join('')}</select></label>
        <p class="muted small">Flying an emissary flag earns +25% gold on that faction's loot.</p>
        <label class="field"><span>Pet</span><select data-field="pet">${opt(pets, c.pet)}</select></label>
        <label class="field"><span>Provisions</span><select data-field="food_buff">${Object.entries(shipsData.food_buffs).map(([k, f]) => `<option value="${k}" ${c.food_buff === k ? 'selected' : ''}>${esc(f.label)}${f.hull_regen ? ` (+${f.hull_regen} hull/leg)` : ''}</option>`).join('')}</select></label>
        <h3>Weapons</h3>
        <div class="chips">${shipsData.weapons.map((w) => `<button class="chip ${c.weapons.includes(w) ? 'on' : ''}" data-weapon="${esc(w)}">${esc(w)}</button>`).join('')}</div>
        <p class="muted small">Pick two loadout weapons.</p>
        <h3>Danger zone</h3>
        <button class="btn btn-danger" data-act="reset">Reset save</button>
        <p class="muted small">Grace window when foundering: ${Math.round(graceWindowMs(s) / 60000)} min (hideout Beacon Lv ${s.guild.hideout_upgrades.beacon}).</p>
      </div>`;
  }

  function renderDeckView() {
    const s = getState();
    $('#view-deck').innerHTML = `
      <div class="page deck-placeholder">
        <div class="deck-art">⛵</div>
        <h2>3D Deck</h2>
        <p class="desc">Low-poly deck view arrives in Phase 2. It will build island terrain from the same coastline and peak blueprints the Sea Chart draws.</p>
        <p class="muted">${esc(s.captain.ship_name)} · ${SHIPS[s.captain.active_ship_type].name} · ${esc(s.captain.ship_cosmetics.sails)} sails · ${esc(s.captain.lantern_flame)} lantern</p>
      </div>`;
  }

  function renderViews() {
    if (document.activeElement?.matches?.('#view-ship input')) return; // don't clobber typing
    if (ui.view === 'port') renderPortView();
    if (ui.view === 'ship') renderShipView();
    if (ui.view === 'deck') renderDeckView();
  }

  $('#view-port').addEventListener('click', (e) => {
    const el = e.target.closest('[data-open]');
    if (el) { haptic(); openPort(el.dataset.open, locationsById[el.dataset.open].type === 'guild_hideout' ? 'hideout' : 'contracts'); }
  });
  const shipView = $('#view-ship');
  shipView.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.field) update((s) => { s.captain[t.dataset.field] = t.value.trim() || (t.dataset.field === 'emissary_flag' ? null : s.captain[t.dataset.field]); });
    if (t.dataset.cos) update((s) => { s.captain.ship_cosmetics[t.dataset.cos] = t.value; });
  });
  shipView.addEventListener('click', (e) => {
    const w = e.target.closest('[data-weapon]');
    if (w) {
      update((s) => {
        const list = s.captain.weapons;
        const name = w.dataset.weapon;
        if (list.includes(name)) s.captain.weapons = list.filter((x) => x !== name);
        else s.captain.weapons = [...list, name].slice(-2);
      });
    }
    if (e.target.closest('[data-act="reset"]') && confirm('Erase this captain, guild and voyage? This cannot be undone.')) {
      resetState();
      location.reload();
    }
  });

  // ---------------- public ----------------
  function onStateChange() {
    renderTopbar();
    renderViews();
    renderDrawer();
    renderSheet();
    if (ui.portModal) renderPortModal();
    chart.redraw();
  }

  /** Called every second by main.js. */
  function tick() {
    const s = getState();
    const before = s.active_voyage.status;
    const events = advanceVoyage(s, Date.now());
    if (events.length || before !== s.active_voyage.status) {
      update(() => {});
      for (const ev of events) {
        const kind = ['lightning', 'aground', 'eruption', 'fire', 'distress', 'sunk'].includes(ev.kind) ? 'bad' : ['loot', 'complete', 'patched'].includes(ev.kind) ? 'good' : 'info';
        toast(ev.text, kind);
      }
    } else {
      renderDrawer();
      if (ui.inspected && ui.view === 'chart' && !chart.isPlotMode()) renderSheet();
    }
  }

  return {
    toast,
    tick,
    onStateChange,
    onInspect(loc) { ui.inspected = loc; renderSheet(); },
    onWaypointsChange() { refreshPreview(); },
    start() { renderTopbar(); setView('chart'); },
  };
}
