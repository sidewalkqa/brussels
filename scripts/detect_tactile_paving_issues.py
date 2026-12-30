from __future__ import annotations

import os
from collections import Counter
from typing import NamedTuple

import geopandas as gpd
from shapely.geometry import Point
from shapely.strtree import STRtree

from analysis_boundary import inside
from config import TACTILE_PAVING_KERB_MATCH_M, TACTILE_PAVING_WAY_MATCH_M
from crossing_extremities import Extremities, ExtremityResolver, load_crossing_ways, other_way_vertices
from geo_io import LAMBERT, SpatialIndex, indexed, of_type, osm_ids, tag, write_layer
from timing import step

_IN_SCOPE_VALUES = frozenset({"yes", "no", "incorrect"})
_ISSUES_PATH = "tactile_paving_issues.geojson"
_KERB_ISSUES_PATH = "kerb_issues.geojson"

_STAT_KEYS = (
    "crossings_outside_boundary",
    "crossings_in_scope",
    "no_crossing_way_found",
    "ambiguous_way_match",
    "degenerate_way",
    "half_mapped_sides",
    "half_mapped_incorrect_skipped",
    "contiguous_pair_merged",
    "contiguous_pair_tp_conflict",
    "coherent",
    "kerb_missing",
    "kerb_untagged",
    "kerb_missing_points",
    "kerb_untagged_points",
    "value_mismatch",
    "incorrect_not_mixed",
    "flagged",
    "kerb_check_crossings",
    "kerb_check_resolved",
    "kerb_check_skipped",
    "kerb_missing_crossings",
)

_UNRESOLVED_STATS = {
    "no_way": "no_crossing_way_found",
    "ambiguous": "ambiguous_way_match",
    "degenerate": "degenerate_way",
}

_EMPTY_ISSUE = {
    "geometry": None,
    "osm_id": 0,
    "way_osm_id": 0,
    "partner_way_osm_id": 0,
    "crossing_tp": "",
    "sides_checked": 0,
    "kerb1_tp": "",
    "kerb1_osm_id": 0,
    "kerb2_tp": "",
    "kerb2_osm_id": 0,
    "reason": "",
}

_EMPTY_KERB_ISSUE = {
    "geometry": None,
    "type": "",
    "crossing_osm_id": 0,
    "way_osm_id": 0,
    "partner_way_osm_id": 0,
    "kerb_osm_id": 0,
}


class _Crossing(NamedTuple):
    point: Point
    value: str
    osm_id: int
    status: str
    extremities: Extremities | None


class _Side(NamedTuple):
    point: Point
    value: str | None
    kerb_id: int


def _crossing_nodes_from(gdf: gpd.GeoDataFrame, values: frozenset | None = None) -> gpd.GeoDataFrame:
    gdf = of_type(gdf, "Point")
    gdf["tactile_paving"] = tag(gdf, "tactile_paving")
    gdf["osm_id"] = osm_ids(gdf)
    mask = tag(gdf, "highway") == "crossing"
    if values is not None:
        mask &= gdf["tactile_paving"].isin(values)
    return gdf[mask].to_crs(LAMBERT).reset_index(drop=True)


def _load_kerb_nodes(kerbs_path: str) -> tuple[gpd.GeoDataFrame, list, STRtree | None]:
    if not os.path.exists(kerbs_path):
        print(f"  File not found, skipped: {kerbs_path}")
        gdf = gpd.GeoDataFrame({"tactile_paving": [], "osm_id": []}, geometry=[], crs=LAMBERT)
        return gdf, [], None
    gdf = of_type(gpd.read_file(kerbs_path), "Point")
    is_barrier = tag(gdf, "barrier") == "kerb"
    is_kerb_no = (tag(gdf, "kerb") == "no") & (tag(gdf, "highway") != "crossing")
    gdf["tactile_paving"] = tag(gdf, "tactile_paving")
    gdf["osm_id"] = osm_ids(gdf)
    gdf = gdf[is_barrier | is_kerb_no].to_crs(LAMBERT).reset_index(drop=True)
    geoms, tree = indexed(gdf.geometry)
    return gdf, geoms, tree


class _Kerbs:
    def __init__(self, path: str):
        gdf, geoms, _ = _load_kerb_nodes(path)
        self.index = SpatialIndex(geoms)
        self.values = list(gdf["tactile_paving"])
        self.ids = [int(osm_id) for osm_id in gdf["osm_id"]]

    def side(self, point: Point) -> _Side:
        kerb = self.index.closest(self.index.around(point, TACTILE_PAVING_KERB_MATCH_M), point)
        if kerb is None:
            return _Side(point, None, 0)
        return _Side(point, self.values[kerb], self.ids[kerb])


def _classify(crossing_tp: str, tp1: str | None, tp2: str | None) -> str | None:

    if tp1 is None or tp2 is None:
        return "kerb_missing"
    if tp1 == "" or tp2 == "":
        return "kerb_untagged"
    if crossing_tp in ("yes", "no"):
        if tp1 != crossing_tp or tp2 != crossing_tp:
            return "value_mismatch"
        return None

    if {tp1, tp2} != {"yes", "no"}:
        return "incorrect_not_mixed"
    return None


def _classify_single(crossing_tp: str, tp: str | None) -> str | None:

    assert crossing_tp in ("yes", "no"), "incorrect_not_mixed can't be evaluated from a single side"
    if tp is None:
        return "kerb_missing"
    if tp == "":
        return "kerb_untagged"
    if tp != crossing_tp:
        return "value_mismatch"
    return None


def _kerb_issue(kind: str, crossing: _Crossing, ext: Extremities, side: _Side) -> dict:
    return {
        "geometry": side.point,
        "type": kind,
        "crossing_osm_id": crossing.osm_id,
        "way_osm_id": ext.own_wid,
        "partner_way_osm_id": ext.partner_wid,
        "kerb_osm_id": side.kerb_id,
    }


def _issue(reason: str, crossing: _Crossing, ext: Extremities, sides: list[_Side]) -> dict:
    first = sides[0]
    second = sides[1] if len(sides) > 1 else _Side(first.point, None, 0)
    return {
        "geometry": crossing.point,
        "osm_id": crossing.osm_id,
        "way_osm_id": ext.own_wid,
        "partner_way_osm_id": ext.partner_wid,
        "crossing_tp": crossing.value,
        "sides_checked": len(sides),
        "kerb1_tp": first.value or "",
        "kerb1_osm_id": first.kerb_id,
        "kerb2_tp": second.value or "",
        "kerb2_osm_id": second.kerb_id,
        "reason": reason,
    }


def _place(point: Point) -> tuple[float, float]:
    return round(point.x, 1), round(point.y, 1)


def _missing_kerbs(crossings: list[_Crossing], kerbs: _Kerbs, counts: Counter) -> list[dict]:
    rows: list[dict] = []
    seen: set = set()
    counts["kerb_check_crossings"] = len(crossings)
    for crossing in crossings:
        ext = crossing.extremities
        if ext is None:
            counts["kerb_check_skipped"] += 1
            continue
        counts["kerb_check_resolved"] += 1
        missing = [side for side in map(kerbs.side, ext.ends) if side.value is None]
        counts["kerb_missing_crossings"] += bool(missing)
        ways = frozenset(way_id for way_id in (ext.own_wid, ext.partner_wid) if way_id)
        for side in missing:
            key = (ways, _place(side.point))
            if key not in seen:
                seen.add(key)
                rows.append(_kerb_issue("kerb_missing", crossing, ext, side))
    counts["kerb_missing_points"] = len(rows)
    return rows


class _CoherenceCheck:
    def __init__(self, resolver: ExtremityResolver, kerbs: _Kerbs, counts: Counter):
        self.resolver = resolver
        self.kerbs = kerbs
        self.counts = counts
        self.issues: list[dict] = []
        self.untagged_kerbs: list[dict] = []
        self._shared_places: set = set()

    def _already_reported(self, point: Point, ext: Extremities) -> bool:
        if not ext.partner_wid:
            return False
        key = (frozenset((ext.own_wid, ext.partner_wid)), _place(point))
        if key in self._shared_places:
            return True
        self._shared_places.add(key)
        return False

    def _skipped(self, crossing: _Crossing, ext: Extremities) -> str | None:
        if len(ext.ends) == 1 and crossing.value == "incorrect":
            return "half_mapped_incorrect_skipped"
        if ext.partner is not None and self.resolver.crossing_values_on(ext.partner) - {crossing.value}:
            return "contiguous_pair_tp_conflict"
        return None

    def _report(self, reason: str, crossing: _Crossing, ext: Extremities, sides: list[_Side]) -> None:
        if reason == "kerb_missing":
            return
        if reason != "kerb_untagged":
            self.issues.append(_issue(reason, crossing, ext, sides))
            return
        for side in sides:
            if side.value == "" and not self._already_reported(side.point, ext):
                self.untagged_kerbs.append(_kerb_issue("kerb_untagged", crossing, ext, side))

    def check(self, crossing: _Crossing) -> None:
        ext = crossing.extremities
        if ext is None:
            self.counts[_UNRESOLVED_STATS[crossing.status]] += 1
            return
        skipped = self._skipped(crossing, ext)
        if skipped is not None:
            self.counts[skipped] += 1
            return

        half_mapped = len(ext.ends) == 1
        self.counts["contiguous_pair_merged"] += ext.partner is not None
        self.counts["half_mapped_sides"] += half_mapped
        sides = [self.kerbs.side(end) for end in ext.ends]
        values = [side.value for side in sides]
        reason = _classify_single(crossing.value, *values) if half_mapped else _classify(crossing.value, *values)
        self.counts[reason or "coherent"] += 1
        if reason is not None:
            self._report(reason, crossing, ext, sides)


def _finish(issues: list[dict], kerb_issues: list[dict], counts: Counter) -> dict:
    with step(f"write {_ISSUES_PATH}"):
        write_layer(issues, _EMPTY_ISSUE, _ISSUES_PATH)
    with step(f"write {_KERB_ISSUES_PATH}"):
        write_layer(kerb_issues, _EMPTY_KERB_ISSUE, _KERB_ISSUES_PATH)
    return {key: counts[key] for key in _STAT_KEYS}


def _print_summary(counts: Counter) -> None:
    print(
        f"  Kerb presence, crossings checked (all):    {counts['kerb_check_resolved']}"
        f" / {counts['kerb_check_crossings']}"
        f" ({counts['kerb_check_skipped']} without usable footway=crossing way)"
    )
    print(f"  Kerb presence, crossings with a gap:       {counts['kerb_missing_crossings']}")
    print(f"  Crossings in scope (yes/no/incorrect):     {counts['crossings_in_scope']}")
    print(f"  Skipped, no footway=crossing way found:   {counts['no_crossing_way_found']}")
    print(f"  Skipped, ambiguous way match (≥2 ways):   {counts['ambiguous_way_match']}")
    print(f"  Skipped, degenerate way:                  {counts['degenerate_way']} (both endpoints == crossing node)")
    print(f"  Half-mapped, one side only checked:       {counts['half_mapped_sides']}")
    print(f"  Skipped, half-mapped incorrect crossing:  {counts['half_mapped_incorrect_skipped']} (needs both sides)")
    print(f"  Contiguous crossing pairs, merged sides:  {counts['contiguous_pair_merged']}")
    print(f"  Skipped, contiguous pair tp conflict:     {counts['contiguous_pair_tp_conflict']}")
    print(f"  Coherent (not flagged):                    {counts['coherent']}")
    print(
        f"  Skipped, kerb missing at an extremity:    {counts['kerb_missing']} (data gap, not flagged, see kerb_issues.geojson)"
    )
    print(
        f"  Skipped, kerb without tactile_paving:     {counts['kerb_untagged']} (data gap, not flagged, see kerb_issues.geojson)"
    )
    print(f"  Kerb-issue points, kerb absent:            {counts['kerb_missing_points']} (all crossings)")
    print(f"  Kerb-issue points, kerb sans tactile_paving:{counts['kerb_untagged_points']}")
    print(f"  Flagged, kerb value mismatch:              {counts['value_mismatch']}")
    print(f"  Flagged, incorrect not a yes/no pair:       {counts['incorrect_not_mixed']}")
    print(f"  Total flagged:                              {counts['flagged']}")


def detect_tactile_paving_issues(
    highways_geojson_path: str = "highways.geojson",
    footways_geojson_path: str = "sidewalk_footways_raw.geojson",
    kerbs_geojson_path: str = "kerbs_raw.geojson",
    other_ways_geojson_paths: tuple = (),
    boundary=None,
) -> dict:
    print("Detecting tactile_paving incoherences (crossing ↔ kerb)...")
    print(
        f"  Way match tolerance: {TACTILE_PAVING_WAY_MATCH_M} m | Kerb match tolerance: {TACTILE_PAVING_KERB_MATCH_M} m"
    )

    with step("load crossing nodes"):
        highways_gdf = gpd.read_file(highways_geojson_path)
        all_nodes = _crossing_nodes_from(highways_gdf)
        in_area = inside(all_nodes.geometry, boundary)
        nodes = all_nodes[in_area]
    n_in_scope = int(nodes["tactile_paving"].isin(_IN_SCOPE_VALUES).sum())
    counts = Counter(crossings_outside_boundary=int((~in_area).sum()), crossings_in_scope=n_in_scope)
    print(f"  highway=crossing nodes outside the analysis boundary: {counts['crossings_outside_boundary']}")
    print(f"  highway=crossing nodes (all): {len(nodes)}")
    print(f"  highway=crossing nodes with in-scope tactile_paving (yes/no/incorrect): {n_in_scope}")
    if nodes.empty:
        print("  Nothing to analyse, skipping.")
        return _finish([], [], counts)

    with step("load footway=crossing ways"):
        ways = load_crossing_ways(footways_geojson_path)
    print(f"  footway=crossing ways: {len(ways)} ({len(ways.vertices)} vertices indexed)")

    with step("load kerb nodes"):
        kerbs = _Kerbs(kerbs_geojson_path)
    print(f"  barrier=kerb or kerb=no nodes: {len(kerbs.index)}")

    with step("index other ways ending at a crossing"):
        others = other_way_vertices((highways_gdf, footways_geojson_path, *other_ways_geojson_paths), ways)
        del highways_gdf
    print(f"  Other-way vertices indexed for junction test: {len(others)}")

    with step("find the extremities of every crossing"):
        resolver = ExtremityResolver(
            ways, kerbs.index, SpatialIndex(all_nodes.geometry), list(all_nodes["tactile_paving"]), others
        )
        crossings = [
            _Crossing(point, value, osm_id, *resolver.resolve(point))
            for point, value, osm_id in zip(nodes.geometry, nodes["tactile_paving"], nodes["osm_id"])
        ]

    with step("kerb presence (all crossings)"):
        missing_kerbs = _missing_kerbs(crossings, kerbs, counts)

    with step("crossing/kerb coherence"):
        coherence = _CoherenceCheck(resolver, kerbs, counts)
        for crossing in crossings:
            if crossing.value in _IN_SCOPE_VALUES:
                coherence.check(crossing)
    counts["kerb_untagged_points"] = len(coherence.untagged_kerbs)
    counts["flagged"] = len(coherence.issues)

    _print_summary(counts)
    return _finish(coherence.issues, missing_kerbs + coherence.untagged_kerbs, counts)
