#!/usr/bin/env python3
from __future__ import annotations

import json
import sys
from pathlib import Path

from config import DEFECT_RULES_VERSION

DEFECT_COUNTS = {
    "missing_crossings": ("missing_crossing_way", "missing_crossing_tag", "wrong_crossing_tag"),
    "footway_connectivity_candidates": ("flagged",),
    "tactile_paving_issues": ("flagged", "kerb_missing_points", "kerb_untagged_points"),
    "sidewalk_gaps": ("one_side_gap",),
}
ISLAND_COUNTS = ("islands_unjoined", "islands_isolated", "level_discontinuities")


def defect_record(checks: dict[str, dict], islands: dict) -> dict:
    return {
        "rules": DEFECT_RULES_VERSION,
        **{name: {key: checks[name][key] for key in keys} for name, keys in DEFECT_COUNTS.items()},
        "graph": {"components": {key: islands[key] for key in ISLAND_COUNTS}},
    }


def up_to_date(entry: dict) -> bool:
    return entry.get("defects", {}).get("rules") == DEFECT_RULES_VERSION


def _snapshots(history: list[dict]) -> dict[str, dict]:
    return {entry["date"]: entry for entry in history if entry.get("type") != "daily"}


def months_to_compute(history: list[dict], sources: list[dict], since: str) -> list[tuple[str, str]]:
    snapshots = _snapshots(history)
    return [
        (source["date"], source.get("release_url") or source["url"])
        for source in sorted(sources, key=lambda source: source["date"], reverse=True)
        if source["type"] != "daily"
        and source["date"] >= since
        and source["date"] in snapshots
        and not up_to_date(snapshots[source["date"]])
    ]


def with_known_defects(history: list[dict], previous: list[dict]) -> list[dict]:
    known = {date: entry["defects"] for date, entry in _snapshots(previous).items() if "defects" in entry}
    return [
        {**entry, "defects": known[entry["date"]]}
        if entry.get("type") != "daily" and "defects" not in entry and entry["date"] in known
        else entry
        for entry in history
    ]


def with_defects(history: list[dict], date: str, defects: dict) -> list[dict]:
    return [
        {**entry, "defects": defects} if entry["date"] == date and entry.get("type") != "daily" else entry
        for entry in history
    ]


def read_json(path: str) -> list[dict]:
    return json.loads(Path(path).read_text(encoding="utf-8"))


def write_history(path: str, history: list[dict]) -> None:
    Path(path).write_text(json.dumps(history, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def main(args: list[str]) -> int:
    if len(args) == 4 and args[0] == "months":
        for date, url in months_to_compute(read_json(args[1]), read_json(args[2]), args[3]):
            print(f"{date}\t{url}")
        return 0
    if len(args) == 3 and args[0] == "keep":
        write_history(args[1], with_known_defects(read_json(args[1]), read_json(args[2])))
        return 0
    print("Usage: defect_history.py months <history> <sources> <since> | keep <history> <previous>", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
