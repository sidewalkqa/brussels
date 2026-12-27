import geopandas as gpd
import pytest
from shapely.geometry import LineString, Point

from crossing_extremities import CrossingWays, ExtremityResolver
from geo_io import SpatialIndex


def _resolver(*lines, kerbs=(), crossings=(), others=()):
    ways = gpd.GeoDataFrame({"@id": range(101, 101 + len(lines))}, geometry=[LineString(line) for line in lines])
    return ExtremityResolver(
        CrossingWays(ways),
        SpatialIndex(Point(p) for p in kerbs),
        SpatialIndex(Point(p) for p, _ in crossings),
        [value for _, value in crossings],
        SpatialIndex(Point(p) for p in others),
    )


def _resolve(resolver, at=(0, 0)):
    status, ext = resolver.resolve(Point(at))
    return status, ext and ([(end.x, end.y) for end in ext.ends], ext.own_wid, ext.partner_wid)


def test_a_whole_way_gives_its_two_ends():
    assert _resolve(_resolver([(-3, 0), (0, 0), (3, 0)])) == ("ok", ([(-3, 0), (3, 0)], 101, 0))


def test_a_half_way_gives_the_far_end_only():
    assert _resolve(_resolver([(0, 0), (3, 0)])) == ("ok", ([(3, 0)], 101, 0))


def test_a_contiguous_way_moves_the_end_unless_something_marks_the_junction():
    lines = [(-3, 0), (0, 0), (3, 0)], [(3, 0), (6, 0)]
    assert _resolve(_resolver(*lines)) == ("ok", ([(-3, 0), (6, 0)], 101, 102))
    for mark in ({"kerbs": [(3, 0)]}, {"crossings": [((3, 0), "yes")]}, {"others": [(3, 0)]}):
        assert _resolve(_resolver(*lines, **mark)) == ("ok", ([(-3, 0), (3, 0)], 101, 0)), mark


def test_a_contiguous_way_ending_on_a_crossing_leaves_one_side():
    resolver = _resolver([(-3, 0), (0, 0), (3, 0)], [(3, 0), (6, 0)], crossings=[((6, 0), "no")])
    assert _resolve(resolver) == ("ok", ([(-3, 0)], 101, 102))
    assert resolver.crossing_values_on(1) == {"no"}


@pytest.mark.parametrize(
    ("lines", "status"),
    [
        ([[(5, 5), (9, 5)]], "no_way"),
        ([[(-3, 0), (0, 0)], [(0, 0), (3, 0)]], "ambiguous"),
        ([[(0, 0), (3, 0), (3, 3), (0, 0)]], "degenerate"),
        ([], "no_way"),
    ],
)
def test_unusable_ways_are_named(lines, status):
    assert _resolve(_resolver(*lines)) == (status, None)
