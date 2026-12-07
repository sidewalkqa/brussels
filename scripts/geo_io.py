from __future__ import annotations

from collections import Counter
from collections.abc import Iterable

import geopandas as gpd
import pandas as pd
from shapely.errors import ShapelyError
from shapely.strtree import STRtree

from config import ROAD_TYPES_SIDEWALK_EXPECTED
from tag_values import clean_tag

LAMBERT = "EPSG:31370"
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
    gdf = gpd.read_file(path)
    gdf = gdf[gdf.geometry.geom_type == "LineString"].copy().to_crs(LAMBERT)
    for col in columns:
        if col not in gdf.columns:
            gdf[col] = ""
    return gdf


def tag(gdf: gpd.GeoDataFrame, column: str) -> pd.Series:
    if column not in gdf.columns:
        return pd.Series("", index=gdf.index)
    return gdf[column].apply(clean_tag)


def indexed(geoms: Iterable) -> tuple[list, STRtree | None]:
    items = list(geoms)
    return items, (STRtree(items) if items else None)


def crossing_roads(path: str) -> tuple[gpd.GeoDataFrame, list, STRtree]:
    gdf = read_lines(path)
    gdf = gdf[gdf["highway"].isin(CROSSING_ROAD_TYPES)]
    gdf = gdf[gdf.geometry.length >= MIN_CROSSING_ROAD_LENGTH]
    gdf = gdf.reset_index(drop=True)
    geoms = list(gdf.geometry)
    return gdf, geoms, STRtree(geoms)
