#!/usr/bin/env bash
# Export blueprint data and build the Blender GLBs for the given grid squares (e.g. B-7 C-4), or every
# island without a hand-tuned build script when none are given.
set -u
cd "$(dirname "$0")/.."
PY=${BLENDER_PY:-/tmp/bv/bin/python}
export PREVIEW_ENGINE=${PREVIEW_ENGINE:-CYCLES}
grids=("$@")
if [ ${#grids[@]} -eq 0 ]; then
  mapfile -t grids < <(node -e "const w=require('./src/data/worldMap.json');for(const l of w.locations)console.log(l.grid)")
fi
for g in "${grids[@]}"; do
  slug=$(echo "$g" | tr 'A-Z' 'a-z' | tr -d '-')
  node scripts/export-island-blender.mjs "$g" "$slug" >/dev/null || { echo "EXPORT FAIL $g"; continue; }
  if [ -f "scripts/blender/build_island_${slug}.py" ]; then script="scripts/blender/build_island_${slug}.py"; args=(); else script=scripts/blender/build_generic.py; args=("$slug"); fi
  if "$PY" "$script" "${args[@]}" >"/tmp/build_${slug}.log" 2>&1; then
    echo "OK   $g $(grep -o 'total [0-9]*' /tmp/build_${slug}.log | tail -1)"
  else
    echo "FAIL $g $(tail -2 /tmp/build_${slug}.log | tr '\n' ' ')"
  fi
done
