from __future__ import annotations

from collections import Counter
from collections.abc import Callable, Iterable

import geopandas as gpd
import pandas as pd
from shapely.errors import ShapelyError
from shapely.geometry import Point
from shapely.strtree import STRtree

from config import ROAD_TYPES_SIDEWALK_EXPECTED
from tag_values import clean_tag, clean_text, safe_int

LAMBERT = "EPSG:31370"
WGS84 = "EPSG:4326"
CROSSING_ROAD_TYPES = ROAD_TYPES_SIDEWALK_EXPECTED - {"service"}
MIN_CROSSING_ROAD_LENGTH = 15.0
GEOMETRY_ERRORS = (ShapelyError, ValueError, TypeError)

_skipped: Counter[str] = Counter()


def skip_geometry(reason: str) -> None:
    _skipped[reason] += 1


def report_skipped_geometries() -> dict[str, int]:
    counts = dict(sorted(_skipped.items()))
    print(f"Broken geometries skipped: {sum(counts.values())}")
    for reason, count in counts.items():
        print(f"  {reason}: {count}")
    _skipped.clear()
    return counts


def read_lines(path: str, columns: Iterable[str] = ()) -> gpd.GeoDataFrame:
    gdf = of_type(gpd.read_file(path), "LineString").to_crs(LAMBERT)
    for col in columns:
        if col not in gdf.columns:
            gdf[col] = ""
    return gdf


def of_type(gdf: gpd.GeoDataFrame, geom_type: str) -> gpd.GeoDataFrame:
    return gdf[gdf.geometry.geom_type == geom_type].copy()


def _cleaned(gdf: gpd.GeoDataFrame, column: str, clean: Callable[[object], str]) -> pd.Series:
    if column not in gdf.columns:
        return pd.Series("", index=gdf.index)
    return gdf[column].apply(clean)


def tag(gdf: gpd.GeoDataFrame, column: str) -> pd.Series:
    return _cleaned(gdf, column, clean_tag)


def text(gdf: gpd.GeoDataFrame, column: str) -> pd.Series:
    return _cleaned(gdf, column, clean_text)


def osm_ids(gdf: gpd.GeoDataFrame) -> pd.Series:
    if "@id" not in gdf.columns:
        return pd.Series(0, index=gdf.index)
    return gdf["@id"].apply(safe_int)


def indexed(geoms: Iterable) -> tuple[list, STRtree | None]:
    items = list(geoms)
    return items, (STRtree(items) if items else None)


class SpatialIndex:
    def __init__(self, geoms: Iterable):
        self.geoms, self.tree = indexed(geoms)

    def __len__(self) -> int:
        return len(self.geoms)

    def candidates(self, zone) -> list[int]:
        return [] if self.tree is None else list(self.tree.query(zone))

    def around(self, point: Point, radius: float) -> list[int]:
        return self.candidates(point.buffer(radius))

    def within(self, point: Point, radius: float) -> list[int]:
        return [i for i in self.around(point, radius) if self.distance(i, point) <= radius]

    def distance(self, i: int, point: Point) -> float:
        return self.geoms[i].distance(point)

    def closest(self, candidates: list[int], point: Point) -> int | None:
        return min(candidates, key=lambda i: self.distance(i, point), default=None)

    def touches(self, zone) -> bool:
        return any(self.geoms[i].intersects(zone) for i in self.candidates(zone))


def write_layer(rows: list[dict], empty_row: dict, path: str) -> None:
    if rows:
        gdf = gpd.GeoDataFrame(rows, crs=LAMBERT).to_crs(WGS84)
    else:
        gdf = gpd.GeoDataFrame([empty_row], crs=WGS84)
    gdf.to_file(path, driver="GeoJSON")


def crossing_roads(path: str) -> tuple[gpd.GeoDataFrame, list, STRtree]:
    gdf = read_lines(path)
    gdf = gdf[gdf["highway"].isin(CROSSING_ROAD_TYPES)]
    gdf = gdf[gdf.geometry.length >= MIN_CROSSING_ROAD_LENGTH]
    gdf = gdf.reset_index(drop=True)
    geoms = list(gdf.geometry)
    return gdf, geoms, STRtree(geoms)
