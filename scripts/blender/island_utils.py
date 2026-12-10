"""Shared helpers for the headless Blender island generators (scripts/blender/build_island_*.py).

Not a generator itself: the CI loop skips *_utils.py. Import it from a generator with
    sys.path.insert(0, str(Path(__file__).resolve().parent)); import island_utils as iu

What lives here
  * coordinate frame: island files use world units (x east, z south, y up). Blender is Z-up, so
    world (x, y, z) <-> Blender (x, -z, y). After the glTF Y-up export the model lands back in
    exactly the same world coordinates, so 1 Blender unit == 1 world unit and the island root sits
    at the origin (the game places it at loc.x, loc.z).
  * stylised vertex-colour shaders: wet dark sand -> warm golden beach -> mossy grass ridges,
    stratified grey/ochre cliffs, weathered timber, plus baked ambient occlusion.
  * a face Builder (flat shaded, per-face colour) with box / frame helpers, timber buildings, piers.
  * export + contact-sheet helpers (front / side / top / 3-4 isometric, Workbench with a Cycles fallback).
"""
import json
import math
import os
import random
import sys
from pathlib import Path

import bpy  # must come first: the pip wheel registers bmesh / mathutils on import
import bmesh
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
DATA = HERE / 'data'
OUT = ROOT / 'public' / 'assets' / 'generated'
OUT.mkdir(parents=True, exist_ok=True)


# ------------------------------------------------------------------ colour
def _lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hexc(h):
    """sRGB hex -> linear RGB tuple (glTF vertex colours are linear)."""
    h = h.lstrip('#')
    return tuple(_lin(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4))


def mix(a, b, t):
    t = max(0.0, min(1.0, t))
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))


def shade(c, k):
    return tuple(min(1.0, v * k) for v in c)


PAL = {k: hexc(v) for k, v in dict(
    wet_sand='#5b5039', foam_sand='#a99871', golden='#e0bd72', dry_sand='#cdaa62',
    cliff_grey='#8d8b85', cliff_dark='#66645f', ochre='#b48b53', ochre_dark='#8a6738',
    moss='#58853a', grass='#7aa146', timber='#8b6a43', timber_dark='#573d26', weathered='#9a8b70',
    plank_light='#a68459', roof='#8d3a29', roof_dark='#672a1f', iron='#34383e', whitewash='#d8cfb8',
    shoal='#8de3d0', shoal_deep='#4db5ad', sea='#2e8ba3', lantern='#ffcf7a').items()}


def _hash01(x, z, seed=0):
    n = math.sin(x * 127.1 + z * 311.7 + seed * 74.7) * 43758.5453
    return n - math.floor(n)


def noise2(x, z, seed=0, scale=0.05):
    """Cheap smooth value noise in [0, 1]."""
    fx, fz = x * scale, z * scale
    ix, iz = math.floor(fx), math.floor(fz)
    tx, tz = fx - ix, fz - iz
    tx, tz = tx * tx * (3 - 2 * tx), tz * tz * (3 - 2 * tz)
    a, b = _hash01(ix, iz, seed), _hash01(ix + 1, iz, seed)
    c, d = _hash01(ix, iz + 1, seed), _hash01(ix + 1, iz + 1, seed)
    return (a + (b - a) * tx) * (1 - tz) + (c + (d - c) * tx) * tz


def ground_shader(h, dshore, nz, x, z):
    """Terrain colour: wet dark sand at the waterline, golden beach, dry dune sand, mossy grass lawns, bare rock on steep faces."""
    n = noise2(x, z, 3, 0.04)
    if nz < 0.72:  # steep: bare stratified rock
        return mix(PAL['cliff_grey'], PAL['ochre'], noise2(x, z, 9, 0.09) + 0.1)
    if h < 0.55 or dshore < 4:
        return mix(PAL['wet_sand'], PAL['foam_sand'], dshore / 4)
    if dshore < 16:
        return mix(PAL['foam_sand'], PAL['golden'], (dshore - 4) / 8 + (n - 0.5) * 0.4)
    if dshore < 34:
        return mix(PAL['golden'], PAL['dry_sand'], (n - 0.2) * 1.2)
    grass = mix(PAL['grass'], PAL['moss'], n + (h - 6) * 0.03)  # ridges / higher ground lean mossy
    return mix(PAL['dry_sand'], grass, (dshore - 34) / 16 + (n - 0.5) * 0.5)


def cliff_shader(layer, nz, y01, rnd):
    """Stratified cliff colour: alternating grey / ochre bands, mossy ledge tops, darker overhang faces."""
    band = PAL['cliff_grey'] if layer % 2 == 0 else PAL['ochre']
    band = mix(band, PAL['cliff_dark'] if layer % 3 == 0 else PAL['ochre_dark'], 0.25 + rnd * 0.25)
    if nz > 0.55:  # ledge / top surface
        return mix(band, PAL['moss'] if y01 < 0.6 else PAL['grass'], 0.75 if y01 < 0.8 else 0.35)
    return shade(band, 0.86 + 0.28 * y01 + (rnd - 0.5) * 0.12)


def timber_shader(rnd, aged=0.3):
    base = mix(PAL['timber'], PAL['plank_light'], rnd)
    return mix(base, PAL['weathered'], aged * rnd)


# ------------------------------------------------------------------ geometry builder
class Builder:
    """Collects flat-shaded faces with a per-face linear colour into one bmesh (-> one named mesh)."""

    def __init__(self, name, seed=1):
        self.name, self.bm = name, bmesh.new()
        self.layer = self.bm.loops.layers.float_color.new('Col')
        self.rnd = random.Random(seed)

    def face(self, pts, col, away=None, up=False):
        """Add one flat face. Winding is fixed here (the faces are not connected, so recalc-normals can't):
        `up` makes the normal point +Z, `away` makes it point away from that Blender-space point."""
        P = [Vector(p) for p in pts]
        n = Vector((0, 0, 0))
        for i in range(1, len(P) - 1):
            n += (P[i] - P[0]).cross(P[i + 1] - P[0])
        if n.length < 1e-9:
            return None
        flip = False
        if up:
            flip = n.z < 0
        elif away is not None:
            flip = (sum(P, Vector()) / len(P) - Vector(away)).dot(n) < 0
        if flip:
            P.reverse()
        try:
            f = self.bm.faces.new([self.bm.verts.new(p) for p in P])
        except ValueError:
            return None
        for lp in f.loops:
            lp[self.layer] = (*col, 1.0)
        return f

    def vary(self, col, amt=0.06):
        return shade(col, 1.0 + (self.rnd.random() - 0.5) * 2 * amt)

    def box(self, frame, c, size, col, jit=0.05, bottom=False, tops=None):
        """Axis-aligned (in the frame) box. c = (lx, height, lz) centre in frame space; size = (w, h, d)."""
        hx, hy, hz = size[0] / 2, size[1] / 2, size[2] / 2
        P = lambda sx, sy, sz: frame.p(c[0] + sx * hx, c[1] + sy * hy, c[2] + sz * hz)  # noqa: E731
        v = {(sx, sy, sz): P(sx, sy, sz) for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)}
        quads = [([(-1, 1, -1), (1, 1, -1), (1, 1, 1), (-1, 1, 1)], 1.0 if tops is None else tops),   # top
                 ([(-1, -1, -1), (1, -1, -1), (1, 1, -1), (-1, 1, -1)], 0.9), ([(1, -1, 1), (-1, -1, 1), (-1, 1, 1), (1, 1, 1)], 0.9),
                 ([(1, -1, -1), (1, -1, 1), (1, 1, 1), (1, 1, -1)], 0.8), ([(-1, -1, 1), (-1, -1, -1), (-1, 1, -1), (-1, 1, 1)], 0.8)]
        if bottom:
            quads.append(([(-1, -1, 1), (1, -1, 1), (1, -1, -1), (-1, -1, -1)], 0.6))
        centre = frame.p(*c)
        for idx, k in quads:
            self.face([v[i] for i in idx], shade(self.vary(col, jit), k), away=centre)

    def to_object(self, material, kind=None):
        bm = self.bm
        mesh = bpy.data.meshes.new(self.name)
        bm.to_mesh(mesh)
        bm.free()
        mesh.materials.append(material)
        for p in mesh.polygons:
            p.use_smooth = False
        ca = mesh.color_attributes
        ca.active_color = ca['Col']      # without an active / render colour the exporter writes a white COLOR_0
        ca.default_color_name = 'Col'
        ob = bpy.data.objects.new(self.name, mesh)
        if kind:
            ob['kind'] = kind
        bpy.context.scene.collection.objects.link(ob)
        return ob


class Frame:
    """Local building / pier frame in *world-ish* three.js terms: lx east-ish, h up, lz south-ish, rotated by
    theta about Y exactly like Object3D.rotation.y, then scaled and placed at (cx, ground, cz)."""

    def __init__(self, cx, cz, ground=0.0, theta=0.0, scale=1.0):
        self.cx, self.cz, self.g, self.th, self.k = cx, cz, ground, theta, scale
        self.c, self.s = math.cos(theta), math.sin(theta)

    def xz(self, lx, lz):
        return (self.cx + (lx * self.c + lz * self.s) * self.k, self.cz + (-lx * self.s + lz * self.c) * self.k)

    def p(self, lx, h, lz):
        x, z = self.xz(lx, lz)
        return (x, -z, self.g + h * self.k)


# ------------------------------------------------------------------ landmass model (mirrors core/islandShape.js heightAt)
class Landmass:
    def __init__(self, data):
        self.polys = data['coastlines']
        self.peaks = data['peaks']
        self.nets = [(p, [(p[i], p[(i + 1) % len(p)]) for i in range(len(p))]) for p in self.polys]
        self.profile = data.get('profile')

    @staticmethod
    def _pip(x, z, poly):
        inside = False
        j = len(poly) - 1
        for i in range(len(poly)):
            xi, zi = poly[i]
            xj, zj = poly[j]
            if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi) + xi:
                inside = not inside
            j = i
        return inside

    def inside(self, x, z):
        return any(self._pip(x, z, p) for p in self.polys)

    def which(self, x, z):
        for i, p in enumerate(self.polys):
            if self._pip(x, z, p):
                return i
        return -1

    def dist(self, x, z, idx=None):
        """Distance to the nearest shoreline segment (of one landmass if idx given, else all)."""
        best = 1e9
        for i, (_, segs) in enumerate(self.nets):
            if idx is not None and i != idx:
                continue
            for (ax, az), (bx, bz) in segs:
                dx, dz = bx - ax, bz - az
                t = max(0.0, min(1.0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz or 1)))
                d = math.hypot(x - ax - dx * t, z - az - dz * t)
                if d < best:
                    best = d
        return best

    def base_height(self, x, z):
        """heightAt() without the shoreline: 6-unit berm plus gaussian peaks (matches islandShape.js, default profile)."""
        h = 6.0
        for p in self.peaks:
            d = math.hypot(x - p['dx'], z - p['dz']) / p['radius']
            if d < 1.6:
                h = max(h, p['height'] * math.exp(-d * d * 1.4))
        return h

    # terraced beach: wet foreshore, step up to the golden beach, riser to the dune shelf, then the berm
    BEACH = [(0, -0.35), (4, 0.45), (11, 0.95), (14, 2.4), (27, 2.9), (30, 4.6)]
    BEACH_END = 38.0

    def height(self, x, z):
        idx = self.which(x, z)
        if idx < 0:
            return -1.0
        d = self.dist(x, z, idx)
        h0 = self.base_height(x, z)
        return self.terrace(d, h0)

    @classmethod
    def terrace(cls, d, h0):
        if d >= cls.BEACH_END:
            return h0
        pts = cls.BEACH + [(cls.BEACH_END, h0)]
        for (d0, h_0), (d1, h_1) in zip(pts, pts[1:]):
            if d <= d1:
                t = (d - d0) / (d1 - d0)
                return min(h0, h_0 + (h_1 - h_0) * t) if d < cls.BEACH_END else h0
        return h0


# ------------------------------------------------------------------ timber buildings, props
def hipped_roof(bd, frame, w, d, y0, rh, col, over=1.12):
    """Hipped roof: four sloped faces over an eave overhang; a short ridge on the long axis (apex if square)."""
    hw, hd = w / 2 * over, d / 2 * over
    rx, rz = (max(hw - hd, 0.0), 0.0) if w >= d else (0.0, max(hd - hw, 0.0))
    top = [(-rx, y0 + rh, -rz), (rx, y0 + rh, -rz), (rx, y0 + rh, rz), (-rx, y0 + rh, rz)]
    base = [(-hw, y0, -hd), (hw, y0, -hd), (hw, y0, hd), (-hw, y0, hd)]
    mid = frame.p(0, y0 - 2, 0)
    for i in range(4):
        j = (i + 1) % 4
        pts = [frame.p(*base[i]), frame.p(*base[j]), frame.p(*top[j])]
        if top[i] != top[j]:
            pts.append(frame.p(*top[i]))
        bd.face(pts, shade(col, 0.74 + 0.1 * (i % 2) + 0.14 * bd.rnd.random()), away=mid)
    bd.face([frame.p(*base[3]), frame.p(*base[2]), frame.p(*base[1]), frame.p(*base[0])], shade(col, 0.4), away=frame.p(0, y0 + rh, 0))


def timber_building(bd, frame, w, d, h, roof_h, wall, roof, porch=False, chimney=False):
    """Plank-walled hut: footing, board-and-batten walls (coloured strips), hipped roof, door and windows on the -z face."""
    bd.box(frame, (0, 0.35, 0), (w + 1.2, 0.7, d + 1.2), PAL['weathered'], 0.08)   # stone footing
    strips = max(3, int(w / 3.2))
    for i in range(strips):  # vertical boards: alternate tone so the wall reads as planks
        x0 = -w / 2 + (i + 0.5) * (w / strips)
        bd.box(frame, (x0, 0.7 + h / 2, 0), (w / strips + 0.02, h, d), shade(wall, 0.9 + 0.2 * (i % 2)) if strips > 3 else wall, 0.04, tops=1.0)
    hipped_roof(bd, frame, w, d, 0.7 + h, roof_h, roof)
    bd.box(frame, (0, 0.7 + h * 0.4, -d / 2 - 0.08), (w * 0.2, h * 0.62, 0.3), PAL['timber_dark'], 0.03)      # door
    for sx in (-0.33, 0.33):
        bd.box(frame, (sx * w, 0.7 + h * 0.58, -d / 2 - 0.08), (w * 0.12, h * 0.26, 0.3), PAL['lantern'] if bd.rnd.random() > 0.55 else PAL['iron'], 0.03)
    if porch:  # shaded verandah on posts
        bd.box(frame, (0, 0.5, -d / 2 - 4.5), (w * 0.96, 0.6, 7.5), PAL['plank_light'], 0.06)
        for sx in (-0.46, 0.46):
            bd.box(frame, (sx * w, 0.7 + h * 0.45, -d / 2 - 7.8), (0.9, h * 0.9, 0.9), PAL['timber_dark'], 0.03)
        bd.box(frame, (0, 0.7 + h * 0.92, -d / 2 - 4.6), (w * 1.0, 0.5, 8.4), roof, 0.06)
    if chimney:
        bd.box(frame, (w * 0.28, 0.7 + h + roof_h * 0.55, d * 0.1), (2.6, roof_h + 3, 2.6), PAL['cliff_dark'], 0.05)


def watchtower(bd, frame):
    """Open timber lookout on four braced legs with a roofed platform (read at 2.5x as the cove's landmark)."""
    for sx in (-1, 1):
        for sz in (-1, 1):
            bd.box(frame, (sx * 5.2, 14, sz * 5.2), (1.3, 28, 1.3), PAL['timber_dark'], 0.03)
    for y in (9, 19):
        for sx in (-1, 1):
            bd.box(frame, (sx * 5.2, y, 0), (0.7, 0.7, 10.4), PAL['timber'], 0.03)
            bd.box(frame, (0, y, sx * 5.2), (10.4, 0.7, 0.7), PAL['timber'], 0.03)
    bd.box(frame, (0, 28.5, 0), (13, 1.2, 13), PAL['plank_light'], 0.05)
    for sx in (-1, 1):
        bd.box(frame, (sx * 6.2, 30, 0), (0.7, 2.4, 12.6), PAL['timber_dark'], 0.03)
        bd.box(frame, (0, 30, sx * 6.2), (12.6, 2.4, 0.7), PAL['timber_dark'], 0.03)
    for sx in (-1, 1):
        for sz in (-1, 1):
            bd.box(frame, (sx * 5.6, 33.6, sz * 5.6), (0.8, 5, 0.8), PAL['timber_dark'], 0.03)
    hipped_roof(bd, frame, 12, 12, 36.2, 7.5, PAL['roof'], over=1.25)
    for i in range(7):  # ladder rungs
        bd.box(frame, (0, 3 + i * 3.6, -5.9), (3.4, 0.5, 0.5), PAL['timber'], 0.03)
    for sx in (-1.6, 1.6):
        bd.box(frame, (sx, 14, -5.9), (0.5, 28, 0.5), PAL['timber'], 0.03)


def barrel(bd, frame, c, r=1.6, h=3.4):
    bd.box(frame, (c[0], c[1] + h / 2, c[2]), (r * 1.6, h, r * 1.6), PAL['timber'], 0.08)
    bd.box(frame, (c[0], c[1] + h * 0.25, c[2]), (r * 1.72, 0.25, r * 1.72), PAL['iron'], 0.02)
    bd.box(frame, (c[0], c[1] + h * 0.75, c[2]), (r * 1.72, 0.25, r * 1.72), PAL['iron'], 0.02)


def crate(bd, frame, c, s=3.2):
    bd.box(frame, (c[0], c[1] + s / 2, c[2]), (s, s, s), PAL['plank_light'], 0.1)


def lantern_post(bd, frame, c, h=9):
    bd.box(frame, (c[0], c[1] + h / 2, c[2]), (0.9, h, 0.9), PAL['timber_dark'], 0.03)
    bd.box(frame, (c[0], c[1] + h + 0.8, c[2]), (1.6, 1.6, 1.6), PAL['lantern'], 0.02)
    bd.box(frame, (c[0], c[1] + h + 2.0, c[2]), (2.2, 0.5, 2.2), PAL['iron'], 0.02)


# ------------------------------------------------------------------ stratified cliff monolith
def monolith(bd, x, z, base, radius, height, seed, strata=None, sides=9):
    """Tall faceted rock: each stratum is a steep face plus a chamfered ledge (beveled look); grey/ochre bands,
    mossy ledge tops low down, leaning and shifting per stratum so the stack reads as sculpted rock, not a tower."""
    rnd = random.Random(seed)
    L = strata or max(2, min(9, round(height / 19)))
    rot0, aspect = rnd.random() * math.tau, 0.8 + rnd.random() * 0.45
    jit = [0.8 + rnd.random() * 0.4 for _ in range(sides)]
    lean = ((rnd.random() - 0.5) * radius * 0.55, (rnd.random() - 0.5) * radius * 0.55)
    dh = height / L
    offs = [(0.0, 0.0)]
    for _ in range(L):  # each stratum drifts a little: overhangs and set-backs
        o = offs[-1]
        offs.append((o[0] + (rnd.random() - 0.5) * radius * 0.16, o[1] + (rnd.random() - 0.5) * radius * 0.16))

    def ring(y, r, ang, lf, off):
        out = []
        for i in range(sides):
            a = rot0 + ang + i / sides * math.tau
            rj = r * jit[i] * (0.92 + 0.16 * rnd.random())
            out.append((x + math.cos(a) * rj * aspect + lean[0] * lf + off[0], -(z + math.sin(a) * rj + lean[1] * lf + off[1]), y))
        return out

    def rad(t):  # t in 0..1 up the monolith
        return radius * (1.08 - 0.66 * t ** 1.1)

    prev = ring(base, radius * 1.12, 0, 0, offs[0])
    for i in range(L):
        t1 = (i + 1) / L
        y1 = base + dh * (i + 1)
        ang = (rnd.random() - 0.5) * 0.4
        grow = 0.9 + rnd.random() * 0.22          # some strata bulge, some recede
        outer = ring(y1 - dh * 0.1, rad(t1) * grow, ang, t1, offs[i + 1])
        inner = ring(y1 + dh * 0.04, rad(t1) * grow * (0.78 + rnd.random() * 0.17), ang, t1, offs[i + 1])
        for ring_a, ring_b, ledge in ((prev, outer, False), (outer, inner, True)):
            for j in range(sides):
                k = (j + 1) % sides
                q = [ring_a[j], ring_a[k], ring_b[k], ring_b[j]]
                col = cliff_shader(i, 0.9 if ledge else 0.2, t1, rnd.random())
                if ledge:
                    bd.face(q, col, up=True)
                else:
                    bd.face(q, col, away=(x + lean[0] * t1 + offs[i + 1][0], -(z + lean[1] * t1 + offs[i + 1][1]), sum(p[2] for p in q) / 4))
        prev = inner
    top = (x + lean[0] + offs[L][0], -(z + lean[1] + offs[L][1]), base + height + dh * 0.7)
    for j in range(sides):
        k = (j + 1) % sides
        bd.face([prev[j], prev[k], top], shade(PAL['cliff_grey'], 1.05 + rnd.random() * 0.12), up=True)


# ------------------------------------------------------------------ materials
def vcol_material(name, rough=0.9, metallic=0.0, alpha=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    attr = nt.nodes.new('ShaderNodeVertexColor')
    attr.layer_name = 'Col'
    nt.links.new(attr.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metallic
    if alpha < 1.0:
        bsdf.inputs['Alpha'].default_value = alpha
        for attr_name, val in (('surface_render_method', 'BLENDED'), ('blend_method', 'BLEND')):
            if hasattr(m, attr_name):
                try:
                    setattr(m, attr_name, val)
                except Exception:
                    pass
    return m


# ------------------------------------------------------------------ baked ambient occlusion
def bake_ao(objs, samples=12, dist=16.0, strength=0.5, seed=7):
    """Per-corner AO baked into the 'Col' attribute: cosine-weighted hemisphere rays against every listed mesh."""
    verts, polys, offset = [], [], 0
    for ob in objs:
        me = ob.data
        co = np.empty(len(me.vertices) * 3, dtype=np.float32)
        me.vertices.foreach_get('co', co)
        verts.extend(map(tuple, co.reshape(-1, 3)))
        for p in me.polygons:
            polys.append(tuple(v + offset for v in p.vertices))
        offset += len(me.vertices)
    tree = BVHTree.FromPolygons(verts, polys, all_triangles=False)
    rnd = random.Random(seed)
    dirs = []
    for _ in range(samples):
        u, v = rnd.random(), rnd.random()
        r, ph = math.sqrt(u), math.tau * v
        dirs.append((r * math.cos(ph), r * math.sin(ph), math.sqrt(max(0.0, 1 - u))))
    for ob in objs:
        me = ob.data
        attr = me.color_attributes['Col']
        n = len(attr.data)
        arr = np.empty(n * 4, dtype=np.float32)
        attr.data.foreach_get('color', arr)
        arr = arr.reshape(-1, 4)
        for poly in me.polygons:
            nrm = Vector(poly.normal)
            up = Vector((0, 0, 1)) if abs(nrm.z) < 0.9 else Vector((1, 0, 0))
            t = nrm.cross(up).normalized()
            b = nrm.cross(t)
            for li in poly.loop_indices:
                vi = me.loops[li].vertex_index
                o = Vector(me.vertices[vi].co) + nrm * 0.25
                hit = 0.0
                for dx, dy, dz in dirs:
                    d = t * dx + b * dy + nrm * dz
                    loc, _, _, dd = tree.ray_cast(o, d, dist)
                    if loc is not None:
                        hit += 1.0 - dd / dist * 0.5
                ao = 1.0 - strength * (hit / samples)
                arr[li, :3] *= ao
        attr.data.foreach_set('color', arr.reshape(-1))


# ------------------------------------------------------------------ export / registry
def count_tris(objs):
    total = 0
    for ob in objs:
        ob.data.calc_loop_triangles()
        total += len(ob.data.loop_triangles)
    return total


def export_glb(path, objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in bpy.context.scene.objects:
        o.select_set(bool(o in objs))
    op = bpy.ops.export_scene.gltf
    props = set(op.get_rna_type().properties.keys())
    want = dict(filepath=str(path), export_format='GLB', export_apply=True, use_selection=True, export_yup=True,
                export_materials='EXPORT', export_cameras=False, export_lights=False, export_extras=True,
                export_colors=True, export_vertex_color='ACTIVE')
    op(**{k: v for k, v in want.items() if k in props})


def register_island(slug, meta):
    """Record the converted island in public/assets/generated/islands.json (the Three.js loader reads it)."""
    f = OUT / 'islands.json'
    cur = json.loads(f.read_text()) if f.exists() else {'islands': {}}
    cur['islands'][slug] = meta
    f.write_text(json.dumps(cur, indent=2, sort_keys=True) + '\n')


# ------------------------------------------------------------------ contact sheet
TILE = 640


def _studio(scene, backdrop):
    world = bpy.data.worlds.new('studio')
    world.use_nodes = True
    bg = world.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (*backdrop, 1)
    bg.inputs['Strength'].default_value = 0.9
    world.color = backdrop
    scene.world = world
    # sun lamps keep the rig scale-independent (the island is ~1000 units across)
    for name, rot, strength in (('key', (math.radians(48), 0, math.radians(35)), 3.2),
                                ('fill', (math.radians(62), 0, math.radians(-120)), 1.1),
                                ('rim', (math.radians(70), 0, math.radians(170)), 0.7)):
        ld = bpy.data.lights.new(name, 'SUN')
        ld.energy = strength
        ld.angle = math.radians(14)  # soft shadows
        lo = bpy.data.objects.new(name, ld)
        lo.rotation_euler = rot
        scene.collection.objects.link(lo)
    # preview-only sea plane (never exported)
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=9000.0)
    lay = bm.loops.layers.float_color.new('Col')
    for f in bm.faces:
        for lp in f.loops:
            lp[lay] = (*PAL['sea'], 1.0)
    mesh = bpy.data.meshes.new('sea')
    bm.to_mesh(mesh)
    bm.free()
    sea = bpy.data.objects.new('preview_sea', mesh)
    sea.location.z = -1.9
    mat = bpy.data.materials.new('sea')
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    em = nt.nodes.new('ShaderNodeEmission')
    vc = nt.nodes.new('ShaderNodeVertexColor')
    vc.layer_name = 'Col'
    nt.links.new(vc.outputs['Color'], em.inputs['Color'])
    nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
    mesh.materials.append(mat)
    scene.collection.objects.link(sea)


def _engine(scene, which):
    r = scene.render
    r.resolution_x = r.resolution_y = TILE
    r.resolution_percentage = 100
    r.image_settings.file_format = 'PNG'
    scene.view_settings.view_transform = 'Standard'
    scene.view_settings.look = 'None'
    if which == 'WORKBENCH':
        r.engine = 'BLENDER_WORKBENCH'
        s = scene.display.shading
        scene.display.render_aa = '8'
        s.light, s.color_type = 'STUDIO', 'VERTEX'
        s.show_shadows, s.shadow_intensity = True, 0.35
        s.show_cavity, s.cavity_type = True, 'BOTH'
        s.show_object_outline = False
        s.background_type = 'WORLD'
    else:
        r.engine = 'CYCLES'
        scene.cycles.device = 'CPU'
        scene.cycles.samples = 24
        scene.cycles.use_denoising = False
        scene.cycles.max_bounces = 3


def render_contact_sheet(out_png, centre=(0, 0, 15), extent=560, backdrop=None):
    """front (from the south), side (from the east), top (north-up), 3/4 isometric (south-east) -> 2x2 PNG."""
    scene = bpy.context.scene
    backdrop = backdrop or PAL['sea']
    _studio(scene, backdrop)
    cam_data = bpy.data.cameras.new('cam')
    cam_data.type = 'ORTHO'
    cam_data.clip_start, cam_data.clip_end = 1, 40000
    cam = bpy.data.objects.new('cam', cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    target = Vector(centre)
    views = [('front', (0, -1400, 220), extent * 0.9), ('side', (1400, 0, 220), extent * 0.9),
             ('top', (0, 0, 1400), extent * 1.0), ('iso', (900, -900, 820), extent * 1.12)]
    tmp = OUT / '_tmp_views'
    tmp.mkdir(exist_ok=True)
    paths = []
    order = [os.environ.get('PREVIEW_ENGINE', 'WORKBENCH').upper(), 'CYCLES']
    engine_used = None
    for eng in order:
        try:
            _engine(scene, eng)
            paths = []
            for name, loc, ortho in views:
                cam.location = loc
                cam_data.ortho_scale = ortho
                if name == 'top':
                    cam.rotation_euler = (0, 0, 0)          # straight down, +Y (north) up the frame
                else:
                    cam.rotation_euler = (target - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
                scene.render.filepath = str(tmp / f'{name}.png')
                bpy.ops.render.render(write_still=True)
                paths.append(scene.render.filepath)
            engine_used = eng
            break
        except Exception as exc:
            print(f'[island] {eng} render failed ({exc}); trying next engine')
    if not paths:
        sys.exit('[island] no render engine worked')
    print('[island] preview engine:', engine_used)
    imgs = []
    for p in paths:
        im = bpy.data.images.load(p)
        w, h = im.size
        a = np.empty(w * h * 4, dtype=np.float32)
        im.pixels.foreach_get(a)
        imgs.append(a.reshape(h, w, 4))
    sheet = np.ones((TILE * 2, TILE * 2, 4), dtype=np.float32)
    for arr, (x, y) in zip(imgs, [(0, TILE), (TILE, TILE), (0, 0), (TILE, 0)]):
        sheet[y:y + TILE, x:x + TILE] = arr
    line = np.array([0.05, 0.06, 0.08, 1.0], dtype=np.float32)
    sheet[TILE - 1:TILE + 1, :] = line
    sheet[:, TILE - 1:TILE + 1] = line
    out = bpy.data.images.new('sheet', TILE * 2, TILE * 2, alpha=False)
    out.colorspace_settings.name = 'sRGB'
    out.pixels.foreach_set(sheet.reshape(-1))
    out.filepath_raw = str(out_png)
    out.file_format = 'PNG'
    out.save()
    for p in tmp.glob('*.png'):
        p.unlink()
    tmp.rmdir()
