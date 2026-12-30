#!/usr/bin/env python3
from __future__ import annotations

import sys

from analysis_boundary import load_analysis_boundary
from defect_history import defect_record, read_json, with_defects, write_history
from quality_checks import load_network, run_quality_checks


def main(args: list[str]) -> int:
    if len(args) != 3:
        print("Usage: compute_defects.py <boundary.poly> <history.json> <YYYY-MM-DD>", file=sys.stderr)
        return 1
    boundary_path, history_path, date = args
    boundary = load_analysis_boundary(boundary_path)
    islands = load_network(boundary).islands
    defects = defect_record(run_quality_checks(boundary), islands)
    write_history(history_path, with_defects(read_json(history_path), date, defects))
    print(f"Defects of {date}: {defects}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
