"""Frostgate Anchorage (U-4, id frostgate_anchorage): the Rimeglass Reach outpost, in headless Blender.

    blender --background --factory-startup --python scripts/blender/build_island_u4.py

An original ice-region island: a glacier-capped body split by a fjord whose harbour (two piers) lies deep inside,
snowbound shops and a tavern on the east terraces, aurora beacons on the fjord lips, pack-ice floes and bergs
across the mouth, and puzzle landmarks: three aligned ice pillars, a countable whale skeleton, a wreck frozen in a
floe, a steaming hot spring ringed with stones, and an ice-cave mouth in the glacier toe (see blueprint hooks).

Input : scripts/blender/data/island_u4.json   (node scripts/export-island-blender.mjs U-4 u4)
Output: public/assets/generated/island_u4.glb, island_u4_preview.png and the islands.json manifest entry.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import island_utils as iu  # noqa: E402

if __name__ == '__main__':
    iu.IslandBuild('u4', style='snow', palms=False, decor=True, unified=True, arch=True, rock='ice', rock_step=9).run()
