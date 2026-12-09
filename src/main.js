import './styles/main.css';
import { registerSW } from 'virtual:pwa-register';
import { mountHud } from './ui/hud.js';
import { installAudioUnlock } from './engine/sfx.js';

// Prevent iOS rubber-band scrolling and double-tap zoom outside scrollable panels.
document.addEventListener('touchmove', (e) => {
  if (!e.target.closest('.scroll, .drawer__body, .modal__content')) e.preventDefault();
}, { passive: false });
let lastTouchEnd = 0;
document.addEventListener('touchend', (e) => {
  const now = Date.now();
  if (now - lastTouchEnd < 320 && !e.target.closest('input, select, textarea, .shore, .battle-bar')) e.preventDefault();
  lastTouchEnd = now;
}, { passive: false });

// Mark standalone (home-screen) launches for styling tweaks.
if (window.navigator.standalone || window.matchMedia('(display-mode: standalone)').matches) {
  document.documentElement.classList.add('is-standalone');
}

installAudioUnlock(); // iOS: audio starts on the first tap and respects the silent switch
const hud = mountHud(document.getElementById('app'));
if (import.meta.env.DEV) {
  // dev-only handles for automated UI checks
  window.__kegHud = hud;
  import('./engine/combatEngine.js').then((m) => (window.__kegCombat = m));
  import('./core/voyageEngine.js').then((m) => (window.__kegVoyage = m));
  import('./core/state.js').then((m) => (window.__kegState = m));
}

registerSW({ immediate: true });
