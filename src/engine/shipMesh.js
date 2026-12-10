// Procedural low-poly ships (Sloop, Brigantine, Galleon) with four independent cosmetic slots:
//   hull          -> hull planking palette
//   deck_fittings -> rails, wheel, capstan, cannons, lantern posts
//   sails         -> 256×256 CanvasTexture sails with a procedural emblem + emissary flag
//   figurehead    -> 3D figurehead geometry type
// plus ship-name nameplate, lantern flames, perched pet, physical deck cargo (kegs, chests,
// weeping/embering cursed chests), the below-deck galley stove, hull breaches and bilge water.
//
// Local space: bow points to -z, +y up, waterline at y = 0.

import * as THREE from 'three';
import {
  mat, glow, box, cyl, cone, ball, mesh, colorFaces, canvasTexture,
} from './lowpoly.js';
import { buildPet } from './petMesh.js';
import { paintSail, paintCrestDisc, BESPOKE_IDS } from './shipCrests.js';
import { paintHull, HULL_SPEC } from './shipHull.js';
import { FIGUREHEADS } from './shipFigureheads.js';
import { buildShipFx } from './shipFx.js';

const HULL_METAL = { gold: 0.9, brass: 0.8, iron: 0.7, obsidian: 0.9, silver: 0.95, bone: 0.0, wood: 0.05 };
let softGlowTex = null;
const SOFT_GLOW = () => {
  if (!softGlowTex) {
    softGlowTex = canvasTexture(64, 64, (g, w) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, w, w); });
    softGlowTex.magFilter = THREE.LinearFilter; softGlowTex.userData.keep = true;
  }
  return softGlowTex;
};

export const SHIP_DIMS = {
  sloop: { L: 34, W: 10, deck: 3, depth: 5, masts: [{ z: -3, h: 30 }], nest: 0 },
  brigantine: { L: 46, W: 13, deck: 3.5, depth: 6, masts: [{ z: -9, h: 34 }, { z: 7, h: 30 }], nest: 0 },
  galleon: { L: 62, W: 17, deck: 4.5, depth: 7, masts: [{ z: -17, h: 40 }, { z: 0, h: 46 }, { z: 16, h: 36 }], nest: 1 },
};

const WOOD = '#8a6440';
const DARK_WOOD = '#4a2e18';
const IRON = '#2c2a28';

// ───────────────────────────── Sail emblems (canvas) ─────────────────────────────

function star(ctx, cx, cy, n, r0, r1, rot = -Math.PI / 2) {
  ctx.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 ? r1 : r0, a = rot + (i / (n * 2)) * Math.PI * 2;
    ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  ctx.closePath();
}
function skull(ctx, cx, cy, s, fill, eyes) {
  ctx.fillStyle = fill;
  ctx.beginPath(); ctx.arc(cx, cy, s, Math.PI, 0); ctx.lineTo(cx + s * 0.7, cy + s * 0.9); ctx.lineTo(cx - s * 0.7, cy + s * 0.9); ctx.closePath(); ctx.fill();
  ctx.fillStyle = eyes;
  ctx.beginPath(); ctx.arc(cx - s * 0.4, cy + s * 0.05, s * 0.25, 0, 7); ctx.arc(cx + s * 0.4, cy + s * 0.05, s * 0.25, 0, 7); ctx.fill();
  ctx.fillRect(cx - s * 0.08, cy + s * 0.35, s * 0.16, s * 0.25);
}
function bone(ctx, x0, y0, x1, y1, w, fill) {
  ctx.strokeStyle = fill; ctx.lineWidth = w; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  ctx.fillStyle = fill;
  for (const [x, y] of [[x0, y0], [x1, y1]]) { ctx.beginPath(); ctx.arc(x, y, w * 0.9, 0, 7); ctx.fill(); }
}

/** Draw emblem `id` centred in an S×S canvas. pal = set palette. */
export function drawEmblem(ctx, id, pal, S = 256) {
  const c = S / 2, P = pal.primaryHex, T = pal.trimHex, G = pal.glowHex;
  ctx.save();
  ctx.lineJoin = 'round';
  switch (id) {
    case 'stripes':
      for (let i = 0; i < 6; i++) if (i % 2) { ctx.fillStyle = P; ctx.globalAlpha = 0.8; ctx.fillRect(0, (i * S) / 6, S, S / 6); }
      break;
    case 'keg_crown':
      ctx.fillStyle = P; ctx.beginPath(); ctx.ellipse(c, c + 18, 46, 58, 0, 0, 7); ctx.fill();
      ctx.strokeStyle = T; ctx.lineWidth = 8; for (const y of [c - 10, c + 46]) { ctx.beginPath(); ctx.moveTo(c - 44, y); ctx.lineTo(c + 44, y); ctx.stroke(); }
      ctx.fillStyle = T; ctx.beginPath(); ctx.moveTo(c - 44, c - 44); ctx.lineTo(c - 50, c - 84); ctx.lineTo(c - 22, c - 62); ctx.lineTo(c, c - 92); ctx.lineTo(c + 22, c - 62); ctx.lineTo(c + 50, c - 84); ctx.lineTo(c + 44, c - 44); ctx.closePath(); ctx.fill();
      break;
    case 'anchor':
      ctx.strokeStyle = P; ctx.lineWidth = 14; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(c, c - 62, 14, 0, 7); ctx.moveTo(c, c - 48); ctx.lineTo(c, c + 64); ctx.moveTo(c - 40, c - 26); ctx.lineTo(c + 40, c - 26);
      ctx.moveTo(c - 66, c + 22); ctx.quadraticCurveTo(c - 58, c + 72, c, c + 66); ctx.quadraticCurveTo(c + 58, c + 72, c + 66, c + 22); ctx.stroke();
      break;
    case 'compass_star':
      ctx.fillStyle = P; star(ctx, c, c, 4, 92, 18); ctx.fill();
      ctx.fillStyle = T; star(ctx, c, c, 4, 60, 14, -Math.PI / 4); ctx.fill();
      ctx.strokeStyle = P; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(c, c, 70, 0, 7); ctx.stroke();
      break;
    case 'crown':
      ctx.fillStyle = T; ctx.strokeStyle = P; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(c - 70, c + 40); ctx.lineTo(c - 80, c - 40); ctx.lineTo(c - 36, c); ctx.lineTo(c, c - 60); ctx.lineTo(c + 36, c); ctx.lineTo(c + 80, c - 40); ctx.lineTo(c + 70, c + 40); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = P; for (const x of [-80, 0, 80]) { ctx.beginPath(); ctx.arc(c + x, c - (x ? 44 : 64), 10, 0, 7); ctx.fill(); }
      break;
    case 'laurel':
      ctx.fillStyle = P;
      for (const side of [-1, 1]) for (let i = 0; i < 8; i++) {
        const a = Math.PI / 2 + side * (0.4 + i * 0.28), x = c + Math.cos(a) * 80, y = c + Math.sin(a) * 80;
        ctx.save(); ctx.translate(x, y); ctx.rotate(a + side * 0.9); ctx.beginPath(); ctx.ellipse(0, 0, 18, 8, 0, 0, 7); ctx.fill(); ctx.restore();
      }
      ctx.fillStyle = T; star(ctx, c, c, 5, 34, 14); ctx.fill();
      break;
    case 'skull':
      bone(ctx, c - 70, c + 70, c + 70, c - 20, 12, T); bone(ctx, c + 70, c + 70, c - 70, c - 20, 12, T);
      skull(ctx, c, c - 10, 52, P, '#111');
      break;
    case 'ghost_skull':
      ctx.shadowColor = G; ctx.shadowBlur = 30; skull(ctx, c, c - 10, 60, G, P); ctx.shadowBlur = 0;
      break;
    case 'barnacles':
      for (let i = 0; i < 34; i++) {
        const x = (Math.sin(i * 12.9898) * 43758.5453) % 1, y = (Math.sin(i * 78.233) * 12543.21) % 1, r = 6 + (i % 5) * 4;
        ctx.fillStyle = i % 3 ? P : T; ctx.beginPath(); ctx.arc(Math.abs(x) * S, Math.abs(y) * S, r, 0, 7); ctx.fill();
        ctx.fillStyle = '#00000055'; ctx.beginPath(); ctx.arc(Math.abs(x) * S, Math.abs(y) * S, r * 0.35, 0, 7); ctx.fill();
      }
      break;
    case 'kraken':
      ctx.strokeStyle = P; ctx.lineCap = 'round';
      for (let i = 0; i < 6; i++) {
        const a = Math.PI * 0.15 + (i / 5) * Math.PI * 0.7; ctx.lineWidth = 14 - i % 2 * 4;
        ctx.beginPath(); ctx.moveTo(c, c - 10); ctx.bezierCurveTo(c + Math.cos(a) * 60, c + 20, c + Math.cos(a) * 110, c + 60, c + Math.cos(a) * 90 + 20 * Math.sin(i), c + 104); ctx.stroke();
      }
      ctx.fillStyle = P; ctx.beginPath(); ctx.ellipse(c, c - 40, 48, 56, 0, 0, 7); ctx.fill();
      ctx.fillStyle = G; ctx.beginPath(); ctx.arc(c - 18, c - 30, 9, 0, 7); ctx.arc(c + 18, c - 30, 9, 0, 7); ctx.fill();
      break;
    case 'bones':
      bone(ctx, c - 80, c - 80, c + 80, c + 80, 16, P); bone(ctx, c + 80, c - 80, c - 80, c + 80, 16, P);
      ctx.fillStyle = T; ctx.beginPath(); ctx.arc(c, c, 18, 0, 7); ctx.fill();
      break;
    case 'shark':
      ctx.fillStyle = P; ctx.beginPath(); ctx.moveTo(c - 90, c + 50); ctx.quadraticCurveTo(c - 10, c - 120, c + 40, c - 90); ctx.quadraticCurveTo(c + 10, c - 20, c + 90, c + 50); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = T; ctx.lineWidth = 6; ctx.beginPath(); for (let i = 0; i < 8; i++) { ctx.lineTo(c - 70 + i * 20, c + 64 + (i % 2) * 16); } ctx.stroke();
      break;
    case 'dragon':
      ctx.fillStyle = P;
      ctx.beginPath(); ctx.moveTo(c, c + 10); ctx.lineTo(c - 110, c - 70); ctx.lineTo(c - 70, c - 20); ctx.lineTo(c - 100, c + 10); ctx.lineTo(c - 50, c + 20); ctx.lineTo(c, c + 90);
      ctx.lineTo(c + 50, c + 20); ctx.lineTo(c + 100, c + 10); ctx.lineTo(c + 70, c - 20); ctx.lineTo(c + 110, c - 70); ctx.closePath(); ctx.fill();
      ctx.fillStyle = G; ctx.shadowColor = G; ctx.shadowBlur = 20; ctx.beginPath(); ctx.moveTo(c, c - 90); ctx.quadraticCurveTo(c + 24, c - 40, c, c - 10); ctx.quadraticCurveTo(c - 24, c - 40, c, c - 90); ctx.fill();
      break;
    case 'flame':
      ctx.shadowColor = G; ctx.shadowBlur = 24;
      for (const [s, col] of [[1, P], [0.65, G], [0.35, '#fff6c0']]) {
        ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(c, c - 100 * s); ctx.bezierCurveTo(c + 80 * s, c - 20 * s, c + 60 * s, c + 90 * s, c, c + 90 * s);
        ctx.bezierCurveTo(c - 60 * s, c + 90 * s, c - 80 * s, c - 20 * s, c, c - 100 * s); ctx.fill();
      }
      break;
    case 'rose':
      ctx.strokeStyle = '#2f5e34'; ctx.lineWidth = 8; ctx.beginPath(); ctx.moveTo(c, c + 10); ctx.quadraticCurveTo(c - 20, c + 70, c + 6, c + 110); ctx.stroke();
      for (let r = 60; r > 8; r -= 12) { ctx.fillStyle = (r / 12) % 2 > 1 ? P : T; ctx.beginPath(); for (let i = 0; i < 5; i++) { const a = i * 1.257 + r; ctx.ellipse(c + Math.cos(a) * r * 0.25, c - 20 + Math.sin(a) * r * 0.25, r * 0.6, r * 0.45, a, 0, 7); } ctx.fill(); }
      break;
    case 'phoenix':
      ctx.fillStyle = P; ctx.shadowColor = G; ctx.shadowBlur = 22;
      for (const side of [-1, 1]) { ctx.beginPath(); ctx.moveTo(c, c); for (let i = 0; i < 5; i++) ctx.lineTo(c + side * (40 + i * 18), c - 90 + i * 22); ctx.lineTo(c + side * 30, c + 20); ctx.closePath(); ctx.fill(); }
      ctx.fillStyle = T; ctx.beginPath(); ctx.ellipse(c, c, 22, 44, 0, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.moveTo(c - 20, c + 40); ctx.lineTo(c, c + 110); ctx.lineTo(c + 20, c + 40); ctx.fill();
      break;
    case 'chalice':
      ctx.fillStyle = P; ctx.beginPath(); ctx.moveTo(c - 56, c - 60); ctx.quadraticCurveTo(c - 52, c + 10, c, c + 14); ctx.quadraticCurveTo(c + 52, c + 10, c + 56, c - 60); ctx.closePath(); ctx.fill();
      ctx.fillRect(c - 8, c + 10, 16, 50); ctx.fillRect(c - 40, c + 58, 80, 12);
      ctx.fillStyle = G; ctx.shadowColor = G; ctx.shadowBlur = 24; ctx.beginPath(); ctx.ellipse(c, c - 72, 30, 22, 0, 0, 7); ctx.fill();
      break;
    case 'wave':
      ctx.strokeStyle = P; ctx.lineWidth = 12; ctx.lineCap = 'round';
      for (let k = 0; k < 4; k++) { ctx.beginPath(); for (let x = 0; x <= S; x += 8) ctx.lineTo(x, c - 60 + k * 40 + Math.sin(x / 22 + k) * 12); ctx.stroke(); }
      break;
    case 'sun':
      ctx.fillStyle = P; star(ctx, c, c, 12, 96, 50); ctx.fill();
      ctx.fillStyle = T; ctx.beginPath(); ctx.arc(c, c, 46, 0, 7); ctx.fill();
      break;
    case 'lantern':
      ctx.fillStyle = G; ctx.shadowColor = G; ctx.shadowBlur = 30; ctx.fillRect(c - 30, c - 30, 60, 70); ctx.shadowBlur = 0;
      ctx.strokeStyle = P; ctx.lineWidth = 10; ctx.strokeRect(c - 34, c - 34, 68, 78);
      ctx.beginPath(); ctx.moveTo(c - 40, c - 34); ctx.lineTo(c, c - 80); ctx.lineTo(c + 40, c - 34); ctx.stroke(); ctx.beginPath(); ctx.arc(c, c - 92, 12, 0, 7); ctx.stroke();
      break;
    case 'storm':
      ctx.fillStyle = P; for (const [x, y, r] of [[-50, -50, 40], [0, -70, 50], [50, -50, 40], [0, -36, 46]]) { ctx.beginPath(); ctx.arc(c + x, c + y, r, 0, 7); ctx.fill(); }
      ctx.fillStyle = G; ctx.shadowColor = G; ctx.shadowBlur = 18;
      ctx.beginPath(); ctx.moveTo(c + 10, c - 20); ctx.lineTo(c - 30, c + 40); ctx.lineTo(c, c + 40); ctx.lineTo(c - 20, c + 110); ctx.lineTo(c + 40, c + 20); ctx.lineTo(c + 10, c + 20); ctx.closePath(); ctx.fill();
      break;
    case 'pearl':
      ctx.fillStyle = P; ctx.beginPath(); ctx.ellipse(c, c + 30, 90, 46, 0, 0, Math.PI); ctx.fill();
      ctx.beginPath(); ctx.ellipse(c, c + 20, 90, 60, 0, Math.PI, 0); ctx.globalAlpha = 0.7; ctx.fill(); ctx.globalAlpha = 1;
      ctx.fillStyle = G; ctx.shadowColor = G; ctx.shadowBlur = 26; ctx.beginPath(); ctx.arc(c, c + 20, 26, 0, 7); ctx.fill();
      break;
    default: break; // plain
  }
  ctx.restore();
}

/** 256×256 sail cloth: aged canvas, stitched panels, patches and the set's emblem. */
export function makeSailTexture(pal, emblem) {
  return canvasTexture(256, 256, (ctx, S) => {
    ctx.fillStyle = pal.secondaryHex; ctx.fillRect(0, 0, S, S);
    // panel seams + weathering
    ctx.strokeStyle = 'rgba(0,0,0,0.18)'; ctx.lineWidth = 2;
    for (let x = 32; x < S; x += 32) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, S); ctx.stroke(); }
    for (let i = 0; i < 400; i++) {
      ctx.fillStyle = `rgba(0,0,0,${0.03 + (i % 7) * 0.006})`;
      ctx.fillRect((i * 97) % S, (i * 57) % S, 3, 3);
    }
    ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.fillRect(170, 190, 40, 30); ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.setLineDash([3, 3]); ctx.strokeRect(170, 190, 40, 30); ctx.setLineDash([]);
    drawEmblem(ctx, emblem, pal, S);
    ctx.strokeStyle = pal.trimHex; ctx.lineWidth = 8; ctx.strokeRect(4, 4, S - 8, S - 8);
  });
}

function nameplateTexture(name, pal) {
  return canvasTexture(256, 64, (ctx, w, h) => {
    ctx.fillStyle = '#2a180c'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = pal.trimHex; ctx.lineWidth = 4; ctx.strokeRect(3, 3, w - 6, h - 6);
    ctx.fillStyle = pal.trimHex; ctx.font = "italic bold 30px 'Iowan Old Style', Georgia, serif"; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(name || '').slice(0, 22), w / 2, h / 2 + 2, w - 20);
  });
}

function flagTexture(color, emblemId, pal) {
  return canvasTexture(128, 64, (ctx, w, h) => {
    ctx.fillStyle = color; ctx.fillRect(0, 0, w, h);
    ctx.save(); ctx.translate(w / 2 - 32, 0); ctx.scale(0.25, 0.25); drawEmblem(ctx, emblemId, { ...pal, primaryHex: '#f4ead2', trimHex: '#2a1a0a', glowHex: '#fff6c0' }, 256); ctx.restore();
  });
}

// ───────────────────────────── Figureheads ─────────────────────────────

export function buildFigurehead(type, pal, s = 1) {
  const g = new THREE.Group();
  const P = mat(pal.primaryHex), T = mat(pal.trimHex), G = glow(pal.glowHex);
  switch (type) {
    case 'lion': {
      g.add(box(1.6, 1.6, 1.8, T, 0, 0, 0));
      for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; const c = cone(0.45, 1.3, P, Math.cos(a) * 1.1, Math.sin(a) * 1.1, 0.4, 4); c.rotation.z = a - Math.PI / 2; g.add(c); }
      g.add(box(1, 0.7, 0.8, T, 0, -0.45, -1.1), ball(0.16, G, -0.4, 0.3, -0.9), ball(0.16, G, 0.4, 0.3, -0.9));
      break;
    }
    case 'kraken': {
      g.add(ball(1.2, P, 0, 0.6, 0, 1));
      g.add(ball(0.22, G, -0.45, 0.5, -1), ball(0.22, G, 0.45, 0.5, -1));
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        for (let i = 0; i < 4; i++) g.add(ball(0.35 - i * 0.06, k % 2 ? P : T, Math.cos(a) * (0.6 + i * 0.25), -0.6 - i * 0.45, Math.sin(a) * 0.5 - i * 0.25));
      }
      break;
    }
    case 'siren': {
      g.add(cyl(0.45, 0.6, 2, P, 0, 0, 0), ball(0.55, mat('#e8c8a8'), 0, 1.4, -0.1));
      g.add(box(1.2, 1.8, 0.4, mat(pal.trimHex), 0, 1.1, 0.4));
      for (const x of [-0.6, 0.6]) g.add(cyl(0.14, 0.14, 1.6, mat('#e8c8a8'), x, 0.6, 0.3, 4).rotateX(0.6));
      g.add(cone(0.6, 1.8, P, 0, -1.6, 0.4, 5).rotateX(Math.PI - 0.4));
      g.add(ball(0.18, G, 0, 2.2, -0.2));
      break;
    }
    case 'skeleton_king': {
      g.add(ball(1.0, mat('#efe6cc'), 0, 0, 0, 1));
      g.add(box(1.2, 0.5, 0.9, mat('#e0d6b8'), 0, -0.9, -0.2));
      g.add(ball(0.24, G, -0.38, 0.1, -0.82), ball(0.24, G, 0.38, 0.1, -0.82));
      for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; g.add(cone(0.22, 0.8, T, Math.cos(a) * 0.75, 1.1, Math.sin(a) * 0.75, 4)); }
      g.add(cyl(0.85, 0.85, 0.35, T, 0, 0.85, 0, 6));
      break;
    }
    case 'shrouded_shark': {
      const head = cone(1.0, 3.2, P, 0, 0, -0.8, 6); head.rotation.x = -Math.PI / 2; g.add(head);
      g.add(cone(0.4, 1.4, P, 0, 1.0, 0.4, 3));
      g.add(cone(1.4, 2.2, mat(pal.secondaryHex), 0, 0.5, 0.9, 6));
      g.add(box(1.1, 0.12, 0.4, mat('#f4f0e0'), 0, -0.45, -1.4));
      g.add(ball(0.16, G, -0.55, 0.2, -1.0), ball(0.16, G, 0.55, 0.2, -1.0));
      break;
    }
    case 'ashen_dragon': {
      g.add(box(1.2, 1.1, 2.8, P, 0, 0, -0.4));
      g.add(box(1.0, 0.4, 1.6, T, 0, -0.55, -1.2));
      for (const x of [-0.5, 0.5]) { const h = cone(0.2, 1.6, T, x, 0.9, 0.6, 4); h.rotation.x = 0.8; g.add(h); }
      g.add(ball(0.17, G, -0.4, 0.2, -1.6), ball(0.17, G, 0.4, 0.2, -1.6));
      g.add(cone(0.35, 1.2, G, 0, -0.3, -2.4, 5).rotateX(-Math.PI / 2));
      break;
    }
    case 'chalice': {
      const pts = [[0, -1.6], [0.9, -1.6], [0.25, -1.2], [0.2, -0.2], [1.1, 0.4], [1.3, 1.4], [1.1, 1.5], [0, 0.6]].map(([x, y]) => new THREE.Vector2(x, y));
      g.add(mesh(new THREE.LatheGeometry(pts, 7), T));
      g.add(cone(0.8, 1.6, G, 0, 2.2, 0, 5));
      break;
    }
    case 'rose': {
      g.add(cyl(0.12, 0.12, 2.4, mat('#2f5e34'), 0, -1.2, 0, 4));
      for (let r = 0; r < 3; r++) for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + r, pet = cone(0.5 - r * 0.12, 1.2 - r * 0.25, r % 2 ? P : T, Math.cos(a) * (0.5 - r * 0.15), 0.4 + r * 0.2, Math.sin(a) * (0.5 - r * 0.15), 4);
        pet.rotation.z = Math.cos(a) * 0.5; pet.rotation.x = Math.sin(a) * 0.5; g.add(pet);
      }
      for (const y of [-0.8, -1.6]) g.add(cone(0.1, 0.4, mat('#2f5e34'), 0.15, y, 0, 3).rotateZ(-1.2));
      break;
    }
    case 'barnacle_anchor':
    default: {
      g.add(cyl(0.22, 0.22, 3.2, mat(IRON), 0, 0, 0, 5));
      g.add(cyl(0.18, 0.18, 2.2, mat(IRON), 0, 1.1, 0, 5).rotateZ(Math.PI / 2));
      const arm = new THREE.TorusGeometry(1.3, 0.22, 4, 8, Math.PI); arm.rotateZ(Math.PI);
      g.add(mesh(arm, mat(IRON), 0, -0.9, 0));
      for (let i = 0; i < 9; i++) g.add(ball(0.18 + (i % 3) * 0.06, i % 2 ? P : T, Math.sin(i * 2.1) * 0.5, -1.2 + i * 0.35, -0.2));
    }
  }
  g.scale.setScalar(s);
  return g;
}

// ───────────────────────────── Hull ─────────────────────────────

function hullGeometry(d, pal) {
  const { L, W, deck, depth } = d;
  const N = 12;
  const half = (t) => {
    if (t < 0.35) return (W / 2) * Math.max(0.04, Math.pow(Math.sin((t / 0.35) * Math.PI / 2), 0.75));
    if (t > 0.85) return (W / 2) * (1 - (t - 0.85) * 1.4);
    return W / 2;
  };
  const sheer = (t) => deck + 1.2 + (t < 0.15 ? (0.15 - t) * 9 : 0) + (t > 0.8 ? (t - 0.8) * 8 : 0);
  const sections = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, z = -L / 2 + t * L, w = half(t), top = sheer(t), keel = -depth * (t < 0.1 ? 0.5 + t * 5 : 1);
    sections.push([[-w, top], [-w * 1.02, deck * 0.35], [-w * 0.78, -depth * 0.55], [0, keel], [w * 0.78, -depth * 0.55], [w * 1.02, deck * 0.35], [w, top]].map(([x, y]) => new THREE.Vector3(x, y, z)));
  }
  const pos = [], uvs = [];
  const quad = (a, b, c, e, i, j) => { pos.push(a, b, c, a, c, e); const u0 = i / N, u1 = (i + 1) / N, v0 = j / 6, v1 = (j + 1) / 6; uvs.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1); };
  for (let i = 0; i < N; i++) for (let j = 0; j < 6; j++) quad(sections[i][j], sections[i + 1][j], sections[i + 1][j + 1], sections[i][j + 1], i, j);
  // transom
  const st = sections[N], ctr = new THREE.Vector3(0, deck * 0.5, L / 2);
  for (let j = 0; j < 6; j++) { pos.push(ctr, st[j], st[j + 1]); uvs.push(0.985, 0.14, 0.985, 0.14, 0.985, 0.14); }
  const geo = new THREE.BufferGeometry().setFromPoints(pos);
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  const below = new THREE.Color(pal.primaryHex).multiplyScalar(0.55).getStyle();
  return colorFaces(geo, (x, y) => (y > deck + 0.6 ? pal.trimHex : y > -0.2 ? pal.primaryHex : below));
}

function deckOutline(d, inset = 0.92) {
  const { L, W } = d, N = 12, pts = [];
  const half = (t) => (t < 0.35 ? (W / 2) * Math.max(0.04, Math.pow(Math.sin((t / 0.35) * Math.PI / 2), 0.75)) : t > 0.85 ? (W / 2) * (1 - (t - 0.85) * 1.4) : W / 2);
  for (let i = 0; i <= N; i++) { const t = i / N; pts.push([half(t) * inset, -L / 2 + t * L]); }
  for (let i = N; i >= 0; i--) { const t = i / N; pts.push([-half(t) * inset, -L / 2 + t * L]); }
  return { pts, half };
}

// ───────────────────────────── Build ─────────────────────────────

const CARGO_COLORS = { chest: '#b7863f', skull: '#efe6cc', trade_good: '#a07850', fish: '#7aa0c0', trophy: '#e0e0d0', curio: '#6a5a8a', keg: '#3a2a1a', cursed: '#2a1a3a' };
const BRASS = '#b08d3c';
const BONE = '#efe3c6';

// ───────────────────────────── Deck fittings (wheel + cannons + capstan) ─────────────────────────────

/** Accent families for the unified deck-fitting skin, keyed off the equipped deck_fittings set. */
function fittingTheme(set) {
  const id = set?.id || '';
  const tier = set?.tier || '';
  return {
    spectral: /legend|phantom|ghost|soul|nightwake|pearl|tidecaller|frostbite/.test(id),
    barnacle: /limpet|barnacle|inkwell|marrow/.test(id),
    monster: /limpet|shark|leviathan|marrow|wyrm/.test(id) || tier === 'sea_monster',
    ashen: /wyrm|ash|cinder|soul|firebird/.test(id) || tier === 'volcanic',
    gold: /spire|regent|commodore|victor|aurum|regal|brass|emerald|colours/.test(id),
  };
}

/**
 * One naval cannon, built pointing +x; port guns are the same mesh rotated PI.
 * Truck carriage (cheeks, transoms, four wheels), brass trunnions, tapered ringed barrel
 * with cascabel and flared muzzle, coiled breeching rope, plus theme accents.
 */
function buildCannon(fit, theme) {
  const g = new THREE.Group();
  const P = mat(fit.primaryHex), S = mat(fit.secondaryHex), T = mat(fit.trimHex);
  const IRNM = mat(IRON), BORE = mat('#121212');

  // ── truck carriage
  g.add(box(1.55, 0.16, 0.98, S, 0, 0.4, 0));
  g.add(box(0.26, 0.62, 1.0, S, -0.66, 0.68, 0));
  g.add(box(0.2, 0.46, 0.88, S, 0.58, 0.52, 0));
  for (const z of [-0.44, 0.44]) g.add(box(1.5, 0.66, 0.14, S, 0, 0.76, z));
  for (const z of [-0.51, 0.51]) for (const x of [-0.34, 0.3]) g.add(box(0.1, 0.78, 0.05, T, x, 0.76, z));
  for (const x of [-0.54, 0.54]) for (const z of [-0.54, 0.54]) {
    g.add(cyl(0.28, 0.28, 0.2, P, x, 0.28, z, 8).rotateX(Math.PI / 2));
    g.add(cyl(0.09, 0.09, 0.24, T, x, 0.28, z, 6).rotateX(Math.PI / 2));
  }

  // ── barrel on its trunnions
  const pivot = new THREE.Group();
  pivot.position.set(0.06, 1.0, 0);
  for (const z of [-0.52, 0.52]) pivot.add(cyl(0.1, 0.1, 0.3, mat(BRASS), 0, 0, z, 6).rotateX(Math.PI / 2));
  const piece = (rt, rb, len, x, m = P) => { const o = cyl(rt, rb, len, m, x, 0, 0, 9); o.rotation.z = -Math.PI / 2; pivot.add(o); return o; };
  piece(0.4, 0.46, 0.6, 0.3);          // breech
  piece(0.47, 0.47, 0.13, 0.63, T);    // breech band
  piece(0.34, 0.4, 0.8, 1.05);         // first reinforce
  piece(0.36, 0.36, 0.11, 1.47, T);    // middle band
  piece(0.28, 0.34, 0.85, 1.94);       // chase
  piece(0.3, 0.42, 0.34, 2.5, T);      // flared muzzle
  piece(0.46, 0.46, 0.12, 2.68, T);    // muzzle lip
  piece(0.22, 0.22, 0.05, 2.75, BORE); // bore
  pivot.add(ball(0.26, P, -0.08, 0, 0));
  pivot.add(cyl(0.14, 0.1, 0.22, T, -0.34, 0, 0, 6).rotateZ(-Math.PI / 2)); // cascabel

  // coiled breeching rope trailing behind the carriage
  const rope = mat('#8a7a5a');
  for (let k = 0; k < 2; k++) {
    const loop = mesh(new THREE.TorusGeometry(0.34 - k * 0.1, 0.07, 4, 8), rope, -0.86, 0.62 - k * 0.05, 0);
    loop.rotation.y = Math.PI / 2;
    g.add(loop);
  }

  // ── theme accents
  if (theme.gold) for (const x of [0.95, 1.75]) {
    const ring = mesh(new THREE.TorusGeometry(x < 1.2 ? 0.42 : 0.32, 0.05, 4, 10), T, x, 0, 0);
    ring.rotation.y = Math.PI / 2; pivot.add(ring);
  }
  if (theme.spectral) {
    const ring = mesh(new THREE.TorusGeometry(0.44, 0.055, 4, 10), glow(fit.glowHex || '#9ffff0'), 1.2, 0, 0);
    ring.rotation.y = Math.PI / 2; pivot.add(ring);
  }
  if (theme.monster || theme.ashen) {
    const collar = cone(0.56, 0.5, mat(theme.ashen ? fit.trimHex : fit.primaryHex), 2.86, 0, 0, 7);
    collar.rotation.z = -Math.PI / 2; pivot.add(collar);
    for (const s of [-1, 1]) { const spur = cone(0.12, 0.42, mat(fit.trimHex), 2.72, s * 0.38, 0, 4); spur.rotation.z = -Math.PI / 2; pivot.add(spur); }
  }
  if (theme.barnacle) {
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      g.add(ball(0.09 + (i % 3) * 0.03, mat(BONE), 0.15 + Math.cos(a) * 0.52, 0.32 + (i % 2) * 0.14, Math.sin(a) * 0.56));
    }
  }

  g.add(pivot);
  g.userData = { pivot, recoil: 0, side: 1, baseX: 0 };
  return g;
}

/**
 * @param {object} o  { type, look:{hull,deck_fittings,sails,figurehead}, shipName, flameColor,
 *                      emissaryColor, pet (variant+species), cargo: [items] }
 */
export function buildShip(o) {
  const d = SHIP_DIMS[o.type] || SHIP_DIMS.sloop;
  const { L, W, deck } = d;
  const look = o.look;
  const ship = new THREE.Group();
  ship.name = 'ship';
  const animated = [];

  // hull (double-sided so the bilge view sees the inside planking)
  const hullSpec = look.hull.id ? HULL_SPEC[look.hull.id] : null;
  let hullMat;
  if (hullSpec) {
    const hp = paintHull(look.hull.id, look.hull.palette);
    const base = { map: hp.map, bumpMap: hp.bump, bumpScale: 2.2, roughnessMap: hp.rough, roughness: 1, metalnessMap: hp.rough, metalness: 1, emissiveMap: hp.emissive, emissive: new THREE.Color(0xffffff), emissiveIntensity: hp.veins ? 0.9 : 0.5, flatShading: true, side: THREE.DoubleSide };
    hullMat = look.hull.fx === 'water' ? new THREE.MeshPhysicalMaterial({ ...base, iridescence: 0.85, iridescenceIOR: 1.35, iridescenceThicknessRange: [180, 620], clearcoat: 0.55, clearcoatRoughness: 0.28 }) : new THREE.MeshStandardMaterial(base);
    hullMat.userData.own = true;
  } else hullMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
  const hull = new THREE.Mesh(hullGeometry(d, look.hull.palette), hullMat);
  ship.add(hull);

  // deck & lower deck
  const { pts, half } = deckOutline(d);
  const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
  const deckGeo = new THREE.ShapeGeometry(shape); deckGeo.rotateX(-Math.PI / 2);
  const deckWood = new THREE.Color(WOOD).lerp(new THREE.Color(look.deck_fittings.palette.secondaryHex), 0.2).getStyle();
  ship.add(mesh(deckGeo, mat(deckWood, { side: THREE.DoubleSide }), 0, deck, 0));
  const lower = deckOutline(d, 0.7);
  const lowerGeo = new THREE.ShapeGeometry(new THREE.Shape(lower.pts.map(([x, z]) => new THREE.Vector2(x * 0.9, -z * 0.75)))); lowerGeo.rotateX(-Math.PI / 2);
  ship.add(mesh(lowerGeo, mat(DARK_WOOD), 0, -d.depth * 0.45, 0));

  // planks lines on deck
  const fit = look.deck_fittings.palette;
  const theme = fittingTheme(look.deck_fittings);
  const FT = mat(fit.trimHex), FP = mat(fit.primaryHex), DW = mat(DARK_WOOD);
  for (let x = -W / 2 + 1.2; x < W / 2 - 1; x += 1.4) ship.add(box(0.06, 0.05, L * 0.62, DW, x, deck + 0.03, 0.04 * L));

  // broadside layout (needed before the rails so the gun ports can be cut)
  const perSide = o.type === 'galleon' ? 4 : o.type === 'brigantine' ? 2 : Math.max(1, Math.round((o.cannons || 2) / 2));
  const gunZ = (i) => (perSide > 1 ? -L * 0.16 + (i * L * 0.3) / (perSide - 1) : -L * 0.12);
  const gunPorts = Array.from({ length: perSide }, (_, i) => gunZ(i));
  const atGunPort = (z) => gunPorts.some((gz) => gz > z - 1.5 && gz < z + 1.5);

  // rails, with a gap at every gun port so the guns bear clear
  for (const side of [-1, 1]) {
    for (let i = 0; i < 12; i++) {
      const t0 = i / 12, t1 = (i + 1) / 12, z0 = -L / 2 + t0 * L, z1 = -L / 2 + t1 * L;
      if (atGunPort((z0 + z1) / 2)) continue;
      const x0 = side * half(t0) * 0.97, x1 = side * half(t1) * 0.97;
      const len = Math.hypot(x1 - x0, z1 - z0);
      const r = box(0.35, 0.3, len, FT, (x0 + x1) / 2, deck + 1.6, (z0 + z1) / 2);
      r.rotation.y = Math.atan2(x1 - x0, z1 - z0);
      ship.add(r);
      if (!atGunPort(z0)) ship.add(box(0.25, 1.4, 0.25, FP, x0, deck + 0.8, z0));
    }
  }

  // stern castle & cabin with nameplate
  const castleH = o.type === 'sloop' ? 2.2 : 3.4;
  const cabinZ = L * 0.36;
  ship.add(box(W * 0.62, castleH, L * 0.16, mat(look.hull.palette.primaryHex), 0, deck + castleH / 2, cabinZ));
  ship.add(box(W * 0.7, 0.3, L * 0.18, FT, 0, deck + castleH, cabinZ));
  for (const x of [-W * 0.2, 0, W * 0.2]) ship.add(box(0.9, 0.8, 0.1, glow(o.flameColor, 0.85), x, deck + castleH * 0.55, cabinZ + L * 0.081));
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.6, W * 0.15), new THREE.MeshBasicMaterial({ map: nameplateTexture(o.shipName, look.hull.palette) }));
  plate.position.set(0, deck * 0.75, L / 2 + 0.08);
  ship.add(plate);

  // helm wheel (deck_fittings: trim rim, secondary spokes, primary hub)
  const helmZ = cabinZ - L * 0.1;
  const wheel = new THREE.Group();
  wheel.position.set(0, deck + 2.6, helmZ);
  wheel.add(mesh(new THREE.TorusGeometry(1.4, 0.12, 4, 12), FT));
  for (let i = 0; i < 8; i++) {
    const sp = box(0.1, 3.4, 0.1, mat(fit.secondaryHex), 0, 0, 0); sp.rotation.z = (i / 8) * Math.PI; wheel.add(sp);
    const a = (i / 8) * Math.PI * 2;
    wheel.add(box(0.13, 0.5, 0.13, FP, Math.cos(a) * 1.66, Math.sin(a) * 1.66, 0).rotateZ(a));
  }
  wheel.add(cyl(0.42, 0.42, 0.34, FP, 0, 0, 0, 8).rotateX(Math.PI / 2));
  if (theme.spectral) wheel.add(mesh(new THREE.TorusGeometry(1.56, 0.05, 4, 12), glow(fit.glowHex)));
  if (theme.gold) wheel.add(mesh(new THREE.TorusGeometry(1.16, 0.045, 4, 12), FT));
  ship.add(wheel, box(0.5, 2.4, 0.5, DW, 0, deck + 1.2, helmZ + 0.4));

  // capstan (deck_fittings: primary drum, trim bands and cap, secondary whelps)
  const capZ = L * 0.12;
  const capstan = new THREE.Group();
  capstan.position.set(0, deck, capZ);
  capstan.add(cyl(0.9, 1.1, 1.4, FP, 0, 0.7, 0, 8));
  for (const y of [0.35, 1.02]) capstan.add(cyl(1.03, 1.03, 0.14, FT, 0, y, 0, 8));
  for (let i = 0; i < 4; i++) capstan.add(box(2.2, 0.12, 0.14, mat(fit.secondaryHex), 0, 1.14, 0).rotateY((i / 4) * Math.PI));
  capstan.add(cyl(0.5, 0.64, 0.24, FT, 0, 1.42, 0, 8));
  if (theme.spectral) capstan.add(mesh(new THREE.TorusGeometry(1.02, 0.05, 4, 10), glow(fit.glowHex), 0, 0.7, 0).rotateX(Math.PI / 2));
  ship.add(capstan);

  // broadside cannons: 1 / 2 / 4 per side by class
  const cannons = { port: [], starboard: [] };
  for (const side of [-1, 1]) for (let i = 0; i < perSide; i++) {
    const cg = buildCannon(fit, theme);
    const x = side * (half(0.5) - 2.3);
    cg.position.set(x, deck, gunZ(i));
    cg.rotation.y = side < 0 ? Math.PI : 0;
    cg.userData.side = side;
    cg.userData.baseX = x;
    ship.add(cg);
    cannons[side < 0 ? 'port' : 'starboard'].push(cg);

    // gun port cut through the bulwark, so the barrel fires out of an opening, not over the rail
    const z = gunZ(i);
    const t = (z + L / 2) / L;
    const hx = half(t) * 1.002;
    const port = new THREE.Group();
    port.position.set(side * hx, deck + 1.0, z);
    port.rotation.y = side < 0 ? -Math.PI / 2 : Math.PI / 2;
    port.add(box(1.12, 0.8, 0.14, mat('#120c08'), 0, 0, 0)); // dark opening
    port.add(box(1.34, 0.12, 0.2, FT, 0, 0.46, 0), box(1.34, 0.12, 0.2, FT, 0, -0.46, 0));
    port.add(box(0.12, 1.04, 0.2, FT, -0.61, 0, 0), box(0.12, 1.04, 0.2, FT, 0.61, 0, 0));
    ship.add(port);
  }
  const activeGun = (side, index) => {
    const list = cannons[side];
    return list[clampIndex(index ?? Math.floor(list.length / 2), list.length)];
  };
  const clampIndex = (i, n) => Math.max(0, Math.min(n - 1, i));
  /** Camera pose + muzzle for the active broadside gun, with live traverse and elevation. */
  const q = new THREE.Quaternion();
  function cannonPose(side, yaw = 0, pitch = 0, index) {
    const gun = activeGun(side, index);
    const pivot = gun.userData.pivot;
    pivot.rotation.set(0, yaw, pitch);
    pivot.updateMatrixWorld(true);
    pivot.getWorldQuaternion(q);
    const axis = new THREE.Vector3(1, 0, 0).applyQuaternion(q).normalize();
    // eye 3.2 behind the breech and clear above the gunwale rail; sight parallel to the bore
    const eye = pivot.localToWorld(new THREE.Vector3(-3.6, 0, 0));
    eye.y += 0.95;
    return { pos: eye, look: eye.clone().addScaledVector(axis, 60), gun, muzzle: pivot.localToWorld(new THREE.Vector3(2.9, 0, 0)) };
  }
  function kick(side, index) {
    const gun = activeGun(side, index);
    gun.userData.recoil = 1;
    return gun;
  }

  // lanterns: bow & stern posts with Flame colour
  const lanterns = [];
  for (const z of [-L * 0.36, cabinZ + L * 0.06]) {
    ship.add(box(0.2, 3.2, 0.2, DW, W * 0.25, deck + (z > 0 ? castleH : 0) + 1.6, z));
    const lamp = ball(0.45, glow(o.flameColor), W * 0.25, deck + (z > 0 ? castleH : 0) + 3.4, z, 0);
    lanterns.push(lamp); ship.add(lamp);
  }
  // bespoke hull dressing: gilded/iron lantern cages and a carved stern-transom crest medallion
  if (hullSpec) {
    const hp2 = look.hull.palette, ironish = ['iron', 'obsidian'].includes(hullSpec.metal), cageMat = new THREE.MeshStandardMaterial({ color: ironish ? '#2a2826' : hp2.trimHex, metalness: ironish ? 0.7 : HULL_METAL[hullSpec.metal], roughness: 0.34, flatShading: true });
    cageMat.userData.own = true;
    for (const lp of lanterns) {
      const { x, y, z } = lp.position;
      ship.add(cyl(0.62, 0.5, 0.16, cageMat, x, y - 0.62, z, 8), cyl(0.2, 0.62, 0.34, cageMat, x, y + 0.7, z, 8), ball(0.13, cageMat, x, y + 0.98, z, 0));
      for (let a = 0; a < 6; a++) { const an = (a / 6) * Math.PI * 2; ship.add(cyl(0.035, 0.035, 1.3, cageMat, x + Math.cos(an) * 0.52, y, z + Math.sin(an) * 0.52, 3)); }
      ship.add(new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.04, 4, 10), cageMat).translateX(x).translateY(y).translateZ(z).rotateX(Math.PI / 2));
    }
    const disc = paintCrestDisc(look.hull.id, hp2, 256);
    const crestMat = new THREE.MeshStandardMaterial({ map: disc.map, emissiveMap: disc.emissive, emissive: new THREE.Color(0xffffff), emissiveIntensity: 0.6, metalness: 0.3, roughness: 0.5, transparent: true, alphaTest: 0.2, side: THREE.DoubleSide });
    crestMat.userData.own = true;
    const crest = new THREE.Mesh(new THREE.CircleGeometry(W * 0.2, 28), crestMat); crest.position.set(0, deck + castleH * 0.6, cabinZ + L * 0.081 + 0.04); ship.add(crest);
    for (const sg of [-1, 1]) { const qg = new THREE.Group(); qg.position.set(sg * (W * 0.5 + 0.2), deck + 0.6, L * 0.4); ship.add(qg); qg.add(box(1.4, 2.0, L * 0.12, cageMat, 0, 0, 0)); qg.add(box(1.7, 0.3, L * 0.13, cageMat, 0, 1.15, 0)); for (const zz of [-1, 1]) qg.add(box(0.06, 0.9, 0.7, glow(o.flameColor, 0.85), sg * 0.72, 0.1, zz * L * 0.03)); }
  }
  const lampLight = new THREE.PointLight(o.flameColor, 3, 70, 1.2);
  lampLight.position.copy(lanterns[1].position);
  ship.add(lampLight);

  // masts, yards, sails, crow's nest, emissary flag
  const bespokeSails = !!look.sails.id && BESPOKE_IDS.includes(look.sails.id);
  const legacyTex = bespokeSails ? null : makeSailTexture(look.sails.palette, look.sails.sail_emblem);
  const legacyMat = bespokeSails ? null : new THREE.MeshLambertMaterial({ map: legacyTex, side: THREE.DoubleSide, flatShading: true });
  const sailMats = {}, sailGlow = [];
  const sailMatFor = (role) => {
    if (!bespokeSails) return legacyMat;
    if (!sailMats[role]) {
      const t = paintSail(look.sails.id, role, look.sails.palette);
      const m = new THREE.MeshStandardMaterial({ map: t.map, emissiveMap: t.emissive, emissive: new THREE.Color(0xffffff), emissiveIntensity: 0.45, bumpMap: t.bump, bumpScale: 2.4, roughness: 0.92, metalness: 0, alphaTest: 0.45, side: THREE.DoubleSide, flatShading: true });
      if (t.ghostly) { m.transparent = true; m.opacity = 0.82; }
      m.userData.own = true; sailMats[role] = m; sailGlow.push(m);
    }
    return sailMats[role];
  };
  const heroIdx = d.masts.reduce((bi, m, i, a) => (m.h > a[bi].h ? i : bi), 0);
  const sails = [];
  let nestPos = null;
  d.masts.forEach((m, mi) => {
    ship.add(cyl(0.38, 0.55, m.h, mat(DARK_WOOD), 0, deck + m.h / 2, m.z, 6));
    const tiers = o.type === 'galleon' ? 2 : 1;
    for (let k = 0; k < tiers; k++) {
      const sw = W * (1.5 - k * 0.35), sh = m.h * (k ? 0.28 : 0.42), y = deck + m.h * (k ? 0.78 : 0.42);
      ship.add(cyl(0.18, 0.18, sw * 1.05, mat(DARK_WOOD), 0, y + sh / 2, m.z, 5).rotateZ(Math.PI / 2));
      const sg = new THREE.PlaneGeometry(sw, sh, 4, 4);
      const base = sg.attributes.position.array.slice();
      const role = mi === heroIdx ? (k ? 'fore' : 'hero') : m.z < d.masts[heroIdx].z ? 'fore' : 'mizzen';
      const sail = mesh(sg, sailMatFor(role), 0, y, m.z + 0.5);
      sail.userData = { base, sw, sh, top: y + sh / 2 };
      sails.push(sail); ship.add(sail);
    }
    if (mi === d.nest) {
      nestPos = new THREE.Vector3(0, deck + m.h * 0.86, m.z);
      const nest = new THREE.CylinderGeometry(1.6, 1.3, 1.4, 8, 1, true);
      ship.add(mesh(nest, mat(WOOD, { side: THREE.DoubleSide }), nestPos.x, nestPos.y, nestPos.z));
      ship.add(cyl(1.5, 1.5, 0.15, mat(DARK_WOOD), nestPos.x, nestPos.y - 0.7, nestPos.z, 8));
    }
  });
  const flagMast = d.masts[d.nest];
  const flagColor = o.emissaryColor || look.sails.palette.trimHex;
  const flag = mesh(new THREE.PlaneGeometry(4, 2, 4, 1), new THREE.MeshLambertMaterial({ map: flagTexture(flagColor, o.emissaryColor ? 'compass_star' : 'keg_crown', look.sails.palette), side: THREE.DoubleSide }), 0, deck + flagMast.h + 1, flagMast.z + 2);
  flag.rotation.y = Math.PI / 2;
  flag.userData.base = flag.geometry.attributes.position.array.slice();
  ship.add(flag);
  ship.add(cyl(0.12, 0.12, 2, mat(DARK_WOOD), 0, deck + flagMast.h + 0.5, flagMast.z, 4));

  // bowsprit & figurehead
  const bs = cyl(0.25, 0.35, L * 0.3, mat(DARK_WOOD), 0, deck + 2, -L / 2 - L * 0.08, 5); bs.rotation.x = -Math.PI / 2 + 0.35; ship.add(bs);
  const customFh = FIGUREHEADS[look.figurehead.figurehead];
  const fh = customFh ? customFh(look.figurehead.palette) : buildFigurehead(look.figurehead.figurehead, look.figurehead.palette, 0.7 + L / 80);
  if (customFh) { const fs = (0.7 + L / 80) * 2.4; fh.scale.setScalar(fs); fh.position.set(0, deck * 0.55, -L / 2 + 0.6); fh.rotation.x = -0.1; }
  else fh.position.set(0, deck + 0.8, -L / 2 - 0.5);
  ship.add(fh);
  fh.updateMatrix(); fh.updateMatrixWorld(true);
  const toShip = (list) => (list || []).map((p) => { const v = new THREE.Vector3(p[0], p[1], p[2]).applyMatrix4(fh.matrix); return [v.x, v.y, v.z]; });
  const fhAnchors = {}; if (customFh && fh.userData.anchors) for (const kk of Object.keys(fh.userData.anchors)) fhAnchors[kk] = toShip(fh.userData.anchors[kk]);

  // per-slot particle/arc FX: figurehead owns bow emitters, hull owns stern-lantern emitters, sails own yard arcs
  const lampPos = lanterns.map((l) => [l.position.x, l.position.y + 0.1, l.position.z]);
  const arcPts = [...(fhAnchors.arc || []), [0, deck + 2 + 0.051 * L, -0.721 * L], ...d.masts.map((m) => [0, deck + m.h, m.z]), ...d.masts.flatMap((m) => [[-W * 0.75, deck + m.h * 0.55, m.z], [W * 0.75, deck + m.h * 0.55, m.z]])];
  const fxParts = {};
  const fxPart = (family, pal, extra) => { if (!family) return; const e = fxParts[family] || (fxParts[family] = { pal, anchors: {}, lamps: [] }); if (extra.anchors) Object.assign(e.anchors, extra.anchors); if (extra.lamps) e.lamps.push(...extra.lamps); };
  if (customFh || look.figurehead.fx) fxPart(look.figurehead.fx, look.figurehead.palette, { anchors: fhAnchors });
  fxPart(look.hull.fx, look.hull.palette, { lamps: lampPos });
  fxPart(look.sails.fx, look.sails.palette, {});
  const fxs = [];
  for (const [family, e] of Object.entries(fxParts)) { const f = buildShipFx({ family, pal: e.pal, anchors: e.anchors, lanterns: e.lamps, L, W, deck, arcPts, hasLight: false }); if (f) { ship.add(f.group); fxs.push(f); } }
  const bounce = [];
  if (['fire', 'soul', 'storm'].includes(look.figurehead.fx)) {
    const bm = new THREE.MeshBasicMaterial({ map: SOFT_GLOW(), color: look.figurehead.palette.glowHex, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }); bm.userData.own = true;
    for (const sg of [-1, 1]) { const pl = new THREE.Mesh(new THREE.PlaneGeometry(L * 0.3, deck * 1.6), bm); pl.position.set(sg * W * 0.36, deck * 0.7, -L * 0.34); pl.rotation.y = (sg * Math.PI) / 2; pl.renderOrder = 5; ship.add(pl); }
    bounce.push(bm);
  }

  // ── standing & running rigging: forestays, backstays, shrouds and ratline rungs ──
  const rigPts = [];
  const rig = (ax, ay, az, bx, by, bz) => rigPts.push(ax, ay, az, bx, by, bz);
  const bowTip = [0, deck + 2 + 0.051 * L, -0.721 * L];
  d.masts.forEach((m, i) => {
    const hx = 0, hy = deck + m.h * 0.95, hz = m.z;
    // forestay / mainstay to the spar ahead, and to the bowsprit for the fore mast
    const ahead = i === 0 ? bowTip : [0, deck + d.masts[i - 1].h * 0.52, d.masts[i - 1].z];
    rig(hx, hy, hz, ahead[0], ahead[1], ahead[2]);
    // spring stay and halyard down to the deck
    rig(hx, hy, hz, 0, deck + 0.8, m.z - (i === 0 ? L * 0.34 : L * 0.06));
    rig(hx, hy, hz, 0, deck + 0.8, m.z + L * 0.04);
    for (const side of [-1, 1]) {
      // backstays to the quarter rails
      rig(hx, hy, hz, side * W * 0.36, deck + 1.5, Math.min(L * 0.47, m.z + L * 0.24));
      // shrouds: masthead to four chain-plate feet along the rail
      const feet = [];
      for (let k = 0; k < 4; k++) {
        const z = m.z + L * 0.02 + k * L * 0.03;
        const t = (z + L / 2) / L;
        feet.push([side * half(t) * 0.94, deck + 1.5, z]);
        rig(side * 0.16, deck + m.h * 0.9, m.z, feet[k][0], feet[k][1], feet[k][2]);
      }
      // ratline rungs between neighbouring shrouds
      for (let r = 1; r <= 8; r++) {
        const f = r / 9;
        for (let k = 0; k < 3; k++) {
          const a = feet[k], b = feet[k + 1];
          const ax = side * 0.16 + (a[0] - side * 0.16) * f, ay = deck + m.h * 0.9 + (a[1] - (deck + m.h * 0.9)) * f, az = m.z + (a[2] - m.z) * f;
          const bx = side * 0.16 + (b[0] - side * 0.16) * f, by = deck + m.h * 0.9 + (b[1] - (deck + m.h * 0.9)) * f, bz = m.z + (b[2] - m.z) * f;
          rig(ax, ay, az, bx, by, bz);
        }
      }
      // running sheets from the yard ends down to the rail
      const yz = deck + m.h * (o.type === 'galleon' ? 0.62 : 0.42), yx = side * W * 0.72;
      rig(yx, yz, m.z + 0.5, side * W * 0.42, deck + 1.5, m.z - L * 0.11);
      rig(yx, yz, m.z + 0.5, side * W * 0.42, deck + 1.5, m.z + L * 0.1);
    }
  });
  const rigGeo = new THREE.BufferGeometry();
  rigGeo.setAttribute('position', new THREE.Float32BufferAttribute(rigPts, 3));
  ship.add(new THREE.LineSegments(rigGeo, new THREE.LineBasicMaterial({ color: '#2b1d12', transparent: true, opacity: 0.9 })));

  // ── ship's bell on a wooden belfry beside the helm ──
  const belfry = new THREE.Group();
  belfry.position.set(0, deck, d.masts[0].z + 1.2);
  belfry.add(box(2.1, 0.18, 0.18, DW, 1.05, 6.4, 0));                 // bracket arm off the fore mast
  belfry.add(box(1.6, 0.15, 0.15, DW, 0.95, 5.85, 0).rotateZ(-0.6));  // diagonal brace
  belfry.add(box(0.86, 0.16, 0.16, DW, 1.34, 6.42, 0));               // crossbeam
  belfry.add(box(0.14, 0.5, 0.14, DW, 1.34, 6.16, 0));                // hanger
  const bellBody = new THREE.Group(); bellBody.position.set(1.34, 5.88, 0);
  const brassMat = mat(BRASS);
  bellBody.add(cyl(0.34, 0.62, 0.72, brassMat, 0, -0.44, 0, 8));
  bellBody.add(cyl(0.63, 0.63, 0.09, brassMat, 0, -0.8, 0, 8));
  bellBody.add(ball(0.17, brassMat, 0, -0.02, 0, 0));
  bellBody.add(mesh(new THREE.TorusGeometry(0.21, 0.04, 4, 8), brassMat, 0, 0.06, 0).rotateX(Math.PI / 2));
  const bellClapper = ball(0.12, mat('#2a2318'), 0, -0.94, 0.02);
  bellBody.add(bellClapper);
  belfry.add(bellBody);
  ship.add(belfry);
  let bellSwing = 0;
  const ring = () => { bellSwing = 1; };

  // ── fixed supply racks on the lower deck: wood, shot and food ──
  const rackY = -d.depth * 0.45;
  const racks = new THREE.Group();
  const barrel = (x, y, z, color, hoop = IRON) => {
    const g = new THREE.Group();
    g.add(cyl(0.56, 0.5, 1.3, mat(color), 0, 0.65, 0, 8));
    for (const hy of [0.28, 0.98]) g.add(cyl(0.58, 0.58, 0.1, mat(hoop), 0, hy, 0, 8));
    g.position.set(x, y, z);
    return g;
  };
  const rackFrame = (x, z, width) => {
    const g = new THREE.Group(); g.position.set(x, rackY, z);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(box(0.16, 1.7, 0.16, DW, (sx * width) / 2, 0.85, sz * 0.8));
    for (const y of [0.1, 0.9, 1.68]) g.add(box(width + 0.2, 0.12, 1.8, DW, 0, y, 0));
    rackFrame.list.push(g);
    racks.add(g);
    return g;
  };
  rackFrame.list = [];
  // wood crate rack (port)
  const woodRack = rackFrame(-W * 0.3, -L * 0.16, W * 0.2);
  for (const [x, z] of [[-0.7, -0.35], [0.7, -0.35], [0, 0.4]]) {
    woodRack.add(box(1.15, 1.0, 1.0, mat('#8a5a30'), x, 0.62, z));
    woodRack.add(box(1.2, 0.1, 1.05, mat('#5d3a1c'), x, 1.12, z));
  }
  // cannonball rack (starboard): two powder barrels and a stack of shot
  const shotRack = rackFrame(W * 0.3, -L * 0.16, W * 0.2);
  shotRack.add(barrel(-1.0, 0.1, -0.2, '#4a3a2a'));
  shotRack.add(barrel(-1.0, 0.1, 0.9, '#4a3a2a'));
  for (let i = 0; i < 3; i++) for (let k = 0; k < 2 - (i === 2 ? 2 : 0); k++) shotRack.add(ball(0.3, mat('#262626'), 0.5 + (i - 1) * 0.62, 0.42 + k * 0.56, 0.35));
  // food rack (centre): sacks and a fish crate
  const foodRack = rackFrame(0, -L * 0.28, W * 0.2);
  foodRack.add(barrel(-0.8, 0.1, 0, '#7a5a34', '#b08d3c'));
  foodRack.add(mesh(new THREE.SphereGeometry(0.62, 7, 5), mat('#d8cba0'), 0.75, 0.75, 0.1, 0));
  foodRack.add(box(1.25, 0.7, 1.0, mat('#7aa0c0'), 0.75, 1.5, 0.1));
  ship.add(racks);

  // ── stern davits with a suspended rowboat ──
  const boat = new THREE.Group();
  boat.position.set(0, deck - 1.65, L / 2 + 2.6);
  boat.add(box(2.3, 1.0, 4.4, mat(WOOD), 0, 0, 0));
  const boatBow = cone(1.15, 2.0, mat(WOOD), 0, 0, -3.1, 4); boatBow.rotation.x = -Math.PI / 2; boat.add(boatBow);
  const boatStern = cone(1.15, 2.0, mat(WOOD), 0, 0, 3.1, 4); boatStern.rotation.x = Math.PI / 2; boat.add(boatStern);
  boat.add(box(1.9, 0.55, 3.8, mat('#2a1a10'), 0, 0.28, 0));
  for (const side of [-1, 1]) boat.add(box(0.14, 0.18, 4.3, mat(BRASS), side * 1.16, 0.6, 0));
  for (const z of [-1.1, 1.1]) boat.add(box(2.0, 0.16, 0.5, mat('#6a4526'), 0, 0.42, z));
  for (const [side, rot] of [[-1, 0.18], [1, -0.18]]) {
    const oar = box(0.12, 0.12, 4.2, mat('#7a5230'), side * 1.35, 0.55, 0.2); oar.rotation.y = rot; boat.add(oar);
  }
  ship.add(boat);
  const davitTips = [];
  for (const side of [-1, 1]) {
    const dav = new THREE.Group();
    dav.position.set(side * W * 0.27, deck + 0.4, L / 2 + 0.3);
    const arm1 = box(0.3, 2.6, 0.3, DW, 0, 1.1, 0.15); arm1.rotation.z = side * 0.28; arm1.rotation.x = -0.18; dav.add(arm1);
    const arm2 = box(0.26, 2.2, 0.26, DW, side * 0.72, 2.0, 0.7); arm2.rotation.z = side * 0.85; arm2.rotation.x = -0.32; dav.add(arm2);
    const tip = new THREE.Vector3(side * 1.24, 2.78, 1.15);
    dav.add(ball(0.19, mat(BRASS), tip.x, tip.y, tip.z));
    ship.add(dav);
    const head = new THREE.Vector3(side * W * 0.27 + tip.x, deck + 0.4 + tip.y, L / 2 + 0.3 + tip.z);
    davitTips.push(head);
    const fall = new THREE.BufferGeometry().setFromPoints([head, new THREE.Vector3(side * 1.05, deck - 1.15, L / 2 + 2.3)]);
    ship.add(new THREE.Line(fall, new THREE.LineBasicMaterial({ color: '#2b1d12' })));
  }

  // ── exterior battle wear: scorch patches, splintered planks, open breach scars ──
  const wear = new THREE.Group();
  const wearTiers = [[], [], []];
  const SCORCH = new THREE.MeshLambertMaterial({ color: '#1a1009', transparent: true, opacity: 0.88, side: THREE.DoubleSide, depthWrite: false });
  const SPLINTER = mat('#6a4426');
  const HOLE = new THREE.MeshBasicMaterial({ color: '#060606', side: THREE.DoubleSide });
  const spots = [
    [0, -1, 0.3, 0.42], [0, 1, 0.55, 0.36], [0, -1, 0.72, 0.3],
    [1, 1, 0.42, 0.5], [1, -1, 0.62, 0.46], [1, 1, 0.24, 0.38],
    [2, -1, 0.48, 0.62], [2, 1, 0.34, 0.52], [2, -1, 0.66, 0.56],
  ];
  spots.forEach(([tier, side, t, s], i) => {
    const z = -L / 2 + t * L;
    const y = deck * 0.15 + (i % 4) * deck * 0.42 + 0.6;
    const g = new THREE.Group();
    g.position.set(side * half(t) * 1.012, y, z);
    g.rotation.y = side < 0 ? -Math.PI / 2 : Math.PI / 2;
    const patch = mesh(new THREE.PlaneGeometry(2.6 * s, 1.7 * s), SCORCH, 0, 0, 0.01);
    patch.rotation.z = ((i % 3) - 1) * 0.35;
    g.add(patch);
    for (let k = 0; k < 3; k++) {
      const sh = box(0.16, 0.9 * s, 0.12, SPLINTER, (k - 1) * 0.72 * s, -0.12 * s, 0.06);
      sh.rotation.z = (k - 1) * 0.3; g.add(sh);
    }
    if (tier === 2) {
      g.add(mesh(new THREE.CircleGeometry(0.62 * s, 7), HOLE, 0, 0.08, 0.02));
      for (let k = 0; k < 5; k++) {
        const spike = cone(0.14, 0.7, SPLINTER, Math.cos(k * 1.26) * 0.78 * s, Math.sin(k * 1.26) * 0.72 * s, 0.07, 4);
        spike.rotation.z = k * 1.26; g.add(spike);
      }
    }
    g.visible = false;
    wearTiers[tier].push(g);
    wear.add(g);
  });
  ship.add(wear);

  // pet on the capstan
  let pet = null;
  if (o.pet) { pet = buildPet(o.pet, { scale: 0.9 }); pet.position.set(0, deck + 1.55, capZ); pet.rotation.y = Math.PI * 0.85; ship.add(pet); }

  // physical deck cargo
  const cargoGroup = new THREE.Group();
  const particles = [];
  (o.cargo || []).forEach((it, i) => {
    const row = Math.floor(i / 2), col = i % 2;
    const x = (col ? 1 : -1) * W * 0.18, z = -L * 0.05 + row * 2.4 - (o.type === 'sloop' ? 4 : 0);
    let m;
    if (it.category === 'keg') {
      m = cyl(0.75, 0.75, 1.6, mat(it.explosive ? '#3a2416' : '#7a5230'), x, deck + 0.8, z, 8);
      if (it.explosive) cargoGroup.add(cyl(0.78, 0.78, 0.25, mat('#b3261e'), x, deck + 1.0, z, 8));
    } else if (it.category === 'skull') m = ball(0.7, mat('#efe6cc'), x, deck + 0.7, z, 1);
    else {
      m = box(1.8, 1.1, 1.1, mat(CARGO_COLORS[it.category] || WOOD), x, deck + 0.55, z);
      cargoGroup.add(box(1.85, 0.2, 1.15, mat(it.curse === 'rage' ? '#ff5a1a' : it.curse === 'sorrows' ? '#3a6ad4' : '#c9a227'), x, deck + 0.9, z));
    }
    cargoGroup.add(m);
    if (it.curse === 'sorrows' || it.curse === 'rage') {
      const n = 24, arr = new Float32Array(n * 3), seeds = [];
      for (let k = 0; k < n; k++) { seeds.push(Math.random()); arr[k * 3] = x; arr[k * 3 + 1] = deck + 1; arr[k * 3 + 2] = z; }
      const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      const pts = new THREE.Points(pg, new THREE.PointsMaterial({ color: it.curse === 'rage' ? '#ff8a2a' : '#7ac8ff', size: it.curse === 'rage' ? 0.35 : 0.25, transparent: true, opacity: 0.9 }));
      pts.userData = { kind: it.curse, x, z, y: deck + 1, seeds };
      particles.push(pts); cargoGroup.add(pts);
    }
  });
  ship.add(cargoGroup);

  // below deck: galley stove, bilge water, hull breaches
  const floorY = -d.depth * 0.45;
  const stovePos = new THREE.Vector3(W * 0.12, floorY, L * 0.02);
  const stove = new THREE.Group();
  stove.position.copy(stovePos);
  stove.add(box(2.4, 1.6, 1.8, mat(IRON), 0, 0.8, 0));
  const grate = box(1.6, 0.4, 0.1, glow('#ff6a1a', 0.9), 0, 0.5, -0.92); stove.add(grate);
  stove.add(cyl(0.25, 0.25, d.depth + deck, mat(IRON), 0.8, (d.depth + deck) / 2 + 1.4, 0.5, 5));
  stove.add(cyl(0.9, 0.8, 0.2, mat('#1a1a1a'), 0, 1.7, 0, 8), box(1.4, 0.1, 0.12, mat(DARK_WOOD), -1.3, 1.72, 0));
  ship.add(stove);
  const bilge = mesh(new THREE.PlaneGeometry(W * 0.62, L * 0.62), new THREE.MeshLambertMaterial({ color: '#2a5a5a', transparent: true, opacity: 0.75, flatShading: true }), 0, floorY + 0.05, 0.03 * L);
  bilge.rotation.x = -Math.PI / 2;
  ship.add(bilge);
  const holdLamp = new THREE.PointLight('#ffb25a', 4, Math.max(30, L * 0.8), 1.2);
  holdLamp.position.set(W * 0.22, floorY + d.depth * 0.8, -L * 0.14);
  ship.add(holdLamp, ball(0.35, glow('#ffcf7a'), holdLamp.position.x, holdLamp.position.y, holdLamp.position.z));
  const breaches = [];
  for (let i = 0; i < 5; i++) {
    const side = i % 2 ? 1 : -1, z = -L * 0.2 + i * L * 0.1;
    const b = new THREE.Group();
    b.position.set(side * (half(0.5) * 0.8), floorY + 1.2 + (i % 3) * 0.5, z);
    b.add(ball(0.7, mat('#0a0a0a'), 0, 0, 0));
    const spray = cone(0.4, 1.6, new THREE.MeshLambertMaterial({ color: '#9ad8ff', transparent: true, opacity: 0.7 }), -side * 0.9, -0.3, 0, 5);
    spray.rotation.z = side * Math.PI / 2; b.add(spray);
    b.userData = { breachIndex: i };
    b.visible = false;
    breaches.push(b); ship.add(b);
  }

  // station anchors (local space)
  const stern = new THREE.Vector3(0, deck + 1, L / 2);
  const stations = {
    helm: { pos: new THREE.Vector3(0, deck + castleH + 5, cabinZ + L * 0.13), look: new THREE.Vector3(0, deck + 2, -L * 1.5) },
    cannons_port: { pos: new THREE.Vector3(-(W / 2 - 3.2), deck + 1.95, gunZ(Math.floor(perSide / 2))), look: new THREE.Vector3(-80, deck + 1, gunZ(Math.floor(perSide / 2))) },
    cannons_starboard: { pos: new THREE.Vector3(W / 2 - 3.2, deck + 1.95, gunZ(Math.floor(perSide / 2))), look: new THREE.Vector3(80, deck + 1, gunZ(Math.floor(perSide / 2))) },
    bilge: { pos: new THREE.Vector3(-W * 0.12, floorY + 3.2, L * 0.22), look: new THREE.Vector3(W * 0.1, floorY + 1, -L * 0.05) },
    crows_nest: { pos: nestPos.clone().add(new THREE.Vector3(0, 2.2, 0)), look: nestPos.clone().add(new THREE.Vector3(0, -6, -120)) },
  };

  // animation
  let furlNow = 1, lastAnimT = 0, capstanSpin = 0, anchoredNow = true, capstanDir = 1;
  const update = (t, { windStrength = 0.6, bilgeLevel = 0, breachCount = 0, furl = 1, anchored = true, hullFrac = 1, dark = 0, lod = 1 } = {}) => {
    const dtU = Math.min(0.05, Math.max(0.001, t - lastAnimT || 0.016));
    lastAnimT = t;
    // cannon recoil kickback
    for (const sideName of ['port', 'starboard']) for (const gun of cannons[sideName]) {
      const u = gun.userData;
      if (u.recoil > 0) u.recoil = Math.max(0, u.recoil - dtU * 3.4);
      gun.position.x = u.baseX - u.side * u.recoil * 0.6;
    }
    // capstan turns while an anchor is raised or dropped
    if (anchored !== anchoredNow) { anchoredNow = anchored; capstanDir = anchored ? 1 : -1; capstanSpin = 1.5; }
    if (capstanSpin > 0) {
      capstanSpin = Math.max(0, capstanSpin - dtU);
      capstan.rotation.y += dtU * 6.4 * capstanDir * (capstanSpin / 1.5);
    }
    furlNow += (furl - furlNow) * 0.08; // sails roll up/down smoothly toward the trim setting
    for (const s of sails) {
      s.scale.y = furlNow;
      s.position.y = s.userData.top - (s.userData.sh * furlNow) / 2;
      const a = s.geometry.attributes.position, b = s.userData.base, bill = 1.2 + windStrength * 2.4;
      for (let i = 0; i < a.count; i++) {
        const x = b[i * 3], y = b[i * 3 + 1];
        const u = x / s.userData.sw + 0.5, v = y / s.userData.sh + 0.5;
        a.array[i * 3 + 2] = -Math.sin(u * Math.PI) * Math.sin(v * Math.PI) * bill * (1 + 0.06 * Math.sin(t * 3 + u * 4));
      }
      a.needsUpdate = true; s.geometry.computeVertexNormals();
    }
    const fa = flag.geometry.attributes.position, fb = flag.userData.base;
    for (let i = 0; i < fa.count; i++) { const x = fb[i * 3]; fa.array[i * 3 + 2] = Math.sin(t * 6 + x * 1.4) * 0.35 * (x + 2) / 4; }
    fa.needsUpdate = true;
    lampLight.intensity = 2.6 + Math.sin(t * 13) * 0.3 + Math.sin(t * 7.3) * 0.3;
    // liveries: sail runes brighten at dusk/night/storm; hull veins pulse; figurehead animates; FX run
    for (const m of sailGlow) m.emissiveIntensity = 0.28 + dark * 1.0 + Math.sin(t * 1.7) * 0.06;
    if (hullSpec) {
      hullMat.emissiveIntensity = hullSpec.veins ? (0.45 + 0.4 * (0.5 + 0.5 * Math.sin(t * 2.1 + Math.sin(t * 0.7) * 2))) * (0.85 + dark * 1.1) : 0.35 + dark * 0.55;
      if (hullMat.iridescence !== undefined) hullMat.iridescence = 0.75 + 0.15 * Math.sin(t * 0.9);
    }
    if (customFh) fh.userData.tick?.(t, dark);
    for (const f of fxs) f.update(t, dtU, { lod, dark });
    for (const bm of bounce) bm.opacity = (0.22 + 0.12 * Math.sin(t * 9) + 0.06 * Math.sin(t * 5.3)) * lod * (0.7 + dark * 0.8);
    grate.material.opacity = 0.75 + Math.sin(t * 9) * 0.15;
    if (pet) pet.userData.update?.(t);
    for (const p of particles) {
      const arr = p.geometry.attributes.position.array, { kind, x, z, y, seeds } = p.userData;
      for (let k = 0; k < seeds.length; k++) {
        const ph = (t * (kind === 'rage' ? 0.7 : 0.9) + seeds[k]) % 1;
        arr[k * 3] = x + Math.sin(seeds[k] * 40) * 0.9 * (kind === 'rage' ? ph : 1);
        arr[k * 3 + 2] = z + Math.cos(seeds[k] * 40) * 0.6;
        arr[k * 3 + 1] = kind === 'rage' ? y + ph * 3.5 : y - ph * 1.1; // embers rise, tears fall
      }
      p.geometry.attributes.position.needsUpdate = true;
    }
    bilge.position.y = floorY + 0.05 + bilgeLevel * (d.depth * 0.9);
    bilge.visible = bilgeLevel > 0.01;
    breaches.forEach((b, i) => (b.visible = i < breachCount));
    // bell: swings on its yoke with a lagging clapper after a ring
    if (bellSwing > 0) {
      bellSwing = Math.max(0, bellSwing - dtU * 1.05);
      bellBody.rotation.x = Math.sin(t * 21) * 0.32 * bellSwing;
      bellClapper.position.z = Math.sin(t * 21 + 1.3) * 0.2 * bellSwing;
    } else {
      bellBody.rotation.x *= 0.88;
      bellClapper.position.z *= 0.88;
    }
    // exterior battle wear: 3 tiers at 75%, 50% and 25% hull
    const wearTier = hullFrac < 0.25 ? 3 : hullFrac < 0.5 ? 2 : hullFrac < 0.75 ? 1 : 0;
    wearTiers.forEach((list, i) => list.forEach((g) => (g.visible = i < wearTier)));
  };

  return { group: ship, dims: d, stations, cannons, wheel, capstan, cannonPose, kick, perSide, stove, stovePos, breaches, update, sails, stern, bell: belfry, ring, wear, boat };
}
