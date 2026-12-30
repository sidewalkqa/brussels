from __future__ import annotations

import math
import os
from dataclasses import dataclass, field

import geopandas as gpd

from analysis_boundary import clip_lines, touches_area
from config import (
    FOOT_ALLOWED,
    ROAD_TYPES_SIDEWALK_EXPECTED,
    SIDEWALK_GAP_MAX_ANGLE,
    SIDEWALK_GAP_MIN_COVERAGE,
    SIDEWALK_GAP_OFFSET_M,
    SIDEWALK_GAP_SEARCH_M,
)
from geo_io import GEOMETRY_ERRORS, SpatialIndex, osm_ids, read_lines, skip_geometry, tag, text, write_layer
from sidewalk_tags import has_absent_side
from timing import step

SEPARATE_CANDIDATES_FILE = "sidewalk_separate_candidates.geojson"

_GAP_ROAD_TYPES = ROAD_TYPES_SIDEWALK_EXPECTED - {"service"}
_SIDEWALK_TAGS = ("sidewalk", "sidewalk:left", "sidewalk:right", "sidewalk:both")
_KEPT_FOOTWAYS = ("sidewalk", "link", "crossing", "traffic_island")

_MIN_ROAD_LENGTH = 20.0

_MIN_CLIPPED_LENGTH = 3.0


def _line_bearing(geom) -> float | None:
    coords = list(geom.coords)
    if len(coords) < 2:
        return None
    dx = coords[-1][0] - coords[0][0]
    dy = coords[-1][1] - coords[0][1]
    if abs(dx) < 0.01 and abs(dy) < 0.01:
        return None
    angle = math.degrees(math.atan2(dy, dx)) % 360
    return angle % 180


def _is_parallel(road_bearing: float, footway_bearing: float | None) -> bool:
    if footway_bearing is None:
        return False
    diff = abs(road_bearing - footway_bearing)
    if diff > 90:
        diff = 180 - diff
    return diff <= SIDEWALK_GAP_MAX_ANGLE


def _iter_linestrings(geom):
    gt = geom.geom_type
    if gt == "LineString":
        yield geom
    elif gt == "MultiLineString":
        yield from geom.geoms
    elif gt == "GeometryCollection":
        for sub in geom.geoms:
            yield from _iter_linestrings(sub)


def _parallel_coverage(zone, road_bearing: float, road_length: float, footways: SpatialIndex) -> float:
    total_length = 0.0
    for i in footways.candidates(zone):
        fw = footways.geoms[i]
        if not fw.intersects(zone):
            continue
        try:
            clipped = fw.intersection(zone)
        except GEOMETRY_ERRORS:
            skip_geometry("sidewalk gaps: footway clipped to the side zone")
            continue
        if clipped.is_empty:
            continue
        for piece in _iter_linestrings(clipped):
            piece_length = piece.length
            if piece_length < _MIN_CLIPPED_LENGTH:
                continue
            if _is_parallel(road_bearing, _line_bearing(piece)):
                total_length += piece_length
    return total_length / road_length if road_length > 0 else 0.0


def _covered_sides(geom, bearing: float, footways: SpatialIndex) -> int | None:
    try:
        sides = [geom.offset_curve(offset) for offset in (SIDEWALK_GAP_OFFSET_M, -SIDEWALK_GAP_OFFSET_M)]
    except GEOMETRY_ERRORS:
        skip_geometry("sidewalk gaps: road offset")
        return None
    if any(side.is_empty for side in sides):
        return None
    return sum(
        _parallel_coverage(side.buffer(SIDEWALK_GAP_SEARCH_M), bearing, geom.length, footways)
        >= SIDEWALK_GAP_MIN_COVERAGE
        for side in sides
    )


def _load_foot_cycleways(cycleways_geojson_path: str | None) -> tuple[list, dict]:
    if not cycleways_geojson_path or not os.path.exists(cycleways_geojson_path):
        if cycleways_geojson_path:
            print(f"  Cycleways file not found, skipped: {cycleways_geojson_path}")
        return [], {"raw": 0, "kept": 0}
    print(f"  Reading raw cycleways from: {cycleways_geojson_path}")
    cycleways = read_lines(cycleways_geojson_path)
    kept = cycleways[(tag(cycleways, "highway") == "cycleway") & tag(cycleways, "foot").isin(FOOT_ALLOWED)]
    print(f"  Cycleways with foot access kept: {len(kept)} / {len(cycleways)}")
    return list(kept.geometry), {"raw": len(cycleways), "kept": len(kept)}


def _load_sidewalk_footways(footways_geojson_path: str) -> tuple[list, dict]:
    print(f"  Reading raw footways from: {footways_geojson_path}")
    footways = read_lines(footways_geojson_path)
    highway = tag(footways, "highway")
    footway = tag(footways, "footway")
    masks = {kind: (highway == "footway") & (footway == kind) for kind in _KEPT_FOOTWAYS}
    masks["pedestrian"] = highway == "pedestrian"
    geoms = list(footways.geometry[sum(masks.values()) > 0])
    counts = {kind: int(mask.sum()) for kind, mask in masks.items()}
    n_dropped = len(footways) - len(geoms)

    print(
        f"  Footways kept: {len(geoms)} "
        f"({' | '.join(f'{kind}: {count}' for kind, count in counts.items())}) "
        f"| dropped: {n_dropped} / {len(footways)}"
    )

    return geoms, {
        "raw": len(footways),
        "kept": len(geoms),
        **{f"kept_{kind}": count for kind, count in counts.items()},
        "dropped": n_dropped,
    }


def _load_roads(roads_geojson_path: str, boundary) -> tuple[gpd.GeoDataFrame, int]:
    print(f"  Reading raw roads from: {roads_geojson_path}")
    roads = read_lines(roads_geojson_path)
    roads = roads[roads["highway"].isin(_GAP_ROAD_TYPES)]
    n_outside = int((~touches_area(roads.geometry, boundary)).sum())
    roads = clip_lines(roads, boundary)
    return roads[roads.geometry.length >= _MIN_ROAD_LENGTH], n_outside


@dataclass
class _Tally:
    count: int = 0
    length_m: float = 0.0

    def add(self, length: float) -> None:
        self.count += 1
        self.length_m += length

    @property
    def km(self) -> float:
        return round(self.length_m / 1000, 2)


@dataclass
class _Coverage:
    analysed: int = 0
    skipped: int = 0
    both: _Tally = field(default_factory=_Tally)
    one: _Tally = field(default_factory=_Tally)
    none: _Tally = field(default_factory=_Tally)
    separate: _Tally = field(default_factory=_Tally)
    gap_rows: list[dict] = field(default_factory=list)
    separate_rows: list[dict] = field(default_factory=list)


def _analyse_roads(roads: gpd.GeoDataFrame, footways: SpatialIndex) -> _Coverage:
    out = _Coverage()
    sidewalk_tags = zip(*(tag(roads, column) for column in _SIDEWALK_TAGS))
    for geom, name, osm_id, sides in zip(roads.geometry, text(roads, "name"), osm_ids(roads), sidewalk_tags):
        if has_absent_side(*sides):
            out.skipped += 1
            continue
        bearing = _line_bearing(geom)
        if bearing is None:
            continue
        out.analysed += 1
        covered = _covered_sides(geom, bearing, footways)
        if covered is None:
            continue
        length = geom.length
        (out.none, out.one, out.both)[covered].add(length)
        if covered == 1:
            out.gap_rows.append({"geometry": geom, "name": name})
        elif covered == 2 and not any(sides):
            out.separate.add(length)
            out.separate_rows.append({"geometry": geom, "name": name, "osm_id": osm_id})
    return out


def detect_sidewalk_gaps(
    roads_geojson_path: str,
    footways_geojson_path: str,
    cycleways_geojson_path: str | None = None,
    boundary=None,
) -> dict:
    print("Detecting sidewalk gaps (footway on one side only)...")
    print(
        f"  Offset: {SIDEWALK_GAP_OFFSET_M}m | "
        f"Search radius: {SIDEWALK_GAP_SEARCH_M}m | "
        f"Max angle: {SIDEWALK_GAP_MAX_ANGLE}° | "
        f"Min coverage: {SIDEWALK_GAP_MIN_COVERAGE:.0%}"
    )

    with step("load + filter footways"):
        footway_geoms, footway_filter_stats = _load_sidewalk_footways(footways_geojson_path)
        cycleway_geoms, cycleway_filter_stats = _load_foot_cycleways(cycleways_geojson_path)
        footway_filter_stats["kept_cycleway_foot"] = cycleway_filter_stats["kept"]
        footways = SpatialIndex(footway_geoms + cycleway_geoms)
    print(f"  Footway segments indexed: {len(footways)} (incl. {len(cycleway_geoms)} cycleways with foot access)")

    with step("load + filter roads"):
        roads, n_outside = _load_roads(roads_geojson_path, boundary)
    print(f"  Road ways outside the analysis boundary: {n_outside}")
    print(f"  Road ways after filtering: {len(roads)}")

    with step("main road analysis loop"):
        found = _analyse_roads(roads, footways)

    with step("write sidewalk_gaps.geojson"):
        write_layer(found.gap_rows, {"geometry": None, "name": ""}, "sidewalk_gaps.geojson")

    with step(f"write {SEPARATE_CANDIDATES_FILE}"):
        write_layer(found.separate_rows, {"geometry": None, "name": "", "osm_id": 0}, SEPARATE_CANDIDATES_FILE)

    print(f"  Roads analysed: {found.analysed} | Skipped (sidewalk=no on a side): {found.skipped}")
    print(f"  Both sides: {found.both.count} | One side (gap): {found.one.count} | Neither side: {found.none.count}")
    print(f"  Sidewalk gaps exported: {len(found.gap_rows)}")
    print(f"  sidewalk:both=separate candidates (no tag, both sides covered): {found.separate.count}")

    return {
        "roads_outside_boundary": n_outside,
        "roads_analysed": found.analysed,
        "skipped_no_sidewalk": found.skipped,
        "both_sides": found.both.count,
        "one_side_gap": found.one.count,
        "neither_side": found.none.count,
        "gap_length_km": found.one.km,
        "both_length_km": found.both.km,
        "neither_length_km": found.none.km,
        "footway_segments_indexed": len(footways),
        "footway_filter": footway_filter_stats,
        "separate_candidates": found.separate.count,
        "separate_candidates_length_km": found.separate.km,
    }
