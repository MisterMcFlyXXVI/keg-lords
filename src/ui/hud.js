// Mobile-first HUD: bottom tab bar, floating chart controls, plotting toolbar, live voyage
// telemetry drawer, island inspection card, and the port modal (selling, contracts, hideout).
//
// All location, company and item display names come from the JSON data files.

import cosmeticsData from '../data/shipCosmetics.json';
import worldMap from '../data/worldMap.json';
import contractsData from '../data/contracts.json';
import { createSeaChart } from './chartCanvas.js';
import {
  getGuild, getCaptain, getActiveVoyage, getGuildLogs, subscribe, resetState,
} from '../core/state.js';
import {
  SHIPS, SAIL_PACES, PACE_ORDER, previewRoute, getLocation, dockPoint, formatDuration, headingToCompass,
} from '../core/navigation.js';
import {
  tick, startVoyage, setPace, dropAnchor, patchHull, getVoyageStatus, voyagePosition,
  quoteSale, sellCargo, getContractOffers, acceptContract, contractsHere, collectContractLoot, abandonContract,
  getBilgeRatOffers, acceptBilgeRat, upgradeHideout, upgradeCost, HIDEOUT_UPGRADES, COMPANIES,
  cargoSlotsUsed, cargoCapacity, cargoModifiers, currentHull, maxHull, jettison, changeShip, setCaptainField,
  grantTestCargo, portRules, reputationLevel,
} from '../core/voyageEngine.js';
import { getWeatherSnapshot, getVolcanoState } from '../core/weather.js';
import { worldToGrid, CELL } from '../core/mathUtil.js';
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
  { id: 'chart', label: 'Sea Chart', icon: ICONS.chart },
  { id: 'deck', label: '3D Deck', icon: ICONS.deck },
  { id: 'port', label: 'Port & Hideout', icon: ICONS.port },
  { id: 'crew', label: 'Ship & Crew', icon: ICONS.crew },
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
    onTap(world, loc) {
      if (ui.plotting) {
        const pt = loc ? { ...dockPoint(loc), location_id: loc.id } : { x: Math.round(world.x), z: Math.round(world.z) };
        ui.plotPoints.push(pt);
        renderPlotBar();
        syncOverlay();
        return;
      }
      if (loc) inspect(loc); else closeInspect();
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
      ${leads ? `<p class="lead">📜 ${leads} contract lead${leads > 1 ? 's' : ''} point here.</p>` : ''}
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
  function closeInspect() { ui.inspected = null; $('#inspect-card').hidden = true; chart.setOverlay({ highlight: null }); }
  const contractsRegionName = (id) => worldMap.regions[id]?.name || id;

  // ───────────────────────────── Overlay sync ─────────────────────────────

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
    chart.setOverlay({ ship, route, plot });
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
      <div><strong>${w.wind.knots} kn</strong><span>from ${windFrom(w.wind.heading)}</span>${w.stormHere > 0.05 ? '<em>⚡ Storm</em>' : ''}</div>`;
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
        ? `<span class="dock-banner__kicker">Taking on water!</span><strong>Sinks in ${formatDuration(status.grace_remaining_ms)}</strong><span class="dock-banner__cta">Patch hull ›</span>`
        : `<span class="dock-banner__kicker">${esc(SAIL_PACES[v.pace].label)} · ${pct}%</span><strong>${esc(dest ? dest.name : 'Open sea')}</strong><span class="dock-banner__cta">${formatDuration(status.remaining_ms)} ›</span>
           <i class="dock-banner__progress" style="width:${pct}%"></i>`;
      el.onclick = () => setDrawer(true);
      return;
    }
    const loc = c.docked_at ? getLocation(c.docked_at) : null;
    el.className = 'dock-banner oak';
    if (loc) {
      el.innerHTML = `<span class="dock-banner__kicker">Docked · ${esc(loc.grid)}</span><strong>${esc(loc.name)}</strong><span class="dock-banner__cta">${portRules(loc) ? 'Enter port' : 'Go ashore'} ›</span>`;
      el.onclick = () => openPortModal(loc.id);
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
      ${w.stormHere > 0.05 ? `<p class="warn">⚡ Inside the storm (${Math.round(w.stormHere * 100)}%). Kegs on deck risk lightning. Reef sails to cut the risk.</p>` : ''}
      ${w.eruptionHazard > 0 ? '<p class="warn">🌋 Volcanic bombs falling nearby!</p>' : ''}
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
        return `<i class="slot${it ? ` slot--${it.category}` : ''}" title="${it ? esc(it.name) : 'empty'}"></i>`;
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
    if (contractsHere(c).length && docked) tabs.push(['search', 'Search Island']);
    if (loc.type === 'guild_hideout') tabs.push(['board', 'Bilge Rat Board'], ['hideout', 'Hideout']);
    if (!tabs.length) tabs.push(['search', 'Ashore']);
    if (!tabs.some(([id]) => id === tab)) tab = tabs[0][0];
    let body = '';
    if (tab === 'sell') body = sellBody(loc, docked);
    if (tab === 'contracts') body = contractsBody(loc);
    if (tab === 'search') body = searchBody(loc, docked);
    if (tab === 'board') body = boardBody();
    if (tab === 'hideout') body = hideoutBody();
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
        <li class="${accepted ? '' : 'is-refused'}"><span class="dot dot--${item.category}"></span><span class="ledger__name">${esc(item.name)}<small>${esc(COMPANIES[item.company]?.name || '')}</small></span>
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
          <p class="contract__target">➜ ${esc(o.target.name)} <span>${esc(o.target.grid)}</span></p>
          <p class="contract__reward">${Object.entries(o.template.rewards).map(([id, n]) => `${n}× ${esc(itemName(id))}`).join(', ')}</p>
          <button class="btn-brass" data-accept="${esc(o.offer_id)}" ${taken ? 'disabled' : ''}>${taken ? 'Accepted' : 'Accept'}</button>
        </article>`;
      }).join('')}
      ${mine.length ? `<h4 class="subhead">Your contracts</h4>${mine.map((k) => {
        const t = getLocation(k.target_location_id);
        const tpl = contractsData.contracts.find((x) => x.id === k.contract_id);
        return `<div class="mini-contract"><span>${esc(tpl?.title)} → ${esc(t.name)} (${esc(t.grid)})</span><button class="btn-link" data-abandon="${esc(k.id)}">Abandon</button></div>`;
      }).join('')}` : ''}`;
  }

  function searchBody(loc, docked) {
    const here = contractsHere();
    if (!docked) return '<p class="muted">Sail here to go ashore.</p>';
    if (!here.length) return `<p class="muted">You wander the beach of ${esc(loc.name)}. Nothing but sand crabs. Take a contract that points here to find loot.</p>`;
    return `<p>Your contract leads point to this island. Dig, plunder and haul it aboard. Remember, loot is worth nothing until it's sold at port.</p>
      <ul class="ledger">${here.flatMap((k) => k.remaining_rewards).map((id) => `<li><span class="dot dot--${ITEM(id).category}"></span><span class="ledger__name">${esc(itemName(id))}</span></li>`).join('')}</ul>
      <button class="btn-brass btn-brass--go wide" data-act="collect">Haul Loot Aboard</button>`;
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
        return `<div class="upgrade"><div><strong>${esc(def.label)}</strong> <span class="pips">${Array.from({ length: def.max_level }, (_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('')}</span><p class="muted">${esc(def.blurb)}</p><p class="wing-visual">${esc(wingVisual(key, lvl))}${maxed ? '' : ` → next: ${esc(wingVisual(key, lvl + 1))}`}</p></div>
          <button class="btn-brass" data-up="${key}" ${maxed || g.treasury_gold < cost ? 'disabled' : ''}>${maxed ? 'Max' : gold(cost)}</button></div>`;
      }).join('')}
      <h4 class="subhead">Guild log</h4>
      <div class="log">${getGuildLogs(15).map((l) => `<div class="log__row log__row--${l.kind}"><time>${new Date(l.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>${esc(l.message)}</div>`).join('') || '<div class="muted">Nothing yet.</div>'}</div>`;
  }

  function bindPortContent(el, loc, rerender) {
    el.querySelectorAll('[data-ptab]').forEach((b) => (b.onclick = () => {
      if (el.closest('#modal')) ui.modalTab = b.dataset.ptab; else ui.portTab = b.dataset.ptab;
      rerender();
    }));
    el.querySelector('[data-act="sell"]')?.addEventListener('click', () => {
      const r = sellCargo();
      if (r.ok) toast(`Sold for ${r.total} gold: ${r.personal} to you, ${r.guild} to the treasury.`);
      else toast(r.reason, 'is-bad');
      refreshAll(); rerender();
    });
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
    el.querySelectorAll('[data-up]').forEach((b) => (b.onclick = () => { result(upgradeHideout(b.dataset.up), 'Upgraded!'); rerender(); }));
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
      </div>`;
    bindPortContent($('#port-inline'), target, renderPortView);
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
    const lockTxt = (req) => { const r = meetsRequirement(req); return r.ok ? '' : `<small class="lock">🔒 ${esc(r.reason)}</small>`; };
    const sets = cosmeticsData.sets.filter((x) => ui.cosTier === 'all' || x.tier === ui.cosTier);
    const pets = allPetVariants();
    const species = [...new Set(pets.map((p) => p.species))];
    el.innerHTML = `
      <div class="card-stack">
        <section class="parchment-card">
          <div class="port-head__kicker">Captain${lp.isLegend ? ' · Keg Legend' : ''}</div>
          <label class="field"><span>Name</span><input data-text="name" value="${esc(c.name)}" maxlength="24" autocomplete="off"/></label>
          <label class="field"><span>Ship name (painted on the stern)</span><input data-text="ship_name" value="${esc(c.ship_name)}" maxlength="22" autocomplete="off"/></label>
          <div class="split">
            <div><span>Gold</span><strong>${gold(c.gold)}</strong></div>
            <div><span>Hull</span><strong>${Math.round(currentHull(c))}/${maxHull(c)}</strong></div>
            <div><span>Planks</span><strong>${c.supplies.planks}</strong></div>
          </div>
        </section>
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
              return `<li class="cos${owned ? ' is-owned' : ''}"><span class="swatch">${['primary', 'secondary', 'accent'].map((k) => `<i style="background:${p.colors[k]}"></i>`).join('')}</span>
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
          <ul class="ledger">${c.deck_cargo.map((i) => `<li><span class="dot dot--${i.category}"></span><span class="ledger__name">${esc(i.name)}<small>${i.curse ? `Cursed (${esc(i.curse)})` : i.explosive ? 'Explosive. Keep out of storms!' : esc(COMPANIES[i.company]?.name || '')}</small></span><button class="btn-link" data-jettison="${esc(i.uid)}">Jettison</button></li>`).join('') || '<li class="muted">Empty deck.</li>'}</ul>
          <button class="btn-brass" data-act="beach">Comb the beach (test loot)</button>
        </section>
        <section class="parchment-card">
          <div class="port-head__kicker">Reputation · Keg Legend needs Lv ${lp.required} with ${lp.rows.length} companies</div>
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
    if (ui.inspected) { const l = getLocation(ui.inspected); if (l && !$('#inspect-card').hidden) inspect(l); }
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
      toast('Hull breached! Patch it before she sinks!', 'is-bad');
      navigator.vibrate?.([60, 40, 60]);
      setDrawer(true);
    }
    lastStatus = getActiveVoyage()?.status;
    renderDockBanner();
    renderWind();
    renderDrawer();
    syncOverlay();
    renderDeck();
  }

  subscribe((_s, reason) => {
    if (reason === 'storage' || reason === 'reset') refreshAll();
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) loop(); });

  loop();
  refreshAll();
  setInterval(loop, 1000);

  return { chart, switchTab, toast };
}
