"""Sanctuary Cove (F-7, id tallow_harbor) rebuilt as a sculpted low-poly island in headless Blender.

    blender --background --factory-startup --python scripts/blender/build_island_f7.py

Input : scripts/blender/data/island_f7.json   (node scripts/export-island-blender.mjs F-7 f7): the exact seeded
        coastlines, peaks, features and reef flats the Sea Chart and islandMesh.js use, so the silhouette, cove,
        islets, pier / bridge end points and building positions are 1:1 with the game.
Output: public/assets/generated/island_f7.glb (Terrain_Ground, Cliffs_Obstacle, Dock_Pier, Props_Structures,
        Shoals_Water, DockSlip_n), island_f7_preview.png and the islands.json manifest entry.
        All the generation code lives in island_utils.IslandBuild; granite massif, lawns, timber outpost.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import island_utils as iu  # noqa: E402

if __name__ == '__main__':
    iu.IslandBuild('f7', style='granite', unified=True).run()
