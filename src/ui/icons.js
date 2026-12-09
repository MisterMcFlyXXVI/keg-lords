// Inline SVG icon set: hand-drawn nautical silhouettes in antique brass, bone ivory and tarnished
// steel. Every pictogram in the UI comes from here (the app uses no emoji anywhere).
// icon(name) returns an <svg> string; iconImage(name) returns a loaded <img> for canvas drawing.

const BR = '#d4a84f', BRL = '#e8c87e', BRD = '#6e5212', IV = '#efe3c6', IVD = '#b9ad8a';
const ST = '#9aa7b2', STL = '#dfe6ea', STD = '#3a4044', WD = '#7a4e2a', WDD = '#2a1a0c', INK = '#1c130a';

const P = {
  // ───── weapons & combat ─────
  cutlass: `<path d="M11.5 21C18 17 24 11 27.8 3.4C26.8 11 21.4 18.2 13.4 23.6Z" fill="${ST}" stroke="${STD}" stroke-width=".9"/>
    <path d="M13 22.3C19 18.4 23.8 12.6 26.6 6.4" fill="none" stroke="${STL}" stroke-width=".7"/>
    <path d="M9 24.2L5.4 28" stroke="${WD}" stroke-width="3" stroke-linecap="round"/>
    <path d="M14.2 20.4C9.4 18.6 5.2 21.8 6.4 26.8" fill="none" stroke="${BR}" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M10.2 22.2L15 26.2" stroke="${BRL}" stroke-width="2.4" stroke-linecap="round"/>
    <circle cx="4.8" cy="28.4" r="1.7" fill="${BR}" stroke="${BRD}" stroke-width=".7"/>`,
  flintlock: `<path d="M3 26.5C3 21 7 16 11 14.2H14.5V18.2L11.2 19.2C9.2 21.2 8.2 24.2 8.7 27.4Z" fill="${WD}" stroke="${WDD}" stroke-width=".9"/>
    <path d="M9 14.2H24.5L23.4 16.8H10Z" fill="#5e3a1e"/>
    <rect x="11" y="11.2" width="16.2" height="3.4" rx="1" fill="${ST}" stroke="${STD}" stroke-width=".8"/>
    <path d="M27 10.2L30.2 9.2V16.4L27 15.4Z" fill="${STL}" stroke="${STD}" stroke-width=".8"/>
    <path d="M11.2 11.2L9.4 6.6L12.4 6L13.6 11.2Z" fill="${BR}" stroke="${BRD}" stroke-width=".7"/>
    <path d="M12 17.6Q13.6 21.4 16.2 18" fill="none" stroke="${BR}" stroke-width="1.4"/>
    <circle cx="4.6" cy="26.4" r="1.6" fill="${BR}" stroke="${BRD}" stroke-width=".6"/>`,
  longsight: `<path d="M1.6 20.6L9 17.2H13.2V20.4L8.2 22.2L2.8 24.6Z" fill="${WD}" stroke="${WDD}" stroke-width=".9"/>
    <rect x="12" y="16.6" width="18.6" height="2.4" fill="${ST}" stroke="${STD}" stroke-width=".7"/>
    <path d="M10 18.6H22.4V20.6H11Z" fill="#5e3a1e"/>
    <path d="M15 14.4V16.6M21 14.4V16.6" stroke="${BRD}" stroke-width="1.2"/>
    <rect x="12" y="11" width="12" height="3.4" rx="1.4" fill="${BR}" stroke="${BRD}" stroke-width=".8"/>
    <rect x="10.4" y="10.3" width="2.4" height="4.8" rx="1" fill="${BRL}" stroke="${BRD}" stroke-width=".7"/>
    <rect x="23" y="9.8" width="3.2" height="5.8" rx="1" fill="${BRL}" stroke="${BRD}" stroke-width=".7"/>
    <path d="M14 20.6Q15.6 23.8 17.6 20.6" fill="none" stroke="${BR}" stroke-width="1.2"/>`,
  blunderbuss: `<path d="M2 25.4C3 21 6 18 10 16.6H13.2V20.2L10 21.2C8 22.6 7 25.2 7.6 27.8Z" fill="${WD}" stroke="${WDD}" stroke-width=".9"/>
    <path d="M12 14.4H21.6L29.6 10.2V23.4L21.6 19.6H12Z" fill="${BR}" stroke="${BRD}" stroke-width=".9"/>
    <ellipse cx="29.6" cy="16.8" rx="1.3" ry="6.3" fill="#2a1c08"/>
    <path d="M16 14.4V19.6M19 14.4V19.6" stroke="${BRD}" stroke-width="1"/>
    <path d="M11 17H20V19.6H11Z" fill="#5e3a1e"/>
    <path d="M12.6 14.4L11 10.4L13.6 9.8L14.6 14.4Z" fill="${ST}" stroke="${STD}" stroke-width=".7"/>
    <path d="M14 21Q15.6 24.2 17.6 21" fill="none" stroke="${BR}" stroke-width="1.3"/>`,
  block: `<path d="M6 26.4Q13.6 14.4 27 4" fill="none" stroke="${ST}" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M26 26.4Q18.4 14.4 5 4" fill="none" stroke="${ST}" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M4.6 27.6L7.4 24.8M27.4 27.6L24.6 24.8" stroke="${BRL}" stroke-width="3" stroke-linecap="round"/>
    <circle cx="16" cy="18" r="8.6" fill="${BRD}" stroke="${INK}" stroke-width=".8"/>
    <circle cx="16" cy="18" r="6.7" fill="${BR}"/>
    <path d="M16 11.6V24.4M9.6 18H22.4" stroke="${BRD}" stroke-width=".8"/>
    <circle cx="16" cy="18" r="2.5" fill="${IV}" stroke="${BRD}" stroke-width=".8"/>`,
  crossed: `<path d="M6 27Q13.6 15 27.4 3.6" fill="none" stroke="${ST}" stroke-width="2.6" stroke-linecap="round"/>
    <path d="M26 27Q18.4 15 4.6 3.6" fill="none" stroke="${ST}" stroke-width="2.6" stroke-linecap="round"/>
    <path d="M9.2 21.8L5.2 25.8M22.8 21.8L26.8 25.8" stroke="${BR}" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M4.4 28.2L6.8 25.8M27.6 28.2L25.2 25.8" stroke="${WD}" stroke-width="3" stroke-linecap="round"/>`,
  grapple: `<path d="M16 3V20" stroke="${ST}" stroke-width="2.4"/>
    <path d="M16 20C10 20 7 16 7.6 11.6M16 20C22 20 25 16 24.4 11.6M16 20V26" fill="none" stroke="${ST}" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M7.6 11.6L5.4 13.6M24.4 11.6L26.6 13.6M16 26L14 28.4M16 26L18 28.4" stroke="${STD}" stroke-width="1.6" stroke-linecap="round"/>
    <circle cx="16" cy="4" r="2.2" fill="none" stroke="${BR}" stroke-width="1.6"/>
    <path d="M16 2C20 -1 25 3 29 1" fill="none" stroke="${IVD}" stroke-width="1.2" stroke-dasharray="2 1"/>`,
  keg: `<path d="M8 7Q6 16 8 25H24Q26 16 24 7Z" fill="${WD}" stroke="${WDD}" stroke-width=".9"/>
    <path d="M12 7.2Q10.8 16 12 24.8M16 7V25M20 7.2Q21.2 16 20 24.8" stroke="#5e3a1e" stroke-width=".8"/>
    <path d="M7.4 11H24.6M6.9 16H25.1M7.4 21H24.6" stroke="${BR}" stroke-width="1.6"/>
    <path d="M16 7C16 4 19 3 21 2" fill="none" stroke="${IVD}" stroke-width="1.2"/>
    <circle cx="21.6" cy="1.8" r="1.6" fill="#ff8a2a"/>`,
  chalice: `<path d="M8 4H24Q24 15 16 16.5Q8 15 8 4Z" fill="${BR}" stroke="${BRD}" stroke-width="1"/>
    <path d="M10.4 6Q11 12.6 16 14" fill="none" stroke="${BRL}" stroke-width="1"/>
    <path d="M14.6 16.4H17.4V23H14.6Z" fill="${BRD}"/>
    <path d="M9.6 27.6Q16 21.6 22.4 27.6Z" fill="${BR}" stroke="${BRD}" stroke-width="1"/>
    <circle cx="16" cy="9" r="1.8" fill="#b3261e"/>`,
  fog: `<path d="M3 10Q8 6.6 13 10T23 10 29.6 9M2.4 16.4Q7.6 13 12.6 16.4T22.6 16.4 29.6 15.6M4 22.8Q9 19.4 14 22.8T24 22.8 29 22" fill="none" stroke="${IV}" stroke-width="2" stroke-linecap="round" opacity=".9"/>`,
  distress: `<path d="M16 3.6C10.6 3.6 9 8.6 9 13.6V19.6L6 23.4H26L23 19.6V13.6C23 8.6 21.4 3.6 16 3.6Z" fill="${BR}" stroke="${BRD}" stroke-width="1"/>
    <path d="M12.4 6.6Q11 10 11.2 14" fill="none" stroke="${BRL}" stroke-width="1"/>
    <path d="M17.6 5.2L15.4 10.4L18 13L15.8 18" fill="none" stroke="#b3261e" stroke-width="1.4"/>
    <circle cx="16" cy="26" r="2.4" fill="${BRD}"/>
    <path d="M3 8L6 9.6M29 8L26 9.6M2.6 14H5.4M29.4 14H26.6" stroke="#e05a3a" stroke-width="1.4" stroke-linecap="round"/>`,
  port: `<path d="M27 21V17C27 11.6 22.6 9.6 17.6 9.6H10" fill="none" stroke="${BR}" stroke-width="3" stroke-linecap="round"/>
    <path d="M12 4.6L5 9.6L12 14.6Z" fill="${BRL}" stroke="${BRD}" stroke-width="1"/>
    <path d="M4 25.4H28" stroke="${IV}" stroke-width="1.4" stroke-dasharray="3 2"/>`,
  starboard: `<path d="M5 21V17C5 11.6 9.4 9.6 14.4 9.6H22" fill="none" stroke="${BR}" stroke-width="3" stroke-linecap="round"/>
    <path d="M20 4.6L27 9.6L20 14.6Z" fill="${BRL}" stroke="${BRD}" stroke-width="1"/>
    <path d="M4 25.4H28" stroke="${IV}" stroke-width="1.4" stroke-dasharray="3 2"/>`,
  drop: `<path d="M16 3V17" stroke="${BR}" stroke-width="3" stroke-linecap="round"/>
    <path d="M10 13.6L16 20.6L22 13.6Z" fill="${BRL}" stroke="${BRD}" stroke-width="1"/>
    <path d="M6 25.6Q11 22.4 16 25.6T26 25.6" fill="none" stroke="${IV}" stroke-width="2" stroke-linecap="round"/>`,

  // ───── HUD & logbook ─────
  scroll: `<path d="M8 6H24V25H8Z" fill="${IV}" stroke="${IVD}" stroke-width="1"/>
    <rect x="5.4" y="3.4" width="21.2" height="4" rx="2" fill="${WD}" stroke="${WDD}" stroke-width=".8"/>
    <rect x="5.4" y="24" width="21.2" height="4" rx="2" fill="${WD}" stroke="${WDD}" stroke-width=".8"/>
    <path d="M11 11.4H21M11 14.6H21M11 17.8H18" stroke="#6a4a2a" stroke-width="1.1"/>
    <circle cx="20" cy="20.6" r="2" fill="#9e1b16"/>`,
  storm: `<path d="M8 15.6Q3.6 15.6 3.6 11.6Q3.6 8 7.6 8Q8.6 3.6 13.6 3.6Q18 3.6 19.4 7Q20.6 6 22.6 6.6Q27.6 7.6 27.6 11.6Q27.6 15.6 23.6 15.6Z" fill="#5a6268" stroke="${STD}" stroke-width="1"/>
    <path d="M16.6 13.6L11.6 21.4H15.6L12.6 29L21 18.6H16.8L19.6 13.6Z" fill="${BRL}" stroke="${BRD}" stroke-width=".9"/>`,
  volcano: `<path d="M2.6 28L12 10.6H20L29.4 28Z" fill="#4a3a32" stroke="${INK}" stroke-width="1"/>
    <path d="M12 10.6L14 14.4L16 11.6L18 14.6L20 10.6" fill="#ff7a1a" stroke="#ffb347" stroke-width=".8"/>
    <path d="M15 14L13.4 20.6L15.6 22.6L14.6 27" fill="none" stroke="#ff5a14" stroke-width="1.4"/>
    <circle cx="13" cy="6" r="2.2" fill="#6a5e56"/><circle cx="18" cy="4.4" r="2.8" fill="#7a6e66"/><circle cx="22.6" cy="6.6" r="1.8" fill="#6a5e56"/>`,
  pointer: `<path d="M3 16L18 9.6V22.4Z" fill="${IVD}" stroke="${BRD}" stroke-width=".8"/>
    <path d="M18 9.6L29 16L18 22.4Z" fill="${BR}" stroke="${BRD}" stroke-width=".8"/>
    <circle cx="17" cy="16" r="2" fill="${BRL}" stroke="${BRD}" stroke-width=".7"/>`,
  notes: `<path d="M11 22.6V7L25 4V19.6" fill="none" stroke="${BR}" stroke-width="2"/>
    <path d="M11 7L25 4V8.4L11 11.4Z" fill="${BR}"/>
    <ellipse cx="8.2" cy="22.8" rx="3.6" ry="2.8" fill="${BRL}" stroke="${BRD}" stroke-width=".8" transform="rotate(-18 8.2 22.8)"/>
    <ellipse cx="22.2" cy="19.8" rx="3.6" ry="2.8" fill="${BRL}" stroke="${BRD}" stroke-width=".8" transform="rotate(-18 22.2 19.8)"/>`,
  play: `<path d="M9 5.4L26 16L9 26.6Z" fill="${BR}" stroke="${BRD}" stroke-width="1.2" stroke-linejoin="round"/>`,
  stop: `<rect x="7.6" y="7.6" width="16.8" height="16.8" rx="2" fill="${BR}" stroke="${BRD}" stroke-width="1.2"/>`,
  lock: `<path d="M10.4 14V10.4Q10.4 4.6 16 4.6Q21.6 4.6 21.6 10.4V14" fill="none" stroke="${ST}" stroke-width="2.6"/>
    <rect x="7" y="13.4" width="18" height="14" rx="2" fill="${BR}" stroke="${BRD}" stroke-width="1"/>
    <circle cx="16" cy="19" r="2" fill="${INK}"/><path d="M16 20V24" stroke="${INK}" stroke-width="1.6"/>`,
  coins: `<ellipse cx="12" cy="23.6" rx="8" ry="3" fill="${BRD}"/><rect x="4" y="18" width="16" height="5.6" fill="${BR}"/>
    <ellipse cx="12" cy="18" rx="8" ry="3" fill="${BRL}" stroke="${BRD}" stroke-width=".8"/>
    <ellipse cx="20.6" cy="14" rx="7.4" ry="2.8" fill="${BRD}"/><rect x="13.2" y="8.6" width="14.8" height="5.4" fill="${BR}"/>
    <ellipse cx="20.6" cy="8.6" rx="7.4" ry="2.8" fill="${BRL}" stroke="${BRD}" stroke-width=".8"/>
    <path d="M18.6 8.6H22.6" stroke="${BRD}" stroke-width="1"/>`,
  hammer: `<path d="M17.4 12.4L6 27" stroke="${WD}" stroke-width="3.4" stroke-linecap="round"/>
    <path d="M10.6 9.6L17.6 3.6L26.6 12.6L22.6 16.6L18.6 12.6L15.6 15.4Z" fill="${ST}" stroke="${STD}" stroke-width="1"/>`,
  skull: `<path d="M4 26L28 6M4 6L28 26" stroke="${IVD}" stroke-width="3" stroke-linecap="round"/>
    <path d="M16 4.4C10 4.4 7.4 8.6 7.4 13C7.4 16.4 9.6 18 10.6 19V22.4H21.4V19C22.4 18 24.6 16.4 24.6 13C24.6 8.6 22 4.4 16 4.4Z" fill="${IV}" stroke="${INK}" stroke-width="1"/>
    <circle cx="12.6" cy="13" r="2.4" fill="${INK}"/><circle cx="19.4" cy="13" r="2.4" fill="${INK}"/>
    <path d="M16 15.4L14.8 18H17.2Z" fill="${INK}"/><path d="M13.4 22.4V20.4M16 22.4V20.4M18.6 22.4V20.4" stroke="${INK}" stroke-width=".9"/>`,
  ring: `<circle cx="16" cy="16" r="11.6" fill="none" stroke="${IV}" stroke-width="6"/>
    <path d="M16 4.4A11.6 11.6 0 0 1 24.2 7.8M27.6 16A11.6 11.6 0 0 1 24.2 24.2M16 27.6A11.6 11.6 0 0 1 7.8 24.2M4.4 16A11.6 11.6 0 0 1 7.8 7.8" fill="none" stroke="#b3261e" stroke-width="6"/>
    <circle cx="16" cy="16" r="14.6" fill="none" stroke="${IVD}" stroke-width=".8" stroke-dasharray="2 2"/>`,
  plank: `<path d="M3 12.6L27.6 7.4L29 13.6L4.4 18.8Z" fill="${WD}" stroke="${WDD}" stroke-width=".9"/>
    <path d="M6 15L26 10.8" stroke="#5e3a1e" stroke-width=".8"/>
    <path d="M7 21L29.4 16.6L30 21.4L7.6 25.8Z" fill="#8e6238" stroke="${WDD}" stroke-width=".9"/>
    <circle cx="7.4" cy="15" r="1.1" fill="${ST}"/><circle cx="25.4" cy="11.2" r="1.1" fill="${ST}"/><circle cx="10.4" cy="22.6" r="1.1" fill="${ST}"/><circle cx="27" cy="19" r="1.1" fill="${ST}"/>`,
  anchor: `<circle cx="16" cy="5.6" r="2.6" fill="none" stroke="${ST}" stroke-width="2"/>
    <path d="M16 8.2V27M10.6 12.6H21.4" stroke="${ST}" stroke-width="2.6" stroke-linecap="round"/>
    <path d="M5 18.6Q6 26.4 16 27Q26 26.4 27 18.6" fill="none" stroke="${ST}" stroke-width="2.6" stroke-linecap="round"/>
    <path d="M3 20.6L5 17.4L7.6 20M29 20.6L27 17.4L24.4 20" fill="none" stroke="${STD}" stroke-width="1.8" stroke-linejoin="round"/>`,
  flag: `<path d="M7 3V29" stroke="${WD}" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M8 4.6H26L21.6 9.6L26 14.6H8Z" fill="#b3261e" stroke="#5a120e" stroke-width=".9"/>
    <circle cx="7" cy="3" r="1.6" fill="${BR}"/>`,
  flare: `<path d="M16 2L18 12L27 7L20.4 14.4L30 16L20.4 17.6L27 25L18 20L16 30L14 20L5 25L11.6 17.6L2 16L11.6 14.4L5 7L14 12Z" fill="#ff9a3a" stroke="#b3261e" stroke-width=".8"/>
    <circle cx="16" cy="16" r="3.6" fill="#fff3c0"/>`,
  tankard: `<path d="M6 9H21V26.4Q21 28 19.4 28H7.6Q6 28 6 26.4Z" fill="${WD}" stroke="${WDD}" stroke-width="1"/>
    <path d="M6 13H21M6 23H21" stroke="${BR}" stroke-width="1.6"/>
    <path d="M21 12.6H24.4Q27 12.6 27 15.4V19.6Q27 22.4 24.4 22.4H21" fill="none" stroke="${WD}" stroke-width="2.4"/>
    <path d="M5 9.6Q5 4.4 9.6 5.6Q11.4 2.6 14.6 4.4Q18.4 2.6 20 5.6Q23 5.6 22 9.6Z" fill="${IV}" stroke="${IVD}" stroke-width=".8"/>`,
  door: `<path d="M7 29V12Q7 3.6 16 3.6Q25 3.6 25 12V29Z" fill="${WD}" stroke="${WDD}" stroke-width="1"/>
    <path d="M12 6.6V29M16 3.8V29M20 6.6V29" stroke="#5e3a1e" stroke-width=".9"/>
    <path d="M7.4 12.4H24.6M7.4 22.4H24.6" stroke="${ST}" stroke-width="1.6"/>
    <circle cx="21.4" cy="17.6" r="1.4" fill="${BR}"/><path d="M4 29H28" stroke="${IVD}" stroke-width="1.4"/>`,
  jolly: `<path d="M6 3V29" stroke="${WD}" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M7 4.6H28V19.6H7Z" fill="#1a1410" stroke="${INK}" stroke-width=".8"/>
    <path d="M17.6 7.4C14.6 7.4 13.4 9.4 13.4 11.4C13.4 13 14.4 13.8 15 14.4V15.8H20.2V14.4C20.8 13.8 21.8 13 21.8 11.4C21.8 9.4 20.6 7.4 17.6 7.4Z" fill="${IV}"/>
    <circle cx="16" cy="11.4" r="1.1" fill="#1a1410"/><circle cx="19.2" cy="11.4" r="1.1" fill="#1a1410"/>
    <path d="M11 17.6L24.2 14.6M11 14.6L24.2 17.6" stroke="${IV}" stroke-width="1.2"/>`,
  fin: `<path d="M8 22Q12 15 14 4Q21 12 24.6 22Z" fill="#5a6c78" stroke="#22303a" stroke-width="1"/>
    <path d="M14 4Q16 13 13 22" fill="none" stroke="#8a9ca8" stroke-width=".9"/>
    <path d="M2 22.4Q6 19.6 10 22.4T18 22.4 26 22.4 30 21.6M4 27.4Q8 24.6 12 27.4T20 27.4 28 27.4" fill="none" stroke="#7ad0e0" stroke-width="1.8" stroke-linecap="round"/>`,
  isle: `<path d="M2 25.6Q16 14.6 30 25.6Z" fill="#e8d49a" stroke="#8a6a3a" stroke-width="1"/>
    <path d="M15 22Q16 13 13.6 8" fill="none" stroke="${WD}" stroke-width="2"/>
    <path d="M13.6 8Q8 5.6 4.6 9.6M13.6 8Q19 4.6 23 8.4M13.6 8Q12 3 8.4 2.6M13.6 8Q18.6 9.6 19.6 14" fill="none" stroke="#3e8a3e" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M1 28.6Q5 26.4 9 28.6T17 28.6 25 28.6 31 28" fill="none" stroke="#7ad0e0" stroke-width="1.6" stroke-linecap="round"/>`,
  fort: `<path d="M8 29V9H24V29Z" fill="#8f887a" stroke="#3a3632" stroke-width="1"/>
    <path d="M7 9V4.6H10.4V7H13.6V4.6H18.4V7H21.6V4.6H25V9Z" fill="#a69a84" stroke="#3a3632" stroke-width="1"/>
    <path d="M13 29V22Q13 18.6 16 18.6Q19 18.6 19 22V29Z" fill="#2a2018"/>
    <rect x="11" y="12" width="2.4" height="3.6" fill="#2a2018"/><rect x="18.6" y="12" width="2.4" height="3.6" fill="#2a2018"/>
    <path d="M16 4.6V1M16 1.2H21.4L19.6 2.6L21.4 4H16" fill="#b3261e" stroke="#5a120e" stroke-width=".6"/>`,
  close: `<path d="M8 8L24 24M24 8L8 24" stroke="${STD}" stroke-width="5" stroke-linecap="round"/>
    <path d="M8 8L24 24M24 8L8 24" stroke="${STL}" stroke-width="2.6" stroke-linecap="round"/>`,
  ship: `<path d="M3 20H29L25.6 26.4H7.6Z" fill="${WD}" stroke="${WDD}" stroke-width="1"/>
    <path d="M3.6 21.6H28.4" stroke="${BR}" stroke-width="1"/>
    <path d="M16 3V20" stroke="${WDD}" stroke-width="1.6"/>
    <path d="M16.8 4Q25.4 10 24.6 18.4H16.8Z" fill="${IV}" stroke="${IVD}" stroke-width=".8"/>
    <path d="M15.2 6.4Q9 11.4 9.4 18.4H15.2Z" fill="${IV}" stroke="${IVD}" stroke-width=".8"/>
    <path d="M16 3L21 4.4L16 5.6" fill="#b3261e"/>`,

  // ───── landmark pictograms (map sketch) ─────
  peak: `<path d="M2 27L12 9L16 15L20 7L30 27Z" fill="#8f887a" stroke="${INK}" stroke-width="1"/>
    <path d="M10.4 12L12 9L13.8 11.8L12.4 13.4ZM18.2 10.4L20 7L22 11L20.4 12.4Z" fill="${IV}"/>`,
  palm: `<path d="M16.6 28Q17.6 18 14.6 10" fill="none" stroke="${WD}" stroke-width="2.4"/>
    <path d="M14.6 10Q8.6 7.4 4.6 11.6M14.6 10Q20.4 6.4 25.4 10.4M14.6 10Q13 4.4 8.6 3.4M14.6 10Q20 11.6 21.4 16.6M14.6 10Q10 12 8.6 16.6" fill="none" stroke="#3e8a3e" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M10 28H24" stroke="#c9b07a" stroke-width="2"/>`,
  boulder: `<path d="M3 26L6 16L12 10L21 9.6L27.6 15L29 26Z" fill="#7a7468" stroke="${INK}" stroke-width="1"/>
    <path d="M12 10L14 18L6 16M14 18L21 9.6M14 18L22 26M14 18L27.6 15" fill="none" stroke="#4c4844" stroke-width=".9"/>
    <path d="M7 15Q10 12.6 12 12" fill="none" stroke="#5d8c48" stroke-width="1.6"/>`,
  cave: `<path d="M2 28Q4 8 16 6Q28 8 30 28Z" fill="#7a6e5e" stroke="${INK}" stroke-width="1"/>
    <path d="M9 28Q9.6 15 16 14Q22.4 15 23 28Z" fill="#120e0a"/>`,
  water: `<path d="M16 3Q24 14 24 19.6Q24 27.6 16 27.6Q8 27.6 8 19.6Q8 14 16 3Z" fill="#7ad0e0" stroke="#1d5a6a" stroke-width="1"/>
    <path d="M12 19.6Q12 24 16 24.4" fill="none" stroke="${STL}" stroke-width="1.4"/>`,
  waves: `<path d="M2 11Q6 7.6 10 11T18 11 26 11 30 10.4M2 17.6Q6 14.2 10 17.6T18 17.6 26 17.6 30 17M2 24.2Q6 20.8 10 24.2T18 24.2 26 24.2 30 23.6" fill="none" stroke="#2a8aa0" stroke-width="2.2" stroke-linecap="round"/>`,
  ruins: `<path d="M3 28H29" stroke="${INK}" stroke-width="1.6"/>
    <rect x="5" y="10" width="4.6" height="18" fill="#a69a84" stroke="${INK}" stroke-width=".9"/>
    <path d="M13.6 28V14.6L18.4 12.6V28Z" fill="#a69a84" stroke="${INK}" stroke-width=".9"/>
    <rect x="22.4" y="18" width="4.6" height="10" fill="#a69a84" stroke="${INK}" stroke-width=".9"/>
    <path d="M3.6 10H11V7.4H3.6Z" fill="#8f887a" stroke="${INK}" stroke-width=".9"/>`,
  tower: `<path d="M10.6 29L12 9H20L21.4 29Z" fill="#a69a84" stroke="${INK}" stroke-width="1"/>
    <path d="M9.6 9V5H12V6.6H14.6V5H17.4V6.6H20V5H22.4V9Z" fill="#8f887a" stroke="${INK}" stroke-width="1"/>
    <rect x="14.6" y="12" width="2.8" height="4" fill="#ffd27a"/><path d="M14.4 29V24Q16 21.6 17.6 24V29Z" fill="#2a2018"/>`,
  lantern: `<path d="M15 12V29" stroke="${WDD}" stroke-width="2"/>
    <path d="M10.6 6H21.4L20 4H12Z" fill="${BRD}"/><rect x="11.4" y="6" width="9.2" height="8.6" rx="1" fill="#ffd27a" stroke="${BRD}" stroke-width="1.2"/>
    <path d="M16 6V14.6" stroke="${BRD}" stroke-width=".8"/><circle cx="16" cy="10.4" r="5.6" fill="#ffb347" opacity=".35"/>`,
  statue: `<rect x="9" y="24" width="14" height="5" fill="#8f887a" stroke="${INK}" stroke-width=".9"/>
    <path d="M12 24L13 14Q11 11 13 7.6Q16 4.6 19 7.6Q21 11 19 14L20 24Z" fill="#6a9a9a" stroke="#2a4a4a" stroke-width="1"/>
    <path d="M19.6 13L25 8" stroke="${BR}" stroke-width="1.4"/>`,
  arch: `<path d="M3 29V14Q3 3.6 16 3.6Q29 3.6 29 14V29H23.6V15Q23.6 9 16 9Q8.4 9 8.4 15V29Z" fill="#a69a84" stroke="${INK}" stroke-width="1"/>
    <path d="M1 28.6Q4 26.6 7 28.6M25 28.6Q28 26.6 31 28.6" fill="none" stroke="#2a8aa0" stroke-width="1.6"/>`,
  scales: `<path d="M16 4V27M9 27H23M5 8.6H27" stroke="${BRD}" stroke-width="1.8" stroke-linecap="round"/>
    <path d="M5 8.6L2 17H8ZM27 8.6L24 17H30Z" fill="none" stroke="${BRD}" stroke-width="1"/>
    <path d="M1.4 17Q5 21.6 8.6 17ZM23.4 17Q27 21.6 30.6 17Z" fill="${BR}" stroke="${BRD}" stroke-width=".8"/>`,
  crate: `<path d="M4 9L16 4.6L28 9V23.4L16 28L4 23.4Z" fill="${WD}" stroke="${WDD}" stroke-width="1"/>
    <path d="M4 9L16 13.4L28 9M16 13.4V28" fill="none" stroke="#5e3a1e" stroke-width="1.2"/>
    <path d="M4 23.4L16 18.8L28 23.4" fill="none" stroke="#5e3a1e" stroke-width=".9"/>
    <path d="M7 11.6L13 14.4M25 11.6L19 14.4" stroke="${BR}" stroke-width="1.4"/>`,
  bottle: `<path d="M13.4 11V6.6H18.6V11" fill="none" stroke="${STD}" stroke-width="1.4"/>
    <path d="M12 6.6H20V4.2H12Z" fill="${WD}" stroke="${WDD}" stroke-width=".7"/>
    <path d="M12.6 11Q9.4 13 9.4 16.6V24Q9.4 27.4 16 27.4Q22.6 27.4 22.6 24V16.6Q22.6 13 19.4 11Z" fill="${ST}" stroke="${STD}" stroke-width="1"/>
    <path d="M12.2 17Q16 18.8 19.8 17V24Q19.8 25.6 16 25.6Q12.2 25.6 12.2 24Z" fill="${IV}" opacity=".9"/>
    <path d="M16 18.8V24" stroke="${BRD}" stroke-width=".7"/>`,
  fang: `<path d="M9.4 5.4Q13 15 15 27.6Q17.6 16 21.4 5.4Q16 8.6 9.4 5.4Z" fill="${IV}" stroke="${IVD}" stroke-width="1"/>
    <path d="M12 8.6Q14.6 16.4 15.4 23.6" fill="none" stroke="${IVD}" stroke-width=".8"/>
    <path d="M8.4 4.4Q16 8.6 23 4.4" fill="none" stroke="${BR}" stroke-width="1.6" stroke-linecap="round"/>`,
  chart: `<path d="M3.4 8.6L11.4 5L20.6 8.6L28.6 5V23.4L20.6 27L11.4 23.4L3.4 27Z" fill="${IV}" stroke="${IVD}" stroke-width="1.1" stroke-linejoin="round"/>
    <path d="M11.4 5V23.4M20.6 8.6V27" stroke="${ST}" stroke-width=".9" stroke-dasharray="2 2"/>
    <path d="M16 10.6L17.6 14.6L21.8 15.4L17.6 16.2L16 20.2L14.4 16.2L10.2 15.4L14.4 14.6Z" fill="${BR}" stroke="${BRD}" stroke-width=".6"/>`,
  helm: `<circle cx="16" cy="16" r="11.4" fill="none" stroke="${WD}" stroke-width="2.6"/>
    <circle cx="16" cy="16" r="3.6" fill="${BR}" stroke="${BRD}" stroke-width="1"/>
    <path d="M16 4.6V11.2M16 20.8V27.4M4.6 16H11.2M20.8 16H27.4M8 8L12.6 12.6M23.4 23.4L19.4 19.4M24 8L19.4 12.6M8.6 23.4L12.6 19.4" stroke="${BR}" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M16 1.6V4.6M16 27.4V30.4M1.6 16H4.6M27.4 16H30.4" stroke="${WD}" stroke-width="2.4" stroke-linecap="round"/>`,
  crew: `<path d="M6.6 3.6V29" stroke="${WD}" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M7.4 4.6H27.4V18.4H7.4Z" fill="#1a1410" stroke="${INK}" stroke-width=".8"/>
    <path d="M17.2 7C14.4 7 13.2 8.8 13.2 10.6C13.2 12 14.2 12.8 14.8 13.4V14.6H19.6V13.4C20.2 12.8 21.2 12 21.2 10.6C21.2 8.8 20 7 17.2 7Z" fill="${IV}"/>
    <circle cx="15.6" cy="10.6" r="1" fill="#1a1410"/><circle cx="18.8" cy="10.6" r="1" fill="#1a1410"/>
    <path d="M11 16.6L23.6 13.8M11 13.8L23.6 16.6" stroke="${IV}" stroke-width="1.1"/>
    <circle cx="6.6" cy="3" r="1.5" fill="${BR}"/>`,
  petDog: `<path d="M4.6 12.4L3.4 6.2L8.2 9.4H23.8L28.6 6.2L27.4 12.4" fill="${WD}" stroke="${WDD}" stroke-width="1" stroke-linejoin="round"/>
    <path d="M8.6 9.4Q8 18 10.6 24.4Q8.4 27 9.4 29H13.4L16 25.4H20.6" fill="none" stroke="${WDD}" stroke-width="1"/>
    <path d="M8.6 9.4Q16 6.6 23.4 9.4V18Q23.4 24.6 16 28.6Q8.6 24.6 8.6 18Z" fill="${IV}" stroke="${IVD}" stroke-width="1"/>
    <circle cx="13.2" cy="15.4" r="1.2" fill="${INK}"/><circle cx="19.2" cy="15.4" r="1.2" fill="${INK}"/>
    <path d="M14.4 20.6H18" stroke="${INK}" stroke-width="1.1"/><path d="M16 20.6V22.8" stroke="${INK}" stroke-width="1"/>`,
  petCat: `<path d="M8.6 12.6L7.4 4.6L13 8.6H19L24.6 4.6L23.4 12.6" fill="${STD}" stroke="${INK}" stroke-width="1" stroke-linejoin="round"/>
    <path d="M9 12.2Q16 8.6 23 12.2Q24.6 22 16 27.6Q7.4 22 9 12.2Z" fill="${ST}" stroke="${STD}" stroke-width="1"/>
    <path d="M9.6 20.6L3.6 19.4M24 20.2L29.4 18.6" stroke="${ST}" stroke-width="1.4" stroke-linecap="round"/>
    <path d="M12.6 15.4H15M17 15.4H19.4M13.4 20.4H18.6" stroke="${INK}" stroke-width="1.1"/>
    <path d="M16 17.2L15 18.6H17Z" fill="${INK}"/>`,
  petParrot: `<path d="M12.4 27.4Q8 22.6 9 15.4Q10 5.4 18.6 4.6Q27 5.4 26.6 14.6Q26.4 21.4 20.6 25Z" fill="${ST}" stroke="${STD}" stroke-width="1"/>
    <path d="M20.4 9.6Q25.6 11.6 25.2 18" fill="none" stroke="${STL}" stroke-width="1.2"/>
    <path d="M12.6 27.4L11.4 30M18 26.6L18.6 30" stroke="${BRD}" stroke-width="1.4" stroke-linecap="round"/>
    <path d="M20.4 9.4Q25 9 26.6 6.6Q23.4 5 21.4 6.6Z" fill="${BR}" stroke="${BRD}" stroke-width=".8"/>
    <circle cx="22.6" cy="8.6" r="1" fill="${INK}"/>`,
  petMonkey: `<path d="M9 10.4Q9 4.6 16 4.6Q23 4.6 23 10.4" fill="none" stroke="${WD}" stroke-width="2.4"/>
    <circle cx="16" cy="16.6" r="8.6" fill="${WD}" stroke="${WDD}" stroke-width="1"/>
    <circle cx="16" cy="18.2" r="5.4" fill="${IV}" stroke="${IVD}" stroke-width=".8"/>
    <path d="M9.6 9.4Q5.4 12 7 16.4M22.4 9.4Q26.6 12 25 16.4" fill="none" stroke="${WD}" stroke-width="2.2" stroke-linecap="round"/>
    <circle cx="13.8" cy="15.6" r="1.1" fill="${INK}"/><circle cx="18.2" cy="15.6" r="1.1" fill="${INK}"/>
    <path d="M13.4 20.6Q16 22.6 18.6 20.6" fill="none" stroke="${INK}" stroke-width="1"/>`,
  petFox: `<path d="M6.4 12.6L7.6 3.6L13.4 8.6H18.6L24.4 3.6L25.6 12.6" fill="${ST}" stroke="${STD}" stroke-width="1" stroke-linejoin="round"/>
    <path d="M7.4 12Q16 8 24.6 12Q26 22.4 16 29Q6 22.4 7.4 12Z" fill="#c8743a" stroke="#5a2c10" stroke-width="1"/>
    <path d="M16 18.6Q12.6 16 10 18.4Q12 22.4 16 27.4Q20 22.4 22 18.4Q19.4 16 16 18.6Z" fill="${IV}"/>
    <circle cx="12.6" cy="14" r="1.1" fill="${INK}"/><circle cx="19.4" cy="14" r="1.1" fill="${INK}"/>
    <path d="M14.8 20.6H17.2L16 22.4Z" fill="${INK}"/>`,
  wreck: `<path d="M3 22L27 17.6L29 22.4L6 27Z" fill="${WD}" stroke="${WDD}" stroke-width="1"/>
    <path d="M14 20.4L19 4" stroke="${WDD}" stroke-width="1.8"/>
    <path d="M18.4 6L24.6 9.6L17.2 11.4" fill="${IVD}" stroke="${WDD}" stroke-width=".7"/>
    <path d="M8 22.6V25.6M12 21.8V25M23 19.6V22.4" stroke="#5e3a1e" stroke-width="1"/>`,
};

/** Landmark type -> pictogram (map sketch and shore labels). */
export const LANDMARK_ICON = {
  peak: 'peak', palm: 'palm', palm_grove: 'palm', boulder: 'boulder', wreck_mast: 'wreck', dock: 'anchor', harbor: 'anchor',
  cave: 'cave', smuggler_cave: 'cave', skull_rock: 'skull', giant_skull: 'skull', waterfall: 'water', geyser: 'water',
  lagoon: 'waves', tidepool: 'waves', ruins: 'ruins', lookout: 'tower', lantern_tower: 'tower', lantern_post: 'lantern',
  shipwreck_debris: 'wreck', beached_galleon: 'wreck', mer_statue: 'statue', memorial_statue: 'statue', caldera: 'volcano',
  lava_flow: 'volcano', ash_field: 'volcano', sea_arch: 'arch', stone_arch: 'arch', tavern: 'tankard', merchant_stall: 'scales',
  fort_battlement: 'fort', ruined_battlement: 'ruins', skull_tower: 'tower', collapsed_tower: 'ruins', shrine_entrance: 'arch',
  treasury_door: 'door', sea_spire: 'peak', sky_bridge: 'arch', arena_arch: 'arch', dark_fortress: 'fort', chalice_beacon: 'chalice',
  giant_ribcage: 'skull', fallen_lantern: 'lantern', canyon: 'peak', hollow: 'cave', rope_bridge: 'plank', shipwright: 'hammer',
};

/** Logbook entry kind -> icon. */
export const LOG_ICON = {
  sale: 'coins', upgrade: 'hammer', sunk: 'skull', distress: 'distress', rescue: 'ring', patched: 'plank', board: 'anchor',
  event_clear: 'crossed', salvage: 'grapple', savior: 'ring', emissary: 'flag', flare: 'flare', lightning: 'storm', join: 'tankard',
  leave: 'door', guild: 'jolly', encounter: 'crossed', legendary: 'fin', landfall: 'isle', siege: 'fort', keg_drop: 'keg',
};

/** Loot category -> icon. */
export const CATEGORY_ICON = {
  chest: 'coins', skull: 'skull', trade_good: 'crate', fish: 'fin', trophy: 'fang',
  curio: 'bottle', keg: 'keg', cursed: 'chalice',
};

/** Pet species -> icon. */
export const PET_ICON = { dog: 'petDog', cat: 'petCat', parrot: 'petParrot', monkey: 'petMonkey', fox: 'petFox' };

export const hasIcon = (name) => !!P[name];

/** Inline SVG markup for an icon. */
export function icon(name, { cls = '', title = '' } = {}) {
  const body = P[name] || P.pointer;
  return `<svg class="ico ${cls}" viewBox="0 0 32 32" width="1em" height="1em" ${title ? `role="img" aria-label="${title}"` : 'aria-hidden="true"'} focusable="false">${body}</svg>`;
}

const imgCache = new Map();
/** A decoded <img> of the icon, for drawing onto canvases. */
export function iconImage(name) {
  if (imgCache.has(name)) return imgCache.get(name);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="64" height="64">${P[name] || P.pointer}</svg>`;
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  const p = img.decode ? img.decode().then(() => img).catch(() => img) : Promise.resolve(img);
  imgCache.set(name, p);
  return p;
}
