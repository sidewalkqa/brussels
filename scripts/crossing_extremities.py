from __future__ import annotations

import os
from collections.abc import Iterable
from typing import NamedTuple

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely
from shapely.geometry import Point
from shapely.strtree import STRtree

from config import TACTILE_PAVING_KERB_MATCH_M, TACTILE_PAVING_WAY_MATCH_M
from geo_io import LAMBERT, SpatialIndex, of_type, osm_ids, tag


class CrossingWays:
    def __init__(self, gdf: gpd.GeoDataFrame):
        self.gdf = gdf
        self.geoms = list(gdf.geometry)
        self.ids = list(osm_ids(gdf))
        vertices = [(Point(coord), way) for way, geom in enumerate(self.geoms) for coord in geom.coords]
        self.vertex_way = [way for _, way in vertices]
        self.vertices = SpatialIndex(point for point, _ in vertices)

    def __len__(self) -> int:
        return len(self.geoms)

    def ends(self, way: int) -> tuple[Point, Point]:
        coords = self.geoms[way].coords
        return Point(coords[0]), Point(coords[-1])

    def at(self, point: Point) -> set[int]:
        return {self.vertex_way[i] for i in self.vertices.within(point, TACTILE_PAVING_WAY_MATCH_M)}


class Extremities(NamedTuple):
    own_wid: int
    partner: int | None
    partner_wid: int
    ends: tuple[Point, ...]


def footway_crossings(gdf: gpd.GeoDataFrame) -> pd.Series:
    return (tag(gdf, "highway") == "footway") & (tag(gdf, "footway") == "crossing")


def load_crossing_ways(footways_path: str) -> CrossingWays:
    gdf = of_type(gpd.read_file(footways_path), "LineString").to_crs(LAMBERT)
    return CrossingWays(gdf[footway_crossings(gdf)].reset_index(drop=True))


def other_way_vertices(sources: Iterable, ways: CrossingWays) -> SpatialIndex:
    ends = [end for way in range(len(ways)) for end in ways.ends(way)]
    if not ends:
        return SpatialIndex([])
    ends_tree = STRtree(ends)
    crossing_ids = {way_id for way_id in ways.ids if way_id}
    kept: list[Point] = []
    for source in sources:
        if isinstance(source, str):
            if not source or not os.path.exists(source):
                continue
            source = gpd.read_file(source)
        gdf = of_type(source, "LineString")
        gdf = gdf[~footway_crossings(gdf) & ~osm_ids(gdf).isin(crossing_ids)]
        if gdf.empty:
            continue
        points = shapely.points(shapely.get_coordinates(gdf.to_crs(LAMBERT).geometry.values))
        hits, _ = ends_tree.query(points, predicate="dwithin", distance=TACTILE_PAVING_WAY_MATCH_M)
        kept.extend(points[np.unique(hits)])
    return SpatialIndex(kept)


def match_crossing_way(
    node_pt: Point,
    vertex_tree: STRtree | None,
    vertex_points: list,
    vertex_way_idx: list,
    tol_m: float,
) -> tuple[int | None, bool]:
    if vertex_tree is None:
        return None, False
    candidates = list(vertex_tree.query(node_pt.buffer(tol_m)))
    if not candidates:
        return None, False
    best = min(candidates, key=lambda i: vertex_points[i].distance(node_pt))
    return vertex_way_idx[best], len({vertex_way_idx[i] for i in candidates}) > 1


def _same_place(a: Point, b: Point) -> bool:
    return a.distance(b) <= TACTILE_PAVING_WAY_MATCH_M


class ExtremityResolver:
    def __init__(
        self,
        ways: CrossingWays,
        kerbs: SpatialIndex,
        crossings: SpatialIndex,
        crossing_values: list[str],
        other_vertices: SpatialIndex,
    ):
        self.ways = ways
        self.kerbs = kerbs
        self.crossings = crossings
        self.crossing_values = crossing_values
        self.other_vertices = other_vertices

    def _is_known_end(self, end: Point) -> bool:
        return bool(
            self.kerbs.within(end, TACTILE_PAVING_KERB_MATCH_M)
            or self.crossings.within(end, TACTILE_PAVING_WAY_MATCH_M)
            or self.other_vertices.within(end, TACTILE_PAVING_WAY_MATCH_M)
        )

    def _partner(self, way: int, end: Point) -> int | None:
        if self._is_known_end(end):
            return None
        others = self.ways.at(end) - {way}
        if len(others) != 1:
            return None
        partner = others.pop()
        touching = [_same_place(partner_end, end) for partner_end in self.ways.ends(partner)]
        return partner if sum(touching) == 1 else None

    def _extend(self, way: int, end: Point) -> tuple[Point | None, int | None]:
        partner = self._partner(way, end)
        if partner is None:
            return end, None
        first, last = self.ways.ends(partner)
        far = last if _same_place(first, end) else first
        if self._partner(partner, far) is not None:
            return end, None
        if self.crossings.within(far, TACTILE_PAVING_WAY_MATCH_M):
            return None, partner
        return far, partner

    def _from_half_way(self, way: int, end: Point) -> tuple[tuple[Point, ...], int | None]:
        far, partner = self._extend(way, end)
        return ((end,), None) if far is None else ((far,), partner)

    def _from_full_way(self, way: int, first: Point, last: Point) -> tuple[tuple[Point, ...], int | None]:
        first_is_junction = self._partner(way, first) is not None
        last_is_junction = self._partner(way, last) is not None
        if first_is_junction == last_is_junction:
            return (first, last), None
        far, partner = self._extend(way, first if first_is_junction else last)
        if partner is None:
            return (first, last), None
        if far is None:
            return ((last,) if first_is_junction else (first,)), partner
        return ((far, last) if first_is_junction else (first, far)), partner

    def resolve(self, node_pt: Point) -> tuple[str, Extremities | None]:
        way, ambiguous = match_crossing_way(
            node_pt,
            self.ways.vertices.tree,
            self.ways.vertices.geoms,
            self.ways.vertex_way,
            TACTILE_PAVING_WAY_MATCH_M,
        )
        if way is None:
            return "no_way", None
        if ambiguous:
            return "ambiguous", None

        first, last = self.ways.ends(way)
        node_is_first, node_is_last = _same_place(first, node_pt), _same_place(last, node_pt)
        if node_is_first and node_is_last:
            return "degenerate", None
        if node_is_first or node_is_last:
            ends, partner = self._from_half_way(way, last if node_is_first else first)
        else:
            ends, partner = self._from_full_way(way, first, last)
        partner_wid = self.ways.ids[partner] if partner is not None else 0
        return "ok", Extremities(self.ways.ids[way], partner, partner_wid, ends)

    def crossing_values_on(self, way: int) -> set[str]:
        return {
            self.crossing_values[i]
            for coord in self.ways.geoms[way].coords
            for i in self.crossings.within(Point(coord), TACTILE_PAVING_WAY_MATCH_M)
            if self.crossing_values[i]
        }
