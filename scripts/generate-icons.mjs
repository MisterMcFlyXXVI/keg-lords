// Renders the PWA / apple-touch icons with the pre-installed Playwright Chromium.
// Run: npm run icons   (outputs are committed under public/icons)
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { writeFileSync, mkdirSync } from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const outDir = fileURLToPath(new URL('../public/icons/', import.meta.url));
mkdirSync(outDir, { recursive: true });

const draw = (size, maskable) => `
const c = document.createElement('canvas'); c.width = c.height = ${size}; const x = c.getContext('2d');
const s = ${size}, pad = ${maskable} ? s * 0.16 : 0;
const g = x.createRadialGradient(s/2, s*0.4, s*0.1, s/2, s/2, s*0.75);
g.addColorStop(0, '#5a3820'); g.addColorStop(1, '#1d1108');
x.fillStyle = g; x.fillRect(0, 0, s, s);
for (let i = 0; i < s; i += s/40) { x.fillStyle = 'rgba(0,0,0,' + (0.08 + 0.08 * Math.sin(i)) + ')'; x.fillRect(i, 0, s/120, s); }
x.save(); x.translate(s/2, s/2); const k = (s - pad*2) / 512; x.scale(k, k);
// brass ring
x.lineWidth = 22; x.strokeStyle = '#b08d3c'; x.beginPath(); x.arc(0, 0, 220, 0, Math.PI*2); x.stroke();
x.lineWidth = 6; x.strokeStyle = '#e0c272'; x.beginPath(); x.arc(0, 0, 205, 0, Math.PI*2); x.stroke();
// keg
x.fillStyle = '#8a5a2b'; x.strokeStyle = '#2b1d12'; x.lineWidth = 10;
x.beginPath(); x.moveTo(-95,-130); x.quadraticCurveTo(-140,0,-95,130); x.lineTo(95,130); x.quadraticCurveTo(140,0,95,-130); x.closePath(); x.fill(); x.stroke();
x.strokeStyle = '#c9a227'; x.lineWidth = 16;
for (const y of [-80, 80]) { x.beginPath(); x.moveTo(-118, y); x.quadraticCurveTo(0, y + 10, 118, y); x.stroke(); }
x.strokeStyle = 'rgba(43,29,18,.6)'; x.lineWidth = 5;
for (const xx of [-50, 0, 50]) { x.beginPath(); x.moveTo(xx, -128); x.quadraticCurveTo(xx*1.25, 0, xx, 128); x.stroke(); }
// crown on top
x.fillStyle = '#e0c272'; x.strokeStyle = '#2b1d12'; x.lineWidth = 7;
x.beginPath(); x.moveTo(-80,-140); x.lineTo(-90,-200); x.lineTo(-40,-165); x.lineTo(0,-215); x.lineTo(40,-165); x.lineTo(90,-200); x.lineTo(80,-140); x.closePath(); x.fill(); x.stroke();
// tap & red X
x.fillStyle = '#c9a227'; x.fillRect(-14, 20, 28, 40); x.strokeRect(-14, 20, 28, 40);
x.restore();
c.toDataURL('image/png');`;

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, size, maskable] of [['icon-192.png', 192, false], ['icon-512.png', 512, false], ['icon-maskable-512.png', 512, true], ['apple-touch-icon.png', 180, true]]) {
  const url = await page.evaluate(draw(size, maskable));
  writeFileSync(outDir + name, Buffer.from(url.split(',')[1], 'base64'));
  console.log('wrote', name);
}
await browser.close();
