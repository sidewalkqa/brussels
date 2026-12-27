import numpy as np
import pytest

from sample_od import (
    _extract_house_number,
    _principal_axis,
    _sample_side_geographic,
)


@pytest.mark.parametrize(
    "raw, expected",
    [
        ("12", 12),
        ("12A", 12),
        ("3-5", 3),
        (7, 7),
        ("bis", None),
        ("", None),
        (None, None),
    ],
)
def test_extract_house_number(raw, expected):
    assert _extract_house_number(raw) == expected


def test_principal_axis_horizontal_street():
    coords = np.array([[0.0, 0.0], [100.0, 1.0], [200.0, -1.0], [300.0, 0.5]])
    axis = _principal_axis(coords)
    assert np.isclose(np.linalg.norm(axis), 1.0)
    assert abs(axis[0]) > 0.99


def test_principal_axis_degenerate():
    assert list(_principal_axis(np.array([[5.0, 5.0]]))) == [1.0, 0.0]


def test_sample_side_one_point_per_bin():
    proj = np.arange(0.0, 300.0, 10.0)
    selected = _sample_side_geographic(proj, 100.0, 0.0, 300.0)
    assert len(selected) == 3
    picked = sorted(proj[i] for i in selected)
    assert picked == [50.0, 150.0, 250.0]


def test_sample_side_empty_bins_are_skipped():
    proj = np.array([0.0, 10.0, 20.0])
    selected = _sample_side_geographic(proj, 100.0, 0.0, 300.0)
    assert len(selected) == 1


def test_sample_side_edge_cases():
    assert _sample_side_geographic(np.array([]), 100.0, 0.0, 300.0) == []
    assert _sample_side_geographic(np.array([1.0]), 0.0, 0.0, 300.0) == []
