"""Daggerfang Outpost (M-8, id lanternmoor) in headless Blender: one unified diagonal ridge massif.

    blender --background --factory-startup --python scripts/blender/build_island_m8.py

Input : scripts/blender/data/island_m8.json   (node scripts/export-island-blender.mjs M-8 m8): the coastline, ridge
        splines, features and piers hand-traced in scripts/build-world.mjs (case 'daggerfang_ridge') from the chart
        and aerial references: the same data the Sea Chart reads, so the chart, dock slips and buildings stay 1:1.
Output: public/assets/generated/island_m8.glb (Terrain_Ground, Cliffs_Obstacle, Dock_Pier, Props_Structures,
        Shoals_Water, DockSlip_n), island_m8_preview.png and the islands.json manifest entry.
Look  : the mountain is ONE displaced terrain mesh (ridge splines + stratified terraces + faceted risers, shaded by
        slope and height, no snow). Steep risers belong to Cliffs_Obstacle. Detached sea stacks are single faceted
        crags. Arched cavern portal in the south face, twin fire-brazier beacons and a row of wreck ribs at the bay
        mouth, a long south-east pier with a T-dock, a west pier, and the tavern / shops / palms on the lower sand.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import island_utils as iu  # noqa: E402

if __name__ == '__main__':
    iu.IslandBuild('m8', style='granite', palms=True, decor=True, unified=True, arch=True, rock='dark').run()
