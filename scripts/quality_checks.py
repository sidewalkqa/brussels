from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from build_graph import GraphBundle, build_graph
from clean_osm import clean_osm
from detect_footway_connectivity import detect_footway_connectivity_candidates
from detect_graph_islands import detect_graph_islands
from detect_missing_crossings import detect_missing_crossings
from detect_tactile_paving_issues import detect_tactile_paving_issues
from export import undirected_edge_groups
from sidewalk_gap import detect_sidewalk_gaps
from timing import step


@dataclass(frozen=True)
class Network:
    gb: GraphBundle
    edge_groups: list[list[int]]
    main_mask: np.ndarray
    islands: dict


def load_network(boundary) -> Network:
    with step("clean_osm"):
        clean_osm("routing_raw.osm", "routing_clean.osm")

    with step("build_graph"):
        gb = build_graph("routing_clean.osm")

    with step("undirected_edge_groups"):
        edge_groups = undirected_edge_groups(gb.edges.tuples, gb.edges.geoms, gb.edges.lengths)
    print(f"  Physical segments: {len(edge_groups)} (directed edges: {gb.graph.ecount()})")

    with step("detect_graph_islands"):
        main_mask, islands = detect_graph_islands(
            gb.graph,
            edge_groups,
            gb.edges.tuples,
            gb.edges.geoms,
            gb.edges.lengths,
            gb.edges.highways,
            gb.edges.osm_ids,
            edge_levels=gb.edges.levels,
            elevator_vertices=gb.elevator_vertices,
            node_list=gb.node_list,
            boundary=boundary,
        )
    return Network(gb, edge_groups, main_mask, islands)


def run_quality_checks(boundary) -> dict[str, dict]:
    with step("detect_sidewalk_gaps"):
        sidewalk_gaps = detect_sidewalk_gaps(
            "sidewalk_roads_raw.geojson",
            "sidewalk_footways_raw.geojson",
            "cycleways_raw.geojson",
            boundary=boundary,
        )

    with step("detect_missing_crossings"):
        missing_crossings = detect_missing_crossings(
            "highways.geojson",
            "sidewalk_footways_raw.geojson",
            "sidewalk_roads_raw.geojson",
            boundary=boundary,
        )

    with step("detect_footway_connectivity_candidates"):
        footway_connectivity = detect_footway_connectivity_candidates(
            "sidewalk_footways_raw.geojson",
            "sidewalk_roads_raw.geojson",
        )

    with step("detect_tactile_paving_issues"):
        tactile_paving = detect_tactile_paving_issues(
            "highways.geojson",
            "sidewalk_footways_raw.geojson",
            "kerbs_raw.geojson",
            ("sidewalk_roads_raw.geojson", "service_roads_raw.geojson"),
            boundary=boundary,
        )

    return {
        "sidewalk_gaps": sidewalk_gaps,
        "missing_crossings": missing_crossings,
        "footway_connectivity_candidates": footway_connectivity,
        "tactile_paving_issues": tactile_paving,
    }
