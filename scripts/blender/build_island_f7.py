"""Sanctuary Cove (F-7, id tallow_harbor) rebuilt as a sculpted low-poly island in headless Blender.

    blender --background --factory-startup --python scripts/blender/build_island_f7.py

Inputs : scripts/blender/data/island_f7.json   (node scripts/export-island-blender.mjs F-7 f7)
         the exact seeded fractal coastlines, peaks and features the Sea Chart and islandMesh.js use,
         so the silhouette, cove, islets, pier / bridge end points and building positions are 1:1.
Outputs: public/assets/generated/island_f7.glb          named sub-meshes for Three.js:
             Terrain_Ground   walkable beach / dune ground (raycast down for the floor)
             Cliffs_Obstacle  stratified granite monoliths and offshore rocks (blockers)
             Dock_Pier        piers, bridges, pilings and the side landing (ship docking surface)
             Props_Structures tavern, shipwright, trading posts, watchtower, crates, barrels, lanterns
             Shoals_Water     translucent turquoise shoreline apron + reef flats (visual only)
             DockSlip_<n>     empties: ship berths beside each pier tip (extras: heading, length)
         public/assets/generated/island_f7_preview.png   front / side / top / 3-4 iso contact sheet
         public/assets/generated/islands.json            manifest read by src/engine/islandLoader.js
Units  : 1 Blender unit = 1 world unit. World (x, y, z) == Blender (x, -z, y); the glTF export restores it.
"""
import json
import math
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import island_utils as iu  # noqa: E402
import bpy  # noqa: E402
from mathutils import Vector, geometry  # noqa: E402

SLUG, TRI_BUDGET = 'f7', 15000
DECK_TOP = 3.4          # pier deck height above the waterline
DECK_W = 10.4
data = json.loads((iu.DATA / f'island_{SLUG}.json').read_text())
lm = iu.Landmass(data)
PAL = iu.PAL


# ------------------------------------------------------------------ terrain
def inward_normal(poly, i, idx):
    n = len(poly)
    ax, az = poly[(i - 1) % n]
    bx, bz = poly[(i + 1) % n]
    tx, tz = bx - ax, bz - az
    ln = math.hypot(tx, tz) or 1
    nx, nz = -tz / ln, tx / ln
    px, pz = poly[i]
    if not lm._pip(px + nx * 3, pz + nz * 3, lm.polys[idx]):
        nx, nz = -nx, -nz
    return nx, nz


def build_terrain():
    bd = iu.Builder('Terrain_Ground', seed=11)
    rings = (4, 11, 14, 27, 30, 38, 46)
    for idx, poly in enumerate(lm.polys):
        pts, seen = [], set()

        def add(x, z):
            key = (round(x / 4.5), round(z / 4.5))
            if key in seen:
                return
            seen.add(key)
            pts.append((x, z))

        for x, z in poly:
            add(x, z)
        nb = len(pts)
        for d in rings:
            for i in range(len(poly)):
                nx, nz = inward_normal(poly, i, idx)
                x, z = poly[i][0] + nx * d, poly[i][1] + nz * d
                if lm._pip(x, z, lm.polys[idx]) and abs(lm.dist(x, z, idx) - d) < 0.3 * d + 2:
                    add(x, z)
        xs, zs = [p[0] for p in poly], [p[1] for p in poly]
        for gx in range(int(min(xs)), int(max(xs)), 22):
            for gz in range(int(min(zs)), int(max(zs)), 22):
                x, z = gx + (gz % 44) * 0.25, gz
                if lm._pip(x, z, lm.polys[idx]) and lm.dist(x, z, idx) > 52:
                    add(x, z)
        # extra resolution where the dunes / peaks rise above the berm
        for p in data['peaks']:
            if not lm._pip(p['dx'], p['dz'], lm.polys[idx]):
                continue
            for a in range(0, 360, 45):
                for rr in (0.35 * p['radius'], 0.8 * p['radius']):
                    x, z = p['dx'] + math.cos(math.radians(a)) * rr, p['dz'] + math.sin(math.radians(a)) * rr
                    if lm._pip(x, z, lm.polys[idx]) and lm.dist(x, z, idx) > 40:
                        add(x, z)
            add(p['dx'], p['dz'])
        edges = [(i, (i + 1) % nb) for i in range(nb)]
        v2 = [Vector((x, z)) for x, z in pts]
        vo, _, fo, _, _, _ = geometry.delaunay_2d_cdt(v2, edges, [], 1, 1e-3)
        hs = [lm.height(v.x, v.y) for v in vo]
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
            h = sum(p[2] for p in P) / 3
            col = iu.ground_shader(h, lm.dist(cx, cz, idx), abs(nrm.z), cx, cz)
            bd.face(P, bd.vary(col, 0.05), up=True)
    return bd


def build_shoals():
    bd = iu.Builder('Shoals_Water', seed=5)
    for idx, poly in enumerate(lm.polys):
        n = len(poly)
        ring0 = [(x, z) for x, z in poly]
        ring1 = []
        for i in range(n):
            nx, nz = inward_normal(poly, i, idx)
            ring1.append((poly[i][0] - nx * 24, poly[i][1] - nz * 24))
        for i in range(n):
            j = (i + 1) % n
            q = [(*ring0[i][:1], -ring0[i][1], -0.35), (ring0[j][0], -ring0[j][1], -0.35), (ring1[j][0], -ring1[j][1], -1.5), (ring1[i][0], -ring1[i][1], -1.5)]
            bd.face(q, bd.vary(iu.mix(PAL['shoal'], PAL['shoal_deep'], 0.35), 0.04), up=True)
    for flat in data['reef_flats']:
        n = len(flat)
        vo, _, fo, _, _, _ = geometry.delaunay_2d_cdt([Vector(p) for p in flat], [(i, (i + 1) % n) for i in range(n)], [], 1, 1e-3)
        for f in fo:
            bd.face([(vo[i].x, -vo[i].y, -1.7) for i in f], bd.vary(PAL['shoal'], 0.05), up=True)
    return bd


# ------------------------------------------------------------------ cliffs
def build_cliffs():
    bd = iu.Builder('Cliffs_Obstacle', seed=21)
    for k, f in enumerate(data['features']):
        if f['type'] != 'boulder':
            continue
        x, z, r, h = f['dx'], f['dz'], f['radius'], f['height']
        g = lm.height(x, z)
        base = (g if g > 0 else 0) - 3.5
        big = h >= 40
        iu.monolith(bd, x, z, base, r * (1.0 if big else 1.15), h + 3.5, seed=100 + k, strata=None if big else 2, sides=9 if big else 7)
        if h >= 120:  # the granite massif is a cluster: two shoulder spires lean in beside the main spire
            for j, (ang, sc) in enumerate(((0.9, 0.56), (3.9, 0.46))):
                sx, sz = x + math.cos(ang) * r * 0.78, z + math.sin(ang) * r * 0.78
                sg = lm.height(sx, sz)
                iu.monolith(bd, sx, sz, (sg if sg > 0 else 0) - 3.5, r * sc, h * (0.55 + 0.1 * j) + 3.5, seed=900 + k * 3 + j, sides=8)
    return bd


# ------------------------------------------------------------------ piers and bridges
def reach(p, u, sign):
    for k in range(0, 111, 4):
        x, z = p[0] + u[0] * sign * k, p[1] + u[1] * sign * k
        if lm.inside(x, z):
            return (x + u[0] * sign * 4, z + u[1] * sign * 4), True, k
    return (p[0], p[1]), False, 0


def smooth(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def build_docks(slips):
    bd = iu.Builder('Dock_Pier', seed=31)
    rnd = bd.rnd
    n_slip = 0
    for f in data['features']:
        if f['type'] not in ('pier', 'wood_bridge') or 'from' not in f:
            continue
        a, b = f['from'], f['to']
        dx, dz = b[0] - a[0], b[1] - a[1]
        raw = math.hypot(dx, dz)
        u = (dx / raw, dz / raw)
        A, a_land, _ = reach(a, u, -1)
        B, b_land, _ = reach(b, u, 1)
        L = math.hypot(B[0] - A[0], B[1] - A[1]) + 2
        cx, cz = (A[0] + B[0]) / 2, (A[1] + B[1]) / 2
        theta = math.atan2(f['to'][0] - f['from'][0], f['to'][1] - f['from'][1])
        fr = iu.Frame(cx, cz, 0.0, theta, 1.0)
        ya = max(lm.height(*A), 0.3) + 0.55 if a_land else DECK_TOP
        yb = max(lm.height(*B), 0.3) + 0.55 if b_land else DECK_TOP
        ramp = min(26.0, L * 0.4)

        def deck_y(s):  # s measured from the span centre, +z toward `to`
            t0, t1 = s + L / 2, L / 2 - s
            y = DECK_TOP
            if a_land:
                y = min(y, ya + (DECK_TOP - ya) * smooth(t0 / ramp)) if t0 < ramp else y
            if b_land:
                y = min(y, yb + (DECK_TOP - yb) * smooth(t1 / ramp)) if t1 < ramp else y
            return y

        n = max(2, round(L / 3.4))
        step = L / n
        hw = DECK_W / 2
        for k in range(n):
            s0, s1 = -L / 2 + k * step, -L / 2 + (k + 1) * step
            y0, y1 = deck_y(s0), deck_y(s1)
            col = iu.timber_shader(rnd.random(), 0.5)
            if k % 5 == 3:
                col = iu.shade(col, 0.82)
            bd.face([fr.p(-hw, y0, s0), fr.p(hw, y0, s0), fr.p(hw, y1, s1), fr.p(-hw, y1, s1)], col, up=True)
            cen = fr.p(0, (y0 + y1) / 2 - 2, (s0 + s1) / 2)
            for sx in (-1, 1):
                bd.face([fr.p(sx * hw, y0 - 1.5, s0), fr.p(sx * hw, y0, s0), fr.p(sx * hw, y1, s1), fr.p(sx * hw, y1 - 1.5, s1)],
                        iu.shade(iu.PAL['timber_dark'], 0.9 + 0.2 * rnd.random()), away=cen)
        # pilings driven into the seabed under the water-borne stretch
        s = -L / 2 + 6
        while s < L / 2 - 3:
            for sx in (-4.6, 4.6):
                wx, wz = fr.xz(sx, s)
                if lm.height(wx, wz) < 0.25:
                    top = deck_y(s) - 1.4
                    bd.box(fr, (sx, (top - 5.5) / 2, s), (1.5, top + 5.5, 1.5), iu.PAL['timber_dark'], 0.06)
            s += 17
        # rails: posts + one long top beam per side over the level stretch
        lo, hi = -L / 2 + (ramp if a_land else 4), L / 2 - (ramp if b_land else 4)
        if hi > lo + 10:
            for sx in (-4.9, 4.9):
                m = max(1, round((hi - lo) / 26))
                for i in range(m + 1):
                    bd.box(fr, (sx, DECK_TOP + 2.6, lo + (hi - lo) * i / m), (1.1, 5.2, 1.1), iu.PAL['timber_dark'], 0.05)
                bd.box(fr, (sx, DECK_TOP + 5.0, (lo + hi) / 2), (0.7, 0.7, hi - lo), iu.PAL['timber'], 0.05)
        # side landing platform (west side, near the seaward end) with a boathouse shack
        if f.get('side'):
            at = -L / 2 + L * f.get('sideAt', 0.5)
            pw, pd = 34.0, 26.0
            bd.box(fr, (-hw - pw / 2 + 2, DECK_TOP - 0.8, at), (pw, 1.6, pd), iu.PAL['plank_light'], 0.07)
            for sx in (-hw - pw + 5, -hw - 4):
                for sz in (-pd / 2 + 3, pd / 2 - 3):
                    bd.box(fr, (sx, (DECK_TOP - 1.6 - 5.5) / 2, at + sz), (1.6, DECK_TOP + 3.9, 1.6), iu.PAL['timber_dark'], 0.05)
            f2 = iu.Frame(*fr.xz(-hw - pw * 0.55, at), DECK_TOP - 0.0, theta, 1.5)
            iu.timber_building(bd, f2, 16, 13, 8, 6, iu.PAL['timber'], iu.PAL['roof'])
        # a berth beside the seaward end for ships to snap to
        if f['type'] == 'pier' and not (a_land and b_land):
            sea_end = L / 2 if not b_land else -L / 2
            fdir = 1 if not b_land else -1
            wx, wz = fr.xz(hw + 20, sea_end - fdir * 48)
            slips.append(dict(name=f'DockSlip_{n_slip}', pos=(wx, -wz, 0.0), yaw=theta if fdir > 0 else theta + math.pi, length=70.0))
            n_slip += 1
    return bd


# ------------------------------------------------------------------ buildings and props
def build_props():
    bd = iu.Builder('Props_Structures', seed=41)
    S = 2.5  # outposts draw their buildings at 2.5x, same as islandMesh.js
    for f in data['features']:
        t = f['type']
        if t not in ('tavern', 'shipwright', 'trading_post', 'lookout', 'merchant_stall', 'lantern_post'):
            continue
        g = max(lm.height(f['dx'], f['dz']), 0.0)
        fr = iu.Frame(f['dx'], f['dz'], g, -f.get('heading', 0), S)
        if t == 'tavern':
            iu.timber_building(bd, fr, 30, 22, 12, 9, iu.hexc('#b08a5e'), PAL['roof'], porch=False, chimney=True)
            iu.lantern_post(bd, fr, (18, 0.7, -14))
            iu.crate(bd, fr, (-17, 0.7, -14)); iu.barrel(bd, fr, (-12.5, 0.7, -15.5)); iu.barrel(bd, fr, (-9.5, 0.7, -14.5), r=1.4, h=3)
        elif t == 'shipwright':
            iu.timber_building(bd, fr, 28, 20, 12, 8, iu.hexc('#9a7a54'), PAL['roof_dark'], chimney=True)
            bd.box(fr, (24, 1.0, 0), (10, 1, 40), PAL['plank_light'], 0.06)
            for i in range(3):
                bd.box(fr, (24, 3.2 + i * 0.1, -12 + i * 12), (4.5, 2.6, 4.5), PAL['timber_dark'], 0.08)
        elif t == 'trading_post':
            k = 0.8 if f.get('small') else 1.0
            iu.timber_building(bd, fr, 24 * k, 18 * k, 10 * k, 7 * k, iu.hexc('#a67e52'), PAL['roof'], porch=True)
            for i in range(3):
                iu.crate(bd, fr, (-8 + i * 4.2, 0.7, -19 * k - 1))
            iu.barrel(bd, fr, (9 * k, 0.7, -19 * k - 1))
        elif t == 'lookout':
            iu.watchtower(bd, fr)
        elif t == 'lantern_post':
            iu.lantern_post(bd, fr, (0, 0, 0))
    return bd


# ------------------------------------------------------------------ assemble
def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    slips = []
    mat_solid = iu.vcol_material('island_vcol', rough=0.92)
    mat_water = iu.vcol_material('island_shoals', rough=0.3, alpha=0.5)
    builders = [(build_terrain(), mat_solid, 'ground'), (build_cliffs(), mat_solid, 'obstacle'),
                (build_docks(slips), mat_solid, 'dock'), (build_props(), mat_solid, 'props'), (build_shoals(), mat_water, 'water')]
    objs = [bd.to_object(m, kind=k) for bd, m, k in builders]
    solids = [o for o in objs if o['kind'] != 'water']
    tris = iu.count_tris(objs)
    print('[island_f7] triangles:', {o.name: len(o.data.loop_triangles) for o in objs}, 'total', tris)
    if tris >= TRI_BUDGET:
        sys.exit(f'[island_f7] over budget: {tris} >= {TRI_BUDGET}')
    iu.bake_ao(solids, samples=10, dist=18.0, strength=0.42)
    empties = []
    for s in slips:
        e = bpy.data.objects.new(s['name'], None)
        e.empty_display_type = 'ARROWS'
        e.location = s['pos']
        e.rotation_euler = (0, 0, s['yaw'])
        e['export'] = True
        e['berth_length'] = s['length']
        bpy.context.scene.collection.objects.link(e)
        empties.append(e)
    iu.export_glb(iu.OUT / f'island_{SLUG}.glb', objs + empties)
    print('[island_f7] wrote', iu.OUT / f'island_{SLUG}.glb')
    iu.register_island(SLUG, dict(file=f'island_{SLUG}.glb', id=data['id'], grid=data['grid'], name=data['name'], triangles=tris,
                                  meshes=['Terrain_Ground', 'Cliffs_Obstacle', 'Dock_Pier', 'Props_Structures', 'Shoals_Water'],
                                  slips=[s['name'] for s in slips]))
    iu.render_contact_sheet(iu.OUT / f'island_{SLUG}_preview.png', centre=(0, 0, 20), extent=1000)
    print('[island_f7] wrote', iu.OUT / f'island_{SLUG}_preview.png')


if __name__ == '__main__':
    main()
