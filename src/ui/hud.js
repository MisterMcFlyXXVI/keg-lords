// Mobile-first HUD: bottom tab bar, floating chart controls, plotting toolbar, live voyage
// telemetry drawer, island inspection card, and the port modal (selling, contracts, hideout).
//
// All location, company and item display names come from the JSON data files.

import cosmeticsData from '../data/shipCosmetics.json';
import worldMap from '../data/worldMap.json';
import contractsData from '../data/contracts.json';
import encounters from '../data/encounters.json';
import { createSeaChart } from './chartCanvas.js';
import { mountBattleBar } from './battleBar.js';
import { openLandfall } from './shoreRaidView.js';
import * as combat from '../engine/combatEngine.js';
import { SHANTIES, TAVERN_NAME, playShanty, stopShanty, nowPlaying, onShanty } from '../engine/shanty.js';
import * as sfx from '../engine/sfx.js';
import { icon, LOG_ICON, CATEGORY_ICON, PET_ICON } from './icons.js';
import {
  getGuild, getCaptain, getActiveVoyage, subscribe, resetState,
} from '../core/state.js';
import {
  SHIPS, SAIL_PACES, PACE_ORDER, previewRoute, getLocation, dockPoint, formatDuration, headingToCompass,
} from '../core/navigation.js';
import {
  tick, startVoyage, setPace, dropAnchor, patchHull, getVoyageStatus, voyagePosition,
  quoteSale, sellCargo, getContractOffers, acceptContract, contractsHere, collectContractLoot, abandonContract,
  getBilgeRatOffers, acceptBilgeRat, upgradeHideout, upgradeCost, HIDEOUT_UPGRADES, COMPANIES,
  cargoSlotsUsed, cargoCapacity, cargoModifiers, currentHull, maxHull, jettison, changeShip, setCaptainField,
  grantTestCargo, portRules, reputationLevel, boardCrewmate, returnToMyShip, flushPendingSales,
  completeContract, contractTemplate, eventBattlesAt, markEventCleared,
} from '../core/voyageEngine.js';
import * as crewSync from '../core/crewSync.js';
import { getWeatherSnapshot, getVolcanoState } from '../core/weather.js';
import { worldToGrid, CELL, dist } from '../core/mathUtil.js';
import {
  SETS, FLAMES, COSMETIC_SLOTS, isSetOwned, buyCosmeticSet, equipCosmetic, equipFullSet, buyFlame, equipFlame,
  allPetVariants, buyPet, equipPet, raiseEmissary, legendProgress, meetsRequirement,
} from '../core/shipyard.js';
import { npcListHtml, hydratePortraits, openDialogue, wingVisual } from './npcPanel.js';

// ───────────────────────────── tiny DOM helpers ─────────────────────────────

const $ = (sel, root = document) => root.querySelector(sel);
// Sailors name a wind by where it blows FROM; weather.js stores the direction it blows toward.
const windFrom = (h) => headingToCompass(h + Math.PI);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const gold = (n) => `${Math.round(n).toLocaleString()}<span class="coin" aria-hidden="true"></span>`;
const TYPE_LABEL = {
  guild_hideout: 'Guild Hideout', outpost: 'Outpost', seapost: 'Seapost', fort: 'Skeleton Fort', sea_fort: 'Phantom Sea Fort',
  sunken_shrine: 'Sunken Shrine', sunken_treasury: 'Sunken Treasury', large_island: 'Large Island', small_island: 'Small Island',
  landmark: 'Landmark', uncharted: 'Uncharted',
};

// ───────────────────────────── SVG icons ─────────────────────────────

const ICONS = {
  chart: `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M4 7l7-3 10 3 7-3v21l-7 3-10-3-7 3z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M11 4v21M21 7v21" stroke="currentColor" stroke-width="1.2" stroke-dasharray="2 2"/><path d="M14 13l2.5 2.5L14 18M18.5 13L16 15.5 18.5 18" stroke="currentColor" stroke-width="1.6" fill="none"/></svg>`,
  deck: `<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="7.5" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="16" cy="16" r="2.4" fill="currentColor"/>${[0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<path transform="rotate(${a} 16 16)" d="M16 8.5V3" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>`).join('')}</svg>`,
  port: `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M5 28h22M8 28V15l8-7 8 7v13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M13 28v-6h6v6" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M16 8V3l4 1.5-4 1.5" fill="currentColor" stroke="currentColor" stroke-width="1"/><circle cx="16" cy="16" r="1.8" fill="currentColor"/></svg>`,
  crew: `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M5 19h22l-3 6H8z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M16 19V4" stroke="currentColor" stroke-width="1.6"/><path d="M16 5c5 2 7 6 7 11h-7zM16 7c-4 2-6 5-6 9h6z" fill="currentColor" opacity=".85"/><path d="M3 27c3 1.5 5 1.5 8 0s5-1.5 8 0 5 1.5 8 0" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>`,
  plus: `<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>`,
  minus: `<svg viewBox="0 0 24 24"><path d="M5 12h14" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>`,
  plot: `<svg viewBox="0 0 24 24"><path d="M4 18c3-6 6 2 9-4s4-4 6-8" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="3 3" stroke-linecap="round"/><path d="M15 3l5 5M20 3l-5 5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>`,
  ship: `<svg viewBox="0 0 24 24"><path d="M12 3c3 3 4 8 3.5 15h-7C8 11 9 6 12 3z" fill="currentColor"/><circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>`,
};

// ───────────────────────────── App shell ─────────────────────────────

const TABS = [
  { id: 'chart', label: 'Sea Chart', icon: icon('chart') },
  { id: 'deck', label: '3D Deck', icon: icon('helm') },
  { id: 'port', label: 'Port & Hideout', icon: icon('anchor') },
  { id: 'crew', label: 'Ship & Crew', icon: icon('crew') },
];

export function mountHud(root) {
  root.innerHTML = `
    <header class="topbar oak">
      <div class="topbar__purse"><span class="label">Purse</span><strong id="hud-gold"></strong></div>
      <div class="topbar__title">Keg Lords</div>
      <div class="topbar__purse topbar__purse--right"><span class="label">Treasury</span><strong id="hud-treasury"></strong></div>
    </header>
    <main class="views">
      <section class="view view--chart is-active" data-view="chart">
        <canvas id="sea-chart" aria-label="Sea Chart"></canvas>
        <div class="wind-plaque oak" id="wind-plaque"></div>
        <div class="chart-controls">
          <button class="btn-oak btn-round" id="btn-zoom-in" aria-label="Zoom in">${ICONS.plus}</button>
          <button class="btn-oak btn-round" id="btn-zoom-out" aria-label="Zoom out">${ICONS.minus}</button>
          <button class="btn-oak btn-round" id="btn-center" aria-label="Centre on ship">${ICONS.ship}</button>
          <button class="btn-oak btn-plot" id="btn-plot" aria-pressed="false">${ICONS.plot}<span>Plot</span></button>
        </div>
        <div class="plot-bar parchment-card" id="plot-bar" hidden></div>
        <div class="inspect-card parchment-card" id="inspect-card" hidden></div>
        <button class="dock-banner oak" id="dock-banner"></button>
      </section>
      <section class="view view--deck" data-view="deck">
        <div class="deck3d" id="deck3d"><div class="deck3d__loading parchment-card">Hoisting the sails…</div></div>
      </section>
      <section class="view view--port" data-view="port"><div class="scroll" id="port-view"></div></section>
      <section class="view view--crew" data-view="crew"><div class="scroll" id="crew-view"></div></section>
    </main>
    <aside class="drawer oak" id="drawer" aria-hidden="true">
      <button class="drawer__grip" id="drawer-grip" aria-label="Toggle voyage telemetry"><span></span></button>
      <div class="drawer__body" id="drawer-body"></div>
    </aside>
    <nav class="tabbar oak" role="tablist">
      ${TABS.map((t, i) => `<button role="tab" class="tab${i === 0 ? ' is-active' : ''}" data-tab="${t.id}" aria-selected="${i === 0}">${t.icon}<span>${t.label}</span></button>`).join('')}
    </nav>
    <div class="modal" id="modal" hidden>
      <div class="modal__scrim" data-close></div>
      <div class="modal__sheet oak">
        <button class="modal__close btn-oak btn-round" data-close aria-label="Close">×</button>
        <div class="modal__content parchment-card" id="modal-content"></div>
      </div>
    </div>
    <div class="toast" id="toast" role="status" aria-live="polite"></div>
  `;

  const ui = {
    tab: 'chart',
    plotting: false,
    plotPoints: [], // [{x,z,location_id?}]
    plotPace: 'half_sail',
    drawerOpen: false,
    modalPortId: null,
    modalTab: 'sell',
    inspected: null,
  };

  // ── chart
  const chart = createSeaChart($('#sea-chart'), {
    onTap(world, loc, extra) {
      if (ui.plotting) {
        const at = extra?.crew || extra?.wreck;
        const pt = loc ? { ...dockPoint(loc), location_id: loc.id } : at ? { x: Math.round(at.x), z: Math.round(at.z) } : { x: Math.round(world.x), z: Math.round(world.z) };
        ui.plotPoints.push(pt);
        renderPlotBar();
        syncOverlay();
        return;
      }
      if (extra?.crew) inspectCrew(extra.crew.id);
      else if (extra?.wreck) inspectWreck(extra.wreck.id);
      else if (loc) inspect(loc); else closeInspect();
    },
  });
  $('#btn-zoom-in').onclick = () => chart.zoomIn();
  $('#btn-zoom-out').onclick = () => chart.zoomOut();
  $('#btn-center').onclick = () => { const p = shipPosition(); chart.centerOn(p.x, p.z, Math.max(chart.getCamera().scale, 0.09)); };
  $('#btn-plot').onclick = () => togglePlot();

  // ── tabs
  for (const btn of root.querySelectorAll('.tab')) {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  }
  function switchTab(id) {
    ui.tab = id;
    for (const b of root.querySelectorAll('.tab')) { const on = b.dataset.tab === id; b.classList.toggle('is-active', on); b.setAttribute('aria-selected', on); }
    for (const v of root.querySelectorAll('.view')) v.classList.toggle('is-active', v.dataset.view === id);
    if (id === 'port') renderPortView();
    if (id === 'crew') renderCrewView();
    if (id === 'chart') chart.invalidate();
    if (id === 'deck') openDeck(); else deck3d?.hide();
    if (ui.drawerOpen) setDrawer(false);
    haptic();
  }

  // ── drawer
  $('#drawer-grip').onclick = () => setDrawer(!ui.drawerOpen);
  function setDrawer(open) {
    ui.drawerOpen = open;
    $('#drawer').classList.toggle('is-open', open);
    $('#drawer').setAttribute('aria-hidden', String(!open));
    renderDrawer();
  }

  // ── modal
  root.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', closeModal));
  function openPortModal(portId, tab) {
    ui.modalPortId = portId;
    ui.modalTab = tab || (portRules(getLocation(portId)) ? 'sell' : 'search');
    $('#modal').hidden = false;
    renderModal();
  }
  function closeModal() { $('#modal').hidden = true; ui.modalPortId = null; }

  // ── helpers
  function shipPosition() {
    const v = getActiveVoyage();
    if (v) return voyagePosition(v);
    return getCaptain().position;
  }

  let toastTimer = 0;
  function toast(msg, kind = '') {
    const el = $('#toast');
    el.textContent = msg; el.className = `toast is-shown ${kind}`;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.className = 'toast'; }, 2600);
  }
  function haptic() { navigator.vibrate?.(8); }
  function result(r, okMsg) { if (r?.ok === false) toast(r.reason, 'is-bad'); else if (okMsg) toast(okMsg); refreshAll(); }

  // ───────────────────────────── Plotting ─────────────────────────────

  function togglePlot(force) {
    if (getActiveVoyage() && !ui.plotting) { toast('Already under way. Drop anchor to plot a new course.', 'is-bad'); return; }
    ui.plotting = force ?? !ui.plotting;
    ui.plotPoints = [];
    $('#btn-plot').setAttribute('aria-pressed', String(ui.plotting));
    $('#btn-plot').classList.toggle('is-active', ui.plotting);
    closeInspect();
    renderPlotBar();
    syncOverlay();
    haptic();
  }

  function renderPlotBar() {
    const bar = $('#plot-bar');
    bar.hidden = !ui.plotting;
    if (!ui.plotting) return;
    const c = getCaptain();
    const n = ui.plotPoints.length;
    let eta = '';
    if (n) {
      const pv = previewRoute({ start: c.position, waypoints: ui.plotPoints, shipType: c.active_ship_type, pace: ui.plotPace, modifiers: cargoModifiers(c.deck_cargo) });
      const last = ui.plotPoints[n - 1];
      const dest = last.location_id ? getLocation(last.location_id) : null;
      eta = `<div class="plot-bar__eta"><strong>${esc(dest ? dest.name : `Open sea ${worldToGrid(last.x, last.z)}`)}</strong>
        <span>${pv.squares.toFixed(1)} sq · ETA ${formatDuration(pv.duration_ms)}</span></div>`;
    }
    bar.innerHTML = `
      <div class="plot-bar__hint">${n ? `${n} waypoint${n > 1 ? 's' : ''}` : 'Tap the chart to drop waypoints. Tap an island to make it your destination.'}</div>
      ${eta}
      <div class="pace-picker" role="radiogroup" aria-label="Sail pace">
        ${PACE_ORDER.map((p) => `<button role="radio" aria-checked="${p === ui.plotPace}" class="pace${p === ui.plotPace ? ' is-active' : ''}" data-pace="${p}">${esc(SAIL_PACES[p].label)}<small>${SAIL_PACES[p].minutes_per_square} min/sq</small></button>`).join('')}
      </div>
      <div class="plot-bar__actions">
        <button class="btn-brass" data-act="undo" ${n ? '' : 'disabled'}>Undo</button>
        <button class="btn-brass" data-act="cancel">Cancel</button>
        <button class="btn-brass btn-brass--go" data-act="sail" ${n ? '' : 'disabled'}>Set Sail</button>
      </div>`;
    bar.querySelectorAll('[data-pace]').forEach((b) => (b.onclick = () => { ui.plotPace = b.dataset.pace; renderPlotBar(); }));
    bar.querySelector('[data-act="undo"]').onclick = () => { ui.plotPoints.pop(); renderPlotBar(); syncOverlay(); };
    bar.querySelector('[data-act="cancel"]').onclick = () => togglePlot(false);
    bar.querySelector('[data-act="sail"]').onclick = () => {
      try {
        startVoyage({ waypoints: ui.plotPoints, pace: ui.plotPace });
        togglePlot(false);
        toast('Anchors aweigh!');
        setDrawer(true);
      } catch (e) { toast(e.message, 'is-bad'); }
      refreshAll();
    };
  }

  // ───────────────────────────── Inspect card ─────────────────────────────

  function inspect(loc) {
    ui.inspected = loc.id;
    const card = $('#inspect-card');
    const c = getCaptain();
    const here = c.docked_at === loc.id;
    const vol = loc.volcanic ? getVolcanoState(loc) : null;
    const leads = c.active_contracts.filter((k) => k.target_location_id === loc.id).length;
    const feats = [...new Set(loc.blueprint.features.map((f) => f.type).filter((t) => t !== 'dock'))].map((t) => t.replace(/_/g, ' '));
    card.hidden = false;
    card.innerHTML = `
      <div class="inspect-card__head">
        <div><h3>${esc(loc.name)}</h3><div class="muted">${esc(TYPE_LABEL[loc.type] || loc.type)} · ${esc(loc.grid)} · ${esc(contractsRegionName(loc.region))}</div></div>
        <button class="btn-oak btn-round btn-small" data-x aria-label="Close">×</button>
      </div>
      ${feats.length ? `<p class="feat">${esc(feats.join(' · '))}</p>` : ''}
      ${vol ? `<p class="volcano volcano--${vol.state}">Volcano: <strong>${vol.state}</strong>${vol.next_eruption_at ? ` · erupts in ${formatDuration(vol.next_eruption_at - Date.now())}` : ''}</p>` : ''}
      ${leads ? `<p class="lead">${icon('scroll')} ${leads} contract lead${leads > 1 ? 's' : ''} point here.</p>` : ''}
      <div class="inspect-card__actions">
        ${here ? `<button class="btn-brass" data-act="port">${portRules(loc) ? 'Open Port' : 'Go Ashore'}</button>` : ''}
        ${!here && !getActiveVoyage() ? `<button class="btn-brass btn-brass--go" data-act="course">Plot Course Here</button>` : ''}
      </div>`;
    card.querySelector('[data-x]').onclick = closeInspect;
    card.querySelector('[data-act="port"]')?.addEventListener('click', () => openPortModal(loc.id));
    card.querySelector('[data-act="course"]')?.addEventListener('click', () => {
      togglePlot(true);
      ui.plotPoints = [{ ...dockPoint(loc), location_id: loc.id }];
      renderPlotBar(); syncOverlay();
    });
    chart.setOverlay({ highlight: loc.id });
  }
  function closeInspect() { ui.inspected = null; ui.inspectedCrew = null; ui.inspectedWreck = null; $('#inspect-card').hidden = true; chart.setOverlay({ highlight: null }); }

  // Tapping a guildmate's ship: who they are, where they are, and a Board button (no time limit).
  function inspectCrew(id) {
    const m = crewSync.getCrewmate(id);
    if (!m) { closeInspect(); return; }
    ui.inspected = null; ui.inspectedWreck = null; ui.inspectedCrew = id;
    const card = $('#inspect-card');
    const aboard = crewSync.getBoarding() === id;
    const where = m.distress ? 'Taking on water!' : m.docked_at && !m.sailing ? `Docked at ${getLocation(m.docked_at)?.name || 'port'}` : m.sailing ? `Sailing ${headingToCompass(m.heading || 0)}` : 'Anchored';
    const sos = m.distress ? `<p class="sos-line">${icon('distress')} Distress! Sinks in <strong>${formatDuration(m.distress.grace_until - Date.now())}</strong>. Board and patch her hull!</p>` : '';
    const helpers = m.assisted_by.length ? `<p class="muted">Savior's Multiplier: ${m.assisted_by.length} helper${m.assisted_by.length > 1 ? 's' : ''} (+${[0, 25, 35, 50][Math.min(3, m.assisted_by.length)]}% on her next sale)</p>` : '';
    card.hidden = false;
    card.innerHTML = `
      <div class="inspect-card__head">
        <div><h3>${esc(m.ship_name || 'Unnamed ship')}</h3><div class="muted"><span class="dot${m.online ? ' dot--on' : ''}"></span>Captain ${esc(m.name)} · ${esc(SHIPS[m.active_ship_type]?.name || '')} · ${esc(worldToGrid(m.x, m.z))}</div></div>
        <button class="btn-oak btn-round btn-small" data-x aria-label="Close">×</button>
      </div>
      <p class="feat">${esc(where)}${m.cargo.length ? ` · ${m.cargo.length} item${m.cargo.length > 1 ? 's' : ''} aboard` : ''}</p>
      ${sos}${helpers}
      <div class="inspect-card__actions">
        ${aboard ? `<button class="btn-brass" data-act="deck">Go to their deck</button><button class="btn-brass" data-act="home">Return to my ship</button>`
          : `<button class="btn-brass btn-brass--go" data-act="board">Board Crewmate's Ship</button>`}
      </div>`;
    card.querySelector('[data-x]').onclick = closeInspect;
    card.querySelector('[data-act="board"]')?.addEventListener('click', () => {
      const r = boardCrewmate(id, m.name);
      if (r.ok === false) { toast(r.reason, 'is-bad'); return; }
      toast(`Boarding ${m.ship_name || m.name}! Your ship holds at anchor.`);
      closeInspect(); switchTab('deck');
    });
    card.querySelector('[data-act="deck"]')?.addEventListener('click', () => { closeInspect(); switchTab('deck'); });
    card.querySelector('[data-act="home"]')?.addEventListener('click', () => { returnToMyShip(); toast('Back aboard your own ship.'); inspectCrew(id); });
  }

  function inspectWreck(id) {
    const w = crewSync.getWrecks().find((x) => x.id === id);
    if (!w) { closeInspect(); return; }
    ui.inspected = null; ui.inspectedCrew = null; ui.inspectedWreck = id;
    const card = $('#inspect-card');
    const n = (w.loot || []).length;
    card.hidden = false;
    card.innerHTML = `
      <div class="inspect-card__head">
        <div><h3>Floating Wreck</h3><div class="muted">${esc(w.dropped_by_name || 'A sunken ship')} · ${esc(worldToGrid(w.x, w.z))}</div></div>
        <button class="btn-oak btn-round btn-small" data-x aria-label="Close">×</button>
      </div>
      <p class="feat">${n} item${n === 1 ? '' : 's'} bobbing in the flotsam · sinks in ${formatDuration(new Date(w.expires_at).getTime() - Date.now())}</p>
      <p class="muted">Sail alongside and fire the harpoon from the 3D Deck to salvage it. First crew to harpoon it keeps it.</p>
      <div class="inspect-card__actions">
        ${!getActiveVoyage() ? `<button class="btn-brass btn-brass--go" data-act="course">Plot Course Here</button>` : ''}
      </div>`;
    card.querySelector('[data-x]').onclick = closeInspect;
    card.querySelector('[data-act="course"]')?.addEventListener('click', () => {
      togglePlot(true);
      ui.plotPoints = [{ x: Math.round(w.x), z: Math.round(w.z) }];
      renderPlotBar(); syncOverlay();
    });
  }
  const contractsRegionName = (id) => worldMap.regions[id]?.name || id;

  // ───────────────────────────── Overlay sync ─────────────────────────────

  // Evaluated on every chart frame, so crewmates glide along their plans between heartbeats.
  const chartCrew = () => crewSync.getCrewmates();
  const chartWrecks = () => crewSync.getWrecks();

  function syncOverlay() {
    const c = getCaptain();
    const v = getActiveVoyage();
    const status = v ? getVoyageStatus() : null;
    const pos = status ? status.position : c.position;
    const ship = {
      x: pos.x, z: pos.z, heading: pos.heading ?? 0, docked_at: v ? null : c.docked_at,
      sailing: v?.status === 'sailing', distressed: v?.status === 'distressed', wobbleDeg: status?.wobble_deg || 0,
    };
    let route = null;
    if (v) {
      const ahead = [{ x: pos.x, z: pos.z }, ...v.waypoints.slice(Math.max(0, (pos.leg || 1) - 1))];
      const now = Date.now();
      const sailed = v.plan.checkpoints.filter((cp) => cp.t <= now).map((cp) => ({ x: cp.x, z: cp.z }));
      route = { points: ahead, travelled: [...sailed, { x: pos.x, z: pos.z }] };
    }
    const plot = ui.plotting ? { points: [{ x: c.position.x, z: c.position.z }, ...ui.plotPoints] } : null;
    chart.setOverlay({ ship, route, plot, crew: chartCrew, wrecks: chartWrecks });
  }

  // ───────────────────────────── Top bar, wind plaque & dock banner ─────────────────────────────

  function renderTopbar() {
    $('#hud-gold').innerHTML = gold(getCaptain().gold);
    $('#hud-treasury').innerHTML = gold(getGuild().treasury_gold);
  }

  function renderWind() {
    const p = shipPosition();
    const w = getWeatherSnapshot(p.x, p.z);
    const deg = (w.wind.heading * 180) / Math.PI;
    $('#wind-plaque').innerHTML = `
      <svg viewBox="0 0 40 40" class="wind-plaque__arrow" style="transform:rotate(${deg}deg)"><path d="M20 4l7 14h-5v18h-4V18h-5z" fill="currentColor"/></svg>
      <div><strong>${w.wind.knots} kn</strong><span>from ${windFrom(w.wind.heading)}</span>${w.stormHere > 0.05 ? `<em>${icon('storm')} Storm</em>` : ''}</div>`;
  }

  function renderDockBanner() {
    const el = $('#dock-banner');
    const c = getCaptain();
    const status = getVoyageStatus();
    if (status) {
      const v = status.voyage;
      const dest = v.destination_id ? getLocation(v.destination_id) : null;
      const pct = Math.round(status.progress * 100);
      el.className = `dock-banner oak${v.status === 'distressed' ? ' is-alarm' : ''}`;
      el.innerHTML = v.status === 'distressed'
        ? `<span class="dock-banner__kicker">${v.distress_cause?.offline ? esc(encounters.ambush.offline_banner) : 'Taking on water!'}</span><strong>Sinks in ${formatDuration(status.grace_remaining_ms)}</strong><span class="dock-banner__cta">Patch hull ›</span>`
        : `<span class="dock-banner__kicker">${esc(SAIL_PACES[v.pace].label)} · ${pct}%</span><strong>${esc(dest ? dest.name : 'Open sea')}</strong><span class="dock-banner__cta">${formatDuration(status.remaining_ms)} ›</span>
           <i class="dock-banner__progress" style="width:${pct}%"></i>`;
      el.onclick = () => setDrawer(true);
      return;
    }
    const loc = c.docked_at ? getLocation(c.docked_at) : null;
    el.className = 'dock-banner oak';
    if (loc) {
      const fight = eventBattlesAt(loc.id).length;
      el.innerHTML = `<span class="dock-banner__kicker">${fight ? `${icon('crossed')} World event here!` : `Docked · ${esc(loc.grid)}`}</span><strong>${esc(loc.name)}</strong><span class="dock-banner__cta">${portRules(loc) ? 'Enter port' : 'Go ashore'} ›</span>`;
      el.onclick = () => openPortModal(loc.id, fight ? 'search' : undefined);
    } else {
      el.innerHTML = `<span class="dock-banner__kicker">At anchor · ${esc(worldToGrid(c.position.x, c.position.z))}</span><strong>Open sea</strong><span class="dock-banner__cta">Plot a course ›</span>`;
      el.onclick = () => togglePlot(true);
    }
  }

  // ───────────────────────────── Telemetry drawer ─────────────────────────────

  function renderDrawer() {
    const body = $('#drawer-body');
    const status = getVoyageStatus();
    const c = getCaptain();
    if (!status) {
      body.innerHTML = `<p class="drawer__empty">No voyage under way. ${c.docked_at ? `Moored at <strong>${esc(getLocation(c.docked_at).name)}</strong>.` : 'Riding at anchor.'}</p>${cargoSummary(c)}`;
      return;
    }
    if (!ui.drawerOpen) return;
    const v = status.voyage;
    const pos = status.position;
    const w = getWeatherSnapshot(pos.x, pos.z);
    const hullPct = Math.round((status.hull / status.hull_max) * 100);
    const dest = v.destination_id ? getLocation(v.destination_id) : null;
    body.innerHTML = `
      <div class="telemetry">
        <div class="gauge"><span>Position</span><strong>${worldToGrid(pos.x, pos.z)}</strong></div>
        <div class="gauge"><span>Heading</span><strong>${headingToCompass(pos.heading || 0)}</strong></div>
        <div class="gauge"><span>Wind</span><strong>${w.wind.knots} kn from ${windFrom(w.wind.heading)}</strong></div>
        <div class="gauge"><span>Covered</span><strong>${(status.distance_done / CELL).toFixed(1)} / ${(status.distance_total / CELL).toFixed(1)} sq</strong></div>
        <div class="gauge"><span>ETA</span><strong>${status.remaining_ms == null ? '—' : formatDuration(status.remaining_ms)}</strong></div>
        <div class="gauge"><span>Bound for</span><strong>${esc(dest ? dest.name : 'Open sea')}</strong></div>
      </div>
      <div class="meter"><span>Hull</span><div class="meter__bar"><i style="width:${hullPct}%" class="${hullPct < 30 ? 'is-low' : ''}"></i></div><b>${Math.round(status.hull)} / ${status.hull_max}</b></div>
      <div class="meter"><span>Voyage</span><div class="meter__bar"><i style="width:${Math.round(status.progress * 100)}%"></i></div><b>${Math.round(status.progress * 100)}%</b></div>
      ${w.stormHere > 0.05 ? `<p class="warn">${icon('storm')} Inside the storm (${Math.round(w.stormHere * 100)}%). Kegs on deck risk lightning. Reef sails to cut the risk.</p>` : ''}
      ${w.eruptionHazard > 0 ? `<p class="warn">${icon('volcano')} Volcanic bombs falling nearby!</p>` : ''}
      ${v.status === 'distressed' ? `<p class="warn warn--alarm">Hull breached! ${formatDuration(status.grace_remaining_ms)} until she sinks with all cargo.</p>
        <button class="btn-brass btn-brass--go wide" data-act="patch">Patch &amp; Bail (3 planks · ${c.supplies.planks} left)</button>` : ''}
      <div class="pace-picker" role="radiogroup" aria-label="Sail pace">
        ${PACE_ORDER.map((p) => `<button role="radio" aria-checked="${p === v.pace}" class="pace${p === v.pace ? ' is-active' : ''}" data-pace="${p}">${esc(SAIL_PACES[p].label)}<small>${SAIL_PACES[p].minutes_per_square} min/sq</small></button>`).join('')}
      </div>
      ${cargoSummary(c)}
      <div class="log">${status.events.map((e) => `<div class="log__row log__row--${e.kind}"><time>${new Date(e.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>${esc(e.message)}</div>`).join('') || '<div class="muted">Calm seas so far.</div>'}</div>
      <div class="drawer__actions">
        ${v.status === 'sailing' ? '<button class="btn-brass" data-act="anchor">Drop Anchor Here</button>' : ''}
        <button class="btn-brass" data-act="follow">Find Ship</button>
      </div>`;
    body.querySelectorAll('[data-pace]').forEach((b) => (b.onclick = () => { setPace(b.dataset.pace); haptic(); refreshAll(); }));
    body.querySelector('[data-act="patch"]')?.addEventListener('click', () => result(patchHull(), 'Hull patched!'));
    body.querySelector('[data-act="anchor"]')?.addEventListener('click', () => { dropAnchor(); refreshAll(); });
    body.querySelector('[data-act="follow"]').onclick = () => { chart.centerOn(pos.x, pos.z, 0.12); setDrawer(false); switchTab('chart'); };
  }

  function cargoSummary(c) {
    const used = cargoSlotsUsed(c.deck_cargo), cap = cargoCapacity(c);
    return `<div class="cargo-strip"><span>Deck cargo ${used}/${cap}</span>
      <div class="slots">${Array.from({ length: cap }, (_, i) => {
        const it = c.deck_cargo[i];
        return `<i class="slot${it ? ` slot--${it.category}` : ''}" title="${it ? esc(it.name) : 'empty'}">${it ? icon(CATEGORY_ICON[it.category] || 'pointer') : ''}</i>`;
      }).join('')}</div><small>Loot is worth nothing until sold at port.</small></div>`;
  }

  // ───────────────────────────── Port modal ─────────────────────────────

  function renderModal() {
    if (!ui.modalPortId) return;
    const loc = getLocation(ui.modalPortId);
    const el = $('#modal-content');
    el.innerHTML = portContent(loc, ui.modalTab, (tab) => { ui.modalTab = tab; renderModal(); });
    bindPortContent(el, loc, () => renderModal());
  }

  /** Shared between the modal and the Port & Hideout tab. */
  function portContent(loc, tab) {
    const c = getCaptain();
    const rules = portRules(loc);
    const docked = c.docked_at === loc.id;
    const tabs = [];
    if (rules) tabs.push(['sell', 'Sell Cargo'], ['contracts', 'Contracts']);
    if (docked && (contractsHere(c).length || eventBattlesAt(loc.id).length || SIEGE?.location_id === loc.id)) tabs.push(['search', 'Search Island']);
    if (loc.type === 'guild_hideout') tabs.push(['board', contractsData.meta.bilge_rat_label], ['hideout', 'Hideout'], ['tavern', 'Tavern']);
    if (!tabs.length) tabs.push(['search', 'Ashore']);
    if (!tabs.some(([id]) => id === tab)) tab = tabs[0][0];
    let body = '';
    if (tab === 'sell') body = sellBody(loc, docked);
    if (tab === 'contracts') body = contractsBody(loc);
    if (tab === 'search') body = searchBody(loc, docked);
    if (tab === 'board') body = boardBody();
    if (tab === 'hideout') body = hideoutBody();
    if (tab === 'tavern') body = tavernBody(loc);
    return `
      <header class="port-head"><div class="port-head__kicker">${esc(TYPE_LABEL[loc.type])} · ${esc(loc.grid)}</div><h2>${esc(loc.name)}</h2>
        ${rules?.label ? `<p class="muted">${esc(rules.label)}</p>` : ''}</header>
      <div class="seg" role="tablist">${tabs.map(([id, label]) => `<button role="tab" data-ptab="${id}" class="${id === tab ? 'is-active' : ''}">${label}</button>`).join('')}</div>
      <div class="port-body">${body}</div>`;
  }

  function sellBody(loc, docked) {
    const q = quoteSale(loc.id);
    if (!q.length) return '<p class="muted">Your deck is bare. Take a contract and bring something back!</p>';
    const total = q.reduce((n, x) => n + x.price, 0);
    const split = contractsData.payout_split;
    return `
      <ul class="ledger">${q.map(({ item, accepted, price }) => `
        <li class="${accepted ? '' : 'is-refused'}"><span class="item-icon">${icon(CATEGORY_ICON[item.category] || 'pointer')}</span><span class="ledger__name">${esc(item.name)}<small>${esc(COMPANIES[item.company]?.name || '')}</small></span>
        <b>${accepted ? gold(price) : 'Not bought here'}</b></li>`).join('')}</ul>
      <div class="split">
        <div><span>Total</span><strong>${gold(total)}</strong></div>
        <div><span>Your ${Math.round(split.personal * 100)}%</span><strong>${gold(Math.floor(total * split.personal))}</strong></div>
        <div><span>Guild ${Math.round(split.guild * 100)}%</span><strong>${gold(total - Math.floor(total * split.personal))}</strong></div>
      </div>
      <button class="btn-brass btn-brass--go wide" data-act="sell" ${docked && total ? '' : 'disabled'}>${docked ? 'Sell Everything Accepted' : 'Dock here to sell'}</button>`;
  }

  function contractsBody(loc) {
    const c = getCaptain();
    const offers = getContractOffers(loc.id);
    const mine = c.active_contracts.filter((k) => k.kind === 'company');
    return `
      <p class="muted">New postings every hour. Hold up to 3 at once.</p>
      ${offers.map((o) => {
        const taken = c.active_contracts.some((k) => k.offer_id === o.offer_id);
        return `<article class="contract" style="--company:${o.company.color}">
          <div class="contract__company">${esc(o.company.name)}</div>
          <h4>${esc(o.template.title)}</h4><p>${esc(o.template.description)}</p>
          <p class="contract__target">${icon('pointer')} ${esc(o.target.name)} <span>${esc(o.target.grid)}</span></p>
          <p class="contract__reward">${Object.entries(o.template.rewards).map(([id, n]) => `${n}× ${esc(itemName(id))}`).join(', ')}</p>
          <button class="btn-brass" data-accept="${esc(o.offer_id)}" ${taken ? 'disabled' : ''}>${taken ? 'Accepted' : 'Accept'}</button>
        </article>`;
      }).join('')}
      ${mine.length ? `<h4 class="subhead">Your contracts</h4>${mine.map((k) => {
        const t = getLocation(k.target_location_id);
        const tpl = contractsData.contracts.find((x) => x.id === k.contract_id);
        return `<div class="mini-contract"><span>${esc(tpl?.title)} ${icon('pointer')} ${esc(t.name)} (${esc(t.grid)})</span><button class="btn-link" data-abandon="${esc(k.id)}">Abandon</button></div>`;
      }).join('')}` : ''}`;
  }

  const SIEGE = encounters.bosses.broken_crown_siege;
  const LANDFALL = encounters.shore.kinds;
  const siegeKey = () => `siege:${Math.floor(Date.now() / 3_600_000)}`;
  /** Which of the six Lantern Circle braziers burn: your own flames, or a guildmate's equipped flame. */
  function circleFlames() {
    const c = getCaptain();
    const mates = crewSync.getCrewmates();
    return SIEGE.summon.flames.map((id) => {
      const mine = c.unlocked_flames.includes(id);
      const mate = mates.find((m) => m.lantern_flame === id);
      return { id, flame: FLAMES[id], lit: mine || !!mate, by: mine ? 'you' : mate?.name || null };
    });
  }

  function searchBody(loc, docked) {
    const here = contractsHere();
    if (!docked) return '<p class="muted">Sail here to go ashore.</p>';
    const c = getCaptain();
    const parts = [];
    // World-event bosses: fight them for the spoils.
    for (const { event, boss } of eventBattlesAt(loc.id)) {
      parts.push(`<article class="contract contract--event"><div class="contract__company">World event · ends in ${formatDuration(event.ends_at - Date.now())}</div>
        <h4>${esc(event.name)}</h4><p>${esc(boss.intro || '')}</p>
        <button class="btn-brass btn-brass--danger wide" data-engage="${esc(event.key)}">Engage: ${esc(boss.name)}</button></article>`);
    }
    // L-14: the crew-summoned siege.
    if (SIEGE && SIEGE.location_id === loc.id) {
      const fl = circleFlames();
      const ready = fl.every((f) => f.lit);
      const done = (c.cleared_events || []).includes(siegeKey());
      parts.push(`<article class="contract contract--event lantern-circle"><div class="contract__company">${esc(SIEGE.summon.title)}</div>
        <p>${esc(SIEGE.summon.blurb)}</p>
        <div class="braziers">${fl.map((f) => `<span class="brazier${f.lit ? ' is-lit' : ''}" style="--flame:${f.flame?.color || '#555'}" title="${esc(f.flame?.name || f.id)}"><i></i><small>${esc(f.flame?.name || f.id)}${f.by && f.by !== 'you' ? ` · ${esc(f.by)}` : ''}</small></span>`).join('')}</div>
        <button class="btn-brass btn-brass--danger wide" data-siege ${ready && !done ? '' : 'disabled'}>${done ? 'The garrison sleeps until next hour' : ready ? esc(SIEGE.summon.button) : `${fl.filter((f) => f.lit).length}/6 braziers lit`}</button></article>`);
    }
    if (here.length) {
      parts.push(`<p>Your contract leads point to this island. Remember, loot is worth nothing until it's sold at port.</p>`);
      for (const k of here) {
        const tpl = contractTemplate(k);
        const lf = tpl?.landfall;
        const list = `<ul class="ledger">${k.remaining_rewards.map((id) => `<li><span class="item-icon">${icon(CATEGORY_ICON[ITEM(id).category] || 'pointer')}</span><span class="ledger__name">${esc(itemName(id))}</span></li>`).join('')}</ul>`;
        let btn;
        if (lf === 'megalodon_hunt') btn = `<button class="btn-brass btn-brass--danger wide" data-hunt="${esc(k.id)}">Hunt the ${esc(encounters.megalodon.name)}</button>`;
        else if (lf && LANDFALL[lf]) btn = `<button class="btn-brass btn-brass--go wide" data-landfall="${esc(k.id)}">Make Landfall · ${esc(LANDFALL[lf].name)}</button>`;
        else btn = `<button class="btn-brass btn-brass--go wide" data-collect-one="${esc(k.id)}">Haul Loot Aboard</button>`;
        parts.push(`<div class="landfall"><h4>${esc(tpl?.title || 'Contract')}</h4>${list}${btn}</div>`);
      }
    }
    if (!parts.length) return `<p class="muted">You wander the beach of ${esc(loc.name)}. Nothing but sand crabs. Take a contract that points here to find loot.</p>`;
    return parts.join('');
  }

  function tavernBody(loc) {
    const playing = nowPlaying();
    const near = crewSync.getCrewmates().filter((m) => m.ship_cosmetics?.tavern_shanty && (m.docked_at === loc.id || dist(m.x, m.z, loc.x, loc.z) < 1500));
    return `<p class="muted">${esc(TAVERN_NAME)} plays chiptune shanties. Every phone keeps the same beat, so crewmates who pick the same tune sing in time.</p>
      ${near.length ? `<div class="crew-shanties">${near.map((m) => { const t = SHANTIES.find((x) => x.id === m.ship_cosmetics.tavern_shanty); return t ? `<button class="btn-brass" data-shanty="${t.id}">${icon('notes')} Join ${esc(m.name)}: ${esc(t.name)}</button>` : ''; }).join('')}</div>` : ''}
      <ul class="ledger shanties">${SHANTIES.map((t) => `<li><span class="ledger__name">${esc(t.name)}<small>${t.bpm} bpm</small></span>
        <button class="btn-brass" data-shanty="${playing === t.id ? '' : t.id}">${playing === t.id ? `${icon('stop')} Stop` : `${icon('play')} Play`}</button></li>`).join('')}</ul>
      ${sfx.isMuted() ? '<p class="muted">Sound is muted on the 3D Deck. Unmute to hear the band.</p>' : ''}`;
  }

  function boardBody() {
    const c = getCaptain();
    const br = contractsData.bilge_rat_contracts;
    const offers = getBilgeRatOffers();
    return `<p class="muted">${esc(br.blurb)}</p>
      ${offers.map((o) => {
        const taken = c.active_contracts.find((k) => k.offer_id === o.offer_id);
        return `<article class="contract contract--note"><h4>${esc(o.template.title)}</h4><p>${esc(o.template.description)}</p>
        <p class="contract__reward">${gold(o.template.reward_gold)}${Object.keys(o.template.reward_items).length ? ` + ${Object.entries(o.template.reward_items).map(([id, n]) => `${n}× ${esc(itemName(id))}`).join(', ')}` : ''}</p>
        <button class="btn-brass" data-br="${esc(o.offer_id)}" ${taken ? 'disabled' : ''}>${taken ? `Pinned${taken.progress ? ` (${taken.progress})` : ''}` : 'Take it'}</button></article>`;
      }).join('')}
      <p class="muted">Board refreshes in ${formatDuration(offers[0]?.expires_at - Date.now())}.</p>`;
  }

  function hideoutBody() {
    const g = getGuild();
    return `<p class="muted">Upgrades are paid from the guild treasury (${gold(g.treasury_gold)}).</p>
      ${Object.entries(HIDEOUT_UPGRADES).map(([key, def]) => {
        const lvl = g.hideout_upgrades[key] ?? 0;
        const maxed = lvl >= def.max_level;
        const cost = upgradeCost(key, lvl);
        return `<div class="upgrade"><div><strong>${esc(def.label)}</strong> <span class="pips">${Array.from({ length: def.max_level }, (_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('')}</span><p class="muted">${esc(def.blurb)}</p><p class="wing-visual">${esc(wingVisual(key, lvl))}${maxed ? '' : ` ${icon('pointer')} next: ${esc(wingVisual(key, lvl + 1))}`}</p></div>
          <button class="btn-brass" data-up="${key}" ${maxed || g.treasury_gold < cost ? 'disabled' : ''}>${maxed ? 'Max' : gold(cost)}</button></div>`;
      }).join('')}
      <h4 class="subhead">Tavern Logbook</h4>
      ${logbookHtml(15)}`;
  }

  // ───────────────────────────── Tavern Logbook & Crew card ─────────────────────────────

  function logbookHtml(limit = 25) {
    const rows = crewSync.getLogbook(limit);
    const time = (d) => new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return `<div class="log logbook">${rows.map((l) => `<div class="log__row log__row--${esc(l.kind)}"><time>${time(l.created_at)}</time><span class="log__icon" aria-hidden="true">${icon(LOG_ICON[l.kind] || 'pointer')}</span><span>${esc(l.message)}</span></div>`).join('') || '<div class="muted">Nothing yet. Sell some loot!</div>'}</div>`;
  }

  function crewCardHtml() {
    const st = crewSync.getStatus();
    const head = '<div class="port-head__kicker">Crew · up to 4 captains</div>';
    if (!crewSync.ONLINE) {
      return `<section class="parchment-card crew-card">${head}<h3>Sailing solo</h3>
        <p class="muted">Crew play needs a free Supabase project. Follow <strong>“Crew play setup”</strong> in the README, then redeploy. Until then everything saves on this device.</p></section>`;
    }
    if (st.mode === 'connecting') return `<section class="parchment-card crew-card">${head}<p class="muted">Hailing the crew…</p></section>`;
    if (st.mode === 'error') {
      return `<section class="parchment-card crew-card">${head}<h3>Can't reach the crew</h3><p class="muted">${esc(st.error)}</p>
        <button class="btn-brass" data-crew="retry">Try again</button></section>`;
    }
    const r = crewSync.remote();
    if (!r?.guild_id) {
      return `<section class="parchment-card crew-card">${head}<h3>Find a crew</h3>
        <p class="muted">Start a guild and share its 6-letter code, or join a friend's. Your purse, ships and cosmetics stay yours; the treasury and hideout become shared.</p>
        <label class="field"><span>New guild name</span><input data-crew-input="name" maxlength="32" placeholder="The Salt-Stained Kegs" autocomplete="off"/></label>
        <button class="btn-brass btn-brass--go" data-crew="create">Create guild</button>
        <label class="field"><span>Invite code</span><input data-crew-input="code" class="code-input" maxlength="6" placeholder="ABC234" autocapitalize="characters" autocomplete="off" spellcheck="false"/></label>
        <button class="btn-brass" data-crew="join">Join crew</button></section>`;
    }
    const g = getGuild();
    const mates = crewSync.getCrewmates();
    const me = getCaptain();
    const mv = getActiveVoyage();
    const row = (name, ship, online, extra) => `<li><span class="dot${online ? ' dot--on' : ''}"></span><strong>${esc(name)}</strong><small>${esc(ship || '')}</small>${extra}</li>`;
    return `<section class="parchment-card crew-card">${head}<h3>${esc(g.name)}</h3>
      <div class="invite"><span>Invite code</span><code>${esc(r.invite_code)}</code><button class="btn-brass" data-crew="share">Share</button></div>
      <ul class="crew-list">
        ${row(`${me.name} (you)`, me.ship_name, true, mv?.status === 'distressed' ? '<em class="sos">SOS</em>' : '')}
        ${mates.map((m) => row(m.name, m.ship_name, m.online, `${m.distress ? '<em class="sos">SOS</em>' : ''}<button class="btn-brass btn-tiny" data-crew-board="${esc(m.id)}">${crewSync.getBoarding() === m.id ? 'Aboard' : 'Board'}</button>`)).join('')}
      </ul>
      ${mates.length < 3 ? `<p class="muted">${3 - mates.length} berth${mates.length === 2 ? '' : 's'} open. Share the code!</p>` : ''}
      ${st.realtime && st.realtime !== 'SUBSCRIBED' ? `<p class="muted">Live link: ${esc(st.realtime.toLowerCase())}. Refreshing every 30 s.</p>` : ''}
      <button class="btn-brass btn-quiet" data-crew="leave">Leave guild</button></section>`;
  }

  function bindCrewCard(el, rerender) {
    const val = (k) => el.querySelector(`[data-crew-input="${k}"]`)?.value.trim();
    const busy = (b, fn) => async () => {
      b.disabled = true;
      try { await fn(); } catch (e) { toast(e.message || String(e), 'is-bad'); }
      b.disabled = false; refreshAll(); rerender();
    };
    el.querySelectorAll('[data-crew]').forEach((b) => {
      const act = b.dataset.crew;
      if (act === 'create') b.onclick = busy(b, async () => { const g = await crewSync.createGuild(val('name') || `${getCaptain().name}'s Crew`); toast(`${g.name} founded! Code ${g.invite_code}`); });
      if (act === 'join') b.onclick = busy(b, async () => { const g = await crewSync.joinGuild(val('code')); toast(`Welcome aboard ${g.name}!`); });
      if (act === 'retry') b.onclick = busy(b, () => crewSync.initCrewSync());
      if (act === 'leave') b.onclick = busy(b, async () => { if (confirm('Leave this guild? You keep your purse; the treasury stays with the crew.')) { await crewSync.leaveGuild(); toast('You left the guild.'); } });
      if (act === 'share') b.onclick = async () => {
        const code = crewSync.remote()?.invite_code;
        const text = `Join my Keg Lords crew "${getGuild().name}" with code ${code}`;
        try {
          if (navigator.share) await navigator.share({ title: 'Keg Lords crew', text, url: location.origin });
          else { await navigator.clipboard.writeText(code); toast('Code copied!'); }
        } catch { /* share sheet dismissed */ }
      };
    });
    el.querySelectorAll('[data-crew-board]').forEach((b) => (b.onclick = () => {
      const id = b.dataset.crewBoard;
      if (crewSync.getBoarding() !== id) {
        const r = boardCrewmate(id, crewSync.crewName(id));
        if (r.ok === false) { toast(r.reason, 'is-bad'); return; }
        toast(`Boarding ${crewSync.crewName(id)}'s ship!`);
      }
      switchTab('deck');
    }));
  }

  function bindPortContent(el, loc, rerender) {
    el.querySelectorAll('[data-ptab]').forEach((b) => (b.onclick = () => {
      if (el.closest('#modal')) ui.modalTab = b.dataset.ptab; else ui.portTab = b.dataset.ptab;
      rerender();
    }));
    el.querySelector('[data-act="sell"]')?.addEventListener('click', () => {
      const r = sellCargo();
      if (r.ok) {
        const cut = r.saviors?.length ? ` Savior's Cut: ${r.saviors.map((x) => `${crewSync.crewName(x.captain_id)} +${x.amount}`).join(', ')}.` : '';
        toast(`Sold for ${r.total} gold: ${r.personal} to you, ${r.guild} to the treasury.${cut}`);
        r.synced?.then(() => refreshAll(), () => toast('Treasury sync failed. Will retry when the crew is back in reach.', 'is-bad'));
      } else toast(r.reason, 'is-bad');
      refreshAll(); rerender();
    });
    el.querySelectorAll('[data-collect-one]').forEach((b) => (b.onclick = () => {
      const r = completeContract(b.dataset.collectOne, 'search');
      result(r, r.ok ? `${r.loaded} item${r.loaded === 1 ? '' : 's'} hauled aboard${r.deckFull ? ' (deck full, some left behind)' : ''}.` : null);
      rerender();
    }));
    el.querySelectorAll('[data-landfall]').forEach((b) => (b.onclick = () => {
      const k = getCaptain().active_contracts.find((x) => x.id === b.dataset.landfall);
      if (!k) return;
      closeModal();
      openLandfall({
        kind: contractTemplate(k).landfall, loc, seed: `${k.id}:${loc.id}`,
        onDone: (ok) => {
          if (ok) { const r = completeContract(k.id); toast(r.ok ? `${r.loaded} item${r.loaded === 1 ? '' : 's'} loaded onto the deck${r.deckFull ? ' (deck full, some left on the beach)' : ''}. Sell them at an Outpost, Seapost or K-11!` : r.reason, r.ok ? 'is-good' : 'is-bad'); }
          else toast('Landfall failed. The contract stays open: try again!', 'is-bad');
          refreshAll(); if (ui.tab === 'port') renderPortView();
        },
      });
    }));
    el.querySelectorAll('[data-hunt]').forEach((b) => (b.onclick = () => {
      const k = getCaptain().active_contracts.find((x) => x.id === b.dataset.hunt);
      if (!k || combat.isLive()) return;
      closeModal();
      combat.startBattle('megalodon', { source: 'contract', location_id: loc.id, onVictory: () => { const r = completeContract(k.id, 'hunt'); if (r.ok) toast(`Contract fulfilled: ${r.loaded} item${r.loaded === 1 ? '' : 's'} aboard.`, 'is-good'); } });
      switchTab('deck');
    }));
    el.querySelectorAll('[data-engage]').forEach((b) => (b.onclick = () => {
      const x = eventBattlesAt(loc.id).find((e) => e.event.key === b.dataset.engage);
      if (!x || combat.isLive()) return;
      closeModal();
      combat.startBattle(x.boss.id, { source: 'event', event_key: x.event.key, location_id: loc.id });
      switchTab('deck');
    }));
    el.querySelector('[data-siege]')?.addEventListener('click', () => {
      if (combat.isLive()) return;
      closeModal();
      const key = siegeKey();
      combat.startBattle('broken_crown_siege', { source: 'siege', location_id: loc.id, onVictory: () => markEventCleared(key) });
      switchTab('deck');
    });
    el.querySelectorAll('[data-shanty]').forEach((b) => (b.onclick = () => {
      const id = b.dataset.shanty;
      if (!id) stopShanty(); else if (!playShanty(id)) toast('Tap again: the band is tuning up.', 'is-bad');
      rerender();
    }));
    el.querySelector('[data-act="collect"]')?.addEventListener('click', () => {
      const r = collectContractLoot();
      result(r, r.ok ? `${r.loaded} item${r.loaded === 1 ? '' : 's'} hauled aboard${r.deckFull ? ' (deck full, some left behind)' : ''}.` : null);
      rerender();
    });
    el.querySelectorAll('[data-accept]').forEach((b) => (b.onclick = () => {
      const offer = getContractOffers(loc.id).find((o) => o.offer_id === b.dataset.accept);
      result(acceptContract(offer), 'Contract accepted. Check the chart!');
      rerender();
    }));
    el.querySelectorAll('[data-abandon]').forEach((b) => (b.onclick = () => { abandonContract(b.dataset.abandon); refreshAll(); rerender(); }));
    el.querySelectorAll('[data-br]').forEach((b) => (b.onclick = () => {
      const offer = getBilgeRatOffers().find((o) => o.offer_id === b.dataset.br);
      result(acceptBilgeRat(offer), 'Pinned to your log.');
      rerender();
    }));
    el.querySelectorAll('[data-up]').forEach((b) => (b.onclick = () => {
      b.disabled = true;
      // Online, the shared treasury is charged by an atomic RPC, so this may be a Promise.
      Promise.resolve(upgradeHideout(b.dataset.up)).then((r) => { result(r, 'Upgraded!'); rerender(); });
    }));
  }

  const ITEM = (id) => contractsData.loot[id] || contractsData.kegs[id] || contractsData.cursed_chests[id] || { name: id, category: 'curio' };
  const itemName = (id) => ITEM(id).name;

  // ───────────────────────────── Port & Hideout tab ─────────────────────────────

  function renderPortView() {
    const el = $('#port-view');
    const c = getCaptain();
    const g = getGuild();
    const home = getLocation(g.home_outpost_id);
    const here = c.docked_at ? getLocation(c.docked_at) : null;
    const target = here || home;
    el.innerHTML = `
      <div class="card-stack">
        <section class="parchment-card guild-card">
          <div class="port-head__kicker">Guild</div>
          <h2>${esc(g.name)}</h2>
          <div class="split">
            <div><span>Treasury</span><strong>${gold(g.treasury_gold)}</strong></div>
            <div><span>Hideout</span><strong>${esc(home.name)}</strong></div>
            <div><span>Square</span><strong>${esc(home.grid)}</strong></div>
          </div>
          ${here ? '' : `<p class="muted">${getActiveVoyage() ? 'You are at sea.' : 'You are anchored at sea.'} Showing the hideout's boards. Dock somewhere to trade.</p>`}
        </section>
        ${npcListHtml(here || home) ? `<section class="parchment-card"><div class="port-head__kicker">Faces ${here ? 'at port' : 'at the hideout'}</div>${npcListHtml(here || home)}<div id="dialogue-host"></div></section>` : ''}
        <section class="parchment-card" id="port-inline">${portContent(target, ui.portTab || 'sell')}</section>
        <div id="port-crew">${crewCardHtml()}</div>
        <section class="parchment-card"><div class="port-head__kicker">Tavern Logbook${crewSync.inGuild() ? ' · live' : ''}</div>${logbookHtml(25)}</section>
      </div>`;
    bindPortContent($('#port-inline'), target, renderPortView);
    bindCrewCard($('#port-crew'), renderPortView);
    hydratePortraits(el);
    el.querySelectorAll('[data-npc]').forEach((b) => (b.onclick = () => openDialogue($('#dialogue-host'), b.dataset.npc, { toast, onChange: () => { renderTopbar(); } })));
  }

  // ───────────────────────────── Ship & Crew tab ─────────────────────────────

  function renderCrewView() {
    const el = $('#crew-view');
    const c = getCaptain();
    const spec = SHIPS[c.active_ship_type];
    ui.cosSlot ||= 'hull';
    ui.cosTier ||= 'all';
    const lp = legendProgress(c);
    const swatch = (p) => `<span class="swatch">${['primaryHex', 'secondaryHex', 'trimHex', 'glowHex'].map((k) => `<i style="background:${p[k]}"></i>`).join('')}</span>`;
    const lockTxt = (req) => { const r = meetsRequirement(req); return r.ok ? '' : `<small class="lock">${icon('lock')} ${esc(r.reason)}</small>`; };
    const sets = cosmeticsData.sets.filter((x) => ui.cosTier === 'all' || x.tier === ui.cosTier);
    const pets = allPetVariants();
    const species = [...new Set(pets.map((p) => p.species))];
    el.innerHTML = `
      <div class="card-stack">
        <section class="parchment-card">
          <div class="port-head__kicker">Captain${lp.isLegend ? ` · ${contractsData.meta.legend_title}` : ''}</div>
          <label class="field"><span>Name</span><input data-text="name" value="${esc(c.name)}" maxlength="24" autocomplete="off"/></label>
          <label class="field"><span>Ship name (painted on the stern)</span><input data-text="ship_name" value="${esc(c.ship_name)}" maxlength="22" autocomplete="off"/></label>
          <div class="split">
            <div><span>Gold</span><strong>${gold(c.gold)}</strong></div>
            <div><span>Hull</span><strong>${Math.round(currentHull(c))}/${maxHull(c)}</strong></div>
            <div><span>Planks</span><strong>${c.supplies.planks}</strong></div>
          </div>
        </section>
        <div id="crew-guild">${crewCardHtml()}</div>
        <section class="parchment-card">
          <div class="port-head__kicker">Hull · swap at any port shipwright</div>
          <div class="ships">${Object.values(SHIPS).map((s) => `
            <button class="ship-card${s.id === c.active_ship_type ? ' is-active' : ''}" data-ship="${s.id}">
              <strong>${esc(s.name)}</strong><small>${esc(s.blurb)}</small>
              <dl><dt>Crew</dt><dd>${s.crew.min}–${s.crew.max}</dd><dt>Cargo</dt><dd>${s.cargo_slots}</dd><dt>Cannons</dt><dd>${s.cannons}</dd><dt>Hull</dt><dd>${s.hull_hp}</dd></dl>
              <div class="windbars">${['headwind', 'crosswind', 'tailwind'].map((k) => `<span><i style="height:${Math.round(s.wind[k] * 60)}%"></i>${k.replace('wind', '')}</span>`).join('')}</div>
            </button>`).join('')}</div>
        </section>
        <section class="parchment-card">
          <div class="port-head__kicker">Shipwright · mix any set in each of the 4 slots</div>
          <div class="equipped">${COSMETIC_SLOTS.map((slot) => { const set = SETS[c.ship_cosmetics[slot]]; return `<button class="equipped__slot${ui.cosSlot === slot ? ' is-on' : ''}" data-slot="${slot}"><span>${esc(cosmeticsData.slot_labels[slot])}</span>${swatch(set.palette)}<b>${esc(set.name)}</b></button>`; }).join('')}</div>
          <div class="seg seg--scroll">${['all', ...Object.keys(cosmeticsData.tiers)].map((t) => `<button data-tier="${t}" class="${ui.cosTier === t ? 'is-active' : ''}">${esc(t === 'all' ? 'All' : cosmeticsData.tiers[t])}</button>`).join('')}</div>
          <ul class="cos-list">${sets.map((x) => {
            const owned = isSetOwned(x.id);
            const worn = c.ship_cosmetics[ui.cosSlot] === x.id;
            return `<li class="cos${owned ? ' is-owned' : ''}">
              ${swatch(x.palette)}
              <div class="cos__txt"><strong>${esc(x.name)}</strong><small>${esc(x.blurb)}</small><small class="muted">Sail emblem: ${esc(x.sail_emblem.replace(/_/g, ' '))} · Figurehead: ${esc(x.figurehead.replace(/_/g, ' '))}</small>${owned ? '' : lockTxt(x.requires)}</div>
              <div class="cos__btns">${owned
                ? `<button class="btn-brass" data-equip="${x.id}" ${worn ? 'disabled' : ''}>${worn ? 'Equipped' : `Equip ${esc(cosmeticsData.slot_labels[ui.cosSlot])}`}</button><button class="btn-link" data-equip-all="${x.id}">Full set</button>`
                : `<button class="btn-brass" data-buy-set="${x.id}" ${c.gold >= x.price_gold && meetsRequirement(x.requires).ok ? '' : 'disabled'}>${gold(x.price_gold)}</button>`}</div>
            </li>`;
          }).join('')}</ul>
        </section>
        <section class="parchment-card">
          <div class="port-head__kicker">Lantern flames</div>
          <div class="flames">${Object.values(FLAMES).map((f) => {
            const owned = c.unlocked_flames.includes(f.id), on = c.lantern_flame === f.id;
            return `<button class="flame${on ? ' is-on' : ''}" ${owned ? `data-flame="${f.id}"` : `data-buy-flame="${f.id}"`} ${!owned && (c.gold < f.price_gold || !meetsRequirement(f.requires).ok) ? 'disabled' : ''}><i style="--flame:${f.color}"></i><b>${esc(f.name)}</b><small>${owned ? (on ? 'Lit' : 'Light') : `${f.price_gold}g${meetsRequirement(f.requires).ok ? '' : ` · ${esc(meetsRequirement(f.requires).reason)}`}`}</small></button>`;
          }).join('')}</div>
        </section>
        <section class="parchment-card">
          <div class="port-head__kicker">Pets · one aboard at a time</div>
          ${species.map((sp) => {
            const list = pets.filter((p) => p.species === sp);
            return `<h4 class="subhead">${esc(list[0].speciesName)} <small class="muted">· ${esc(list[0].perk.message)}</small></h4>
            <ul class="cos-list">${list.map((p) => {
              const owned = c.unlocked_pets.includes(p.id), aboard = c.pet === p.id;
              return `<li class="cos${owned ? ' is-owned' : ''}"><span class="pet-icon">${icon(PET_ICON[p.species] || 'petDog')}</span><span class="swatch">${['primary', 'secondary', 'accent'].map((k) => `<i style="background:${p.colors[k]}"></i>`).join('')}</span>
                <div class="cos__txt"><strong>${esc(p.name)}${p.special ? ` <em class="tag tag--${p.special}">${p.special}</em>` : ''}</strong><small>${esc(p.breedName)}</small>${owned ? '' : lockTxt(p.requires)}</div>
                <div class="cos__btns">${owned ? `<button class="btn-brass" data-pet="${aboard ? '' : p.id}">${aboard ? 'Send ashore' : 'Bring aboard'}</button>` : `<button class="btn-brass" data-buy-pet="${p.id}" ${c.gold >= p.price_gold && meetsRequirement(p.requires).ok ? '' : 'disabled'}>${gold(p.price_gold)}</button>`}</div></li>`;
            }).join('')}</ul>`;
          }).join('')}
        </section>
        <section class="parchment-card">
          <div class="port-head__kicker">Emissary flag · that company pays more</div>
          <div class="flags">${Object.values(COMPANIES).map((co) => `<button class="flag-btn${c.emissary_flag === co.id ? ' is-on' : ''}" data-flag="${co.id}" style="--flag:${co.color}">${esc(co.name)}</button>`).join('')}<button class="flag-btn" data-flag="">None</button></div>
        </section>
        <section class="parchment-card">
          <div class="port-head__kicker">Deck cargo · ${cargoSlotsUsed(c.deck_cargo)}/${spec.cargo_slots} slots</div>
          <ul class="ledger">${c.deck_cargo.map((i) => `<li><span class="item-icon">${icon(CATEGORY_ICON[i.category] || 'pointer')}</span><span class="ledger__name">${esc(i.name)}<small>${i.curse ? `Cursed (${esc(i.curse)})` : i.explosive ? 'Explosive. Keep out of storms!' : esc(COMPANIES[i.company]?.name || '')}</small></span><button class="btn-link" data-jettison="${esc(i.uid)}">Jettison</button></li>`).join('') || '<li class="muted">Empty deck.</li>'}</ul>
          <button class="btn-brass" data-act="beach">Comb the beach (test loot)</button>
        </section>
        <section class="parchment-card">
          <div class="port-head__kicker">Reputation · ${contractsData.meta.legend_title} needs Lv ${lp.required} with ${lp.rows.length} companies</div>
          <ul class="ledger">${Object.values(COMPANIES).map((co) => `<li><span class="dot" style="background:${co.color}"></span><span class="ledger__name">${esc(co.name)}<small>${esc(co.blurb)}</small></span><b>Lv ${reputationLevel(c.reputation[co.id])}${lp.rows.some((r) => r.id === co.id) ? ` / ${lp.required}` : ''}</b></li>`).join('')}</ul>
        </section>
        <button class="btn-link danger" data-act="reset">Reset local save</button>
      </div>`;
    const redo = (r, msg) => { result(r, msg); renderCrewView(); renderTopbar(); };
    el.querySelectorAll('[data-ship]').forEach((b) => (b.onclick = () => redo(changeShip(b.dataset.ship), 'New hull rigged!')));
    el.querySelectorAll('[data-jettison]').forEach((b) => (b.onclick = () => { jettison(b.dataset.jettison); renderCrewView(); }));
    el.querySelectorAll('[data-slot]').forEach((b) => (b.onclick = () => { ui.cosSlot = b.dataset.slot; renderCrewView(); }));
    el.querySelectorAll('[data-tier]').forEach((b) => (b.onclick = () => { ui.cosTier = b.dataset.tier; renderCrewView(); }));
    el.querySelectorAll('[data-equip]').forEach((b) => (b.onclick = () => redo(equipCosmetic(ui.cosSlot, b.dataset.equip), `${cosmeticsData.slot_labels[ui.cosSlot]} refitted.`)));
    el.querySelectorAll('[data-equip-all]').forEach((b) => (b.onclick = () => redo(equipFullSet(b.dataset.equipAll), 'Full set rigged!')));
    el.querySelectorAll('[data-buy-set]').forEach((b) => (b.onclick = () => redo(buyCosmeticSet(b.dataset.buySet), 'Set bought: equip it in any slot.')));
    el.querySelectorAll('[data-flame]').forEach((b) => (b.onclick = () => redo(equipFlame(b.dataset.flame), 'Lanterns relit.')));
    el.querySelectorAll('[data-buy-flame]').forEach((b) => (b.onclick = () => redo(buyFlame(b.dataset.buyFlame), 'New flames bought!')));
    el.querySelectorAll('[data-pet]').forEach((b) => (b.onclick = () => redo(equipPet(b.dataset.pet || null), b.dataset.pet ? 'Your pet hops aboard.' : 'Your pet waits at the menagerie.')));
    el.querySelectorAll('[data-buy-pet]').forEach((b) => (b.onclick = () => redo(buyPet(b.dataset.buyPet), 'Adopted! Welcome aboard.')));
    el.querySelectorAll('[data-flag]').forEach((b) => (b.onclick = () => redo(raiseEmissary(b.dataset.flag || null), b.dataset.flag ? 'Emissary flag raised!' : 'Flag lowered.')));
    el.querySelectorAll('input[data-text]').forEach((inp) => (inp.onchange = () => { setCaptainField(inp.dataset.text, inp.value.trim() || getCaptain()[inp.dataset.text]); renderTopbar(); }));
    el.querySelector('[data-act="beach"]').onclick = () => {
      const left = grantTestCargo();
      toast(left.length ? 'Deck is full, some loot left on the sand.' : 'Found a keg, a strongbox… and something weeping.');
      renderCrewView(); refreshAll();
    };
    bindCrewCard($('#crew-guild'), renderCrewView);
    el.querySelector('[data-act="reset"]').onclick = () => { if (confirm('Wipe this device\'s save?')) { resetState(); refreshAll(); renderCrewView(); } };
  }

  // ───────────────────────────── 3D Deck (lazy-loaded Three.js chunk) ─────────────────────────────

  let deck3d = null, deckLoading = null;
  function openDeck() {
    if (deck3d) { deck3d.show(); return; }
    deckLoading ||= import('../views/world3dView.js')
      .then((m) => {
        deck3d = m.createWorld3D($('#deck3d'), { toast });
        if (ui.tab === 'deck') deck3d.show();
      })
      .catch((err) => {
        console.warn('3D deck unavailable', err);
        $('#deck3d').innerHTML = '<div class="deck3d__loading parchment-card">This device could not start the 3D deck (WebGL unavailable).</div>';
      });
  }
  function renderDeck() { if (ui.tab === 'deck') deck3d?.refresh(); }

  // ───────────────────────────── Loop ─────────────────────────────

  function refreshAll() {
    renderTopbar();
    renderDockBanner();
    renderWind();
    renderDrawer();
    syncOverlay();
    renderDeck();
    refreshInspect();
  }
  function refreshInspect() {
    if ($('#inspect-card').hidden) return;
    if (ui.inspected) { const l = getLocation(ui.inspected); if (l) inspect(l); }
    else if (ui.inspectedCrew) inspectCrew(ui.inspectedCrew);
    else if (ui.inspectedWreck) inspectWreck(ui.inspectedWreck);
  }

  let lastStatus = getActiveVoyage()?.status;
  function loop() {
    const before = getActiveVoyage();
    const v = tick();
    const now = getActiveVoyage();
    if (before && !now) {
      const c = getCaptain();
      if (v?.status === 'sunk') toast('Your ship sank! You washed up at the hideout.', 'is-bad');
      else if (c.docked_at) { toast(`Land ho! Docked at ${getLocation(c.docked_at).name}.`); }
      setDrawer(false);
    } else if (now && now.status !== lastStatus && now.status === 'distressed') {
      toast(now.distress_cause?.offline ? `${encounters.ambush.offline_banner} ${now.events.at(-1)?.message || ''} Patch her or call your crew!` : 'Hull breached! Patch it before she sinks!', 'is-bad');
      navigator.vibrate?.([60, 40, 60]);
      setDrawer(true);
    }
    lastStatus = getActiveVoyage()?.status;
    renderDockBanner();
    renderWind();
    renderDrawer();
    syncOverlay();
    renderDeck();
    if ((ui.inspectedCrew || ui.inspectedWreck) && !(document.activeElement?.tagName === 'INPUT')) refreshInspect();
  }

  // ── crew sync (Supabase). Solo play when the env keys are absent.
  const typing = () => ['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName);
  function rerenderCrewUi() {
    if (typing()) return; // don't wipe a half-typed invite code
    if (ui.tab === 'crew') renderCrewView();
    if (ui.tab === 'port') renderPortView();
  }
  crewSync.onCrewEvent((e) => {
    if (e.type === 'action' && e.message) toast(e.message, e.action?.kind === 'savior_cut' ? 'is-good' : '');
    if (e.type === 'logs' && e.row && e.row.captain_name !== getCaptain().name && ['sunk', 'distress', 'rescue', 'event_clear', 'sale'].includes(e.row.event_type)) {
      toast(e.row.message, e.row.event_type === 'distress' || e.row.event_type === 'sunk' ? 'is-bad' : '');
    }
    if (e.type === 'guild' || e.type === 'status') { renderTopbar(); rerenderCrewUi(); if (e.type === 'status' && crewSync.inGuild()) flushPendingSales(); }
    if (e.type === 'crew' || e.type === 'logs' || e.type === 'boarding') rerenderCrewUi();
    if (e.type === 'action') refreshAll();
    chart.invalidate();
  });
  crewSync.initCrewSync().then(() => flushPendingSales()).catch((err) => console.warn('[crew]', err));

  subscribe((_s, reason) => {
    if (reason === 'storage' || reason === 'reset') refreshAll();
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) loop(); });

  mountBattleBar(root, { toast, goDeck: () => switchTab('deck'), refresh: refreshAll, isDeckOpen: () => ui.tab === 'deck' });
  combat.onBattle((type, _d, b) => {
    if (type === 'start' && document.visibilityState === 'visible' && ui.tab !== 'deck' && b.source === 'ambush') navigator.vibrate?.([80, 50, 80]);
  });
  onShanty(() => { if (ui.tab === 'port') renderPortView(); if (ui.modalPortId) renderModal(); });

  loop();
  refreshAll();
  setInterval(loop, 1000);

  return { chart, switchTab, toast };
}
