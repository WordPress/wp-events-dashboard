#!/bin/sh
# Optional data refresh. Normal builds use the checked-in TopoJSON.
set -eu
cd "$(dirname "$0")"
out="$PWD/src/boundaries.json"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
curl -fsSL https://naturalearth.s3.amazonaws.com/5.1.1/10m_cultural/ne_10m_admin_1_states_provinces_lakes.zip -o states.zip
echo '7c41f8aa2827c6cfbd458faff584119bb3a628047f0c4b45cff5fa071cc8a11b  states.zip' | shasum -a 256 -c -
unzip -q states.zip '*.shp' '*.dbf' '*.prj' '*.shx' '*.cpg'

# Simplify once, then derive both layers from the same edges. Keep only
# shared domestic edges for states. Group them by detail level, not by polygon.
npx --yes --ignore-scripts mapshaper@0.8.40 *.shp -rename-layers regions -simplify 3% keep-shapes \
  -lines + where='!!B && !!A && A.admin === B.admin' each='zoom=Math.min(5,Math.max(A.scalerank,B.scalerank))' name=states \
  -dissolve zoom \
  -dissolve admin target=regions name=countries -rename-fields name=admin \
  -o target=countries,states format=topojson quantization=65536 atlas.json
cp atlas.json "$out"
