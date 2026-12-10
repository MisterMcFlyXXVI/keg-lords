// Pooled real-time ship effects: additive/alpha point-sprite particles (flame, embers, smoke, soul
// wisps, spray, foam, frost, petals, motes, sparks) plus jagged lightning arcs. Zero per-frame
// allocation: two fixed Points pools and one fixed line buffer per ship, simulated in ship space.
import * as THREE from 'three';

const VERT = `
attribute float aSize; attribute float aAlpha; attribute vec3 aColor;
uniform float uScale; varying vec3 vC; varying float vA;
void main(){ vC=aColor; vA=aAlpha; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_PointSize=max(aSize*uScale/max(0.5,-mv.z),0.0); gl_Position=projectionMatrix*mv; }`;
const FRAG = `
varying vec3 vC; varying float vA;
void main(){ float d=length(gl_PointCoord-0.5)*2.0; float a=1.0-smoothstep(0.15,1.0,d); a*=a; if(a*vA<0.01) discard; gl_FragColor=vec4(vC,a*vA); }`;

const KINDS = {
  flame: { pool: 0, life: [0.55, 1.05], v: [0, 2.8, 0], sp: [0.6, 0.7, 0.6], s: [1.5, 0.2], c0: '#ffd868', c1: '#ff3a10', a: 0.95, g: 0, drag: 0.6 },
  ember: { pool: 0, life: [1.4, 2.8], v: [0, 2.0, 0], sp: [1.6, 1.0, 1.6], s: [0.3, 0.06], c0: '#fff0b0', c1: '#ff5a10', a: 1, g: -0.4, drag: 0.15, sway: 1.2 },
  smoke: { pool: 1, life: [2.0, 3.4], v: [0, 1.7, 0], sp: [0.5, 0.3, 0.5], s: [0.9, 3.4], c0: '#4a4440', c1: '#1c1a18', a: 0.4, g: -0.1, drag: 0.4, sway: 0.5 },
  spark: { pool: 0, life: [0.25, 0.6], v: [0, 3.0, 0], sp: [3.0, 2.0, 3.0], s: [0.22, 0.04], c0: '#ffffd8', c1: '#ffb030', a: 1, g: 5, drag: 0.1 },
  wisp: { pool: 0, life: [1.5, 2.6], v: [0, 1.5, 0], sp: [0.5, 0.4, 0.5], s: [1.6, 0.3], c0: '#bfffe0', c1: '#2aa060', a: 0.8, g: -0.1, drag: 0.5, sway: 1.0 },
  mote: { pool: 0, life: [2.0, 4.0], v: [0, 0.5, 0], sp: [1.0, 0.5, 1.0], s: [0.3, 0.1], c0: '#ffffff', c1: '#88ffcc', a: 0.85, g: 0, drag: 0.3, sway: 1.6 },
  mist: { pool: 1, life: [3.0, 5.0], v: [0, 0.25, 0], sp: [0.8, 0.1, 0.8], s: [3.0, 6.5], c0: '#bfeee0', c1: '#80c0b0', a: 0.16, g: 0, drag: 0.2, sway: 0.8 },
  drop: { pool: 1, life: [0.7, 1.3], v: [0, 4.5, 0], sp: [1.8, 1.6, 1.8], s: [0.36, 0.28], c0: '#f4fcff', c1: '#a8d8f0', a: 0.85, g: 9.5, drag: 0.05 },
  foam: { pool: 1, life: [1.1, 1.9], v: [0, 0.6, 0], sp: [1.6, 0.3, 1.6], s: [1.2, 3.6], c0: '#ffffff', c1: '#d8f0ff', a: 0.55, g: 0, drag: 0.8 },
  crystal: { pool: 0, life: [2.0, 3.6], v: [0, -0.3, 0], sp: [0.9, 0.3, 0.9], s: [0.3, 0.12], c0: '#ffffff', c1: '#9ae0ff', a: 0.95, g: 0.1, drag: 0.3, sway: 1.3 },
  breath: { pool: 1, life: [1.2, 2.0], v: [0, 0.3, -2.2], sp: [0.4, 0.3, 0.3], s: [0.8, 3.0], c0: '#f4fcff', c1: '#bfe8ff', a: 0.32, g: 0, drag: 0.7, sway: 0.4 },
  petal: { pool: 1, life: [2.6, 4.2], v: [0, -0.5, 0.2], sp: [0.9, 0.2, 0.9], s: [0.5, 0.42], c0: '#ff9ab0', c1: '#c04a68', a: 0.9, g: 0.15, drag: 0.4, sway: 1.8 },
};
const POOL = [200, 110];
const _c = new THREE.Color(), _c1 = new THREE.Color();

export function buildShipFx(spec) {
  const { family, pal, anchors = {}, lanterns = [], L, W, deck, arcPts = [], hasLight = true } = spec;
  if (!family) return null;
  const glowC = new THREE.Color(pal.glowHex), trimC = new THREE.Color(pal.trimHex);
  const group = new THREE.Group(); group.name = 'shipfx';
  const uScale = { value: 600 };
  const pools = POOL.map((n, pi) => {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n), alp = new Float32Array(n);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3)); geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1)); geo.setAttribute('aAlpha', new THREE.BufferAttribute(alp, 1));
    const m = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { uScale }, transparent: true, depthWrite: false, blending: pi === 0 ? THREE.AdditiveBlending : THREE.NormalBlending });
    const pts = new THREE.Points(geo, m); pts.frustumCulled = false; pts.renderOrder = 6 + pi; group.add(pts);
    pts.onBeforeRender = (renderer, scene, camera) => { const h = renderer.getDrawingBufferSize(_sz).y; uScale.value = h / (2 * Math.tan((camera.fov * Math.PI) / 360)); };
    return { n, pts, pos, col, size, alp, age: new Float32Array(n).fill(9), life: new Float32Array(n).fill(1), v: new Float32Array(n * 3), k: new Array(n).fill(null), c0: new Float32Array(n * 3), c1: new Float32Array(n * 3), seed: new Float32Array(n), next: 0, sz: new Float32Array(n).fill(1) };
  });
  // emitters
  const em = [];
  const E = (kind, p, rate, o = {}) => em.push({ kind: KINDS[kind], x: p[0], y: p[1], z: p[2], rate, acc: Math.random(), box: o.box || null, mul: o.mul || 1, c0: o.c0 || null, c1: o.c1 || null, pulse: o.pulse || 0, sz: o.sz || 1 });
  const gl = (k) => _c.set(pal.glowHex).lerp(_c1.set('#ffffff'), k).getStyle();
  const rails = { box: [W * 0.46, 0.3, L * 0.42] };
  const A = (n) => anchors[n] || [];
  if (family === 'fire') {
    for (const p of A('fire')) { E('flame', p, 24, { c0: pal.glowHex }); E('ember', p, 9); E('smoke', p, 3.5); }
    for (const p of A('embers')) E('ember', p, 12);
    for (const p of A('sparks')) E('spark', p, 16);
    for (const p of lanterns) { E('flame', p, 5, { sz: 0.45 }); E('smoke', [p[0], p[1] + 0.4, p[2]], 1.2, { sz: 0.5 }); }
  } else if (family === 'soul') {
    for (const p of A('soul')) { E('wisp', p, 14, { c0: gl(0.55), c1: pal.glowHex }); E('mote', p, 6, { c0: '#ffffff', c1: pal.glowHex }); }
    E('mist', [0, deck + 0.4, 0], 3.2, rails); E('mote', [0, deck + 1.2, 0], 4.5, { ...rails, c1: pal.glowHex });
    for (const p of lanterns) E('wisp', p, 3.2, { sz: 0.5, c0: gl(0.4), c1: pal.glowHex });
  } else if (family === 'water') {
    for (const p of A('spray')) { E('drop', p, 15); E('foam', p, 3.5, { sz: 0.6 }); }
    E('foam', [0, 0.35, -L / 2 + 1.5], 7, { box: [W * 0.18, 0.1, 1.2] }); E('drop', [0, 0.8, -L / 2 + 1.0], 9, { box: [W * 0.2, 0.2, 1.0] });
    E('mote', [0, deck + 2, -L * 0.1], 3, { box: [W * 0.4, 1.5, L * 0.3], c0: '#ffffff', c1: pal.glowHex });
  } else if (family === 'frost') {
    for (const p of A('frost')) { E('breath', p, 8, { pulse: 1 }); E('crystal', p, 8); }
    E('crystal', [0, deck + 4, 0], 8, { box: [W * 0.55, 3, L * 0.45] }); E('mote', [0, deck + 1.5, 0], 5, { ...rails, c0: '#ffffff', c1: '#9ae0ff' });
  } else if (family === 'storm') {
    for (const p of A('arc')) E('spark', p, 6, { c0: '#fffbe0', c1: pal.glowHex });
    E('mote', [0, deck + 6, 0], 2.5, { box: [W * 0.5, 6, L * 0.4], c0: '#fffbe0', c1: pal.glowHex });
  } else if (family === 'petals') {
    for (const p of A('petals')) E('petal', p, 5);
    E('petal', [0, deck + 6, 0], 2.6, { box: [W * 0.5, 2, L * 0.4] });
  } else if (family === 'motes') {
    for (const p of A('motes')) E('mote', p, 8, { c0: '#fff6c8', c1: pal.glowHex });
    E('mote', [0, deck + 3, 0], 2.6, { box: [W * 0.5, 2.5, L * 0.4], c0: '#fff6c8', c1: pal.glowHex });
    for (const p of lanterns) E('mote', p, 2.4, { c0: '#fff6c8', c1: pal.glowHex });
  }
  // lightning arcs (storm): fixed segment buffer, regenerated at ~12 Hz
  let arcs = null;
  if (family === 'storm' && arcPts.length > 1) {
    const ARC = 4, SEG = 9, vcount = ARC * SEG * 2 * 2;
    const g = new THREE.BufferGeometry(); const pos = new Float32Array(vcount * 3), col = new Float32Array(vcount * 3);
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const ls = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); ls.frustumCulled = false; ls.renderOrder = 8; group.add(ls);
    arcs = { ls, pos, col, ARC, SEG, t: 0, flash: 0 };
  }
  let light = null;
  if (hasLight && ['fire', 'soul', 'storm'].includes(family)) { light = new THREE.PointLight(pal.glowHex, 0, 42, 1.4); const p0 = (A('fire')[0] || A('soul')[0] || A('arc')[0] || [0, deck + 2, -L / 2]); light.position.set(p0[0], p0[1] + 0.5, p0[2]); group.add(light); }

  const spawn = (P, e, k) => {
    const K = e.kind, i = P.next; P.next = (P.next + 1) % P.n;
    const r = Math.random;
    P.age[i] = 0; P.life[i] = K.life[0] + (K.life[1] - K.life[0]) * r(); P.k[i] = K; P.seed[i] = r() * 6.28; P.sz[i] = e.sz * (0.7 + r() * 0.6);
    const b = e.box;
    P.pos[i * 3] = e.x + (b ? (r() * 2 - 1) * b[0] : 0) + (r() - 0.5) * 0.25; P.pos[i * 3 + 1] = e.y + (b ? (r() * 2 - 1) * b[1] : 0); P.pos[i * 3 + 2] = e.z + (b ? (r() * 2 - 1) * b[2] : 0) + (r() - 0.5) * 0.25;
    P.v[i * 3] = K.v[0] + (r() * 2 - 1) * K.sp[0]; P.v[i * 3 + 1] = K.v[1] + (r() * 2 - 1) * K.sp[1] * 0.6 + (K.pool === 1 && K.g > 5 ? 0 : 0); P.v[i * 3 + 2] = K.v[2] + (r() * 2 - 1) * K.sp[2];
    _c.set(e.c0 || K.c0); P.c0[i * 3] = _c.r; P.c0[i * 3 + 1] = _c.g; P.c0[i * 3 + 2] = _c.b; _c.set(e.c1 || K.c1); P.c1[i * 3] = _c.r; P.c1[i * 3 + 1] = _c.g; P.c1[i * 3 + 2] = _c.b;
  };
  let tAcc = 0;
  const update = (t, dt, { lod = 1, dark = 0 } = {}) => {
    group.visible = lod > 0.02; if (!group.visible) return;
    dt = Math.min(dt, 0.05); tAcc += dt;
    const k = lod * (0.75 + dark * 0.5);
    for (const e of em) {
      const rate = e.rate * k * (e.pulse ? Math.max(0, Math.sin(t * 0.8)) * 1.6 : 1);
      e.acc += rate * dt; while (e.acc >= 1) { e.acc -= 1; spawn(pools[e.kind.pool], e, k); }
    }
    for (const P of pools) {
      for (let i = 0; i < P.n; i++) {
        const K = P.k[i]; if (!K) continue;
        const age = (P.age[i] += dt), u = age / P.life[i];
        if (u >= 1) { P.k[i] = null; P.alp[i] = 0; P.size[i] = 0; continue; }
        const i3 = i * 3, drag = Math.max(0, 1 - K.drag * dt);
        P.v[i3] *= drag; P.v[i3 + 1] = P.v[i3 + 1] * drag - K.g * dt; P.v[i3 + 2] *= drag;
        const sw = K.sway ? Math.sin(age * 2.2 + P.seed[i]) * K.sway : 0;
        P.pos[i3] += (P.v[i3] + sw) * dt; P.pos[i3 + 1] += P.v[i3 + 1] * dt; P.pos[i3 + 2] += (P.v[i3 + 2] + (K.sway ? Math.cos(age * 1.9 + P.seed[i]) * K.sway * 0.6 : 0)) * dt;
        P.size[i] = (K.s[0] + (K.s[1] - K.s[0]) * u) * P.sz[i];
        P.alp[i] = K.a * Math.min(u * 8, 1) * Math.pow(1 - u, 0.8) * (0.55 + 0.45 * k);
        P.col[i3] = P.c0[i3] + (P.c1[i3] - P.c0[i3]) * u; P.col[i3 + 1] = P.c0[i3 + 1] + (P.c1[i3 + 1] - P.c0[i3 + 1]) * u; P.col[i3 + 2] = P.c0[i3 + 2] + (P.c1[i3 + 2] - P.c0[i3 + 2]) * u;
      }
      const g = P.pts.geometry; g.attributes.position.needsUpdate = true; g.attributes.aSize.needsUpdate = true; g.attributes.aAlpha.needsUpdate = true; g.attributes.aColor.needsUpdate = true;
    }
    if (light) light.intensity = lod * (1.1 + dark * 1.4) * (0.85 + Math.sin(t * 13) * 0.1 + Math.sin(t * 7.1) * 0.08);
    if (arcs) {
      arcs.t -= dt;
      if (arcs.t <= 0) {
        arcs.t = 0.07 + Math.random() * 0.05; const { pos, col, ARC, SEG } = arcs; let o = 0;
        const on = Math.random() < 0.55 + dark * 0.35;
        for (let a = 0; a < ARC; a++) for (let pass = 0; pass < 2; pass++) {
          const A1 = arcPts[(Math.random() * arcPts.length) | 0], B1 = arcPts[(Math.random() * arcPts.length) | 0];
          let px = A1[0], py = A1[1], pz = A1[2];
          for (let s = 1; s <= SEG; s++) {
            const f = s / SEG, jit = (s === SEG ? 0 : 0.55) * (1 - Math.abs(f - 0.5)), nx = A1[0] + (B1[0] - A1[0]) * f + (Math.random() - 0.5) * jit * 3, ny = A1[1] + (B1[1] - A1[1]) * f + (Math.random() - 0.5) * jit * 3, nz = A1[2] + (B1[2] - A1[2]) * f + (Math.random() - 0.5) * jit * 3;
            pos[o * 3] = px; pos[o * 3 + 1] = py; pos[o * 3 + 2] = pz; pos[o * 3 + 3] = nx; pos[o * 3 + 4] = ny; pos[o * 3 + 5] = nz;
            const w = on && Math.hypot(B1[0] - A1[0], B1[1] - A1[1], B1[2] - A1[2]) < L * 0.55 ? 1 : 0, cr = pass ? 0.4 : 1;
            for (let q = 0; q < 2; q++) { col[(o + q) * 3] = (pass ? glowC.r : 1) * w * cr; col[(o + q) * 3 + 1] = (pass ? glowC.g : 0.95) * w * cr; col[(o + q) * 3 + 2] = (pass ? glowC.b : 0.7) * w * cr; }
            px = nx; py = ny; pz = nz; o += 2;
          }
        }
        arcs.ls.geometry.attributes.position.needsUpdate = true; arcs.ls.geometry.attributes.color.needsUpdate = true;
      }
      arcs.ls.visible = lod > 0.1;
    }
  };
  const dispose = () => { for (const P of pools) { P.pts.geometry.dispose(); P.pts.material.dispose(); } if (arcs) { arcs.ls.geometry.dispose(); arcs.ls.material.dispose(); } };
  return { group, update, dispose, hasArcs: !!arcs };
}
const _sz = new THREE.Vector2();
