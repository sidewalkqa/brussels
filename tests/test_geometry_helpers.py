import pytest
from shapely.geometry import LineString

from sidewalk_gap import _is_parallel, _line_bearing
from tag_values import clean_tag


def test_line_bearing():
    assert _line_bearing(LineString([(0, 0), (100, 0)])) == pytest.approx(0.0)
    assert _line_bearing(LineString([(0, 0), (0, 100)])) == pytest.approx(90.0)
    assert _line_bearing(LineString([(100, 0), (0, 0)])) == pytest.approx(0.0)
    assert _line_bearing(LineString([(0, 0), (0, 0)])) is None


def test_is_parallel_folds_around_180():
    assert _is_parallel(178.0, 2.0)
    assert _is_parallel(10.0, 10.0)
    assert not _is_parallel(0.0, 90.0)
    assert not _is_parallel(0.0, None)


def testclean_tag():
    assert clean_tag(None) == ""
    assert clean_tag(float("nan")) == ""
    assert clean_tag("  Yes ") == "yes"
    assert clean_tag(3.5) == "3.5"
