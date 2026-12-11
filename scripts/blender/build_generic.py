"""Generic island build: reads scripts/blender/data/island_<slug>.json and picks the style from the region.

    PREVIEW_ENGINE=CYCLES python scripts/blender/build_generic.py <slug> [<slug> ...]

Used for every island that does not have its own hand-tuned build_island_<slug>.py. Retries with a coarser
cliff mesh when a build goes over the triangle budget.
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import island_utils as iu  # noqa: E402

REGION = {
    'jadewater_shallows': dict(style='granite', palms=True, rock=None),
    'mossback_isles': dict(style='granite', palms=True, rock=None),
    'ochre_wilds': dict(style='dry', palms=False, rock='sandstone'),
    'cinder_reach': dict(style='ash', palms=False, rock='dark'),
    'rimeglass_reach': dict(style='snow', palms=False, rock='ice'),
}


def build(slug):
    data = json.loads((iu.DATA / f'island_{slug}.json').read_text())
    cfg = REGION[data['region']]
    last = None
    for step, plank, piling in ((6, 3.4, 17.0), (8, 3.8, 20.0), (10, 4.4, 24.0), (14, 5.0, 30.0), (18, 6.0, 36.0)):
        try:
            iu.IslandBuild(slug, style=cfg['style'], palms=cfg['palms'], rock=cfg['rock'], decor=True, unified=True, arch=True,
                           rock_step=step, plank_step=plank, piling_step=piling, ao_samples=8).run()
            return
        except SystemExit as e:   # over budget: coarser cliffs and piers
            last = e
            print(f'[{slug}] retry with rock_step > {step}: {e}')
    raise last


if __name__ == '__main__':
    for s in sys.argv[1:]:
        build(s)
