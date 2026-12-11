"""The Glorious Sea Dog Tavern (K-11, id guild_arena_k11), the home outpost, in headless Blender.

    blender --background --factory-startup --python scripts/blender/build_island_k11.py

An original Keg Lords layout: a crescent of land curled round a sheltered lagoon, the harbour (two quay piers)
inside the curve, shops lining the inner shore facing the water, the tavern on the rise under a free-standing sea
arch (with a lookout on top) at the west tip, two gate islets across the lagoon mouth joined by one rope bridge
with a half-sunk wreck beyond, and a shoal field of scattered rocks across the approach.

Input : scripts/blender/data/island_k11.json   (node scripts/export-island-blender.mjs K-11 k11)
Output: public/assets/generated/island_k11.glb, island_k11_preview.png and the islands.json manifest entry.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import island_utils as iu  # noqa: E402

if __name__ == '__main__':
    iu.IslandBuild('k11', style='granite', palms=True, decor=True, unified=True, rock='dark', rock_step=9).run()
