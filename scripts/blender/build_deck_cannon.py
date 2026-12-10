"""Headless Blender generator: beveled low-poly naval deck cannon on a stepped wooden carriage.

Run:  blender --background --factory-startup --python scripts/blender/build_deck_cannon.py
(also works with the `bpy` pip wheel: python scripts/blender/build_deck_cannon.py)

Outputs (repo-relative):
  public/assets/generated/deck_cannon.glb           game-ready model, < 4000 tris, PBR materials + vertex colours
  public/assets/generated/deck_cannon_preview.png   2x2 orthographic contact sheet
                                                    [ front | side ]
                                                    [ top   | 3/4 iso ]

Conventions: metres, origin at the centre of the base (floor level, z = 0 in Blender), muzzle points +Y in
Blender (-Z after the glTF Y-up conversion). Two meshes: deck_cannon_wood and deck_cannon_iron.
"""
import math
import os
import random
import sys
from pathlib import Path

import bpy  # must come first: the pip wheel registers bmesh/mathutils on import
import bmesh
from mathutils import Matrix, Vector

TRI_BUDGET = 4000
TILE = 640  # px per preview tile

try:
    ROOT = Path(__file__).resolve().parents[2]
except NameError:  # pragma: no cover - run from an interactive console
    ROOT = Path(os.getcwd())
OUT = ROOT / 'public' / 'assets' / 'generated'
OUT.mkdir(parents=True, exist_ok=True)

# ------------------------------------------------------------------ helpers
def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_rgba(h):
    h = h.lstrip('#')
    return tuple(srgb_to_linear(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4)) + (1.0,)


PARTS = []  # (material key, bmesh)
_rng = random.Random(1717)


def new_part(mat_key):
    bm = bmesh.new()
    PARTS.append((mat_key, bm))
    return bm


def bevel_all(bm, width=0.012):
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=width, segments=1, affect='EDGES', profile=0.5)


def xform(bm, matrix):
    bmesh.ops.transform(bm, matrix=matrix, verts=list(bm.verts))


def box(mat_key, centre, size, rot=(0, 0, 0), bevel=0.012):
    bm = new_part(mat_key)
    bmesh.ops.create_cube(bm, size=1.0)
    xform(bm, Matrix.Diagonal((*size, 1.0)))
    if bevel:
        bevel_all(bm, bevel)
    r = Matrix.Rotation(rot[0], 4, 'X') @ Matrix.Rotation(rot[1], 4, 'Y') @ Matrix.Rotation(rot[2], 4, 'Z')
    xform(bm, Matrix.Translation(centre) @ r)
    return bm


def cylinder_x(mat_key, centre, radius, length, segs=14, radius2=None, bevel=0.0):
    """Cylinder whose axis is the X axis."""
    bm = new_part(mat_key)
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs,
                          radius1=radius, radius2=radius if radius2 is None else radius2, depth=length)
    if bevel:
        bevel_all(bm, bevel)
    xform(bm, Matrix.Translation(centre) @ Matrix.Rotation(math.pi / 2, 4, 'Y'))
    return bm


def prism_yz(mat_key, x0, thickness, profile, bevel=0.01):
    """Extrude a (y, z) polygon along X from x0 to x0 + thickness."""
    bm = new_part(mat_key)
    verts = [bm.verts.new((x0, y, z)) for y, z in profile]
    face = bm.faces.new(verts)
    bmesh.ops.recalc_face_normals(bm, faces=[face])
    ext = bmesh.ops.extrude_face_region(bm, geom=[face])
    moved = [v for v in ext['geom'] if isinstance(v, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, vec=(thickness, 0, 0), verts=moved)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    if bevel:
        bevel_all(bm, bevel)
    return bm


def spin_y(mat_key, profile, axis_z, segs=16, closed=False):
    """Revolve a (radius, y) profile about the Y axis, then lift it so the axis sits at height axis_z."""
    bm = new_part(mat_key)
    verts = [bm.verts.new((r, y, 0.0)) for r, y in profile]
    edges = [bm.edges.new((verts[i], verts[i + 1])) for i in range(len(verts) - 1)]
    if closed:
        edges.append(bm.edges.new((verts[-1], verts[0])))
    bmesh.ops.spin(bm, geom=verts + edges, cent=(0, 0, 0), axis=(0, 1, 0), dvec=(0, 0, 0), angle=math.tau, steps=segs,
                   use_merge=True, use_duplicate=False)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    xform(bm, Matrix.Translation((0, 0, axis_z)))
    return bm


def paint(bm, base_hex, jitter=0.07, bore=False):
    """Per-face flat vertex colours: base tint, random jitter, ground-occlusion fade, lighter tops."""
    layer = bm.loops.layers.float_color.get('Col') or bm.loops.layers.float_color.new('Col')
    base = hex_rgba(base_hex)
    for f in bm.faces:
        c = f.calc_center_median()
        k = 1.0 + (_rng.random() - 0.5) * 2 * jitter
        k *= 0.80 + 0.20 * min(1.0, max(0.0, c.z / 0.8))
        k *= 1.0 + 0.10 * f.normal.z
        col = [min(1.0, base[i] * k) for i in range(3)] + [1.0]
        if bore and c.y > 0.79 and math.hypot(c.x, c.z - 0.72) < 0.095:
            col = [0.004, 0.004, 0.005, 1.0]
        for loop in f.loops:
            loop[layer] = col


# ------------------------------------------------------------------ the cannon
AXIS_Z = 0.72   # bore axis height
TRUN_Y = 0.12   # trunnion position along the barrel

def build():
    wood_cheek, wood_dark, wood_light = '#6f4526', '#573620', '#8a5e37'
    iron_dark, iron_mid, iron_bright = '#25282d', '#3b3f46', '#555b64'

    # --- stepped carriage cheeks: (y, z) profile, trunnion bed notched at the front, three steps to the rear
    cheek = [(0.62, 0.34), (0.62, 0.78), (0.26, 0.78), (0.26, 0.66), (0.00, 0.66), (0.00, 0.78), (-0.20, 0.78),
             (-0.20, 0.66), (-0.44, 0.66), (-0.44, 0.56), (-0.68, 0.56), (-0.68, 0.46), (-0.96, 0.46), (-0.96, 0.22)]
    for x0 in (0.25, -0.37):
        paint(prism_yz('wood', x0, 0.12, cheek), wood_cheek)

    # --- bed plank, transoms, quoin and axle trees
    paint(box('wood', (0, -0.52, 0.45), (0.50, 0.92, 0.12)), wood_light)               # bed the barrel rests on
    paint(box('wood', (0, -0.93, 0.34), (0.50, 0.08, 0.24)), wood_dark)                # rear transom
    paint(box('wood', (0, 0.50, 0.55), (0.50, 0.10, 0.34)), wood_dark)                 # front transom
    paint(box('wood', (0, -0.60, 0.545), (0.30, 0.30, 0.07), rot=(math.radians(-9), 0, 0), bevel=0.008), wood_light)  # quoin
    paint(box('wood', (0, 0.42, 0.26), (1.06, 0.12, 0.11)), wood_dark)                 # front axle tree
    paint(box('wood', (0, -0.78, 0.16), (1.00, 0.10, 0.09)), wood_dark)                # rear axle tree

    # --- wheels: big front wheels, small rear trucks, each with an iron tyre and hub
    for sx in (1, -1):
        paint(cylinder_x('wood', (sx * 0.52, 0.42, 0.26), 0.255, 0.13, 14, bevel=0.008), wood_dark)
        paint(cylinder_x('iron', (sx * 0.52, 0.42, 0.26), 0.272, 0.05, 14), iron_mid)
        paint(cylinder_x('iron', (sx * 0.58, 0.42, 0.26), 0.055, 0.05, 8), iron_bright)
        paint(cylinder_x('wood', (sx * 0.47, -0.78, 0.16), 0.155, 0.11, 12, bevel=0.006), wood_dark)
        paint(cylinder_x('iron', (sx * 0.47, -0.78, 0.16), 0.168, 0.045, 12), iron_mid)
        paint(cylinder_x('iron', (sx * 0.525, -0.78, 0.16), 0.04, 0.04, 8), iron_bright)

    # --- iron trunnions through the cheeks, with capsquare straps and bolts
    paint(cylinder_x('iron', (0, TRUN_Y, AXIS_Z), 0.058, 0.88, 10), iron_bright)
    for sx in (1, -1):
        paint(cylinder_x('iron', (sx * 0.43, TRUN_Y, AXIS_Z), 0.075, 0.05, 10), iron_bright)
        paint(box('iron', (sx * 0.31, TRUN_Y, 0.795), (0.15, 0.30, 0.03), bevel=0.006), iron_mid)   # capsquare strap
        for dy in (-0.10, 0.10):
            paint(cylinder_x('iron', (sx * 0.372, TRUN_Y + dy, 0.795), 0.016, 0.02, 6), iron_bright)
        paint(box('iron', (sx * 0.31, 0.60, 0.56), (0.16, 0.025, 0.30), bevel=0.005), iron_mid)     # front cheek band
        paint(box('iron', (sx * 0.31, -0.93, 0.34), (0.16, 0.025, 0.22), bevel=0.005), iron_mid)    # rear cheek band
        for dz in (-0.07, 0.07):
            paint(cylinder_x('iron', (sx * 0.386, 0.60, 0.56 + dz), 0.016, 0.02, 6), iron_bright)
            paint(cylinder_x('iron', (sx * 0.386, -0.93, 0.34 + dz), 0.016, 0.02, 6), iron_bright)

    # --- breeching ring on the rear transom (small torus: closed circle profile)
    ring_prof = [(0.05 + 0.014 * math.cos(a), 0.014 * math.sin(a)) for a in [i * math.tau / 5 for i in range(5)]]
    bm = spin_y('iron', ring_prof, 0.0, segs=10, closed=True)
    xform(bm, Matrix.Translation((0, -1.0, 0.36)) @ Matrix.Rotation(math.pi / 2, 4, 'X'))
    paint(bm, iron_bright)

    # --- barrel: cascabel button, breech, reinforces with astragal rings, chase, muzzle swell and bored muzzle
    barrel = [(0.0, -1.07), (0.06, -1.04), (0.075, -0.99), (0.06, -0.94), (0.10, -0.92), (0.17, -0.90), (0.21, -0.86),
              (0.215, -0.79), (0.20, -0.77), (0.205, -0.60), (0.222, -0.585), (0.222, -0.545), (0.192, -0.525),
              (0.186, -0.20), (0.202, -0.185), (0.202, -0.145), (0.172, -0.125), (0.155, 0.50), (0.142, 0.80),
              (0.172, 0.84), (0.192, 0.89), (0.192, 0.95), (0.105, 0.97), (0.09, 0.96), (0.09, 0.80), (0.0, 0.80)]
    paint(spin_y('iron', barrel, AXIS_Z, segs=16), iron_dark, jitter=0.03, bore=True)
    # breech ring: a raised iron band hugging the base ring
    ring = [(0.205, -0.80), (0.236, -0.795), (0.246, -0.765), (0.236, -0.735), (0.205, -0.73)]
    paint(spin_y('iron', ring, AXIS_Z, segs=16, closed=True), iron_mid, jitter=0.03)
    # trunnion collar blocks on the barrel
    paint(box('iron', (0, TRUN_Y, AXIS_Z), (0.40, 0.12, 0.36), bevel=0.01), iron_dark)


# ------------------------------------------------------------------ scene assembly
def make_material(name, metallic, rough, fallback_hex):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    attr = nt.nodes.new('ShaderNodeVertexColor')
    attr.layer_name = 'Col'
    nt.links.new(attr.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Roughness'].default_value = rough
    m.diffuse_color = hex_rgba(fallback_hex)
    m.metallic, m.roughness = metallic, rough
    return m


def assemble():
    build()
    mats = {'wood': make_material('deck_cannon_wood', 0.0, 0.78, '#7d4e2c'),
            'iron': make_material('deck_cannon_iron', 0.85, 0.48, '#2e3238')}
    objs = []
    for key in ('wood', 'iron'):
        target = bmesh.new()
        for k, part in PARTS:
            if k != key:
                continue
            tmp = bpy.data.meshes.new('tmp')
            part.to_mesh(tmp)
            target.from_mesh(tmp)
            bpy.data.meshes.remove(tmp)
        bmesh.ops.recalc_face_normals(target, faces=list(target.faces))
        mesh = bpy.data.meshes.new(f'deck_cannon_{key}')
        target.to_mesh(mesh)
        target.free()
        mesh.materials.append(mats[key])
        mesh.color_attributes.active_color = mesh.color_attributes['Col']  # else the exporter adds a white COLOR_0
        mesh.color_attributes.default_color_name = 'Col'
        for p in mesh.polygons:
            p.use_smooth = False
        ob = bpy.data.objects.new(f'deck_cannon_{key}', mesh)
        bpy.context.scene.collection.objects.link(ob)
        objs.append(ob)
    for _, part in PARTS:
        part.free()
    return objs


def triangle_count(objs):
    total = 0
    for ob in objs:
        ob.data.calc_loop_triangles()
        total += len(ob.data.loop_triangles)
    return total


def export_glb(path):
    op = bpy.ops.export_scene.gltf
    props = set(op.get_rna_type().properties.keys())
    want = dict(filepath=str(path), export_format='GLB', export_apply=True, use_selection=False, export_yup=True,
                export_materials='EXPORT', export_cameras=False, export_lights=False,
                export_colors=True, export_vertex_color='ACTIVE')
    op(**{k: v for k, v in want.items() if k in props})


# ------------------------------------------------------------------ preview renders
def setup_studio(scene, objs):
    world = bpy.data.worlds.new('studio')
    world.use_nodes = True
    bg = world.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = hex_rgba('#c9d4de')
    bg.inputs['Strength'].default_value = 1.0
    world.color = hex_rgba('#c9d4de')[:3]
    scene.world = world
    # soft studio rig (used by Cycles/Eevee; Workbench uses its own studio light)
    for name, loc, energy, size in (('key', (3.5, 2.5, 4.5), 450, 4.0), ('fill', (-4.0, 1.0, 2.5), 160, 5.0),
                                    ('rim', (0.0, -4.5, 3.0), 200, 3.0)):
        ld = bpy.data.lights.new(name, 'AREA')
        ld.energy, ld.size = energy, size
        lo = bpy.data.objects.new(name, ld)
        lo.location = loc
        direction = Vector((0, 0, 0.6)) - Vector(loc)
        lo.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
        scene.collection.objects.link(lo)
    # ground plane that only exists in the preview (never exported); painted to match the backdrop
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=7.0)
    layer = bm.loops.layers.float_color.new('Col')
    for f in bm.faces:
        for lp in f.loops:
            lp[layer] = hex_rgba('#c9d4de')
    mesh = bpy.data.meshes.new('floor')
    bm.to_mesh(mesh)
    bm.free()
    floor = bpy.data.objects.new('floor', mesh)
    floor.location.z = -0.004
    floor.name = 'preview_floor'
    mat = bpy.data.materials.new('floor')
    mat.use_nodes = True
    n = mat.node_tree
    a = n.nodes.new('ShaderNodeVertexColor')
    a.layer_name = 'Col'
    b = next(x for x in n.nodes if x.type == 'BSDF_PRINCIPLED')
    n.links.new(a.outputs['Color'], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = 1.0
    mesh.materials.append(mat)
    scene.collection.objects.link(floor)


def configure_engine(scene, engine):
    r = scene.render
    r.resolution_x = r.resolution_y = TILE
    r.resolution_percentage = 100
    r.image_settings.file_format = 'PNG'
    r.film_transparent = False
    scene.view_settings.view_transform = 'Standard'
    scene.view_settings.look = 'None'
    if engine == 'WORKBENCH':
        r.engine = 'BLENDER_WORKBENCH'
        d = scene.display
        d.render_aa = '8'
        s = d.shading
        s.light = 'STUDIO'
        s.color_type = 'VERTEX'
        s.show_shadows = True
        s.shadow_intensity = 0.35
        s.show_cavity = True
        s.cavity_type = 'BOTH'
        s.cavity_ridge_factor = 0.8
        s.cavity_valley_factor = 1.0
        s.show_object_outline = True
        s.object_outline_color = (0.05, 0.06, 0.08)
        s.show_specular_highlight = True
        scene.display.shading.background_type = 'WORLD'
    elif engine == 'EEVEE':
        names = [i.identifier for i in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items]
        r.engine = next(n for n in names if 'EEVEE' in n)
    else:
        r.engine = 'CYCLES'
        bpy.data.objects['preview_floor'].hide_render = True  # path tracer lights it brighter than the backdrop
        scene.cycles.device = 'CPU'
        scene.cycles.samples = 48
        scene.cycles.use_denoising = False
        scene.cycles.max_bounces = 4


def render_views(scene, tmpdir):
    cam_data = bpy.data.cameras.new('cam')
    cam_data.type = 'ORTHO'
    cam_data.clip_start, cam_data.clip_end = 0.1, 60
    cam = bpy.data.objects.new('cam', cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    target = Vector((0, 0, 0.55))
    views = [('front', (0, 7, 0.55), 2.35, None),          # looking at the muzzle
             ('side', (7, 0, 0.55), 2.65, None),
             ('top', (0, 0, 8), 2.65, (0, 0, 1)),
             ('iso', (4.6, 4.6, 3.7), 2.75, None)]
    paths = []
    for name, loc, ortho, up in views:
        cam.location = loc
        cam_data.ortho_scale = ortho
        d = target - Vector(loc)
        if name == 'top':
            cam.rotation_euler = (0, 0, math.pi)  # straight down, muzzle toward the top of the frame
            cam.rotation_euler = (0, 0, 0)
            cam.location = (0, 0, 8)
            cam.rotation_euler = (0, 0, 0)
        else:
            cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = str(tmpdir / f'{name}.png')
        bpy.ops.render.render(write_still=True)
        paths.append(scene.render.filepath)
    return paths


def contact_sheet(paths, out):
    import numpy as np
    imgs = []
    for p in paths:
        im = bpy.data.images.load(p)
        w, h = im.size
        arr = np.empty(w * h * 4, dtype=np.float32)
        im.pixels.foreach_get(arr)
        imgs.append(arr.reshape(h, w, 4))
    sheet = np.ones((TILE * 2, TILE * 2, 4), dtype=np.float32)
    # pixel rows run bottom-up: top row of the sheet = y offset TILE
    slots = [(0, TILE), (TILE, TILE), (0, 0), (TILE, 0)]  # front, side / top, iso
    for arr, (x, y) in zip(imgs, slots):
        sheet[y:y + TILE, x:x + TILE] = arr
    # thin dark gutters between tiles
    line = np.array([0.08, 0.09, 0.11, 1.0], dtype=np.float32)
    sheet[TILE - 1:TILE + 1, :] = line
    sheet[:, TILE - 1:TILE + 1] = line
    out_img = bpy.data.images.new('sheet', TILE * 2, TILE * 2, alpha=False)
    out_img.colorspace_settings.name = 'sRGB'
    out_img.pixels.foreach_set(sheet.reshape(-1))
    out_img.filepath_raw = str(out)
    out_img.file_format = 'PNG'
    out_img.save()


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    objs = assemble()
    tris = triangle_count(objs)
    print(f'[deck_cannon] triangles: {tris}')
    if tris >= TRI_BUDGET:
        sys.exit(f'[deck_cannon] over budget: {tris} >= {TRI_BUDGET}')
    export_glb(OUT / 'deck_cannon.glb')
    print('[deck_cannon] wrote', OUT / 'deck_cannon.glb')

    setup_studio(scene, objs)
    tmpdir = OUT / '_tmp_views'
    tmpdir.mkdir(exist_ok=True)
    order = [os.environ.get('PREVIEW_ENGINE', 'WORKBENCH').upper(), 'CYCLES']
    paths = None
    for engine in order:
        try:
            configure_engine(scene, engine)
            paths = render_views(scene, tmpdir)
            print('[deck_cannon] preview engine:', engine)
            break
        except Exception as exc:  # no GL context etc: fall through to the CPU path tracer
            print(f'[deck_cannon] {engine} render failed ({exc}); trying next engine')
    if not paths:
        sys.exit('[deck_cannon] no render engine worked')
    contact_sheet(paths, OUT / 'deck_cannon_preview.png')
    print('[deck_cannon] wrote', OUT / 'deck_cannon_preview.png')
    for p in tmpdir.glob('*.png'):
        p.unlink()
    tmpdir.rmdir()


if __name__ == '__main__':
    main()
