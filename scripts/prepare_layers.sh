#!/usr/bin/env bash
set -euo pipefail

PBF="$1"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

PEDESTRIAN_FILTERS=(
  w/highway=footway
  w/highway=pedestrian
  w/highway=path
  w/highway=living_street
  w/highway=steps
  w/highway=elevator
  w/highway=cycleway
  w/highway=track
  w/highway=platform
  w/railway=platform
  w/public_transport=platform
  n/highway=elevator
  n/highway=crossing
  n/amenity=elevator
)

ROAD_FILTERS=(
  w/highway=residential
  w/highway=unclassified
  w/highway=tertiary
  w/highway=tertiary_link
  w/highway=secondary
  w/highway=secondary_link
  w/highway=primary
  w/highway=primary_link
)

osmium tags-filter "$PBF" \
  "${PEDESTRIAN_FILTERS[@]}" \
  -o highways_ped.osm.pbf --overwrite

osmium export highways_ped.osm.pbf \
  --geometry-types=linestring,point \
  --attributes=type,id \
  -o highways_lines.geojson --overwrite
osmium export highways_ped.osm.pbf \
  --geometry-types=polygon \
  --attributes=type,id \
  -o highways_areas.geojson --overwrite
jq '
  def is_platform:
    .highway == "platform"
    or (.highway == null and (.railway == "platform" or .public_transport == "platform"));
  .features |= map(
    select((.properties | is_platform) and .properties.area == "yes")
    | .geometry |= {type: "MultiLineString", coordinates: [.coordinates[][]]}
  )
' highways_areas.geojson > platform_outlines.geojson
jq -s '
  .[0].features += .[1].features
  | .[0]
  | .features |= map(
      if .properties.highway == null
         and .geometry.type != "Point"
         and (.properties.railway == "platform" or .properties.public_transport == "platform")
      then .properties.highway = "platform"
      else . end
    )
' highways_lines.geojson platform_outlines.geojson > highways.geojson

jq '(.features[] | select(
  .properties.highway == "elevator" or
  .properties.amenity == "elevator"
)) |= . + {"tippecanoe": {"minzoom": 9}}' \
  highways.geojson > highways_fixed.geojson
mv highways_fixed.geojson highways.geojson

jq '
  .features |= map(
    .properties |= {
      highway:    .highway,
      amenity:    .amenity,
      name:       .name,
      foot:       .foot,
      bicycle:    .bicycle,
      access:     .access,
      segregated: .segregated,
      "crossing:continuous": .["crossing:continuous"],
      crossing:   .crossing,
      "crossing:markings": .["crossing:markings"],
      "crossing:signals":  .["crossing:signals"],
      tactile_paving: .tactile_paving,
      "@type": .["@type"],
      "@id": .["@id"]
    }
    | with_entries(select(.value != null and .value != ""))
  )
' highways.geojson > highways_slim.geojson
mv highways_slim.geojson highways.geojson

osmium tags-filter "$PBF" \
  "${ROAD_FILTERS[@]}" \
  -o roads_sidewalk.osm.pbf --overwrite
osmium export roads_sidewalk.osm.pbf \
  --geometry-types=linestring \
  --attributes=type,id \
  -o sidewalk_roads_raw.geojson --overwrite

osmium tags-filter "$PBF" \
  w/highway=footway w/highway=pedestrian \
  -o footways_sidewalk.osm.pbf --overwrite
osmium export footways_sidewalk.osm.pbf \
  --geometry-types=linestring \
  --attributes=type,id \
  -o sidewalk_footways_raw.geojson --overwrite

osmium tags-filter "$PBF" n/barrier=kerb n/kerb=no \
  -o kerbs.osm.pbf --overwrite
osmium export kerbs.osm.pbf \
  --geometry-types=point \
  --attributes=type,id \
  -o kerbs_raw.geojson --overwrite

osmium tags-filter "$PBF" nwr/public_transport=platform \
  -o platforms.osm.pbf --overwrite
osmium export platforms.osm.pbf \
  --geometry-types=point,linestring,polygon \
  --attributes=type,id \
  -o platforms_raw.geojson --overwrite

osmium tags-filter "$PBF" w/highway=service \
  -o service_roads.osm.pbf --overwrite
osmium export service_roads.osm.pbf --geometry-types=linestring \
  -o service_roads_raw.geojson --overwrite

osmium tags-filter "$PBF" w/highway=cycleway \
  -o cycleways.osm.pbf --overwrite
osmium export cycleways.osm.pbf --geometry-types=linestring \
  -o cycleways_raw.geojson --overwrite

osmium tags-filter "$PBF" w/highway=track \
  -o tracks.osm.pbf --overwrite
osmium export tracks.osm.pbf --geometry-types=linestring \
  -o tracks_raw.geojson --overwrite

osmium tags-filter "$PBF" \
  --expressions="$HERE/routing_filters.txt" \
  -o routing_raw.osm.pbf --overwrite

osmium cat routing_raw.osm.pbf -o routing_raw.osm --overwrite
