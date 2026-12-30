import json
import re
import subprocess

import pytest

import defect_history
from defect_history import (
    DEFECT_COUNTS,
    ISLAND_COUNTS,
    defect_record,
    main,
    months_to_compute,
    with_defects,
    with_known_defects,
)
from front_contract import ROOT, read_text, stats_reads

RULES = defect_history.DEFECT_RULES_VERSION


def _entry(date, kind="snapshot", **fields):
    return {"date": date, "type": kind, **fields}


def _source(date, kind="snapshot"):
    return {"date": date, "type": kind, "release_url": f"https://x/{date}.pbf"}


def test_the_history_keeps_exactly_the_counts_read_by_the_charts():
    source = read_text("pages/stats-data.js")
    body = source[source.index("export function defectCounts") :]
    kept = {f"{name}.{key}" for name, keys in DEFECT_COUNTS.items() for key in keys}
    kept |= {f"graph.components.{key}" for key in ISLAND_COUNTS}
    assert stats_reads(body) == kept


def test_a_record_carries_the_version_of_the_rules_and_nothing_else_than_the_counts():
    checks = {name: {**dict.fromkeys(keys, 3), "other": 9} for name, keys in DEFECT_COUNTS.items()}
    record = defect_record(checks, {**dict.fromkeys(ISLAND_COUNTS, 2), "islands": 8})
    assert record["rules"] == RULES
    assert record["sidewalk_gaps"] == {"one_side_gap": 3}
    assert record["graph"] == {"components": dict.fromkeys(ISLAND_COUNTS, 2)}


def test_only_recent_months_without_counts_or_with_old_rules_are_computed_latest_first():
    history = [
        _entry("2024-12-01"),
        _entry("2025-01-01"),
        _entry("2025-02-01", defects={"rules": RULES}),
        _entry("2025-03-01", defects={"rules": RULES - 1}),
        _entry("2025-05-01", "daily"),
    ]
    sources = [_source(e["date"], e["type"]) for e in history] + [_source("2025-04-01")]
    assert months_to_compute(history, sources, "2025-01-01") == [
        ("2025-03-01", "https://x/2025-03-01.pbf"),
        ("2025-01-01", "https://x/2025-01-01.pbf"),
    ]


def test_counts_go_to_the_monthly_entry_even_with_a_daily_one_on_the_same_day():
    history = [_entry("2025-01-01"), _entry("2025-01-01", "daily")]
    assert with_defects(history, "2025-01-01", {"rules": 1}) == [
        _entry("2025-01-01", defects={"rules": 1}),
        _entry("2025-01-01", "daily"),
    ]


def test_a_full_rebuild_keeps_the_known_counts(tmp_path):
    new, old = tmp_path / "history.json", tmp_path / "previous.json"
    old.write_text(json.dumps([_entry("2025-01-01", defects={"rules": 1}), _entry("2025-02-01")]))
    new.write_text(json.dumps([_entry("2025-01-01", ped_km=3), _entry("2025-02-01")]))
    assert main(["keep", str(new), str(old)]) == 0
    assert json.loads(new.read_text()) == [_entry("2025-01-01", ped_km=3, defects={"rules": 1}), _entry("2025-02-01")]
    assert with_known_defects([_entry("2025-01-01", defects={"rules": 2})], json.loads(old.read_text())) == [
        _entry("2025-01-01", defects={"rules": 2})
    ]


def test_months_are_printed_one_per_line(tmp_path, capsys):
    history, sources = tmp_path / "history.json", tmp_path / "sources.json"
    history.write_text(json.dumps([_entry("2025-01-01")]))
    sources.write_text(json.dumps([_source("2025-01-01")]))
    assert main(["months", str(history), str(sources), "2025-01-01"]) == 0
    assert capsys.readouterr().out == "2025-01-01\thttps://x/2025-01-01.pbf\n"


@pytest.mark.parametrize("args", [[], ["months"], ["keep", "a"], ["other", "a", "b"]])
def test_wrong_arguments_are_refused(args):
    assert main(args) == 1


def test_the_build_and_the_history_prepare_the_layers_with_the_same_script():
    assert "scripts/prepare_layers.sh brussels.osm.pbf" in read_text(".github/workflows/build.yml")
    assert "scripts/prepare_layers.sh snapshot.pbf" in read_text(".github/workflows/history.yml")
    assert subprocess.run(["bash", "-n", str(ROOT / "scripts" / "prepare_layers.sh")], check=False).returncode == 0


def test_every_layer_read_by_the_checks_is_prepared():
    code = "".join(read_text(f"scripts/{name}.py") for name in ("quality_checks", "detect_graph_islands"))
    prepared = set(
        re.findall(r"-o (\w+\.\w+) --overwrite|mv \S+ (\S+)|> (\w+\.geojson)", read_text("scripts/prepare_layers.sh"))
    )
    names = {name for match in prepared for name in match if name}
    read = set(re.findall(r'"(\w+_raw\.geojson|highways\.geojson|routing_raw\.osm)"', code))
    assert read and read <= names
