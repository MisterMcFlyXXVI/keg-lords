import './style.css';
import { loadState, subscribe, getState, update } from './core/state.js';
import { advanceVoyage } from './core/voyageEngine.js';
import { createChart } from './ui/chartCanvas.js';
import { initHud } from './ui/hud.js';

// Restore the save and replay anything that happened while Safari was closed.
loadState();
update((s) => advanceVoyage(s, Date.now()));

let hud;
const chart = createChart(document.getElementById('chart'), {
  onInspect: (loc) => hud?.onInspect(loc),
  onWaypointsChange: (wps) => hud?.onWaypointsChange(wps),
});
hud = initHud({ chart });
subscribe(() => hud.onStateChange());
hud.start();

setInterval(() => hud.tick(), 1000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') hud.tick();
});

// Expose for debugging in Safari Web Inspector.
window.__kegLords = { getState, chart };
