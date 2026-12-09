import './styles/main.css';
import { registerSW } from 'virtual:pwa-register';
import { mountHud } from './ui/hud.js';

// Prevent iOS rubber-band scrolling and double-tap zoom outside scrollable panels.
document.addEventListener('touchmove', (e) => {
  if (!e.target.closest('.scroll, .drawer__body, .modal__content')) e.preventDefault();
}, { passive: false });
let lastTouchEnd = 0;
document.addEventListener('touchend', (e) => {
  const now = Date.now();
  if (now - lastTouchEnd < 320 && !e.target.closest('input, select, textarea')) e.preventDefault();
  lastTouchEnd = now;
}, { passive: false });

// Mark standalone (home-screen) launches for styling tweaks.
if (window.navigator.standalone || window.matchMedia('(display-mode: standalone)').matches) {
  document.documentElement.classList.add('is-standalone');
}

const hud = mountHud(document.getElementById('app'));
if (import.meta.env.DEV) window.__kegHud = hud; // dev-only handle for automated UI checks

registerSW({ immediate: true });
