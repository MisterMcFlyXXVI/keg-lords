// Visible sun, moon and stars on the sky dome. The dome follows the camera, so these sit at infinity.
import * as THREE from 'three';

const R = 9000;

function glowTex(inner, outer, size = 128) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), h = size / 2;
  const grad = g.createRadialGradient(h, h, 0, h, h, h);
  grad.addColorStop(0, inner); grad.addColorStop(0.18, inner); grad.addColorStop(0.3, outer); grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function moonTex(size = 128) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), h = size / 2;
  const halo = g.createRadialGradient(h, h, h * 0.3, h, h, h);
  halo.addColorStop(0, 'rgba(190,210,255,0.5)'); halo.addColorStop(1, 'rgba(190,210,255,0)');
  g.fillStyle = halo; g.fillRect(0, 0, size, size);
  g.beginPath(); g.arc(h, h, h * 0.3, 0, Math.PI * 2); g.fillStyle = '#e9eefc'; g.fill();
  g.globalCompositeOperation = 'source-atop';
  [[-0.08, -0.05, 0.07], [0.07, 0.06, 0.09], [0.02, -0.12, 0.05], [-0.1, 0.09, 0.05]].forEach(([x, y, r]) => { g.beginPath(); g.arc(h + x * size, h + y * size, r * size * 0.6, 0, Math.PI * 2); g.fillStyle = 'rgba(150,165,200,0.55)'; g.fill(); });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function createSkyCycle(sky) {
  const mk = (tex, scale, blending) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false, blending }));
    s.scale.setScalar(scale); s.renderOrder = -9; sky.add(s); return s;
  };
  const sunGlow = mk(glowTex('rgba(255,250,225,1)', 'rgba(255,190,110,0.35)'), 2600, THREE.AdditiveBlending);
  const moon = mk(moonTex(), 1500, THREE.NormalBlending);
  // stars: a fixed scatter on the upper dome that turns slowly with the hour
  const N = 360, pos = new Float32Array(N * 3);
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < N; i++) { const u = rnd() * 2 - 1, th = rnd() * Math.PI * 2, r = Math.sqrt(1 - u * u); pos.set([r * Math.cos(th) * R, u * R, r * Math.sin(th) * R], i * 3); }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: '#dfe8ff', size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false }));
  stars.renderOrder = -9; stars.frustumCulled = false; sky.add(stars);

  return {
    update(st, rough) {
      const vis = 1 - Math.min(1, rough * 0.9);
      sunGlow.visible = st.sunY > -0.12;
      sunGlow.position.set(st.sun[0] * R, st.sun[1] * R, st.sun[2] * R);
      sunGlow.material.opacity = Math.min(1, (st.sunY + 0.12) * 6) * (0.35 + 0.65 * vis);
      sunGlow.material.color.setRGB(1, 0.78 + 0.22 * Math.min(1, st.sunY * 3), 0.55 + 0.45 * Math.min(1, st.sunY * 3));
      moon.visible = st.moonY > -0.1;
      moon.position.set(st.moon[0] * R, st.moon[1] * R, st.moon[2] * R);
      moon.material.opacity = Math.min(1, (st.moonY + 0.1) * 5) * (0.2 + 0.8 * st.night) * (0.3 + 0.7 * vis);
      stars.material.opacity = Math.max(0, st.night - 0.15) * 1.1 * vis;
      stars.visible = stars.material.opacity > 0.01;
      stars.rotation.z = (st.hour / 24) * Math.PI * 2;
    },
  };
}
