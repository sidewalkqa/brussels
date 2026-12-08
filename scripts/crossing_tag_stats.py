from __future__ import annotations

import json

import geopandas as gpd
from shapely.geometry import shape

from analysis_boundary import inside
from crossing_tags import CrossingTagCounter
from geo_io import GEOMETRY_ERRORS, skip_geometry
from tag_values import clean_tag


def _crossing_nodes(highways_path: str) -> list[tuple]:
    try:
        with open(highways_path, encoding="utf-8") as fh:
            raw = json.load(fh)
    except (OSError, ValueError):
        return []
    features = raw.get("features", [])
    if isinstance(features, dict):
        features = features.get("features", [])
    rows = []
    for feat in features:
        if not isinstance(feat, dict):
            continue
        geom = feat.get("geometry") or {}
        props = feat.get("properties") or {}
        if geom.get("type") != "Point" or clean_tag(props.get("highway")) != "crossing":
            continue
        try:
            rows.append((shape(geom), props))
        except GEOMETRY_ERRORS:
            skip_geometry("crossing tag stats: crossing node")
            continue
    return rows


def compute_crossing_tag_stats(highways_path: str = "highways.geojson", boundary=None) -> dict:
    rows = _crossing_nodes(highways_path)
    counter = CrossingTagCounter()
    if rows:
        geoms = gpd.GeoSeries([g for g, _ in rows], crs="EPSG:4326").to_crs("EPSG:31370")
        for keep, (_, props) in zip(inside(geoms, boundary), rows):
            if keep:
                counter.add(props)
    stats = counter.summary()
    print(
        f"  highway=crossing nodes: {stats['nodes']} | "
        f"markings + signals {stats['complete_pct']} % | "
        f"crossing:markings=* {stats['with_markings_pct']} % | "
        f"crossing:signals=* {stats['with_signals_pct']} %"
    )
    return stats
