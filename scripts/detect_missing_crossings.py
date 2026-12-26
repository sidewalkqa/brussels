from __future__ import annotations

import json
import math
from collections import Counter
from typing import NamedTuple

import geopandas as gpd
from shapely.geometry import Point, shape
from shapely.strtree import STRtree

from analysis_boundary import inside
from config import (
    CROSSING_NODE_CONNECTED_M,
    CROSSING_NODE_ROAD_SEARCH_M,
    CROSSING_SIDEWALK_MAX_ANGLE,
    CROSSING_SIDEWALK_OFFSET_M,
    CROSSING_SIDEWALK_SEARCH_M,
    CROSSING_WAY_SEARCH_RADIUS_M,
    CROSSING_WRONG_TAG_SNAP_M,
)
from geo_io import (
    GEOMETRY_ERRORS,
    LAMBERT,
    WGS84,
    SpatialIndex,
    crossing_roads,
    of_type,
    osm_ids,
    read_lines,
    skip_geometry,
    tag,
    text,
    write_layer,
)
from tag_values import clean_tag
from timing import step

_WRONG_FOOTWAY_VALUES = frozenset({"sidewalk"})
_MIN_CLIP_LEN = 3.0
_MIN_EXCLUDED_LEN = 3.0
_OUTPUT_PATH = "missing_crossings.geojson"

_STAT_KEYS = (
    "crossings_outside_boundary",
    "crossing_nodes_found",
    "no_eligible_road",
    "on_excluded_way",
    "crossing_connected",
    "crossing_continuous",
    "crossing_fully_mapped",
    "connected_pedestrian_only",
    "sidewalk_missing_or_skewed",
    "missing_crossing_way",
    "missing_crossing_tag",
    "wrong_crossing_tag",
    "missing_crossings_detected",
)

_FLAG_TYPES = {
    "missing_crossing_way": "missing_way",
    "missing_crossing_tag": "missing_tag",
    "wrong_crossing_tag": "wrong_tag",
}

_EMPTY_ROW = {
    "geometry": None,
    "name": "",
    "type": "",
    "left": False,
    "right": False,
    "osm_id": 0,
    "nearest_tag_m": -1.0,
    "detect_radius": int(CROSSING_WAY_SEARCH_RADIUS_M),
    "way_osm_id": 0,
    "footway_value": "",
}


class _CrossingNode(NamedTuple):
    point: Point
    continuous: bool
    osm_id: int


class _Network(NamedTuple):
    roads: SpatialIndex
    road_names: list[str]
    excluded: SpatialIndex
    crossings: SpatialIndex
    footways: SpatialIndex
    pedestrian: SpatialIndex
    sidewalks: SpatialIndex
    wrong_tag: SpatialIndex
    wrong_tag_ids: list[int]
    wrong_tag_values: list[str]


class _Outcome(NamedTuple):
    stat: str
    connected: bool = False
    row: dict | None = None


def _road_geometry_at(road_geom, node_pt, step: float = 3.0) -> tuple[tuple[float, float], float] | None:
    d = road_geom.project(node_pt)
    p1 = road_geom.interpolate(max(0.0, d - step))
    p2 = road_geom.interpolate(min(road_geom.length, d + step))
    dx, dy = p2.x - p1.x, p2.y - p1.y
    norm = math.hypot(dx, dy)
    if norm < 0.01:
        return None
    perp = (-dy / norm, dx / norm)
    bearing = math.degrees(math.atan2(dy, dx)) % 180
    return perp, bearing


def _sidewalk_zones(node_pt: Point, perp: tuple[float, float]) -> tuple:
    px, py = perp
    left = Point(node_pt.x + px * CROSSING_SIDEWALK_OFFSET_M, node_pt.y + py * CROSSING_SIDEWALK_OFFSET_M)
    right = Point(node_pt.x - px * CROSSING_SIDEWALK_OFFSET_M, node_pt.y - py * CROSSING_SIDEWALK_OFFSET_M)
    return left.buffer(CROSSING_SIDEWALK_SEARCH_M), right.buffer(CROSSING_SIDEWALK_SEARCH_M)


def _iter_linestrings(geom):
    gt = geom.geom_type
    if gt == "LineString":
        yield geom
    elif gt in ("MultiLineString", "GeometryCollection"):
        for sub in geom.geoms:
            yield from _iter_linestrings(sub)


def _piece_bearing(piece) -> float | None:
    coords = list(piece.coords)
    if len(coords) < 2:
        return None
    dx = coords[-1][0] - coords[0][0]
    dy = coords[-1][1] - coords[0][1]
    norm = math.hypot(dx, dy)
    if norm < 0.01:
        return None
    return math.degrees(math.atan2(dy, dx)) % 180


def _angle_diff(a: float, b: float) -> float:
    d = abs(a - b)
    return 180 - d if d > 90 else d


def _has_parallel_sidewalk(zone, road_bearing: float, tree: STRtree, geoms: list) -> bool:
    for i in tree.query(zone):
        fw = geoms[i]
        if not fw.intersects(zone):
            continue
        try:
            clipped = fw.intersection(zone)
        except GEOMETRY_ERRORS:
            skip_geometry("missing crossings: sidewalk clipped to the zone")
            continue
        if clipped.is_empty:
            continue
        for piece in _iter_linestrings(clipped):
            if piece.length < _MIN_CLIP_LEN:
                continue
            bearing = _piece_bearing(piece)
            if bearing is None:
                continue
            if _angle_diff(road_bearing, bearing) <= CROSSING_SIDEWALK_MAX_ANGLE:
                return True
    return False


def _load_crossing_nodes(highways_path: str) -> gpd.GeoDataFrame:
    with open(highways_path, encoding="utf-8") as fh:
        raw = json.load(fh)
    features = raw.get("features", [])
    if isinstance(features, dict):
        features = features.get("features", [])
    rows = []
    for feat in features:
        if not isinstance(feat, dict):
            continue
        geom = feat.get("geometry") or {}
        props = feat.get("properties") or {}
        if geom.get("type") != "Point":
            continue
        if clean_tag(props.get("highway")) != "crossing":
            continue
        try:
            osm_id = int(props.get("@id") or 0)
        except (TypeError, ValueError):
            osm_id = 0
        try:
            rows.append(
                {
                    "geometry": shape(geom),
                    "continuous": clean_tag(props.get("crossing:continuous")) == "yes",
                    "osm_id": osm_id,
                }
            )
        except GEOMETRY_ERRORS:
            skip_geometry("missing crossings: crossing node")
            continue
    if not rows:
        return gpd.GeoDataFrame(geometry=[], crs=WGS84).to_crs(LAMBERT)
    return gpd.GeoDataFrame(rows, crs=WGS84).to_crs(LAMBERT)


def _load_excluded_roads(paths_and_types: list[tuple[str, str]]) -> SpatialIndex:
    geoms: list = []
    for path, highway in paths_and_types:
        try:
            gdf = gpd.read_file(path)
        except Exception as e:
            print(f"  {path} not available: {e}")
            continue
        gdf = of_type(gdf, "LineString").to_crs(LAMBERT)
        if "highway" not in gdf.columns:
            continue
        gdf = gdf[tag(gdf, "highway") == highway]
        gdf = gdf[gdf.geometry.length >= _MIN_EXCLUDED_LEN]
        geoms.extend(gdf.geometry)
        print(f"    {highway}: {len(gdf)}")
    return SpatialIndex(geoms)


def _load_network(footways_path: str, roads_path: str, excluded_paths: list[tuple[str, str]]) -> _Network:
    with step("read footways"):
        footways = read_lines(footways_path, ("highway", "footway"))

    with step("index footways"):
        highway = tag(footways, "highway")
        footway = tag(footways, "footway")
        is_footway = highway == "footway"
        crossings = SpatialIndex(footways[is_footway & (footway == "crossing")].geometry)
        all_footways = SpatialIndex(footways[is_footway].geometry)
        pedestrian = SpatialIndex(footways[highway == "pedestrian"].geometry)
        sidewalks = SpatialIndex(footways[is_footway & (footway == "sidewalk")].geometry)
        surface = tag(footways, "location") != "underground"
        wrong = footways[is_footway & footway.isin(_WRONG_FOOTWAY_VALUES) & surface]
        wrong_tag = SpatialIndex(wrong.geometry)
    print(f"  footway=crossing ways: {len(crossings)}")
    print(f"  highway=footway ways: {len(all_footways)} | highway=pedestrian ways: {len(pedestrian)}")
    print(f"  footway=sidewalk ways: {len(sidewalks)}")
    print(f"  wrong-tag candidate ways: {len(wrong_tag)}")

    with step("load eligible roads"):
        roads_gdf, road_geoms, _ = crossing_roads(roads_path)
    print(f"  Eligible road segments: {len(roads_gdf)}")

    with step("load excluded ways (service / cycleway / track)"):
        excluded = _load_excluded_roads(excluded_paths)
    print(f"  Excluded way segments total: {len(excluded)}")

    return _Network(
        roads=SpatialIndex(road_geoms),
        road_names=list(text(roads_gdf, "name")),
        excluded=excluded,
        crossings=crossings,
        footways=all_footways,
        pedestrian=pedestrian,
        sidewalks=sidewalks,
        wrong_tag=wrong_tag,
        wrong_tag_ids=list(osm_ids(wrong)),
        wrong_tag_values=list(tag(wrong, "footway")),
    )


def _sidewalks_beside(
    point: Point, road_at: tuple[tuple[float, float], float] | None, sidewalks: SpatialIndex
) -> tuple[bool, bool]:
    if road_at is None or sidewalks.tree is None:
        return False, False
    perp, bearing = road_at
    left, right = _sidewalk_zones(point, perp)
    return (
        _has_parallel_sidewalk(left, bearing, sidewalks.tree, sidewalks.geoms),
        _has_parallel_sidewalk(right, bearing, sidewalks.tree, sidewalks.geoms),
    )


def _flag(
    stat: str,
    node: _CrossingNode,
    road: int,
    sides: tuple[bool, bool],
    net: _Network,
    connected: bool,
    way_osm_id: int = 0,
    footway_value: str = "",
) -> _Outcome:
    nearest_tag_m = -1.0
    if net.crossings.tree is not None:
        nearest = net.crossings.tree.nearest(node.point)
        nearest_tag_m = round(float(net.crossings.distance(nearest, node.point)), 1)
    row = {
        "geometry": node.point,
        "name": net.road_names[road],
        "type": _FLAG_TYPES[stat],
        "left": sides[0],
        "right": sides[1],
        "osm_id": node.osm_id,
        "nearest_tag_m": nearest_tag_m,
        "detect_radius": int(CROSSING_WAY_SEARCH_RADIUS_M),
        "way_osm_id": way_osm_id,
        "footway_value": footway_value,
    }
    return _Outcome(stat, connected, row)


def _on_excluded_way(point: Point, road_distance: float, excluded: SpatialIndex) -> bool:
    return any(
        excluded.distance(i, point) <= road_distance for i in excluded.around(point, CROSSING_NODE_ROAD_SEARCH_M)
    )


def _wrong_tag_way(node: _CrossingNode, road_distance: float, wrong_tag: SpatialIndex) -> int | None:
    if node.continuous or road_distance > CROSSING_WRONG_TAG_SNAP_M:
        return None
    return wrong_tag.closest(wrong_tag.within(node.point, CROSSING_WRONG_TAG_SNAP_M), node.point)


def _analyse_unmapped(node: _CrossingNode, road: int, net: _Network) -> _Outcome:
    zone = node.point.buffer(CROSSING_NODE_CONNECTED_M)
    on_footway = net.footways.touches(zone)
    if not on_footway and net.pedestrian.touches(zone):
        return _Outcome("connected_pedestrian_only", connected=True)
    if on_footway and node.continuous:
        return _Outcome("crossing_continuous", connected=True)

    road_at = _road_geometry_at(net.roads.geoms[road], node.point)
    if road_at is None:
        return _Outcome("no_eligible_road")
    sides = _sidewalks_beside(node.point, road_at, net.sidewalks)
    if not all(sides):
        return _Outcome("sidewalk_missing_or_skewed", connected=on_footway)
    stat = "missing_crossing_tag" if on_footway else "missing_crossing_way"
    return _flag(stat, node, road, sides, net, connected=on_footway)


def _analyse_node(node: _CrossingNode, net: _Network) -> _Outcome:
    road = net.roads.closest(net.roads.around(node.point, CROSSING_NODE_ROAD_SEARCH_M), node.point)
    if road is None:
        return _Outcome("no_eligible_road")
    road_distance = net.roads.distance(road, node.point)
    if _on_excluded_way(node.point, road_distance, net.excluded):
        return _Outcome("on_excluded_way")

    wrong = _wrong_tag_way(node, road_distance, net.wrong_tag)
    if wrong is not None:
        sides = _sidewalks_beside(node.point, _road_geometry_at(net.roads.geoms[road], node.point), net.sidewalks)
        return _flag(
            "wrong_crossing_tag",
            node,
            road,
            sides,
            net,
            connected=True,
            way_osm_id=net.wrong_tag_ids[wrong],
            footway_value=net.wrong_tag_values[wrong],
        )
    if net.crossings.touches(node.point.buffer(CROSSING_WAY_SEARCH_RADIUS_M)):
        return _Outcome("crossing_fully_mapped", connected=True)
    return _analyse_unmapped(node, road, net)


def _finish(rows: list[dict], counts: Counter) -> dict:
    with step(f"write {_OUTPUT_PATH}"):
        write_layer(rows, _EMPTY_ROW, _OUTPUT_PATH)
    return {key: counts[key] for key in _STAT_KEYS}


def _print_summary(counts: Counter) -> None:
    print(f"  Nodes analysed:                          {counts['crossing_nodes_found']}")
    print(f"  Skipped, no eligible road:              {counts['no_eligible_road']}")
    print(f"  Skipped, on service / cycleway / track: {counts['on_excluded_way']}")
    print(f"  Connected to a footway or pedestrian way: {counts['crossing_connected']}")
    print(f"  Skipped, crossing:continuous=yes:       {counts['crossing_continuous']}")
    print(f"  Skipped, crossing fully mapped (t1):    {counts['crossing_fully_mapped']}")
    print(f"  Skipped, connected only to pedestrian:  {counts['connected_pedestrian_only']}")
    print(f"  Skipped, no parallel sidewalk (both):   {counts['sidewalk_missing_or_skewed']}")
    print(f"  Missing crossing WAY detected:           {counts['missing_crossing_way']}")
    print(f"  Missing footway=crossing TAG detected:   {counts['missing_crossing_tag']}")
    print(f"  Wrong footway=* TAG on crossing way:     {counts['wrong_crossing_tag']}")


def detect_missing_crossings(
    highways_geojson_path: str = "highways.geojson",
    footways_geojson_path: str = "sidewalk_footways_raw.geojson",
    roads_geojson_path: str = "sidewalk_roads_raw.geojson",
    service_roads_geojson_path: str = "service_roads_raw.geojson",
    cycleways_geojson_path: str = "cycleways_raw.geojson",
    tracks_geojson_path: str = "tracks_raw.geojson",
    boundary=None,
) -> dict:
    print("Detecting missing crossing ways / tags...")
    print(
        f"  Tier-1 (footway=crossing): {CROSSING_WAY_SEARCH_RADIUS_M} m | "
        f"Tier-2 (any footway / shared node): {CROSSING_NODE_CONNECTED_M} m | "
        f"Sidewalk offset {CROSSING_SIDEWALK_OFFSET_M} m "
        f"+ radius {CROSSING_SIDEWALK_SEARCH_M} m "
        f"+ max angle {CROSSING_SIDEWALK_MAX_ANGLE}°"
    )

    with step("load crossing nodes"):
        nodes = _load_crossing_nodes(highways_geojson_path)
        in_area = inside(nodes.geometry, boundary)
        nodes = nodes[in_area]
    counts = Counter(crossings_outside_boundary=int((~in_area).sum()), crossing_nodes_found=len(nodes))
    print(f"  highway=crossing nodes outside the analysis boundary: {counts['crossings_outside_boundary']}")
    print(f"  highway=crossing nodes: {len(nodes)}")
    if nodes.empty:
        print("  No crossing nodes, skipping.")
        return _finish([], counts)

    net = _load_network(
        footways_geojson_path,
        roads_geojson_path,
        [
            (service_roads_geojson_path, "service"),
            (cycleways_geojson_path, "cycleway"),
            (tracks_geojson_path, "track"),
        ],
    )
    if net.sidewalks.tree is None:
        print("  No footway=sidewalk ways, skipping.")
        return _finish([], counts)

    rows: list[dict] = []
    with step("crossing node analysis loop"):
        for node in map(_CrossingNode, nodes.geometry, nodes["continuous"], nodes["osm_id"]):
            outcome = _analyse_node(node, net)
            counts[outcome.stat] += 1
            counts["crossing_connected"] += outcome.connected
            if outcome.row is not None:
                rows.append(outcome.row)
    counts["missing_crossings_detected"] = len(rows)

    _print_summary(counts)
    return _finish(rows, counts)
