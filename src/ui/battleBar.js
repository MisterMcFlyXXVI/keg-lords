// The battle bar: a compact overlay that follows you across every tab while a naval battle runs.
// Timer, wave, enemy hull / charge warnings, your bilge flood meter, and quick actions (broadsides,
// bail, keg drop) so a fight can be won even without opening the 3D Deck. After a win it lists the
// floating loot to harpoon aboard. The Pale Wraith gets a full-screen legend banner.

import * as combat from '../engine/combatEngine.js';
import * as sfx from '../engine/sfx.js';
import { icon } from './icons.js';
import shipsData from '../data/ships.json';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function mountBattleBar(root, { toast, goDeck, refresh, isDeckOpen }) {
  const bar = document.createElement('div');
  bar.className = 'battle-bar oak';
  bar.id = 'battle-bar';
  bar.hidden = true;
  root.appendChild(bar);
  let ammo = 'cannonball';
  let timer = 0;
  let lastHtml = '';
  let lastActs = '';

  function step() {
    const b = combat.getBattle();
    if (!b) { stop(); return; }
    if (!b.outcome) combat.stepBattle(Date.now());
    render();
  }
  function start() { if (!timer) timer = setInterval(step, 250); bar.hidden = false; render(); }
  function stop() { clearInterval(timer); timer = 0; bar.hidden = true; lastHtml = ''; lastActs = ''; bar.innerHTML = ''; document.body.classList.remove('in-battle'); }

  function render() {
    const b = combat.getBattle();
    if (!b) return stop();
    const now = Date.now();
    const left = Math.max(0, Math.ceil((b.ends_at - now) / 1000));
    const enemies = b.enemies.filter((e) => e.alive);
    const flood = Math.round(b.player.flood * 100);
    const cu = b.player.curse && b.player.curse.until > now;
    const mast = b.player.mast_down_until > now;
    const reload = combat.reloadRemaining(now);
    const side = (e) => (Math.abs(e.bearing) < 0.6 ? 'ahead' : Math.abs(e.bearing) > 2.5 ? 'astern' : e.bearing > 0 ? 'starboard' : 'port');
    // Live readouts and the action row render separately, so a tap never lands on a button that
    // was just replaced by the 4 Hz refresh.
    let live, acts;
    if (!b.outcome) {
      live = `<div class="battle-bar__head"><b>${icon('crossed')} ${esc(b.title)}</b>${b.wave_total > 1 ? `<span>Wave ${b.wave}/${b.wave_total}</span>` : ''}<span class="battle-bar__clock">${left}s</span></div>
        <div class="battle-bar__foes">${enemies.map((e) => {
          const tele = e.state === 'telegraph';
          return `<div class="foe${tele ? ' is-charging' : ''}${e.legendary ? ' is-legend' : ''}"><span>${esc(e.name)} <small>${side(e)} · ${Math.round(e.range)} m${tele ? (e.kind === 'colossus' ? ' · METEOR!' : ' · CHARGING!') : ''}</small></span><i style="width:${Math.round((e.hp / e.max) * 100)}%"></i></div>`;
        }).join('')}</div>
        <div class="battle-bar__status"><span class="flood${flood > 60 ? ' is-bad' : ''}">Bilge ${flood}%</span>${cu ? '<span class="is-bad">Cursed</span>' : ''}${mast ? '<span class="is-bad">Mast down</span>' : ''}<span>${reload > 0 ? `Reloading ${reload.toFixed(1)}s` : 'Guns ready'}</span></div>`;
      acts = `<div class="battle-bar__acts">
          <button data-b="port">${icon('port')} Port</button>
          <select data-b="ammo" aria-label="Shot">${Object.entries(shipsData.ammo).map(([id, a]) => `<option value="${id}" ${id === ammo ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select>
          <button data-b="starboard">Starboard ${icon('starboard')}</button>
          <button data-b="bail">Bail</button>
          <button data-b="keg">Keg ${icon('drop')}</button>
          ${isDeckOpen() ? '' : '<button data-b="deck" class="is-go">3D Deck</button>'}
        </div>`;
    } else {
      const won = b.outcome === 'victory';
      live = `<div class="battle-bar__head"><b>${won ? `${icon('chalice')} Victory` : b.outcome === 'escaped' ? `${icon('fog')} Broke off` : `${icon('distress')} Holed!`} · ${esc(b.title)}</b></div>
        ${b.drops.length ? `<p class="battle-bar__note">Loot floats for ${Math.max(0, Math.ceil((Math.max(...b.drops.map((d) => d.expires_at)) - now) / 1000))}s. Worth nothing until sold!</p>` : '<p class="battle-bar__note">Nothing left afloat.</p>'}`;
      acts = `<div class="battle-bar__drops">${b.drops.map((d) => `<button data-drop="${esc(d.id)}">${icon('grapple')} ${esc(d.name)}</button>`).join('')}${b.drops.length ? '<button data-b="haul" class="is-go">Harpoon all</button>' : ''}<button data-b="dismiss">Close</button></div>`;
    }
    bar.classList.toggle('is-compact', !b.outcome && isDeckOpen());
    document.body.classList.toggle('in-battle', !bar.hidden);
    if (!bar.firstElementChild) bar.innerHTML = '<div class="battle-bar__live"></div><div class="battle-bar__actsbox"></div>';
    if (live !== lastHtml) { bar.firstElementChild.innerHTML = live; lastHtml = live; }
    if (acts !== lastActs) { bar.lastElementChild.innerHTML = acts; lastActs = acts; }
  }

  bar.addEventListener('change', (e) => { if (e.target.dataset.b === 'ammo') ammo = e.target.value; });
  bar.addEventListener('click', (e) => {
    sfx.audio();
    const btn = e.target.closest('button');
    if (!btn) return;
    const b = btn.dataset.b;
    if (btn.dataset.drop) {
      const r = combat.harpoonDrop(btn.dataset.drop);
      toast(r.ok ? `Harpooned ${r.name} aboard.` : r.reason, r.ok ? '' : 'is-bad');
      refresh();
    }
    if (b === 'port' || b === 'starboard') {
      const r = combat.resolveShot(ammo, b === 'port' ? -1 : 1);
      if (!r.ok) toast(r.reason, 'is-bad');
      else { sfx.boom(); toast(r.hit ? (r.cancelled ? 'Direct hit! The charge is broken!' : `Hit the ${r.enemy.name}! ${r.dmg} damage${r.weak ? ' (weak spot!)' : ''}`) : r.reason || 'Splash! A miss.'); }
    }
    if (b === 'bail') { combat.bail(); sfx.splash(); }
    if (b === 'keg') { const r = combat.dropKeg(); toast(r.ok ? 'Keg over the stern!' : r.reason, r.ok ? '' : 'is-bad'); }
    if (b === 'deck') goDeck();
    if (b === 'haul') {
      let n = 0, why = '';
      for (const d of [...combat.getBattle().drops]) { const r = combat.harpoonDrop(d.id); if (r.ok) n++; else why = r.reason; }
      toast(n ? `Harpooned ${n} item${n === 1 ? '' : 's'} aboard.${why ? ` ${why}.` : ''}` : why, n ? '' : 'is-bad');
      refresh();
    }
    if (b === 'dismiss') { combat.dismissBattle(); stop(); refresh(); }
    render();
  });

  // Legendary banner (the albino megalodon).
  function legendBanner(title, sub) {
    const el = document.createElement('div');
    el.className = 'legend-banner';
    el.innerHTML = `<div><b>${esc(title)}</b><span>${esc(sub)}</span></div>`;
    document.body.appendChild(el);
    sfx.sting();
    navigator.vibrate?.([100, 60, 100, 60, 300]);
    setTimeout(() => el.classList.add('is-out'), 3800);
    setTimeout(() => el.remove(), 4600);
  }

  combat.onBattle((type, d, b) => {
    if (type === 'start') { start(); sfx.audio(); if (b.enemies[0]?.kind === 'shark') sfx.roar(); else sfx.boom(); }
    if (type === 'message') toast(d.text, d.kind === 'bad' ? 'is-bad' : d.kind === 'good' ? 'is-good' : '');
    if (type === 'legendary') legendBanner(d.banner, d.sub);
    if (type === 'legendary_kill') { legendBanner('LEGEND SLAIN', d.message); refresh(); }
    if (type === 'hurt' || type === 'end' || type === 'harpooned') refresh();
    if (!isDeckOpen()) {
      // without the 3D deck, still give audio feedback
      if (type === 'fire') sfx.boom();
      if (type === 'impact' && d.shot.hit) sfx.boom();
      if (type === 'bite') sfx.crunch();
      if (type === 'telegraph') d.kind === 'bite' ? sfx.roar() : sfx.whistle();
      if (type === 'slam') sfx.slam();
      if (type === 'sunk') d.enemy.kind === 'ghost' ? sfx.wail() : sfx.boom();
      if (type === 'end' && b.outcome === 'victory') sfx.coins();
    }
    render();
  });
  if (combat.getBattle()) start();
  return { render };
}
