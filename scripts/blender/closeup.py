"""Close-up render of part of a built island GLB (review aid).

    PREVIEW_ENGINE=CYCLES python scripts/blender/closeup.py <slug> <x> <z> <extent> <out.png> [yaw_deg] [pitch_deg]

x, z are island-local game coordinates (x east, z south).
"""
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import island_utils as iu  # noqa: E402

slug, x, z, ext, out = sys.argv[-5] if len(sys.argv) < 8 else sys.argv[-7], 0, 0, 0, ''
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
slug, x, z, ext, out = args[0], float(args[1]), float(args[2]), float(args[3]), args[4]
yaw = math.radians(float(args[5])) if len(args) > 5 else 0.0
pitch = math.radians(float(args[6])) if len(args) > 6 else math.radians(28)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(iu.OUT / f'island_{slug}.glb'))
sc = bpy.context.scene
iu._studio(sc, iu.PAL['sea'])
iu._engine(sc, 'CYCLES')
cd = bpy.data.cameras.new('c')
cd.type = 'ORTHO'
cd.ortho_scale = ext
cd.clip_end = 40000
cam = bpy.data.objects.new('c', cd)
sc.collection.objects.link(cam)
sc.camera = cam
t = Vector((x, -z, 12.0))
d = 1200.0
cam.location = t + Vector((math.sin(yaw) * math.cos(pitch) * d, -math.cos(yaw) * math.cos(pitch) * d, math.sin(pitch) * d))
cam.rotation_euler = (t - cam.location).to_track_quat('-Z', 'Y').to_euler()
sc.render.filepath = out
sc.render.resolution_x = sc.render.resolution_y = 900
bpy.ops.render.render(write_still=True)
