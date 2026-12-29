import json

import pytest
from shapely.errors import GEOSException
from shapely.geometry import LineString, box
from shapely.strtree import STRtree

import geo_io
from detect_missing_crossings import _has_parallel_sidewalk
from geo_io import SpatialIndex, crossing_roads, indexed, read_lines, report_skipped_geometries, skip_geometry, tag
from sidewalk_gap import _parallel_coverage
from tag_values import clean_tag, clean_text, safe_int


def _write(path, features):
    path.write_text(json.dumps({"type": "FeatureCollection", "features": features}))
    return str(path)


def _line(props, coords=((4.35, 50.85), (4.351, 50.85))):
    return {"type": "Feature", "properties": props, "geometry": {"type": "LineString", "coordinates": coords}}


def _point(props):
    return {"type": "Feature", "properties": props, "geometry": {"type": "Point", "coordinates": (4.35, 50.85)}}


class _Broken:
    def intersects(self, other):
        return True

    def intersection(self, other):
        raise GEOSException("TopologyException: side location conflict")


@pytest.fixture(autouse=True)
def _no_leftover_counts():
    geo_io._skipped.clear()
    yield
    geo_io._skipped.clear()


def test_clean_tag_and_safe_int_accept_whatever_geopandas_hands_over():
    assert [clean_tag(v) for v in (None, float("nan"), " Yes ", 3.5)] == ["", "", "yes", "3.5"]
    assert [clean_text(v) for v in (None, float("nan"), " Rue d'Été ", 3.5)] == ["", "", "Rue d'Été", "3.5"]
    assert [safe_int(v) for v in (None, float("nan"), "12", 7.0, "abc")] == [0, 0, 12, 7, 0]


def test_read_lines_keeps_lines_in_lambert_and_adds_missing_columns(tmp_path):
    path = _write(tmp_path / "ways.geojson", [_line({"highway": "footway"}), _point({"highway": "crossing"})])
    gdf = read_lines(path, ("highway", "footway"))
    assert len(gdf) == 1
    assert gdf.crs.to_epsg() == 31370
    assert list(gdf["footway"]) == [""]
    assert list(tag(gdf, "location")) == [""]


def test_tag_cleans_values_and_indexed_has_no_tree_when_empty(tmp_path):
    path = _write(tmp_path / "ways.geojson", [_line({"highway": " Footway "}), _line({"highway": None})])
    gdf = read_lines(path, ("highway",))
    assert list(tag(gdf, "highway")) == ["footway", ""]
    assert indexed([]) == ([], None)
    geoms, tree = indexed(gdf.geometry)
    assert len(geoms) == 2
    assert isinstance(tree, STRtree)


def test_crossing_roads_keeps_long_enough_eligible_roads(tmp_path):
    path = _write(
        tmp_path / "roads.geojson",
        [
            _line({"highway": "residential"}),
            _line({"highway": "service"}),
            _line({"highway": "residential"}, ((4.35, 50.85), (4.35005, 50.85))),
        ],
    )
    gdf, geoms, tree = crossing_roads(path)
    assert list(gdf["highway"]) == ["residential"]
    assert len(geoms) == 1
    assert isinstance(tree, STRtree)


def test_skipped_geometries_are_counted_reported_and_reset(capsys):
    skip_geometry("b")
    skip_geometry("a")
    skip_geometry("b")
    assert report_skipped_geometries() == {"a": 1, "b": 2}
    out = capsys.readouterr().out
    assert "Broken geometries skipped: 3" in out
    assert "  b: 2" in out
    assert report_skipped_geometries() == {}


def test_a_sidewalk_that_cannot_be_clipped_is_skipped_not_taken_as_parallel():
    zone = box(0, 0, 10, 10)
    tree = STRtree([LineString([(0, 5), (10, 5)])])
    assert _has_parallel_sidewalk(zone, 0.0, tree, [_Broken()]) is False
    assert report_skipped_geometries() == {"missing crossings: sidewalk clipped to the zone": 1}


class _BrokenIndex(SpatialIndex):
    def __init__(self):
        self.geoms = [_Broken()]

    def candidates(self, zone):
        return [0]


def test_a_footway_that_cannot_be_clipped_adds_no_coverage():
    zone = box(0, 0, 10, 10)
    assert _parallel_coverage(zone, 0.0, 10.0, _BrokenIndex()) == 0.0
    assert report_skipped_geometries() == {"sidewalk gaps: footway clipped to the side zone": 1}
