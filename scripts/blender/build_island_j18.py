"""Plunderer's Outpost (J-18, id brasswick_landing) in headless Blender: sand neck, tiered grey massif, timber piers.

    blender --background --factory-startup --python scripts/blender/build_island_j18.py

Input : scripts/blender/data/island_j18.json   (node scripts/export-island-blender.mjs J-18 j18): the coastline,
        peaks and features hand-traced in scripts/build-world.mjs (case 'plunderers_peak') from the chart and
        aerial references, the same data the Sea Chart and islandMesh.js read, so the 2D chart, the dock slips
        and every building stay aligned 1:1 with the GLB.
Output: public/assets/generated/island_j18.glb (Terrain_Ground, Cliffs_Obstacle, Dock_Pier, Props_Structures,
        Shoals_Water, DockSlip_n), island_j18_preview.png and the islands.json manifest entry.
Look  : wet shoreline and golden beach, stratified grey/ochre massif with mossy ledges, winding cliff trails,
        weathered plank piers, lower beach shops, the high tavern and baked coastal palms.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import island_utils as iu  # noqa: E402

if __name__ == '__main__':
    iu.IslandBuild('j18', style='granite', palms=True, decor=True,
                   rock='sandstone', stack_strata=lambda h: max(2, min(5, round(h / 70)))).run()
