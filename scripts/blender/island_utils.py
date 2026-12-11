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
    shoal='#8de3d0', shoal_deep='#4db5ad', sea='#2e8ba3', lantern='#ffcf7a',
    sandstone='#cdb38a', sandstone_dark='#a98a5a', sandstone_pale='#dfcba1', scrub='#93a257', palm_trunk='#7b5a3a', frond='#4f8a3a', frond_light='#6aa845',
    snow='#f3f8fb', snow_shade='#cfe0ea', ice='#9fd3e6', ice_deep='#5aa9cc', ice_pale='#d6f0f8', rime='#b9cdd8', frost_rock='#5c6670', slush='#6f8896', ash_dark='#3a3330', ash_red='#6b3a2a', ash_grey='#6d6762', bone='#e8dcc0', spring='#6fe0d0').items()}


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


def lava_vein(x, z):
    """0..1 strength of a winding lava crack through (x, z): thin ridged-noise lines, domain-warped so they meander."""
    wx = x + (noise2(x, z, 71, 0.02) - 0.5) * 70.0
    wz = z + (noise2(x, z, 73, 0.02) - 0.5) * 70.0
    v = 1.0 - abs(2.0 * noise2(wx, wz, 75, 0.017) - 1.0)
    return max(0.0, (v - 0.94) / 0.06)


LAVA = (1.0, 0.36, 0.06)
LAVA_HOT = (1.0, 0.62, 0.12)


def ground_shader(h, dshore, nz, x, z, style='lawn'):
    """Terrain colour: wet dark sand at the waterline, golden beach, dry dune sand, mossy grass lawns, bare rock on steep faces."""
    n = noise2(x, z, 3, 0.04)
    if style == 'snow':   # packed snow and glazed ice; slush at the waterline
        if nz < 0.72:
            return mix(PAL['frost_rock'], PAL['rime'], noise2(x, z, 9, 0.09))
        if h < 0.55 or dshore < 4:
            return mix(PAL['slush'], PAL['rime'], dshore / 4)
        c = mix(PAL['snow_shade'], PAL['snow'], 0.45 + (n - 0.5) * 1.2)
        return mix(c, PAL['ice_pale'], max(0.0, noise2(x, z, 6, 0.06) - 0.66) * 2.2)
    if style == 'ash':    # volcanic: black glassy sand, charred slopes, cooled lava with glowing cracks; nothing green
        lv = lava_vein(x, z) if (h > 2.5 and dshore > 10) else 0.0
        if lv > 0.0:
            return mix(PAL['ash_red'], mix(LAVA, LAVA_HOT, noise2(x, z, 77, 0.2)), min(1.0, lv * 1.6))
        if nz < 0.72:
            return mix(hexc('#14110f'), PAL['ash_red'], noise2(x, z, 9, 0.09) * 0.5)
        if h < 0.55 or dshore < 4:
            return mix(hexc('#0d0b0b'), hexc('#1c1816'), dshore / 4)
        c = mix(hexc('#17130f'), PAL['ash_dark'], 0.3 + (n - 0.5) * 1.3)
        return mix(c, PAL['ash_red'], max(0.0, noise2(x, z, 6, 0.05) - 0.66) * 1.6)
    if style == 'dry':    # ochre wilds: baked dunes, dry scrub and red-brown rock
        if nz < 0.72:
            return mix(PAL['ochre_dark'], PAL['ochre'], noise2(x, z, 9, 0.09) + 0.1)
        if h < 0.55 or dshore < 4:
            return mix(PAL['wet_sand'], PAL['foam_sand'], dshore / 4)
        band = mix(PAL['dry_sand'], PAL['ochre'], 0.4 + 0.5 * math.sin(dshore * 0.07 + noise2(x, z, 5, 0.03) * 4))
        return mix(band, PAL['scrub'], max(0.0, (n - 0.55) * 1.8) * min(1.0, (dshore - 18) / 40))
    if nz < 0.72:  # steep: bare stratified rock
        return mix(PAL['cliff_grey'], PAL['ochre'], noise2(x, z, 9, 0.09) + 0.1)
    if h < 0.55 or dshore < 4:
        return mix(PAL['wet_sand'], PAL['foam_sand'], dshore / 4)
    if dshore < 16:
        return mix(PAL['foam_sand'], PAL['golden'], (dshore - 4) / 8 + (n - 0.5) * 0.4)
    if dshore < 34:
        return mix(PAL['golden'], PAL['dry_sand'], (n - 0.2) * 1.2)
    if style == 'sand':  # golden sandbars: banded dune sand with only sparse scrub far from the water
        band = mix(PAL['dry_sand'], PAL['golden'], 0.5 + 0.5 * math.sin(dshore * 0.09 + noise2(x, z, 5, 0.03) * 4))
        return mix(band, PAL['scrub'], max(0.0, (n - 0.62) * 2.2) * min(1.0, (dshore - 40) / 40))
    grass = mix(PAL['grass'], PAL['moss'], n + (h - 6) * 0.03)  # ridges / higher ground lean mossy
    return mix(PAL['dry_sand'], grass, (dshore - 34) / 16 + (n - 0.5) * 0.5)


def cliff_shader(layer, nz, y01, rnd):
    """Stratified cliff colour: alternating grey / ochre bands, mossy ledge tops, darker overhang faces."""
    band = PAL['cliff_grey'] if layer % 2 == 0 else PAL['ochre']
    band = mix(band, PAL['cliff_dark'] if layer % 3 == 0 else PAL['ochre_dark'], 0.25 + rnd * 0.25)
    if nz > 0.55:  # ledge / top surface
        return mix(band, PAL['moss'] if y01 < 0.6 else PAL['grass'], 0.75 if y01 < 0.8 else 0.35)
    return shade(band, 0.86 + 0.28 * y01 + (rnd - 0.5) * 0.12)


def sandstone_shader(layer, nz, y01, rnd):
    """Weathered sandstone: pale / honey / dark bands, wind-blown sand on the ledge tops, shaded undercuts."""
    band = [PAL['sandstone'], PAL['sandstone_dark'], PAL['sandstone_pale']][layer % 3]
    band = mix(band, PAL['ochre_dark'], 0.15 + rnd * 0.2)
    if nz > 0.55:
        return mix(band, PAL['golden'], 0.55)
    return shade(band, 0.82 + 0.3 * y01 + (rnd - 0.5) * 0.1)


def darkrock_shader(layer, nz, y01, rnd):
    """Dark brown-grey ridge rock: cool slate bands with rust streaks, sparse moss only on low ledges."""
    band = [PAL['cliff_grey'], mix(PAL['cliff_grey'], PAL['ochre_dark'], 0.35), mix(PAL['cliff_grey'], (0.1, 0.09, 0.1), 0.35)][layer % 3]
    band = shade(band, 0.55 + 0.25 * y01 + (rnd - 0.5) * 0.12)
    if nz > 0.55:
        return mix(band, hexc('#1a1410'), 0.35) if y01 < 0.3 else shade(band, 1.1)
    return band


def iceberg_shader(layer, nz, y01, rnd):
    """Glacial ice: pale / aqua / deep-blue bands on the faces, snow on every upward-facing top."""
    band = [PAL['ice'], PAL['ice_pale'], PAL['ice_deep']][layer % 3]
    if nz > 0.55:
        return mix(PAL['snow'], PAL['ice_pale'], 0.25 * rnd)
    return shade(mix(band, PAL['rime'], 0.2 * rnd), 0.75 + 0.3 * y01)


def massif_shader(h, nz, x, z, rnd, warm=False, ice=False, dark=False):
    """Unified-terrain rock colour by slope and height: banded slate risers with rust streaks, mossy low ledges that
    fade to bare grey rock higher up. No snow caps."""
    band = [PAL['cliff_grey'], mix(PAL['cliff_grey'], PAL['ochre_dark'], 0.35), mix(PAL['cliff_grey'], (0.08, 0.07, 0.08), 0.4)][int(h // 7) % 3]
    if ice:   # glacier: banded blue-white faces, snow on the ledges
        if nz < 0.62:
            band = [PAL['ice'], PAL['ice_pale'], PAL['ice_deep']][int(h // 9) % 3]
            return shade(mix(band, PAL['rime'], noise2(x, z, 5, 0.1) * 0.4), 0.7 + 0.25 * rnd + min(h, 160) / 160 * 0.12)
        return shade(mix(PAL['snow'], PAL['snow_shade'], noise2(x, z, 7, 0.08)), 0.92 + 0.12 * rnd)
    if dark:   # volcanic massif: black basalt and cinder, rust streaks, glowing lava cracks; no moss, no grass
        lv = lava_vein(x, z)
        if lv > 0.0 and h > 3.0:
            return mix(PAL['ash_red'], mix(LAVA, LAVA_HOT, noise2(x, z, 77, 0.2)), min(1.0, lv * 1.5))
        base = mix(hexc('#100e10'), hexc('#2a2428'), noise2(x, z, 5, 0.12))
        base = mix(base, PAL['ash_red'], max(0.0, noise2(x, z, 6, 0.09) - 0.66) * 1.5)
        return shade(base, (0.75 + 0.35 * rnd) * (1.0 if nz < 0.76 else 1.15))
    if warm:   # tan / honey sandstone massif
        band = mix([PAL['sandstone'], PAL['sandstone_dark'], PAL['sandstone_pale']][int(h // 7) % 3], PAL['cliff_grey'], 0.25)
    if nz < 0.76:
        c = shade(band, 0.5 + 0.22 * rnd + min(h, 220) / 220 * 0.2)
        c = mix(c, PAL['ochre_dark'], max(0.0, noise2(x, z, 5, 0.14) - 0.62) * 1.3)
        return mix(c, PAL['moss'], 0.2) if h < 55 else c
    n = noise2(x, z, 7, 0.08)
    moss = mix(PAL['moss'], PAL['grass'], n)
    t = max(0.0, min(1.0, (h - 35) / 100))
    return shade(mix(moss, shade(band, 0.95), t * 0.85), 0.9 + 0.2 * rnd)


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
    def __init__(self, data, unified=False):
        self.polys = data['coastlines']
        self.peaks = data['peaks']
        self.ridges = self._ridges(data, unified)
        self.nets = [(p, [(p[i], p[(i + 1) % len(p)]) for i in range(len(p))]) for p in self.polys]
        self.profile = data.get('profile')
        self.pads = []   # (x, z, flat radius, blend length, height): graded platforms for big seated buildings (fort keeps)
        self._ridge_top = max([max(r['h']) for r in self.ridges if not r.get('soft')] or [1.0])

    @staticmethod
    def _ridges(data, unified):
        """Directional ridge splines {pts, h, w}: explicit data['ridges'], else (unified=True) one short ridge per
        tall boulder, so every mountain is part of the single displaced terrain mesh and never a stack of cones."""
        if data.get('ridges'):
            return data['ridges']
        if not unified:
            return []
        return [dict(pts=[[f['dx'], f['dz']]], h=[f['height'] * 0.85], w=[f['radius'] * 1.3])
                for f in data['features'] if f['type'] == 'boulder' and f['height'] >= 80]

    TERRACE_STEP = 30.0

    def rock(self, x, z):
        """Height of the ridge massif at (x, z): max over ridge splines of a steep-flanked crest, ridged-noise jag,
        then quantised into stratified terraces (flat ledges joined by steep risers)."""
        best, soft = 0.0, 0.0
        ang, uu = 0.0, 0.0
        for r in self.ridges:
            pts, hs, ws = r['pts'], r['h'], r['w']
            bd, bt = 1e9, 0.0
            if len(pts) == 1:
                bd = math.hypot(x - pts[0][0], z - pts[0][1])
            else:
                for i in range(len(pts) - 1):
                    ax, az = pts[i]
                    dx, dz = pts[i + 1][0] - ax, pts[i + 1][1] - az
                    t = max(0.0, min(1.0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz or 1)))
                    d = math.hypot(x - ax - dx * t, z - az - dz * t)
                    if d < bd:
                        bd, bt = d, i + t
            i0 = min(int(bt), len(pts) - 1)
            i1 = min(i0 + 1, len(pts) - 1)
            f = bt - i0
            hh, ww = hs[i0] + (hs[i1] - hs[i0]) * f, ws[i0] + (ws[i1] - ws[i0]) * f
            ww = max(ww, hh * 0.8)   # never steeper than ~45 degrees on average: no sheer prisms
            u = bd / ww
            if u >= 1.0:
                continue
            if r.get('soft'):   # rolling grassy rise: smooth, no terraces or crags
                soft = max(soft, hh * (1.0 - u * u) ** 1.3)
            else:
                prof = 0.38 * (1.0 - u) ** 1.7 + 0.62 * (1.0 - u * u) ** 1.3   # foot skirt + steeper crest
                if hh * prof > best:
                    best = hh * prof
                    uu = u
                    if len(pts) == 1:
                        px, pz = pts[0]
                    else:
                        px, pz = pts[i0][0] + (pts[i1][0] - pts[i0][0]) * f, pts[i0][1] + (pts[i1][1] - pts[i0][1]) * f
                    ang = math.atan2(z - pz, x - px)
        if best < 5.0:
            return soft
        # believable mountain: a flank that is gentle at the foot and steeper toward the crest, gullies cut into the
        # flanks (ridged noise, stronger higher up), shoulders and benches whose heights wander, no sheer prisms
        wx = x + (noise2(x, z, 17, 0.012) - 0.5) * 64.0
        wz = z + (noise2(x, z, 23, 0.012) - 0.5) * 64.0
        rn = 1.0 - abs(2.0 * noise2(wx, wz, 3, 0.03) - 1.0)
        rn2 = 1.0 - abs(2.0 * noise2(wx, wz, 5, 0.085) - 1.0)
        top = max(1.0, self._ridge_top)
        k = min(1.0, best / top)
        gully = (0.6 * (rn - 0.5) + 0.26 * (rn2 - 0.5)) * (0.25 + 0.75 * k) + 0.5 * (noise2(wx, wz, 61, 0.017) - 0.5) * min(1.0, uu * 3.0 + 0.2)   # + lumpy secondary summits
        # radial spurs and gullies: buttresses run down the flanks from the crest, so no side looks like another
        nrib = 3 + int(_hash01(self.ridges[0]['pts'][0][0], self.ridges[0]['pts'][0][1], 9) * 3)
        rib = abs(math.sin(ang * nrib * 0.5 + 6.0 * noise2(wx, wz, 41, 0.008) + 4.0 * noise2(wx, wz, 43, 0.02)))
        spur = (rib - 0.45) * 0.8 * min(1.0, uu * 2.2) * (1.0 - 0.6 * uu)
        rn3 = 1.0 - abs(2.0 * noise2(x, z, 7, 0.16) - 1.0)    # crag-scale roughness so small peaks are not smooth cones
        best *= 1.0 + gully + spur + (rn3 - 0.5) * 0.16 * min(1.0, uu * 3.0 + 0.3)
        S = max(9.0, min(30.0, top * 0.22)) * (0.75 + 0.5 * noise2(wx, wz, 29, 0.01))   # bench spacing scales with the mountain and drifts
        b2 = best + 7.0 * (noise2(wx, wz, 31, 0.02) - 0.5)
        q = math.floor(b2 / S)
        fr = b2 / S - q
        sm = max(0.0, min(1.0, (fr - 0.35) / 0.65))
        terr = (q + sm * sm * (3 - 2 * sm)) * S
        return max(soft, best * 0.72 + terr * 0.28)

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
            if self.ridges and p['height'] >= 60:   # the ridge splines own the mountains
                continue
            d = math.hypot(x - p['dx'], z - p['dz']) / p['radius']
            if d < 1.6:
                h = max(h, p['height'] * math.exp(-d * d * 1.4))
        return h

    # terraced beach: wet foreshore, step up to the golden beach, riser to the dune shelf, then the berm
    BEACH = [(0, -0.35), (4, 0.45), (11, 0.95), (14, 2.4), (27, 2.9), (30, 4.6)]
    BEACH_END = 38.0

    def height(self, x, z):
        h = self._height_raw(x, z)
        for (px, pz, rf, rb, ph) in self.pads:
            d = math.hypot(x - px, z - pz)
            if d < rf + rb and h >= 0:
                w = 1.0 - max(0.0, (d - rf) / rb)
                w = w * w * (3 - 2 * w)
                h = h * (1 - w) + ph * w
        return h

    def _height_raw(self, x, z):
        idx = self.which(x, z)
        if idx < 0:
            return -1.0
        d = self.dist(x, z, idx)
        h0 = self.base_height(x, z)
        if self.ridges:   # rock rises from the waterline over ~5 units: sea cliffs, not a beach apron
            rk = self.rock(x, z)
            k = max(0.0, min(1.0, (d - 0.5) / (10.0 + 0.55 * rk)))   # taller rock gets a longer foot: no sea walls
            return max(self.terrace(d, h0), rk * k * k * (3 - 2 * k))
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
def monolith(bd, x, z, base, radius, height, seed, strata=None, sides=9, shader=None):
    """Tall faceted rock: each stratum is a steep face plus a chamfered ledge (beveled look); grey/ochre bands,
    mossy ledge tops low down, leaning and shifting per stratum so the stack reads as sculpted rock, not a tower."""
    rnd = random.Random(seed)
    shader = shader or cliff_shader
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
                col = shader(i, 0.9 if ledge else 0.2, t1, rnd.random())
                if ledge:
                    bd.face(q, col, up=True)
                else:
                    bd.face(q, col, away=(x + lean[0] * t1 + offs[i + 1][0], -(z + lean[1] * t1 + offs[i + 1][1]), sum(p[2] for p in q) / 4))
        prev = inner
    top = (x + lean[0] + offs[L][0], -(z + lean[1] + offs[L][1]), base + height + dh * 0.7)
    for j in range(sides):
        k = (j + 1) % sides
        bd.face([prev[j], prev[k], top], shade(PAL['cliff_grey'] if shader is cliff_shader else PAL['sandstone_pale'], 1.05 + rnd.random() * 0.12), up=True)


def crag(bd, x, z, base, radius, height, seed, shader=None, sides=9, rings=5):
    """One faceted rock: a single lofted, jittered, slightly leaning slab with a slanted flat-ish top. For detached
    sea-stack islets and distinct boulders only; mountains are sculpted into the terrain mesh instead."""
    rnd = random.Random(seed)
    shader = shader or darkrock_shader
    rot, asp, tilt, cut = rnd.random() * math.tau, 1.0 + rnd.random() * 0.7, (rnd.random() - 0.5) * 0.7, rnd.random() * math.tau
    jit = [[0.8 + rnd.random() * 0.4 for _ in range(sides)] for _ in range(rings + 1)]

    def vert(i, j):
        t = i / rings
        a = rot + j / sides * math.tau
        r = radius * (1.3 - 0.95 * t ** 1.15 + (0.12 if i % 2 else 0.0) * (1 - t)) * jit[i][j]
        hy = base + height * t ** 0.85 + (math.cos(a - cut) * 0.1 * height if i == rings else 0.0)
        return (x + math.cos(a) * r * asp + tilt * radius * t * 1.3, -(z + math.sin(a) * r), hy)

    P = [[vert(i, j) for j in range(sides)] for i in range(rings + 1)]
    for i in range(rings):
        for j in range(sides):
            k = (j + 1) % sides
            bd.face([P[i][j], P[i][k], P[i + 1][k], P[i + 1][j]], shader(i, 0.2, (i + 1) / rings, rnd.random()),
                    away=(x, -z, base + height * (i + 0.5) / rings))
    bd.face(P[rings], shade(shader(rings, 0.9, 0.9, rnd.random()), 1.08), up=True)


def rock_arch(bd, x, z, theta, inner_w=26.0, rise=36.0, thick=16.0, depth=56.0, base=-3.0, seed=1):
    """Free-standing natural sea arch: faceted rock legs and crown around a tunnel. Local x runs leg to leg; the
    opening faces +-lz. Returns the height of the crown top (for a lookout)."""
    rnd = random.Random(seed)
    fr = Frame(x, z, 0.0, theta, 1.0)
    SH, N = 12.0, 14
    inner, outer = [(-inner_w, base)], [(-inner_w - thick, base)]
    for i in range(N + 1):
        ph = math.pi * i / N
        inner.append((-inner_w * math.cos(ph), SH + math.sin(ph) * (rise - SH)))
        outer.append((-(inner_w + thick) * math.cos(ph), SH + math.sin(ph) * (rise - SH + thick)))
    inner.append((inner_w, base))
    outer.append((inner_w + thick, base))
    jit = lambda pt, a: (pt[0] + (rnd.random() - 0.5) * a, pt[1] + (rnd.random() - 0.5) * a)  # noqa: E731
    skew = lambda pt: (pt[0] + 0.12 * inner_w * math.sin(pt[1] * 0.11 + seed), pt[1] * (0.86 + 0.28 * (pt[0] / (inner_w + thick) * 0.5 + 0.5)))  # noqa: E731  lopsided: one leg taller, crown off-centre
    outer = [pt if pt[1] <= base else skew(pt) for pt in outer]
    inner = [pt if pt[1] <= base else skew(pt) for pt in inner]
    outer = [pt if pt[1] <= base else jit(pt, 9.0) for pt in outer]
    inner = [pt if pt[1] <= base else jit(pt, 6.0) for pt in inner]
    hd = depth / 2
    n = len(inner)
    ctr = fr.p(0, rise * 0.4, 0)
    for i in range(n - 1):
        col = lambda r, y: darkrock_shader(int(y // 8), 0.2, min(1.0, y / (rise + thick)), r)  # noqa: E731
        ym = (outer[i][1] + outer[i + 1][1]) / 2
        quad = lambda a, b, za, zb: [fr.p(a[0], a[1], za), fr.p(b[0], b[1], za), fr.p(b[0], b[1], zb), fr.p(a[0], a[1], zb)]  # noqa: E731
        for zz, away_z in ((-hd, hd * 3), (hd, -hd * 3)):   # front and back rings
            bd.face([fr.p(outer[i][0], outer[i][1], zz), fr.p(outer[i + 1][0], outer[i + 1][1], zz),
                     fr.p(inner[i + 1][0], inner[i + 1][1], zz), fr.p(inner[i][0], inner[i][1], zz)], col(rnd.random(), ym), away=fr.p(0, rise * 0.4, away_z))
        bd.face(quad(inner[i], inner[i + 1], -hd, hd), shade(col(rnd.random(), ym), 0.8), away=fr.p(outer[i][0], outer[i][1], 0))   # tunnel
        bd.face(quad(outer[i], outer[i + 1], -hd, hd), col(rnd.random(), ym), away=ctr)                                           # outer skin
    top = max(pt[1] for pt in outer)
    bd.face([fr.p(pt[0], pt[1], -hd) for pt in (outer[1], outer[-2])] + [fr.p(pt[0], pt[1], hd) for pt in (outer[-2], outer[1])], (0, 0, 0), away=ctr) if False else None
    for sgn in (-1, 1):   # rubble crags at the feet of the legs
        cx, cz = fr.xz(sgn * (inner_w + thick * 0.5), 0)
        crag(bd, cx, cz, base - 1.0, thick * 1.1, 16.0, seed * 7 + sgn, sides=7, rings=3)
    return top


def wreck_hull(bd, x, z, theta, length=64.0, beam=17.0, seed=3):
    """Half-sunk wreck: lofted planked hull listing to one side, open deck with exposed ribs, a snapped mast stump."""
    rnd = random.Random(seed)
    fr = Frame(x, z, 0.0, theta, 1.0)
    ST, roll = 9, 0.28
    wood = lambda r: mix(hexc('#6b5238'), hexc('#8d7350'), r)  # noqa: E731
    sections = []
    for i in range(ST + 1):
        s = i / ST * 2 - 1
        b = beam * (1 - s ** 4) ** 0.6 * (0.45 if i in (0, ST) else 1.0)
        sheer = 4.0 + 5.0 * s * s                 # gunwale rises toward bow and stern
        pts = []
        for fx, fy in ((-1.0, sheer), (-1.0, 0.0), (-0.78, -5.0), (0.0, -8.0), (0.78, -5.0), (1.0, 0.0), (1.0, sheer)):
            pts.append((fx * b, fy + fx * b * roll - 1.5))   # list to one side
        sections.append((s * length / 2, pts))
    for i in range(ST):
        (z0, a), (z1, b2) = sections[i], sections[i + 1]
        for j in range(len(a) - 1):
            bd.face([fr.p(a[j][0], a[j][1], z0), fr.p(a[j + 1][0], a[j + 1][1], z0), fr.p(b2[j + 1][0], b2[j + 1][1], z1), fr.p(b2[j][0], b2[j][1], z1)],
                    bd.vary(wood(rnd.random()), 0.08), away=fr.p(0, 2, (z0 + z1) / 2))
    for z0, pts in sections[1:-1:2]:   # exposed ribs standing up past the broken planking
        for side in (0, -1):
            px, py = pts[side][0], pts[side][1]
            bd.box(fr, (px, py + 3.5, z0), (1.3, 8.0, 1.3), mix(hexc('#a88c62'), hexc('#7d6a48'), rnd.random()), 0.05)
    bd.box(fr, (beam * 0.1, 11.0, -length * 0.12), (2.6, 22.0, 2.6), hexc('#6b5238'), 0.05)   # snapped mast stump
    bd.box(fr, (beam * 0.1, 21.0, -length * 0.12), (1.2, 1.2, 12.0), hexc('#7d6a48'), 0.05)   # yard hanging off it


def whale_ribs(bd, a, b, count, ground_fn, seed=5):
    """A beached whale's skeleton: a row of curved ribs leaning in over a spine of vertebrae. Countable on purpose."""
    rnd = random.Random(seed)
    dx, dz = b[0] - a[0], b[1] - a[1]
    ln = math.hypot(dx, dz) or 1
    ux, uz, nx, nz = dx / ln, dz / ln, -dz / ln, dx / ln
    bone = lambda r: mix(PAL['bone'], hexc('#c9b88f'), r)  # noqa: E731
    for i in range(count):
        t = i / max(1, count - 1)
        px, pz = a[0] + dx * t, a[1] + dz * t
        g = ground_fn(px, pz)
        rh = 20.0 * (1.0 - 0.55 * abs(t - 0.4) / 0.6) * (0.9 + 0.2 * rnd.random())   # biggest ribs mid-body
        prev = None
        for sgm in range(6):
            ph = sgm / 5 * 1.35
            u, y = (1 - math.cos(ph)) * rh * 0.8, math.sin(ph) * rh
            q = (px + nx * u, pz + nz * u, g + y)
            if prev:
                fr = Frame((q[0] + prev[0]) / 2, (q[1] + prev[1]) / 2, 0.0, math.atan2(nx, nz), 1.0)
                bd.box(fr, (0, (q[2] + prev[2]) / 2, 0), (2.0, abs(q[2] - prev[2]) + 1.2, 2.4), bone(rnd.random()), 0.05)
            prev = q
        fr = Frame(px, pz, g, math.atan2(ux, uz), 1.0)
        bd.box(fr, (0, 1.6, 0), (3.2, 3.2, 3.6), bone(rnd.random()), 0.06)   # vertebra


def hot_spring(bd, x, z, ground, radius=14.0, seed=2):
    """Steaming pool ringed with dark stones, set into the snow."""
    rnd = random.Random(seed)
    n = 10
    ring = [(x + math.cos(i / n * math.tau) * radius, -(z + math.sin(i / n * math.tau) * radius), ground + 0.5) for i in range(n)]
    bd.face(ring, mix(PAL['spring'], PAL['ice_deep'], 0.25), up=True)
    for i in range(n):
        a = i / n * math.tau
        fr = Frame(x + math.cos(a) * (radius + 2.5), z + math.sin(a) * (radius + 2.5), ground, a, 1.0)
        bd.box(fr, (0, 1.6, 0), (4.6 + rnd.random() * 2, 3.2 + rnd.random() * 2, 4.0), mix(PAL['frost_rock'], PAL['cliff_dark'], rnd.random()), 0.08)
    for k in range(3):   # steam columns
        a = k / 3 * math.tau + 0.5
        lathe(bd, x + math.cos(a) * radius * 0.4, z + math.sin(a) * radius * 0.4, [(ground + 1, 3.0), (ground + 9, 4.4), (ground + 17, 2.2), (ground + 24, 0.0)],
              5, lambda i, r: mix(PAL['snow'], PAL['ice_pale'], r))


def lathe(bd, x, z, profile, sides, color, lean=(0.0, 0.0)):
    """Surface of revolution: profile = [(y, r), ...] bottom to top; color(i, rnd) per band. lean shifts the top ring."""
    rnd = bd.rnd
    top = profile[-1][0] - profile[0][0] or 1.0
    rings = [[(x + math.cos(j / sides * math.tau + 0.4) * r + lean[0] * (y - profile[0][0]) / top,
               -(z + math.sin(j / sides * math.tau + 0.4) * r + lean[1] * (y - profile[0][0]) / top), y) for j in range(sides)]
             for y, r in profile]
    for i in range(len(rings) - 1):
        for j in range(sides):
            k = (j + 1) % sides
            bd.face([rings[i][j], rings[i][k], rings[i + 1][k], rings[i + 1][j]], bd.vary(color(i, rnd.random()), 0.05),
                    away=(x + lean[0] * 0.5, -(z + lean[1] * 0.5), (profile[i][0] + profile[i + 1][0]) / 2))
    if profile[-1][1] > 0.01:
        bd.face(rings[-1], bd.vary(color(len(rings) - 1, rnd.random()), 0.05), up=True)


def beacon(bd, x, z, base, cold=False):
    """Tall timber fire-brazier tower on a stone base, topped with a glowing amber fire basket."""
    stone = lambda i, r: shade(mix(PAL['cliff_grey'], PAL['cliff_dark'], 0.4), 0.8 + 0.25 * r)  # noqa: E731
    y0 = base
    lathe(bd, x, z, [(y0, 8.6), (y0 + 5.0, 7.4), (y0 + 9.0, 6.0)], 8, stone)
    fr = Frame(x, z, 0.0, 0.0, 1.0)
    pole = y0 + 9.0
    bd.box(fr, (0, pole + 20, 0), (3.2, 40, 3.2), PAL['timber'], 0.06)
    for dy in (4, 14, 24, 33, 39):
        bd.box(fr, (0, pole + dy, 0), (4.0, 1.2, 4.0), PAL['timber_dark'], 0.05)
    for sx in (-1, 1):
        bd.box(fr, (sx * 3.6, pole + 8, 0), (1.1, 16, 1.1), PAL['timber_dark'], 0.05)
    top = pole + 40
    bd.box(fr, (0, top + 0.6, 0), (7.6, 1.2, 7.6), PAL['timber_dark'], 0.05)
    lathe(bd, x, z, [(top + 1.2, 3.0), (top + 4.5, 5.2), (top + 8.0, 5.8)], 6, lambda i, r: PAL['iron'])
    ember, flame, core = (hexc('#3fb8d8'), hexc('#7ff0e0'), hexc('#e8fffb')) if cold else (hexc('#ff7a1c'), hexc('#ffb02e'), hexc('#fff0a0'))
    lathe(bd, x, z, [(top + 4.5, 5.4), (top + 10.0, 5.2), (top + 18.0, 2.4), (top + 26.0, 0.0)], 6,
          lambda i, r: (ember, flame, core)[min(i, 2)], lean=(0.8, 0.0))


def wreck_ribs(bd, a, b, seabed, seed):
    """Row of broken shipwreck ribs, leaning posts and cross planks standing in the shallows from a to b."""
    rnd = random.Random(seed)
    dx, dz = b[0] - a[0], b[1] - a[1]
    ln = math.hypot(dx, dz)
    ux, uz = dx / ln, dz / ln
    nx, nz = -uz, ux
    wood = lambda r: mix(hexc('#b8996a'), hexc('#8a6c45'), r)  # noqa: E731
    n = max(8, round(ln / 4.6))
    for i in range(n + 1):
        t = 0.06 + 0.88 * i / n
        off = (rnd.random() - 0.5) * 6
        px, pz = a[0] + dx * t + nx * off, a[1] + dz * t + nz * off
        h = 7 + rnd.random() * 12
        if i % 3 == 1:   # a curved rib: planks arcing up out of the water
            arc, prev = 4, None
            for sgm in range(arc + 1):
                ph = sgm / arc * 1.25
                u = (1 - math.cos(ph)) * 7.0 * (1 if rnd.random() > -1 else -1)
                q = (px + nx * u, pz + nz * u, seabed + math.sin(ph) * (h + 3) * 1.1)
                if prev:
                    cx, cy, cz = (q[0] + prev[0]) / 2, (q[2] + prev[2]) / 2, (q[1] + prev[1]) / 2
                    seg = Frame(cx, cz, 0.0, math.atan2(nx, nz), 1.0)
                    bd.box(seg, (0, cy, 0), (1.5, abs(q[2] - prev[2]) + 0.6, 2.2 + abs(u) * 0.0), wood(rnd.random()), 0.06)
                prev = q
        else:            # a broken post, leaning
            lean = ((rnd.random() - 0.5) * 2.5, (rnd.random() - 0.5) * 2.5)
            lathe(bd, px, pz, [(seabed, 1.0), (seabed + h * 0.5 + 1.5, 0.95), (seabed + h + 1.5, 0.7)], 4, lambda i, r: wood(r), lean=lean)
        if i % 2 == 0 and i < n:   # low cross plank to the next post
            fr = Frame(px + ux * 3.5, pz + uz * 3.5, 0.0, math.atan2(ux, uz), 1.0)
            bd.box(fr, (0, seabed + 4 + rnd.random() * 3, 0), (1.0, 1.2, 8.0), wood(rnd.random()), 0.06)


def cave_arch(bd, x, z, gfn, theta, seed=1):
    """A cave mouth eroded into a rocky hillside. Faces local -lz (downhill). Irregular, jagged opening (never a clean arch)
    framed by lumpy rock piers and a broken brow, the mass runs deep into the slope and down below the lowest ground
    under it, with rubble at its feet. Returns the footing record used by the build-time check."""
    rnd = random.Random(seed)
    fr0 = Frame(x, z, 0.0, theta, 1.0)
    W = 11.0 + rnd.random() * 4.0
    H = 15.0 + rnd.random() * 6.0
    D = -34.0
    pts = [fr0.xz(i * 2.0, j * 2.0) for i in range(-8, 9) for j in range(-6, 12)]
    g0 = max(gfn(*fr0.xz(0, -2)), 0.0)
    gmin = min(gfn(px, pz) for px, pz in pts)
    drop = max(0.0, g0 - gmin) + 5.0
    fr = Frame(x, z, g0, theta, 1.0)
    # jagged opening: irregular width, lumpy brow, floor that rises into the dark
    n = 9
    op = [(-W * (0.85 + rnd.random() * 0.3), -1.0)]
    for i in range(1, n):
        t = i / n
        ang = math.pi * t
        rx = W * (0.78 + rnd.random() * 0.4)
        ry = H * (0.55 + 0.45 * math.sin(ang)) * (0.8 + rnd.random() * 0.35)
        op.append((-rx * math.cos(ang) * (1.0 + 0.15 * math.sin(i * 2.3 + seed)), 3.0 + ry * math.sin(ang) + (rnd.random() - 0.5) * 3.2))
    op.append((W * (0.85 + rnd.random() * 0.3), -1.0))
    rockc = lambda r: shade(mix(PAL['cliff_dark'], PAL['cliff_grey'], r), 0.82)  # noqa: E731
    black = (0.008, 0.007, 0.007)
    hull = []   # the surrounding rock mass: the opening pushed outward by a rough, uneven amount, down below the ground
    for i, (px, py) in enumerate(op):
        k = 1.0 + (0.45 + rnd.random() * 0.5) * (0.4 if py < 0 else 1.0)
        off = 5.0 + rnd.random() * 8.0
        hull.append((px * k + (off if px > 0 else -off) * 0.7, max(py, 0.0) * k + off * (0.5 if py > 0 else 0.0)))
    hull[0] = (hull[0][0], -drop)
    hull[-1] = (hull[-1][0], -drop)
    hull = [(hx, hy) if hy >= 0 or i in (0, len(hull) - 1) else (hx, 0.0) for i, (hx, hy) in enumerate(hull)]
    cen = fr.p(0, H * 0.6, -D / 2)
    for i in range(len(op) - 1):
        r0 = rnd.random()
        # front face between hull and opening
        bd.face([fr.p(hull[i][0], hull[i][1], rnd.random() * 1.5), fr.p(hull[i + 1][0], hull[i + 1][1], rnd.random() * 1.5), fr.p(op[i + 1][0], op[i + 1][1], 0), fr.p(op[i][0], op[i][1], 0)], rockc(r0), away=fr.p(0, H, D))
        # dark tunnel walls
        bd.face([fr.p(op[i][0], op[i][1], 0), fr.p(op[i + 1][0], op[i + 1][1], 0), fr.p(op[i + 1][0] * 0.8, op[i + 1][1] * 0.9, D * 0.6), fr.p(op[i][0] * 0.8, op[i][1] * 0.9, D * 0.6)], shade(black, 1.0 + r0), away=fr.p(op[i][0], op[i][1], D / 2))
        # outer skin running back into the hillside
        bd.face([fr.p(hull[i][0], hull[i][1], 0), fr.p(hull[i + 1][0], hull[i + 1][1], 0), fr.p(hull[i + 1][0] * 0.9, hull[i + 1][1] * 0.9, D), fr.p(hull[i][0] * 0.9, hull[i][1] * 0.9, D)], rockc(r0 * 0.8), away=cen)
    bd.face([fr.p(px * 0.8, py * 0.9, D * 0.6) for px, py in op], black, away=fr.p(0, 12, D * 2))
    # rubble and fallen blocks at the mouth and either side
    for sgn in (-1, 1):
        cx, cz = fr.xz(sgn * (W + 9 + rnd.random() * 5), -2 + rnd.random() * 6)
        crag(bd, cx, cz, min(gfn(cx, cz), g0) - 4.0, 8.0 + rnd.random() * 5, 10.0 + rnd.random() * 10, seed * 5 + sgn, sides=7, rings=3)
    for k in range(3):
        cx, cz = fr.xz((rnd.random() - 0.5) * W * 2.4, -9 - rnd.random() * 7)
        crag(bd, cx, cz, gfn(cx, cz) - 2.5, 2.5 + rnd.random() * 2.5, 3 + rnd.random() * 3.5, seed * 11 + k, sides=6, rings=2)
    return dict(x=x, z=z, theta=theta, floor=g0, bottom=g0 - drop, W=W, back=fr0.xz(0, 14))


def find_cave_site(lm, f):
    """Best spot on a real hillside near the blueprint's cave point: steep ground with a drop in front. Returns (x, z, theta)."""
    best, bs = None, -1e9
    cx, cz = f['dx'], f['dz']
    for r in range(0, 150, 10):
        for a in range(0, 360, 15):
            x, z = cx + math.cos(math.radians(a)) * r, cz + math.sin(math.radians(a)) * r
            h = lm.height(x, z)
            if h < 6.0 or h > 70.0:
                continue
            gx = (lm.height(x + 5, z) - lm.height(x - 5, z)) / 10.0
            gz = (lm.height(x, z + 5) - lm.height(x, z - 5)) / 10.0
            sl = math.hypot(gx, gz)
            if sl < 0.45:
                continue
            dx, dz = -gx / sl, -gz / sl   # downhill
            front = lm.height(x + dx * 14, z + dz * 14)
            back = lm.height(x - dx * 12, z - dz * 12)
            if front > h - 3.0 or back < h + 5.0 or front < 0.0:
                continue
            sc = min(sl, 1.2) * 20 - r * 0.12 + (h - front) * 0.4
            if sc > bs:
                bs, best = sc, (x, z, math.atan2(-dx, -dz))
    return best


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
    bg.inputs['Strength'].default_value = 1.0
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


def render_contact_sheet(out_png, centre=(0, 0, 15), extent=560, backdrop=None, tall=0.0):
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
    side_ext = max(extent * 0.9, tall * 1.45)  # tall crags must fit the front/side frames
    views = [('front', (0, -1400, 220), side_ext), ('side', (1400, 0, 220), side_ext),
             ('top', (0, 0, 1400), extent * 1.0), ('iso', (900, -900, 820), extent * 1.12)]
    views = [(n, tuple(target + Vector(o)), e) for n, o, e in views]  # offsets are relative to the island centre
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


# ------------------------------------------------------------------ ruins, forts, platforms, shrines (wild / fort / sea-fort islands)
def _stone(rnd, k=1.0):
    return shade(mix(PAL['weathered'], PAL['cliff_grey'], rnd.random()), k * (0.9 + 0.2 * rnd.random()))


def stone_ring(bd, x, z, ground_fn, radius, count, seed, columns=False, altar=True):
    """Ring of standing stones (or fluted columns, some toppled) round a flat altar slab."""
    rnd = random.Random(seed)
    for i in range(count):
        a = i / count * math.tau + rnd.random() * 0.08
        px, pz = x + math.cos(a) * radius, z + math.sin(a) * radius
        g = ground_fn(px, pz)
        fr = Frame(px, pz, g - 0.4, a + rnd.random() * 0.3, 1.0)
        if rnd.random() < 0.18:   # toppled
            bd.box(fr, (0, 1.4, 0), (3.2 if columns else 4.0, 2.6, 13), _stone(rnd), 0.06)
            continue
        h = (13 + rnd.random() * 8) if columns else (9 + rnd.random() * 9)
        w = 2.6 if columns else 3.6 + rnd.random() * 1.6
        bd.box(fr, (0, h / 2, 0), (w, h, w), _stone(rnd), 0.06)
        if columns:
            bd.box(fr, (0, h + 0.6, 0), (w * 1.5, 1.2, w * 1.5), _stone(rnd, 1.1), 0.05)
            bd.box(fr, (0, 0.6, 0), (w * 1.5, 1.2, w * 1.5), _stone(rnd, 0.9), 0.05)
    if altar:
        fr = Frame(x, z, ground_fn(x, z) - 0.2, rnd.random() * 3, 1.0)
        bd.box(fr, (0, 1.0, 0), (11, 2.0, 7), _stone(rnd, 0.9), 0.05)
        bd.box(fr, (0, 2.3, 0), (8, 0.8, 5), _stone(rnd, 1.1), 0.05)


def ruin_wall(bd, a, b, ground_fn, height, seed, thick=3.6):
    """Broken run of dry-stone wall from a to b: blocks of uneven height with gaps."""
    rnd = random.Random(seed)
    ux, uz = b[0] - a[0], b[1] - a[1]
    ln = math.hypot(ux, uz) or 1
    n = max(2, int(ln / 6.5))
    th = math.atan2(ux, uz) - math.pi / 2
    for i in range(n):
        if rnd.random() < 0.16:
            continue
        t = (i + 0.5) / n
        px, pz = a[0] + ux * t, a[1] + uz * t
        h = height * (0.35 + 0.65 * rnd.random())
        fr = Frame(px, pz, ground_fn(px, pz) - 0.5, th, 1.0)
        bd.box(fr, (0, h / 2, 0), (ln / n + 0.3, h, thick), _stone(rnd), 0.07)
        if rnd.random() < 0.3:
            bd.box(fr, (rnd.random() * 2 - 1, h + 0.8, 0), (2.6, 1.6, thick * 0.8), _stone(rnd, 1.1), 0.06)


def obelisk(bd, x, z, ground, height=34.0, seed=3):
    rnd = random.Random(seed)
    fr = Frame(x, z, ground - 0.4, rnd.random() * 3, 1.0)
    bd.box(fr, (0, 1.2, 0), (13, 2.4, 13), _stone(rnd, 0.85), 0.04)
    bd.box(fr, (0, 3.6, 0), (9.5, 2.4, 9.5), _stone(rnd, 0.95), 0.04)
    y = 4.8
    for i in range(4):
        w = 5.4 - i * 0.7
        bd.box(fr, (0, y + height / 8, 0), (w, height / 4, w), _stone(rnd, 1.0 + 0.04 * i), 0.04)
        y += height / 4
    bd.box(fr, (0, y + 1.4, 0), (2.2, 2.8, 2.2), shade(PAL['sandstone_pale'], 1.0), 0.03)


def fort_keep(bd, x, z, ground, radius, theta, seed, towers=4, flag=True):
    """Skeleton fort: crenellated curtain wall round a yard, corner towers, gatehouse facing theta, central keep and a black banner."""
    rnd = random.Random(seed)
    fr = Frame(x, z, ground, theta, 1.0)
    pts = []
    for i in range(towers):
        a = (i / towers) * math.tau + math.pi / towers
        pts.append((math.cos(a) * radius, math.sin(a) * radius))
    for i in range(towers):
        p, q = pts[i], pts[(i + 1) % towers]
        mx, mz = (p[0] + q[0]) / 2, (p[1] + q[1]) / 2
        ln = math.hypot(q[0] - p[0], q[1] - p[1])
        ang = math.atan2(q[0] - p[0], q[1] - p[1]) - math.pi / 2
        gate = i == 0
        sub = Frame(*fr.xz(mx, mz), ground, theta + ang, 1.0)
        if not gate:
            bd.box(sub, (0, 7, 0), (ln, 14, 4), _stone(rnd, 0.8), 0.06)
            for m in range(int(ln / 7)):
                bd.box(sub, (-ln / 2 + 4 + m * 7, 15.4, 0), (3.4, 2.4, 4.4), _stone(rnd, 0.95), 0.05)
        else:
            for sx in (-1, 1):
                bd.box(sub, (sx * ln * 0.34, 7, 0), (ln * 0.3, 14, 4), _stone(rnd, 0.8), 0.06)
            bd.box(sub, (0, 12.5, 0), (ln * 0.4, 3, 4.4), _stone(rnd, 0.9), 0.05)
    for (px, pz) in pts:
        tf = Frame(*fr.xz(px, pz), ground, theta, 1.0)
        bd.box(tf, (0, 11, 0), (10, 22, 10), _stone(rnd, 0.85), 0.06)
        bd.box(tf, (0, 23, 0), (12, 2, 12), _stone(rnd, 1.0), 0.05)
        for sx in (-1, 1):
            for sz in (-1, 1):
                bd.box(tf, (sx * 4.6, 25, sz * 4.6), (2.8, 2.6, 2.8), _stone(rnd, 1.05), 0.05)
        hipped_roof(bd, tf, 7, 7, 24, 7, shade(PAL['roof_dark'], 0.55))
    kf = Frame(x, z, ground, theta, 1.0)
    bd.box(kf, (0, 12, 0), (22, 24, 22), _stone(rnd, 0.78), 0.05)
    bd.box(kf, (0, 25, 0), (25, 2.4, 25), _stone(rnd, 0.95), 0.05)
    for sx in (-1, 1):
        for sz in (-1, 1):
            bd.box(kf, (sx * 10.2, 27.4, sz * 10.2), (4.4, 3.2, 4.4), _stone(rnd, 1.0), 0.05)
    bd.box(kf, (0, 7, -11.1), (6, 11, 0.6), PAL['timber_dark'], 0.03)
    if flag:
        bd.box(kf, (0, 38, 0), (0.9, 24, 0.9), PAL['timber_dark'], 0.03)
        bd.box(kf, (4.6, 46, 0), (9, 5.5, 0.4), hexc('#16161a'), 0.03)
        bd.box(kf, (3.2, 46, 0.3), (2.0, 2.0, 0.2), PAL['bone'], 0.02)


def stilt_platform(bd, x, z, w, d, theta, seed, tower=True, battlements=True, deck=3.6, floor=-4.0):
    """Timber-and-stone platform on pilings standing in the shallows; optional lantern tower and crenellated parapet."""
    rnd = random.Random(seed)
    fr = Frame(x, z, 0.0, theta, 1.0)
    bd.box(fr, (0, deck - 0.8, 0), (w, 1.6, d), PAL['plank_light'], 0.05)
    nx, nz = int(w / 9) + 1, int(d / 9) + 1
    for ix in range(nx + 1):
        for iz in range(nz + 1):
            px, pz = -w / 2 + 2 + ix * ((w - 4) / nx), -d / 2 + 2 + iz * ((d - 4) / nz)
            bd.box(fr, (px, (deck + floor) / 2 - 0.6, pz), (1.8, deck - floor, 1.8), PAL['timber_dark'], 0.04)
    if battlements:
        for sx in (-1, 1):
            bd.box(fr, (sx * w / 2, deck + 2.2, 0), (1.6, 3.4, d), _stone(rnd, 0.85), 0.05)
            bd.box(fr, (0, deck + 2.2, sx * d / 2), (w, 3.4, 1.6), _stone(rnd, 0.85), 0.05)
    if tower:
        bd.box(fr, (0, deck + 11, 0), (13, 22, 13), _stone(rnd, 0.8), 0.05)
        bd.box(fr, (0, deck + 23, 0), (16, 2.2, 16), _stone(rnd, 1.0), 0.05)
        for sx in (-1, 1):
            for sz in (-1, 1):
                bd.box(fr, (sx * 7, deck + 25, sz * 7), (3.2, 3, 3.2), _stone(rnd, 1.0), 0.05)
        bd.box(fr, (0, deck + 27.5, 0), (3, 5, 3), PAL['lantern'], 0.02)
        bd.box(fr, (0, deck + 30.4, 0), (4.4, 0.8, 4.4), PAL['iron'], 0.02)
    for i in range(3):
        crate(bd, fr, (-w / 2 + 5 + i * 3.6, deck + 0.8, d / 2 - 4), s=2.6)


def shrine_gate(bd, x, z, ground, theta, seed, gold=False):
    """Carved stone doorway with steps, set into a rock face (Frame -z is the way in); glow-lit lintel."""
    rnd = random.Random(seed)
    fr = Frame(x, z, ground, theta, 1.0)
    glow = hexc('#e8b83a') if gold else PAL['spring']
    for i in range(3):
        bd.box(fr, (0, 0.5 + i * 0.9, -8 + i * 2.4), (16 - i * 1.5, 1.0, 4.6), _stone(rnd, 0.95 + 0.04 * i), 0.04)
    for sx in (-1, 1):
        bd.box(fr, (sx * 6.2, 9, 0), (3.4, 18, 4), _stone(rnd, 0.85), 0.04)
        bd.box(fr, (sx * 6.2, 18.6, 0), (4.4, 1.4, 5), _stone(rnd, 1.05), 0.04)
    bd.box(fr, (0, 19.6, 0), (17, 3.4, 4.6), _stone(rnd, 0.9), 0.04)
    bd.box(fr, (0, 22.2, 0), (13, 1.8, 4), _stone(rnd, 1.1), 0.04)
    bd.box(fr, (0, 9, 1.2), (8.6, 16.4, 1.0), shade(glow, 0.5), 0.03)
    bd.box(fr, (0, 14.2, -2.4), (5.2, 1.2, 0.5), glow, 0.02)


# ------------------------------------------------------------------ signature structures for wild islands (never towns)
THATCH = '#b99a52'


def _foot(bd, fr, w, d, drop=3.0, col=None):
    """Stone footing that runs from `drop` below the frame's floor up to just above it (keeps small props off the air)."""
    bd.box(fr, (0, -drop / 2 + 0.15, 0), (w, drop + 0.3, d), col or PAL['weathered'], 0.07)


def graveyard(bd, x, z, gfn, seed, count=15, theta=0.0):
    """Walled burial ground: rows of leaning headstones and crosses, a crypt with a pitched roof, a dead tree, a gate."""
    rnd = random.Random(seed)
    W, D = 46.0, 34.0
    base = Frame(x, z, 0.0, theta, 1.0)
    gs = [gfn(*base.xz(i * W / 6 - W / 2, j * D / 4 - D / 2)) for i in range(7) for j in range(5)]
    g0 = max(gs)
    fr = Frame(x, z, g0, theta, 1.0)
    bd.box(fr, (0, -(g0 - min(gs)) / 2 - 0.4, 0), (W + 4, g0 - min(gs) + 1.2, D + 4), shade(PAL['moss'], 0.7), 0.04)   # raised yard
    for sx in (-1, 1):
        for i in range(8):
            px = -W / 2 + i * W / 7
            bd.box(fr, (px, 2.2, sx * D / 2), (1.0, 4.4, 1.0), PAL['iron'], 0.03)
    for sz in (-1, 1):
        for i in range(5):
            if sz == -1 and i == 2:
                continue   # the gate
            bd.box(fr, (sz * W / 2, 2.2, -D / 2 + i * D / 4), (1.0, 4.4, 1.0), PAL['iron'], 0.03)
    bd.box(fr, (0, 3.6, -D / 2), (W, 0.4, 0.4), PAL['iron'], 0.02)
    for n in range(count):
        row, col = divmod(n, 5)
        px, pz = -W / 2 + 7 + col * 8 + (rnd.random() - 0.5) * 1.6, -D / 2 + 7 + row * 8 + (rnd.random() - 0.5) * 1.6
        tf = Frame(*fr.xz(px, pz), g0 + 0.2, theta + (rnd.random() - 0.5) * 0.35, 1.0)
        if rnd.random() < 0.4:   # wooden cross
            bd.box(tf, (0, 3.0, 0), (0.7, 6.0, 0.7), PAL['timber_dark'], 0.05)
            bd.box(tf, (0, 4.4, 0), (3.2, 0.7, 0.7), PAL['timber_dark'], 0.05)
        else:                      # stone
            h = 3.2 + rnd.random() * 2.2
            bd.box(tf, (0, h / 2, 0), (2.6, h, 0.9), _stone(rnd), 0.07)
            bd.box(tf, (0, h + 0.3, 0), (2.9, 0.6, 1.0), _stone(rnd, 1.1), 0.05)
        bd.box(tf, (0, 0.2, 2.0), (2.0, 0.4, 3.6), shade(PAL['moss'], 0.6), 0.1)   # grave mound
    cf = Frame(*fr.xz(W / 2 - 8, D / 2 - 7), g0, theta + math.pi, 1.0)   # crypt
    bd.box(cf, (0, 3.5, 0), (11, 7, 9), _stone(rnd, 0.8), 0.05)
    hipped_roof(bd, cf, 11, 9, 7, 3.6, shade(PAL['roof_dark'], 0.7))
    bd.box(cf, (0, 2.4, -4.6), (3.4, 4.8, 0.5), PAL['iron'], 0.02)
    tt = Frame(*fr.xz(-W / 2 + 6, D / 2 - 6), g0, 0.0, 1.0)   # dead tree
    bd.box(tt, (0, 6, 0), (1.6, 12, 1.6), shade(PAL['timber_dark'], 0.6), 0.05)
    for a in range(3):
        ang = a * 2.1 + 0.4
        bd.box(Frame(*tt.xz(0, 0), g0 + 8 + a, ang, 1.0), (3, 0, 0), (6.5, 0.7, 0.7), shade(PAL['timber_dark'], 0.55), 0.05)


def pirate_camp(bd, x, z, gfn, seed, theta=0.0, tents=3):
    """Abandoned camp: ragged canvas tents, a cold fire ring with log seats, rum casks, a drawn-up rowboat and a tattered flag."""
    rnd = random.Random(seed)
    base = Frame(x, z, 0.0, theta, 1.0)
    for i in range(tents):
        a = (i / tents) * math.tau + 0.5
        px, pz = math.cos(a) * 17, math.sin(a) * 17
        wx, wz = base.xz(px, pz)
        g = gfn(wx, wz)
        tf = Frame(wx, wz, g, theta + a + math.pi / 2, 1.0)
        _foot(bd, tf, 11, 9, 2.0)
        for sx in (-1, 1):
            bd.box(tf, (sx * 5.2, 3.2, 0), (0.6, 6.4, 0.6), PAL['timber_dark'], 0.03)
        hipped_roof(bd, tf, 11, 9, 5.5, 4.6, mix(hexc('#cdbf9a'), hexc('#8d4a35'), (i % 2) * 0.6), over=1.04)
        crate(bd, tf, (-3.8, 0.4, -5.8), s=2.4)
    g0 = gfn(x, z)
    ff = Frame(x, z, g0, theta, 1.0)
    for k in range(9):
        a = k / 9 * math.tau
        bd.box(Frame(*ff.xz(math.cos(a) * 3.6, math.sin(a) * 3.6), g0, a, 1.0), (0, 0.7, 0), (1.6, 1.4, 1.6), _stone(rnd, 0.7), 0.06)
    bd.box(ff, (0, 0.5, 0), (3.2, 0.5, 3.2), hexc('#2a2420'), 0.04)
    for a in (0.6, 2.4, 4.0):
        bd.box(Frame(*ff.xz(math.cos(a) * 7, math.sin(a) * 7), g0, a, 1.0), (0, 0.9, 0), (5.2, 1.8, 1.4), PAL['timber'], 0.07)
    bx, bz = base.xz(-6, 14)
    for i in range(3):
        barrel(bd, Frame(bx + i * 3.2, bz, gfn(bx + i * 3.2, bz), 0.0, 1.0), (0, 0, 0))
    px, pz = base.xz(2, -20)
    pg = gfn(px, pz)
    pf = Frame(px, pz, pg, theta, 1.0)
    bd.box(pf, (0, 18, 0), (0.9, 36, 0.9), PAL['timber_dark'], 0.03)
    bd.box(pf, (3.8, 32, 0), (7.5, 5.2, 0.35), hexc('#17171b'), 0.03)
    bd.box(pf, (2.2, 32, 0.25), (1.6, 1.6, 0.2), PAL['bone'], 0.02)
    rx, rz = base.xz(0, 28)
    rf = Frame(rx, rz, gfn(rx, rz), theta + 0.5, 1.0)   # beached rowboat, bottom-up
    bd.box(rf, (0, 1.4, 0), (5.2, 2.2, 12), PAL['timber'], 0.08)
    bd.box(rf, (0, 2.7, 0), (3.6, 0.5, 9.5), PAL['timber_dark'], 0.05)


def tribal_village(bd, x, z, gfn, seed, theta=0.0, huts=5):
    """Hill village: round thatched huts on stilted plinths, a ringed fire pit, a carved totem pole and drying racks."""
    rnd = random.Random(seed)
    base = Frame(x, z, 0.0, theta, 1.0)
    for i in range(huts):
        a = i / huts * math.tau + rnd.random() * 0.4
        d = 16 + rnd.random() * 9
        wx, wz = base.xz(math.cos(a) * d, math.sin(a) * d)
        g = max(gfn(wx + dx, wz + dz) for dx in (-6, 6) for dz in (-6, 6))
        lo = min(gfn(wx + dx, wz + dz) for dx in (-6, 6) for dz in (-6, 6))
        r = 6.0 + rnd.random() * 1.6
        hf = Frame(wx, wz, g, theta, 1.0)
        bd.box(hf, (0, -(g - lo) / 2 - 1.0, 0), (r * 2.3, g - lo + 2.4, r * 2.3), PAL['weathered'], 0.08)   # footing down to the ground
        lathe(bd, wx, wz, [(g, r), (g + 4.8, r * 0.96)], 10, lambda i_, rr: mix(hexc('#a07a4a'), hexc('#7d5a38'), rr), (0, 0))
        lathe(bd, wx, wz, [(g + 4.6, r * 1.28), (g + 5.2, r * 1.2), (g + 10.6, 0.0)], 10, lambda i_, rr: mix(hexc(THATCH), hexc('#8f7a3c'), rr), (0, 0))
        bd.box(Frame(wx, wz, g, -a - math.pi / 2 + theta, 1.0), (0, 1.8, -r - 0.1), (2.2, 3.6, 0.4), PAL['timber_dark'], 0.03)
    g0 = gfn(x, z)
    ff = Frame(x, z, g0, theta, 1.0)
    for k in range(8):
        a = k / 8 * math.tau
        bd.box(Frame(*ff.xz(math.cos(a) * 3.4, math.sin(a) * 3.4), g0, a, 1.0), (0, 0.6, 0), (1.5, 1.2, 1.5), _stone(rnd, 0.7), 0.06)
    bd.box(ff, (0, 0.4, 0), (3.0, 0.5, 3.0), hexc('#2a2420'), 0.04)
    tx, tz = base.xz(-4, -22)
    tg = gfn(tx, tz)
    tf = Frame(tx, tz, tg, theta, 1.0)
    cols = [hexc('#7d3b2a'), hexc('#d8b45a'), hexc('#2f6e6a'), hexc('#a8332a'), hexc('#d8c8a0')]
    for i in range(5):   # carved totem: stacked faces, wings out at the second tier
        bd.box(tf, (0, 2.6 + i * 5.0, 0), (3.6 - i * 0.2, 5.0, 3.6 - i * 0.2), cols[i % 5], 0.04)
        bd.box(tf, (0, 3.2 + i * 5.0, -1.9), (2.2, 1.0, 0.3), hexc('#1c1713'), 0.02)
    bd.box(tf, (0, 17.5, 0), (11, 1.4, 1.2), cols[1], 0.03)
    for sx in (-1, 1):
        rx, rz = base.xz(sx * 14, 20)
        rf = Frame(rx, rz, gfn(rx, rz), theta, 1.0)
        for p in (-3, 3):
            bd.box(rf, (p, 2.6, 0), (0.6, 5.2, 0.6), PAL['timber_dark'], 0.03)
        bd.box(rf, (0, 5.0, 0), (7.4, 0.5, 0.5), PAL['timber'], 0.03)


def waterfall(bd, x, z, dirx, dirz, gfn, seed, width=8.0):
    """White-and-blue ribbon sliding down the cliff along the terrain surface, with a foam plunge pool at its foot."""
    pts = []
    px, pz = x, z
    ln = math.hypot(dirx, dirz) or 1
    dx, dz = dirx / ln, dirz / ln
    for _ in range(120):
        g = gfn(px, pz)
        if g < 1.2 and pts:
            break
        pts.append((px, pz, g))
        px += dx * 2.4
        pz += dz * 2.4
    if len(pts) < 4:
        return None
    nx, nz = -dz, dx
    prev = None
    for i, (qx, qz, g) in enumerate(pts):
        y = g + 0.9
        w = width * (0.75 + 0.35 * i / len(pts))
        cur = [(qx + nx * w / 2, -(qz + nz * w / 2), y), (qx - nx * w / 2, -(qz - nz * w / 2), y)]
        if prev:
            c = mix(hexc('#cfeff7'), hexc('#5fb7d6'), (i % 3) / 3)
            bd.face([prev[0], prev[1], cur[1], cur[0]], bd.vary(c, 0.05), up=True)
        prev = cur
    qx, qz, g = pts[-1]
    for k in range(10):
        a0, a1 = k / 10 * math.tau, (k + 1) / 10 * math.tau
        R = width * 1.15
        bd.face([(qx, -qz, 0.5), (qx + math.cos(a0) * R, -(qz + math.sin(a0) * R), 0.5), (qx + math.cos(a1) * R, -(qz + math.sin(a1) * R), 0.5)],
                hexc('#e9fbff') if k % 2 else hexc('#7fd3e8'), up=True)
    return pts[0]


def skull_rock(bd, x, z, ground, theta, seed, size=1.0):
    """A cliff carved by nature (and a little help) into a giant skull facing the sea: cranium, brow, eye sockets, nose, jaw, teeth."""
    rnd = random.Random(seed)
    k = size
    fr = Frame(x, z, ground - 1.0, theta, k)
    bone = mix(PAL['bone'], PAL['cliff_grey'], 0.35)
    bd.box(fr, (0, 14, 2), (34, 20, 30), shade(bone, 0.95), 0.05)       # cranium
    bd.box(fr, (0, 25, 2), (28, 6, 24), shade(bone, 1.06), 0.05)
    bd.box(fr, (0, 6, -2), (28, 12, 24), shade(bone, 0.88), 0.05)       # face
    for sx in (-1, 1):
        bd.box(fr, (sx * 8.5, 14, -14.4), (9, 8, 3), hexc('#0d0d10'), 0.02)           # eye sockets
        bd.box(fr, (sx * 8.5, 17.6, -13.8), (11, 2.2, 3.6), shade(bone, 1.1), 0.04)   # brow
        bd.box(fr, (sx * 8.5, 14, -13.2), (3.4, 3.4, 1.4), hexc('#e8b83a') if rnd.random() < 0.5 else hexc('#7fe8d0'), 0.02)   # glinting gems
    bd.box(fr, (0, 8, -14.4), (4.2, 5.0, 3), hexc('#0d0d10'), 0.02)         # nose
    bd.box(fr, (0, 1.6, -4), (24, 4, 22), shade(bone, 0.8), 0.05)            # jaw
    for i in range(7):
        bd.box(fr, (-10.5 + i * 3.5, 3.6, -15.4), (2.4, 3.6, 1.8), shade(bone, 1.12), 0.03)
    bd.box(fr, (0, -2.5, 0), (40, 6, 36), shade(PAL['weathered'], 0.9), 0.05)


def lighthouse_ruin(bd, x, z, ground, seed, tiers=9, lit=False):
    """Broken striped lighthouse: tapering tiers, one wall sheared away, a bent lantern cage and rubble round the foot."""
    rnd = random.Random(seed)
    fr = Frame(x, z, ground - 1.0, rnd.random() * 3, 1.0)
    bd.box(fr, (0, 0.5, 0), (20, 3.4, 20), _stone(rnd, 0.8), 0.04)
    h = 0.0
    for i in range(tiers):
        w = 14.0 - i * 1.0
        th = 6.2
        col = hexc('#d9d3c4') if i % 2 == 0 else hexc('#a8442f')
        if i >= tiers - 2:   # sheared top: only half of the last tiers stand
            bd.box(fr, (w * 0.22, 3.0 + h + th / 2, 0), (w * 0.56, th * (1 - 0.3 * (i - tiers + 2)), w), shade(col, 0.9), 0.05)
        else:
            bd.box(fr, (0, 3.0 + h + th / 2, 0), (w, th, w), shade(col, 0.95 + 0.08 * rnd.random()), 0.03)
        h += th
    bd.box(fr, (0, 3.0 + h + 0.4, 0), (10, 0.8, 10), PAL['iron'], 0.02)
    for sx in (-1, 1):
        for sz in (-1, 1):
            bd.box(fr, (sx * 4.2 + (1.2 if sx > 0 else 0), 3.0 + h + 3, sz * 4.2), (0.5, 5.6, 0.5), PAL['iron'], 0.02)
    if lit:
        bd.box(fr, (0, 3.0 + h + 3, 0), (3, 3, 3), PAL['lantern'], 0.02)
    for i in range(7):
        a = rnd.random() * math.tau
        r = 13 + rnd.random() * 8
        bd.box(Frame(*fr.xz(math.cos(a) * r, math.sin(a) * r), ground - 0.6, a, 1.0), (0, 1.0, 0), (3.4, 2.2, 3.4), _stone(rnd, 0.9), 0.07)


def cannon_battery(bd, x, z, gfn, theta, seed, n=4):
    """Seaward-facing gun line: stone parapet with embrasures, iron cannons on wooden carriages, shot piles."""
    rnd = random.Random(seed)
    L = 9.0 * n
    base = Frame(x, z, 0.0, theta, 1.0)
    gs = [gfn(*base.xz(-L / 2 + i * L / 8, j)) for i in range(9) for j in (-6, 0, 6)]
    g0 = max(gs)
    fr = Frame(x, z, g0, theta, 1.0)
    bd.box(fr, (0, -(g0 - min(gs)) / 2 - 0.5, 0), (L + 6, g0 - min(gs) + 1.6, 16), PAL['weathered'], 0.06)
    for i in range(n * 2 + 1):
        if i % 2 == 0:
            bd.box(fr, (-L / 2 + i * L / (n * 2), 3.2, -7), (L / (n * 2) + 0.2, 6.4, 2.4), _stone(rnd, 0.85), 0.05)
    bd.box(fr, (0, 1.0, -7), (L, 2.0, 2.4), _stone(rnd, 0.8), 0.05)
    for i in range(n):
        cx = -L / 2 + (i + 0.5) * L / n
        bd.box(fr, (cx, 1.4, -3.4), (3.0, 1.6, 5.2), PAL['timber'], 0.06)
        bd.box(fr, (cx, 2.5, -5.0), (1.9, 1.9, 8.0), PAL['iron'], 0.03)
        bd.box(fr, (cx, 2.5, -9.4), (2.5, 2.5, 1.0), PAL['iron'], 0.03)
    for i in range(3):
        for j in range(3 - i):
            bd.box(fr, (L / 2 - 1.5 + j * 1.8 + i * 0.9, 1.0 + i * 1.6, 4.2), (1.5, 1.5, 1.5), PAL['iron'], 0.03)


def mast_wreck(bd, x, z, ground, seed, theta=0.0):
    """A ship's mainmast driven into the headland: yard, shredded sail, trailing shrouds, hull planks strewn about."""
    rnd = random.Random(seed)
    fr = Frame(x, z, ground - 1.0, theta, 1.0)
    bd.box(fr, (0, 1.0, 0), (9, 2.2, 9), _stone(rnd, 0.8), 0.04)
    bd.box(fr, (0, 21, 0), (2.0, 42, 2.0), PAL['timber'], 0.04)
    bd.box(fr, (0, 33, 0), (22, 1.2, 1.2), PAL['timber_dark'], 0.04)
    bd.box(fr, (-2, 27, 0.2), (14, 10, 0.3), mix(hexc('#cdbf9a'), hexc('#7a6a58'), 0.3), 0.05)
    bd.box(fr, (6, 24, 0.2), (4, 4.5, 0.3), mix(hexc('#cdbf9a'), hexc('#7a6a58'), 0.5), 0.05)
    for sx in (-1, 1):
        bd.box(Frame(*fr.xz(sx * 5.4, 0), ground + 8, 0.0, 1.0), (0, 0, 0), (0.35, 22, 0.35), PAL['iron'], 0.02)
    for i in range(8):
        a = rnd.random() * math.tau
        r = 8 + rnd.random() * 18
        pf = Frame(*fr.xz(math.cos(a) * r, math.sin(a) * r), ground - 0.8, a + 0.6, 1.0)
        bd.box(pf, (0, 0.8 + rnd.random() * 1.4, 0), (1.2, 0.7, 7 + rnd.random() * 6), PAL['timber'], 0.08)


# ================================================================== palms
def palm(bd, x, z, ground, seed, height=26.0):
    """Low-poly coastal palm: a leaning five-sided banded trunk and a crown of drooping, tapered fronds."""
    rnd = random.Random(seed)
    lean = rnd.random() * math.tau
    bend = (0.12 + rnd.random() * 0.14) * height
    segs, sides = 3, 5
    rings = []
    for k in range(segs + 1):
        t = k / segs
        cx, cz = x + math.cos(lean) * bend * t * t, z + math.sin(lean) * bend * t * t
        r = 1.7 - 0.8 * t
        ring = [(cx + math.cos(i / sides * math.tau) * r, -(cz + math.sin(i / sides * math.tau) * r), ground + height * t) for i in range(sides)]
        rings.append((ring, (cx, cz)))
    for k in range(segs):
        col = iu_shade = shade(PAL['palm_trunk'], 0.8 + 0.3 * (k % 2) + rnd.random() * 0.08)
        for i in range(sides):
            j = (i + 1) % sides
            q = [rings[k][0][i], rings[k][0][j], rings[k + 1][0][j], rings[k + 1][0][i]]
            ax, az = rings[k][1]
            bd.face(q, col, away=(ax, -az, sum(p[2] for p in q) / 4))
    cx, cz = rings[-1][1]
    top = ground + height
    for f in range(7):
        a = f / 7 * math.tau + rnd.random() * 0.4
        L = height * (0.62 + rnd.random() * 0.14)
        ux, uz = math.cos(a), math.sin(a)
        px, pz = -uz, ux
        spine = [(0.0, 0.0), (0.4 * L, 0.16 * L), (0.78 * L, 0.06 * L), (L, -0.2 * L)]
        wid = (1.1, 3.4, 2.8, 0.2)
        pts = [((cx + ux * d, cz + uz * d), top + 1.0 + dy) for d, dy in spine]
        col = mix(PAL['frond'], PAL['frond_light'], rnd.random())
        for k in range(3):
            (ax_, az_), ay = pts[k]
            (bx_, bz_), by = pts[k + 1]
            q = [(ax_ + px * wid[k], -(az_ + pz * wid[k]), ay), (bx_ + px * wid[k + 1], -(bz_ + pz * wid[k + 1]), by),
                 (bx_ - px * wid[k + 1], -(bz_ - pz * wid[k + 1]), by), (ax_ - px * wid[k], -(az_ - pz * wid[k]), ay)]
            bd.face(q, shade(col, 0.85 + 0.25 * k / 3), up=True)


# ================================================================== whole-island generator
def _smooth(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


class IslandBuild:
    """Builds one island GLB (+ preview) from scripts/blender/data/island_<slug>.json.

    Sub-meshes: Terrain_Ground, Cliffs_Obstacle, Dock_Pier, Props_Structures (+ Shoals_Water, DockSlip_n).
    Options: style 'granite' | 'sandstone'; plank_step / piling_step to spend fewer triangles on long piers;
    palms=True bakes 3 palms per palm_grove feature into Props_Structures (and tells the loader to skip the
    procedural palm_grove flora for this island)."""

    def __init__(self, slug, style='granite', tri_budget=15000, plank_step=3.4, piling_step=17.0, palms=False,
                 decor=False, palms_per_grove=3, stack_strata=None, ao_samples=10, rock=None, unified=False, arch=False, rock_step=7):
        self.slug, self.style, self.budget = slug, style, tri_budget
        self.plank_step, self.piling_step, self.palms, self.decor = plank_step, piling_step, palms, decor
        self.palms_per_grove, self.stack_strata, self.ao_samples = palms_per_grove, stack_strata, ao_samples
        self.rock, self.unified, self.arch = rock, unified, arch
        self.rock_step = rock_step
        self.data = json.loads((DATA / f'island_{slug}.json').read_text())
        self.lm = Landmass(self.data, unified)
        if unified and self.lm.ridges:   # tall boulders that stand on the island are sculpted into the terrain, not stacked prisms
            for f in self.data['features']:
                if f['type'] == 'boulder' and f['height'] >= 60 and self.lm.inside(f['dx'], f['dz']):
                    self.lm.ridges.append(dict(pts=[[f['dx'], f['dz']]], h=[f['height'] * 0.95], w=[max(f['radius'] * 2.6, f['height'] * 0.9)]))
                    f['_ridged'] = True
            # lone cones get satellite summits and a saddle, so no island is one smooth pyramid
            for r_ in list(self.lm.ridges):
                if len(r_['pts']) == 1 and not r_.get('soft') and r_['h'][0] >= 30 and r_['w'][0] <= 90:
                    hr = random.Random(int(abs(r_['pts'][0][0]) * 7 + abs(r_['pts'][0][1]) * 13 + 3))
                    for _ in range(2):
                        a_ = hr.random() * math.tau
                        d_ = r_['w'][0] * (0.35 + hr.random() * 0.25)
                        self.lm.ridges.append(dict(pts=[[r_['pts'][0][0] + math.cos(a_) * d_, r_['pts'][0][1] + math.sin(a_) * d_]], h=[r_['h'][0] * (0.55 + hr.random() * 0.25)], w=[r_['w'][0] * 0.55]))
            self.lm._ridge_top = max([max(r['h']) for r in self.lm.ridges if not r.get('soft')] or [1.0])
        PADR = {'tavern': 31, 'shipwright': 31, 'trading_post': 31, 'lookout': 18, 'merchant_stall': 12, 'shrine_gate': 16, 'skull_rock': 22, 'graveyard': 34, 'pirate_camp': 26, 'tribal_village': 38, 'cannon_battery': 26, 'lighthouse_ruin': 14}
        for f in self.data['features']:
            rr = PADR.get(f['type'])
            if rr:   # grade a platform under any seated building that would straddle a slope
                rr *= f.get('size', 1.0)
                hs_ = [self.lm._height_raw(f['dx'] + math.cos(a) * d, f['dz'] + math.sin(a) * d) for d in (0, rr * 0.5, rr) for a in (0, 1.57, 3.14, 4.71)]
                if max(hs_) - min(hs_) > 2.5 and self.lm._height_raw(f['dx'], f['dz']) > 2:
                    self.lm.pads.append((f['dx'], f['dz'], rr * 1.4, 40.0, 0.5 * (sum(hs_) / len(hs_) + max(hs_[:5]))))
            if f['type'] == 'fort_keep':
                r = (f.get('radius', 46.0) + 8) * 1.45
                ring_ = [self.lm._height_raw(f['dx'] + math.cos(a) * r * 0.55, f['dz'] + math.sin(a) * r * 0.55) for a in (0, 1.57, 3.14, 4.71)]
                self.lm.pads.append((f['dx'], f['dz'], r, 95.0, max(0.5 * (self.lm._height_raw(f['dx'], f['dz']) + sum(ring_) / 4) - 2.0, 8.0)))
        self.rock_bd = None
        self.deck_top, self.deck_w = 3.4, 10.4
        self.slips, self.deco = [], []
        self.seated = []
        self.caves = []
        self.tag = f'[island_{slug}]'

    # ---- terrain
    def inward_normal(self, poly, i, idx):
        n = len(poly)
        ax, az = poly[(i - 1) % n]
        bx, bz = poly[(i + 1) % n]
        tx, tz = bx - ax, bz - az
        ln = math.hypot(tx, tz) or 1
        nx, nz = -tz / ln, tx / ln
        px, pz = poly[i]
        if not self.lm._pip(px + nx * 3, pz + nz * 3, self.lm.polys[idx]):
            nx, nz = -nx, -nz
        return nx, nz

    def build_terrain(self):
        from mathutils import geometry
        lm, data = self.lm, self.data
        bd = Builder('Terrain_Ground', seed=11)
        self.rock_bd = Builder('Cliffs_Obstacle', seed=21)   # steep faces of the unified massif join the obstacle mesh
        rings = (4, 11, 14, 27, 30, 38, 46)
        for idx, poly in enumerate(lm.polys):
            pts, seen = [], set()

            def add(x, z):
                key = (round(x / 4.5), round(z / 4.5))
                if key not in seen:
                    seen.add(key)
                    pts.append((x, z))

            for x, z in poly:
                add(x, z)
            nb = len(pts)
            for d in rings:
                for i in range(len(poly)):
                    nx, nz = self.inward_normal(poly, i, idx)
                    x, z = poly[i][0] + nx * d, poly[i][1] + nz * d
                    if lm._pip(x, z, lm.polys[idx]) and abs(lm.dist(x, z, idx) - d) < 0.3 * d + 2:
                        add(x, z)
            xs, zs = [p[0] for p in poly], [p[1] for p in poly]
            for gx in range(int(min(xs)), int(max(xs)), 22):
                for gz in range(int(min(zs)), int(max(zs)), 22):
                    x, z = gx + (gz % 44) * 0.25, gz
                    if lm._pip(x, z, lm.polys[idx]) and lm.dist(x, z, idx) > 52:
                        add(x, z)
            if lm.ridges:   # dense, jittered grid over the massif so terraces and risers resolve into faceted rock
                rj = random.Random(5 + idx)
                xs0, xs1, zs0, zs1 = min(xs), max(xs), min(zs), max(zs)
                for gx in range(int(xs0), int(xs1), self.rock_step):
                    for gz in range(int(zs0), int(zs1), self.rock_step):
                        x, z = gx + rj.uniform(-0.35, 0.35) * self.rock_step, gz + rj.uniform(-0.35, 0.35) * self.rock_step
                        if lm._pip(x, z, lm.polys[idx]) and lm.dist(x, z, idx) > 5 and lm.rock(x, z) > 6:
                            add(x, z)
            for p in data['peaks']:
                if not lm._pip(p['dx'], p['dz'], lm.polys[idx]) or (lm.ridges and p['height'] >= 60):
                    continue
                for a in range(0, 360, 45):
                    for rr in (0.35 * p['radius'], 0.8 * p['radius']):
                        x, z = p['dx'] + math.cos(math.radians(a)) * rr, p['dz'] + math.sin(math.radians(a)) * rr
                        if lm._pip(x, z, lm.polys[idx]) and lm.dist(x, z, idx) > 40:
                            add(x, z)
                add(p['dx'], p['dz'])
            vo, _, fo, _, _, _ = geometry.delaunay_2d_cdt([Vector((x, z)) for x, z in pts], [(i, (i + 1) % nb) for i in range(nb)], [], 1, 1e-3)
            hs = [lm.height(v.x, v.y) for v in vo]
            gstyle = 'sand' if self.style == 'sandstone' else (self.style if self.style in ('snow', 'ash', 'dry') else 'lawn')
            for f in fo:
                P = [(vo[i].x, -vo[i].y, max(hs[i], -0.35)) for i in f]
                if len(P) < 3:
                    continue
                a, b, c = (Vector(p) for p in P[:3])
                nrm = (b - a).cross(c - a)
                if nrm.length < 1e-9:
                    continue
                nrm.normalize()
                cx, cz = sum(p[0] for p in P) / 3, -sum(p[1] for p in P) / 3
                hm = sum(p[2] for p in P) / 3
                if lm.ridges and hm > 9.0:
                    col = massif_shader(hm, abs(nrm.z), cx, cz, bd.rnd.random(), warm=(self.rock == 'sandstone' or self.style == 'sandstone'), ice=(self.rock == 'ice'), dark=(self.rock == 'dark'))
                    (self.rock_bd if abs(nrm.z) < 0.62 else bd).face(P, col, up=True)
                    continue
                col = ground_shader(hm, lm.dist(cx, cz, idx), abs(nrm.z), cx, cz, gstyle)
                bd.face(P, bd.vary(col, 0.05), up=True)
        return bd

    def build_shoals(self):
        from mathutils import geometry
        bd = Builder('Shoals_Water', seed=5)
        for idx, poly in enumerate(self.lm.polys):
            n = len(poly)
            ring1 = []
            for i in range(n):
                nx, nz = self.inward_normal(poly, i, idx)
                ring1.append((poly[i][0] - nx * 24, poly[i][1] - nz * 24))
            for i in range(n):
                j = (i + 1) % n
                q = [(poly[i][0], -poly[i][1], -0.35), (poly[j][0], -poly[j][1], -0.35), (ring1[j][0], -ring1[j][1], -1.5), (ring1[i][0], -ring1[i][1], -1.5)]
                bd.face(q, bd.vary(mix(PAL['shoal'], PAL['shoal_deep'], 0.35), 0.04), up=True)
        for flat in self.data['reef_flats']:
            n = len(flat)
            vo, _, fo, _, _, _ = geometry.delaunay_2d_cdt([Vector(p) for p in flat], [(i, (i + 1) % n) for i in range(n)], [], 1, 1e-3)
            for f in fo:
                bd.face([(vo[i].x, -vo[i].y, -1.7) for i in f], bd.vary(PAL['shoal'], 0.05), up=True)
        return bd

    # ---- cliffs / sea stacks
    def build_cliffs(self):
        lm = self.lm
        bd = self.rock_bd or Builder('Cliffs_Obstacle', seed=21)
        sand = self.style == 'sandstone'
        shader = sandstone_shader if (sand or self.rock == 'sandstone') else (iceberg_shader if self.rock == 'ice' else (darkrock_shader if self.rock == 'dark' else None))
        for k, f in enumerate(self.data['features']):
            if f['type'] == 'sea_arch':
                f['_top'] = rock_arch(bd, f['dx'], f['dz'], -f.get('heading', 0), f.get('inner', 26.0), f.get('rise', 36.0), f.get('thick', 16.0), seed=40 + k)
                continue
            if f['type'] != 'boulder':
                continue
            if f.get('_ridged'):
                continue
            x, z, r, h = f['dx'], f['dz'], f['radius'], f['height']
            g = min([lm.height(x + math.cos(a) * r * 1.15, z + math.sin(a) * r * 1.15) for a in (0, 0.8, 1.6, 2.4, 3.2, 4.0, 4.8, 5.6)] + [lm.height(x, z)])
            base = (g if g > 0 else 0) - 5.0
            if self.unified:   # mountains live in the terrain; boulders are single faceted crags
                if h >= 80 and lm.ridges and not self.data.get('ridges'):
                    continue  # auto-derived ridge source: already sculpted into the terrain
                crag(bd, x, z, base, r, h + 3.5, 100 + k, shader=shader or darkrock_shader, sides=9 if r > 20 else 6, rings=5 if h > 40 else 3)
                continue
            big = h >= 40
            strata = self.stack_strata(h) if (self.stack_strata and (sand or (self.rock and big))) else (None if big else 2)
            monolith(bd, x, z, base, r * (1.0 if big else 1.15), h + 3.5, seed=100 + k, strata=strata, sides=9 if big else 7, shader=shader)
            if h >= 120:  # a granite massif is a cluster: two shoulder spires lean in beside the main spire
                for j, (ang, sc) in enumerate(((0.9, 0.56), (3.9, 0.46))):
                    sx, sz = x + math.cos(ang) * r * 0.78, z + math.sin(ang) * r * 0.78
                    sg = lm.height(sx, sz)
                    monolith(bd, sx, sz, (sg if sg > 0 else 0) - 5.0, r * sc, h * (0.55 + 0.1 * j) + 3.5, seed=900 + k * 3 + j, sides=8, shader=shader)
        return bd

    # ---- piers and bridges
    def reach(self, p, u, sign):
        for k in range(0, 111, 4):
            x, z = p[0] + u[0] * sign * k, p[1] + u[1] * sign * k
            if self.lm.inside(x, z):
                return (x + u[0] * sign * 4, z + u[1] * sign * 4), True
        return (p[0], p[1]), False

    def build_docks(self):
        lm, T = self.lm, self.deck_top
        bd = Builder('Dock_Pier', seed=31)
        rnd, n_slip, hw = bd.rnd, 0, self.deck_w / 2
        for f in self.data['features']:
            if f['type'] not in ('pier', 'wood_bridge') or 'from' not in f:
                continue
            a, b = f['from'], f['to']
            dx, dz = b[0] - a[0], b[1] - a[1]
            raw = math.hypot(dx, dz)
            u = (dx / raw, dz / raw)
            A, a_land = self.reach(a, u, -1)
            B, b_land = self.reach(b, u, 1)
            L = math.hypot(B[0] - A[0], B[1] - A[1]) + 2
            cx, cz = (A[0] + B[0]) / 2, (A[1] + B[1]) / 2
            theta = math.atan2(b[0] - a[0], b[1] - a[1])
            fr = Frame(cx, cz, 0.0, theta, 1.0)
            ya = max(lm.height(*A), 0.3) + 0.55 if a_land else T
            yb = max(lm.height(*B), 0.3) + 0.55 if b_land else T
            ramp = min(26.0, L * 0.4)

            def deck_y(s):
                t0, t1 = s + L / 2, L / 2 - s
                y = T
                if a_land and t0 < ramp:
                    y = min(y, ya + (T - ya) * _smooth(t0 / ramp))
                if b_land and t1 < ramp:
                    y = min(y, yb + (T - yb) * _smooth(t1 / ramp))
                return y

            n = max(2, round(L / self.plank_step))
            step = L / n
            for k in range(n):
                s0, s1 = -L / 2 + k * step, -L / 2 + (k + 1) * step
                y0, y1 = deck_y(s0), deck_y(s1)
                col = timber_shader(rnd.random(), 0.5)
                if k % 5 == 3:
                    col = shade(col, 0.82)
                bd.face([fr.p(-hw, y0, s0), fr.p(hw, y0, s0), fr.p(hw, y1, s1), fr.p(-hw, y1, s1)], col, up=True)
                cen = fr.p(0, (y0 + y1) / 2 - 2, (s0 + s1) / 2)
                for sx in (-1, 1):
                    bd.face([fr.p(sx * hw, y0 - 1.5, s0), fr.p(sx * hw, y0, s0), fr.p(sx * hw, y1, s1), fr.p(sx * hw, y1 - 1.5, s1)],
                            shade(PAL['timber_dark'], 0.9 + 0.2 * rnd.random()), away=cen)
            s = -L / 2 + 6
            while s < L / 2 - 3:
                for sx in (-4.6, 4.6):
                    wx, wz = fr.xz(sx, s)
                    if lm.height(wx, wz) < 0.25:
                        top = deck_y(s) - 1.4
                        bd.box(fr, (sx, (top - 5.5) / 2, s), (1.5, top + 5.5, 1.5), PAL['timber_dark'], 0.06)
                s += self.piling_step
            lo, hi = -L / 2 + (ramp if a_land else 4), L / 2 - (ramp if b_land else 4)
            if hi > lo + 10:
                for sx in (-4.9, 4.9):
                    m = max(1, round((hi - lo) / 26))
                    for i in range(m + 1):
                        bd.box(fr, (sx, T + 2.6, lo + (hi - lo) * i / m), (1.1, 5.2, 1.1), PAL['timber_dark'], 0.05)
                    bd.box(fr, (sx, T + 5.0, (lo + hi) / 2), (0.7, 0.7, hi - lo), PAL['timber'], 0.05)
            if f.get('side'):
                at = -L / 2 + L * f.get('sideAt', 0.5)
                pw, pd = 34.0, 26.0
                bd.box(fr, (-hw - pw / 2 + 2, T - 0.8, at), (pw, 1.6, pd), PAL['plank_light'], 0.07)
                for sx in (-hw - pw + 5, -hw - 4):
                    for sz in (-pd / 2 + 3, pd / 2 - 3):
                        bd.box(fr, (sx, (T - 1.6 - 5.5) / 2, at + sz), (1.6, T + 3.9, 1.6), PAL['timber_dark'], 0.05)
                f2 = Frame(*fr.xz(-hw - pw * 0.55, at), T, theta, 1.5)
                timber_building(bd, f2, 16, 13, 8, 6, PAL['timber'], PAL['roof'])
            br = f.get('branch')
            if br:   # perpendicular T-dock branch out to the west side of the pier
                at, Lb, bw = -L / 2 + L * br.get('at', 0.5), br['len'], 7.0
                nseg = max(3, round(Lb / (self.plank_step * 1.3)))
                for k in range(nseg):
                    x0, x1 = -hw - Lb * k / nseg, -hw - Lb * (k + 1) / nseg
                    col = timber_shader(rnd.random(), 0.5)
                    bd.face([fr.p(x0, T, at - bw / 2), fr.p(x0, T, at + bw / 2), fr.p(x1, T, at + bw / 2), fr.p(x1, T, at - bw / 2)], col, up=True)
                    for sz in (-bw / 2, bw / 2):
                        bd.face([fr.p(x0, T - 1.4, at + sz), fr.p(x0, T, at + sz), fr.p(x1, T, at + sz), fr.p(x1, T - 1.4, at + sz)],
                                shade(PAL['timber_dark'], 0.9 + 0.2 * rnd.random()), away=fr.p((x0 + x1) / 2, T - 3, at))
                for k in range(0, nseg + 1, 2):
                    for sz in (-bw / 2 + 0.8, bw / 2 - 0.8):
                        bd.box(fr, (-hw - Lb * k / nseg, (T - 1.4 - 5.5) / 2, at + sz), (1.5, T + 4.1, 1.5), PAL['timber_dark'], 0.06)
            if f['type'] == 'pier':
                sea_is_b = not b_land
                if not (a_land and b_land):
                    sea_end = L / 2 if sea_is_b else -L / 2
                    fdir = 1 if sea_is_b else -1
                    wx, wz = fr.xz(hw + 20, sea_end - fdir * 48)
                    self.slips.append(dict(name=f'DockSlip_{n_slip}', pos=(wx, -wz, 0.0), yaw=theta if fdir > 0 else theta + math.pi, length=70.0))
                    n_slip += 1
                    if self.decor:  # lantern post at the tip, barrels + crate stacked at the landing
                        tipx, tipz = fr.xz(hw - 1.4, sea_end - fdir * 3)
                        self.deco.append(('lantern', tipx, tipz, T, theta))
                        land_s = -sea_end + fdir * (ramp + 8)
                        bx, bz = fr.xz(-3.4, land_s)
                        self.deco.append(('cargo', bx, bz, deck_y(land_s), theta))
        return bd

    # ---- structures
    def seat(self, bd, cx, cz, theta, lx0, lx1, lz0, lz1, k, drop=2.5):
        """Seat a building on the terrain: returns the floor height (the highest ground under its footprint) and adds a
        stone plinth from `drop` below the lowest ground up to that floor, so nothing ever hangs in the air on a slope.
        lx/lz are the footprint extents in frame units (scaled by k); the footprint is recorded for the final check."""
        fr = Frame(cx, cz, 0.0, theta, k)
        hs = []
        n = 10
        for i in range(n + 1):
            for j in range(n + 1):
                x, z = fr.xz(lx0 + (lx1 - lx0) * i / n, lz0 + (lz1 - lz0) * j / n)
                hs.append(max(self.lm.height(x, z), 0.0))
        gmax, gmin = max(hs), min(hs)
        bottom = gmin - drop
        fr = Frame(cx, cz, gmax, theta, k)
        h = (gmax - bottom + 0.4) / k
        bd.box(fr, ((lx0 + lx1) / 2, -(gmax - bottom) / k / 2 + 0.2 / k, (lz0 + lz1) / 2), ((lx1 - lx0) + 1.6, h, (lz1 - lz0) + 1.6), PAL['weathered'], 0.07)
        self.seated.append(dict(cx=cx, cz=cz, theta=theta, k=k, ext=(lx0, lx1, lz0, lz1), bottom=bottom, floor=gmax))
        return gmax

    def check_caves(self):
        """Fail if a cave mouth is not backed by rising rock or hangs above the ground beneath it."""
        bad = []
        for c in self.caves:
            fr = Frame(c['x'], c['z'], 0.0, c['theta'], 1.0)
            back = max(self.lm.height(*c['back']), 0.0)
            if back < c['floor'] + 3.0:
                bad.append(('unbacked', round(c['x']), round(c['z'])))
            for i in range(-8, 9):
                for j in range(-3, 9):
                    g = max(self.lm.height(*fr.xz(i * 2.0, j * 2.0)), 0.0)
                    if g < c['bottom'] - 0.01:
                        bad.append(('floating', round(c['x']), round(c['z'])))
                        break
                else:
                    continue
                break
        if bad:
            sys.exit(f'{self.tag} cave mouths not set into the rock: {bad[:4]}')
        print(self.tag, 'cave mouths set into rock:', len(self.caves))

    def check_seated(self):
        """Fail the build if any seated footprint has ground below its plinth bottom or above its floor (a floating or buried building)."""
        bad = []
        for b in self.seated:
            fr = Frame(b['cx'], b['cz'], 0.0, b['theta'], b['k'])
            lx0, lx1, lz0, lz1 = b['ext']
            for i in range(15):
                for j in range(15):
                    x, z = fr.xz(lx0 + (lx1 - lx0) * i / 14, lz0 + (lz1 - lz0) * j / 14)
                    g = max(self.lm.height(x, z), 0.0)
                    if g < b['bottom'] - 0.01 or g > b['floor'] + 1.8:
                        bad.append((round(b['cx']), round(b['cz']), round(g, 1), round(b['bottom'], 1), round(b['floor'], 1)))
                        break
                else:
                    continue
                break
        if bad:
            sys.exit(f'{self.tag} buildings not seated on the ground: {bad[:4]}')
        print(self.tag, 'seated buildings:', len(self.seated))

    def build_props(self):
        lm = self.lm
        bd = Builder('Props_Structures', seed=41)
        S = 2.5  # outposts draw their buildings at 2.5x, same as islandMesh.js
        snow = self.style == 'snow'
        ROOF, ROOF2, AWN = (hexc('#e4eef3'), hexc('#c3d3dc'), hexc('#3f86ad')) if snow else (PAL['roof'], PAL['roof_dark'], hexc('#b5472f'))
        for f in self.data['features']:
            t = f['type']
            if t == 'palm_grove' and self.palms:
                rnd = random.Random(int(abs(f['dx']) * 7 + abs(f['dz']) * 13))
                for i in range(self.palms_per_grove):
                    px, pz = f['dx'] + (rnd.random() - 0.5) * 46, f['dz'] + (rnd.random() - 0.5) * 46
                    g = lm.height(px, pz)
                    if g > 1.5:
                        palm(bd, px, pz, g - 0.5, int(px * 31 + pz * 17), 22 + rnd.random() * 9)
                continue
            if t == 'sea_arch' and '_top' in f:
                watchtower(bd, Frame(f['dx'], f['dz'], f['_top'] - 5.0, -f.get('heading', 0), 1.8))
                continue
            if t == 'whale_ribs':
                whale_ribs(bd, f['from'], f['to'], f.get('count', 9), lambda px, pz: max(lm.height(px, pz), 0.0), int(abs(f['dx']) + 3))
                continue
            if t == 'hot_spring':
                hot_spring(bd, f['dx'], f['dz'], max(lm.height(f['dx'], f['dz']), 0.0), f.get('radius', 14.0))
                continue
            if t == 'wreck_hull':
                wreck_hull(bd, f['dx'], f['dz'], -f.get('heading', 0), f.get('length', 64.0), f.get('beam', 17.0), int(abs(f['dx']) + abs(f['dz'])))
                continue
            if t == 'wreck_ribs':
                wreck_ribs(bd, f['from'], f['to'], -1.6, int(abs(f['dx']) * 3 + abs(f['dz'])))
                continue
            if t == 'cave' and self.arch:
                site = find_cave_site(lm, f)
                if site:
                    rec = cave_arch(bd, site[0], site[1], lambda px, pz: max(lm.height(px, pz), 0.0), site[2], int(abs(f['dx']) * 3 + abs(f['dz']) + 5))
                    self.caves.append(rec)
                continue
            if t == 'cliff_path' and 'from' in f:   # worn dirt trail with plank treads, hugging the terraces
                a, b = f['from'], f['to']
                n = max(3, round(math.hypot(b[0] - a[0], b[1] - a[1]) / 4.0))
                ux, uz = b[0] - a[0], b[1] - a[1]
                ln = math.hypot(ux, uz) or 1
                nx, nz = -uz / ln * 2.6, ux / ln * 2.6
                prev = None
                for i in range(n + 1):
                    x, z = a[0] + ux * i / n, a[1] + uz * i / n
                    y = max(lm.height(x, z), 0.2) + 0.6
                    cur = [(x + nx, -(z + nz), y), (x - nx, -(z - nz), y)]
                    if prev:
                        bd.face([prev[0], prev[1], cur[1], cur[0]], bd.vary(mix(hexc('#a88c62'), hexc('#7d6a48'), i % 2 * 0.5), 0.05), up=True)
                    prev = cur
                continue
            if t == 'lantern_post' and f.get('beacon'):
                beacon(bd, f['dx'], f['dz'], min(max(lm.height(f['dx'], f['dz']), -1.6), 0.5) - 1.0, cold=self.style == 'snow')
                continue
            gfn = lambda px, pz: max(lm.height(px, pz), 0.0)   # noqa: E731
            sd = int(abs(f['dx']) * 3 + abs(f['dz']) * 7 + 1)
            if t == 'graveyard':
                graveyard(bd, f['dx'], f['dz'], gfn, sd, f.get('count', 15), -f.get('heading', 0))
                continue
            if t == 'pirate_camp':
                pirate_camp(bd, f['dx'], f['dz'], gfn, sd, -f.get('heading', 0), f.get('tents', 3))
                continue
            if t == 'tribal_village':
                tribal_village(bd, f['dx'], f['dz'], gfn, sd, -f.get('heading', 0), f.get('huts', 5))
                continue
            if t == 'waterfall' and 'dir' in f:
                waterfall(bd, f['dx'], f['dz'], f['dir'][0], f['dir'][1], gfn, sd, f.get('width', 8.0))
                continue
            if t == 'skull_rock':
                gs_ = self.seat(bd, f['dx'], f['dz'], -f.get('heading', 0), -22, 22, -20, 20, f.get('size', 1.0), drop=4.0)
                skull_rock(bd, f['dx'], f['dz'], gs_, -f.get('heading', 0), sd, f.get('size', 1.0))
                continue
            if t == 'lighthouse_ruin':
                gl_ = self.seat(bd, f['dx'], f['dz'], 0.0, -12, 12, -12, 12, 1.0)
                lighthouse_ruin(bd, f['dx'], f['dz'], gl_, sd, lit=f.get('lit', False))
                continue
            if t == 'cannon_battery':
                cannon_battery(bd, f['dx'], f['dz'], gfn, -f.get('heading', 0), sd, f.get('count', 4))
                continue
            if t == 'mast_wreck':
                gm_ = self.seat(bd, f['dx'], f['dz'], 0.0, -6, 6, -6, 6, 1.0)
                mast_wreck(bd, f['dx'], f['dz'], gm_, sd, -f.get('heading', 0))
                continue
            if t == 'stone_ring':
                stone_ring(bd, f['dx'], f['dz'], gfn, f.get('radius', 36.0), f.get('count', 9), sd, columns=f.get('columns', False))
                continue
            if t == 'ruin_wall' and 'from' in f:
                ruin_wall(bd, f['from'], f['to'], gfn, f.get('height', 12.0), sd)
                continue
            if t == 'obelisk':
                obelisk(bd, f['dx'], f['dz'], gfn(f['dx'], f['dz']), f.get('height', 34.0), sd)
                continue
            if t == 'fort_keep':
                fr_ = f.get('radius', 46.0)
                gf = self.seat(bd, f['dx'], f['dz'], -f.get('heading', 0), -fr_ - 8, fr_ + 8, -fr_ - 8, fr_ + 8, 1.0, drop=3.0)
                fort_keep(bd, f['dx'], f['dz'], gf, fr_, -f.get('heading', 0), sd, towers=f.get('towers', 4))
                continue
            if t == 'stilt_platform':
                stilt_platform(bd, f['dx'], f['dz'], f.get('w', 46.0), f.get('d', 34.0), -f.get('heading', 0), sd, tower=f.get('tower', True), battlements=f.get('battlements', True))
                continue
            if t == 'shrine_gate':
                gg = self.seat(bd, f['dx'], f['dz'], -f.get('heading', 0), -10, 10, -9, 3, 1.0)
                shrine_gate(bd, f['dx'], f['dz'], gg, -f.get('heading', 0), sd, gold=f.get('gold', False))
                continue
            if t not in ('tavern', 'shipwright', 'trading_post', 'lookout', 'merchant_stall', 'lantern_post'):
                continue
            if t == 'merchant_stall':   # open market stall: counter, awning and a couple of crates
                gs = self.seat(bd, f['dx'], f['dz'], -f.get('heading', 0), -7.5, 7.5, -7, 6, S)
                fs = Frame(f['dx'], f['dz'], gs, -f.get('heading', 0), S)
                bd.box(fs, (0, 2.0, -4.0), (12, 4, 3), PAL['plank_light'], 0.05)
                for sx in (-5.6, 5.6):
                    bd.box(fs, (sx, 4.5, -5.2), (0.7, 9, 0.7), PAL['timber_dark'], 0.03)
                hipped_roof(bd, fs, 13, 8, 8.5, 2.4, AWN, over=1.1)
                crate(bd, fs, (-3.5, 0.7, 1.0)); barrel(bd, fs, (3.8, 0.7, 1.2))
                continue
            if t == 'lantern_post':
                lantern_post(bd, Frame(f['dx'], f['dz'], max(lm.height(f['dx'], f['dz']), 0.0), -f.get('heading', 0), S), (0, 0, 0))
                continue
            th = -f.get('heading', 0)
            kk = 0.8 if f.get('small') else 1.0
            ext = {'tavern': (-19, 20, -17, 12), 'shipwright': (-15, 30, -20, 20), 'trading_post': (-12 * kk - 1, 12 * kk + 1, -19 * kk - 3, 9 * kk + 1), 'lookout': (-6.5, 6.5, -7, 6.5)}[t]
            g = self.seat(bd, f['dx'], f['dz'], th, *ext, S)
            fr = Frame(f['dx'], f['dz'], g, th, S)
            if t == 'tavern':
                timber_building(bd, fr, 30, 22, 12, 9, hexc('#b08a5e'), ROOF, chimney=True)
                lantern_post(bd, fr, (18, 0.7, -14))
                crate(bd, fr, (-17, 0.7, -14)); barrel(bd, fr, (-12.5, 0.7, -15.5)); barrel(bd, fr, (-9.5, 0.7, -14.5), r=1.4, h=3)
            elif t == 'shipwright':
                timber_building(bd, fr, 28, 20, 12, 8, hexc('#9a7a54'), ROOF2, chimney=True)
                bd.box(fr, (24, 1.0, 0), (10, 1, 40), PAL['plank_light'], 0.06)
                for i in range(3):
                    bd.box(fr, (24, 3.2 + i * 0.1, -12 + i * 12), (4.5, 2.6, 4.5), PAL['timber_dark'], 0.08)
            elif t == 'trading_post':
                k = 0.8 if f.get('small') else 1.0
                timber_building(bd, fr, 24 * k, 18 * k, 10 * k, 7 * k, hexc('#a67e52'), ROOF, porch=True)
                for i in range(3):
                    crate(bd, fr, (-8 + i * 4.2, 0.7, -19 * k - 1))
                barrel(bd, fr, (9 * k, 0.7, -19 * k - 1))
            elif t == 'lookout':
                watchtower(bd, fr)
            elif t == 'lantern_post':
                lantern_post(bd, fr, (0, 0, 0))
        for kind, x, z, y, th in self.deco:  # dock furniture collected while the piers were built
            fr = Frame(x, z, y, th, 1.0)
            if kind == 'lantern':
                lantern_post(bd, fr, (0, 0, 0), h=8)
            else:
                barrel(bd, fr, (0, 0, 0)); barrel(bd, fr, (3.2, 0, 1.2), r=1.4, h=3); crate(bd, fr, (-0.4, 0, 3.6), s=2.8)
        return bd

    # ---- run
    def run(self):
        data = self.data
        bpy.ops.wm.read_factory_settings(use_empty=True)
        mat_solid = vcol_material('island_vcol', rough=0.92)
        mat_water = vcol_material('island_shoals', rough=0.3, alpha=0.5)
        docks = self.build_docks()  # first: collects slips + dock decor for the props pass
        builders = [(self.build_terrain(), mat_solid, 'ground'), (self.build_cliffs(), mat_solid, 'obstacle'),
                    (docks, mat_solid, 'dock'), (self.build_props(), mat_solid, 'props'), (self.build_shoals(), mat_water, 'water')]
        objs = [bd.to_object(m, kind=k) for bd, m, k in builders]
        self.check_seated()
        self.check_caves()
        tris = count_tris(objs)
        print(self.tag, 'triangles:', {o.name: len(o.data.loop_triangles) for o in objs}, 'total', tris)
        if tris >= self.budget:
            sys.exit(f'{self.tag} over budget: {tris} >= {self.budget}')
        bake_ao([o for o in objs if o['kind'] != 'water'], samples=self.ao_samples, dist=18.0, strength=0.42)
        empties = []
        for s in self.slips:
            e = bpy.data.objects.new(s['name'], None)
            e.empty_display_type = 'ARROWS'
            e.location, e.rotation_euler = s['pos'], (0, 0, s['yaw'])
            e['export'], e['berth_length'] = True, s['length']
            bpy.context.scene.collection.objects.link(e)
            empties.append(e)
        export_glb(OUT / f'island_{self.slug}.glb', objs + empties)
        print(self.tag, 'wrote', OUT / f'island_{self.slug}.glb')
        # coarse baked height map (1 byte per cell, 0 = water): the loader puts flora, camps and wildlife on the real terrain
        xs_ = [p[0] for c in data['coastlines'] for p in c]
        zs_ = [p[1] for c in data['coastlines'] for p in c]
        step = 14.0
        x0, z0 = math.floor((min(xs_) - 42) / step) * step, math.floor((min(zs_) - 42) / step) * step
        nx, nz = int((max(xs_) + 42 - x0) / step) + 2, int((max(zs_) + 42 - z0) / step) + 2
        q = bytearray()
        for j in range(nz):
            for i in range(nx):
                h = self.lm.height(x0 + i * step, z0 + j * step)
                q.append(0 if h < 0.4 else min(255, int(round(h)) + 1))
        import base64
        (OUT / f'island_{self.slug}.hmap.json').write_text(json.dumps(dict(x0=x0, z0=z0, step=step, nx=nx, nz=nz, q=base64.b64encode(bytes(q)).decode())))
        meta = dict(hmap=f'island_{self.slug}.hmap.json', file=f'island_{self.slug}.glb', id=data['id'], grid=data['grid'], name=data['name'], triangles=tris,
                    meshes=['Terrain_Ground', 'Cliffs_Obstacle', 'Dock_Pier', 'Props_Structures', 'Shoals_Water'],
                    slips=[s['name'] for s in self.slips])
        if self.palms:
            meta['bakedFeatures'] = ['palm_grove']  # the loader skips the procedural palm groves for this island
        register_island(self.slug, meta)
        # preview framing: bounding box of the coastlines and every pier / bridge end, centred on the island
        xs = [p[0] for c in data['coastlines'] for p in c] + [e[0] for f in data['features'] if 'from' in f for e in (f['from'], f['to'])]
        zs = [p[1] for c in data['coastlines'] for p in c] + [e[1] for f in data['features'] if 'from' in f for e in (f['from'], f['to'])]
        tall = max([f['height'] for f in data['features'] if f['type'] == 'boulder'] or [0])
        centre = ((min(xs) + max(xs)) / 2, -(min(zs) + max(zs)) / 2, 20 + (tall * 0.3 if tall > 200 else 0))
        render_contact_sheet(OUT / f'island_{self.slug}_preview.png', centre=centre, extent=max(max(xs) - min(xs), max(zs) - min(zs)) * 1.12, tall=tall if tall > 200 else 0)
        print(self.tag, 'wrote', OUT / f'island_{self.slug}_preview.png')
