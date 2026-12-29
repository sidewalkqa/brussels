from __future__ import annotations

import json
import os
import re
from collections import defaultdict
from collections.abc import Iterator
from dataclasses import dataclass, field
from typing import NamedTuple

import geopandas as gpd
import numpy as np
import shapely
from pyproj import Transformer
from shapely import STRtree
from shapely.geometry import MultiLineString, shape

from config import (
    ISLAND_PLATFORM_TOLERANCE_M,
    ISLAND_UNJOINED_GAP_M,
    LEVEL_UNTAGGED_AS_GROUND,
)
from tag_values import safe_int

_MAX_WAY_IDS = 50
LEVEL_VALUES_SEPARATOR = "|"

_EMPTY_ROW = {
    "geometry": None,
    "island_id": 0,
    "type": "",
    "gap_m": -1.0,
    "length_m": 0.0,
    "n_segments": 0,
    "n_ways": 0,
    "highways": "",
    "way_ids": "",
    "level_values": "",
    "level_missing": "",
    "node_id": 0,
    "bbox_w": 0.0,
    "bbox_s": 0.0,
    "bbox_e": 0.0,
    "bbox_n": 0.0,
}


def _write_output(rows: list[dict], path: str) -> None:
    if rows:
        gdf = gpd.GeoDataFrame(rows, crs="EPSG:31370").to_crs("EPSG:4326")
        bounds = gdf.geometry.bounds
        gdf["bbox_w"] = bounds["minx"].round(6)
        gdf["bbox_s"] = bounds["miny"].round(6)
        gdf["bbox_e"] = bounds["maxx"].round(6)
        gdf["bbox_n"] = bounds["maxy"].round(6)
    else:
        gdf = gpd.GeoDataFrame([_EMPTY_ROW], crs="EPSG:4326")
    gdf.to_file(path, driver="GeoJSON")


def _load_platforms(path: str) -> list:
    if not os.path.exists(path):
        print(f"  {path} not found, platform exclusion disabled")
        return []
    with open(path, encoding="utf-8") as f:
        data = json.load(f)
    features = data.get("features", [])
    transformer = Transformer.from_crs("EPSG:4326", "EPSG:31370", always_xy=True)
    geoms = []
    for feat in features:
        geom_json = feat.get("geometry")
        if not geom_json:
            continue
        try:
            geom = shape(geom_json)
        except (ValueError, TypeError, AttributeError):
            continue
        if geom.is_empty:
            continue
        geoms.append(
            shapely.transform(
                geom,
                lambda xy: np.column_stack(transformer.transform(xy[:, 0], xy[:, 1])),
            )
        )
    return geoms


_LEVEL_UNKNOWN = "?"
_LEVEL_RANGE_RE = re.compile(r"^(-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)$")
_LEVEL_WILDCARD_HIGHWAYS = frozenset({"elevator"})
_LEVEL_CHECKED_HIGHWAYS = frozenset({"steps"})


def parse_level(raw: str) -> tuple[float, float] | None:
    if raw == _LEVEL_UNKNOWN:
        return None
    if raw == "":
        return (0.0, 0.0)
    values: list[float] = []
    for part in raw.replace(",", ".").split(";"):
        part = part.strip()
        if not part:
            continue
        try:
            values.append(float(part))
            continue
        except ValueError:
            pass
        m = _LEVEL_RANGE_RE.match(part)
        if not m:
            return None
        values.extend((float(m.group(1)), float(m.group(2))))
    if not values:
        return None
    return (min(values), max(values))


def levels_overlap(a: tuple[float, float], b: tuple[float, float]) -> bool:
    return a[0] <= b[1] + 1e-9 and b[0] <= a[1] + 1e-9


def _comparable_level(raw: str, untagged_as_ground: bool) -> tuple[float, float] | None:
    if raw == "" and not untagged_as_ground:
        return None
    return parse_level(raw)


def _contains(interval: tuple[float, float], value: float) -> bool:
    return interval[0] - 1e-9 <= value <= interval[1] + 1e-9


def _missing_level(
    end_neighbours: list[str],
    other_neighbours: list[str],
    steps_level: tuple[float, float],
) -> float | None:
    lo, hi = steps_level
    if hi - lo < 1e-9 or not other_neighbours:
        return None
    end_ivs = [iv for iv in (parse_level(r) for r in end_neighbours if r not in ("", _LEVEL_UNKNOWN)) if iv]
    touches_lo = any(_contains(iv, lo) for iv in end_ivs)
    touches_hi = any(_contains(iv, hi) for iv in end_ivs)
    if touches_lo == touches_hi:
        return None
    missing = lo if touches_hi else hi
    for raw in other_neighbours:
        if raw == _LEVEL_UNKNOWN:
            return None
        if raw == "":
            if abs(missing) < 1e-9:
                return None
            continue
        iv = parse_level(raw)
        if iv is None or _contains(iv, missing):
            return None
    return missing


def _groups_by_vertex(
    edge_groups: list[list[int]], edge_tuples: list[tuple[int, int]], edge_highways: list[str]
) -> dict[int, list[int]]:
    incident: dict[int, list[int]] = defaultdict(list)
    for group, eids in enumerate(edge_groups):
        eid = eids[0]
        if edge_highways[eid] in _LEVEL_WILDCARD_HIGHWAYS:
            continue
        for vertex in dict.fromkeys(edge_tuples[eid]):
            incident[vertex].append(group)
    return incident


def _level_findings(
    group: int,
    ends: tuple[int, int],
    incident: dict[int, list[int]],
    group_levels: list[str],
    skip_vertices: frozenset,
    untagged_as_ground: bool,
) -> Iterator[tuple[int, list[int], float | None]]:
    steps_level = _comparable_level(group_levels[group], False)
    if steps_level is None:
        return
    neighbours = {vertex: [g for g in incident[vertex] if g != group] for vertex in ends}
    for vertex in ends:
        if vertex in skip_vertices:
            continue
        for other in neighbours[vertex]:
            other_level = _comparable_level(group_levels[other], untagged_as_ground)
            if other_level is not None and not levels_overlap(steps_level, other_level):
                yield vertex, [group, other], None
    if not skip_vertices.isdisjoint(ends):
        return
    for end, other_end in (ends, ends[::-1]):
        missing = _missing_level(
            [group_levels[g] for g in neighbours[end]],
            [group_levels[g] for g in neighbours[other_end]],
            steps_level,
        )
        if missing is not None:
            yield other_end, [group, *neighbours[other_end]], missing


def find_level_discontinuities(
    edge_groups: list[list[int]],
    edge_tuples: list[tuple[int, int]],
    edge_highways: list[str],
    edge_levels: list[str],
    skip_vertices: frozenset = frozenset(),
    untagged_as_ground: bool = LEVEL_UNTAGGED_AS_GROUND,
) -> list[tuple[int, list[int], float | None]]:
    incident = _groups_by_vertex(edge_groups, edge_tuples, edge_highways)
    group_levels = [edge_levels[eids[0]] for eids in edge_groups]
    groups_at: dict[int, dict[int, None]] = defaultdict(dict)
    missing_at: dict[int, float] = {}
    for group, eids in enumerate(edge_groups):
        u, v = edge_tuples[eids[0]]
        if u == v or edge_highways[eids[0]] not in _LEVEL_CHECKED_HIGHWAYS:
            continue
        for vertex, groups, missing in _level_findings(
            group, (u, v), incident, group_levels, skip_vertices, untagged_as_ground
        ):
            groups_at[vertex].update(dict.fromkeys(groups))
            if missing is not None:
                missing_at[vertex] = missing
    return [(vertex, list(groups), missing_at.get(vertex)) for vertex, groups in sorted(groups_at.items())]


def _fmt_level(value: float) -> str:
    return str(int(value)) if float(value).is_integer() else str(value)


def main_component_mask(graph) -> tuple[np.ndarray, np.ndarray, int]:
    comps = graph.connected_components(mode="weak")
    membership = np.asarray(comps.membership, dtype=np.int64)
    sizes = np.asarray(comps.sizes(), dtype=np.int64)
    main = int(np.argmax(sizes)) if len(sizes) else 0
    return membership == main, membership, main


class _Edges(NamedTuple):
    tuples: list[tuple[int, int]]
    geoms: list
    lengths: list[float]
    highways: list[str]
    osm_ids: list[tuple[int, ...]]

    def geom(self, eid: int):
        geom = self.geoms[eid]
        return None if geom is None or geom.is_empty else geom

    def ways(self, eid: int) -> tuple[int, ...]:
        return self.osm_ids[eid] if eid < len(self.osm_ids) else ()


@dataclass
class _Segments:
    lines: list = field(default_factory=list)
    length_m: float = 0.0
    highways: set[str] = field(default_factory=set)
    ways: dict[int, None] = field(default_factory=dict)

    def add(self, eid: int, edges: _Edges) -> None:
        geom = edges.geom(eid)
        if geom is not None:
            self.lines.append(geom)
        self.length_m += float(edges.lengths[eid])
        self.highways.add(edges.highways[eid])
        self.ways.update(dict.fromkeys(edges.ways(eid)))

    def row(self, island_id: int, kind: str, gap_m: float) -> dict:
        return {
            "geometry": MultiLineString(self.lines),
            "island_id": island_id,
            "type": kind,
            "gap_m": gap_m,
            "length_m": round(self.length_m, 1),
            "n_segments": len(self.lines),
            "n_ways": len(self.ways),
            "highways": ", ".join(sorted(self.highways)),
            "way_ids": ",".join(str(way) for way in list(self.ways)[:_MAX_WAY_IDS]),
        }


@dataclass
class _Totals:
    count: int = 0
    length_m: float = 0.0

    def add(self, segments: _Segments) -> None:
        self.count += 1
        self.length_m += segments.length_m

    @property
    def length_km(self) -> float:
        return round(self.length_m / 1000, 2)


@dataclass
class _Islands:
    rows: list[dict] = field(default_factory=list)
    kept: _Totals = field(default_factory=_Totals)
    unjoined: _Totals = field(default_factory=_Totals)
    platform_linked: _Totals = field(default_factory=_Totals)
    outside: _Totals = field(default_factory=_Totals)


def _split_components(
    edge_groups: list[list[int]], edges: _Edges, membership: np.ndarray, main: int
) -> tuple[list, list[_Segments]]:
    main_geoms: list = []
    components: dict[int, _Segments] = defaultdict(_Segments)
    for eids in edge_groups:
        eid = eids[0]
        component = int(membership[edges.tuples[eid][0]])
        if component != main:
            components[component].add(eid, edges)
        elif (geom := edges.geom(eid)) is not None:
            main_geoms.append(geom)
    drawn = [segments for segments in components.values() if segments.lines]
    return main_geoms, sorted(drawn, key=lambda segments: -segments.length_m)


def _gap_to(tree: STRtree | None, geom) -> float:
    if tree is None:
        return -1.0
    _, distances = tree.query_nearest(geom, return_distance=True)
    return round(float(distances[0]), 1) if len(distances) else -1.0


def _touches_platform(platforms: STRtree | None, geom) -> bool:
    if platforms is None:
        return False
    return len(platforms.query(geom, predicate="dwithin", distance=ISLAND_PLATFORM_TOLERANCE_M)) > 0


def _find_islands(components: list[_Segments], main_geoms: list, platforms: list, boundary) -> _Islands:
    main_tree = STRtree(main_geoms) if main_geoms else None
    platform_tree = STRtree(platforms) if platforms else None
    islands = _Islands()
    for segments in components:
        geom = MultiLineString(segments.lines)
        if boundary is not None and not shapely.covers(boundary, geom):
            islands.outside.add(segments)
            continue
        if _touches_platform(platform_tree, geom):
            islands.platform_linked.add(segments)
            continue
        islands.kept.add(segments)
        gap_m = _gap_to(main_tree, geom)
        is_unjoined = 0.0 <= gap_m <= ISLAND_UNJOINED_GAP_M
        if is_unjoined:
            islands.unjoined.add(segments)
        islands.rows.append(segments.row(islands.kept.count, "unjoined" if is_unjoined else "isolated", gap_m))
    return islands


def _node_id(node_list: list | None, vertex: int) -> int:
    if node_list is None or vertex >= len(node_list):
        return 0
    return safe_int(node_list[vertex])


def _level_rows(
    discontinuities: list[tuple[int, list[int], float | None]],
    edge_groups: list[list[int]],
    edges: _Edges,
    edge_levels: list[str],
    node_list: list | None,
    first_id: int,
) -> tuple[list[dict], _Totals]:
    rows: list[dict] = []
    totals = _Totals()
    for vertex, groups, missing in discontinuities:
        eids = [edge_groups[group][0] for group in groups]
        segments = _Segments()
        for eid in eids:
            segments.add(eid, edges)
        if not segments.lines:
            continue
        totals.add(segments)
        values = list(dict.fromkeys(edge_levels[eid] or "" for eid in eids))
        rows.append(
            {
                **segments.row(first_id + len(rows), "level", -1.0),
                "level_values": LEVEL_VALUES_SEPARATOR.join(values[:1] if missing is not None else values),
                "level_missing": _fmt_level(missing) if missing is not None else "",
                "node_id": _node_id(node_list, vertex),
            }
        )
    return rows, totals


def _print_summary(stats: dict, islands: _Islands, n_vertices: int, n_platforms: int, n_elevators: int) -> None:
    print(
        f"  Vertices: {n_vertices} | main network: {stats['main_component_vertices']} "
        f"({stats['main_component_share_pct']:.1f} % of vertices with edges) | "
        f"isolated vertices (no edge): {stats['isolated_vertices']}"
    )
    print(
        f"  Linked to a public_transport=platform (not flagged): "
        f"{stats['platform_linked_components']} ({islands.platform_linked.length_m / 1000:.1f} km), "
        f"platforms loaded: {n_platforms}"
    )
    print(f"  Islands not entirely inside the analysis boundary (not flagged): {stats['islands_outside_boundary']}")
    print(
        f"  Islands: {stats['islands']} ({islands.kept.length_m / 1000:.1f} km) | "
        f"unjoined (gap ≤ {ISLAND_UNJOINED_GAP_M} m): {stats['islands_unjoined']} | "
        f"isolated: {stats['islands_isolated']}"
    )
    print(
        f"  Level discontinuities (steps level=* incompatible with a connected way, "
        f"untagged as ground: {LEVEL_UNTAGGED_AS_GROUND}): "
        f"{stats['level_discontinuities']} | elevator nodes skipped: {n_elevators}"
    )


def detect_graph_islands(
    graph,
    edge_groups: list[list[int]],
    edge_tuples: list[tuple[int, int]],
    edge_geoms: list,
    edge_lengths: list[float],
    edge_highways: list[str],
    edge_osm_ids: list[tuple[int, ...]],
    output_path: str = "graph_islands.geojson",
    platforms_path: str = "platforms_raw.geojson",
    edge_levels: list[str] | None = None,
    elevator_vertices: frozenset = frozenset(),
    node_list: list | None = None,
    boundary=None,
) -> tuple[np.ndarray, dict]:
    print("Detecting graph islands (components disconnected from the main network)...")
    edges = _Edges(edge_tuples, edge_geoms, edge_lengths, edge_highways, edge_osm_ids)

    main_mask, membership, main = main_component_mask(graph)
    n_vertices = len(membership)
    n_main_vertices = int(main_mask.sum())
    n_connected_vertices = len({vertex for ends in edge_tuples for vertex in ends})
    main_share_pct = round(n_main_vertices / n_connected_vertices * 100, 2) if n_connected_vertices else 0

    main_geoms, components = _split_components(edge_groups, edges, membership, main)
    platforms = _load_platforms(platforms_path)
    islands = _find_islands(components, main_geoms, platforms, boundary)

    discontinuities = (
        find_level_discontinuities(edge_groups, edge_tuples, edge_highways, edge_levels, elevator_vertices)
        if edge_levels
        else []
    )
    level_rows, levels = _level_rows(
        discontinuities, edge_groups, edges, edge_levels or [], node_list, islands.kept.count + 1
    )

    _write_output(islands.rows + level_rows, output_path)

    stats = {
        "main_component_vertices": n_main_vertices,
        "main_component_share_pct": main_share_pct,
        "isolated_vertices": n_vertices - n_connected_vertices,
        "islands_outside_boundary": islands.outside.count,
        "islands": islands.kept.count,
        "islands_unjoined": islands.unjoined.count,
        "islands_isolated": islands.kept.count - islands.unjoined.count,
        "islands_length_km": islands.kept.length_km,
        "islands_unjoined_length_km": islands.unjoined.length_km,
        "unjoined_gap_m": ISLAND_UNJOINED_GAP_M,
        "platform_linked_components": islands.platform_linked.count,
        "platform_linked_length_km": islands.platform_linked.length_km,
        "platform_tolerance_m": ISLAND_PLATFORM_TOLERANCE_M,
        "level_discontinuities": levels.count,
        "level_discontinuities_length_km": levels.length_km,
    }
    _print_summary(stats, islands, n_vertices, len(platforms), len(elevator_vertices))
    return main_mask, stats
