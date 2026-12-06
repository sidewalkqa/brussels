import json
import math

import pytest
from shapely.geometry import box

from crossing_tag_stats import compute_crossing_tag_stats
from crossing_tags import ABSENT, OTHER, CrossingTagCounter, bucket, history_fields, status
from geo_fixtures import X0, Y0, lambert_line, lambert_point, write_features


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("uncontrolled", "uncontrolled"),
        (" Traffic_Signals ", "traffic_signals"),
        ("zebra", OTHER),
        ("", ABSENT),
        (None, ABSENT),
        (float("nan"), ABSENT),
    ],
)
def test_bucket(value, expected):
    assert bucket(value, ("uncontrolled", "traffic_signals")) == expected


@pytest.mark.parametrize(
    ("tags", "expected"),
    [
        ({"crossing:markings": "zebra", "crossing:signals": "no"}, "complete"),
        ({"crossing": "uncontrolled", "crossing:markings": "zebra", "crossing:signals": "no"}, "complete"),
        ({"crossing": "no"}, "complete"),
        ({"crossing": "informal", "crossing:markings": "no"}, "complete"),
        ({"crossing": "unmarked"}, "legacy"),
        ({"crossing": "traffic_signals", "crossing:markings": "zebra"}, "legacy"),
        ({"crossing:markings": "zebra"}, "partial"),
        ({"crossing:signals": "yes"}, "partial"),
        ({}, "missing"),
        ({"crossing": "", "crossing:markings": None, "crossing:signals": float("nan")}, "missing"),
    ],
)
def test_status(tags, expected):
    assert status(tags) == expected


def test_empty_counter_summary():
    s = CrossingTagCounter().summary()
    assert s["nodes"] == 0
    assert s["with_crossing_pct"] == s["with_markings_pct"] == s["with_signals_pct"] == 0.0
    assert set(s["crossing"]) == {"uncontrolled", "traffic_signals", "unmarked", "marked", OTHER, ABSENT}
    assert set(s["markings"]) == {"zebra", "no", "yes", OTHER, ABSENT}
    assert set(s["signals"]) == {"yes", "no", OTHER, ABSENT}
    assert s["status"] == {"complete": 0, "legacy": 0, "partial": 0, "missing": 0}
    assert s["complete_pct"] == 0.0


def test_counter_counts_every_value_once_per_node():
    c = CrossingTagCounter()
    c.add({"crossing": "uncontrolled", "crossing:markings": "zebra", "crossing:signals": "no"})
    c.add({"crossing": "marked", "crossing:markings": "surface"})
    c.add({"crossing": "no", "crossing:signals": "yes"})
    s = c.summary()
    assert s["nodes"] == 3
    assert sum(s["crossing"].values()) == sum(s["markings"].values()) == sum(s["signals"].values()) == 3
    assert s["crossing"]["other"] == 1
    assert s["markings"] == {"zebra": 1, "no": 0, "yes": 0, "other": 1, "absent": 1}
    assert s["with_crossing"] == 3 and s["with_crossing_pct"] == 100.0
    assert s["with_markings"] == 2 and s["with_markings_pct"] == 66.67
    assert s["with_signals"] == 2 and s["with_signals_pct"] == 66.67
    assert s["status"] == {"complete": 2, "legacy": 1, "partial": 0, "missing": 0}
    assert s["complete_pct"] == 66.67


def test_history_fields_are_flat_and_prefixed():
    c = CrossingTagCounter()
    c.add({"crossing": "unmarked"})
    fields = history_fields(c)
    assert all(k.startswith("crossing_") for k in fields)
    assert fields["crossing_values"]["unmarked"] == 1
    assert fields["crossing_value_pct"] == 100.0
    assert fields["crossing_markings_pct"] == 0.0
    assert fields["crossing_status"]["legacy"] == 1
    assert fields["crossing_complete_pct"] == 0.0


def _write_highways(tmp_path):
    return write_features(
        tmp_path / "highways.geojson",
        [
            lambert_point(
                0,
                0,
                {
                    "highway": "crossing",
                    "crossing": "uncontrolled",
                    "crossing:markings": "zebra",
                    "crossing:signals": "no",
                },
            ),
            lambert_point(
                10,
                0,
                {
                    "highway": "crossing",
                    "crossing": "traffic_signals",
                    "crossing:markings": "zebra",
                    "crossing:signals": "yes",
                },
            ),
            lambert_point(500, 0, {"highway": "crossing", "crossing": "unmarked"}),
            lambert_point(20, 0, {"highway": "traffic_signals", "crossing": "uncontrolled"}),
            lambert_line([(0, 0), (0, 20)], {"highway": "footway", "footway": "crossing", "crossing": "marked"}),
        ],
    )


def test_daily_stats_without_boundary(tmp_path):
    stats = compute_crossing_tag_stats(_write_highways(tmp_path))
    assert stats["nodes"] == 3
    assert stats["crossing"]["unmarked"] == 1
    assert stats["crossing"]["marked"] == 0
    assert stats["with_markings_pct"] == 66.67


def test_daily_stats_keep_only_nodes_inside_the_boundary(tmp_path):
    area = box(X0 - 50, Y0 - 50, X0 + 50, Y0 + 50)
    stats = compute_crossing_tag_stats(_write_highways(tmp_path), boundary=area)
    assert stats["nodes"] == 2
    assert stats["crossing"]["unmarked"] == 0
    assert stats["with_markings_pct"] == 100.0
    assert stats["with_signals_pct"] == 100.0
    assert stats["signals"] == {"yes": 1, "no": 1, "other": 0, "absent": 0}
    assert stats["status"]["complete"] == 2
    assert stats["complete_pct"] == 100.0


@pytest.mark.parametrize("content", [None, "not json", json.dumps({"features": {"features": []}})])
def test_daily_stats_on_missing_or_empty_input(tmp_path, content):
    path = tmp_path / "highways.geojson"
    if content is not None:
        path.write_text(content)
    stats = compute_crossing_tag_stats(str(path))
    assert stats["nodes"] == 0
    assert all(math.isfinite(stats[k]) for k in ("with_crossing_pct", "with_markings_pct", "with_signals_pct"))
