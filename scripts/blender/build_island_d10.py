"""Gilded Sands Outpost (D-10, id port_halyard) in headless Blender: four golden sandbars round a lagoon.

    blender --background --factory-startup --python scripts/blender/build_island_d10.py

Input : scripts/blender/data/island_d10.json   (node scripts/export-island-blender.mjs D-10 d10): the exact
        coastlines, peaks and features the Sea Chart / islandMesh.js use, so every shoreline, pier and bridge end
        point, building and sea-stack position (the game's collision and dock triggers) is unchanged.
Output: public/assets/generated/island_d10.glb (Terrain_Ground, Cliffs_Obstacle, Dock_Pier, Props_Structures,
        Shoals_Water, DockSlip_n), island_d10_preview.png and the islands.json manifest entry.
Look  : broad terraced golden sandbars with sparse scrub, banded weathered-sandstone sea stacks, long timber
        piers with lantern posts and cargo at the landings, tavern / trading posts / shipwright / watchtower,
        and baked coastal palms (the loader then skips the procedural palm groves for this island).
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import island_utils as iu  # noqa: E402

if __name__ == '__main__':
    iu.IslandBuild('d10', style='sandstone', plank_step=4.4, piling_step=24.0, palms=True, decor=True,
                   stack_strata=lambda h: max(2, min(6, round(h / 8)))).run()
